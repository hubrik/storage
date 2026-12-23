// Who made a thing and which model it is, kept apart by how sure that is. What Claude read on the
// thing is a fact to fill in. What it only recognises is a guess: apps show it as one, and it is
// saved only when a person says it is right.
import { z } from 'npm:zod@4';

export const makeFields = {
  brand: z
    .string()
    .nullable()
    .describe('The maker, only when its name or logo can be seen on the thing. Else null'),
  model: z
    .string()
    .nullable()
    .describe(
      'The model name or number, without the brand, only when it can be read on the thing. Else null',
    ),
  maybe_brand: z
    .string()
    .nullable()
    .describe('When brand is null: the likely maker, from the shape and design. Null when unsure'),
  maybe_model: z
    .string()
    .nullable()
    .describe(
      'When model is null: the likely model, without the brand, from the shape and design. Null when several would fit',
    ),
};

export const MAKE_RULES = `- Look for the brand and model of everything: logos, printed names, tags, labels and model numbers. brand and model are only for what you can see written or as a logo on the thing itself, spelled the way the maker spells it.
- When you recognise the thing by its shape and design but cannot read it, use maybe_brand and maybe_model instead. Give one only if you would bet on it. Most plain things have neither, and null is a good answer: a wrong model misleads a buyer.
- Never put a guessed brand or model in the name.`;

const clean = (value: string | null, max: number) => value?.trim().slice(0, max) || null;

export function readMake(m: {
  brand: string | null;
  model: string | null;
  maybe_brand: string | null;
  maybe_model: string | null;
}) {
  const brand = clean(m.brand, 60);
  const model = clean(m.model, 80);
  return {
    brand,
    model,
    maybe_brand: brand ? null : clean(m.maybe_brand, 60),
    maybe_model: model ? null : clean(m.maybe_model, 80),
  };
}
