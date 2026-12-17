import { useRef } from 'preact/hooks';

/** Sideways travel (px) that turns a touch on a slider into a drag. */
const DRAG_PX = 8;

/**
 * Touch on a full-width range input: Chrome moves the value to the finger on touch-down, so a vertical
 * swipe that starts on a slider would change it (and write to the suit) before the page scrolls.
 * Until the finger has moved sideways, input events are undone; a tap that never moves sets the value
 * where it landed. Mouse and keyboard are untouched.
 */
export function useTouchSlider(onTap: (value: number) => void) {
  const touch = useRef<{ x: number; y: number; drag: boolean } | null>(null);
  return {
    /** False when this input event came from a touch that is not (yet) a drag: the value is put back. */
    allow(input: HTMLInputElement, value: number): boolean {
      if (!touch.current || touch.current.drag) return true;
      input.value = String(value);
      return false;
    },
    props: {
      onPointerDown: (event: PointerEvent) => { touch.current = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY, drag: false } : null; },
      onPointerMove: (event: PointerEvent) => {
        const start = touch.current;
        const dx = Math.abs(event.clientX - (start?.x ?? 0)), dy = Math.abs(event.clientY - (start?.y ?? 0));
        if (start && !start.drag && dx > DRAG_PX && dx > dy) start.drag = true;
      },
      // The browser took the gesture for scrolling.
      onPointerCancel: () => { touch.current = null; },
      onPointerUp: (event: PointerEvent) => {
        const start = touch.current;
        touch.current = null;
        if (!start || start.drag || Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_PX) return;
        const input = event.currentTarget as HTMLInputElement;
        const { left, width } = input.getBoundingClientRect();
        const min = +input.min, max = +input.max, step = +input.step || 1;
        const at = min + Math.round(Math.min(1, Math.max(0, (event.clientX - left) / width)) * (max - min) / step) * step;
        onTap(+at.toFixed(6));
      },
    },
  };
}
