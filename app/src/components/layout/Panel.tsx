import type { ComponentChildren, Ref } from 'preact';
import styles from './Panel.module.css';

interface WrapProps {
  children: ComponentChildren;
  /** Panel boot classes: boot-pre, booting. */
  class: string;
  inert: boolean;
  wrapRef?: Ref<HTMLDivElement>;
}

/** The page column: header, page content and imprint. */
export function PanelWrap({ children, class: className, inert, wrapRef }: WrapProps) {
  return <div ref={wrapRef} class={styles.wrap + ' ' + className} inert={inert}>{children}</div>;
}

/** Face page: dashboard (preview + quick settings) beside or above the library. */
export function FaceLayout({ children, mainRef, hidden }: { children: ComponentChildren; mainRef?: Ref<HTMLElement>; hidden?: boolean }) {
  return <main id="main" ref={mainRef} class={styles.main} tabIndex={-1} hidden={hidden}>{children}</main>;
}

export function Dashboard({ children }: { children: ComponentChildren }) {
  return <section class={styles.dashboard} aria-label="Face controls">{children}</section>;
}

/** "2.0.0" → "2.0", "2.1.3" → "2.1.3": the footer leaves out a zero patch. */
const VERSION = __APP_VERSION__.replace(/\.0$/, '');

/** Release imprint, desktop only (and never under the splash). Version and date come from the build. */
export function AppImprint({ hidden }: { hidden: boolean }) {
  return (
    <footer class={styles.imprint} aria-labelledby="app-imprint-title" hidden={hidden}>
      <h3 id="app-imprint-title">KMMX Control Panel</h3>
      <dl class={styles.release} aria-label="Web app release">
        <div><dt>Version</dt><dd>{VERSION}</dd></div>
        <div><dt>Build</dt><dd><time dateTime={__APP_BUILD_DATE__}>{__APP_BUILD_DATE__.replaceAll('-', '.')}</time></dd></div>
      </dl>
      <p class={styles.credits}>Kimmix ©2026</p>
    </footer>
  );
}
