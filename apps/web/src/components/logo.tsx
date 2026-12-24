import { APP_NAME, logo, logoColors } from '@storage/ui';

/** The STOR.IST logo. Set its size with a height class; the width follows, and has to be at least 160 px (h-9). */
export function Logo({ className, label = APP_NAME }: { className?: string; label?: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${logo.width} ${logo.height}`}
      className={className}
    >
      <path d={logo.letters} fill={logoColors.letters} fillRule="evenodd" />
      <path d={logo.cube} fill={logoColors.cube} fillRule="evenodd" />
    </svg>
  );
}
