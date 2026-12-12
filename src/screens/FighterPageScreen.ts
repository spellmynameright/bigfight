import { events } from '../core/events';
import { characterById } from '../data/characters';
import { skinById, skinsForCharacter, titleById } from '../data/skins';
import type { Game } from '../Game';
import { isSkinUnlocked, masteryGrant, masteryProgress, MASTERY_THRESHOLDS } from '../progress/mastery';
import { isCharacterUnlocked } from '../progression';
import { el } from '../ui/dom';
import { lookShot } from '../ui/lookShots';
import { fighterIntro } from '../ui/marketIntro';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { MOTION } from '../ui/motion';
import { pictureCard, sceneBadge, warmPictures, worldUrls } from '../ui/pageScene';
import { showPrizes, type Prize, type PrizeShow } from '../ui/prize';
import { noteFighter, seenLevel, seenLook } from '../ui/prizeMemory';
import { fighterStats, statRows } from '../ui/selectKit';
import type { Screen } from './Screen';
import '../ui/pages.css';

const WORLD = 'peak';
warmPictures(worldUrls(WORLD));

/** Seconds a TRY dance lasts before the fighter goes back to the look they wear. */
const TRY_SECONDS = 3;

/**
 * One fighter, large on a stage: who they are in a line, their bars from the
 * roster board's own numbers, their level as a bar to fill, every look shown
 * worn (TRY dances in it), their bests as big numbers, and the prizes the
 * next levels give. Pressing the fighter makes them throw their three hits.
 * A level or a look won since this page last showed plays its moment here.
 */
export class FighterPageScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private show: PrizeShow | null = null;
  private timers: number[] = [];

  constructor(private readonly id: string, private readonly onBack: () => void) {}

  enter(game: Game): void {
    game.input.setGameplayControlsActive(false);
    const { save } = game;
    const fighter = characterById(this.id);
    const root = this.root = menuRoot(game, 'bf-pages bf-fighter-page', WORLD);
    root.style.setProperty('--hero', `#${fighter.palette.core.toString(16).padStart(6, '0')}`);
    const { right } = topBar(root, { title: fighter.name, onBack: this.onBack });
    const body = el('div', 'bf-fighter-body', root);
    const hero = el('div', 'bf-fighter-page-hero', body);
    hero.dataset.scene = '';
    hero.dataset.content = '';
    const stage = this.stage = new MenuStage(hero, { calm: calmMotion(game), span: 2.2, drawsPast: true });
    if (isCharacterUnlocked(fighter, save)) {
      const watch = fighterIntro(game, root, stage, false);
      const intro = menuButton('INTRO', () => {
        this.show?.skip();
        watch(fighter.id, intro);
      }, { parent: right, tone: 'sun', iconName: 'again' });
    }
    let trying: number | null = null;
    let tryCount = 0;
    const showLook = () => {
      trying = null;
      stage.fighter(fighter.id, { turn: -0.3, pose: 'stance', ring: true, fidget: true, skin: save.skins[this.id] });
    };
    showLook();
    // The fighter is a button: pressing them makes them throw their three hits.
    const poke = el('button', 'bf-fighter-poke', hero);
    poke.type = 'button';
    poke.setAttribute('aria-label', `Make ${fighter.name} hit`);
    poke.addEventListener('click', () => {
      events.emit('ui', { kind: 'confirm' });
      stage.play('hit');
    });
    el('p', 'bf-fighter-who', hero).textContent = fighter.tagline;

    const detail = el('div', 'bf-fighter-detail', body);
    const xp = save.mastery[this.id] ?? 0;
    const progress = masteryProgress(xp);
    const shownLevel = Math.min(progress.level, seenLevel(save, this.id));
    const leveled = shownLevel < progress.level;
    const percent = progress.need === null ? 100 : Math.round((progress.earned / progress.need) * 100);
    const afterWords = (level: number) => (level >= MASTERY_THRESHOLDS.length ? '★' : String(level + 1));
    const level = el('div', 'bf-fighter-level', detail);
    const heading = el('h2', 'bf-setup-heading', level);
    heading.textContent = `Fighter level ${leveled ? shownLevel : progress.level}`;
    const bar = el('div', 'bf-level-bar', level);
    bar.dataset.bar = '';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Fighter points for this level');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(progress.need ?? 1));
    bar.setAttribute('aria-valuenow', String(progress.need === null ? 1 : progress.earned));
    const now = el('b', 'bf-level-now', bar);
    now.textContent = String(leveled ? shownLevel : progress.level);
    const track = el('span', 'bf-level-track', bar);
    const fill = el('span', 'bf-level-fill', track);
    // A level won since the page last showed starts the bar empty at the old level, to fill in its moment.
    fill.style.width = `${leveled ? 0 : percent}%`;
    const after = el('b', 'bf-level-after', bar);
    after.textContent = afterWords(leveled ? shownLevel : progress.level);
    el('p', 'bf-fighter-points', level).textContent = progress.next === null ? `${xp} fighter points · Top level!` : `${xp} fighter points · ${progress.next - xp} to the next level`;

    statRows(el('div', 'bf-fighter-stats', detail), fighterStats(fighter));

    const tabs = el('div', 'bf-fighter-tabs', detail);
    const sections = (['Looks', 'My bests', 'Prizes ahead'] as const).map((label) => {
      const tab = menuButton(label, () => {
        events.emit('ui', { kind: 'tab' });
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
    const fresh: { card: HTMLElement; name: string }[] = [];
    const options = keys.map((id) => {
      const skin = skinById(id);
      const locked = Boolean(skin && !isSkinUnlocked(save, this.id, id));
      const hint = skin?.unlock.kind === 'mastery' ? `Reach level ${skin.unlock.level}.` : 'Fill the trophy board.';
      const slot = el('div', 'bf-look-slot', looks);
      const card = pictureCard(slot, {
        name: skin?.name ?? 'Original',
        photo: () => lookShot(this.id, id),
        locked,
        hint: locked ? hint : undefined,
      }, 'bf-look');
      card.dataset.pick = id;
      if (id && !locked && !seenLook(save, this.id, id)) fresh.push({ card, name: skin!.name });
      if (!locked) {
        card.addEventListener('click', () => {
          if (id && !isSkinUnlocked(save, this.id, id)) return;
          if (id) save.skins[this.id] = id;
          else delete save.skins[this.id];
          game.persist();
          events.emit('ui', { kind: 'card' });
          showLook();
          markLook();
        });
        // TRY: a dance in this look on the stage, then back to the look they wear.
        const tryIt = menuButton('TRY', () => {
          events.emit('ui', { kind: 'confirm' });
          const turn = ++tryCount;
          trying = turn;
          stage.fighter(fighter.id, { turn: -0.3, pose: 'stance', ring: true, skin: id || undefined });
          stage.play('dance', 0, TRY_SECONDS);
          this.timers.push(window.setTimeout(() => {
            if (trying === turn) showLook();
          }, TRY_SECONDS * 1000 + MOTION.enter));
        }, { tone: 'sky', size: 'md', parent: slot, className: 'bf-look-try' });
        tryIt.setAttribute('aria-label', `Try the ${skin?.name ?? 'Original'} look`);
      }
      return card;
    });
    const markLook = () => {
      for (const card of options) {
        if (card.getAttribute('aria-disabled') === 'true') continue;
        const picked = card.dataset.pick === (save.skins[this.id] ?? '');
        card.setAttribute('aria-pressed', String(picked));
        card.classList.toggle('bf-pic-picked', picked);
      }
    };
    markLook();

    const records = el('div', 'bf-fighter-records', bestSection!.section);
    const { endless, launch, road } = save.records;
    sceneBadge(records, 'bolt', 'Endless Waves', endless[this.id] ? `Wave ${endless[this.id]}` : 'No best yet');
    sceneBadge(records, 'jump', 'Big Launch', launch[this.id] ? `${(launch[this.id]! / 10).toFixed(1)} m` : 'No throw yet');
    sceneBadge(records, 'map', 'Rumble Road', road[this.id] ? (road[this.id]! / 10).toFixed(1) : 'No best yet');

    if (progress.next !== null) {
      const list = el('ol', 'bf-fighter-prizes', prizeSection!.section);
      for (let next = progress.level + 1; next <= MASTERY_THRESHOLDS.length; next++) {
        sceneBadge(el('li', '', list), prizeIcon(this.id, next), `Level ${next}`, grantWords(this.id, next).join(' + '), 'bf-prize-badge');
      }
    } else el('p', 'bf-setup-line', prizeSection!.section).textContent = 'All fighter prizes earned!';

    // Prizes won since this page last showed: the level, then each new look lighting up.
    const prizes: Prize[] = [];
    if (leveled) {
      // Gold adds up to one number and new looks share one line, so a jump of many levels still reads at a glance.
      let gold = 0;
      const looks: string[] = [];
      const things: string[] = [];
      for (let next = shownLevel + 1; next <= progress.level; next++) {
        const grant = masteryGrant(this.id, next);
        gold += grant.gold ?? 0;
        const skin = grant.skinId ? skinById(grant.skinId)?.name : undefined;
        if (skin) looks.push(skin);
        things.push(...grantWords(this.id, next).filter((words) => words !== skin && !/^\d+ gold$/.test(words)));
      }
      const gave = [
        ...(gold > 0 ? [`+${gold} gold`] : []),
        ...(looks.length === 1 ? [`New look: ${looks[0]}`] : looks.length > 1 ? [`${looks.length} new looks`] : []),
        ...things,
      ];
      prizes.push({
        look: 'level',
        spot: level,
        title: `Level ${progress.level}!`,
        facts: gave,
        fill: { node: fill, to: 100, after: percent },
        flips: [
          { node: now, to: String(progress.level) },
          { node: after, to: afterWords(progress.level) },
          { node: heading, to: `Fighter level ${progress.level}` },
        ],
      });
    }
    // Each new look lights up on its card; one ribbon, on the last, names them all (the level's ribbon already counts them).
    fresh.forEach(({ card, name }, index) => {
      const last = !leveled && index === fresh.length - 1;
      const title = !last ? '' : fresh.length === 1 ? `${name}!` : `${fresh.length} new looks!`;
      const facts = !last ? [] : fresh.length === 1 ? ['New look'] : fresh.map((each) => each.name);
      prizes.push({ look: 'look', spot: card, title, facts });
    });
    if (prizes.length > 0) {
      // Marked as shown as the moment starts: the prizes are already in the save.
      noteFighter(save, this.id);
      this.timers.push(window.setTimeout(() => {
        if (this.root !== root) return;
        this.show = showPrizes(prizes);
      }, MOTION.enter));
    }
  }

  exit(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    this.show?.skip();
    this.show = null;
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
  }

  update(_game: Game, dt: number): void { this.stage?.update(dt); }
  render(): void { this.stage?.render(); }
}

/** What reaching `level` gives this fighter, one short line each. */
function grantWords(characterId: string, level: number): string[] {
  const grant = masteryGrant(characterId, level);
  const title = grant.titleId ? titleById(grant.titleId)?.name : undefined;
  const skin = grant.skinId ? skinById(grant.skinId)?.name : undefined;
  return [
    grant.gold ? `${grant.gold} gold` : undefined,
    grant.materials ? 'Parts to make weapons' : undefined,
    skin,
    title ? `${title} name` : undefined,
    grant.nameplate ? 'Gold nameplate' : undefined,
  ].filter((line): line is string => Boolean(line));
}

function prizeIcon(characterId: string, level: number): string {
  const grant = masteryGrant(characterId, level);
  return grant.gold ? 'gold' : grant.skinId ? 'star' : 'crown';
}
