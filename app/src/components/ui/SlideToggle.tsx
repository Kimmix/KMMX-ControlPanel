import { useRef, useState } from 'preact/hooks';
import type { TargetedKeyboardEvent, TargetedPointerEvent } from 'preact';
import styles from './SlideToggle.module.css';

export interface SlideOption<T extends string> {
  value: T;
  label: string;
}

interface SlideToggleProps<T extends string> {
  options: readonly SlideOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  class?: string;
}

interface Drag { id: number; start: number; travel: number; moved: boolean }

/**
 * Sliding segmented control (docs/REFERENCE.md › Library, sliding toggle rules): drag the pill, tap a side,
 * or use ←/→. A drag starts after 6px; a release ≥24px moves at least one side; pointercancel does nothing.
 */
export function SlideToggle<T extends string>({ options, value, onChange, label, class: className }: SlideToggleProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragAt, setDragAt] = useState<number | null>(null);
  const last = options.length - 1;
  const current = Math.max(0, options.findIndex(option => option.value === value));
  const clamp = (index: number) => Math.max(0, Math.min(last, index));
  const buttons = () => [...(ref.current?.querySelectorAll('button') ?? [])];

  const select = (index: number) => {
    const next = options[clamp(index)];
    if (!next) return;
    if (next.value !== value) onChange(next.value);
    // Keep focus on the pressed side, as a click or key press would.
    buttons()[clamp(index)]?.focus({ preventScroll: true });
  };

  const onPointerDown = (event: TargetedPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = { id: event.pointerId, start: event.clientX, travel: (event.currentTarget.clientWidth - 10) / (last + 1), moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: TargetedPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const delta = event.clientX - d.start;
    if (!d.moved && Math.abs(delta) < 6) return;
    d.moved = true;
    setDragAt(Math.max(0, Math.min(last, current + delta / d.travel)));
  };
  const onPointerEnd = (event: TargetedPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    setDragAt(null);
    if (event.type === 'pointercancel') return;
    const delta = event.clientX - d.start;
    // A 24px flick moves at least one side; a longer drag lands on the nearest side.
    if (Math.abs(delta) >= 24) select(current + Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / d.travel)));
    else if (!d.moved) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientY >= rect.top && event.clientY <= rect.bottom) select(Math.floor((event.clientX - rect.left) / rect.width * (last + 1)));
    }
  };
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    select(current + (event.key === 'ArrowRight' ? 1 : -1));
  };

  const style = { '--position': current * 100 + '%', ...(dragAt === null ? {} : { '--drag': dragAt * 100 + '%' }) };
  return (
    <div
      ref={ref}
      class={[styles.modes, dragAt !== null && styles.dragging, className].filter(Boolean).join(' ')}
      role="group"
      aria-label={label}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          // Pointer taps are handled on pointerup above; keyboard activation (detail 0) arrives as a click.
          onClick={event => { if (event.detail === 0) select(index); }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
