import { useMemo, useRef, useState } from 'preact/hooks';
import { Option } from '../../components/ui/Option';
import { useSession } from '../../state/context';
import { EFFECTS, EYES, GESTURES, MOUTHS } from '../../state/defaults';
import type { Session } from '../../state/session';
import { degrees } from '../dashboard/QuickSettings';
import { Card, Stats } from './controls';
import s from './Settings.module.css';

// Device information (docs/REFERENCE.md › Device information): stats, device ID, firmware commit with the
// maker's easter egg, and every Bluetooth characteristic with its value in the firmware's units.

const MAKER_TAPS = 7;
const MAKER_GIF = import.meta.env.BASE_URL + 'images/Kimmix50x50.gif';

/** 0–100 in the panel, 0–255 on the suit. */
const firmwareScale = (value: number) => Math.round(value * 2.55);

type BleRow = readonly [name: string, uuid: string, value: () => string | number, available?: () => boolean];

/** Bluetooth details (BLE_INTERFACE.md), in the mockup's order. Call during render: it subscribes to what it reads. */
export function bleRows(session: Session, fps: number | undefined): BleRow[] {
  const d = session.settings.value.display, lip = session.settings.value.lip, motion = session.settings.value.motion;
  const caps = session.capabilities.value;
  const { eyes, mouth } = session.expression.value;
  const { pitch, roll, ready } = session.orientation.value;
  return [
    ['Firmware commit', 'b9725d09-7546-4e0b-9b91-486e25012a02', () => session.firmwareCommit],
    ['Eye state', '49a36bb2-1c66-4e5c-8ff3-28e55a64beb3', () => EYES.indexOf(eyes)],
    ['Display brightness', '9fdfd124-966b-44f7-8331-778c4d1512fc', () => d.displayBrightness],
    ['Lip sync', '493d06f3-0fa0-4a90-88f1-ebaed0da9b80', () => +lip.lipEnabled],
    ['Mouth state', 'f6a7b8c9-d0e1-4f5a-b1c2-3d4e5f6a7b8c', () => MOUTHS.indexOf(mouth)],
    ['Slot machine enable', 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f5', () => +session.slots.value],
    ['Horn brightness', 'a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d', () => d.horn],
    ['Cheek panel brightness', 'b2c3d4e5-f6a7-4b5c-9d0e-1f2a3b4c5d6e', () => firmwareScale(d.cheek)],
    ['Cheek background color', 'c3d4e5f6-a7b8-4c5d-9e0f-1a2b3c4d5e6f', () => d.cheekColor.toUpperCase()],
    ['Cheek sparkle color', 'd4e5f6a7-b8c9-4d5e-9f0a-1b2c3d4e5f6a', () => d.sparkle.toUpperCase()],
    ['Display color mode', 'f5a6b7c8-d9e0-4f5a-b0c1-2d3e4f5a6b7c', () => EFFECTS.indexOf(d.effect)],
    ['Display effect color 1', 'a6b7c8d9-e0f1-4a5b-c1d2-3e4f5a6b7c8d', () => d.led.toUpperCase()],
    ['Display effect color 2', 'b7c8d9e0-f1a2-4b5c-d2e3-4f5a6b7c8d9e', () => d.led2.toUpperCase()],
    ['Display effect option 1', 'c7d8e9f0-a1b2-4c5d-e2f3-4a5b6c7d8e9f', () => firmwareScale(d.thickness)],
    ['Display effect option 2', 'e7f8a9b0-c1d2-4e5f-a2b3-4c5d6e7f8a9b', () => firmwareScale(d.speed)],
    ['Display effect option 3', 'f7a8b9c0-d1e2-4f5a-b2c3-4d5e6f7a8b9c', () => +(d.direction === 'Reverse')],
    ['Motion enable flags', 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f2', () => '0x' + GESTURES.reduce((bits, key, i) => bits | (motion[key] ? 1 << i : 0), 0).toString(16).toUpperCase().padStart(2, '0')],
    ['Tap sensitivity', 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f3', () => motion.tapSensitivity],
    ['Glitch intensity', 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f4', () => motion.glitchIntensity],
    ['Fan speed', 'f1f2f3f4-a1a2-4b1b-c1c2-d1d2d3d4d5f1', () => session.settings.value.cooling.fan, () => caps.fan],
    ['Face sizes', 'b9725d08-7546-4e0b-9b91-486e25012a02', () => [d.faceEye, d.faceMouth, d.faceNose].join(' / '), () => caps.faceSize],
    ['Display FPS', 'b9725d07-7546-4e0b-9b91-486e25012a02 · notify', () => fps ?? '—'],
    ['Orientation', 'b9725d04-7546-4e0b-9b91-486e25012a02 · notify', () => (ready ? degrees(pitch) + ' ' + degrees(roll) : '—')],
    ['Viseme scores', 'b9725d05-7546-4e0b-9b91-486e25012a02 · notify', () => session.scores.value.join(' ') || '—'],
    ['Viseme status', 'b9725d03-7546-4e0b-9b91-486e25012a02 · notify', () => (lip.lipEnabled ? 'On' : 'Off')],
  ];
}

export function DevicePanel() {
  const session = useSession();
  const { connected, paired } = session.connection.value;
  const [fullId, setFullId] = useState(false);
  const [taps, setTaps] = useState(0);
  const [makerOpen, setMakerOpen] = useState(false);
  const [bleOpen, setBleOpen] = useState(false);
  const [refreshed, setRefreshed] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const firmwareButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const id = session.deviceId;

  // Values are read when the list opens, on Refresh and whenever a setting changes (the mockup's syncSettings).
  const settings = session.settings.value;
  const fps = useMemo(() => session.fps.peek().at(-1), [session, bleOpen, refreshCount, settings, connected]);
  // Read during render, so the open list follows every value it shows (FPS excepted, see above).
  const rows = bleOpen ? bleRows(session, fps).filter(([, , , available]) => !available || available()) : [];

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
            {rows.map(([name, uuid, value]) => (
              <div key={name}><dt>{name}<small>UUID {uuid}</small></dt><dd>{connected ? value() : '—'}</dd></div>
            ))}
          </dl>
          <Option class={s.option} icon="reset" disabled={!connected}
            onClick={() => { session.refresh(); setRefreshCount(n => n + 1); setRefreshed('Values refreshed at ' + new Date().toLocaleTimeString()); }}>Refresh values</Option>
          <p class={s.bleStatus} role="status">{refreshed}</p>
        </div>
      </details>
    </>
  );
}
