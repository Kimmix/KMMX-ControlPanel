import type { Ref } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { closeDialog, Dialog, DialogClose, dialogStyles as d, openDialog } from '../../components/ui/Dialog';
import { DotIcon } from '../../components/ui/DotIcon';
import { Option, optionGrid } from '../../components/ui/Option';
import { useSession } from '../../state/context';

// The device button's dialogs (docs/REFERENCE.md › Screen states): Device connection with its demo
// controls (simulator only), the Restart confirmation and the Device disconnected popup (#disconnectPopup in
// the live app), which opens whenever the link drops.

export function DeviceDialogs({ infoRef }: { infoRef: Ref<HTMLDialogElement> }) {
  const session = useSession();
  const info = useRef<HTMLDialogElement | null>(null);
  const lost = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const { connected, connecting, restarting, writeError } = session.connection.value;
  const status = session.status.value.long;
  const { fan, faceSize } = session.capabilities.value;
  const sensors = session.localSensors.value;
  const name = session.deviceName;

  const setInfo = (el: HTMLDialogElement | null) => {
    info.current = el;
    if (typeof infoRef === 'function') infoRef(el);
    else if (infoRef) infoRef.current = el;
  };

  const loseConnection = async () => {
    await closeDialog(info.current);
    session.loseConnection();
  };
  // Every dropped link (a real suit out of range, or the demo's Lose connection) opens Device disconnected.
  const lostCount = session.lostCount.value;
  useEffect(() => {
    if (!lostCount) return;
    void (async () => {
      await closeDialog(info.current);
      openDialog(lost.current);
    })();
  }, [lostCount]);
  const offerUpdate = () => {
    session.offerUpdate();
    void closeDialog(info.current);
  };

  return (
    <>
      <Dialog dialogRef={setInfo} controller id="info" aria-labelledby="infoTitle" aria-describedby="connection-note">
        <div class="flex items-center justify-between gap-3">
          <span class={'flex items-center gap-2.5 ' + d.tag}><DotIcon name="device" />Device connection</span>
          <DialogClose><DotIcon name="close" /></DialogClose>
        </div>
        <div class={d.panel}>
          <div>
            <h2 id="infoTitle">{name}</h2>
            <span class={[d.status, connected && writeError && d.error].filter(Boolean).join(' ')} role="status">{status}</span>
          </div>
          <div class={d.matrix} aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
        </div>
        <p id="connection-note">{session.demo
          ? 'This controller is simulated. The preview uses no Bluetooth, and your sensors only if you turn them on below.'
          : 'A real suit over Bluetooth. Lip sync listens through the suit’s own microphone.'}</p>
        <div class="flex items-center justify-between gap-3">
          {/* aria-disabled, not disabled, so focus can return to the button after the confirm closes. */}
          <button ref={restartButton} type="button" class={d.action + ' ' + d.accent} aria-disabled={restarting}
            onClick={() => { if (!restarting) openDialog(confirm.current); }}>Restart</button>
          <button type="button" class={d.action + ' ' + d.connect} disabled={restarting || connecting}
            onClick={() => (connected ? session.disconnect() : session.connect())}>{connected ? 'Disconnect' : 'Reconnect'}</button>
        </div>
        {/* Simulator only: triggers the live app's states that a simulated device never reaches by itself. */}
        {session.demo && <details class={d.demo}>
          <summary>Simulate</summary>
          <div class={optionGrid}>
            <Option class={d.small} disabled={!connected} onClick={() => void loseConnection()}>Lose connection</Option>
            <Option class={d.small} aria-pressed={session.failNext.value} onClick={() => session.failNextWrite(!session.failNext.peek())}>Fail next change</Option>
            <Option class={d.small} onClick={offerUpdate}>Offer an update</Option>
            <Option class={d.small} aria-pressed={fan} onClick={() => session.setCapability('fan', !fan)}>Fan fitted</Option>
            <Option class={d.small} aria-pressed={faceSize} onClick={() => session.setCapability('faceSize', !faceSize)}>Face size support</Option>
            <Option class={d.small} aria-pressed={sensors.motion} onClick={() => session.useLocalSensor('motion', !sensors.motion)}>Use my motion sensor</Option>
            <Option class={d.small} aria-pressed={sensors.mic} onClick={() => session.useLocalSensor('mic', !sensors.mic)}>Use my microphone</Option>
          </div>
        </details>}
      </Dialog>

      <Dialog dialogRef={lost} id="lost" aria-labelledby="lost-title" aria-describedby="lost-note"
        onClose={value => { if (value === 'reconnect') session.connect(); if (value === 'refresh') location.reload(); }}>
        <h2 id="lost-title">Device disconnected</h2>
        <p id="lost-note">The link to {name} dropped.</p>
        <form method="dialog" class={'flex items-center justify-between gap-3 ' + d.flat}>
          <button class={d.action + ' ' + d.dark} value="refresh">Refresh page</button>
          <button class={d.action} value="reconnect" autofocus>Reconnect</button>
        </form>
      </Dialog>

      <Dialog dialogRef={confirm} id="restart-confirm" aria-labelledby="restart-title"
        onClose={value => { restartButton.current?.focus(); if (value === 'restart') session.restart(); }}>
        <h2 id="restart-title">Restart {name}?</h2>
        <p>{session.demo ? 'The simulated device will disconnect briefly. Your settings will be kept.' : 'The suit will disconnect while it restarts, then the panel reconnects. Lip sync tuning resets to the firmware defaults.'}</p>
        <form method="dialog" class="flex items-center justify-between gap-3">
          <button class={d.action + ' ' + d.dark} value="cancel" autofocus>Cancel</button>
          <button class={d.action + ' ' + d.accent} value="restart">Restart</button>
        </form>
      </Dialog>
    </>
  );
}
