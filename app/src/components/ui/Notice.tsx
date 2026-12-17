import { useEffect } from 'preact/hooks';
import styles from './Notice.module.css';

export const NOTICE_MS = 6000;

interface NoticeProps {
  notice: { id: number; message: string } | null;
  onDismiss: (id: number) => void;
  /** The update button shows below it. */
  raised?: boolean;
}

/** Non-blocking message at the bottom (notify() in the live app). Hides 6 s after the latest message. */
export function Notice({ notice, onDismiss, raised }: NoticeProps) {
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => onDismiss(notice.id), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, onDismiss]);
  return <p class={[styles.notice, raised && styles.raised].filter(Boolean).join(' ')} role="alert" hidden={!notice}>{notice?.message}</p>;
}

/** Demo "Offer an update": the panel's own refresh button. A real PWA update does not wait for it. */
export function UpdateButton({ onUpdate }: { onUpdate: () => void }) {
  return <button type="button" class={styles.notice + ' ' + styles.update} onClick={onUpdate}>Update ready — refresh panel</button>;
}
