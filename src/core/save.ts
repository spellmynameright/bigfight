import { SAVE_KEY } from '../config';
import { LEVELS } from '../data/levels';
import { SIDEKICKS } from '../data/sidekicks';
import type { SaveData } from '../data/types';

function defaults(): SaveData {
  return {
    version: 1,
    gold: 0,
    materials: { boneShard: 0, slimeGoo: 0, ghostEssence: 0, feather: 0, energyCore: 0 },
    purchasedCharacters: [],
    craftedWeapons: ['rustyPistol', 'practiceSword'],
    ownedSidekicks: [],
    equippedSidekick: null,
    levelsBeaten: 0,
    settings: {
      muted: false,
      quality: 'auto',
      shake: true,
      controlsSeen: false,
      shakeAmount: 1,
      flashes: true,
      reducedMotion: false,
      volMusic: 0.75,
      volSfx: 0.85,
      volVoice: 0.9,
      monoAudio: false,
      camera: 'dynamic',
      haptics: true,
      stick: 'floating',
      touchScale: 1,
      damageNumbers: true,
    },
  };
}

let storageOk = true;
let memoryFallback: string | null = null;

function readRaw(): string | null {
  if (!storageOk) return memoryFallback;
  try {
    return localStorage.getItem(SAVE_KEY);
  } catch {
    storageOk = false;
    return memoryFallback;
  }
}

function writeRaw(json: string): void {
  memoryFallback = json;
  if (!storageOk) return;
  try {
    localStorage.setItem(SAVE_KEY, json);
  } catch {
    storageOk = false; // Safari private mode etc. — keep playing in memory
  }
}

/** True when progress can't persist (show a one-time toast). */
export function saveIsMemoryOnly(): boolean {
  // Probe once on first ask.
  if (storageOk) {
    try {
      localStorage.setItem(SAVE_KEY + '_probe', '1');
      localStorage.removeItem(SAVE_KEY + '_probe');
    } catch {
      storageOk = false;
    }
  }
  return !storageOk;
}

export function loadSave(): SaveData {
  const raw = readRaw();
  if (!raw) return defaults();
  try {
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    // Merge over defaults so new fields added later never come back undefined.
    const base = defaults();
    // A save from before the shake slider carries only the on/off switch.
    if (parsed.settings && parsed.settings.shake === false && parsed.settings.shakeAmount === undefined) {
      parsed.settings.shakeAmount = 0;
    }
    return sanitize({
      ...base,
      ...parsed,
      version: 1,
      materials: { ...base.materials, ...(parsed.materials ?? {}) },
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
    });
  } catch {
    return defaults();
  }
}

/**
 * A stale save (renamed content ids, wrong shapes) must never crash the game —
 * filter every id against current data and clamp every number.
 */
function sanitize(save: SaveData): SaveData {
  const stringArray = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const num = (v: unknown, fallback: number, min: number, max: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

  save.gold = num(save.gold, 0, 0, 9_999_999);
  save.levelsBeaten = Math.floor(num(save.levelsBeaten, 0, 0, LEVELS.length));
  for (const key of Object.keys(save.materials) as (keyof SaveData['materials'])[]) {
    save.materials[key] = Math.floor(num(save.materials[key], 0, 0, 9999));
  }
  save.purchasedCharacters = stringArray(save.purchasedCharacters);
  save.ownedSidekicks = stringArray(save.ownedSidekicks);
  save.craftedWeapons = stringArray(save.craftedWeapons);
  // Guarantee the two starter weapons are always present.
  for (const starter of ['rustyPistol', 'practiceSword']) {
    if (!save.craftedWeapons.includes(starter)) save.craftedWeapons.push(starter);
  }
  const settings = save.settings;
  const fresh = defaults().settings;
  const flag = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
  settings.muted = flag(settings.muted, fresh.muted);
  settings.controlsSeen = flag(settings.controlsSeen, fresh.controlsSeen);
  settings.flashes = flag(settings.flashes, fresh.flashes);
  settings.reducedMotion = flag(settings.reducedMotion, fresh.reducedMotion);
  settings.monoAudio = flag(settings.monoAudio, fresh.monoAudio);
  settings.haptics = flag(settings.haptics, fresh.haptics);
  settings.damageNumbers = flag(settings.damageNumbers, fresh.damageNumbers);
  if (settings.quality !== 'auto' && settings.quality !== 'mobile' && settings.quality !== 'high') {
    settings.quality = fresh.quality;
  }
  if (settings.camera !== 'dynamic' && settings.camera !== 'steady') settings.camera = fresh.camera;
  if (settings.stick !== 'floating' && settings.stick !== 'fixed') settings.stick = fresh.stick;
  settings.shakeAmount = num(settings.shakeAmount, fresh.shakeAmount, 0, 1);
  settings.shake = settings.shakeAmount > 0;
  settings.volMusic = num(settings.volMusic, fresh.volMusic, 0, 1);
  settings.volSfx = num(settings.volSfx, fresh.volSfx, 0, 1);
  settings.volVoice = num(settings.volVoice, fresh.volVoice, 0, 1);
  settings.touchScale = num(settings.touchScale, fresh.touchScale, 0.8, 1.4);

  if (
    save.equippedSidekick !== null &&
    (typeof save.equippedSidekick !== 'string' ||
      !save.ownedSidekicks.includes(save.equippedSidekick) ||
      !SIDEKICKS.some((sk) => sk.id === save.equippedSidekick))
  ) {
    save.equippedSidekick = null;
  }
  return save;
}

export function writeSave(data: SaveData): void {
  writeRaw(JSON.stringify(data));
}

export function resetSave(): SaveData {
  const fresh = defaults();
  writeSave(fresh);
  return fresh;
}
