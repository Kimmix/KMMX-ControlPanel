import { useState } from 'preact/hooks';
import { faceArt, type EyeName, type MouthName } from '../../assets/face-art';
import { DotIcon } from '../../components/ui/DotIcon';
import { SlideToggle, type SlideOption } from '../../components/ui/SlideToggle';
import { SwitchTrack } from '../../components/ui/SwitchTrack';
import { useSession } from '../../state/context';
import { EYES, MOUTHS, type ExpressionPart } from '../../state/defaults';
import styles from './Library.module.css';

const MODES: readonly SlideOption<ExpressionPart>[] = [
  { value: 'eyes', label: 'Eye' },
  { value: 'mouth', label: 'Mouth' },
];

/** Expression library: Eye / Mouth toggle, lip sync switch (Mouth), expression tiles and Shuffle. */
export function Library() {
  const session = useSession();
  // Which list is showing is local to the library.
  const [mode, setMode] = useState<ExpressionPart>('eyes');
  const lipEnabled = session.settings.value.lip.lipEnabled;
  const selected = session.expression.value[mode];
  const locked = mode === 'mouth' && lipEnabled;
  const names: readonly (EyeName | MouthName)[] = mode === 'eyes' ? EYES : MOUTHS;
  const art = (name: EyeName | MouthName) => (mode === 'eyes' ? faceArt.eyes[name as EyeName] : faceArt.mouth[name as MouthName]);

  const shuffle = () => {
    const others = names.filter(name => name !== selected);
    const pick = others[Math.floor(Math.random() * others.length)];
    if (pick) session.selectExpression(mode, pick);
  };

  return (
    <section class={styles.library} aria-labelledby="heading">
      <div class={'flex items-center justify-between gap-3 ' + styles.head} data-boot>
        <h2 id="heading">Face</h2>
        <SlideToggle options={MODES} value={mode} onChange={setMode} label="Expression type" />
      </div>
      <div class={[styles.choices, mode === 'mouth' && styles.mouthChoices].filter(Boolean).join(' ')}>
        {mode === 'mouth' && (
          <button type="button" class={styles.sync} aria-pressed={lipEnabled} onClick={() => session.setLipSync(!lipEnabled)} data-boot>
            <DotIcon name="audio" />
            <span>Lip sync<small>{lipEnabled ? 'Your voice moves the mouth' : 'Pick a mouth below'}</small></span>
            <SwitchTrack />
          </button>
        )}
        <div class={[styles.grid, mode === 'mouth' && styles.mouth].filter(Boolean).join(' ')} role="group"
          aria-label={mode === 'eyes' ? 'Eye expressions' : 'Mouth states'}>
          {names.map(name => {
            const { box, d } = art(name);
            return (
              <button key={name} type="button" disabled={locked} aria-pressed={!locked && name === selected}
                onClick={() => session.selectExpression(mode, name)} data-boot>
                <svg class={styles.art} viewBox={box} aria-hidden="true"><path d={d} /></svg>
                {name}
              </button>
            );
          })}
          <button type="button" class={styles.shuffle} disabled={locked} onClick={shuffle} data-boot>
            <DotIcon name="shuffle" />Shuffle
          </button>
        </div>
      </div>
    </section>
  );
}
