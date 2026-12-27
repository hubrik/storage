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

/** May we send the names and photos of their things to an AI service? They can change it any time. */
export async function setAiAllowed(db: StorageClient, allowed: boolean) {
  const { error } = await db.rpc('set_ai_allowed', { p_allowed: allowed });
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export function profileRole(profile: Pick<Profile, 'role'>): Role {
  return roleSchema.parse(profile.role);
}
