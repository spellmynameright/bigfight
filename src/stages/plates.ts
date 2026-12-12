import { islandRoute } from '../data/islandRoutes';
import { LAUNCHPAD, STAGES, stageById } from '../data/stages';
import type { StageTheme } from '../data/types';
import { PAINT_KITS } from './paintKits';

export type PlateTheme = StageTheme | 'launch';

/** Painted backdrop layers per theme, far to near. */
export const PLATE_LAYERS: Record<PlateTheme, readonly string[]> = {
  kiteport: ['far', 'mid', 'near'], clockgarden: ['far', 'mid', 'near'], moonspire: ['far', 'mid', 'near'],
  rooftop: ['far', 'near'], cavern: ['far', 'near'], graveyard: ['far', 'near'],
  ghostship: ['far', 'near'], peak: ['far', 'mid', 'near'], finale: ['far', 'near'],
  volcano: ['far', 'near'], ice: ['far', 'near'], launch: ['far', 'near'],
};

/** The sharp set of a platform kit, for large screens, or the smaller one phones load. */
export type PaintSetName = 'desktop' | 'phone';

/** Screens whose shorter side has at least this many CSS pixels load the sharp set. */
export const SHARP_SHORT_SIDE = 600;

export function paintSetFor(shortSide: number): PaintSetName {
  return shortSide >= SHARP_SHORT_SIDE ? 'desktop' : 'phone';
}

/** Chosen once, from the screen, so only one set of a theme is ever loaded. */
let paintSet: PaintSetName = paintSetFor(typeof screen === 'undefined' ? SHARP_SHORT_SIDE : Math.min(screen.width, screen.height));

/** The platform kit set this device loads and draws. */
export function currentPaintSet(): PaintSetName {
  return paintSet;
}

/**
 * A theme's painted platform kit layers: this device's atlas of masses, the
 * top texture, then the atlas of the ground's underside when it has one.
 */
export function kitLayers(theme: StageTheme): readonly string[] {
  const kit = PAINT_KITS[theme];
  if (!kit) return [];
  const set = kit[paintSet];
  return set.under ? [set.file, 'top', set.under.file] : [set.file, 'top'];
}

export type PlateImage = HTMLImageElement;
type Decode = (url: string) => Promise<PlateImage>;

/** Decoded plates stay cached for this many themes: the one in play and the next. */
const KEEP_THEMES = 2;

const pending = new Map<string, Promise<readonly PlateImage[]>>();
const decoded = new Map<string, readonly PlateImage[]>();
const kitPending = new Map<StageTheme, Promise<readonly PlateImage[]>>();
const kitDecoded = new Map<StageTheme, readonly PlateImage[]>();
/** Themes whose kit failed on its last try: a fight starts without waiting on it again. */
const kitFailed = new Set<StageTheme>();
let decode: Decode = decodeImage;
let eventArt: PlateImage | null = null;
let eventRequest: Promise<PlateImage | null> | undefined;

export function decodedIslandArt(): PlateImage | null {
  return eventArt;
}

export function loadIslandArt(): Promise<PlateImage | null> {
  return eventRequest ??= Promise.resolve()
    .then(() => decode(`${import.meta.env?.BASE_URL ?? '/'}backgrounds/starfall-events.webp`))
    .then(image => eventArt = image, () => {
      eventRequest = undefined;
      return null;
    });
}

// The first visit doubles as the free-play view. A later visit changes
// only the distant painting. The two nearer parallax layers and kit stay.
const FIRST_VISIT: Partial<Record<PlateTheme, number>> = { kiteport: 17, clockgarden: 20, moonspire: 23 };

export function plateUrl(theme: PlateTheme, layer: string, levelId?: number): string {
  const first = FIRST_VISIT[theme];
  if (first && levelId && levelId >= first && levelId < first + 3) {
    if (layer === 'card') layer = `card-${levelId}`;
    if (layer === 'far' && levelId !== first) layer = `sky-${levelId}`;
  }
  if (layer === 'card') layer = 'far';
  return `${import.meta.env?.BASE_URL ?? '/'}backgrounds/${theme}/${layer}.webp`;
}

/** Fetches and fully decodes an image so drawing it never decodes on the spot. */
function decodeImage(url: string): Promise<PlateImage> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  return image.decode().then(() => image);
}

/**
 * Loads and decodes every plate of a theme. Repeated calls share one request.
 * A failed load is forgotten, so the next fight tries again.
 */
export function loadThemePlates(theme: PlateTheme, levelId?: number): Promise<readonly PlateImage[]> {
  const key = plateUrl(theme, 'far', levelId);
  const ready = decoded.get(key);
  if (ready) {
    keepRecent(decoded, key, ready);
    return Promise.resolve(ready);
  }
  let request = pending.get(key);
  if (!request) {
    // Successive island visits can reuse the decoded clouds and moving
    // scenery without keeping anything beyond the two cached views alive.
    const first = FIRST_VISIT[theme];
    let shared: readonly PlateImage[] | null = null;
    if (first) {
      for (let visit = first; !shared && visit < first + 3; visit++) shared = decodedPlates(theme, visit);
    }
    request = Promise.all(PLATE_LAYERS[theme].map(async (layer, index) => {
      if (layer !== 'far' && shared?.[index]) return shared[index];
      return decode(plateUrl(theme, layer, levelId));
    })).then(
      (images) => {
        if (pending.get(key) === request) pending.delete(key);
        keepRecent(decoded, key, images);
        return images;
      },
      (error: unknown) => {
        if (pending.get(key) === request) pending.delete(key);
        throw error;
      },
    );
    pending.set(key, request);
  }
  return request;
}

/**
 * Loads and decodes a theme's painted platform kit. Repeated calls share one
 * request; a failed load is forgotten so the next fight tries again.
 */
export function loadThemeKit(theme: StageTheme): Promise<readonly PlateImage[]> {
  const ready = kitDecoded.get(theme);
  if (ready) {
    keepRecent(kitDecoded, theme, ready);
    return Promise.resolve(ready);
  }
  let request = kitPending.get(theme);
  if (!request) {
    request = Promise.all(kitLayers(theme).map((layer) => Promise.resolve().then(() => decode(plateUrl(theme, layer))))).then(
      (images) => {
        if (kitPending.get(theme) === request) kitPending.delete(theme);
        kitFailed.delete(theme);
        keepRecent(kitDecoded, theme, images);
        return images;
      },
      (error: unknown) => {
        if (kitPending.get(theme) === request) kitPending.delete(theme);
        kitFailed.add(theme);
        throw error;
      },
    );
    kitPending.set(theme, request);
  }
  return request;
}

/** The decoded platform kit of a theme, or null when it has none or it is not loaded. */
export function decodedKit(theme: StageTheme): readonly PlateImage[] | null {
  return kitDecoded.get(theme) ?? null;
}

/** The decoded plates of a theme, or null while they are still loading. */
export function decodedPlates(theme: PlateTheme, levelId?: number): readonly PlateImage[] | null {
  return decoded.get(plateUrl(theme, 'far', levelId)) ?? null;
}

/**
 * Starts loading a stage's backdrop and painted platforms. Fight starts await
 * this so both are on screen from the first frame. It rejects, and never
 * throws, when the stage is unknown or a plate cannot load. A platform kit that
 * cannot load does not reject it: the fight keeps the built platforms.
 */
export function preloadStage(stageId: string, levelId?: number): Promise<void> {
  return Promise.resolve().then((): Promise<unknown> => {
    if (stageId === LAUNCHPAD.id) return loadThemePlates('launch');
    const theme = stageById(stageId).theme;
    const kit = PAINT_KITS[theme]
      ? loadThemeKit(theme).catch(() => { console.warn(`Platform art for ${theme} did not load; keeping the built platforms.`); })
      : undefined;
    return Promise.all([loadThemePlates(theme, levelId), kit, islandRoute(stageId, levelId) && loadIslandArt()]);
  }).then(() => undefined);
}

/** Whether a stage's backdrop and platform art are decoded, so a fight can start on them at once. */
export function stageDecoded(stageId: string, levelId?: number): boolean {
  if (stageId === LAUNCHPAD.id) return decodedPlates('launch') !== null;
  const stage = STAGES.find((entry) => entry.id === stageId);
  if (islandRoute(stageId, levelId) && !eventArt) return false;
  if (!stage || !decodedPlates(stage.theme, levelId)) return false;
  return !PAINT_KITS[stage.theme] || kitDecoded.has(stage.theme) || kitFailed.has(stage.theme);
}

/** Marks a theme most recent and drops the oldest past `KEEP_THEMES`. */
function keepRecent<T>(cache: Map<T, readonly PlateImage[]>, theme: T, images: readonly PlateImage[]): void {
  cache.delete(theme);
  cache.set(theme, images);
  while (cache.size > KEEP_THEMES) {
    const oldest = cache.keys().next().value as T;
    cache.delete(oldest);
  }
}

/** Test seam: swap the decoder and the platform set, and clear the caches. */
export function resetPlatesForTest(next: Decode = decodeImage, set: PaintSetName = 'desktop'): void {
  eventArt = null;
  eventRequest = undefined;
  decode = next;
  paintSet = set;
  pending.clear();
  decoded.clear();
  kitPending.clear();
  kitDecoded.clear();
  kitFailed.clear();
}
