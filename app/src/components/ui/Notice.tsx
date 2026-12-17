import { useEffect } from 'preact/hooks';
import styles from './Notice.module.css';

export const NOTICE_MS = 6000;

interface NoticeProps {
  notice: { id: number; message: string } | null;
  onDismiss: (id: number) => void;
}

/** Non-blocking message at the bottom (notify() in the live app). Hides 6 s after the latest message. */
export function Notice({ notice, onDismiss }: NoticeProps) {
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => onDismiss(notice.id), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, onDismiss]);
  return <p class={styles.notice} role="alert" hidden={!notice}>{notice?.message}</p>;
}
