/**
 * Every word the show puts on screen. Capitals, short, and kind when a fight
 * is lost: losing keeps all loot, so a lost fight says so.
 */
import type { PowerupId } from '../data/types';
import { SLOT_COLORS, TEAM_COLORS } from '../ui/hud/readouts';

export const PICKUP_WORDS: Readonly<Record<PowerupId, string>> = {
  healOrb: 'HEALED!',
  shieldBubble: 'SHIELD UP!',
  rageMode: 'RAGE MODE!',
  giantHammer: 'GIANT HAMMER!',
  freezeRay: 'FREEZE RAY!',
};

export const TEAM_NAMES: Readonly<Record<number, string>> = { 1: 'RED TEAM', 2: 'BLUE TEAM' };

export function teamName(teamId: number): string {
  return TEAM_NAMES[teamId] ?? `TEAM ${teamId}`;
}

export function teamColor(teamId: number): string {
  return TEAM_COLORS[teamId] ?? '#ffffff';
}

export function slotColor(slot: number): string {
  return SLOT_COLORS[slot] ?? SLOT_COLORS[0]!;
}

/** How a fight ended, as the end word and the winner's plate read it. */
export type EndKind = 'game' | 'time' | 'boss' | 'victory';

export function endWord(kind: EndKind): string {
  switch (kind) {
    case 'game': return 'GAME!';
    case 'time': return 'TIME!';
    case 'boss': return 'BOSS DOWN!';
    case 'victory': return 'VICTORY!';
  }
}

export interface WinnerLine {
  text: string;
  sub: string;
  color: string;
}

/**
 * The plate that names the winner in their colour. `you` is true when the
 * player on this device won (or is on the winning team).
 */
export function winnerLine(
  out: WinnerLine,
  opts: { name: string; color: string; you: boolean; team: number | null; solo: boolean },
): WinnerLine {
  if (opts.solo || opts.you) {
    out.text = opts.team !== null && !opts.solo ? 'YOUR TEAM WINS!' : 'YOU WIN!';
    out.sub = '';
  } else {
    out.text = opts.team !== null ? `${teamName(opts.team)} WINS!` : `${opts.name} WINS!`;
    out.sub = 'GOOD FIGHT!';
  }
  out.color = opts.color;
  return out;
}

/** The plate over a beaten boss, in its own colour, when its fall lands. */
export function bossBeatenLine(out: WinnerLine, name: string, color: string): WinnerLine {
  out.text = `${name} BEATEN!`;
  out.sub = '';
  out.color = color;
  return out;
}

/** What a lost fight says. */
export type LossKind = 'campaign' | 'wild' | 'endless' | 'time';

export function lossLine(out: WinnerLine, kind: LossKind, wavesBeaten: number): WinnerLine {
  out.color = '#ffd84d';
  out.sub = 'YOU KEEP YOUR LOOT';
  switch (kind) {
    case 'campaign': out.text = 'SO CLOSE!'; break;
    case 'wild': out.text = 'GOOD TRY!'; break;
    case 'time': out.text = "TIME'S UP!"; break;
    case 'endless':
      // No count to cheer before the first wave is beaten: kind words instead of a zero.
      out.text = wavesBeaten <= 0 ? 'GOOD TRY!' : wavesBeaten === 1 ? 'YOU BEAT 1 WAVE!' : `YOU BEAT ${wavesBeaten} WAVES!`;
      break;
  }
  return out;
}

/** The small line under an endless wave's number, when that wave is special. */
export function endlessWaveSub(bigGroup: boolean, lifeBonus: boolean, tougher = false): string {
  if (lifeBonus) return '+1 LIFE!';
  if (bigGroup) return 'BIG GROUP!';
  if (tougher) return 'TOUGHER ENEMIES!';
  return '';
}

/** The opening splash's title for a campaign level. */
export function levelLine(levelId: number): string {
  return `LEVEL ${levelId}`;
}
