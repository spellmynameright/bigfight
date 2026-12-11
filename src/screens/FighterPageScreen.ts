import { events } from '../core/events';
import { characterById } from '../data/characters';
import { paletteFor, skinById, skinsForCharacter, titleById } from '../data/skins';
import type { Game } from '../Game';
import { isSkinUnlocked, masteryGrant, masteryProgress, MASTERY_THRESHOLDS } from '../progress/mastery';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { pageBadge, pageHeading, pagePanel } from '../ui/pageCards';
import type { Screen } from './Screen';

export class FighterPageScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;

  constructor(private readonly id: string, private readonly onBack: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const fighter = characterById(this.id);
    const root = this.root = menuRoot(game, 'bf-pages bf-fighter-page', 'peak');
    topBar(root, { title: fighter.name, onBack: this.onBack });
    const body = el('div', 'bf-page-body bf-page-feature', root);
    const hero = el('div', 'bf-fighter-page-hero', body);
    hero.dataset.content = '';
    const stage = this.stage = new MenuStage(hero, { calm: calmMotion(game), span: 2.2 });
    const showLook = () => stage.fighter(fighter.id, { turn: -0.3, pose: 'stance', ring: true, skin: game.save.skins[this.id] });
    showLook();

    const panel = pagePanel(body, 'bf-page-scroll bf-fighter-detail');
    const xp = game.save.mastery[this.id] ?? 0;
    const progress = masteryProgress(xp);
    pageHeading(panel, `Fighter level ${progress.level}`);
    const meter = el('progress', 'bf-fighter-xp', panel);
    meter.max = progress.need ?? 1;
    meter.value = progress.need === null ? 1 : progress.earned;
    meter.setAttribute('aria-label', 'Fighter points for this level');
    el('p', 'bf-page-copy', panel).textContent = progress.next === null ? `${xp} fighter points · Top level!` : `${xp} fighter points · ${progress.next - xp} to the next level`;

    const tabs = el('div', 'bf-fighter-tabs', panel);
    const sections = (['Looks', 'My bests', 'Prizes ahead'] as const).map((label) => {
      const tab = menuButton(label, () => choose(label), { parent: tabs, size: 'lg' });
      const section = el('section', 'bf-fighter-section', panel);
      pageHeading(section, label);
      return { label, tab, section };
    });
    const choose = (label: string) => {
      for (const entry of sections) {
        const on = entry.label === label;
        entry.tab.classList.toggle('bf-page-picked', on);
        entry.tab.setAttribute('aria-pressed', String(on));
        entry.section.classList.toggle('bf-fighter-selected', on);
      }
    };
    choose('Looks');
    const [lookSection, bestSection, prizeSection] = sections;
    const looks = el('div', 'bf-page-grid bf-look-grid', lookSection!.section);
    const keys = ['', ...skinsForCharacter(this.id).map(({ id }) => id)];
    const options = keys.map((id) => {
      const skin = skinById(id);
      const locked = Boolean(skin && !isSkinUnlocked(game.save, this.id, id));
      const button = el('button', `bf-page-tile bf-look${locked ? ' bf-page-locked' : ''}`, looks);
      button.type = 'button';
      button.dataset.pick = id;
      const colors = paletteFor(this.id, id);
      const swatches = el('span', 'bf-swatches', button);
      for (const hex of [colors.core, colors.glow, colors.accent]) {
        el('span', '', swatches).style.backgroundColor = `#${hex.toString(16).padStart(6, '0')}`;
      }
      const words = el('span', 'bf-page-tile-words', button);
      el('b', '', words).textContent = skin?.name ?? 'Original';
      if (locked && skin) {
        button.setAttribute('aria-disabled', 'true');
        icon('lock', 'bf-tile-status', button);
        el('span', '', words).textContent = skin.unlock.kind === 'mastery' ? `Reach level ${skin.unlock.level}.` : 'Fill the trophy board.';
      } else {
        button.addEventListener('click', () => {
          if (id && !isSkinUnlocked(game.save, this.id, id)) return;
          if (id) game.save.skins[this.id] = id;
          else delete game.save.skins[this.id];
          game.persist();
          events.emit('ui', { kind: 'move' });
          showLook();
          markLook();
        });
      }
      return button;
    });
    const markLook = () => {
      for (const button of options) {
        if (button.getAttribute('aria-disabled') === 'true') continue;
        const picked = button.dataset.pick === (game.save.skins[this.id] ?? '');
        button.setAttribute('aria-pressed', String(picked));
        button.classList.toggle('bf-page-picked', picked);
      }
    };
    markLook();

    const records = el('div', 'bf-page-grid bf-fighter-records', bestSection!.section);
    const { endless, launch, road } = game.save.records;
    pageBadge(records, 'bolt', 'Endless Waves', endless[this.id] ? `Wave ${endless[this.id]}` : 'No best yet');
    pageBadge(records, 'jump', 'Big Launch', launch[this.id] ? `${(launch[this.id]! / 10).toFixed(1)} m` : 'No throw yet');
    pageBadge(records, 'map', 'Rumble Road', road[this.id] ? (road[this.id]! / 10).toFixed(1) : 'No best yet');

    if (progress.next !== null) {
      const list = el('ol', 'bf-page-grid bf-fighter-prizes', prizeSection!.section);
      for (let level = progress.level + 1; level <= MASTERY_THRESHOLDS.length; level++) {
        const grant = masteryGrant(this.id, level);
        const title = grant.titleId ? titleById(grant.titleId)?.name : undefined;
        const skin = grant.skinId ? skinById(grant.skinId)?.name : undefined;
        const prize = [
          grant.gold ? `${grant.gold} gold` : undefined,
          grant.materials ? 'Parts to make weapons' : undefined,
          skin,
          title ? `${title} name` : undefined,
          grant.nameplate ? 'Gold nameplate' : undefined,
        ].filter(Boolean).join(' + ');
        pageBadge(el('li', '', list), grant.gold ? 'gold' : grant.skinId ? 'star' : 'crown', `Level ${level}`, prize);
      }
    } else el('p', 'bf-page-copy', prizeSection!.section).textContent = 'All fighter prizes earned!';
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }
  render(): void { this.stage?.render(); }
}
