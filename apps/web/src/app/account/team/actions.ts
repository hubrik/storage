'use server';
import {
  answerTeamInvitation,
  changeTeamMember,
  emailSchema,
  inviteToTeam,
  nameTeam,
  removeTeamMember,
  shareBack,
  teamNameSchema,
  type StorageClient,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** Checks what came in, makes the change and shows the team afresh. The database decides who may. */
async function change<T extends z.ZodType>(
  schema: T,
  given: unknown,
  message: string,
  run: (db: StorageClient, value: z.infer<T>) => Promise<void>,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/account/team');
  const parsed = schema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you typed.' };
  try {
    await run(supabase, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  // Whose things someone may see shows on Stuff, Transfer and Places too.
  revalidatePath('/', 'layout');
  return { ok: true, message };
}

const access = z.object({
  role: z.enum(['view', 'manage']),
  spaceIds: z.array(z.uuid()).nullable(),
});
const person = z.object({ id: z.uuid() });

const invitation = access.extend({ email: emailSchema });
export async function invite(given: z.input<typeof invitation>): Promise<ActionResult> {
  if (!emailSchema.safeParse(given.email).success)
    return { ok: false, message: 'Enter a valid email address.' };
  return change(
    invitation,
    given,
    `We sent an invitation to ${given.email.trim().toLowerCase()}.`,
    (db, { email, ...can }) => inviteToTeam(db, email, can),
  );
}

/** What the team is called, in lists and in invitations. */
export async function saveTeamName(name: string) {
  return change(
    teamNameSchema,
    name,
    name.trim() ? 'Saved the name.' : 'The name is gone.',
    nameTeam,
  );
}

const newAccess = access.extend(person.shape);
export async function changeAccess(given: z.input<typeof newAccess>, name: string) {
  return change(newAccess, given, `Saved what ${name} can do.`, (db, { id, ...can }) =>
    changeTeamMember(db, id, can),
  );
}

/** Takes someone off, takes back an invitation, or leaves the team of someone else. */
export async function remove(id: string, message: string) {
  return change(person, { id }, message, (db, p) => removeTeamMember(db, p.id));
}

const sharing = person.extend({ role: z.enum(['view', 'manage']) });
/** With whoever started the team, by the id of the team. */
export async function shareMine(given: z.input<typeof sharing>, message: string) {
  return change(sharing, given, message, (db, s) => shareBack(db, s.id, s.role));
}

const reply = person.extend({ accept: z.boolean() });
export async function answer(given: z.input<typeof reply>, team: string) {
  return change(
    reply,
    given,
    given.accept ? `You joined ${team}.` : `You said no to ${team}.`,
    (db, r) => answerTeamInvitation(db, r.id, r.accept),
  );
}
