import { DANCE_BOOK } from '../../shared/dances';
import { characterById } from '../data/characters';
import { skinById, titleById } from '../data/skins';
import type { MaterialId } from '../data/types';
import type { Payout } from '../progress/types';
import { el } from './dom';
import { icon, MATERIAL_IDS, MATERIAL_NAMES } from './icons';
import { formatCount } from './menuKit';
import { modeRoute } from './modeRoutes';
import { payoutBeat, payoutBeats, type UnlockPicture } from './resultBeats';
import { unlockPicture } from './unlockBeat';
import './levelRecap.css';

interface Prize {
  label: string;
  name: string;
  picture: UnlockPicture;
}

/** Only this fight's receipts count. A replay can level up a fighter without unlocking the map again. */
export function levelRecap(payouts: readonly Payout[]) {
  const prizes: Prize[] = [];
  const materials: Partial<Record<MaterialId, number>> = {};
  let gold = 0, xp = 0, level = 0;
  const add = (label: string, name: string, mark: string) => {
    prizes.push({ label, name, picture: { kind: 'icon', name: mark } });
  };
  const beats = payoutBeats(payouts, mode => Boolean(modeRoute(mode)));
  for (const beat of beats) {
    if (beat.type === 'unlock') prizes.push({ label: beat.title, name: beat.short ?? beat.text, picture: beat.picture });
  }
  for (const pay of payouts) {
    if (pay.kind === 'clear') {
      for (const dance of DANCE_BOOK) if (dance.level === pay.levelId) add('New dance', dance.name, 'music');
    }
    if (pay.kind === 'mastery') {
      level = Math.max(level, pay.level);
      if (pay.skinId) prizes.push({ label: 'New colour', name: skinById(pay.skinId)?.name ?? characterById(pay.characterId).name, picture: { kind: 'look', skinId: pay.skinId } });
      if (pay.nameplate) add('New nameplate', 'Gold', 'crown');
    }
    if ((pay.kind === 'mastery' || pay.kind === 'rowReward') && pay.titleId) add('New badge', titleById(pay.titleId)?.name ?? pay.titleId, 'crown');
    if (pay.kind === 'xp') xp += pay.amount;
    if (pay.kind === 'trophy' || pay.kind === 'row' || pay.kind === 'wild') {
      const beat = payoutBeat(pay);
      if (beat.type === 'trophy') add(beat.title, beat.text, beat.iconName);
    }
  }
  for (const beat of beats) {
    if ('gold' in beat) gold += beat.gold;
    if ('materials' in beat) {
      for (const id of MATERIAL_IDS) if (beat.materials[id]) materials[id] = (materials[id] ?? 0) + beat.materials[id]!;
    }
  }
  return { prizes, materials, gold, xp, level, beats };
}

export function drawRewards(parent: HTMLElement, recap: ReturnType<typeof levelRecap>, fighter: string,
  watch: (id: string, button: HTMLButtonElement) => void): void {
  const row = el('ol', 'bf-recap-stats bf-rs-chips', parent);
  row.dataset.done = '';
  row.setAttribute('aria-label', 'Rewards');
  const count = (id: string, text: string, label: string) => {
    const item = el('li', 'bf-recap-count', row);
    item.setAttribute('aria-label', label);
    item.title = label;
    icon(id, '', item);
    el('span', '', item).textContent = text;
  };
  if (recap.gold) count('gold', '+' + formatCount(recap.gold), recap.gold + ' gold');
  for (const id of MATERIAL_IDS) {
    const amount = recap.materials[id];
    if (amount) count(id, '+' + formatCount(amount), amount + ' ' + MATERIAL_NAMES[id]);
  }
  if (recap.xp) count('bolt', '+' + formatCount(recap.xp) + ' XP', recap.xp + ' XP');
  if (recap.level) count('crown', 'LV ' + recap.level, 'Fighter level ' + recap.level);
  if (!row.childElementCount) row.remove();
  if (!recap.prizes.length) return;
  if (recap.prizes.length > 4) parent.classList.add('bf-recap-many');
  const panel = el('section', 'bf-prize-panel', parent);
  const label = el('h2', '', panel);
  label.textContent = 'Unlocked';
  const grid = el('ul', 'bf-prizes', panel);
  grid.setAttribute('aria-label', 'Unlocked');
  grid.tabIndex = 0;
  grid.dataset.size = String(Math.min(recap.prizes.length, 5));
  for (const prize of recap.prizes) {
    const item = el('li', 'bf-prize', grid);
    unlockPicture(item, prize.picture, fighter);
    const caption = el('div', 'bf-prize-copy', item);
    el('span', '', caption).textContent = prize.label;
    el('strong', '', caption).textContent = prize.name;
    if (prize.picture.kind === 'fighter') {
      const { id } = prize.picture;
      const play = el('button', 'bf-prize-intro', item);
      play.type = 'button';
      play.setAttribute('aria-label', `Play ${prize.name} intro`);
      play.addEventListener('click', () => watch(id, play));
    }
  }
}
