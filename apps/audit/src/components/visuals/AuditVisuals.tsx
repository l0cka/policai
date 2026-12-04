import Link from 'next/link';
import './visuals.css';

export function AuditEditorialShowcase() {
  return (
    <div className="audit-visual-card">
      <div className="audit-visual-head">
        <div>
          <p className="audit-visual-eyebrow">Audit evidence pack</p>
          <h3 className="audit-visual-title">Board-ready provenance dossier</h3>
        </div>
        <span className="audit-visual-meta">PDF · CSV · JSON · Markdown</span>
      </div>
      <div className="audit-editorial-frame">
        <img
          src="/images/brand/audit-dossier-light.webp"
          alt="Policai Audit evidence dossier showing structured Australian AI compliance documentation"
          width={960}
          height={540}
          loading="lazy"
          decoding="async"
          className="audit-showcase-img audit-showcase-img--light"
        />
        <img
          src="/images/brand/audit-hero-dark.webp"
          alt="Policai Audit dark editorial dossier layers representing verified Australian AI governance sources"
          width={960}
          height={540}
          loading="lazy"
          decoding="async"
          className="audit-showcase-img audit-showcase-img--dark"
        />
      </div>
      <div className="audit-visual-foot">
        <span>Every obligation row carries a verbatim quote and SHA-256 fingerprint.</span>
        <Link href="/pack/sample">See sample brief →</Link>
      </div>
    </div>
  );
}

export function ProvenanceDriftDiagram() {
  return (
    <div className="audit-visual-card">
      <div className="audit-visual-head">
        <div>
          <p className="audit-visual-eyebrow">Source-to-system lineage</p>
          <h3 className="audit-visual-title">SHA-256 provenance &amp; regulatory drift pipeline</h3>
        </div>
        <span className="audit-visual-meta">Human-verified · Zero automated rulings</span>
      </div>
      <svg
        viewBox="0 0 700 220"
        className="audit-diagram-svg"
        role="img"
        aria-label="Diagram showing how official Australian sources are SHA-256 fingerprinted and mapped to AI system drift alerts for human review"
      >
        <rect
          x="1"
          y="1"
          width="698"
          height="218"
          rx="8"
          fill="var(--chrome)"
          stroke="var(--border)"
        />
        <g stroke="var(--border)" strokeWidth="1">
          <line x1="0" y1="55" x2="700" y2="55" strokeOpacity="0.45" />
          <line x1="0" y1="110" x2="700" y2="110" strokeOpacity="0.45" />
          <line x1="0" y1="165" x2="700" y2="165" strokeOpacity="0.45" />
        </g>

        <line
          x1="176"
          y1="110"
          x2="254"
          y2="110"
          stroke="var(--primary)"
          strokeWidth="1.8"
          className="audit-flow-line"
        />
        <line
          x1="426"
          y1="110"
          x2="504"
          y2="110"
          stroke="var(--primary)"
          strokeWidth="1.8"
          className="audit-flow-line"
        />

        <g transform="translate(26, 46)">
          <rect
            width="150"
            height="128"
            rx="6"
            fill="var(--card)"
            stroke="var(--border)"
          />
          <rect x="12" y="14" width="66" height="18" rx="9" fill="var(--status-active-bg)" />
          <text x="21" y="26" fontSize="10" fontWeight="600" fill="var(--primary)">
            .GOV.AU
          </text>
          <text x="12" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            Official Source
          </text>
          <text x="12" y="72" fontSize="11" fill="var(--muted-foreground)">
            Daily primary watch
          </text>
          <line x1="12" y1="88" x2="138" y2="88" stroke="var(--border)" />
          <text
            x="12"
            y="108"
            fontSize="10"
            fontFamily="var(--font-mono)"
            fill="var(--muted-foreground)"
          >
            SC Gen 23 · para 9A
          </text>
        </g>

        <g transform="translate(254, 46)">
          <rect
            width="172"
            height="128"
            rx="6"
            fill="var(--card)"
            stroke="var(--primary)"
            strokeWidth="1.5"
          />
          <circle
            cx="148"
            cy="24"
            r="10"
            fill="var(--status-active-bg)"
            className="audit-pulse-ring"
          />
          <circle cx="148" cy="24" r="4" fill="var(--primary)" />
          <text x="14" y="27" fontSize="10" fontWeight="600" fill="var(--primary)">
            SHA-256 PINNED
          </text>
          <text x="14" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            Clause Fingerprint
          </text>
          <rect x="14" y="66" width="144" height="22" rx="4" fill="var(--muted)" />
          <text
            x="21"
            y="80"
            fontSize="10"
            fontFamily="var(--font-mono)"
            fill="var(--foreground)"
          >
            8e87e1ec...4d91a
          </text>
          <text x="14" y="110" fontSize="10.5" fill="var(--muted-foreground)">
            Private Vectorize + R2
          </text>
        </g>

        <g transform="translate(504, 46)">
          <rect
            width="170"
            height="128"
            rx="6"
            fill="var(--card)"
            stroke="var(--border)"
          />
          <rect x="14" y="14" width="84" height="18" rx="9" fill="var(--status-drift-bg)" />
          <text x="22" y="26" fontSize="10" fontWeight="600" fill="var(--alarm)">
            DRIFT ALERT
          </text>
          <text x="14" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            AI System Impact
          </text>
          <text x="14" y="72" fontSize="11" fill="var(--muted-foreground)">
            Litigation Copilot
          </text>
          <rect x="14" y="86" width="142" height="26" rx="4" fill="var(--status-active-bg)" />
          <text x="22" y="103" fontSize="10.5" fontWeight="500" fill="var(--primary)">
            Human review queued
          </text>
        </g>
      </svg>
      <div className="audit-visual-foot">
        <span>Nightly Sydney sync diffs primary sources against pinned workspace responses.</span>
        <Link href="/demo">Explore live sample →</Link>
      </div>
    </div>
  );
}

export function DocumentScanAnimation({ active = false }: { active?: boolean }) {
  return (
    <div className="audit-scan-wrap">
      <svg
        viewBox="0 0 460 220"
        className="audit-diagram-svg"
        role="img"
        aria-label="Illustration of draft policy paragraphs being matched against verified Australian obligations"
      >
        <rect
          x="1"
          y="1"
          width="458"
          height="218"
          rx="8"
          fill="var(--chrome)"
          stroke="var(--border)"
        />

        <g transform="translate(36, 26)">
          <rect
            width="172"
            height="168"
            rx="6"
            fill="var(--card)"
            stroke="var(--border)"
          />
          <text x="16" y="26" fontSize="10" fontWeight="600" fill="var(--muted-foreground)">
            DRAFT POLICY.PDF
          </text>
          <rect x="16" y="40" width="128" height="7" rx="3.5" fill="var(--muted)" />
          <rect x="16" y="55" width="140" height="7" rx="3.5" fill="var(--muted)" />
          <rect x="16" y="70" width="104" height="7" rx="3.5" fill="var(--muted)" />
          <rect
            x="16"
            y="92"
            width="140"
            height="20"
            rx="4"
            fill="var(--status-drift-bg)"
            stroke="var(--alarm)"
            strokeOpacity="0.45"
          />
          <rect
            x="22"
            y="99"
            width="96"
            height="6"
            rx="3"
            fill="var(--alarm)"
            fillOpacity="0.55"
          />
          <rect x="16" y="124" width="132" height="7" rx="3.5" fill="var(--muted)" />
          <rect x="16" y="139" width="112" height="7" rx="3.5" fill="var(--muted)" />
          <g className={active ? 'audit-scan-beam audit-scan-beam--active' : 'audit-scan-beam'}>
            <rect
              x="8"
              y="34"
              width="156"
              height="22"
              rx="3"
              fill="var(--primary)"
              fillOpacity="0.12"
            />
            <line x1="8" y1="45" x2="164" y2="45" stroke="var(--primary)" strokeWidth="2" />
          </g>
        </g>

        <line
          x1="214"
          y1="110"
          x2="246"
          y2="110"
          stroke="var(--primary)"
          strokeWidth="1.8"
          className="audit-flow-line"
        />

        <g transform="translate(250, 36)">
          <rect
            width="176"
            height="68"
            rx="6"
            fill="var(--card)"
            stroke="var(--alarm)"
            strokeOpacity="0.6"
          />
          <circle cx="16" cy="20" r="4" fill="var(--alarm)" />
          <text x="27" y="24" fontSize="11" fontWeight="600" fill="var(--foreground)">
            Attention required
          </text>
          <text x="14" y="42" fontSize="10" fill="var(--muted-foreground)">
            Matched para 2 → SC Gen 23
          </text>
          <text
            x="14"
            y="56"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fill="var(--primary)"
          >
            SHA-256 verified quote
          </text>

          <rect y="80" width="176" height="68" rx="6" fill="var(--card)" stroke="var(--border)" />
          <circle cx="16" cy="100" r="4" fill="var(--trust)" />
          <text x="27" y="104" fontSize="11" fontWeight="600" fill="var(--foreground)">
            Addressed in draft
          </text>
          <text x="14" y="122" fontSize="10" fill="var(--muted-foreground)">
            Matched para 4 → APP 1.7
          </text>
          <text
            x="14"
            y="136"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fill="var(--muted-foreground)"
          >
            Private in-Worker match
          </text>
        </g>
      </svg>
    </div>
  );
}

export function AuditFeatureIcon({ kind }: { kind: 'doc-review' | 'ai-systems' }) {
  if (kind === 'doc-review') {
    return (
      <span className="audit-feature-icon-box" aria-hidden="true">
        <svg
          viewBox="0 0 36 36"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="audit-feature-icon"
        >
          <path d="M9 6h12l6 6v18H9V6z" />
          <path d="M21 6v6h6" />
          <path d="M13 17h10M13 21.5h7" />
          <path d="M7 14h22" stroke="var(--primary)" strokeWidth="1.8" />
          <circle
            cx="24"
            cy="24"
            r="3.2"
            fill="var(--status-active-bg)"
            stroke="var(--primary)"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className="audit-feature-icon-box" aria-hidden="true">
      <svg
        viewBox="0 0 36 36"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="audit-feature-icon"
      >
        <rect
          x="6"
          y="7"
          width="11"
          height="9"
          rx="2"
          fill="var(--status-active-bg)"
          stroke="var(--primary)"
        />
        <rect x="20" y="7" width="10" height="9" rx="2" />
        <rect x="6" y="20" width="10" height="9" rx="2" />
        <rect x="20" y="20" width="10" height="9" rx="2" />
        <path d="M17 11.5h3M11 16v4M25 16v4" stroke="var(--primary)" />
      </svg>
    </span>
  );
}
