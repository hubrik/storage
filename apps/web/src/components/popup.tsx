'use client';
import { useRef } from 'react';

/**
 * A button and the panel it opens. The browser closes the panel on Escape and on a tap elsewhere, and
 * gives the focus back to the button. The panel is placed here, as not every phone can do that in CSS.
 */
export function Popup({
  id,
  label,
  button,
  buttonClass,
  className = '',
  children,
}: {
  id: string;
  /** Read out after what the button shows. */
  label: string;
  button: React.ReactNode;
  buttonClass: string;
  className?: string;
  children: React.ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  return (
    <>
      <button ref={trigger} type="button" popoverTarget={id} className={buttonClass}>
        {button}
        <span className="sr-only">{label}</span>
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        onBeforeToggle={(e) => {
          if (e.newState !== 'open' || !trigger.current || !panel.current) return;
          const at = trigger.current.getBoundingClientRect();
          panel.current.style.top = `${at.bottom + window.scrollY + 8}px`;
          panel.current.style.right = `${document.documentElement.clientWidth - at.right}px`;
        }}
        // Following a link does not load a new page, so the panel would stay open over it.
        onClick={(e) => {
          if ((e.target as Element).closest('a') && panel.current?.matches(':popover-open'))
            panel.current.hidePopover();
        }}
        className={`absolute inset-auto m-0 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-line-strong bg-white p-2 text-ink shadow-lg ${className}`}
      >
        {children}
      </div>
    </>
  );
}
