import styles from './SwitchTrack.module.css';

/** The on/off track drawn inside a toggle button; the button carries aria-pressed and the label. */
export function SwitchTrack() {
  return <span class={styles.switch} aria-hidden="true" />;
}
