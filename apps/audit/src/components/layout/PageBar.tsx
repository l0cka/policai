import type { ReactNode } from 'react';

export interface PageBarProps {
  title: string;
  count?: ReactNode;
  breadcrumb?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function PageBar({ title, count, breadcrumb, actions, children }: PageBarProps) {
  return (
    <header className="page-bar">
      <div className="page-bar-row">
        <div className="page-bar-heading">
          {breadcrumb ? (
            <nav aria-label="Breadcrumb" className="page-bar-crumbs">
              {breadcrumb}
            </nav>
          ) : null}
          <h1 className="page-bar-title">{title}</h1>
          {count ? <span className="page-bar-count">{count}</span> : null}
        </div>
        {actions ? (
          <div className="page-bar-actions" data-print-hidden>
            {actions}
          </div>
        ) : null}
      </div>
      {children}
    </header>
  );
}
