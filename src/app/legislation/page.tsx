import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PageIntro } from '@/components/layout';
import { ArrowUpRight } from 'lucide-react';
import { ListRow, reviewLabel } from '@/components/list-row';
import { StatusDot } from '@/components/policy-indicators';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { precisionDateTime } from '@/lib/this-week';
import { sydneyCalendarDate } from '@/lib/calendar-date';
import { getPolicies } from '@/lib/data-service';
import {
  beforeParliament,
  comingUp,
  isLegislativeRecord,
  LEGISLATIVE_STAGE_NAMES,
  madeLaws,
  recentlyMade,
  type BillInParliament,
  type DatedEntry,
} from '@/lib/legislation/overview';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';
import { getJurisdictionName, getPolicyTypeName } from '@/types';

export const revalidate = 3600;

const RECENT_DAYS = 90;
const LEGISLATION_TITLE = 'AI legislation in Australian Parliaments';
const LEGISLATION_DESCRIPTION =
  'AI-related bills before each Australian Parliament, upcoming commencements and deadlines, and recently made Acts and instruments, each from its official source.';

export const metadata: Metadata = {
  title: LEGISLATION_TITLE,
  description: LEGISLATION_DESCRIPTION,
  alternates: pageAlternates('/legislation'),
  ...pageSocialMeta({
    title: LEGISLATION_TITLE,
    description: LEGISLATION_DESCRIPTION,
    path: '/legislation',
  }),
};

function ChamberBar({ bill }: { bill: BillInParliament }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {Array.from({ length: bill.chambers }, (_, index) => (
          <span
            key={index}
            className={
              index < bill.chambersPassed
                ? 'h-1.5 w-3 rounded-full bg-primary'
                : 'h-1.5 w-3 rounded-full border border-border'
            }
          />
        ))}
      </span>
      <span>
        <span className="sr-only">Passed </span>
        {bill.chambersPassed} of {bill.chambers} {bill.chambers === 1 ? 'chamber' : 'chambers'}
      </span>
    </span>
  );
}

function SourceLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline"
    >
      Source
      <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
    </a>
  );
}

function stageText(entry: DatedEntry): string {
  return entry.detail ? `${entry.label}: ${entry.detail}` : entry.label;
}

function LegislativeRow({
  entry,
  kind,
  summary = stageText(entry),
}: {
  entry: DatedEntry;
  kind: ReactNode;
  summary?: ReactNode;
}) {
  const { record } = entry;
  return (
    <ListRow
      marker={<StatusDot status={record.status} dates={record.dates} />}
      title={record.title}
      action={{ kind: 'link', href: `/policies/${record.id}` }}
      review={reviewLabel(record.verification.status)}
      summary={<span title={stageText(entry)}>{summary}</span>}
      links={<SourceLink href={entry.sourceUrl} />}
      kind={kind}
      place={getJurisdictionName(record.jurisdiction)}
      date={{
        label: formatPolicyDate({ type: 'published', date: entry.date, precision: entry.precision }, { short: true }),
        dateTime: precisionDateTime(entry.date, entry.precision),
      }}
    />
  );
}

function Section({
  id,
  title,
  count,
  intro,
  empty,
  children,
}: {
  id: string;
  title: string;
  count: number;
  intro: string;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-20">
      <div className="flex min-h-9 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 sm:px-5">
        <h2 id={`${id}-heading`} className="flex items-baseline gap-2 text-[0.8125rem] font-medium text-foreground">
          {title}{' '}
          <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
        </h2>
        <p className="text-xs text-muted-foreground">{intro}</p>
      </div>
      {count > 0 ? (
        <div>{children}</div>
      ) : (
        <p className="border-b border-[var(--rule-hair)] px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">{empty}</p>
      )}
    </section>
  );
}

const JUMP =
  'inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11';

export default async function LegislationPage() {
  const records = (await getPolicies()).filter(isLegislativeRecord);
  const today = sydneyCalendarDate(new Date());
  const bills = beforeParliament(records);
  const upcoming = comingUp(records, today);
  const made = recentlyMade(records, today, RECENT_DAYS);
  const laws = madeLaws(records);

  return (
    <div>
      <PageIntro
        title="Legislation"
        meta={`${records.length} legislative records`}
        description="AI-related bills, Acts and legislative instruments in the register, tracked through Parliament from their official pages. Every stage links to its source."
        actions={
          <nav aria-label="On this page" className="flex flex-wrap items-center gap-1.5">
            <a href="#before-parliament" className={JUMP}>
              {bills.length} before Parliament
            </a>
            <a href="#coming-up" className={JUMP}>
              {upcoming.length} coming up
            </a>
            <a href="#recently-made" className={JUMP}>
              {made.length} recently made
            </a>
            <a href="#laws" className={JUMP}>
              {laws.length} {laws.length === 1 ? 'law' : 'laws'} made
            </a>
            <a href="/api/legislation" className={`${JUMP} text-muted-foreground`}>
              API
            </a>
          </nav>
        }
      />

      <Section
        id="before-parliament"
        title="Before Parliament"
        count={bills.length}
        intro="Bills not yet passed, Commonwealth first, with each bill's latest stage."
        empty="No AI-related bill in the register is before a Parliament."
      >
        {bills.map((bill) => (
          <LegislativeRow key={bill.record.id} entry={bill.last} kind={<ChamberBar bill={bill} />} />
        ))}
      </Section>

      <Section
        id="coming-up"
        title="Coming up"
        count={upcoming.length}
        intro="Committee report dates, disallowance window ends and scheduled commencements, soonest first."
        empty="No upcoming legislative dates in the register."
      >
        {upcoming.map((entry) => (
          <LegislativeRow
            key={`${entry.record.id}-${entry.label}-${entry.date}`}
            entry={entry}
            kind={getPolicyTypeName(entry.record.type)}
          />
        ))}
      </Section>

      <Section
        id="recently-made"
        title="Recently made"
        count={made.length}
        intro={`Acts assented, instruments registered and laws commenced in the last ${RECENT_DAYS} days.`}
        empty={`Nothing assented, registered or commenced in the last ${RECENT_DAYS} days.`}
      >
        {made.map((entry) => (
          <LegislativeRow
            key={`${entry.record.id}-${entry.label}-${entry.date}`}
            entry={entry}
            kind={getPolicyTypeName(entry.record.type)}
          />
        ))}
      </Section>

      <Section
        id="laws"
        title="Laws made"
        count={laws.length}
        intro="Every AI-related Act and instrument in the register that has been made, in force or awaiting commencement, Commonwealth first, with its latest stage."
        empty="No AI-related Act or instrument in the register has been made yet."
      >
        {laws.map((law) => (
          <LegislativeRow
            key={law.record.id}
            entry={law.last}
            kind={LEGISLATIVE_STAGE_NAMES[law.stage]}
            summary={
              <>
                {getPolicyTypeName(law.record.type)}
                <span className="ml-3">{stageText(law.last)}</span>
              </>
            }
          />
        ))}
      </Section>
    </div>
  );
}
