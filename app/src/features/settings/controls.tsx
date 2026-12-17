import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { DotIcon } from '../../components/ui/DotIcon';
import { useTouchSlider } from '../../hooks/useTouchSlider';
import { useSession } from '../../state/context';
import { formatRange, RANGES, rangeFill, type RangeKey, type RangeSpec, type SettingKey } from '../../state/defaults';
import type { FlatSettings, WriteSource } from '../../state/session';
import s from './Settings.module.css';

// Settings building blocks (the mockup's range(), toggle(), card(), stats() helpers).

/** The card title's reset button: restores `keys` to their defaults (a write). */
export function ResetButton({ title, keys, source }: { title: string; keys: readonly SettingKey[]; source?: WriteSource }) {
  const session = useSession();
  return (
    <button type="button" aria-label={'Reset ' + title.toLowerCase()} onClick={() => session.resetSettings(keys, source)}>
      <DotIcon name="reset" />
    </button>
  );
}

interface CardProps {
  title: string;
  /** Keys the reset button restores; no button without them. */
  reset?: readonly SettingKey[];
  resetTitle?: string;
  source?: WriteSource;
  actions?: ComponentChildren;
  class?: string;
  off?: boolean;
  children: ComponentChildren;
  id?: string;
  hidden?: boolean;
}

export function Card({ title, reset, resetTitle, source, actions, class: className, off, children, id, hidden }: CardProps) {
  const head = reset || actions
    ? (
      <div class={s.cardHead}>
        <h3>{title}</h3>
        <span class={s.actions}>{reset && <ResetButton title={resetTitle ?? title} keys={reset} source={source} />}{actions}</span>
      </div>
    )
    : <h3>{title}</h3>;
  return (
    <section id={id} class={[s.surface, s.card, off && s.off, className].filter(Boolean).join(' ')} inert={off} hidden={hidden}>
      {head}
      {children}
    </section>
  );
}

type NumberKey = RangeKey & { [K in keyof FlatSettings]: FlatSettings[K] extends number ? K : never }[keyof FlatSettings];

interface SliderProps {
  id: NumberKey;
  source?: WriteSource;
  hidden?: boolean;
  disabled?: boolean;
}

/** Live app slider bar: label and value inside, inverted over the white fill. Sends while moving (throttled), saves on release. */
export function SettingSlider({ id, source, hidden, disabled }: SliderProps) {
  const session = useSession();
  const { label, min, max, step, icon }: RangeSpec = RANGES[id];
  const value = session.values.value[id];
  return (
    <div class={s.slider} hidden={hidden}>
      {icon && <DotIcon name={icon} />}
      <div class={s.row}><label for={id}>{label}</label><output for={id}>{formatRange(id, value)}</output></div>
      <RangeInput id={id} min={min} max={max} step={step} value={value} disabled={disabled} source={source} />
    </div>
  );
}

/** A setting's range input: sends while dragging, saves on release; a vertical swipe on it scrolls instead. */
export function RangeInput({ id, value, source, ...rest }: { id: NumberKey; value: number; source?: WriteSource; min: number; max: number; step: number; disabled?: boolean; 'aria-label'?: string }) {
  const session = useSession();
  const touch = useTouchSlider(at => { session.dragSetting(id, at, source); session.commitSetting(id, source); });
  return (
    <input
      id={id} type="range" value={value} {...rest} {...touch.props}
      style={{ '--lit': rangeFill(id, value) }}
      onInput={event => touch.allow(event.currentTarget, value) && session.dragSetting(id, +event.currentTarget.value, source)}
      onChange={() => session.commitSetting(id, source)}
    />
  );
}

/** Filled switch row (Lip sync); the button carries aria-pressed and the label. */
export function SettingSwitch({ label, pressed, onToggle, control = true, class: className, ...rest }: { label?: string; pressed: boolean; onToggle: () => void; control?: boolean; class?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'label'>) {
  return (
    <button type="button" class={[s.switchRow, control && s.control, className].filter(Boolean).join(' ')} aria-pressed={pressed} onClick={onToggle} {...rest}>
      {label}<span class={s.switch} aria-hidden="true" />
    </button>
  );
}

export function Stats({ entries, class: className }: { entries: readonly (readonly [label: string, value: ComponentChildren, live?: boolean])[]; class?: string }) {
  return (
    <dl class={[s.stats, className].filter(Boolean).join(' ')}>
      {entries.map(([label, value, live]) => <div key={label}><dt>{label}</dt><dd aria-live={live ? 'polite' : undefined}>{value}</dd></div>)}
    </dl>
  );
}

export { s as settingsStyles };
