import { events } from '../core/events';
import { pick, rand } from '../core/math';
import { characterById } from '../data/characters';
import type { StageTheme, WeaponDef } from '../data/types';
import { WEAPONS, weaponById } from '../data/weapons';
import type { Game } from '../Game';
import { ownedWeapons } from '../progression';
import { characterCssColor, WEAPON_CATEGORY_COLORS, WEAPON_CATEGORY_WORDS } from '../ui/cardColors';
import { el } from '../ui/dom';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { showIntro } from '../ui/marketIntro';
import { MenuStage } from '../ui/menuStage';
import { weaponPortrait } from '../ui/portraits';
import { buildRosterGrid, type RosterGrid } from '../ui/rosterGrid';
import { HERO_POSE, selectLayout, statRows, type StatRow } from '../ui/selectKit';
import { ROSTER_CAPACITY, selectTheme } from './CharacterSelectScreen';
import type { Screen } from './Screen';

const MAX_DAMAGE = Math.max(...WEAPONS.map((weapon) => weapon.ability.damage));
const MAX_LAUNCH = Math.max(...WEAPONS.map((weapon) => weapon.ability.baseKb));
const MAX_COOLDOWN = Math.max(...WEAPONS.map((weapon) => weapon.cooldown));

/** A weapon's bars, from the numbers the fight uses. */
function weaponStats(weapon: WeaponDef): StatRow[] {
  return [
    { iconName: 'sword', label: 'HIT HARD', frac: weapon.ability.damage / MAX_DAMAGE },
    { iconName: 'jump', label: 'SEND FLYING', frac: weapon.ability.baseKb / MAX_LAUNCH },
    { iconName: 'bolt', label: 'READY AGAIN', frac: 1 - weapon.cooldown / (MAX_COOLDOWN * 1.15) },
  ];
}

/**
 * Weapon select: the same large board as character select, with the
 * fighter you picked holding the weapon you point at. Weapons not crafted
 * yet are ? silhouettes (craft them in the Market); empty slots are ? tiles
 * for weapons yet to be invented.
 */
export class WeaponSelectScreen implements Screen {
  private root: HTMLElement | null = null;
  private grid: RosterGrid | null = null;
  private info: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private selectedId: string | null = null;

  constructor(
    private readonly callbacks: {
      onPick: (weaponId: string) => void;
      onBack: (selectedId: string | null) => void;
    },
    private readonly context: { levelId?: number; characterId?: string; theme?: StageTheme; weaponId?: string } = {},
  ) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    this.root = menuRoot(game, 'bf-select-screen bf-weapon-screen', this.context.theme ?? selectTheme(this.context.levelId));
    const { right } = topBar(this.root, { title: 'PICK YOUR WEAPON', onBack: () => this.callbacks.onBack(this.selectedId) });

    const owned = ownedWeapons(game.save);
    const ownedIds = new Set(owned.map((weapon) => weapon.id));
    this.selectedId = this.context.weaponId ?? this.selectedId;
    if (!this.selectedId || !ownedIds.has(this.selectedId)) this.selectedId = owned[0]!.id;

    const layout = selectLayout(this.root);
    this.info = layout.info;
    const fighter = characterById(this.context.characterId ?? 'volt');
    this.stage = new MenuStage(layout.stageHost, { calm: calmMotion(game), span: 2.3, drawsPast: true });
    this.stage.fighter(fighter.id, { ...HERO_POSE, weaponId: this.selectedId, skin: game.save.skins[fighter.id] });
    layout.hero.style.setProperty('--fighter', characterCssColor(fighter));

    this.grid = buildRosterGrid(layout.board, {
      slots: WEAPONS.map((weapon) => ({
        id: weapon.id,
        name: weapon.name,
        portrait: () => weaponPortrait(weapon.id),
        color: WEAPON_CATEGORY_COLORS[weapon.category],
        locked: !ownedIds.has(weapon.id),
        lockHint: 'Craft it in the Market',
      })),
      capacity: ROSTER_CAPACITY,
      columns: 5,
      soon: 'MORE WEAPONS COMING!',
      selectedId: this.selectedId,
      onSelect: (id) => this.select(id, true),
    });

    menuButton('RANDOM', () => {
      this.select(pick(rand, ownedWeapons(game.save)).id, true);
    }, { tone: 'sun', size: 'lg', iconName: 'dice', parent: layout.actions, className: 'bf-select-random' });
    menuButton('FIGHT! ▶', () => {
      events.emit('ui', { kind: 'confirm' });
      if (this.selectedId) this.callbacks.onPick(this.selectedId);
    }, { tone: 'hot', size: 'xl', parent: layout.actions, className: 'bf-select-go' });

    el('p', 'bf-pages-roster-note bf-roster-note', right).textContent = 'Craft more in the Market.';
    const intro = menuButton('INTRO', () => {
      if (!this.root || !this.stage || !this.selectedId) return;
      const item = weaponById(this.selectedId);
      showIntro(game, this.root, this.stage, intro, 'weapons', {
        id: item.id, name: item.name, line: item.tagline,
      }, false);
    }, { parent: right, tone: 'sun', iconName: 'again' });
    this.select(this.selectedId, false);
  }

  private select(id: string, sfx: boolean): void {
    if (!this.info) return;
    this.selectedId = id;
    if (sfx) events.emit('ui', { kind: 'card' });
    this.grid?.setSelected(id);
    const weapon = weaponById(id);
    this.root?.style.setProperty('--hero', WEAPON_CATEGORY_COLORS[weapon.category]);
    this.stage?.setWeapon(id);

    this.info.replaceChildren();
    this.info.classList.remove('bf-card-swap');
    void this.info.offsetWidth; // restart the swap animation
    this.info.classList.add('bf-card-swap');
    el('span', 'bf-hero-chip', this.info).textContent = WEAPON_CATEGORY_WORDS[weapon.category];
    el('h2', 'bf-hero-name', this.info).textContent = weapon.name.toUpperCase();
    el('p', 'bf-hero-line', this.info).textContent = weapon.tagline;
    statRows(this.info, weaponStats(weapon));
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.grid = null;
    this.info = null;
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
  }

  render(): void {
    this.stage?.render();
  }
}
