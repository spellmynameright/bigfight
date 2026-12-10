import type { Game } from '../Game';
import { el } from '../ui/dom';
import './controls.css';

const volumes = [
  { key: 'volMusic', label: 'Music' },
  { key: 'volSfx', label: 'Effects' },
  { key: 'volVoice', label: 'Voice' },
] as const;

export function addAudioControls(game: Game, parent: HTMLElement): void {
  parent.classList.add('bf-audio-layout');
  parent.closest('.bf-panel')?.classList.add('bf-audio-panel');
  const mixer = el('fieldset', 'bf-audio-controls', parent);
  el('legend', '', mixer).textContent = 'Volume';
  const sliders = el('div', 'bf-audio-sliders', mixer);

  for (const { key, label } of volumes) {
    const row = el('label', 'bf-audio-slider', sliders);
    el('span', '', row).textContent = label;
    const slider = el('input', '', row);
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = String(Math.round(game.save.settings[key] * 100));
    slider.addEventListener('input', () => {
      game.save.settings[key] = slider.valueAsNumber / 100;
      game.audio.syncSettings();
    });
    slider.addEventListener('change', () => game.persist());
  }

  const mono = el('label', 'bf-audio-mono', mixer);
  const checkbox = el('input', '', mono);
  checkbox.type = 'checkbox';
  checkbox.checked = game.save.settings.monoAudio;
  el('span', '', mono).textContent = 'Mono audio';
  checkbox.addEventListener('change', () => {
    game.save.settings.monoAudio = checkbox.checked;
    game.audio.syncSettings();
    game.persist();
  });
}
