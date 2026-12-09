import { describe, expect, it } from 'vitest';
import { groupForPage, linkCurrent } from './site-nav';

describe('linkCurrent', () => {
  it.each([
    ['/', '/'],
    ['/timeline', '/timeline'],
    ['/following', '/following'],
    ['/methodology', '/methodology'],
  ])('marks the exact link %s as the page on %s', (href, pathname) => {
    expect(linkCurrent(href, pathname)).toBe('page');
  });

  it.each([
    ['/guides', '/guides/court-ai-rules'],
    ['/legislation', '/legislation/act-2024'],
    ['/status', '/status/refusals'],
    ['/status', '/status/reuse'],
    ['/analysis', '/analysis/some-piece'],
  ])('marks %s as the active section on its child route %s', (href, pathname) => {
    expect(linkCurrent(href, pathname)).toBe('true');
  });

  it('marks the home Records link as the active section on record routes', () => {
    expect(linkCurrent('/', '/policies')).toBe('true');
    expect(linkCurrent('/', '/policies/record-id')).toBe('true');
  });

  it('keeps the home link the page only on the home route', () => {
    expect(linkCurrent('/', '/policies')).not.toBe('page');
    expect(linkCurrent('/', '/')).toBe('page');
  });

  it('leaves the home link unmarked on non-record routes', () => {
    expect(linkCurrent('/', '/timeline')).toBeUndefined();
    expect(linkCurrent('/', '/guides')).toBeUndefined();
    expect(linkCurrent('/', '/this-week')).toBeUndefined();
  });

  it('does not mark an unrelated link', () => {
    expect(linkCurrent('/timeline', '/guides')).toBeUndefined();
    expect(linkCurrent('/this-week', '/developments')).toBeUndefined();
  });

  it('does not treat a partial path segment as a child route', () => {
    expect(linkCurrent('/status', '/statusfoo')).toBeUndefined();
    expect(linkCurrent('/guides', '/guidesx')).toBeUndefined();
    expect(linkCurrent('/search', '/searching')).toBeUndefined();
  });
});

describe('groupForPage', () => {
  it.each([
    ['/', 'Register'],
    ['/timeline', 'Register'],
    ['/coverage', 'Register'],
    ['/rule-finder', 'Register'],
    ['/search', 'Register'],
    ['/following', 'Register'],
    ['/this-week', 'Updates'],
    ['/developments', 'Updates'],
    ['/guides', 'Collections'],
    ['/legislation', 'Collections'],
    ['/courts', 'Collections'],
    ['/analysis', 'Collections'],
    ['/methodology', 'About'],
    ['/status', 'About'],
    ['/status/refusals', 'About'],
    ['/status/reuse', 'About'],
  ])('resolves the exact page %s to the %s group', (pathname, label) => {
    expect(groupForPage(pathname)?.label).toBe(label);
  });

  it.each([
    ['/policies', 'Register'],
    ['/policies/record-id', 'Register'],
    ['/guides/court-ai-rules', 'Collections'],
    ['/analysis/some-piece', 'Collections'],
  ])('resolves the child route %s to the %s group', (pathname, label) => {
    expect(groupForPage(pathname)?.label).toBe(label);
  });

  it('returns null when no nav link owns the page', () => {
    expect(groupForPage('/approve')).toBeNull();
    expect(groupForPage('/totally-unknown')).toBeNull();
  });
});