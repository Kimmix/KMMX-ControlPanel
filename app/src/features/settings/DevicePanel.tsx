import { useEffect, useRef, useState } from 'preact/hooks';
import { Option } from '../../components/ui/Option';
import { bleRowViews } from '../../device/raw';
import { useSession } from '../../state/context';
import { Card, Stats } from './controls';
import s from './Settings.module.css';

// Device information (docs/REFERENCE.md › Device information): stats, device ID, firmware commit with the
// maker's easter egg, and every readable Bluetooth characteristic as the suit last sent it (src/device/raw.ts).

const MAKER_TAPS = 7;
const MAKER_GIF = import.meta.env.BASE_URL + 'images/Kimmix50x50.gif';
/** How often the open Bluetooth details list picks up new bytes (notifications arrive up to 10 times a second). */
export const BLE_SNAPSHOT_MS = 500;

export function DevicePanel() {
  const session = useSession();
  const { connected, paired } = session.connection.value;
  const [fullId, setFullId] = useState(false);
  const [taps, setTaps] = useState(0);
  const [makerOpen, setMakerOpen] = useState(false);
  const [bleOpen, setBleOpen] = useState(false);
  const [refreshed, setRefreshed] = useState('');
  const firmwareButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const id = session.deviceId;

  // While the list is open it takes a fresh snapshot of the suit's bytes on every render, which a setting
  // change, Refresh or the tick below causes.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!bleOpen || !connected) return;
    const timer = setInterval(() => setTick(n => n + 1), BLE_SNAPSHOT_MS);
    return () => clearInterval(timer);
  }, [bleOpen, connected]);
  void session.settings.value;
  const rows = bleOpen && connected ? bleRowViews(session.rawValues()) : [];

  const tapFirmware = () => {
    if (makerOpen) return;
    const next = taps + 1;
    setTaps(next);
    if (next >= MAKER_TAPS) {
      setMakerOpen(true);
      queueMicrotask(() => closeButton.current?.focus());
    }
  };
  const closeMaker = () => {
    setMakerOpen(false);
    setTaps(0);
    firmwareButton.current?.focus();
  };
  const left = MAKER_TAPS - taps;

  return (
    <>
      <Card title={session.deviceName}>
        <p>{session.demo ? 'Simulated controller' : 'Bluetooth controller'}</p>
        <Stats entries={[['Device name', session.deviceName], ['Connection', session.status.value.long, true]]} />
        <button type="button" class={s.build} onClick={() => { if (paired) setFullId(on => !on); }}>
          <span>Device ID</span>
          <b>{paired ? (fullId ? id : id.slice(-6)).toUpperCase() : '—'}</b>
          <small>{paired ? (fullId ? 'Tap to shorten' : 'Tap to show the full ID') : 'Connect once to read it'}</small>
        </button>
        <button ref={firmwareButton} type="button" class={s.build} onClick={tapFirmware}>
          <span>Firmware commit</span>
          <b>{connected ? session.firmwareCommit : '—'}</b>
          <small aria-live="polite">
            {makerOpen ? 'Signed by the maker' : taps >= 3 ? (
              <>{left} {left === 1 ? 'tap' : 'taps'} to go<span class={s.dots} aria-hidden="true">
                {Array.from({ length: MAKER_TAPS }, (_, i) => <i key={i} class={i < taps ? s.on : undefined} />)}
              </span></>
            ) : ''}
          </small>
        </button>
        <div class={s.maker} role="group" aria-labelledby="maker-title" hidden={!makerOpen}>
          <img src={MAKER_GIF} alt="Kimmix, a black dragon with a pink visor and horns" />
          <div>
            <h4 id="maker-title">Made with care by Kimmix</h4>
            <p>Thank you for wearing my work. I hope it makes you smile as much as I did building it.</p>
            <button ref={closeButton} type="button" onClick={closeMaker}>Close note</button>
          </div>
        </div>
      </Card>

      <details class={s.surface + ' ' + s.card} id="ble-details" onToggle={event => setBleOpen(event.currentTarget.open)}>
        <summary><h3>Bluetooth details</h3></summary>
        <div class={s.disclosure}>
          <dl class={s.ble}>
            {rows.map(row => (
              <div key={row.name}>
                <dt>{row.label}<small>UUID {row.uuid}</small></dt>
                <dd>{row.value}<small>{row.bytes}{row.source === 'write' ? ' · sent by the panel, Refresh reads it back' : ''}</small></dd>
              </div>
            ))}
          </dl>
          {bleOpen && !rows.length && <p class={s.bleEmpty}>{connected ? 'Reading the suit…' : 'Connect to read the suit.'}</p>}
          <Option class={s.option} icon="reset" disabled={!connected}
            onClick={() => { session.refresh(); setRefreshed('Values refreshed at ' + new Date().toLocaleTimeString()); }}>Refresh values</Option>
          <p class={s.bleStatus} role="status">{refreshed}</p>
        </div>
      </details>
    </>
  );
}
