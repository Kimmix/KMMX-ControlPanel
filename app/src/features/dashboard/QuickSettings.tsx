import type { ComponentChildren } from 'preact';
import { DotIcon, DotRows } from '../../components/ui/DotIcon';
import { useSession } from '../../state/context';
import styles from './QuickSettings.module.css';

// Quick settings under the preview: the four default tiles (Lip sync, Fan, Glitch, Head) with their live
// values. Tapping them, Edit mode, the tray and the reactions arrive with milestone 3.

const degrees = (angle: number) => String(angle).replace('-', '−') + '°';

/** 9×9 horizon in the corner marks; angles doubled so small tilts still show. */
function horizonRows(pitch: number, roll: number): string[] {
  return Array.from({ length: 9 }, (_, y) => Array.from({ length: 9 }, (_, x) =>
    (x % 8 === 0 && y % 8 === 0) || y === Math.max(1, Math.min(7, Math.round(4 + pitch / 6 + Math.tan(2 * roll * Math.PI / 180) * (x - 4)))) ? '#' : '.').join(''));
}

/** Seven dot columns, bottom aligned, two cells apart. */
function meterRows(columns: readonly number[]): string[] {
  return Array.from({ length: 9 }, (_, y) => columns.map(h => (y >= 9 - h ? '#' : '.')).join('.'));
}

function Tile({ children, ...rest }: { children: ComponentChildren } & Record<string, unknown>) {
  return <div class={styles.slot} data-boot><button type="button" {...rest}>{children}</button></div>;
}

export function QuickSettings() {
  const session = useSession();
  const connected = session.connection.value.connected;
  const loading = session.connection.value.loading;
  const lipOn = session.lipEnabled.value;
  const meter = session.lipMeter.value;
  const live = lipOn && connected && meter;
  const fan = session.fan.value;
  const { pitch, roll } = session.orientation.value;

  return (
    <div class={styles.quick}>
      <div class={styles.qhead} data-boot>
        <span id="quickTitle">Quick settings</span>
        <button type="button" class={styles.edit} aria-pressed="false">Edit</button>
      </div>
      <div class={styles.tiles} role="group" aria-labelledby="quickTitle" inert={loading}>
        <Tile data-on={String(lipOn)}>
          <span class="flex items-center justify-between gap-3">
            <svg class={styles.meter} viewBox="0 0 13 9" aria-hidden="true"><DotRows rows={meterRows(live ? meter.columns : [1, 1, 1, 1, 1, 1, 1])} /></svg>
            <small>{!lipOn ? 'Off' : live ? meter.level + '%' : '—'}</small>
          </span>
          Lip sync
        </Tile>
        {session.capabilities.fan && (
          <Tile aria-pressed={fan > 0}>
            <span class="flex items-center justify-between gap-3">
              <DotIcon name="fan" class={['icon', styles.spinner, !fan && styles.off].filter(Boolean).join(' ')} style={{ '--dur': (3.2 - fan / 40) + 's' }} />
              <small>{fan ? fan + '%' : 'Off'}</small>
            </span>
            Fan
          </Tile>
        )}
        <Tile class={styles.react}>
          <span class="flex items-center justify-between gap-3"><DotIcon name="glitch" /><small>Tap</small></span>
          Glitch<span class={styles.drain} aria-hidden="true" />
        </Tile>
        <Tile aria-label={'Head: pitch ' + degrees(pitch) + ', roll ' + degrees(roll) + '. Tap to recenter.'}>
          <span class="flex items-center justify-between gap-3">
            <svg class={'icon ' + styles.head} viewBox="0 0 9 9" aria-hidden="true"><DotRows rows={horizonRows(pitch, roll)} /></svg>
            <small>{pitch || roll ? degrees(pitch) + ' ' + degrees(roll) : 'Level'}</small>
          </span>
          Head
        </Tile>
      </div>
    </div>
  );
}
