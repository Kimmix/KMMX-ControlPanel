import type { CSSProperties } from 'preact';
import { dotIcons, type DotIconName } from '../../assets/dot-icons';

/** Dots for a 9-row bitmap where `lit(char)` marks a lit cell. */
export function DotRows({ rows, radius = .42, lit = (c: string) => c === '#' }: { rows: readonly string[]; radius?: number; lit?: (c: string) => boolean }) {
  return (
    <>
      {rows.flatMap((row, y) => [...row].map((value, x) =>
        lit(value) ? <circle key={x + ',' + y} cx={x + .5} cy={y + .5} r={radius} fill="currentColor" stroke="none" /> : null))}
    </>
  );
}

interface DotIconProps {
  name: DotIconName;
  class?: string;
  style?: CSSProperties;
}

/** A UI icon: 9×9 dot bitmap on the same grid as the KMMX lettering. Decorative; label the control instead. */
export function DotIcon({ name, class: className = 'icon', style }: DotIconProps) {
  return (
    <svg class={className} style={style} viewBox="0 0 9 9" aria-hidden="true">
      <DotRows rows={dotIcons[name]} />
    </svg>
  );
}
