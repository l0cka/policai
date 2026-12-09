import Link from 'next/link';
import './beta.css';

export function BetaPreviewBanner({ context }: { context: string }) {
  return (
    <div className="beta-preview-banner" role="status">
      <div className="beta-preview-banner-main">
        <span className="beta-pill">
          <span className="beta-pill-dot" aria-hidden="true" />
          Private beta preview
        </span>
        <span>{context}</span>
      </div>
      <div className="beta-preview-banner-actions">
        <Link href="/#beta-access" className="beta-preview-banner-link">
          Enter beta code →
        </Link>
        <a
          href="mailto:audit@policai.org?subject=Policai%20Audit%20Private%20Beta%20Access"
          className="beta-preview-banner-link"
        >
          Request early access
        </a>
      </div>
    </div>
  );
}
