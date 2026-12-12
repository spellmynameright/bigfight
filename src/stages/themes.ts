import type { StageTheme } from '../data/types';

/** How a theme's platforms hang below their walking line. */
export type UndersideStyle = 'struts' | 'stalactites' | 'roots' | 'hull' | 'rock' | 'spire' | 'basalt' | 'icicles';
/** Greyscale detail painted into the top and front textures. */
export type TopPattern = 'panels' | 'moss' | 'flagstones' | 'planks' | 'snow' | 'tiles' | 'basalt' | 'ice';
export type FacePattern = 'plating' | 'strata' | 'soil' | 'hull' | 'facets' | 'marble' | 'columns' | 'glacier';
/** Small lit details on front faces. */
export type GlowDetail = 'windows' | 'crystals' | 'none' | 'portholes' | 'band' | 'seams';

export interface MoteKit {
  color: number;
  /** Motes at full motion; reduced motion draws half. */
  count: number;
  /** World units per second. Positive y rises. */
  velocity: readonly [number, number];
  /** Side-to-side sway amplitude in world units. */
  sway: number;
  /** World-space diameter. */
  size: number;
  /** 0 steady, 1 fully blinking. */
  twinkle: number;
  opacity: number;
}

export interface ThemeKit {
  /** Fallback sky, top to horizon, sampled from the painted plate. */
  sky: readonly [number, number, number];
  /** Fallback silhouettes, far to near, sampled from the plate. */
  silhouettes: readonly [number, number];
  topColor: number;
  /** One-way tops are this colour, lighter than solid ground. */
  topLight: number;
  topPattern: TopPattern;
  /** The ledge rim: the lightest value on the platform. */
  lip: number;
  /** Rim height on solid ground; snow and ice rims are fuller. */
  lipHeight: number;
  /** A soft wave along the rim's lower edge (snow drifts, moss). */
  lipWave: number;
  face: number;
  faceDark: number;
  facePattern: FacePattern;
  under: number;
  underside: UndersideStyle;
  glow: number;
  glowDetail: GlowDetail;
  motes: MoteKit;
}

/**
 * Colours come from each theme's painted backdrop so the platforms sit in the
 * painting: faces take the hue of the near plate's foreground, rims are the
 * lightest value on screen, and tops sit between the two.
 */
export const THEME_KITS: Record<StageTheme, ThemeKit> = {
  kiteport: {
    sky: [0x347ed1, 0x99ecf6, 0xfaebde], silhouettes: [0x7fc0da, 0x4675a3],
    topColor: 0x33637c, topLight: 0x588ba1, topPattern: 'planks',
    lip: 0x9cfff1, lipHeight: 0.14, lipWave: 0,
    face: 0x356889, faceDark: 0x222853, facePattern: 'hull',
    under: 0x353562, underside: 'struts',
    glow: 0x32e5c0, glowDetail: 'portholes',
    motes: { color: 0xfff6c4, count: 36, velocity: [0.72, 0.15], sway: 0.32, size: 0.085, twinkle: 0.2, opacity: 0.7 },
  },
  clockgarden: {
    sky: [0x863e8c, 0xffb9ad, 0xffdeaa], silhouettes: [0xcd7999, 0x824884],
    topColor: 0x5e365b, topLight: 0x905173, topPattern: 'moss',
    lip: 0xffdf87, lipHeight: 0.18, lipWave: 0.035,
    face: 0x81375e, faceDark: 0x371f49, facePattern: 'soil',
    under: 0x4e2548, underside: 'roots',
    glow: 0xff7e9d, glowDetail: 'band',
    motes: { color: 0xffeca5, count: 46, velocity: [-0.15, -0.19], sway: 0.65, size: 0.09, twinkle: 0.65, opacity: 0.65 },
  },
  moonspire: {
    sky: [0x171843, 0x86a5ef, 0x403781], silhouettes: [0x6968be, 0x353475],
    topColor: 0x373575, topLight: 0x5a5d9e, topPattern: 'tiles',
    lip: 0xbceeff, lipHeight: 0.13, lipWave: 0,
    face: 0x47429a, faceDark: 0x221946, facePattern: 'marble',
    under: 0x322c7a, underside: 'spire',
    glow: 0x90eaff, glowDetail: 'crystals',
    motes: { color: 0xabefff, count: 52, velocity: [-0.04, 0.09], sway: 0.42, size: 0.085, twinkle: 0.85, opacity: 0.7 },
  },
  rooftop: {
    sky: [0xf8c2a4, 0xe7c8c8, 0xb2d4f8], silhouettes: [0xa9b8ee, 0x8494d8],
    topColor: 0x9ea3d6, topLight: 0xb9bce6, topPattern: 'panels',
    lip: 0xf2fbff, lipHeight: 0.16, lipWave: 0,
    face: 0x8592d2, faceDark: 0x4a5592, facePattern: 'plating',
    under: 0x5e68a8, underside: 'struts',
    glow: 0x7fe8ff, glowDetail: 'windows',
    motes: { color: 0xfff1e6, count: 36, velocity: [0.22, 0.05], sway: 0.25, size: 0.07, twinkle: 0.3, opacity: 0.55 },
  },
  cavern: {
    sky: [0x205275, 0x3f8ea4, 0x5dadb4], silhouettes: [0x2a6d86, 0x1c4d66],
    topColor: 0x6bb487, topLight: 0x8fcf9c, topPattern: 'moss',
    lip: 0xd2f7b4, lipHeight: 0.17, lipWave: 0.05,
    face: 0x3a7f8e, faceDark: 0x1a4458, facePattern: 'strata',
    under: 0x24546a, underside: 'stalactites',
    glow: 0x7ff5bd, glowDetail: 'crystals',
    motes: { color: 0xb6ffd2, count: 40, velocity: [0.03, 0.18], sway: 0.35, size: 0.075, twinkle: 0.65, opacity: 0.6 },
  },
  graveyard: {
    sky: [0x8672dc, 0xb497e7, 0xd6aeec], silhouettes: [0x7a62c9, 0x5a32a8],
    topColor: 0x9c8fb4, topLight: 0xb9addb, topPattern: 'flagstones',
    lip: 0xefe6ff, lipHeight: 0.16, lipWave: 0,
    face: 0x6a4a9a, faceDark: 0x392463, facePattern: 'soil',
    under: 0x452c74, underside: 'roots',
    glow: 0xd9c4ff, glowDetail: 'none',
    motes: { color: 0xf1e4ff, count: 28, velocity: [0.06, 0.08], sway: 0.6, size: 0.09, twinkle: 0.8, opacity: 0.6 },
  },
  ghostship: {
    sky: [0x37747b, 0x88c5b7, 0x5a9f9e], silhouettes: [0x4f8a8c, 0x2d5e5f],
    // One wood from deck to keel. The rim is worn tan, not pale: its value sits
    // where the lightest and the darkest fighter's feet both read against it.
    topColor: 0x6d5642, topLight: 0x8a6a4c, topPattern: 'planks',
    lip: 0xa48258, lipHeight: 0.16, lipWave: 0,
    face: 0x3a2618, faceDark: 0x24170e, facePattern: 'hull',
    under: 0x553b27, underside: 'hull',
    glow: 0xa8ffe0, glowDetail: 'portholes',
    motes: { color: 0xd4fff0, count: 30, velocity: [-0.25, 0.02], sway: 0.3, size: 0.09, twinkle: 0.5, opacity: 0.45 },
  },
  peak: {
    sky: [0xfcbb9f, 0xf0c9b9, 0xbcd6ee], silhouettes: [0xb4cde9, 0x6f8f98],
    topColor: 0xf3f6fb, topLight: 0xfbfcff, topPattern: 'snow',
    lip: 0xffffff, lipHeight: 0.26, lipWave: 0.07,
    face: 0x5f8590, faceDark: 0x355661, facePattern: 'facets',
    under: 0x46676f, underside: 'rock',
    glow: 0xffffff, glowDetail: 'none',
    motes: { color: 0xffffff, count: 60, velocity: [0.12, -0.32], sway: 0.25, size: 0.065, twinkle: 0.15, opacity: 0.7 },
  },
  finale: {
    sky: [0xf3a79a, 0xfcd7c5, 0xc8a2c8], silhouettes: [0xb796c4, 0x8d6ca0],
    topColor: 0xdcc8e6, topLight: 0xeee0f4, topPattern: 'tiles',
    lip: 0xffe7a3, lipHeight: 0.17, lipWave: 0,
    face: 0x9878b4, faceDark: 0x5c4180, facePattern: 'marble',
    under: 0x6c4f92, underside: 'spire',
    glow: 0xffd36e, glowDetail: 'band',
    motes: { color: 0xfff0c0, count: 40, velocity: [0.02, 0.06], sway: 0.15, size: 0.07, twinkle: 0.9, opacity: 0.7 },
  },
  volcano: {
    sky: [0xee7765, 0xf5a673, 0xcc7e7f], silhouettes: [0x8a5464, 0x4b3744],
    topColor: 0x6d5860, topLight: 0x86707a, topPattern: 'basalt',
    lip: 0xffcf9e, lipHeight: 0.16, lipWave: 0,
    face: 0x553f4b, faceDark: 0x2e2029, facePattern: 'columns',
    under: 0x4a3640, underside: 'basalt',
    glow: 0xff8a3d, glowDetail: 'seams',
    motes: { color: 0xffb15c, count: 44, velocity: [0.05, 0.42], sway: 0.35, size: 0.07, twinkle: 0.6, opacity: 0.75 },
  },
  ice: {
    sky: [0x92afe9, 0x9fc8f7, 0xb6d8f4], silhouettes: [0x9cc0ea, 0x6a9fd2],
    topColor: 0xf2f8ff, topLight: 0xfafdff, topPattern: 'ice',
    lip: 0xffffff, lipHeight: 0.24, lipWave: 0.06,
    face: 0x4f88c9, faceDark: 0x2b5797, facePattern: 'glacier',
    under: 0x3f73b6, underside: 'icicles',
    glow: 0xd8f6ff, glowDetail: 'none',
    motes: { color: 0xffffff, count: 60, velocity: [-0.1, -0.28], sway: 0.3, size: 0.065, twinkle: 0.2, opacity: 0.7 },
  },
};
