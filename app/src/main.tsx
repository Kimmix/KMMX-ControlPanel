import { render } from 'preact';
import { App } from './app';
import { createSimulator } from './device/simulator';
import { createSession } from './state/session';
import './styles/global.css';

// The simulator is the device for this release; a Web Bluetooth adapter can be injected here later.
const session = createSession(createSimulator());

render(<App session={session} />, document.getElementById('app')!);
