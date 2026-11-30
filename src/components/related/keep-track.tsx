import Link from 'next/link';
import { FollowControl } from '@/components/follow-control';
import { feedForFollow } from '@/lib/feeds';
import type { LabelledFollow } from '@/lib/next-step';

export function KeepTrack({
  follows,
  feed,
}: {
  follows: LabelledFollow[];
  feed: { href: string; label: string };
}) {
  const scopedFeeds = follows.flatMap(({ follow }) => feedForFollow(follow) ?? []);
  return (
    <section aria-labelledby="keep-track" className="mt-10 max-w-[44rem] border-t-2 border-[var(--rule-heavy)] pt-4">
      <h2 id="keep-track" className="section-title">
        Keep track
      </h2>
      <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
        Follow to gather the records on your{' '}
        <Link href="/following" className="text-primary underline underline-offset-4 hover:no-underline">
          Following
        </Link>{' '}
        page. Follows stay in this browser and nothing is emailed.
      </p>
      {follows.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {follows.map(({ follow, label }) => (
            <FollowControl key={`${follow.kind}:${follow.id}`} follow={follow} label={label} />
          ))}
        </div>
      ) : null}
      <ul aria-label="Feeds" className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li>
          <a href={feed.href} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 hover:no-underline">
            {feed.label}
          </a>
        </li>
        {scopedFeeds.map((scoped) => (
          <li key={scoped.atom}>
            <a href={scoped.atom} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 hover:no-underline">
              {scoped.label} feed
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
