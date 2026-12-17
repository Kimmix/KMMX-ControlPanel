import { useRef, useState } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { Option, optionGrid } from '../../components/ui/Option';
import { SlideToggle, type SlideOption } from '../../components/ui/SlideToggle';
import { usePreferences, useSession } from '../../state/context';
import {
  DIRECTIONS, EFFECTS, OPTION_ICONS, PALETTE_KEYS, PALETTE_LIMIT, PALETTE_PRESETS, type Palette, type PaletteKey,
} from '../../state/defaults';
import { samePalette } from '../../state/preferences';
import { SettingsFacePreview } from '../preview/FacePreview';
import { Card, ResetButton, SettingSlider } from './controls';
import s from './Settings.module.css';

// Display & colors (docs/REFERENCE.md › Display & colors): preview with the lighting zone's brightness,
// face size, palettes (presets and up to 8 custom), fine-tune colours and the face effect.

type Zone = 'displayBrightness' | 'horn' | 'cheek';
const ZONES: readonly (readonly [Zone, string, 'sun' | 'horn' | 'cheek'])[] = [['displayBrightness', 'Face', 'sun'], ['horn', 'Horn', 'horn'], ['cheek', 'Cheek', 'cheek']];

export function DisplayPanel() {
  const session = useSession();
  const prefs = usePreferences();
  const display = session.settings.value.display;
  const faceSize = session.capabilities.value.faceSize;
  // The lighting zone is UI only: which zone's slider shows.
  const [zone, setZone] = useState<Zone>('displayBrightness');
  const [status, setStatus] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const custom = prefs.customPalettes.value;
  const dual = display.effect.startsWith('Dual');
  const colors = Object.fromEntries(PALETTE_KEYS.map(key => [key, display[key]])) as Palette;
  const full = custom.length >= PALETTE_LIMIT;

  const zoneOptions: SlideOption<Zone>[] = ZONES.map(([value, label, icon]) => ({ value, label, icon, extra: <span>{display[value]}%</span> }));
  const focusIn = (selector: string) => queueMicrotask(() => grid.current?.querySelector<HTMLButtonElement>(selector)?.focus());

  const addPalette = () => {
    const result = prefs.addPalette(colors);
    if (result.message) setStatus(result.message);
    if (result.ok) focusIn('[data-custom="' + result.index + '"]');
  };
  const removePalette = (index: number) => {
    setStatus(prefs.removePalette(index));
    focusIn('[data-add]');
  };

  const palette = (name: string, preset: Palette, index?: number) => (
    <button key={name} type="button" class={s.palette} aria-pressed={samePalette(preset, colors)} data-custom={index}
      style={Object.fromEntries(PALETTE_KEYS.map((key, i) => ['--c' + (i + 1), preset[key]]))} onClick={() => session.applyPalette(preset)}>
      <span class={s.strip} aria-hidden="true" />{name}
    </button>
  );

  return (
    <>
      <section class={s.surface + ' ' + s.zonePanel} aria-label="Preview and brightness">
        <SettingsFacePreview class={s.preview} noteClass={s.previewNote} />
        <div class={s.zoneRow}>
          <SlideToggle variant="thirds" class={s.zonePicker} label="Lighting zone" options={zoneOptions} value={zone} onChange={setZone} />
          <span class={s.actions}><ResetButton title="Brightness" keys={['displayBrightness', 'horn', 'cheek']} /></span>
        </div>
        {ZONES.map(([id]) => <SettingSlider key={id} id={id} hidden={id !== zone} />)}
      </section>

      <Card title="Face size" reset={['faceEye', 'faceMouth', 'faceNose']} hidden={!faceSize}>
        <SettingSlider id="faceEye" />
        <SettingSlider id="faceMouth" />
        <SettingSlider id="faceNose" />
      </Card>

      <Card title="Color and effect" class={s.colorCard} reset={['effect', 'led', 'led2', 'cheekColor', 'sparkle', 'thickness', 'speed', 'direction']}>
        <h4 class={s.sub}>Color palettes</h4>
        <div ref={grid} class={s.paletteGrid} role="group" aria-label="Color palettes">
          {PALETTE_PRESETS.map(([name, preset]) => palette(name, preset))}
          {custom.map((saved, index) => (
            <div key={index + ':' + PALETTE_KEYS.map(key => saved[key]).join()} class={s.paletteSlot}>
              {palette('Custom ' + (index + 1), saved, index)}
              <button type="button" class={s.rm} aria-label={'Remove custom ' + (index + 1)} onClick={() => removePalette(index)}><DotIcon name="minus" /></button>
            </div>
          ))}
          <button type="button" class={s.palette + ' ' + s.paletteAdd} data-add disabled={full}
            aria-label={full ? 'New palette, limit of ' + PALETTE_LIMIT + ' reached' : 'New palette from current colors'} onClick={addPalette}>
            <DotIcon name="plus" /><span>New palette</span>
          </button>
        </div>
        <p class={s.paletteStatus} role="status">{status}</p>
        <h4 class={s.sub}>Fine tune</h4>
        <div class={s.fineTune}>
          <section aria-labelledby="tune-face"><h4 id="tune-face">Face display</h4><Swatch id="led" label="Primary" /><Swatch id="led2" label="Secondary" /></section>
          <section aria-labelledby="tune-cheek"><h4 id="tune-cheek">Cheek panel</h4><Swatch id="cheekColor" label="Background" /><Swatch id="sparkle" label="Sparkle" /></section>
        </div>
        <hr class={s.divider} />
        <div class={s.choice}>
          <span id="effect-label">Face effect</span>
          <div id="effect" class={optionGrid} role="group" aria-labelledby="effect-label">
            {EFFECTS.map(effect => (
              <Option key={effect} class={s.option} icon={OPTION_ICONS[effect]} value={effect} aria-pressed={display.effect === effect}
                onClick={() => session.changeSetting('effect', effect)}>{effect}</Option>
            ))}
          </div>
        </div>
        <div hidden={!dual}><SettingSlider id="thickness" /></div>
        <div class={s.animation} hidden={!dual}>
          <SettingSlider id="speed" />
          <div class={s.directionRow + ' ' + s.control}>
            <span id="direction-label">Direction</span>
            <SlideToggle variant="raised" id="direction" labelledBy="direction-label" options={DIRECTIONS.map(value => ({ value, label: value }))}
              value={display.direction} onChange={value => session.changeSetting('direction', value)} />
          </div>
        </div>
      </Card>
    </>
  );
}

/** A colour well with its name and hex: picks live, writes when the picker closes. */
function Swatch({ id, label }: { id: PaletteKey; label: string }) {
  const session = useSession();
  const value = session.settings.value.display[id];
  return (
    <label class={s.swatch}>
      <input id={id} type="color" value={value} onInput={event => session.setSetting(id, event.currentTarget.value)} onChange={() => session.commitSetting(id)} />
      <span><span>{label}</span><span class={s.hex}>{value.toUpperCase()}</span></span>
    </label>
  );
}
