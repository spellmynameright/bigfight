import { events } from '../core/events';
import { characterById } from '../data/characters';
import { skinById, skinsForCharacter, titleById } from '../data/skins';
import type { Game } from '../Game';
import { isSkinUnlocked, masteryGrant, masteryProgress, MASTERY_THRESHOLDS } from '../progress/mastery';
import { el } from '../ui/dom';
import { lookShot } from '../ui/lookShots';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { pictureCard, sceneBadge, warmPictures, worldUrls } from '../ui/pageScene';
import type { Screen } from './Screen';
import '../ui/pages.css';

const WORLD = 'peak';
warmPictures(worldUrls(WORLD));

/**
 * One fighter, large on a stage: their level as a bar to fill, every look
 * shown worn (the locked ones say how to get them), their bests as big
 * numbers, and the prizes the next levels give.
 */
export class FighterPageScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;

  constructor(private readonly id: string, private readonly onBack: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const fighter = characterById(this.id);
    const root = this.root = menuRoot(game, 'bf-pages bf-fighter-page', WORLD);
    topBar(root, { title: fighter.name, onBack: this.onBack });
    const body = el('div', 'bf-fighter-body', root);
    const hero = el('div', 'bf-fighter-page-hero', body);
    hero.dataset.scene = '';
    hero.dataset.content = '';
    const stage = this.stage = new MenuStage(hero, { calm: calmMotion(game), span: 2.2 });
    const showLook = () => stage.fighter(fighter.id, { turn: -0.3, pose: 'stance', ring: true, skin: game.save.skins[this.id] });
    showLook();

    const detail = el('div', 'bf-fighter-detail', body);
    const xp = game.save.mastery[this.id] ?? 0;
    const progress = masteryProgress(xp);
    const level = el('div', 'bf-fighter-level', detail);
    el('h2', 'bf-setup-heading', level).textContent = `Fighter level ${progress.level}`;
    const bar = el('div', 'bf-level-bar', level);
    bar.dataset.bar = '';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Fighter points for this level');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(progress.need ?? 1));
    bar.setAttribute('aria-valuenow', String(progress.need === null ? 1 : progress.earned));
    el('b', 'bf-level-now', bar).textContent = String(progress.level);
    const track = el('span', 'bf-level-track', bar);
    const fill = el('span', 'bf-level-fill', track);
    fill.style.width = `${progress.need === null ? 100 : Math.round((progress.earned / progress.need) * 100)}%`;
    el('b', 'bf-level-after', bar).textContent = progress.next === null ? '★' : String(progress.level + 1);
    el('p', 'bf-fighter-points', level).textContent = progress.next === null ? `${xp} fighter points · Top level!` : `${xp} fighter points · ${progress.next - xp} to the next level`;

    const tabs = el('div', 'bf-fighter-tabs', detail);
    const sections = (['Looks', 'My bests', 'Prizes ahead'] as const).map((label) => {
      const tab = menuButton(label, () => {
        events.emit('ui', { kind: 'move' });
        choose(label);
      }, { parent: tabs, size: 'md' });
      const section = el('section', 'bf-fighter-section', detail);
      section.setAttribute('aria-label', label);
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

    const looks = el('div', 'bf-look-row', lookSection!.section);
    looks.setAttribute('role', 'group');
    looks.setAttribute('aria-label', 'Looks');
    const keys = ['', ...skinsForCharacter(this.id).map(({ id }) => id)];
    const options = keys.map((id) => {
      const skin = skinById(id);
      const locked = Boolean(skin && !isSkinUnlocked(game.save, this.id, id));
      const hint = skin?.unlock.kind === 'mastery' ? `Reach level ${skin.unlock.level}.` : 'Fill the trophy board.';
      const card = pictureCard(looks, {
        name: skin?.name ?? 'Original',
        photo: () => lookShot(this.id, id),
        locked,
        hint: locked ? hint : undefined,
      }, 'bf-look');
      card.dataset.pick = id;
      if (!locked) {
        card.addEventListener('click', () => {
          if (id && !isSkinUnlocked(game.save, this.id, id)) return;
          if (id) game.save.skins[this.id] = id;
          else delete game.save.skins[this.id];
          game.persist();
          events.emit('ui', { kind: 'move' });
          showLook();
          markLook();
        });
      }
      return card;
    });
    const markLook = () => {
      for (const card of options) {
        if (card.getAttribute('aria-disabled') === 'true') continue;
        const picked = card.dataset.pick === (game.save.skins[this.id] ?? '');
        card.setAttribute('aria-pressed', String(picked));
        card.classList.toggle('bf-pic-picked', picked);
      }
    };
    markLook();

    const records = el('div', 'bf-fighter-records', bestSection!.section);
    const { endless, launch, road } = game.save.records;
    sceneBadge(records, 'bolt', 'Endless Waves', endless[this.id] ? `Wave ${endless[this.id]}` : 'No best yet');
    sceneBadge(records, 'jump', 'Big Launch', launch[this.id] ? `${(launch[this.id]! / 10).toFixed(1)} m` : 'No throw yet');
    sceneBadge(records, 'map', 'Rumble Road', road[this.id] ? (road[this.id]! / 10).toFixed(1) : 'No best yet');

    if (progress.next !== null) {
      const list = el('ol', 'bf-fighter-prizes', prizeSection!.section);
      for (let next = progress.level + 1; next <= MASTERY_THRESHOLDS.length; next++) {
        const grant = masteryGrant(this.id, next);
        const title = grant.titleId ? titleById(grant.titleId)?.name : undefined;
        const skin = grant.skinId ? skinById(grant.skinId)?.name : undefined;
        const prize = [
          grant.gold ? `${grant.gold} gold` : undefined,
          grant.materials ? 'Parts to make weapons' : undefined,
          skin,
          title ? `${title} name` : undefined,
          grant.nameplate ? 'Gold nameplate' : undefined,
        ].filter(Boolean).join(' + ');
        sceneBadge(el('li', '', list), grant.gold ? 'gold' : grant.skinId ? 'star' : 'crown', `Level ${next}`, prize, 'bf-prize-badge');
      }
    } else el('p', 'bf-setup-line', prizeSection!.section).textContent = 'All fighter prizes earned!';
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
