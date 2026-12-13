// Where the page lands as a search is typed, edited and cleared, and as filters change around it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { usePagedList } from './usePagedList';

const LIMIT = 25;

/** A server with `total` rows ("zzz" matches nothing, any other search matches 60); items name the request that made them. */
function fakeServer() {
  const server = { total: 120 };
  const fetcher = vi.fn(async ({ page, limit, q }: { page: number; limit: number; q: string }) => {
    const total = q === '' ? server.total : q === 'zzz' ? 0 : 60;
    const exists = page <= Math.ceil(total / limit);
    return { items: exists ? [`${q || 'all'}:${page}`] : [], total, page, limit };
  });
  return { server, fetcher };
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(300));

async function renderList(filterKey = '') {
  const { server, fetcher } = fakeServer();
  const view = renderHook(({ filter }) => usePagedList(fetcher, filter, LIMIT), {
    initialProps: { filter: filterKey },
    wrapper: StrictMode,
  });
  await settle();

  const list = () => view.result.current;
  return {
    server,
    fetcher,
    list,
    async goTo(page: number) {
      act(() => list().setPage(page));
      await settle();
    },
    async type(value: string) {
      act(() => list().setSearch(value));
      await settle();
    },
    async filter(value: string) {
      view.rerender({ filter: value });
      await settle();
    },
  };
}

describe('usePagedList — page across a search', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('clearing a search with no results returns to the earlier page and its rows', async () => {
    const t = await renderList();
    await t.goTo(3);

    await t.type('zzz');
    expect(t.list().page).toBe(1);
    expect(t.list().items).toEqual([]);

    await t.type('');
    expect(t.list().page).toBe(3);
    expect(t.list().items).toEqual(['all:3']);
    expect(t.list().totalPages).toBe(5);
  });

  test('paging and editing inside a search does not replace the remembered page', async () => {
    const t = await renderList();
    await t.goTo(4);

    await t.type('an');
    await t.goTo(2);
    expect(t.list().items).toEqual(['an:2']);

    await t.type('ann');
    expect(t.list().page).toBe(1);

    await t.type('   ');
    expect(t.list().page).toBe(4);
    expect(t.list().items).toEqual(['all:4']);
  });

  test('a second search remembers the page it started from, not the first one', async () => {
    const t = await renderList();
    await t.goTo(3);
    await t.type('an');
    await t.type('');
    await t.goTo(5);

    await t.type('an');
    await t.type('');
    expect(t.list().page).toBe(5);
  });

  test('retyping before the debounce fires keeps the remembered page', async () => {
    const t = await renderList();
    await t.goTo(3);
    await t.type('an');

    act(() => t.list().setSearch(''));
    await act(() => vi.advanceTimersByTimeAsync(100));
    await t.type('bo');
    expect(t.list().page).toBe(1);

    await t.type('');
    expect(t.list().page).toBe(3);
  });

  test('a filter change during a search discards the remembered page', async () => {
    const t = await renderList('teacher');
    await t.goTo(3);
    await t.type('an');

    await t.filter('school_admin');
    await t.type('');
    expect(t.list().page).toBe(1);
    expect(t.list().items).toEqual(['all:1']);
  });

  test('a filter change without a search resets to page 1', async () => {
    const t = await renderList('teacher');
    await t.goTo(3);

    await t.filter('school_admin');
    expect(t.list().page).toBe(1);
  });

  test('a remembered page that no longer exists falls back to the last page', async () => {
    const t = await renderList();
    await t.goTo(5);
    await t.type('an');

    t.server.total = 60;
    await t.type('');
    expect(t.list().page).toBe(3);
    expect(t.list().items).toEqual(['all:3']);
  });
});
