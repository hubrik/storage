import { roleSchema, type Role } from '@storage/core';
import type { StorageClient } from './client';
import type { Tables } from './database.types';
import { ActionError } from './pickups';

export type Profile = Tables<'profiles'>;

/** The signed-in person's profile, or null when signed out. */
export async function getMyProfile(db: StorageClient): Promise<Profile | null> {
  const { data: claims } = await db.auth.getClaims();
  const uid = claims?.claims.sub;
  if (!uid) return null;
  const { data, error } = await db.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw error;
  return data;
}

export type AiChoices = {
  /** Photos, when they ask for suggestions. */
  suggest?: boolean;
  /** Names and photos, by itself, to sort and price things. */
  auto?: boolean;
  /** Photos that our drivers and staff take of their things. */
  team?: boolean;
};

/** What may go to an AI service. What is left out stays as it was. They can change it any time. */
export async function setAiChoices(db: StorageClient, { suggest, auto, team }: AiChoices) {
  const { error } = await db.rpc('set_ai_choices', {
    p_suggest: suggest,
    p_auto: auto,
    p_team: team,
  });
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export function profileRole(profile: Pick<Profile, 'role'>): Role {
  return roleSchema.parse(profile.role);
}
