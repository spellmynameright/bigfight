import { exportSave, importSave } from '../core/backup';
import { events } from '../core/events';
import { resetSave } from '../core/save';
import type { SaveData, SaveSettings } from '../data/types';
import type { Game } from '../Game';
import { starTotals } from '../progress/medals';
import { unlockedCharacters } from '../progression';
import { el, uiRoot } from '../ui/dom';
import { icon } from '../ui/icons';
import { formatCount, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { applyUpdate, updateAvailable } from '../updates';
import '../ui/pages.css';
import { ControlsScreen } from './ControlsScreen';
import type { Screen } from './Screen';

type NumberKey = 'volMusic' | 'volSfx' | 'volVoice' | 'shakeAmount' | 'touchScale';
type SwitchKey = 'monoAudio' | 'flashes' | 'reducedMotion' | 'haptics' | 'damageNumbers';

/** iPhone or iPad Safari in a browser tab, not the app on the home screen. */
function iosBrowserTab(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const installed = nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return ios && !installed;
}

/** What a save code holds, in words a player knows. */
export function saveSummary(save: SaveData): { levels: number; gold: number; fighters: number; stars: number } {
  return {
    levels: save.levelsBeaten,
    gold: save.gold,
    fighters: unlockedCharacters(save).length,
    stars: starTotals(save).earned,
  };
}

/**
 * Settings, full screen: every setting as a large control in four groups
 * (sound, comfort, controls, picture), a card for grown-ups in plain words,
 * and the save backup: SAVE MY GAME shows a code to copy, LOAD A SAVE reads
 * a pasted code, says what it holds and asks before it replaces anything.
 */
export class SettingsScreen implements Screen {
  private root: HTMLElement | null = null;
  private confirmRoot: HTMLElement | null = null;
  private backupBody: HTMLElement | null = null;
  private game: Game | null = null;
  /** Watches the page's length, so the "more below" hint shows only while there is more. */
  private sizes: ResizeObserver | null = null;

  constructor(
    private readonly onBack: () => void,
    /** Called after the save is replaced or reset: must rebuild stale screens below. */
    private readonly onReset: () => void = onBack,
    private readonly onLesson?: () => void,
  ) {}

  enter(game: Game): void {
    this.game = game;
    const root = menuRoot(game, 'bf-pages bf-settings-screen', 'ice');
    this.root = root;
    topBar(root, { title: 'SETTINGS', onBack: () => this.onBack() });
    const body = el('div', 'bf-settings', root);
    body.dataset.content = '';
    // Three stacked columns, so the tall groups share the height evenly and nothing scrolls.
    const left = el('div', 'bf-set-col', body);
    const middle = el('div', 'bf-set-col', body);
    const right = el('div', 'bf-set-col', body);

    const sound = this.group(left, 'sound', 'SOUND');
    this.switchRow(sound, 'Sound', () => !game.audio.muted, (on) => {
      game.audio.setMuted(!on);
      game.save.settings.muted = !on;
    });
    this.stepRow(sound, 'Music', 'volMusic', 0, 1, 10);
    this.stepRow(sound, 'Effects', 'volSfx', 0, 1, 10);
    this.stepRow(sound, 'Voice', 'volVoice', 0, 1, 10);
    this.settingSwitch(sound, 'Both ears match', 'monoAudio');

    const comfort = this.group(middle, 'heart', 'COMFORT');
    this.stepRow(comfort, 'Screen shake', 'shakeAmount', 0, 1, 4);
    this.settingSwitch(comfort, 'Bright flashes', 'flashes');
    this.settingSwitch(comfort, 'Less movement', 'reducedMotion', () => {
      document.documentElement.classList.toggle('bf-calm', game.save.settings.reducedMotion);
    });
    this.choiceRow(comfort, 'Camera', 'camera', [
      { value: 'dynamic', label: 'FOLLOWS FIGHTERS' },
      { value: 'steady', label: 'SHOWS WHOLE STAGE' },
    ]);
    this.settingSwitch(comfort, 'Phone buzz on big hits', 'haptics');
    this.settingSwitch(comfort, 'Damage numbers', 'damageNumbers');

    const controls = this.group(right, 'pad', 'CONTROLS');
    this.choiceRow(controls, 'Touch stick', 'stick', [
      { value: 'floating', label: 'UNDER MY THUMB' },
      { value: 'fixed', label: 'STAYS PUT' },
    ]);
    this.stepRow(controls, 'Touch button size', 'touchScale', 0.8, 1.4, 6);
    // The controls page sounds its own opening.
    menuButton('HOW TO PLAY', () => game.screens.push(new ControlsScreen()), { tone: 'sun', size: 'lg', iconName: 'pad', parent: controls, className: 'bf-set-wide' });

    if (this.onLesson) {
      const open = this.onLesson;
      menuButton('PLAY THE LESSON AGAIN', () => {
        events.emit('ui', { kind: 'confirm' });
        open();
      }, {
        tone: 'plain', size: 'lg', iconName: 'again', parent: controls, className: 'bf-set-wide',
      });
    }

    const picture = this.group(middle, 'eye', 'PICTURE');
    this.choiceRow(picture, 'Picture', 'quality', [
      { value: 'auto', label: 'AUTO' },
      { value: 'mobile', label: 'FEWER EFFECTS' },
      { value: 'high', label: 'MORE DETAIL' },
    ], (value) => game.renderer.setQuality(value as SaveSettings['quality']));
    this.updateButton(picture);

    this.backup(right);
    this.grownUps(left);

    const more = el('span', 'bf-set-more', root);
    more.textContent = 'More below ▼';
    more.setAttribute('aria-hidden', 'true');
    const mark = (): void => {
      root.classList.toggle('bf-set-scrolls', body.scrollHeight - body.clientHeight - body.scrollTop > 4);
    };
    body.addEventListener('scroll', mark, { passive: true });
    this.sizes = new ResizeObserver(mark);
    this.sizes.observe(body);
    for (const column of [left, middle, right]) this.sizes.observe(column);
    mark();
  }

  private group(parent: HTMLElement, iconName: string, title: string): HTMLElement {
    const section = el('section', 'bf-set-group', parent);
    const head = el('h2', 'bf-set-title', section);
    icon(iconName, 'bf-set-title-icon', head);
    el('span', '', head).textContent = title;
    return section;
  }

  private row(parent: HTMLElement, label: string): HTMLElement {
    const row = el('div', 'bf-set-row', parent);
    el('span', 'bf-set-label', row).textContent = label;
    return row;
  }

  private changed(): void {
    this.game?.audio.syncSettings();
    this.game?.persist();
  }

  /** An on and off switch: its words say how it is now. */
  private switchRow(parent: HTMLElement, label: string, read: () => boolean, write: (on: boolean) => void): void {
    const row = this.row(parent, label);
    const toggle = el('button', 'bf-switch', row);
    toggle.type = 'button';
    toggle.setAttribute('aria-label', label);
    el('span', 'bf-switch-knob', toggle);
    const word = el('span', 'bf-switch-word', toggle);
    const show = () => {
      const on = read();
      toggle.classList.toggle('bf-switch-on', on);
      toggle.setAttribute('aria-pressed', String(on));
      word.textContent = on ? 'ON' : 'OFF';
    };
    toggle.addEventListener('click', () => {
      write(!read());
      events.emit('ui', { kind: read() ? 'toggleOn' : 'toggleOff' });
      this.changed();
      show();
    });
    show();
  }

  private settingSwitch(parent: HTMLElement, label: string, key: SwitchKey, after?: () => void): void {
    const settings = () => this.game!.save.settings;
    this.switchRow(parent, label, () => settings()[key], (on) => {
      settings()[key] = on;
      after?.();
    });
  }

  /** Big minus and plus around a row of blocks: easy to hit, easy to read. */
  private stepRow(parent: HTMLElement, label: string, key: NumberKey, min: number, max: number, steps: number): void {
    const settings = this.game!.save.settings;
    const row = this.row(parent, label);
    const stepper = el('div', 'bf-step', row);
    const down = el('button', 'bf-step-button', stepper);
    down.type = 'button';
    down.textContent = '−';
    down.setAttribute('aria-label', `${label} down`);
    const bar = el('span', 'bf-step-bar', stepper);
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', label);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(steps));
    const cells = Array.from({ length: steps }, () => el('span', 'bf-step-cell', bar));
    const up = el('button', 'bf-step-button', stepper);
    up.type = 'button';
    up.textContent = '+';
    up.setAttribute('aria-label', `${label} up`);
    const stepOf = () => Math.round(((settings[key] - min) / (max - min)) * steps);
    const show = () => {
      const step = stepOf();
      cells.forEach((cell, index) => cell.classList.toggle('bf-step-on', index < step));
      bar.setAttribute('aria-valuenow', String(step));
      down.disabled = step <= 0;
      up.disabled = step >= steps;
    };
    const move = (by: number) => {
      const step = Math.max(0, Math.min(steps, stepOf() + by));
      settings[key] = Math.round((min + ((max - min) * step) / steps) * 100) / 100;
      if (key === 'shakeAmount') settings.shake = settings.shakeAmount > 0;
      events.emit('ui', { kind: 'tick', step: step / steps });
      this.changed();
      show();
    };
    down.addEventListener('click', () => move(-1));
    up.addEventListener('click', () => move(1));
    show();
  }

  /** A choice of two or three: the one picked is lit. */
  private choiceRow<K extends 'camera' | 'stick' | 'quality'>(
    parent: HTMLElement,
    label: string,
    key: K,
    choices: readonly { value: SaveSettings[K]; label: string }[],
    after?: (value: SaveSettings[K]) => void,
  ): void {
    const settings = this.game!.save.settings;
    const row = this.row(parent, label);
    const group = el('div', 'bf-seg', row);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = choices.map((choice) => {
      const option = el('button', 'bf-seg-option', group);
      option.type = 'button';
      option.textContent = choice.label;
      option.addEventListener('click', () => {
        events.emit('ui', { kind: 'tab' });
        if (settings[key] === choice.value) return;
        settings[key] = choice.value;
        after?.(choice.value);
        this.changed();
        show();
      });
      return { option, value: choice.value };
    });
    const show = () => {
      for (const { option, value } of buttons) {
        const on = settings[key] === value;
        option.classList.toggle('bf-seg-on', on);
        option.setAttribute('aria-pressed', String(on));
      }
    };
    show();
  }

  private updateButton(parent: HTMLElement): void {
    let ready = false;
    const check = menuButton('CHECK FOR UPDATES', () => {
      events.emit('ui', { kind: 'confirm' });
      if (ready) {
        applyUpdate();
        return;
      }
      label.textContent = 'CHECKING…';
      void updateAvailable().then((available) => {
        if (!check.isConnected) return;
        if (available) {
          ready = true;
          label.textContent = 'UPDATE NOW!';
          check.classList.replace('bf-btn-plain', 'bf-btn-sun');
        } else {
          label.textContent = 'UP TO DATE';
          setTimeout(() => {
            if (!ready) label.textContent = 'CHECK FOR UPDATES';
          }, 2500);
        }
      });
    }, { tone: 'plain', size: 'md', iconName: 'again', parent, className: 'bf-set-wide' });
    const label = check.querySelector<HTMLElement>('.bf-btn-label')!;
  }

  private backup(parent: HTMLElement): void {
    const section = this.group(parent, 'save', 'SAVE COPY');
    section.classList.add('bf-set-backup');
    el('p', 'bf-set-note', section).textContent = 'Keep a copy of your game, or bring one over from another device.';
    const buttons = el('div', 'bf-set-buttons', section);
    menuButton('SAVE MY GAME', () => this.showCode(), { tone: 'sky', size: 'md', iconName: 'save', parent: buttons });
    menuButton('LOAD A SAVE', () => this.askCode(), { tone: 'grape', size: 'md', iconName: 'copy', parent: buttons });
    menuButton('START OVER', () => this.confirmReset(), { tone: 'plain', size: 'md', iconName: 'skull', parent: buttons, className: 'bf-set-reset' });
    this.backupBody = el('div', 'bf-set-backup-body', section);
  }

  /**
   * The code view takes the card's place of its three buttons, so the code
   * and its buttons always fit on screen. DONE puts the buttons back.
   */
  private openBackup(note: string): { body: HTMLElement; row: HTMLElement } | null {
    const body = this.backupBody;
    if (!body) return null;
    events.emit('ui', { kind: 'confirm' });
    body.replaceChildren();
    body.parentElement?.classList.add('bf-set-backup-open');
    el('p', 'bf-set-note', body).textContent = note;
    const row = el('div', 'bf-set-buttons', body);
    return { body, row };
  }

  private closeBackup(): void {
    const body = this.backupBody;
    if (!body) return;
    body.replaceChildren();
    body.parentElement?.classList.remove('bf-set-backup-open');
    events.emit('ui', { kind: 'back' });
  }

  private showCode(): void {
    const game = this.game;
    const open = this.openBackup('This code is your whole game. Keep it somewhere safe.');
    if (!game || !open) return;
    const { body, row } = open;
    const code = exportSave(game.save);
    const box = el('textarea', 'bf-code', body);
    box.readOnly = true;
    box.value = code;
    box.rows = 3;
    box.setAttribute('aria-label', 'Your save code');
    const copy = menuButton('COPY', () => {
      const copied = () => {
        copyLabel.textContent = 'COPIED!';
        events.emit('ui', { kind: 'reward' });
      };
      const pick = () => {
        box.focus();
        box.select();
        copyLabel.textContent = 'SELECTED: COPY IT';
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(copied, pick);
      else pick();
    }, { tone: 'go', size: 'md', iconName: 'copy', parent: row });
    const copyLabel = copy.querySelector<HTMLElement>('.bf-btn-label')!;
    menuButton('DONE', () => this.closeBackup(), { tone: 'plain', size: 'md', iconName: 'check', parent: row });
    body.appendChild(row);
  }

  private askCode(): void {
    const open = this.openBackup('Paste a save code here.');
    if (!open) return;
    const { body, row } = open;
    const box = el('textarea', 'bf-code', body);
    box.rows = 3;
    box.spellcheck = false;
    box.autocomplete = 'off';
    box.setAttribute('aria-label', 'Paste a save code');
    const message = el('p', 'bf-set-message', body);
    message.setAttribute('role', 'status');
    menuButton('CHECK THE CODE', () => {
      const save = importSave(box.value.trim());
      if (!save) {
        message.textContent = 'That code does not work. Check you copied all of it, then try again. Your game is safe.';
        message.classList.add('bf-set-message-bad');
        events.emit('ui', { kind: 'error' });
        return;
      }
      message.textContent = '';
      message.classList.remove('bf-set-message-bad');
      this.confirmLoad(save);
    }, { tone: 'go', size: 'md', iconName: 'check', parent: row });
    menuButton('DONE', () => this.closeBackup(), { tone: 'plain', size: 'md', iconName: 'check', parent: row });
    body.appendChild(row);
  }

  /** The confirm is its own layer, so its one back button is the only one Esc presses. */
  private confirm(
    title: string,
    build: (card: HTMLElement) => void,
    yes: { label: string; onYes: () => void },
  ): void {
    this.closeConfirm();
    const layer = uiRoot('bf-menu bf-confirm');
    this.confirmRoot = layer;
    const card = el('div', 'bf-confirm-card', layer);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.dataset.content = '';
    el('h2', 'bf-confirm-title', card).textContent = title;
    build(card);
    const buttons = el('div', 'bf-confirm-buttons', card);
    menuButton(yes.label, () => {
      this.closeConfirm();
      yes.onYes();
    }, { tone: 'hot', size: 'lg', parent: buttons });
    const keep = menuButton('KEEP MY GAME', () => {
      events.emit('ui', { kind: 'back' });
      this.closeConfirm();
    }, { tone: 'go', size: 'lg', parent: buttons, className: 'bf-confirm-keep' });
    keep.dataset.back = '';
    events.emit('ui', { kind: 'move' });
  }

  private closeConfirm(): void {
    this.confirmRoot?.remove();
    this.confirmRoot = null;
  }

  private confirmLoad(save: SaveData): void {
    const summary = saveSummary(save);
    this.confirm('LOAD THIS GAME?', (card) => {
      el('p', 'bf-confirm-text', card).textContent = 'This code holds:';
      const facts = el('ul', 'bf-confirm-facts', card);
      const fact = (iconName: string, text: string) => {
        const item = el('li', '', facts);
        icon(iconName, 'bf-confirm-fact-icon', item);
        el('span', '', item).textContent = text;
      };
      fact('flag', `${summary.levels} ${summary.levels === 1 ? 'level' : 'levels'} beaten`);
      fact('star', `${summary.stars} ${summary.stars === 1 ? 'star' : 'stars'}`);
      fact('gold', `${formatCount(summary.gold)} gold`);
      fact('crown', `${summary.fighters} ${summary.fighters === 1 ? 'fighter' : 'fighters'}`);
      el('p', 'bf-confirm-text', card).textContent = 'It will replace the game on this device.';
    }, { label: 'LOAD IT', onYes: () => this.replaceSave(save) });
  }

  private confirmReset(): void {
    this.confirm('START OVER?', (card) => {
      el('p', 'bf-confirm-text', card).textContent = 'This deletes all your progress on this device. Save your game first if you want to keep it.';
    }, { label: 'YES, START OVER', onYes: () => this.replaceSave(resetSave()) });
  }

  /** Only a save read by importSave, or a fresh one, ever lands here. */
  private replaceSave(save: SaveData): void {
    const game = this.game;
    if (!game) return;
    game.save = save;
    game.persist();
    game.audio.setMuted(save.settings.muted);
    game.audio.syncSettings();
    game.renderer.setQuality(save.settings.quality);
    document.documentElement.classList.toggle('bf-calm', save.settings.reducedMotion);
    events.emit('ui', { kind: 'confirm' });
    this.onReset();
  }

  private grownUps(parent: HTMLElement): void {
    const section = this.group(parent, 'heart', 'FOR GROWN-UPS');
    section.classList.add('bf-set-grownups');
    const list = el('ul', 'bf-set-facts', section);
    const facts = [
      'The game is saved on this device only. There are no accounts.',
      'Nothing in the game costs money. Gold and materials are won in fights.',
      'Turn sound down under Sound. Turn screen shake and bright flashes off under Comfort.',
    ];
    if (iosBrowserTab()) facts.push('On iPhone or iPad: tap Share, then Add to Home Screen, to play full screen.');
    for (const fact of facts) el('li', '', list).textContent = fact;
  }

  exit(): void {
    this.sizes?.disconnect();
    this.sizes = null;
    this.closeConfirm();
    this.root?.remove();
    this.root = null;
    this.backupBody = null;
    this.game = null;
  }

  update(): void {}
}
