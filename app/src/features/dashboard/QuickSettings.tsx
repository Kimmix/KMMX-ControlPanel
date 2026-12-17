import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { useComputed } from '@preact/signals';
import { useRef, useState } from 'preact/hooks';
import type { DotIconName } from '../../assets/dot-icons';
import { DotIcon, DotRows } from '../../components/ui/DotIcon';
import type { ReactionName } from '../../device/types';
import { useNavigation, usePreferences, useSession } from '../../state/context';
import { GESTURES } from '../../state/defaults';
import { trayGroups, type QuickTile } from '../../state/preferences';
import styles from './QuickSettings.module.css';

// Quick settings under the preview: live tiles (docs/REFERENCE.md › Quick settings tiles), editable.
// Edit wiggles the tiles and shows remove buttons and a tray of hidden tiles; reactions are tiles too.

export const degrees = (angle: number) => String(angle).replace('-', '−') + '°';

/** 9×9 horizon in the corner marks; angles doubled so small tilts still show. */
function horizonRows(pitch: number, roll: number): string[] {
  return Array.from({ length: 9 }, (_, y) => Array.from({ length: 9 }, (_, x) =>
    (x % 8 === 0 && y % 8 === 0) || y === Math.max(1, Math.min(7, Math.round(4 + pitch / 6 + Math.tan(2 * roll * Math.PI / 180) * (x - 4)))) ? '#' : '.').join(''));
}

/** Seven dot columns, bottom aligned, two cells apart. */
function meterRows(columns: readonly number[]): string[] {
  return Array.from({ length: 9 }, (_, y) => columns.map(h => (y >= 9 - h ? '#' : '.')).join('.'));
}

const REACTIONS: Partial<Record<QuickTile, [ReactionName, DotIconName]>> = { Glitch: ['glitch', 'glitch'], Blink: ['blink', 'blink'], Hearts: ['hearts', 'heart'] };
const FLAT_METER = [1, 1, 1, 1, 1, 1, 1];

export function QuickSettings() {
  const session = useSession();
  const nav = useNavigation();
  const prefs = usePreferences();
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const tray = useRef<HTMLDivElement>(null);

  const { connected, loading } = session.connection.value;
  const { display, lip, motion, cooling } = session.settings.value;
  const fan = cooling.fan;
  const gestures = GESTURES.filter(key => motion[key]).length;
  // Live readings are read only in the small components that show them, so a sample redraws those, not every tile.
  const headLabel = useComputed(() => {
    const { pitch, roll, ready } = session.orientation.value;
    return ready ? 'Head: pitch ' + degrees(pitch) + ', roll ' + degrees(roll) + '. Tap to recenter.' : 'Head: no reading.';
  });
  const reaction = session.reaction.value;
  const layout = prefs.quickLayout.value;
  const unavailable: QuickTile[] = session.capabilities.value.fan ? [] : ['Fan'];
  const groups = trayGroups(layout, unavailable);

  const toggleEdit = () => setEditing(on => !on);
  const remove = (tile: QuickTile) => {
    prefs.removeTile(tile);
    editButton.current?.focus();
  };
  const add = (tile: QuickTile) => {
    prefs.addTile(tile);
    // Focus the next add button, or Edit once the tray is empty (after the tray re-renders).
    queueMicrotask(() => (tray.current?.querySelector<HTMLButtonElement>('button') ?? editButton.current)?.focus());
  };

  const tile = (name: QuickTile): [ButtonHTMLAttributes<HTMLButtonElement> & { 'data-on'?: string }, ComponentChildren] => {
    const react = REACTIONS[name];
    if (react) {
      const [id, icon] = react;
      const firing = reaction?.name === id && reaction.firing;
      return [
        { class: [styles.react, firing && styles.firing].filter(Boolean).join(' '), style: firing ? { '--ms': reaction.ms + 'ms' } : undefined, onClick: () => session.fireReaction(id) },
        <>
          <span class="flex items-center justify-between gap-3"><DotIcon name={icon} /><small>Tap</small></span>
          {name}<span key={firing ? reaction.shot : 0} class={styles.drain} aria-hidden="true" />
        </>,
      ];
    }
    switch (name) {
      case 'Lip sync':
        // Lit when on, but it opens a page, so not a toggle.
        return [
          { 'data-on': String(lip.lipEnabled), onClick: () => nav.openFromTile('lip') },
          <>
            <LipReading enabled={lip.lipEnabled && connected} />
            Lip sync
          </>,
        ];
      case 'Fan':
        return [
          { 'aria-pressed': fan > 0, onClick: session.cycleFan },
          <>
            <span class="flex items-center justify-between gap-3">
              <span class={[styles.spinner, !fan && styles.off].filter(Boolean).join(' ')} style={{ '--dur': (3.2 - fan / 40) + 's' }}><DotIcon name="fan" /></span>
              <small>{fan ? fan + '%' : 'Off'}</small>
            </span>
            Fan
          </>,
        ];
      case 'Head':
        return [
          { 'aria-label': headLabel, onClick: session.recenter },
          <><HeadReading />Head</>,
        ];
      case 'Boop':
        return [
          { 'aria-pressed': motion.boop, onClick: session.toggleBoop },
          <><span class="flex items-center justify-between gap-3"><DotIcon name="boop" /><small>{motion.boop ? 'On' : 'Off'}</small></span>Boop</>,
        ];
      case 'Gestures':
        return [
          { 'aria-pressed': gestures > 0, onClick: session.toggleGestures },
          <><span class="flex items-center justify-between gap-3"><DotIcon name="motion" /><small>{gestures}/5</small></span>Gestures</>,
        ];
      default:
        return [
          { onClick: session.cycleBrightness },
          <>
            <span class="flex items-center justify-between gap-3">
              <span class={styles.glow} style={{ '--glow': .2 + display.displayBrightness / 125 }} aria-hidden="true" />
              <small>{display.displayBrightness}%</small>
            </span>
            Brightness
          </>,
        ];
    }
  };

  return (
    <div class={[styles.quick, editing && styles.editing].filter(Boolean).join(' ')}>
      <div class={styles.qhead} data-boot>
        <span id="quickTitle">Quick settings</span>
        <button ref={editButton} type="button" class={styles.edit} aria-pressed={editing} onClick={toggleEdit}>{editing ? 'Done' : 'Edit'}</button>
      </div>
      <div class={styles.tiles} role="group" aria-labelledby="quickTitle" inert={loading}>
        {layout.order.map(name => {
          const [attrs, content] = tile(name);
          return (
            <div key={name} class={styles.slot} data-name={name} hidden={layout.hidden.includes(name) || unavailable.includes(name)} data-boot>
              <button type="button" {...attrs}>{content}</button>
              <button type="button" class={styles.rm} aria-label={'Remove ' + name} onClick={() => remove(name)}><DotIcon name="minus" /></button>
            </div>
          );
        })}
      </div>
      <div ref={tray} class={styles.tray} aria-label="Add to quick settings" role="group" hidden={!editing}>
        {groups.settings.length > 0 && <><b>Settings</b>{groups.settings.map(name => <AddButton key={name} name={name} onAdd={add} />)}</>}
        {groups.reactions.length > 0 && <><b>Reactions</b>{groups.reactions.map(name => <AddButton key={name} name={name} onAdd={add} />)}</>}
      </div>
    </div>
  );
}

function LipReading({ enabled }: { enabled: boolean }) {
  const session = useSession();
  const meter = session.lipMeter.value;
  const live = enabled && meter;
  return (
    <span class="flex items-center justify-between gap-3">
      <svg class={styles.meter} viewBox="0 0 13 9" aria-hidden="true"><DotRows rows={meterRows(live ? meter.columns : FLAT_METER)} /></svg>
      <small>{!session.settings.value.lip.lipEnabled ? 'Off' : live ? meter.level + '%' : '—'}</small>
    </span>
  );
}

function HeadReading() {
  const { pitch, roll, ready } = useSession().orientation.value;
  return (
    <span class="flex items-center justify-between gap-3">
      <svg class={'icon ' + styles.head} viewBox="0 0 9 9" aria-hidden="true"><DotRows rows={horizonRows(pitch, roll)} /></svg>
      <small>{!ready ? '—' : pitch || roll ? degrees(pitch) + ' ' + degrees(roll) : 'Level'}</small>
    </span>
  );
}

function AddButton({ name, onAdd }: { name: QuickTile; onAdd: (name: QuickTile) => void }) {
  return <button type="button" class={styles.add} onClick={() => onAdd(name)}><DotIcon name="plus" />{name}</button>;
}

