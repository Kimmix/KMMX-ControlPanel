import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { DotIcon } from '../../components/ui/DotIcon';
import { useTouchSlider } from '../../hooks/useTouchSlider';
import { useSession } from '../../state/context';
import { formatRange, RANGES, rangeFill, rangePosition, rangeValue, TRACK_STEPS, type RangeKey, type RangeSpec, type SettingKey } from '../../state/defaults';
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
  const { label, icon }: RangeSpec = RANGES[id];
  const value = session.values.value[id];
  return (
    <div class={s.slider} hidden={hidden}>
      {icon && <DotIcon name={icon} />}
      <div class={s.row}><label for={id}>{label}</label><output for={id}>{formatRange(id, value)}</output></div>
      <RangeInput id={id} value={value} disabled={disabled} source={source} />
    </div>
  );
}

/** Keys a curved slider handles itself, so arrows still step by the setting's own step. */
const STEP_KEYS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

/**
 * A setting's range input: sends while dragging, saves on release; a vertical swipe on it scrolls instead.
 * A curved range (RANGES mid) runs the input over track positions and reports the real value through aria;
 * arrows step the value by its step, Page Up/Down move a tenth of the track, Home/End go to the ends.
 */
export function RangeInput({ id, value, source, ...rest }: { id: NumberKey; value: number; source?: WriteSource; disabled?: boolean; 'aria-label'?: string }) {
  const session = useSession();
  const { min, max, step, mid }: RangeSpec = RANGES[id];
  const curved = mid !== undefined;
  const toValue = (input: number) => curved ? rangeValue(id, input / TRACK_STEPS) : input;
  const shown = curved ? Math.round(rangePosition(id, value) * TRACK_STEPS) : value;
  const touch = useTouchSlider(at => { session.dragSetting(id, toValue(at), source); session.commitSetting(id, source); });
  const set = (next: number) => {
    if (next === value) return;
    session.dragSetting(id, next, source);
    session.commitSetting(id, source);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const at = rangePosition(id, value);
    const next = event.key in STEP_KEYS ? +Math.min(max, Math.max(min, value + STEP_KEYS[event.key]! * step)).toFixed(6)
      : event.key === 'PageUp' ? rangeValue(id, at + .1)
        : event.key === 'PageDown' ? rangeValue(id, at - .1)
          : event.key === 'Home' ? min
            : event.key === 'End' ? max : null;
    if (next === null) return;
    event.preventDefault();
    set(next);
  };
  return (
    <input
      id={id} type="range" value={shown} {...rest} {...touch.props}
      {...(curved
        ? { min: 0, max: TRACK_STEPS, step: 1, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-valuetext': formatRange(id, value), onKeyDown }
        : { min, max, step })}
      style={{ '--lit': rangeFill(id, value) }}
      onInput={event => touch.allow(event.currentTarget, shown) && session.dragSetting(id, toValue(+event.currentTarget.value), source)}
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
