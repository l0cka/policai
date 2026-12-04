import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApproveWithPasskey } from '@/components/approve/approve-with-passkey';
import { PageIntro } from '@/components/layout';
import ApprovePage, { metadata } from './page';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

type ElementWithProps = { type: unknown; props: Record<string, unknown> };

describe('approve page', () => {
  it('titles the entry point Approve and blocks indexing and crawling completely', () => {
    expect(metadata.title).toBe('Approve');
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it('mounts the approval client as the only child of a Suspense boundary', () => {
    const tree = ApprovePage() as unknown as { props: { children: ElementWithProps[] } };
    const [intro, container] = tree.props.children;

    expect(intro.type).toBe(PageIntro);
    const suspense = container.props.children as ElementWithProps;
    expect(suspense.type).toBe(Suspense);
    expect((suspense.props.children as ElementWithProps).type).toBe(ApproveWithPasskey);
  });

  it('renders the intro copy and the no-subject refusal from the mounted client', () => {
    render(ApprovePage());

    expect(screen.getByRole('heading', { name: 'Approve' })).toBeInTheDocument();
    expect(
      screen.getByText('Sign this decision with your passkey. Publishing checks the signature, so nothing publishes without it.'),
    ).toBeInTheDocument();
    expect(screen.getByText('This link does not name anything to approve.')).toBeInTheDocument();
  });
});