import type { Metadata } from 'next';
import { DevelopmentsBrowser } from '@/components/developments-browser';
import { getDevelopments } from '@/lib/data-service';
import { toDevelopmentRow } from '@/lib/development-row';
import { getDevelopmentStream } from '@/lib/development-streams';
import { WATCH_SOURCES } from '@/lib/pipeline/sources';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';

export const revalidate = 3600;

const DEVELOPMENTS_TITLE = 'Australian AI policy developments';
const DEVELOPMENTS_DESCRIPTION =
  'Confirmed Australian AI policy developments and automated collector radar leads detected on official government sources.';

export const metadata: Metadata = {
  title: DEVELOPMENTS_TITLE,
  description: DEVELOPMENTS_DESCRIPTION,
  alternates: pageAlternates('/developments'),
  ...pageSocialMeta({
    title: DEVELOPMENTS_TITLE,
    description: DEVELOPMENTS_DESCRIPTION,
    path: '/developments',
  }),
};

export default async function DevelopmentsPage() {
  const developments = await getDevelopments();
  const visible = developments.filter((development) => development.status !== 'dismissed');
  const streamById = Object.fromEntries(
    visible.map((development) => [
      development.id,
      getDevelopmentStream(development, WATCH_SOURCES),
    ]),
  );

  return (
    <DevelopmentsBrowser
      developments={visible.map(toDevelopmentRow)}
      streamById={streamById}
    />
  );
}
