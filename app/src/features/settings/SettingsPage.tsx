import type { Ref } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { useNavigation, useSession } from '../../state/context';
import { GESTURES } from '../../state/defaults';
import { CATEGORIES, shownCategories, type CategoryId } from '../../state/navigation';
import { dissolve } from '../../utils/dissolve';
import { CoolingPanel } from './CoolingPanel';
import { DevicePanel } from './DevicePanel';
import { DisplayPanel } from './DisplayPanel';
import { LipPanel } from './LipPanel';
import { MotionPanel } from './MotionPanel';
import s from './Settings.module.css';

// Settings: phone list ⇄ detail (≤760px) or side navigation with the category beside it.
// Navigation state and history live in state/navigation.ts; this view animates and moves focus.

export function SettingsPage({ pageRef }: { pageRef: Ref<HTMLElement> }) {
  const session = useSession();
  const nav = useNavigation();
  const page = useRef<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const categoryTitle = useRef<HTMLHeadingElement>(null);
  const navList = useRef<HTMLElement>(null);
  const articles = useRef<Partial<Record<CategoryId, HTMLElement | null>>>({});

  const open = nav.open.value;
  const narrow = nav.narrow.value;
  const detail = nav.detail();
  const active = nav.category.value;
  const { connected, connecting, loading, restarting } = session.connection.value;
  const { display, lip, motion, cooling } = session.settings.value;
  const shown = shownCategories(session.capabilities.value.fan);
  const index = Math.max(0, shown.findIndex(({ id }) => id === active));
  const current = shown[index] ?? CATEGORIES[0]!;
  const crumb = narrow && detail;
  const values: Partial<Record<CategoryId, string>> = {
    display: display.displayBrightness + '%',
    lip: lip.lipEnabled ? 'On' : 'Off',
    motion: GESTURES.filter(key => motion[key]).length + '/5',
    cooling: cooling.fan ? cooling.fan + '%' : 'Off',
  };

  // After each change has rendered: dissolve in, scroll to the top and move focus, as the mockup does.
  useEffect(() => nav.subscribe(transition => {
    queueMicrotask(() => {
      const narrowNow = nav.narrow.peek();
      const heading = narrowNow ? title.current : categoryTitle.current;
      if (transition === 'open' || transition === 'category') {
        const target = transition === 'category' && !narrowNow ? articles.current[nav.category.peek()] : page.current;
        if (target) void dissolve(target);
        window.scrollTo(0, 0);
        heading?.focus({ preventScroll: true });
      } else if (transition === 'list') {
        if (page.current) void dissolve(page.current);
        navList.current?.querySelector<HTMLButtonElement>('[data-category="' + nav.category.peek() + '"]')?.focus();
      } else if (transition === 'route') {
        // Crossing 760px: keep focus on a heading that still shows.
        const focus = document.activeElement;
        if (narrowNow && focus && navList.current?.contains(focus)) title.current?.focus();
        if (!narrowNow && focus === title.current) categoryTitle.current?.focus();
      }
    });
  }), [nav]);

  const setPage = (el: HTMLElement | null) => {
    page.current = el;
    if (typeof pageRef === 'function') pageRef(el);
    else if (pageRef) pageRef.current = el;
  };
  const note = loading ? 'Reading settings from ' + session.deviceName + '…'
    : connecting ? 'Connecting to ' + session.deviceName + '…'
      : "Not connected. Changes won't reach the device until you reconnect.";
  const article = (id: CategoryId) => ({
    id: 'page-' + id,
    ref: (el: HTMLElement | null) => { articles.current[id] = el; },
    'aria-labelledby': 'category-title',
    hidden: id !== active,
    inert: loading,
  });

  return (
    <section ref={setPage} id="settings-page" class={s.page} aria-labelledby="settingsTitle" tabIndex={-1} hidden={!open} data-detail={String(detail)}>
      <p class={s.offlineNote} role="status" hidden={connected && !loading}>
        <span>{note}</span>
        <button type="button" hidden={connected || connecting || restarting} onClick={session.connect}>Reconnect</button>
      </p>
      <div class={s.layout}>
        <div class={s.bar}>
          <button type="button" class={s.back} aria-label={narrow && detail ? 'Back to Settings' : 'Back to Face'} onClick={nav.back}>
            <DotIcon name="back" /><span class={s.backLabel}>Face<small>Back to face controls</small></span>
          </button>
          <div>
            <button type="button" class={s.crumb} hidden={!crumb} onClick={nav.back}>Settings<span aria-hidden="true"> /</span></button>
            <h2 ref={title} id="settingsTitle" class={s.title} tabIndex={-1}>{crumb ? current.title : 'Settings'}</h2>
          </div>
        </div>
        <nav ref={navList} class={s.nav} aria-label="Settings categories">
          {CATEGORIES.map(({ id, title: name, subtitle, icon }) => (
            <button key={id} type="button" class={s.category} data-category={id} aria-controls={'page-' + id}
              aria-current={detail && id === active ? 'page' : undefined} hidden={!shown.some(c => c.id === id)} onClick={() => nav.openCategory(id)}>
              <DotIcon name={icon} />
              <span>{name}<small>{subtitle}</small></span>
              <span class={s.val} aria-hidden="true">{values[id] ?? ''}</span>
              <DotIcon name="next" class={s.next} />
            </button>
          ))}
        </nav>
        <div class={s.content}>
          <div class={s.head}>
            <p class={s.categoryCrumb}>Settings /</p>
            <h2 ref={categoryTitle} id="category-title" class={s.categoryTitle} tabIndex={-1}>{current.title}</h2>
          </div>
          <article {...article('display')}><DisplayPanel /></article>
          <article {...article('lip')}><LipPanel visible={open && detail && active === 'lip'} /></article>
          <article {...article('motion')}><MotionPanel visible={open && detail && active === 'motion'} /></article>
          <article {...article('cooling')} class={s.cooling}><CoolingPanel /></article>
          <article {...article('device')}><DevicePanel /></article>
          <nav class={s.pager} aria-label="Other categories">
            {([-1, 1] as const).map(step => {
              const target = shown[index + step];
              return (
                <button key={step} type="button" hidden={!target} onClick={() => target && nav.openCategory(target.id)}>
                  {step < 0
                    ? <small><DotIcon name="back" />Previous</small>
                    : <small>Next<DotIcon name="next" /></small>}
                  <span>{target?.title ?? ''}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </section>
  );
}
