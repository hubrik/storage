import 'server-only';
import { isStaffRole, roleSchema, type Role } from '@storage/core';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';

/** Verified identity and role for the current request, or null when signed out. */
export async function currentUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims?.sub;
  if (!uid) return null;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (!profile) return null;
  return { supabase, profile, role: roleSchema.parse(profile.role) as Role };
}

/** For back-office pages: only staff, drivers and admins. */
export async function requireTeam() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?next=/admin');
  if (!isStaffRole(user.role)) redirect('/sign-in?error=not-team');
  return user;
}

/** For pages about the team and their pay: only admins. */
export async function requireAdmin() {
  const user = await requireTeam();
  if (user.role !== 'admin') redirect('/admin');
  return user;
}
