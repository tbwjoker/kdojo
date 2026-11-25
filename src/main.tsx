import { render } from 'preact';
import { isTauriEnv } from './api/backend';
import './styles/theme.css';
import './styles/app.css';
import App from './App';

if (
  isTauriEnv() &&
  typeof navigator !== 'undefined' &&
  /mac/i.test(navigator.platform || navigator.userAgent)
) {
  document.documentElement.setAttribute('data-platform', 'macos-tauri');
}

render(<App />, document.getElementById('root')!);
