import { render } from 'preact';
import { App } from './app';
import { createSimulator } from './device/simulator';
import { createNavigation } from './state/navigation';
import { createPreferences } from './state/preferences';
import { createSession } from './state/session';
import './styles/global.css';

// The simulator is the device for this release; a Web Bluetooth adapter can be injected here later.
const session = createSession(createSimulator());
const navigation = createNavigation(window.history, () => matchMedia('(max-width: 760px)').matches);
const preferences = createPreferences();

render(<App session={session} navigation={navigation} preferences={preferences} />, document.getElementById('app')!);
