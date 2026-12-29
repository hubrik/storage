import 'server-only';
import { getSecondStep, mustDoSecondStep } from '@storage/api';
import { isStaffRole, roleSchema, type Role } from '@storage/core';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createClient } from './supabase/server';

/** Verified identity and role for the current request, or null when signed out. */
export const currentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims?.sub;
  if (!uid) return null;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (!profile) return null;
  return { supabase, profile, role: roleSchema.parse(profile.role) as Role };
});

/** Asked once for each page, though its layout and its parts all want to know. */
const secondStep = cache(getSecondStep);

/** For back-office pages: only staff, drivers and admins, after their second sign-in step. */
export async function requireTeam() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?next=/admin');
  if (!isStaffRole(user.role)) redirect('/sign-in?error=not-team');
  if (mustDoSecondStep(await secondStep(user.supabase))) redirect('/sign-in/second-step');
  return user;
}

/** For pages about the team and their pay: only admins. */
export async function requireAdmin() {
  const user = await requireTeam();
  if (user.role !== 'admin') redirect('/admin');
  return user;
}

/** For a customer's things and places. The team has none of their own, so `customer` is false for them. */
export async function requireSignedIn(next: string) {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  // Asked once. Accounts made before we asked get the question on their next visit.
  if (!user.profile.adult_at) redirect(`/adults-only?next=${encodeURIComponent(next)}`);
  return { ...user, customer: user.role === 'customer' };
}

/** For what a customer does with their own places. */
export async function requireCustomer(next = '/places') {
  const user = await requireSignedIn(next);
  if (!user.customer) redirect('/places');
  return user;
}
