'use server';
import {
  confirmAuthenticator,
  enterSecondStep,
  otpSchema,
  removeAuthenticator,
  startAuthenticator,
} from '@storage/api';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type SetUpState = {
  error?: string;
  adding?: { id: string; qr: string; secret: string };
};

const NEED_CODE = 'Enter the 6-digit code from your authenticator app.';

/** Someone who has an authenticator gives its code. */
export async function enterAction(_prev: SetUpState, form: FormData): Promise<SetUpState> {
  const code = otpSchema.safeParse(form.get('code'));
  if (!code.success) return { error: NEED_CODE };
  try {
    await enterSecondStep(await createClient(), code.data);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect('/admin');
}

/** First press shows the QR code, the second checks a code from the app that scanned it. */
export async function setUpAction(prev: SetUpState, form: FormData): Promise<SetUpState> {
  const supabase = await createClient();
  if (!prev.adding) {
    try {
      const { id, qr, secret } = await startAuthenticator(supabase);
      return { adding: { id, qr, secret } };
    } catch (e) {
      return { error: errorMessage(e) };
    }
  }
  const code = otpSchema.safeParse(form.get('code'));
  if (!code.success) return { ...prev, error: NEED_CODE };
  try {
    await confirmAuthenticator(supabase, prev.adding.id, code.data);
  } catch (e) {
    return { ...prev, error: errorMessage(e) };
  }
  redirect('/sign-in/second-step?added=1');
}

export async function removeAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Reload the page and try again.' };
  try {
    await removeAuthenticator(await createClient(), id.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  redirect('/sign-in/second-step');
}
