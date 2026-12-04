import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useRegisterState } from './use-register-state';

beforeEach(() => window.history.replaceState({}, '', '/'));

describe('useRegisterState', () => {
  it('reads a shared legislative stage from the address', () => {
    window.history.replaceState({}, '', '/?stage=in_force');
    const { result } = renderHook(() => useRegisterState());
    expect(result.current[0].stages).toEqual(['in_force']);
  });

  it('clearing the stage filter removes stage from the address', () => {
    window.history.replaceState({}, '', '/?stage=in_force');
    const { result } = renderHook(() => useRegisterState());
    act(() => result.current[1]({ stages: [] }));
    expect(new URLSearchParams(window.location.search).has('stage')).toBe(false);
    expect(result.current[0].stages).toEqual([]);
  });

  it('keeps the remaining register filters when one stage is dropped', () => {
    window.history.replaceState({}, '', '/?q=assurance&stage=made,ended&theme=risk-assurance');
    const { result } = renderHook(() => useRegisterState());
    act(() => result.current[1]({ stages: ['made'] }));
    const params = new URLSearchParams(window.location.search);
    expect(params.get('stage')).toBe('made');
    expect(params.get('q')).toBe('assurance');
    expect(params.get('theme')).toBe('risk-assurance');
  });

  it('clearing every filter empties the register address', () => {
    window.history.replaceState({}, '', '/?q=ai&jurisdiction=nsw&type=guideline&status=active&stage=in_force&theme=risk-assurance&sort=title:asc&view=table&page=2');
    const { result } = renderHook(() => useRegisterState());
    act(() =>
      result.current[1]({
        search: '',
        jurisdictions: [],
        types: [],
        statuses: [],
        stages: [],
        themes: [],
        sortField: 'effectiveDate',
        sortDirection: 'desc',
        viewMode: 'list',
        page: 1,
      }),
    );
    expect(window.location.search).toBe('');
  });
});