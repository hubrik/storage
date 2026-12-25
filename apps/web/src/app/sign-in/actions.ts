'use server';
import { emailSchema, otpSchema } from '@storage/api';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type SignInState = { step: 'email' | 'code'; email: string; error?: string; next: string };

function safeNext(next: FormDataEntryValue | null): string {
  const value = typeof next === 'string' ? next : '/admin';
  // Only same-site paths, never protocol-relative URLs.
  return value.startsWith('/') && !value.startsWith('//') ? value : '/admin';
}

export async function signInAction(prev: SignInState, form: FormData): Promise<SignInState> {
  const next = safeNext(form.get('next'));
  const supabase = await createClient();

  if (prev.step === 'email') {
    const email = emailSchema.safeParse(form.get('email'));
    if (!email.success) return { ...prev, next, error: 'Enter a valid email address.' };
    // Accounts are made in the app, or by inviting someone to the team: never here.
    const { error } = await supabase.auth.signInWithOtp({
      email: email.data,
      options: { shouldCreateUser: false },
    });
    if (error)
      return {
        ...prev,
        next,
        email: email.data,
        error: 'We could not send a code to that address.',
      };
    return { step: 'code', email: email.data, next };
  }

  const code = otpSchema.safeParse(form.get('code'));
  if (!code.success) return { ...prev, next, error: 'Enter the 6-digit code from the email.' };
  const { error } = await supabase.auth.verifyOtp({
    email: prev.email,
    token: code.data,
    type: 'email',
  });
  if (error)
    return { ...prev, next, error: 'That code did not work. Check it, or ask for a new one.' };
  redirect(next);
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/sign-in');
}

export async function signOutOfPlacesAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/sign-in?next=/places');
}
