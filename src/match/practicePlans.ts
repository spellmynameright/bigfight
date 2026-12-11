import { CHARACTERS } from '../data/characters';
import { MODES } from '../data/modes';
import { LAUNCHPAD, LESSON_YARD } from '../data/stages';
import { WEAPONS } from '../data/weapons';
import { assertMatchConfig, type MatchConfig } from './MatchConfig';
import type { ModeRequest } from './modePlans';

export function planLaunch(request: ModeRequest): MatchConfig {
  return practiceMatch(request, 'launch', LAUNCHPAD.id, MODES.launch.name);
}

export function planLesson(request: ModeRequest): MatchConfig {
  return practiceMatch(request, 'lesson', LESSON_YARD.id, 'First Lesson');
}

function practiceMatch(request: ModeRequest, rule: 'launch' | 'lesson', stageId: string, name: string): MatchConfig {
  const { characterId, weaponId, skin, seed, access } = request;
  if (!access.unlockedFighterIds.includes(characterId) || !CHARACTERS.some(({ id }) => id === characterId)
    || !access.ownedWeaponIds.includes(weaponId) || !WEAPONS.some(({ id }) => id === weaponId)
    || !Number.isSafeInteger(seed) || seed < 0) {
    throw new Error('Choose an unlocked fighter and weapon');
  }

  const match: MatchConfig = {
    mode: 'campaign',
    players: [{ slot: 0, characterId, weaponId, skin, sidekickId: null, teamId: 1, nickname: '' }],
    stocks: 1,
    crates: false,
    powerupIds: [],
    seed,
    levelId: 0,
    level: { id: 0, stageId, name, goldReward: 0, parSeconds: 0, waves: [] },
    rules: { [rule]: true },
  };
  assertMatchConfig(match);
  return match;
}
