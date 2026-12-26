'use client';
import { CODE_LENGTH, nextCode } from '@storage/core';
import { useEffect, useRef, useState } from 'react';

/**
 * The emailed code, shown as six boxes. Underneath is one ordinary field, so pasting, the
 * browser's code suggestion and screen readers work as they do anywhere else.
 */
export function CodeInput({
  value,
  onChange,
  autoSubmit = false,
}: {
  value: string;
  onChange: (code: string) => void;
  /** Submit the form as soon as the sixth digit is in. */
  autoSubmit?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(value);
  useEffect(() => {
    if (value === seen.current) return;
    seen.current = value;
    if (autoSubmit && value.length === CODE_LENGTH) input.current?.form?.requestSubmit();
  }, [value, autoSubmit]);
  const active = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">
      6-digit code
      <span className="relative block h-14 max-w-96">
        {/* No maxLength: it would cut "123 456" short before the space is dropped. */}
        <input
          ref={input}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          required
          value={value}
          onChange={(e) => onChange(nextCode(value, e.target.value))}
          // The digits are not drawn where the cursor is, so keep it after the last one.
          onSelect={(e) => {
            const { selectionStart, selectionEnd, value: text } = e.currentTarget;
            if (selectionStart === selectionEnd && selectionEnd !== text.length)
              e.currentTarget.setSelectionRange(text.length, text.length);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="absolute inset-0 size-full bg-transparent text-base text-transparent caret-transparent outline-none! selection:bg-transparent autofill:[-webkit-text-fill-color:transparent]"
        />
        <span aria-hidden className="pointer-events-none absolute inset-0 flex gap-2">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <span
              key={i}
              className={`flex flex-1 items-center justify-center rounded-lg bg-white text-2xl ${
                focused && i === active ? 'border-2 border-green' : 'border border-field'
              }`}
            >
              {value[i]}
            </span>
          ))}
        </span>
      </span>
    </label>
  );
}
