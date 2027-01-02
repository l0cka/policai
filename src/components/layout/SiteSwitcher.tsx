import { cn } from '@/lib/utils';
import { POLICAI_SITES } from '@/lib/site-nav';

export function SiteSwitcher({
  className,
  showDescription = true,
}: {
  className?: string;
  showDescription?: boolean;
}) {
  const currentSite = POLICAI_SITES.find((site) => site.current);
  return (
    <>
      <nav
        aria-label="Policai sites"
        className={cn('grid grid-flow-col auto-cols-fr gap-0.5 rounded-lg bg-border p-0.5', className)}
      >
        {POLICAI_SITES.map((site) => (
          <a
            key={site.href}
            href={site.href}
            title={`${site.label}: ${site.description}`}
            aria-current={site.current ? 'true' : undefined}
            className={cn(
              'flex h-[30px] items-center justify-center rounded-md text-compact font-medium transition-colors duration-[var(--dur-fast)] pointer-coarse:h-11',
              site.current
                ? 'bg-background text-foreground'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            {site.label}
          </a>
        ))}
      </nav>
      {showDescription && currentSite ? (
        <p className="-mt-2 px-1 text-micro leading-4 text-muted-foreground">
          {currentSite.description}
        </p>
      ) : null}
    </>
  );
}
