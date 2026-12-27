'use client';
import { useState } from 'react';
import { plain } from './action-form';

export function CopyButton({
  text,
  what,
  className = plain,
}: {
  text: string;
  what: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : `Copy ${what}`}
    </button>
  );
}
