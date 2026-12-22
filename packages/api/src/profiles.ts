import { roleSchema, type Role } from '@storage/core';
import type { StorageClient } from './client';
import type { Tables } from './database.types';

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

export function profileRole(profile: Pick<Profile, 'role'>): Role {
  return roleSchema.parse(profile.role);
}
