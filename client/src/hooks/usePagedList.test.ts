// isFiltering drives the empty-state wording ("No users yet." vs "No users match your search or filters."). Callers pass a
// pipe-joined filterKey, so a key of only separators (nothing selected) must not count as a filter.
import { describe, expect, test, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { usePagedList } from './usePagedList';

// Module-level so the reference is stable, as the hook requires of its fetcher.
const fetcher = vi.fn(() => Promise.resolve({ items: [] as string[], total: 0, page: 1, limit: 25 }));

function load(filterKey: string) {
  return renderHook(({ key }) => usePagedList<string>(fetcher, key), { initialProps: { key: filterKey } });
}

describe('usePagedList — isFiltering', () => {
  test.each(['', '|', '||', '|||||'])('is false when the key %j has no filter values', async (key) => {
    const { result } = load(key);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isFiltering).toBe(false);
  });

  test.each(['bug|', '|x', '||2026-01-01'])('is true when the key %j has a filter value', async (key) => {
    const { result } = load(key);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isFiltering).toBe(true);
  });

  test('is true once a search is applied (after the debounce) and false again when it is cleared', async () => {
    const { result } = load('|');
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSearch('abc'));
    await waitFor(() => expect(result.current.isFiltering).toBe(true));

    act(() => result.current.setSearch('   '));
    await waitFor(() => expect(result.current.isFiltering).toBe(false));
  });

  test('changing the filter key still resets to page 1', async () => {
    const { result, rerender } = load('|');
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setPage(3));
    await waitFor(() => expect(result.current.page).toBe(3));

    rerender({ key: 'a|' });
    await waitFor(() => expect(result.current.page).toBe(1));
  });
});
