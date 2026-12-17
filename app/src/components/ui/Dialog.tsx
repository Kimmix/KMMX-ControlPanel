import type { ComponentChildren, DialogHTMLAttributes, Ref } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { dissolve } from '../../utils/dissolve';
import styles from './Dialog.module.css';

// Modal dialogs (docs/REFERENCE.md › Animations › Dialog open / close): showModal + dissolve 120 ms +
// backdrop fade; every way out (close button, outside tap, Escape, method=dialog forms) runs the
// dissolve backwards before the real close. The browser returns focus to the opener on close.

const DISSOLVE_MS = 120;
const closing = new WeakSet<HTMLDialogElement>();

export function openDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return;
  dialog.returnValue = '';
  dialog.showModal();
  void dissolve(dialog, false, DISSOLVE_MS);
  if (!prefersReducedMotion()) dialog.animate({ opacity: [0, 1] }, { duration: DISSOLVE_MS, pseudoElement: '::backdrop' });
}

/** Animated close; resolves once the dialog has closed. */
export async function closeDialog(dialog: HTMLDialogElement | null, value?: string): Promise<void> {
  if (!dialog?.open || closing.has(dialog)) return;
  closing.add(dialog);
  const backdrop = prefersReducedMotion() ? null : dialog.animate({ opacity: [1, 0] }, { duration: 90, pseudoElement: '::backdrop', fill: 'forwards' });
  await dissolve(dialog, true, DISSOLVE_MS);
  dialog.close(value);
  backdrop?.cancel();
  closing.delete(dialog);
}

interface DialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, 'onClose' | 'ref'> {
  dialogRef: Ref<HTMLDialogElement>;
  /** After the dialog has closed, with the button value that closed it ('' otherwise). */
  onClose?: (returnValue: string) => void;
  /** The device connection popup's look (wider padding, blurred backdrop). */
  controller?: boolean;
  children: ComponentChildren;
}

export function Dialog({ dialogRef, onClose, controller, children, class: className, ...rest }: DialogProps) {
  const own = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = own.current;
    if (!dialog) return;
    const onCancel = (event: Event) => { event.preventDefault(); void closeDialog(dialog); };
    const onClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) void closeDialog(dialog);
    };
    const onSubmit = (event: SubmitEvent) => {
      if ((event.target as HTMLFormElement).method !== 'dialog') return;
      event.preventDefault();
      void closeDialog(dialog, (event.submitter as HTMLButtonElement | null)?.value);
    };
    const onClosed = () => onCloseRef.current?.(dialog.returnValue);
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('submit', onSubmit);
    dialog.addEventListener('close', onClosed);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('click', onClick);
      dialog.removeEventListener('submit', onSubmit);
      dialog.removeEventListener('close', onClosed);
    };
  }, []);

  const setRef = (el: HTMLDialogElement | null) => {
    own.current = el;
    if (typeof dialogRef === 'function') dialogRef(el);
    else if (dialogRef) dialogRef.current = el;
  };
  return (
    <dialog ref={setRef} class={[styles.dialog, controller && styles.controller, className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </dialog>
  );
}

/** The round close button in a dialog's top row. */
export function DialogClose({ children }: { children: ComponentChildren }) {
  return (
    <button type="button" class={styles.round} aria-label="Close" onClick={event => void closeDialog((event.currentTarget as HTMLElement).closest('dialog'))}>
      {children}
    </button>
  );
}

export { styles as dialogStyles };
