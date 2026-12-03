import { ImageResponse } from 'next/og';
import { SITE_SHARE_IMAGE } from '../lib/site-meta';

export const alt = SITE_SHARE_IMAGE.alt;
export const size = { width: SITE_SHARE_IMAGE.width, height: SITE_SHARE_IMAGE.height };
export const contentType = 'image/png';

const GROUND = '#131517';
const INK = '#e6e8ea';
const ACCENT = '#7fd1a8';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: size.width, height: size.height, display: 'flex', background: GROUND, color: INK }}>
        <div style={{ width: 28, height: size.height, background: ACCENT }} />
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '72px 80px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', fontSize: 92, lineHeight: 1, letterSpacing: -3 }}>
            policai
            <span style={{ fontSize: 48, color: ACCENT, marginLeft: 16, letterSpacing: 0 }}>A2J</span>
          </div>
          <div style={{ width: 72, height: 6, background: ACCENT, marginTop: 28, marginBottom: 28 }} />
          <div style={{ fontSize: 40, color: ACCENT }}>Australian access to justice monitor</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
