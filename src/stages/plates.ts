import { LAUNCHPAD, STAGES, stageById } from '../data/stages';
import type { StageTheme } from '../data/types';

/** Painted backdrop layers per theme, far to near. Eagle Peak has three. */
export const PLATE_LAYERS: Record<StageTheme, readonly string[]> = {
  rooftop: ['far', 'near'], cavern: ['far', 'near'], graveyard: ['far', 'near'],
  ghostship: ['far', 'near'], peak: ['far', 'mid', 'near'], finale: ['far', 'near'],
  volcano: ['far', 'near'], ice: ['far', 'near'],
};

export type PlateImage = HTMLImageElement;
type Decode = (url: string) => Promise<PlateImage>;

/** Decoded plates stay cached for this many themes: the one in play and the next. */
const KEEP_THEMES = 2;

const pending = new Map<StageTheme, Promise<readonly PlateImage[]>>();
const decoded = new Map<StageTheme, readonly PlateImage[]>();
let decode: Decode = decodeImage;

export function plateUrl(theme: StageTheme, layer: string): string {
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
export function loadThemePlates(theme: StageTheme): Promise<readonly PlateImage[]> {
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

/** The decoded plates of a theme, or null while they are still loading. */
export function decodedPlates(theme: StageTheme): readonly PlateImage[] | null {
  return decoded.get(theme) ?? null;
}

/**
 * Starts loading a stage's backdrop. Fight starts await this so the painted
 * plate is on screen from the first frame. It rejects, and never throws, when
 * the stage is unknown or a plate cannot load.
 */
export function preloadStage(stageId: string): Promise<void> {
  if (stageId === LAUNCHPAD.id) return Promise.resolve();
  return Promise.resolve().then(() => loadThemePlates(stageById(stageId).theme)).then(() => undefined);
}

/** Whether a stage's backdrop is decoded, so a fight can start on it at once. */
export function stageDecoded(stageId: string): boolean {
  if (stageId === LAUNCHPAD.id) return true;
  const stage = STAGES.find((entry) => entry.id === stageId);
  return Boolean(stage && decoded.has(stage.theme));
}

function touch(theme: StageTheme, images: readonly PlateImage[]): void {
  decoded.delete(theme);
  decoded.set(theme, images);
  while (decoded.size > KEEP_THEMES) {
    const oldest = decoded.keys().next().value as StageTheme;
    decoded.delete(oldest);
  }
}

/** Test seam: swap the decoder and clear the cache. */
export function resetPlatesForTest(next: Decode = decodeImage): void {
  decode = next;
  pending.clear();
  decoded.clear();
}
