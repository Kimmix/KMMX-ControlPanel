import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Header } from './components/layout/Header';
import { AppImprint, Dashboard, FaceLayout, PanelWrap } from './components/layout/Panel';
import { Notice } from './components/ui/Notice';
import { QuickSettings } from './features/dashboard/QuickSettings';
import { Library } from './features/library/Library';
import { Splash } from './features/pairing/Splash';
import { FacePreview } from './features/preview/FacePreview';
import { connectionClasses } from './state/connection';
import { SessionContext, useSession } from './state/context';
import type { Session } from './state/session';
import { buzz } from './utils/haptics';

/** Panel boot: each block waits by its place on screen (0 at the top, 800 ms at the bottom). */
const BOOT_SPREAD_MS = 800;
const BOOT_CLEAR_MS = 1500;

export function App({ session }: { session: Session }) {
  return (
    <SessionContext.Provider value={session}>
      <Shell />
    </SessionContext.Provider>
  );
}

/** Composes the features. Splash visibility and the boot animation are local UI state. */
function Shell() {
  const session = useSession();
  const [splash, setSplash] = useState(true);
  const [locked, setLocked] = useState(true);
  const [boot, setBoot] = useState<'boot-pre' | 'booting' | ''>('boot-pre');
  const wrapRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const markRef = useRef<SVGSVGElement>(null);
  const bootTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const markBox = useCallback(() => markRef.current?.getBoundingClientRect() ?? null, []);
  const release = useCallback(() => setLocked(false), []);
  const closeSplash = useCallback(() => setSplash(false), []);
  // Focus the face controls once the splash is gone and the panel is no longer inert.
  useEffect(() => { if (!splash && !locked) mainRef.current?.focus({ preventScroll: true }); }, [splash, locked]);
  const bootPanel = useCallback(() => {
    const blocks = [...(wrapRef.current?.querySelectorAll<HTMLElement>('[data-boot]') ?? [])];
    for (const el of blocks) {
      el.style.setProperty('--boot', Math.round(Math.min(1, Math.max(0, el.getBoundingClientRect().top / innerHeight)) * BOOT_SPREAD_MS) + 'ms');
    }
    setBoot('booting');
    clearTimeout(bootTimer.current);
    bootTimer.current = setTimeout(() => {
      setBoot('');
      for (const el of blocks) el.style.removeProperty('--boot');
    }, BOOT_CLEAR_MS);
  }, []);
  useEffect(() => () => clearTimeout(bootTimer.current), []);

  // A light tap on every button press, as on the suit's live panel.
  useEffect(() => {
    const onClick = (event: MouseEvent) => { if ((event.target as Element | null)?.closest?.('button')) buzz(); };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const wrapClass = [connectionClasses(session.connection.value), boot].filter(Boolean).join(' ');
  return (
    <>
      {splash && <Splash deviceName={session.deviceName} markBox={markBox} onRelease={release} onBoot={bootPanel} onClosed={closeSplash} />}
      <a class="skip-link" href="#main" onClick={event => { event.preventDefault(); mainRef.current?.focus(); }}>Skip to controls</a>
      <Notice notice={session.notice.value} onDismiss={session.dismissNotice} />
      <PanelWrap wrapRef={wrapRef} class={wrapClass} inert={locked}>
          <Header
            deviceName={session.deviceName}
            status={session.status.value}
            fps={session.fps.value}
            markRef={markRef}
            onHome={() => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
          />
          <FaceLayout mainRef={mainRef}>
            <Dashboard>
              <FacePreview />
              <QuickSettings />
            </Dashboard>
            <Library />
          </FaceLayout>
          <AppImprint hidden={splash} />
      </PanelWrap>
    </>
  );
}
