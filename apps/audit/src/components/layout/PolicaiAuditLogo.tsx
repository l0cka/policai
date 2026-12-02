export interface PolicaiAuditLogoProps {
  className?: string;
  withEditionBadge?: boolean;
}

export function PolicaiAuditLogo({
  className,
  withEditionBadge = true,
}: PolicaiAuditLogoProps) {
  const classes = ['brand-lockup', className ?? ''].filter(Boolean).join(' ');
  return (
    <span className={classes}>
      <svg
        viewBox="0 0 64 76"
        fill="currentColor"
        aria-hidden="true"
        className="brand-mark"
      >
        <path d="M5 17 35 2v8L12 22v45l-7-4z" />
        <path d="M17 23 45 9v10L26 29v43l-9 4z" />
        <path d="M46 24c13 0 19 10 17 22-2 12-11 17-22 17H30l10-8c4-3 6-7 6-12z" />
      </svg>
      <span className="brand-wordmark">policai</span>
      {withEditionBadge ? (
        <>
          <span aria-hidden="true" className="brand-divider" />
          <span className="brand-edition">AUDIT</span>
        </>
      ) : null}
    </span>
  );
}
