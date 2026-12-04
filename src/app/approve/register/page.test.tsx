import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RegisterPasskeyPage, { metadata } from './page';

describe('approve register page', () => {
  it('titles the setup page for passkey setup and blocks indexing and crawling completely', () => {
    expect(metadata.title).toBe('Set up approval passkey');
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it('renders the setup instructions and the initial create-passkey control', () => {
    render(RegisterPasskeyPage());

    expect(screen.getByRole('heading', { name: 'Set up your approval passkey' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Creates the passkey that signs your publishing decisions. Copy the result into the Policai project chat; it goes into the register of editor keys once, and that register then cannot change.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create passkey' })).toBeInTheDocument();
  });
});