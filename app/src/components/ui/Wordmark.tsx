import type { Ref } from 'preact';
import { letters, markRows } from '../../assets/wordmark';

const R = .424;

/** KMMX dot lettering; the last circle is the accent dot (the connection light). */
export function Logo({ class: className }: { class?: string }) {
  const dots: { x: number; y: number }[] = [];
  let offset = .5;
  for (const letter of 'KMMX' as const) {
    const rows = letters[letter as keyof typeof letters];
    rows.forEach((row, y) => [...row].forEach((value, x) => { if (value === '1') dots.push({ x: x + offset, y: y + .5 }); }));
    offset += rows[0].length + 2;
  }
  return (
    <svg class={className} viewBox="0 0 45 9" aria-hidden="true">
      {dots.map(({ x, y }) => <circle key={x + ',' + y} cx={x} cy={y} r={R} fill="currentColor" />)}
      <circle cx={43} cy={7.5} r={1.5} fill="var(--accent)" />
    </svg>
  );
}

export interface MarkDot { x: number; y: number; r: number; pink: boolean }

/** The 11×9 control-icon mark in the mark's own units; the splash logo's dots fly onto these. */
export const MARK_DOTS: MarkDot[] = markRows.flatMap((row, y) => [...row].flatMap((value, x) =>
  value === '.' ? [] : [{ x: x + .5, y: y + .5, r: R, pink: value === 'P' }]));

export function Mark({ class: className, svgRef }: { class?: string; svgRef?: Ref<SVGSVGElement> }) {
  return (
    <svg ref={svgRef} class={className} viewBox="0 0 11 9" aria-hidden="true">
      {MARK_DOTS.map(({ x, y, r, pink }) => <circle key={x + ',' + y} cx={x} cy={y} r={r} fill={pink ? 'var(--accent)' : 'currentColor'} />)}
    </svg>
  );
}
