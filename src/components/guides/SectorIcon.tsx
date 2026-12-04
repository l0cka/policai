import type { GuideSlug } from '@/lib/guides';

export const GUIDE_SPOT_IMAGES: Readonly<Record<GuideSlug, { src: string; alt: string }>> = {
  'court-ai-rules': {
    src: '/images/brand/guide-court-ai-rules.webp',
    alt: 'Architectural line illustration of an Australian courthouse portico paired with verified practice note folios',
  },
  'privacy-adm-app-1-7': {
    src: '/images/brand/guide-privacy-adm-app-1-7.webp',
    alt: 'Architectural line illustration of a privacy governance shield paired with policy disclosure folios',
  },
  'financial-services-ai': {
    src: '/images/brand/guide-financial-services-ai.webp',
    alt: 'Architectural line illustration of a stepped prudential ledger paired with governance audit folios',
  },
  'government-ai-frameworks': {
    src: '/images/brand/guide-government-ai-frameworks.webp',
    alt: 'Architectural line illustration of a civic pavilion paired with public-sector AI framework folios',
  },
  'health-and-cyber-ai': {
    src: '/images/brand/guide-health-and-cyber-ai.webp',
    alt: 'Architectural line illustration of a precision clinical and cyber security grid paired with technical standard folios',
  },
};

export function SectorIcon({
  slug,
  size = 24,
  className,
}: {
  slug: GuideSlug;
  size?: number;
  className?: string;
}) {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 36 36',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className,
  };

  switch (slug) {
    case 'court-ai-rules':
      return (
        <svg {...shared}>
          <path d="M6 13.5 18 7l12 6.5" />
          <path d="M8 27h20" />
          <path d="M6 30h24" />
          <path d="M11 14v13M18 14v13M25 14v13" />
          <rect x="15.5" y="10.5" width="5" height="2.2" rx="1" fill="var(--primary)" stroke="none" />
        </svg>
      );
    case 'privacy-adm-app-1-7':
      return (
        <svg {...shared}>
          <path
            d="M18 5 28 9.2v8.1c0 6.3-4.2 11.4-10 13.7-5.8-2.3-10-7.4-10-13.7V9.2L18 5z"
            fill="var(--status-active-bg)"
          />
          <circle cx="18" cy="17.5" r="3.5" stroke="var(--primary)" />
          <path
            d="M12.8 17.5c1.5-2.6 3.2-3.9 5.2-3.9s3.7 1.3 5.2 3.9c-1.5 2.6-3.2 3.9-5.2 3.9s-3.7-1.3-5.2-3.9z"
            stroke="var(--primary)"
          />
        </svg>
      );
    case 'financial-services-ai':
      return (
        <svg {...shared}>
          <rect x="6" y="7" width="17" height="22" rx="2" />
          <path d="M10 13h9M10 18h6M10 23h5" />
          <rect x="18" y="16" width="12" height="13" rx="2" fill="var(--background)" stroke="var(--primary)" />
          <path d="M21 25v-3M24 25v-5M27 25v-2" stroke="var(--primary)" strokeWidth="1.75" />
        </svg>
      );
    case 'government-ai-frameworks':
      return (
        <svg {...shared}>
          <path d="M7 11 18 6l11 5v14l-11 5-11-5V11z" />
          <path d="M7 11l11 5 11-5M18 16v14" />
          <circle cx="18" cy="11" r="2.2" fill="var(--primary)" stroke="none" />
        </svg>
      );
    case 'health-and-cyber-ai':
      return (
        <svg {...shared}>
          <rect x="6.5" y="6.5" width="23" height="23" rx="4" />
          <path d="M18 11.5v13M11.5 18h13" stroke="var(--primary)" strokeWidth="2" />
          <path d="M10 10l2.5 2.5M26 10l-2.5 2.5M10 26l2.5-2.5M26 26l-2.5-2.5" strokeOpacity="0.45" />
        </svg>
      );
  }
}
