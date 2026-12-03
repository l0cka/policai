import { ImageResponse } from 'next/og';
import { SITE_NAME, SITE_SHARE_IMAGE } from '@/lib/site-seo';

export const alt = SITE_SHARE_IMAGE.alt;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const GROUND = '#131517';
const INK = '#e6e8ea';
const ACCENT = '#7fd1a8';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: size.width,
          height: size.height,
          display: 'flex',
          background: GROUND,
          color: INK,
        }}
      >
        <div style={{ width: 28, height: size.height, background: ACCENT }} />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '72px 80px',
          }}
        >
          <div style={{ fontSize: 92, lineHeight: 1, letterSpacing: -3 }}>{SITE_NAME}</div>
          <div
            style={{
              width: 72,
              height: 6,
              background: ACCENT,
              marginTop: 28,
              marginBottom: 28,
            }}
          />
          <div style={{ fontSize: 40, color: ACCENT }}>
            Australian AI policy register
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
