import { render } from 'preact';
import { App } from './app';
import { chooseDevice } from './device/select';
import { createNavigation } from './state/navigation';
import { createPreferences } from './state/preferences';
import { startPwa } from './pwa';
import { createSession } from './state/session';
import { browserStorage, loadPrefs, persistPreferences } from './state/storage';
import './styles/global.css';

// Saved preferences come back on launch; everything else starts from the mockup defaults at the pairing splash.
const storage = browserStorage();
const preferences = createPreferences(loadPrefs(storage));
persistPreferences(preferences, storage);

// The single injection point: a real suit over Web Bluetooth, or the simulator in demo mode (device/select.ts).
const session = createSession(chooseDevice(), {
  initial: { gate: preferences.micSensitivity.peek() },
  onCommit: changes => { if (changes.gate !== undefined) preferences.micSensitivity.value = changes.gate; },
});
const navigation = createNavigation(window.history, () => matchMedia('(max-width: 760px)').matches);

document.documentElement.dataset.build = __APP_BUILD__;
startPwa();

render(<App session={session} navigation={navigation} preferences={preferences} />, document.getElementById('app')!);
