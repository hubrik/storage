'use server';
import {
  answerTeamInvitation,
  changeTeamMember,
  emailSchema,
  inviteToTeam,
  removeTeamMember,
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
  // Whose things someone may see shows on Stuff, Pickups and Places too.
  revalidatePath('/', 'layout');
  return { ok: true, message };
}

const access = z.object({
  role: z.enum(['view', 'manage']),
  spaceIds: z.array(z.uuid()).min(1, 'Pick at least one place, or choose Everything.').nullable(),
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

const reply = person.extend({ accept: z.boolean() });
export async function answer(given: z.input<typeof reply>, owner: string) {
  return change(
    reply,
    given,
    given.accept ? `You are on the team of ${owner}.` : `You said no to ${owner}.`,
    (db, r) => answerTeamInvitation(db, r.id, r.accept),
  );
}
