import './provenance-pipeline.css';

export function ProvenancePipelineSvg({
  sourceCount,
  recordCount,
}: {
  sourceCount: number;
  recordCount: number;
}) {
  return (
    <figure className="provenance-figure">
      <svg
        viewBox="0 0 700 220"
        className="provenance-svg"
        role="img"
        aria-label="Policai SHA-256 verification and drift detection pipeline from official sources to editorial review"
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
        <g stroke="var(--border)" strokeWidth="1" strokeOpacity="0.45">
          <line x1="0" y1="55" x2="700" y2="55" />
          <line x1="0" y1="110" x2="700" y2="110" />
          <line x1="0" y1="165" x2="700" y2="165" />
        </g>

        <line
          x1="176"
          y1="110"
          x2="254"
          y2="110"
          stroke="var(--primary)"
          strokeWidth="1.8"
          className="provenance-flow-line"
        />
        <line
          x1="426"
          y1="110"
          x2="504"
          y2="110"
          stroke="var(--primary)"
          strokeWidth="1.8"
          className="provenance-flow-line"
        />

        <g transform="translate(26, 46)">
          <rect width="150" height="128" rx="6" fill="var(--card)" stroke="var(--border)" />
          <rect x="12" y="14" width="66" height="18" rx="9" fill="var(--status-active-bg)" />
          <text x="21" y="26" fontSize="10" fontWeight="600" fill="var(--primary)">
            .GOV.AU
          </text>
          <text x="12" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            Official Source
          </text>
          <text x="12" y="72" fontSize="11" fill="var(--muted-foreground)">
            {sourceCount} watch sources
          </text>
          <line x1="12" y1="88" x2="138" y2="88" stroke="var(--border)" />
          <text x="12" y="108" fontSize="10" fontFamily="var(--font-mono)" fill="var(--muted-foreground)">
            Policai/1.0 crawler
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
          <circle cx="148" cy="24" r="10" fill="var(--status-active-bg)" className="provenance-pulse-ring" />
          <circle cx="148" cy="24" r="4" fill="var(--primary)" />
          <text x="14" y="27" fontSize="10" fontWeight="600" fill="var(--primary)">
            SHA-256 PINNED
          </text>
          <text x="14" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            Clause Fingerprint
          </text>
          <rect x="14" y="66" width="144" height="22" rx="4" fill="var(--muted)" />
          <text x="21" y="80" fontSize="10" fontFamily="var(--font-mono)" fill="var(--foreground)">
            8e87e1ec...4d91a
          </text>
          <text x="14" y="110" fontSize="10.5" fill="var(--muted-foreground)">
            {recordCount} verified records
          </text>
        </g>

        <g transform="translate(504, 46)">
          <rect width="170" height="128" rx="6" fill="var(--card)" stroke="var(--border)" />
          <rect x="14" y="14" width="96" height="18" rx="9" fill="var(--status-proposed-bg)" />
          <text x="22" y="26" fontSize="10" fontWeight="600" fill="var(--caution)">
            HUMAN REVIEW
          </text>
          <text x="14" y="54" fontSize="12.5" fontWeight="600" fill="var(--foreground)">
            Passkey Approval
          </text>
          <text x="14" y="72" fontSize="11" fill="var(--muted-foreground)">
            Git-backed register
          </text>
          <rect x="14" y="86" width="142" height="26" rx="4" fill="var(--status-active-bg)" />
          <text x="22" y="103" fontSize="10.5" fontWeight="500" fill="var(--primary)">
            Published &amp; diffed
          </text>
        </g>
      </svg>
      <figcaption className="provenance-figure-caption">
        Every public record links to an official primary source, records a SHA-256 fingerprint, and
        requires human editorial approval before register publication.
      </figcaption>
    </figure>
  );
}
