import 'server-only';
import { ActionError, listTeamsIAmOn, type StorageClient } from '@storage/api';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../env';
import { errorMessage } from '../errors';
import { confirmCode, idFrom, isConfirmed } from './confirm';

/** Who the AI works for, and with what. */
export type Asker = { db: StorageClient; userId: string; token: string };

type Kind =
  /** Looks, and changes nothing. */
  | 'look'
  | 'change'
  /** Takes something away. */
  | 'remove';

type Told<A> = A & {
  /** For what is made. After a yes it is the same each time. */
  newId: string;
};
type Tool<S extends z.ZodRawShape> = {
  title: string;
  description: string;
  input: S;
  kind: Kind;
  /** What the person has to agree to first, with the price or what they lose. */
  ask?: (me: Asker, args: z.infer<z.ZodObject<S>>) => Promise<string>;
  run: (me: Asker, args: Told<z.infer<z.ZodObject<S>>>) => Promise<unknown>;
};

export const page = (path: string) => new URL(path, env.NEXT_PUBLIC_SITE_URL).href;

/** What only the person can do, and where. */
const FIX: Record<string, string> = {
  no_card: `They add a card at ${page('/money')}.`,
  host_unpaid: `They change it at ${page('/transfer/host')}.`,
  agreement: `They read and accept the storage agreement when they book at ${page('/pickups')}.`,
  ai_needs_plan: `They can start or renew it at ${page('/places/plan')}.`,
};

const text = (s: string) => ({ type: 'text' as const, text: s });

/** With a picture next to the text. */
export class WithImage {
  constructor(
    readonly data: unknown,
    readonly jpeg: Buffer | null,
  ) {}
}

function answer(result: unknown): CallToolResult {
  if (result instanceof WithImage) {
    const { content } = answer(result.data);
    return {
      content: result.jpeg
        ? [
            ...content,
            { type: 'image', data: result.jpeg.toString('base64'), mimeType: 'image/jpeg' },
          ]
        : content,
    };
  }
  return { content: [text(typeof result === 'string' ? result : JSON.stringify(result))] };
}

function refusal(error: unknown): CallToolResult {
  const hint =
    error instanceof ActionError
      ? error.hint
      : error && typeof error === 'object' && 'hint' in error && typeof error.hint === 'string'
        ? error.hint
        : undefined;
  const message =
    error instanceof z.ZodError
      ? (error.issues[0]?.message ?? 'Check what was asked.')
      : errorMessage(error);
  return {
    isError: true,
    content: [text([message, hint && FIX[hint]].filter(Boolean).join(' '))],
  };
}

const CONFIRM = {
  confirm_code: z
    .string()
    .optional()
    .describe(
      'Leave out at first. The answer says what would happen and gives a code. Show that to the person, and send the code only after they say yes.',
    ),
};

/** Offers a tool to the AI. Errors come back as words it can pass on. */
export function addTool<S extends z.ZodRawShape>(
  server: McpServer,
  me: Asker,
  name: string,
  tool: Tool<S>,
) {
  const input = z.object(tool.input);
  server.registerTool(
    name,
    {
      title: tool.title,
      description: tool.ask
        ? `${tool.description} Needs a yes from the person first: see confirm_code.`
        : tool.description,
      inputSchema: tool.ask ? input.extend(CONFIRM) : input,
      annotations: {
        title: tool.title,
        readOnlyHint: tool.kind === 'look',
        destructiveHint: tool.kind === 'remove' || !!tool.ask,
        openWorldHint: false,
      },
    },
    async (given: Record<string, unknown>) => {
      try {
        const args = input.parse(given);
        if (!tool.ask) return answer(await tool.run(me, { ...args, newId: randomUUID() }));
        const words = await tool.ask(me, args);
        const about = JSON.stringify([me.userId, name, args, words]);
        const code = z.string().optional().parse(given.confirm_code);
        if (code && isConfirmed(me.token, about, code))
          return answer(await tool.run(me, { ...args, newId: idFrom(code) }));
        return answer({
          done: false,
          ask_the_person: words,
          confirm_code: confirmCode(me.token, about),
          next: `${code ? 'That code does not fit any more, because something changed. ' : ''}Nothing has happened yet. Show the person the text above and ask if they want it. Only after they say yes, call ${name} again with the same input and this confirm_code.`,
        });
      } catch (e) {
        return refusal(e);
      }
    },
  );
}

// ---------------------------------------------------------------------------------------------
// Input that many tools share
// ---------------------------------------------------------------------------------------------
export const OF = {
  of: z
    .uuid()
    .optional()
    .describe(
      'Only for the things of someone whose team this person is on: the owner_id from get_account. Leave out for their own.',
    ),
};

/** Whose things a tool is about. */
export async function ownerOf(me: Asker, of: string | undefined): Promise<string> {
  if (!of || of === me.userId) return me.userId;
  const teams = await listTeamsIAmOn(me.db);
  if (!teams.some((t) => t.joined && t.owner_id === of))
    throw new Error('This person is not on that team. See get_account for the teams they are on.');
  return of;
}

export const dollars = z.number().positive().max(1_000_000);
export const toCents = (amount: number) => Math.round(amount * 100);
