'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  addFollow,
  emptyFollows,
  policiesMatchingFollows,
  policyMatchesFollow,
  readFollows,
  removeFollow,
  subscribeFollows,
  type Follow,
  type FollowablePolicy,
} from '@/lib/follows';
import { buildFollowsOpml, feedForFollow, type FollowFeed } from '@/lib/feeds';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import { getThemeLabel } from '@/lib/themes';
import { getJurisdictionName, getPolicyTypeName, type Jurisdiction, type PolicyType } from '@/types';

export function FollowControl({
  follow,
  label,
  short = false,
}: {
  follow: Follow;
  label: string;
  short?: boolean;
}) {
  const follows = useSyncExternalStore(subscribeFollows, readFollows, emptyFollows);
  const active = follows.some(
    (item) => item.kind === follow.kind && item.id === follow.id,
  );
  const action = active ? `Unfollow ${label}` : `Follow ${label}`;

  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={short ? action : undefined}
      onClick={() => {
        if (active) removeFollow(follow);
        else addFollow(follow);
      }}
      className="inline-flex h-8 items-center rounded-md border border-input bg-card px-2.5 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] aria-pressed:border-primary/40 aria-pressed:text-primary pointer-coarse:h-11"
    >
      {short ? (active ? 'Following' : 'Follow') : action}
    </button>
  );
}

export interface FollowingPolicy extends FollowablePolicy {
  title: string;
  type: PolicyType;
}

function matchNote(policy: FollowingPolicy, follows: readonly Follow[]): string {
  const notes: string[] = [];
  for (const follow of follows) {
    if (!policyMatchesFollow(policy, follow)) continue;
    if (follow.kind === 'policy') notes.push('This record');
    else if (follow.kind === 'jurisdiction') notes.push(getJurisdictionName(follow.id as Jurisdiction));
    else notes.push(getThemeLabel(follow.id));
  }
  return notes.join(' · ');
}

const subscribeNoop = () => () => {};

function useClientReady(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false);
}

function downloadFollowsOpml(feeds: readonly FollowFeed[]): void {
  const blob = new Blob([buildFollowsOpml(feeds, window.location.origin)], {
    type: 'application/xml;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'policai-following.opml';
  anchor.click();
  URL.revokeObjectURL(url);
}

export function FollowingFeeds() {
  const ready = useClientReady();
  const follows = useSyncExternalStore(subscribeFollows, readFollows, emptyFollows);
  const feeds = follows.flatMap((follow) => feedForFollow(follow) ?? []);
  if (!ready || feeds.length === 0) return null;

  return (
    <section aria-labelledby="follow-feeds">
      <div className="flex min-h-9 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 sm:px-5">
        <h2 id="follow-feeds" className="text-[0.8125rem] font-medium text-foreground">
          Feeds for what you follow
        </h2>
        <p className="max-w-[100ch] text-xs leading-5 text-muted-foreground">
          Subscribe in a feed reader to hear about changes without opening this page. A jurisdiction feed
          lists new developments, including machine detections marked Needs review. A theme feed lists new
          and updated register records.
        </p>
        {feeds.length >= 2 ? (
          <button
            type="button"
            onClick={() => downloadFollowsOpml(feeds)}
            className="inline-flex h-8 self-center items-center rounded-md border border-border bg-card px-2.5 text-[0.8125rem] font-medium text-primary hover:bg-[var(--row-hover)] pointer-coarse:h-11"
          >
            Download OPML
          </button>
        ) : null}
      </div>
      <ul>
        {feeds.map((feed) => (
          <li key={feed.atom} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b border-[var(--rule-hair)] px-4 py-1.5 text-[0.8125rem] sm:px-5">
            <span className="min-w-0 break-words font-medium">{feed.label}</span>
            <span className="flex gap-1.5">
              <a
                href={feed.atom}
                aria-label={`${feed.label}, Atom feed`}
                className="inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-[0.8125rem] font-medium text-primary hover:bg-[var(--row-hover)] pointer-coarse:h-11"
              >
                Atom
              </a>
              <a
                href={feed.json}
                aria-label={`${feed.label}, JSON feed`}
                className="inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-[0.8125rem] font-medium text-primary hover:bg-[var(--row-hover)] pointer-coarse:h-11"
              >
                JSON
              </a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FollowingList({ policies }: { policies: readonly FollowingPolicy[] }) {
  const ready = useClientReady();
  const follows = useSyncExternalStore(subscribeFollows, readFollows, emptyFollows);

  if (!ready) {
    return (
      <p role="status" className="px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">
        Reading follows saved in this browser.
      </p>
    );
  }

  const matches = policiesMatchingFollows(policies, follows)
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title, 'en-AU') || a.id.localeCompare(b.id));

  if (matches.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 px-4 py-10 sm:px-5">
        <p role="status" className="max-w-[72ch] text-[0.8125rem] leading-6 text-muted-foreground">
          {follows.length === 0
            ? 'Nothing followed in this browser yet. '
            : 'No public records match the follows saved in this browser. '}
          Open a record in the register and choose Follow, or filter the register to one jurisdiction or theme
          and follow that.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" className="pointer-coarse:h-11">
            <Link href="/">Browse the register</Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="pointer-coarse:h-11">
            <Link href="/?jurisdiction=federal">Follow a jurisdiction</Link>
          </Button>
        </div>
      </div>
    );
  }

  const auditPackHref = `${AUDIT_URL}/pack?policies=${matches
    .map((policy) => encodeURIComponent(policy.id))
    .join(',')}`;

  return (
    <section aria-labelledby="followed-records">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-1.5 sm:px-5">
        <h2
          id="followed-records"
          className="flex items-center gap-2 text-[0.8125rem] font-medium text-foreground"
        >
          Followed records{' '}
          <span className="font-normal tabular-nums text-muted-foreground">{matches.length}</span>
        </h2>
        {AUDIT_CTA_ENABLED ? (
          <a
            href={auditPackHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center rounded-md border border-border bg-card px-2.5 text-xs font-medium text-primary transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11"
          >
            Export followed records to Audit Pack
          </a>
        ) : null}
      </div>
      <ul>
        {matches.map((policy) => (
          <li
            key={policy.id}
            className="grid min-h-11 min-w-0 gap-x-4 gap-y-0.5 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
          >
            <span className="min-w-0">
              <Link
                href={`/policies/${policy.id}`}
                className="block break-words text-[0.8125rem] font-medium leading-5 text-foreground hover:text-primary"
              >
                {policy.title}
              </Link>
              <span className="block break-words text-xs leading-5 text-muted-foreground">
                {getJurisdictionName(policy.jurisdiction as Jurisdiction)} · {getPolicyTypeName(policy.type)}
              </span>
            </span>
            <span className="break-words text-xs leading-5 text-muted-foreground md:text-right">
              {matchNote(policy, follows)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
