import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDemoHost } from './host/demo';
import { createHttpHost } from './host/http';
import type { Host } from './host/types';
import './styles/app.css';
import { App } from './ui/App';
import { StudioProvider } from './ui/store';

// The artifact build, and `?demo` during development, run on sample data in
// memory. The desktop build talks to the Go process that serves this page.
const demo = import.meta.env.MODE === 'artifact' || new URLSearchParams(location.search).has('demo');
const host: Host = demo ? createDemoHost() : createHttpHost();
const root = createRoot(document.getElementById('root')!);

host.session().then((session) => {
  root.render(<StrictMode><StudioProvider host={host} session={session}><App /></StudioProvider></StrictMode>);
}).catch((err: unknown) => {
  root.render(<div style={{ padding: 32, fontFamily: 'system-ui' }}><h1>OKF Studio could not start</h1><p>{String(err)}</p></div>);
});
