import { batch, signal } from '@preact/signals';
import type { DotIconName } from '../assets/dot-icons';

// Face ⇄ Settings navigation with the mockup's history levels (docs/REFERENCE.md › Settings):
// 0 face, 1 settings, 2 a category opened from the phone list. Android back, browser Back and mouse
// button 4 step out of them. History and the 760px query are injected so tests can drive both.
// Entries carry this launch's id: entries left by an earlier visit (reload, restart, update) count as
// the face page, so neither the current entry nor a Forward step can reopen Settings after a launch.

export type CategoryId = 'display' | 'lip' | 'motion' | 'cooling' | 'device';

export interface Category { id: CategoryId; title: string; subtitle: string; icon: DotIconName }

export const CATEGORIES: readonly Category[] = [
  { id: 'display', title: 'Display & colors', subtitle: 'Brightness, LEDs and effects', icon: 'sun' },
  { id: 'lip', title: 'Lip sync', subtitle: 'Microphone readings and mouth tuning', icon: 'audio' },
  { id: 'motion', title: 'Motion & gestures', subtitle: 'Orientation, detection and glitch', icon: 'motion' },
  { id: 'cooling', title: 'Cooling fan', subtitle: 'Presets and speed', icon: 'fan' },
  { id: 'device', title: 'Device information', subtitle: 'Hardware and connection', icon: 'device' },
];

/** Categories on offer: Cooling only with a fan. */
export const shownCategories = (hasFan: boolean) => CATEGORIES.filter(({ id }) => id !== 'cooling' || hasFan);

export interface HistoryLike {
  readonly state: unknown;
  pushState(state: unknown, unused: string): void;
  replaceState(state: unknown, unused: string): void;
  go(delta: number): void;
  back(): void;
}

/** What the view must animate and focus after a change. */
export type NavTransition = 'open' | 'close' | 'category' | 'list' | 'route';

export type Navigation = ReturnType<typeof createNavigation>;

export function createNavigation(history: HistoryLike, isNarrow: () => boolean, launch: string = String(performance.timeOrigin)) {
  /** Settings is showing (instead of the face page). */
  const open = signal(false);
  const category = signal<CategoryId>('display');
  /** A category was chosen in this visit (on phones: the detail view instead of the list). */
  const opened = signal(false);
  /** The 760px query, mirrored so views re-render when it flips. */
  const narrow = signal(isNarrow());
  const listeners = new Set<(transition: NavTransition) => void>();
  const tell = (transition: NavTransition) => { for (const listener of [...listeners]) listener(transition); };

  const level = (): number => {
    const state = history.state as { kmmx?: unknown; launch?: unknown } | null;
    return typeof state?.kmmx === 'number' && state.launch === launch ? state.kmmx : 0;
  };
  // A reload lands on the face page.
  if ((history.state as { kmmx?: unknown } | null)?.kmmx !== undefined) history.replaceState(null, '');
  const entry = (kmmx: number) => ({ kmmx, launch });

  function openPage() {
    batch(() => { open.value = true; opened.value = false; });
    tell('open');
  }
  function close() {
    open.value = false;
    tell('close');
  }
  function backToList() {
    opened.value = false;
    tell('list');
  }
  /** Out of Settings: unwind its history entries (popstate closes it), or close directly. */
  function leave() {
    const depth = level();
    if (depth) history.go(-depth);
    else close();
  }

  const api = {
    open, category, opened, narrow,
    /** Phones show the list until a category is chosen; wider screens always show a category. */
    detail: () => !narrow.value || opened.value,
    level,
    subscribe(listener: (transition: NavTransition) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    /** The Settings button: opens Settings, or (pressed again) leaves it. */
    toggleSettings() {
      if (open.peek()) return leave();
      history.pushState(entry(1), '');
      openPage();
    },
    openCategory(id: CategoryId) {
      if (narrow.peek() && !opened.peek()) history.pushState(entry(2), '');
      batch(() => { category.value = id; opened.value = true; });
      tell('category');
    },
    /** On-screen back: up to the list from a phone detail view, else back to the face. */
    back() {
      if (narrow.peek() && opened.peek()) return level() === 2 ? history.back() : backToList();
      leave();
    },
    /** The logo: scroll the face page to the top (returns true), or leave Settings. */
    home(): boolean {
      if (!open.peek()) return true;
      leave();
      return false;
    },
    /** The Lip sync tile opens its page with no extra history step: system back returns to the face. */
    openFromTile(id: CategoryId) {
      if (!open.peek()) {
        history.pushState(entry(1), '');
        openPage();
      }
      opened.value = true;
      api.openCategory(id);
    },
    onPopState() {
      const now = level();
      if (!now) {
        if (open.peek()) close();
        return;
      }
      if (!open.peek()) openPage();
      if (!narrow.peek() || opened.peek() === (now === 2)) return;
      if (now === 1) return backToList();
      opened.value = true; // forward into a category
      tell('route');
    },
    /** Crossing 760px keeps a detail view. */
    onNarrowChange() {
      narrow.value = isNarrow();
      if (!open.peek()) return;
      if (narrow.peek()) opened.value = true;
      tell('route');
    },
    /** Without a fan, Cooling leaves the list; an open Cooling page falls back to Display. */
    onFanChange(hasFan: boolean) {
      if (!hasFan && category.peek() === 'cooling') {
        category.value = 'display';
        if (open.peek()) tell('route');
      }
    },
  };
  return api;
}
