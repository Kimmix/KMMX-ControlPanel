import type { ComponentChildren, Ref } from 'preact';
import styles from './Panel.module.css';

interface WrapProps {
  children: ComponentChildren;
  /** Page-level state classes: offline, busy, write-error, loading, boot-pre, booting. */
  class: string;
  inert: boolean;
  wrapRef?: Ref<HTMLDivElement>;
}

/** The page column: header, page content and imprint. */
export function PanelWrap({ children, class: className, inert, wrapRef }: WrapProps) {
  return <div ref={wrapRef} class={styles.wrap + ' ' + className} inert={inert}>{children}</div>;
}

/** Face page: dashboard (preview + quick settings) beside or above the library. */
export function FaceLayout({ children, mainRef }: { children: ComponentChildren; mainRef?: Ref<HTMLElement> }) {
  return <main id="main" ref={mainRef} class={styles.main} tabIndex={-1}>{children}</main>;
}

export function Dashboard({ children }: { children: ComponentChildren }) {
  return <section class={styles.dashboard} aria-label="Face controls">{children}</section>;
}

/** Release imprint, desktop only (and never under the splash). */
export function AppImprint({ hidden }: { hidden: boolean }) {
  return (
    <footer class={styles.imprint} aria-labelledby="app-imprint-title" hidden={hidden}>
      <h3 id="app-imprint-title">KMMX Control Panel</h3>
      <dl class={styles.release} aria-label="Web app release">
        <div><dt>Version</dt><dd>2.0</dd></div>
        <div><dt>Build</dt><dd><time dateTime="2026-12-17">2026.12.17</time></dd></div>
      </dl>
      <p class={styles.credits}>Kimmix ©2026</p>
    </footer>
  );
}
