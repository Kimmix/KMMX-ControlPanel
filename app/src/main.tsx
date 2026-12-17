import { render } from 'preact';
import { App } from './app';
import { createSimulator } from './device/simulator';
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

// The simulator is the device for this release; a Web Bluetooth adapter can be injected here later.
const session = createSession(createSimulator(), {
  initial: { gate: preferences.micSensitivity.peek() },
  onCommit: changes => { if (changes.gate !== undefined) preferences.micSensitivity.value = changes.gate; },
});
const navigation = createNavigation(window.history, () => matchMedia('(max-width: 760px)').matches);

document.documentElement.dataset.build = __APP_BUILD__;
startPwa();

render(<App session={session} navigation={navigation} preferences={preferences} />, document.getElementById('app')!);
