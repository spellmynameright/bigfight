import './ui/styles.css';
import './ui/arena.css';
import { ARENA_PRESENTATION } from './render/presentation';
import { Game } from './Game';
import { installMenuKeys } from './input/menuKeys';
import { ControlsScreen } from './screens/ControlsScreen';
import { NetMatchScreen } from './screens/NetMatchScreen';

document.documentElement.classList.toggle('bf-arena', ARENA_PRESENTATION);
// The family can try the Lab cast in a full match without changing a save,
// the default roster, or the Lab's side-by-side comparison.
async function start() {
  const params = new URLSearchParams(location.search);
  const previewCast = import.meta.env.VITE_ARENA_PREVIEW === '1' && !params.has('original');
  if (ARENA_PRESENTATION && (previewCast || params.has('cast'))) {
    const status = document.createElement('div');
    status.className = 'bf-cast-loading';
    status.setAttribute('role', 'status');
    status.textContent = 'Getting the fighters ready…';
    document.body.appendChild(status);
    try {
      const { prepareCast } = await import('./mockup/styles/cast');
      await prepareCast();
    } catch {
      status.textContent = 'The new models couldn’t load.';
      const retry = document.createElement('button');
      retry.textContent = 'Try again';
      retry.onclick = () => location.reload();
      const regular = document.createElement('a');
      params.delete('cast');
      if (previewCast) params.set('original', '1');
      regular.href = '?' + params;
      regular.textContent = 'Play with original models';
      status.append(retry, regular);
      return;
    }
    status.remove();
  }
  const game = new Game();
  game.start();
  installMenuKeys();
  // Filming the trailer: ?trailer hands an outside director the game's handles (src/trailer.ts).
  if (params.has('trailer')) void import('./trailer').then((m) => m.installTrailerHooks(game));

  // `?` / F1 opens HOW TO PLAY anywhere (toggles it closed too).
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Slash' && event.code !== 'F1') return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    event.preventDefault();
    const top = game.screens.top;
    if (top instanceof ControlsScreen) game.screens.pop();
    else if (top instanceof NetMatchScreen) {
      if (!event.repeat) top.toggleHelp();
    } else if (top) game.screens.push(new ControlsScreen());
  });
}

void start();
