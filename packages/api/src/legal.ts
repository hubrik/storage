import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const legalKindSchema = z.enum(['agreement', 'privacy', 'buyer_terms', 'app_terms']);
export type LegalKind = z.infer<typeof legalKindSchema>;

export const legalDocumentSchema = z.object({
  kind: legalKindSchema,
  version: z.number().int(),
  title: z.string(),
  body: z.string(),
  /** Not checked by a lawyer yet. */
  draft: z.boolean(),
  published_at: z.string(),
});
export type LegalDocument = z.infer<typeof legalDocumentSchema>;

/** The version in force. Anyone may read it, signed in or not. */
export async function getLegalDocument(db: StorageClient, kind: LegalKind): Promise<LegalDocument> {
  const { data, error } = await db
    .from('legal_documents')
    .select('kind, version, title, body, draft, published_at')
    .eq('kind', kind)
    .order('version', { ascending: false })
    .limit(1)
    .single();
  if (error) fail(error);
  return legalDocumentSchema.parse(data);
}

/** The storage agreement, when this customer still has to accept the version in force. */
export async function agreementToAccept(
  db: StorageClient,
  userId: string,
): Promise<LegalDocument | null> {
  const agreement = await getLegalDocument(db, 'agreement');
  const { data, error } = await db
    .from('agreement_acceptances')
    .select('version')
    .eq('customer_id', userId)
    .eq('version', agreement.version)
    .maybeSingle();
  if (error) fail(error);
  return data ? null : agreement;
}

export async function acceptAgreement(db: StorageClient, version: number) {
  const { error } = await db.rpc('accept_agreement', { p_version: version });
  if (error) fail(error);
}

/** For one order of the plan, right before paying. For now it is only sold in British Columbia. */
export async function acceptAppTerms(db: StorageClient, version: number, livesInBc: boolean) {
  const { error } = await db.rpc('accept_app_terms', { p_version: version, p_in_bc: livesInBc });
  if (error) fail(error);
}

/** They say that they are 19 or older. Everyone with an account says so once. */
export async function confirmAdult(db: StorageClient) {
  const { error } = await db.rpc('confirm_adult');
  if (error) fail(error);
}

export type Business = {
  business_name: string | null;
  business_address: string | null;
  support_email: string | null;
  support_phone: string | null;
};

/** Who sells the plan. Null until an admin fills it in. */
export async function getBusiness(db: StorageClient): Promise<Business> {
  const { data, error } = await db
    .from('storefront_settings')
    .select('business_name, business_address, support_email, support_phone')
    .single();
  if (error) fail(error);
  return data;
}

export const publishLegalSchema = z.object({
  kind: legalKindSchema,
  title: z.string().trim().min(3, 'Give it a title').max(120),
  body: z.string().trim().min(20, 'Paste the full text').max(60_000, 'That text is too long'),
  draft: z.boolean(),
});

/** Admins only. Customers are asked to accept a new agreement the next time they book. */
export async function publishLegalDocument(
  db: StorageClient,
  input: z.input<typeof publishLegalSchema>,
): Promise<number> {
  const p = publishLegalSchema.parse(input);
  const { data, error } = await db.rpc('publish_legal_document', {
    p_kind: p.kind,
    p_title: p.title,
    p_body: p.body,
    p_draft: p.draft,
  });
  if (error) fail(error);
  return data;
}

/** Where to write about privacy; null until an admin fills it in. */
export async function getPrivacyEmail(db: StorageClient): Promise<string | null> {
  const { data, error } = await db.from('storefront_settings').select('privacy_email').single();
  if (error) fail(error);
  return data.privacy_email;
}

/** What has to finish before the signed-in customer can delete their account. Empty: nothing. */
export async function getDeletionBlockers(db: StorageClient): Promise<string[]> {
  const { data, error } = await db.rpc('account_deletion_blockers');
  if (error) fail(error);
  return data;
}

/** Deletes the signed-in customer's account for good. */
export async function deleteAccount(db: StorageClient) {
  await invoke(db, 'delete-account', { confirm: true });
}
