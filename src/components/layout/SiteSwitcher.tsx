import { cn } from '@/lib/utils';
import { POLICAI_SITES } from '@/lib/site-nav';

export function SiteSwitcher({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Policai sites"
      className={cn('grid grid-flow-col auto-cols-fr gap-0.5 rounded-lg bg-border p-0.5', className)}
    >
      {POLICAI_SITES.map((site) => (
        <a
          key={site.href}
          href={site.href}
          aria-current={site.current ? 'true' : undefined}
          className={cn(
            'flex h-[30px] items-center justify-center rounded-md text-[13px] font-medium transition-colors duration-[var(--dur-fast)] pointer-coarse:h-11',
            site.current
              ? 'bg-background text-foreground'
              : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
          )}
        >
          {site.label}
        </a>
      ))}
    </nav>
  );
}
