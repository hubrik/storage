'use client';
import { formatCents, parsePrice } from '@storage/core';
import { useId } from 'react';
import { control } from '@/components/action-form';

/** A price as it is typed. The form reads it with `parsePrice`, the same as this does. */
export function PriceField({
  label,
  text,
  onChange,
  min,
  optional,
}: {
  label: string;
  text: string;
  onChange: (text: string) => void;
  /** From Settings: a sale below it is not worth doing. */
  min: number;
  /** It may be left empty. */
  optional?: boolean;
}) {
  const id = useId();
  const wrong = parsePrice(text, min) == null && !(optional && !text.trim());
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <span aria-hidden className="font-semibold">
          $
        </span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          maxLength={9}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          className={`${control} w-32`}
        />
      </div>
      {wrong && (
        <p id={`${id}-wrong`} className="text-sm text-danger">
          Type a price of {formatCents(min)} or more.
        </p>
      )}
    </div>
  );
}
