import { describe, expect, test } from 'vitest';
import { createNavigation, shownCategories, type HistoryLike, type NavTransition } from './navigation';

/** In-memory history: go() and back() fire popstate on the next tick, as browsers do; tests call flush(). */
function fakeHistory(initial: unknown = null) {
  const entries: unknown[] = [initial];
  let index = 0;
  const pending: (() => void)[] = [];
  let onPop = () => {};
  const history: HistoryLike & { entries: unknown[] } = {
    entries,
    get state() { return entries[index]; },
    pushState(state) { entries.splice(index + 1, Infinity, state); index++; },
    replaceState(state) { entries[index] = state; },
    go(delta) { pending.push(() => { index = Math.max(0, Math.min(entries.length - 1, index + delta)); onPop(); }); },
    back() { history.go(-1); },
  };
  return { history, flush: () => { while (pending.length) pending.shift()!(); }, listen: (fn: () => void) => { onPop = fn; } };
}

function setup(narrow: boolean, initial: unknown = null) {
  const h = fakeHistory(initial);
  let isNarrow = narrow;
  const nav = createNavigation(h.history, () => isNarrow);
  const transitions: NavTransition[] = [];
  nav.subscribe(t => transitions.push(t));
  h.listen(nav.onPopState);
  return { ...h, nav, transitions, setNarrow: (value: boolean) => { isNarrow = value; nav.onNarrowChange(); } };
}

describe('phone (≤760px)', () => {
  test('Settings → category → Back → Back walks the history levels', () => {
    const { nav, history, flush } = setup(true);
    nav.toggleSettings();
    expect([nav.open.value, nav.detail(), nav.level()]).toEqual([true, false, 1]);
    nav.openCategory('motion');
    expect([nav.detail(), nav.category.value, nav.level()]).toEqual([true, 'motion', 2]);
    // Browser Back: to the list.
    history.back(); flush();
    expect([nav.open.value, nav.detail(), nav.level()]).toEqual([true, false, 1]);
    // Forward again: into the category.
    history.go(1); flush();
    expect([nav.detail(), nav.category.value]).toEqual([true, 'motion']);
    // On-screen back from detail: history.back() to the list, then back to the face.
    nav.back(); flush();
    expect(nav.detail()).toBe(false);
    nav.back(); flush();
    expect([nav.open.value, nav.level()]).toEqual([false, 0]);
  });

  test('the Lip sync tile opens its page without a level 2 entry', () => {
    const { nav, history, flush } = setup(true);
    nav.openFromTile('lip');
    expect([nav.open.value, nav.detail(), nav.category.value, nav.level()]).toEqual([true, true, 'lip', 1]);
    history.back(); flush();
    expect(nav.open.value).toBe(false);
  });

  test('on-screen back from a tile-opened page goes up to the list, not the face', () => {
    const { nav } = setup(true);
    nav.openFromTile('lip');
    nav.back();
    expect([nav.open.value, nav.detail()]).toEqual([true, false]);
  });

  test('the Settings button toggles shut from any depth', () => {
    const { nav, flush } = setup(true);
    nav.toggleSettings();
    nav.openCategory('display');
    nav.toggleSettings(); flush();
    expect([nav.open.value, nav.level()]).toEqual([false, 0]);
  });
});

describe('desktop (>760px)', () => {
  test('categories switch in place; Back closes Settings', () => {
    const { nav, history, flush, transitions } = setup(false);
    nav.toggleSettings();
    expect(nav.detail()).toBe(true);
    nav.openCategory('lip');
    nav.openCategory('device');
    expect(nav.level()).toBe(1);
    history.back(); flush();
    expect(nav.open.value).toBe(false);
    expect(transitions).toEqual(['open', 'category', 'category', 'close']);
  });

  test('home leaves Settings; on the face it asks for a scroll', () => {
    const { nav, flush } = setup(false);
    expect(nav.home()).toBe(true);
    nav.toggleSettings();
    expect(nav.home()).toBe(false);
    flush();
    expect(nav.open.value).toBe(false);
  });
});

test('crossing 760px keeps a detail view', () => {
  const { nav, setNarrow } = setup(false);
  nav.toggleSettings();
  setNarrow(true);
  expect(nav.detail()).toBe(true);
  setNarrow(false);
  expect(nav.detail()).toBe(true);
});

test('a reload with a settings level lands on the face', () => {
  const { nav, history } = setup(true, { kmmx: 2 });
  expect(history.state).toBeNull();
  expect(nav.open.value).toBe(false);
});

test('Settings entries from an earlier launch neither show nor reopen Settings', () => {
  // The last visit left Settings open, then went Back: its level-1 entry is still ahead in history.
  const first = fakeHistory();
  const before = createNavigation(first.history, () => false, 'launch-1');
  first.listen(before.onPopState);
  before.toggleSettings();
  first.history.back(); first.flush();
  expect(before.open.value).toBe(false);

  // Reload: a new launch on the same history.
  const nav = createNavigation(first.history, () => false, 'launch-2');
  first.listen(nav.onPopState);
  expect(nav.open.value).toBe(false);
  first.history.go(1); first.flush();
  expect([nav.open.value, nav.level()]).toEqual([false, 0]);
  // Opening Settings again works as usual.
  nav.toggleSettings();
  expect([nav.open.value, nav.level()]).toEqual([true, 1]);
});

test('without a fan, Cooling leaves the list and an open Cooling page falls back to Display', () => {
  expect(shownCategories(false).map(c => c.id)).toEqual(['display', 'lip', 'motion', 'device']);
  const { nav } = setup(false);
  nav.toggleSettings();
  nav.openCategory('cooling');
  nav.onFanChange(false);
  expect(nav.category.value).toBe('display');
});
