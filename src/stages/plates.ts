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

const pending = new Map<PlateTheme, Promise<readonly PlateImage[]>>();
const decoded = new Map<PlateTheme, readonly PlateImage[]>();
const kitPending = new Map<StageTheme, Promise<readonly PlateImage[]>>();
const kitDecoded = new Map<StageTheme, readonly PlateImage[]>();
/** Themes whose kit failed on its last try: a fight starts without waiting on it again. */
const kitFailed = new Set<StageTheme>();
let decode: Decode = decodeImage;

export function plateUrl(theme: PlateTheme, layer: string): string {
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
export function loadThemePlates(theme: PlateTheme): Promise<readonly PlateImage[]> {
  const ready = decoded.get(theme);
  if (ready) {
    touch(theme, ready);
    return Promise.resolve(ready);
  }
  let request = pending.get(theme);
  if (!request) {
    // A decoder that throws still settles the request as a rejection.
    request = Promise.all(PLATE_LAYERS[theme].map((layer) => Promise.resolve().then(() => decode(plateUrl(theme, layer))))).then(
      (images) => {
        if (pending.get(theme) === request) pending.delete(theme);
        touch(theme, images);
        return images;
      },
      (error: unknown) => {
        if (pending.get(theme) === request) pending.delete(theme);
        throw error;
      },
    );
    pending.set(theme, request);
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
export function decodedPlates(theme: PlateTheme): readonly PlateImage[] | null {
  return decoded.get(theme) ?? null;
}

/**
 * Starts loading a stage's backdrop and painted platforms. Fight starts await
 * this so both are on screen from the first frame. It rejects, and never
 * throws, when the stage is unknown or a plate cannot load. A platform kit that
 * cannot load does not reject it: the fight keeps the built platforms.
 */
export function preloadStage(stageId: string): Promise<void> {
  return Promise.resolve().then((): Promise<unknown> => {
    if (stageId === LAUNCHPAD.id) return loadThemePlates('launch');
    const theme = stageById(stageId).theme;
    const kit = PAINT_KITS[theme]
      ? loadThemeKit(theme).catch(() => { console.warn(`Platform art for ${theme} did not load; keeping the built platforms.`); })
      : undefined;
    return Promise.all([loadThemePlates(theme), kit]);
  }).then(() => undefined);
}

/** Whether a stage's backdrop and platform art are decoded, so a fight can start on them at once. */
export function stageDecoded(stageId: string): boolean {
  if (stageId === LAUNCHPAD.id) return decoded.has('launch');
  const stage = STAGES.find((entry) => entry.id === stageId);
  if (!stage || !decoded.has(stage.theme)) return false;
  return !PAINT_KITS[stage.theme] || kitDecoded.has(stage.theme) || kitFailed.has(stage.theme);
}

function touch(theme: PlateTheme, images: readonly PlateImage[]): void {
  keepRecent(decoded, theme, images);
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
  decode = next;
  paintSet = set;
  pending.clear();
  decoded.clear();
  kitPending.clear();
  kitDecoded.clear();
  kitFailed.clear();
}
