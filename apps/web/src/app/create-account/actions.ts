'use server';
import {
  emailSchema,
  myDetailsSchema,
  otpSchema,
  sendEmailCode,
  verifyEmailCode,
} from '@storage/api';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type CreateState = {
  step: 'details' | 'code';
  name: string;
  email: string;
  error?: string;
};

/** Sends a code to a new customer's email, then signs them in with it. Someone who has an account is signed in to it. */
export async function createAccountAction(prev: CreateState, form: FormData): Promise<CreateState> {
  const supabase = await createClient();

  if (prev.step === 'details' || form.get('again')) {
    const again = prev.step === 'code';
    const typed = {
      name: again ? prev.name : String(form.get('name') ?? ''),
      email: again ? prev.email : String(form.get('email') ?? ''),
    };
    const name = myDetailsSchema.shape.full_name.safeParse(typed.name);
    if (!name.success) return { step: 'details', ...typed, error: name.error.issues[0]!.message };
    const email = emailSchema.safeParse(typed.email);
    if (!email.success) return { step: 'details', ...typed, error: 'Enter a valid email address.' };
    try {
      await sendEmailCode(supabase, email.data, true, name.data);
    } catch (e) {
      return {
        step: prev.step,
        ...typed,
        error: e instanceof Error ? e.message : 'We could not send the code. Try again.',
      };
    }
    return { step: 'code', name: name.data, email: email.data };
  }

  const code = otpSchema.safeParse(form.get('code'));
  if (!code.success) return { ...prev, error: 'Enter the 6-digit code from the email.' };
  try {
    await verifyEmailCode(supabase, prev.email, code.data);
  } catch {
    return { ...prev, error: 'That code did not work. Check it, or ask for a new one.' };
  }
  redirect('/stuff');
}
