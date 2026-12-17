import { DotIcon } from '../../components/ui/DotIcon';
import { SlideToggle } from '../../components/ui/SlideToggle';
import { useSession } from '../../state/context';
import { FAN_PRESETS } from '../../state/defaults';
import { SettingSlider, SettingSwitch } from './controls';
import s from './Settings.module.css';

// Cooling fan (docs/REFERENCE.md › Cooling fan): power, readout, presets and a fine-tune slider.

type Preset = `${(typeof FAN_PRESETS)[number][1]}`;
const OPTIONS = FAN_PRESETS.map(([label, value]) => ({ value: String(value) as Preset, label }));

export function CoolingPanel() {
  const session = useSession();
  const fan = session.settings.value.cooling.fan;
  const preset = FAN_PRESETS.find(([, value]) => value === fan);
  // A custom speed sits between presets, so the pill starts its drag from the nearest one.
  const nearest = FAN_PRESETS.reduce((best, [, value], i) => (Math.abs(value - fan) < Math.abs((FAN_PRESETS[best]?.[1] ?? 0) - fan) ? i : best), 0);

  return (
    <section class={s.surface + ' ' + s.card}>
      <div class={s.cardHead}>
        <h3>Fan control</h3>
        <SettingSwitch class={s.fanToggle} control={false} aria-label="Fan power" pressed={fan > 0} onToggle={session.toggleFan} />
      </div>
      <div class={s.fanHero} role="status">
        <span class={[s.spinner, !fan && s.off].filter(Boolean).join(' ')} style={{ '--dur': (3.2 - fan / 40) + 's' }}><DotIcon name="fan" /></span>
        <div>
          <strong>{fan ? fan + '%' : 'Off'}</strong>
          <span>{fan ? (preset?.[0] ?? 'Custom') + ' · running' : 'Fan stopped'}</span>
        </div>
      </div>
      <SlideToggle variant="thirds" id="fan-presets" class={s.fanPresets} label="Fan preset" options={OPTIONS} value={preset ? String(preset[1]) as Preset : null}
        origin={nearest} inert={!fan} onChange={value => session.changeSetting('fan', Number(value))} />
      <details class={s.fanTune} inert={!fan}>
        <summary>Fine-tune</summary>
        <SettingSlider id="fan" disabled={!fan} />
      </details>
    </section>
  );
}
