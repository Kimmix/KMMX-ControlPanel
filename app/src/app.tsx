import { useSignalEffect } from '@preact/signals';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Header } from './components/layout/Header';
import { AppImprint, Dashboard, FaceLayout, PanelWrap } from './components/layout/Panel';
import { openDialog } from './components/ui/Dialog';
import { Notice, UpdateButton } from './components/ui/Notice';
import { DeviceDialogs } from './features/connection/DeviceDialogs';
import { QuickSettings } from './features/dashboard/QuickSettings';
import { Library } from './features/library/Library';
import { Splash } from './features/pairing/Splash';
import { FacePreview } from './features/preview/FacePreview';
import { SettingsPage } from './features/settings/SettingsPage';
import { useReducedMotion } from './hooks/useReducedMotion';
import { connectionClasses } from './state/connection';
import { NavigationContext, PreferencesContext, SessionContext, useNavigation, useSession } from './state/context';
import type { Navigation } from './state/navigation';
import type { Preferences } from './state/preferences';
import type { Session } from './state/session';
import { dissolve } from './utils/dissolve';
import { buzz } from './utils/haptics';

/** Panel boot: each block waits by its place on screen (0 at the top, 800 ms at the bottom). */
const BOOT_SPREAD_MS = 800;
const BOOT_CLEAR_MS = 1500;
const FAVICON = import.meta.env.BASE_URL + 'favicon.png';
const FAVICON_HIDDEN = import.meta.env.BASE_URL + 'favicon-hidden.png';

export interface AppProps {
  session: Session;
  navigation: Navigation;
  preferences: Preferences;
}

export function App({ session, navigation, preferences }: AppProps) {
  return (
    <SessionContext.Provider value={session}>
      <NavigationContext.Provider value={navigation}>
        <PreferencesContext.Provider value={preferences}>
          <Shell />
        </PreferencesContext.Provider>
      </NavigationContext.Provider>
    </SessionContext.Provider>
  );
}

/** Composes the features. Splash visibility and the boot animation are local UI state. */
function Shell() {
  const session = useSession();
  const nav = useNavigation();
  const reduced = useReducedMotion();
  const [splash, setSplash] = useState(true);
  const [locked, setLocked] = useState(true);
  const [boot, setBoot] = useState<'boot-pre' | 'booting' | ''>('boot-pre');
  const wrapRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const markRef = useRef<SVGSVGElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsPage = useRef<HTMLElement | null>(null);
  const info = useRef<HTMLDialogElement | null>(null);
  const bootTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const faceScroll = useRef(0);
  const settingsOpen = nav.open.value;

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

  // Connection state classes go on <body>, so the dialogs and notices outside the panel see them too.
  // A signal effect, not a render: every write flips "busy", and the whole app must not re-render for it.
  useSignalEffect(() => {
    const classes = connectionClasses(session.connection.value).split(' ').filter(Boolean);
    document.body.classList.add(...classes);
    return () => document.body.classList.remove(...classes);
  });

  // History, the 760px query and fan support drive the navigation.
  useEffect(() => {
    const narrow = matchMedia('(max-width: 760px)');
    addEventListener('popstate', nav.onPopState);
    narrow.addEventListener('change', nav.onNarrowChange);
    return () => {
      removeEventListener('popstate', nav.onPopState);
      narrow.removeEventListener('change', nav.onNarrowChange);
    };
  }, [nav]);
  const hasFan = session.capabilities.value.fan;
  useEffect(() => { nav.onFanChange(hasFan); }, [nav, hasFan]);

  // Leaving the face page remembers its scroll; coming back restores it and focuses the Settings button.
  useEffect(() => nav.subscribe(transition => {
    if (transition === 'open') faceScroll.current = scrollY;
    if (transition !== 'close') return;
    queueMicrotask(() => {
      if (mainRef.current) void dissolve(mainRef.current);
      window.scrollTo(0, faceScroll.current);
      settingsButton.current?.focus({ preventScroll: true });
    });
  }), [nav]);

  // The simulated readings only stream while someone can see them.
  useEffect(() => { session.setView({ face: !settingsOpen, reducedMotion: reduced }); }, [session, settingsOpen, reduced]);
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
    const onVisibility = () => {
      session.setView({ pageHidden: document.hidden });
      // The favicon fades while the tab is hidden.
      if (icon) icon.href = document.hidden ? FAVICON_HIDDEN : FAVICON;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [session]);

  const home = () => {
    if (nav.home()) window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <>
      {splash && <Splash deviceName={session.deviceName} markBox={markBox} onRelease={release} onBoot={bootPanel} onClosed={closeSplash} />}
      <a class="skip-link" href="#main" onClick={event => { event.preventDefault(); (settingsOpen ? settingsPage.current : mainRef.current)?.focus(); }}>Skip to controls</a>
      {session.updateOffered.value && <UpdateButton onUpdate={() => location.reload()} />}
      <Notice notice={session.notice.value} onDismiss={session.dismissNotice} raised={session.updateOffered.value} />
      <PanelWrap wrapRef={wrapRef} class={boot} inert={locked}>
        <Header
          deviceName={session.deviceName}
          status={session.status}
          fps={session.fps}
          markRef={markRef}
          settingsOpen={settingsOpen}
          settingsRef={settingsButton}
          onHome={home}
          onDevice={() => openDialog(info.current)}
          onSettings={nav.toggleSettings}
        />
        <FaceLayout mainRef={mainRef} hidden={settingsOpen}>
          <Dashboard>
            <FacePreview />
            <QuickSettings />
          </Dashboard>
          <Library />
        </FaceLayout>
        <SettingsPage pageRef={settingsPage} />
        <AppImprint hidden={splash} />
      </PanelWrap>
      <DeviceDialogs infoRef={info} />
    </>
  );
}
