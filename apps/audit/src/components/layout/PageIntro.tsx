import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: ReactNode;
  title: string;
  lead?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  rule?: 'heavy' | 'hair' | 'none';
  className?: string;
}

export function PageIntro({
  eyebrow,
  title,
  lead,
  meta,
  actions,
  rule = 'heavy',
  className,
}: PageIntroProps) {
  const ruleClass =
    rule === 'heavy'
      ? 'page-intro-block--heavy'
      : rule === 'hair'
        ? 'page-intro-block--hair'
        : '';
  const classes = ['page-intro-block', ruleClass, className ?? ''].filter(Boolean).join(' ');

  return (
    <header className={classes}>
      <div className="page-intro-row">
        <div className="page-intro-copy">
          {eyebrow ? <p className="page-eyebrow">{eyebrow}</p> : null}
          <h1 className="page-title">{title}</h1>
          {lead ? <p className="page-intro-lead">{lead}</p> : null}
          {meta ? <p className="page-intro-meta">{meta}</p> : null}
        </div>
        {actions ? (
          <div className="page-intro-actions" data-print-hidden>
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
