/**
 * The cast's finish: how every fighter, enemy, boss, sidekick, weapon and
 * pick-up is shaded.
 *
 * Each surface shows three hard bands against the key light. The lit band is
 * the colour the family knows: the builder's colour washed the way the
 * game's lights always showed it (`FAMILY_WASH`, an exact function of the
 * colour, roughness and metalness), with a small lift in chroma. The two
 * darker bands are deeper, more saturated tones of that lit colour: a warm
 * colour (yellow, orange, peach, skin) shades to a deeper warm tone, a white
 * shades to a pale cool lavender, everything else turns a little toward
 * blue-violet; a shadow is never grey and never near black. On top sit one
 * hard highlight band (sharp and tinted on metal, broad and soft on cloth,
 * none on rough paint) and a light rim on the edges turned away from the
 * key, reaching a set width in from the silhouette (`RIM_WIDTH`, never under
 * `RIM_MIN_PIXELS`), so a fighter at fight size keeps its shadow side. Parts the builders made emissive are lights: they draw flat in a
 * lighter tint of their own colour, brighter than any paint (up to
 * `LAMP_PEAK`), never washed to white, as strong as their role says
 * (`LIGHT_ROLES`). On the high tier each opaque
 * cast surface marks itself in the scene target's alpha (see `CAST_GLOW_MASK`):
 * a light's glow (a tight one and a wide halo) spreads over the world around
 * it, lands only faintly on the cast's own paint and ink, and barely at all
 * on the lights themselves, so a glowing body never covers its own eyes and
 * mouth. Ordinary paint never passes a luminance of 1.0, and lights keep out
 * of the bloom (`Bloom`), so the bloom never takes either.
 *
 * `castWash` chooses the lit colour: 1 (the game) is the family's colour, 0 is
 * the builder's number itself, the bolder look the Character Lab offers.
 *
 * Everything is computed from uniforms in one fragment shader per material
 * kind: the shared ones below say where the key is and how strong the rim and
 * highlight read (the hero light raises them in showcase scenes), and each
 * material carries its own gloss, shine, rim and metal from what its builder
 * already says (metalness, roughness, opacity, emissive). Scene lights other
 * than spot lights do not reach the cast; spot lights (the online pedestals)
 * add their colour in the same bands.
 *
 * `familyLit` and `castTones` are the same arithmetic on the CPU, for tests.
 */
import * as THREE from 'three';

/** Where the key light comes from in world space: upper left and a little in front, so a figure keeps a clear shadow side. */
export const CAST_KEY_DIRECTION: readonly [number, number, number] = [-11, 10, 6];

/** Band edges on the key light's N·L: below `shadow` is the core shadow, above `lit` is the lit band. */
export const CAST_BANDS = { shadow: 0.08, lit: 0.36 } as const;

/**
 * The family's lit colour from a builder colour C (linear sRGB), roughness r
 * and metalness m: the fight lights' diffuse and reflection on the lit band of
 * the shading the family approved, measured once from that renderer:
 *   min(1, C (1 - m) diffuse + mix(0.04, C, m) (reflect + smooth k + smoothSquared k^2)), k = 1 - r.
 * Toon materials (weapons, pick-ups) had no reflection: min(1, C toon).
 * Then, on that colour as the screen shows it, chroma is lifted by
 * `chromaLift` once it passes `liftFrom` (a white stays white), and by
 * `metalLift` more on metal (`metalFrom` in metalness, once the colour has
 * `metalChroma`): the old reflections tinted metal a little more than the
 * wash carries. The lift is made on the screen colour, where a bright
 * colour still has room, and turned back into the light that shows it.
 */
export const FAMILY_WASH = {
  diffuse: [1.6931, 1.6516, 1.6547] as readonly [number, number, number],
  reflect: [0.435, 0.4, 0.382] as readonly [number, number, number],
  smooth: 0.1118,
  smoothSquared: -0.3125,
  toon: [0.8353, 0.7884, 0.7916] as readonly [number, number, number],
  chromaLift: 1.05,
  liftFrom: [0.028, 0.036] as readonly [number, number],
  metalLift: 0.12,
  metalFrom: [0.4, 0.7] as readonly [number, number],
  metalChroma: [0.01, 0.02] as readonly [number, number],
} as const;

/** How one darker band is made from the lit colour, in OKLab. */
export interface ToneBand {
  /** Lightness scale for most colours. */
  lightness: number;
  /** Chroma scale for most colours. */
  chroma: number;
  /** How far the hue turns toward blue-violet, 0 to 1. */
  turn: number;
  /** Least chroma, so the band is never grey (faded out on parts darker than `floor`). */
  chromaFloor: number;
  /** Lightness and chroma scales for a warm colour, gentler, so it deepens without going brown. */
  warmLightness: number;
  warmChroma: number;
  /** Degrees a warm hue turns toward orange; never past `warmEdge`, so it never reaches red. */
  warmTurn: number;
  /** A white's band: never darker than this lightness, a pale cool tone of this chroma. */
  whiteLightness: number;
  whiteChroma: number;
}

/**
 * The darker bands. Lightness is scaled, never below `floor` unless the colour
 * itself is darker, and a dark colour still drops to `darkKeep` of its
 * lightness so its shapes read. A warm colour is one whose hue lies in `warm`
 * (degrees, OKLab, with soft edges); a white is a light colour with chroma
 * under `white`. A tone outside the screen's colours is pulled toward the
 * grey of the same lightness until it fits, so clipping never darkens it or
 * bends its hue.
 */
export const CAST_TONES = {
  mid: {
    lightness: 0.7, chroma: 1.15, turn: 0.16, chromaFloor: 0.05,
    warmLightness: 0.76, warmChroma: 1.22, warmTurn: 8, whiteLightness: 0.76, whiteChroma: 0.04,
  } satisfies ToneBand,
  shadow: {
    lightness: 0.62, chroma: 1.25, turn: 0.22, chromaFloor: 0.07,
    warmLightness: 0.72, warmChroma: 1.32, warmTurn: 12, whiteLightness: 0.73, whiteChroma: 0.05,
  } satisfies ToneBand,
  /** Metal's core shadow goes deeper, so the highlight reads as a reflection. */
  metalShadow: {
    lightness: 0.52, chroma: 1.25, turn: 0.22, chromaFloor: 0.07,
    warmLightness: 0.68, warmChroma: 1.32, warmTurn: 12, whiteLightness: 0.73, whiteChroma: 0.05,
  } satisfies ToneBand,
  floor: 0.34,
  darkKeep: 0.8,
  /** The cool direction in OKLab (a, b): blue-violet, hue about 282 degrees. */
  coolDirection: [0.2, -0.98] as readonly [number, number],
  /**
   * Below this chroma (ramped) a colour counts as greyish and turns all the way to the cool hue. Above it a colour
   * keeps its hue in shadow (to within turnMost): a pale mint or sky blue stays mint or blue.
   */
  weakChroma: [0.02, 0.03] as readonly [number, number],
  /** Warm hues in OKLab degrees: fades in over the first pair, out over the second. */
  warm: [32, 44, 112, 128] as readonly [number, number, number, number],
  /** A warm hue needs this much chroma (ramped) to count: below it the hue is too weak to read. */
  warmChroma: [0.012, 0.025] as readonly [number, number],
  /** A warm hue never turns below this (OKLab degrees; red is about 29). */
  warmEdge: 45,
  /**
   * A white: chroma under the first value (ramped to the second) and lightness over the first (ramped to the second).
   * The family's whites showed under 0.03 and the lit band keeps them there, so the step sits just under it: a pale
   * cream or mint above it is a colour and shades as one.
   */
  white: [0.029, 0.03] as readonly [number, number],
  /** The most a coloured part's hue turns in a darker band (OKLab degrees); a greyish one turns all the way. */
  turnMost: 10,
  whiteLight: [0.55, 0.7] as readonly [number, number],
} as const;

/** The highlight's own colour on cloth and paint: warm, like the key. Metal tints it with the part's colour. */
export const HIGHLIGHT_WARM: readonly [number, number, number] = [1, 0.95, 0.86];
/** How far the rim pushes the part's colour toward the rim light. */
export const RIM_MIX = 0.55;
/** Fresnel (1 - N·V) above which an edge turned away from the key takes the rim. */
export const RIM_EDGE = 0.62;
/**
 * The rim's thickness in world units (a fighter stands about 1.8), and its least width in pixels: it reaches
 * that far in from the silhouette and no further, so a small fighter keeps its shadow side under a thin rim.
 */
export const RIM_WIDTH = 0.045;
export const RIM_MIN_PIXELS = 2;
/**
 * Fresnel past which a face is so nearly edge on that all of it is rim (a flat face has no way in from its edge).
 * Where RIM_WIDTH is under three pixels it eases down to RIM_EDGE, so a small fighter's flat armour still shows a
 * rim: there those faces are a pixel or two across.
 */
export const RIM_EDGE_ON = 0.75;
/** Emissive over colour, as a ratio, at which a part starts and finishes being a light rather than paint. */
export const GLOW_RATIO: readonly [number, number] = [0.12, 0.3];
/** Halvings that find how much chroma a colour outside the screen keeps (1/256 of it at most is lost). */
export const GAMUT_STEPS = 8;
/** Brightest luminance ordinary paint may reach: bloom takes only what is brighter than this. */
export const PAINT_CAP = 1;
/** A light's own colour is taken with its brightest channel at this (scene light), before it is lifted into a tint. */
export const LAMP_TOP = 1;
/**
 * A light shows as a lighter tint of its own colour: its OKLab lightness this
 * far toward white, hue and chroma kept as the screen allows, at full strength
 * (`LIGHT_ROLES`). So it reads brighter than any paint, and never washes to
 * white or turns toward yellow.
 */
export const LAMP_TINT = 0.42;
/**
 * The tint rises only as far as the screen can still show this share of the
 * light's own chroma: a saturated light stays saturated and brightens less,
 * rather than turning pale.
 */
export const LAMP_CHROMA_KEEP = 0.9;
/**
 * A boss's signature light may give a little more chroma for lightness, so it is
 * the brightest warm thing in the frame even where the screen cannot show a
 * lighter orange at `LAMP_CHROMA_KEEP` (the share moves to this from a
 * fighter's strength up to a boss's).
 */
export const LAMP_BOSS_CHROMA_KEEP = 0.78;

/** The share of its chroma a light of this strength keeps as it lightens. */
export function lampChromaKeep(gain: number): number {
  return LAMP_CHROMA_KEEP + (LAMP_BOSS_CHROMA_KEEP - LAMP_CHROMA_KEEP) * smoothstep(LIGHT_FIGHTER, LIGHT_BOSS, gain);
}
/** The brightest a light may be, as a multiple of `PAINT_CAP`, in scene-linear luminance. */
export const LAMP_PEAK = 1.6;
/** How far a light's colour may come back from the screen and back again before it counts as clipped. */
const LAMP_ROUND_TRIP = 0.004;
/** Halvings in the search for the lightest tint that still fits. */
const LAMP_STEPS = 6;
/**
 * How strong a light is by whose it is: its tint and its glow (halo and spill)
 * both scale by this. A boss's signature light is the strongest in the frame,
 * a fighter's reads clearly at fight size, a weapon's next, and an enemy's
 * stays quiet. Set once when a model is dressed (`setLightRole`).
 */
export const LIGHT_ROLES = { boss: 1, fighter: 0.72, companion: 0.6, weapon: 0.6, enemy: 0.28 } as const;
const LIGHT_BOSS = LIGHT_ROLES.boss;
const LIGHT_FIGHTER = LIGHT_ROLES.fighter;
export type LightRole = keyof typeof LIGHT_ROLES;
/** Whose paint is kept clear of other lights' wide halos: the players' fighters and their sidekicks. */
export const LIGHT_SHIELDED: Readonly<Record<LightRole, boolean>> = { boss: false, fighter: true, companion: true, weapon: false, enemy: false };
/** How strongly a light's colour feeds its tight glow on the high tier (see `Bloom`). */
export const GLOW_GAIN = 0.6;
/** Spread of a light's tight glow: the blur's standard deviation in pixels of the half-size glow target. */
export const GLOW_SPREAD = 4;
/**
 * The wide halo: the tight glow spread again at quarter size, this many pixels
 * of that target, and added at this gain. A blur keeps a light's total glow,
 * so a big light (a golem's chest) throws a wide halo and a small one (a
 * slime's eye) barely any: the halo follows the light's size on screen.
 */
export const HALO_SPREAD = 7;
export const HALO_GAIN = 2.6;
/** How much of a light's glow lands on the cast's own paint and ink; the world around gets all of it, a light none. */
export const GLOW_ON_PAINT = 0.06;
/**
 * Added to the mark of a fighter's or sidekick's paint (`LIGHT_SHIELDED`): the glow chain reads it as "keep the
 * wide halo off", so a boss's halo spills on its own rock and the floor but never lies over a player's face.
 * The chain takes the extra back off the tight glow, so shielded paint takes the same `GLOW_ON_PAINT` of it.
 */
export const SHIELD_MARK = 0.03;

/** The presentation's tone mapping exposure (ACES filmic); `configurePresentationRenderer` sets the renderer to it. */
export const PRESENTATION_EXPOSURE = 1.08;
/** ACES filmic as three applies it: input matrix, the RRT and ODT fit, output matrix (rows). */
const ACES_IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]] as const;
const ACES_OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]] as const;
const ACES_IN_INVERSE = [[1.764741, -0.6757777, -0.0889633], [-0.1470279, 1.1602515, -0.0132237], [-0.0363368, -0.1624364, 1.1987733]] as const;
const ACES_OUT_INVERSE = [[0.6430382, 0.3111868, 0.0457755], [0.0592687, 0.9314365, 0.0092949], [0.0059619, 0.063929, 0.9301184]] as const;
const ACES_FIT = { a: 0.0245786, b: 0.000090537, c: 0.983729, d: 0.432951, e: 0.238081 } as const;

/** What a material is made of, as the shading sees it. */
export interface CastSurface {
  /** N·H above which the highlight band shows. Closer to 1 is a smaller, sharper highlight. */
  gloss: number;
  /** Highlight strength, 0 to 1. */
  shine: number;
  /** Rim strength, 0 to 1. */
  rim: number;
  /** 0 paint, 1 metal: metal tints its highlight, takes a sky sheen and shades deeper. */
  metal: number;
  /**
   * 0 to 1: how far a flat face may take the highlight whole. Glass and metal
   * flash face by face; on paint the highlight keeps to rounded parts, so a
   * big flat panel shows its own colour instead of a pale sheet.
   */
  facet: number;
}

type CastUniforms = {
  /** How strong this material's light is (`LIGHT_ROLES`); 1 until a role is set. */
  castLampGain: THREE.IUniform<number>;
  /** 1 when no other light's wide halo may lie on this paint (`LIGHT_SHIELDED`). */
  castShield: THREE.IUniform<number>;
  castGloss: THREE.IUniform<number>;
  castShine: THREE.IUniform<number>;
  castRim: THREE.IUniform<number>;
  castMetal: THREE.IUniform<number>;
  castFacet: THREE.IUniform<number>;
};

/**
 * The cast's light set, shared by every cast material. The fight values are
 * the defaults; `heroLight` swaps in its own while a showcase scene draws,
 * and `Bloom` turns on `castHdr` while it draws the high tier's scene.
 */
export const castLight = {
  castKeyDir: { value: new THREE.Vector3(...CAST_KEY_DIRECTION).normalize() },
  castRimColor: { value: new THREE.Color(0.62, 0.8, 1) },
  castRimGain: { value: 1.4 },
  castShineGain: { value: 1 },
  castHdr: { value: 0 },
  /** 1: the lit band is the family's colour (the game). 0: the builder's number itself (the bolder look). */
  castWash: { value: 1 },
  /** Measurement views for the finish probe; 0 in the game. 1: bands (red lit, green mid, blue shadow). 2: the rim alone. 3: everything in the lit band, as drawn. 4: the lights (white where a part is a light). */
  castView: { value: 0 },
} satisfies Record<string, THREE.IUniform>;

/** The fight's values of the shared light set, to restore after a showcase scene. */
export const FIGHT_LIGHT = Object.freeze({
  keyDir: castLight.castKeyDir.value.clone(),
  rimColor: castLight.castRimColor.value.clone(),
  rimGain: 1.4,
  shineGain: 1,
});

/** Finish values from what a PBR material's builder set: metalness, roughness, opacity. */
export function standardSurface(material: THREE.MeshStandardMaterial): CastSurface {
  const rough = THREE.MathUtils.clamp(material.roughness, 0, 1);
  const metal = THREE.MathUtils.smoothstep(material.metalness, 0.45, 0.75);
  if (material.opacity < 0.96) return { gloss: 0.93, shine: 0.7, rim: 1, metal: 0, facet: 1 };
  return {
    gloss: THREE.MathUtils.lerp(0.975, 0.9, rough),
    shine: Math.min(0.9, Math.max(0.12, THREE.MathUtils.clamp((0.85 - rough) / 0.6, 0, 1) * 0.6 + metal * 0.3)),
    rim: 0.9,
    metal,
    facet: metal,
  };
}

/** Finish values for the toon kinds `presentation.ts` sorts the older materials into. */
export const TOON_SURFACES: Readonly<Record<'matte' | 'satin' | 'metal' | 'energy' | 'glass', CastSurface>> = {
  matte: { gloss: 0.96, shine: 0.12, rim: 0.8, metal: 0, facet: 0 },
  satin: { gloss: 0.93, shine: 0.45, rim: 0.9, metal: 0, facet: 0 },
  metal: { gloss: 0.95, shine: 0.75, rim: 0.9, metal: 1, facet: 1 },
  energy: { gloss: 0.93, shine: 0.45, rim: 0.9, metal: 0, facet: 0 },
  glass: { gloss: 0.93, shine: 0.7, rim: 1, metal: 0, facet: 1 },
};

const finished = new WeakMap<THREE.Material, CastUniforms>();

/** True once `finishCast` has given a material the cast finish. */
export function hasCastFinish(material: THREE.Material): boolean {
  return finished.has(material);
}

/** The cast's uniforms on a finished material, for tests and tools. */
export function castUniformsOf(material: THREE.Material): Readonly<CastUniforms> | undefined {
  return finished.get(material);
}

/**
 * Gives a cast material the finish, or updates its surface. Safe to call
 * again; the shader is patched once and everything after that is uniforms.
 * The material's colour, opacity and emissive stay its builder's.
 */
export function finishCast(material: THREE.MeshStandardMaterial | THREE.MeshToonMaterial, surface: CastSurface): void {
  let uniforms = finished.get(material);
  if (!uniforms) {
    uniforms = {
      castLampGain: { value: 1 }, castShield: { value: 0 },
      castGloss: { value: 0 }, castShine: { value: 0 }, castRim: { value: 0 }, castMetal: { value: 0 }, castFacet: { value: 0 },
    };
    finished.set(material, uniforms);
    const own = uniforms;
    const previousCompile = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey.bind(material);
    const baseKey = previousKey();
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(material, shader, renderer);
      Object.assign(shader.uniforms, castLight, own);
      shader.fragmentShader = castFragment(shader.fragmentShader);
    };
    material.customProgramCacheKey = () => `${baseKey}:cast-finish-v3`;
    material.needsUpdate = true;
  }
  uniforms.castGloss.value = surface.gloss;
  uniforms.castShine.value = surface.shine;
  uniforms.castRim.value = surface.rim;
  uniforms.castMetal.value = surface.metal;
  uniforms.castFacet.value = surface.facet;
}

/**
 * Sets how strong the lights of a dressed model are, by whose model it is
 * (`LIGHT_ROLES`). Works on any finished material, whatever the model is made
 * of: block parts, or one smooth mesh whose emissive colour or map marks its lights.
 */
export function setLightRole(root: THREE.Object3D, role: LightRole): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      const uniforms = finished.get(material);
      if (!uniforms) continue;
      uniforms.castLampGain.value = LIGHT_ROLES[role];
      uniforms.castShield.value = LIGHT_SHIELDED[role] ? 1 : 0;
    }
  });
}

const glsl = (value: number): string => {
  const text = String(value);
  return text.includes('.') || text.includes('e') ? text : `${text}.0`;
};

const deg = (degrees: number): number => (degrees * Math.PI) / 180;
const vec3 = (v: readonly number[]): string => `vec3( ${v.map(glsl).join(', ')} )`;
/** A row-major matrix as GLSL's column-major mat3. */
const mat3 = (rows: readonly (readonly number[])[]): string =>
  `mat3( ${[0, 1, 2].map((column) => vec3(rows.map((row) => row[column]!))).join(', ')} )`;

/** The shared part of the shader: declarations and the tone arithmetic, before `main`. */
export const CAST_PARS = /* glsl */ `
uniform vec3 castKeyDir;
uniform vec3 castRimColor;
uniform float castRimGain;
uniform float castShineGain;
uniform float castHdr;
uniform float castWash;
uniform float castView;
uniform float castGloss;
uniform float castShine;
uniform float castRim;
uniform float castMetal;
uniform float castFacet;
uniform float castLampGain;
uniform float castShield;

vec3 castOklab( vec3 c ) {
  c = max( c, vec3( 0.0 ) );
  float l = pow( 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b, 1.0 / 3.0 );
  float m = pow( 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b, 1.0 / 3.0 );
  float s = pow( 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b, 1.0 / 3.0 );
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s );
}

vec3 castRgb( vec3 lab ) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s );
}

bool castInside( vec3 rgb ) {
  return min( rgb.r, min( rgb.g, rgb.b ) ) >= -1e-4 && max( rgb.r, max( rgb.g, rgb.b ) ) <= 1.0001;
}

/**
 * Linear sRGB of an OKLab colour that fits the screen: a colour outside it
 * keeps its lightness and hue and loses only chroma (found by halving).
 */
vec3 castLinear( vec3 lab ) {
  vec3 rgb = castRgb( lab );
  if ( ! castInside( rgb ) ) {
    float castFits = 0.0;
    float castFails = 1.0;
    for ( int castI = 0; castI < ${GAMUT_STEPS}; castI ++ ) {
      float castTry = 0.5 * ( castFits + castFails );
      if ( castInside( castRgb( vec3( lab.x, lab.yz * castTry ) ) ) ) castFits = castTry; else castFails = castTry;
    }
    rgb = castRgb( vec3( lab.x, lab.yz * castFits ) );
  }
  return clamp( rgb, 0.0, 1.0 );
}

/** Scene-linear light to the screen's linear colour, as the presentation's tone mapping shows it. */
vec3 castDisplay( vec3 x ) {
  x = ${mat3(ACES_IN)} * ( x * ${glsl(PRESENTATION_EXPOSURE / 0.6)} );
  x = ( x * ( x + ${glsl(ACES_FIT.a)} ) - ${glsl(ACES_FIT.b)} ) / ( x * ( ${glsl(ACES_FIT.c)} * x + ${glsl(ACES_FIT.d)} ) + ${glsl(ACES_FIT.e)} );
  return clamp( ${mat3(ACES_OUT)} * x, 0.0, 1.0 );
}

/**
 * The scene-linear light that the tone mapping shows as this screen colour (the
 * inverse of castDisplay). Some vivid screen colours need negative light, which
 * this leaves in; castScene clips it.
 */
vec3 castSceneRaw( vec3 y ) {
  y = clamp( ${mat3(ACES_OUT_INVERSE)} * y, 0.0, 1.0 );
  vec3 qa = y * ${glsl(ACES_FIT.c)} - 1.0;
  vec3 qb = y * ${glsl(ACES_FIT.d)} - ${glsl(ACES_FIT.a)};
  vec3 qc = y * ${glsl(ACES_FIT.e)} + ${glsl(ACES_FIT.b)};
  vec3 v = ( -qb - sqrt( max( qb * qb - 4.0 * qa * qc, 0.0 ) ) ) / ( 2.0 * qa );
  return ${mat3(ACES_IN_INVERSE)} * v * ${glsl(0.6 / PRESENTATION_EXPOSURE)};
}

vec3 castScene( vec3 y ) {
  return max( castSceneRaw( y ), 0.0 );
}

/** Whether a light's OKLab colour shows as itself (no clipping on the way there and back) and stays under LAMP_PEAK. */
bool castLampFits( vec3 lab ) {
  vec3 rgb = castRgb( lab );
  if ( ! castInside( rgb ) ) return false;
  vec3 scene = castSceneRaw( rgb );
  if ( min( scene.r, min( scene.g, scene.b ) ) < -1e-4 ) return false;
  vec3 back = castDisplay( scene );
  return max( abs( back.r - rgb.r ), max( abs( back.g - rgb.g ), abs( back.b - rgb.b ) ) ) < ${glsl(LAMP_ROUND_TRIP)}
    && luminance( scene ) <= ${glsl(LAMP_PEAK * PAINT_CAP)};
}

/**
 * A darker band of a lit colour (OKLab): a warm colour deepens and turns a
 * little toward orange, a white goes pale cool blue, anything else turns a
 * little toward blue-violet (never more than turnMost); lightness and chroma
 * have floors.
 */
vec3 castTone( vec3 lab, float lightness, float chroma, float turn, float chromaFloor,
    float warmLightness, float warmChroma, float warmTurn, float whiteLightness, float whiteChroma ) {
  vec2 cool = vec2( ${glsl(CAST_TONES.coolDirection[0])}, ${glsl(CAST_TONES.coolDirection[1])} );
  float c = length( lab.yz );
  vec2 hue = c > 1e-5 ? lab.yz / c : cool;
  float angle = atan( hue.y, hue.x );
  float weak = 1.0 - smoothstep( ${glsl(CAST_TONES.weakChroma[0])}, ${glsl(CAST_TONES.weakChroma[1])}, c );
  float white = ( 1.0 - smoothstep( ${glsl(CAST_TONES.white[0])}, ${glsl(CAST_TONES.white[1])}, c ) )
    * smoothstep( ${glsl(CAST_TONES.whiteLight[0])}, ${glsl(CAST_TONES.whiteLight[1])}, lab.x );
  float warm = smoothstep( ${glsl(deg(CAST_TONES.warm[0]))}, ${glsl(deg(CAST_TONES.warm[1]))}, angle )
    * ( 1.0 - smoothstep( ${glsl(deg(CAST_TONES.warm[2]))}, ${glsl(deg(CAST_TONES.warm[3]))}, angle ) )
    * smoothstep( ${glsl(CAST_TONES.warmChroma[0])}, ${glsl(CAST_TONES.warmChroma[1])}, c );
  vec2 turned = mix( hue, cool, mix( turn, 1.0, weak ) );
  turned = length( turned ) > 1e-4 ? normalize( turned ) : cool;
  float spin = atan( turned.y, turned.x ) - angle;
  spin -= 6.2831853 * floor( ( spin + 3.1415927 ) / 6.2831853 );
  float most = mix( ${glsl(deg(CAST_TONES.turnMost))}, 3.1415927, weak );
  spin = clamp( spin, -most, most );
  turned = vec2( cos( angle + spin ), sin( angle + spin ) );
  float warmAngle = max( angle - warmTurn, min( angle, ${glsl(deg(CAST_TONES.warmEdge))} ) );
  vec2 direction = normalize( mix( turned, vec2( cos( warmAngle ), sin( warmAngle ) ), warm ) );
  direction = white > 0.5 ? cool : direction;
  float dark = min( 1.0, lab.x / ${glsl(CAST_TONES.floor)} );
  float l = max( lab.x * mix( lightness, warmLightness, warm ), min( lab.x * ${glsl(CAST_TONES.darkKeep)}, ${glsl(CAST_TONES.floor)} ) );
  l = mix( l, max( lab.x * lightness, min( lab.x, whiteLightness ) ), white );
  float strength = mix( max( c * mix( chroma, warmChroma, warm ), chromaFloor * dark ), whiteChroma, white );
  return castLinear( vec3( l, direction * strength ) );
}

/** A hard step with an edge one pixel wide, so bands stay crisp without stair-steps. */
float castStep( float edge, float x ) {
  float w = max( fwidth( x ) * 0.75, 1e-4 );
  return smoothstep( edge - w, edge + w, x );
}
`;

const bandValues = (b: ToneBand): number[] => [b.lightness, b.chroma, b.turn, b.chromaFloor, b.warmLightness, b.warmChroma,
  deg(b.warmTurn), b.whiteLightness, b.whiteChroma];
const band = (b: ToneBand): string => bandValues(b).map(glsl).join(', ');
/** Two bands' values blended by a shader expression (only the values that differ are blended). */
const blend = (a: ToneBand, b: ToneBand, by: string): string => {
  const to = bandValues(b);
  return bandValues(a).map((v, i) => (v === to[i] ? glsl(v) : `mix( ${glsl(v)}, ${glsl(to[i]!)}, ${by} )`)).join(', ');
};

/** Set by the body for the lines after `opaque_fragment`: how strongly this fragment feeds the bloom. */
const GLOW_MASK = 'castGlowMask';

/** The body, run where the material would write its colour: it replaces `outgoingLight`. */
export const CAST_BODY = /* glsl */ `
float ${GLOW_MASK} = 0.0;
{
  vec3 castN = normalize( normal );
  vec3 castV = normalize( vViewPosition );
  vec3 castL = normalize( ( viewMatrix * vec4( castKeyDir, 0.0 ) ).xyz );
  float castNdl = dot( castN, castL );
  vec3 castC = diffuseColor.rgb;

  // The lit colour: the family's (the builder colour as the game's lights always showed it), or the builder's own.
  #ifdef STANDARD
    float castSmooth = 1.0 - roughnessFactor;
    float castMetalness = metalnessFactor;
    vec3 castFamily = min( castC * ( 1.0 - metalnessFactor ) * ${vec3(FAMILY_WASH.diffuse)}
      + mix( vec3( 0.04 ), castC, metalnessFactor )
        * ( ${vec3(FAMILY_WASH.reflect)} + ${glsl(FAMILY_WASH.smooth)} * castSmooth + ${glsl(FAMILY_WASH.smoothSquared)} * castSmooth * castSmooth ),
      vec3( 1.0 ) );
  #else
    float castMetalness = 0.0;
    vec3 castFamily = min( castC * ${vec3(FAMILY_WASH.toon)}, vec3( 1.0 ) );
  #endif
  vec3 castFamilyLab = castOklab( castDisplay( castFamily ) );
  float castFamilyChroma = length( castFamilyLab.yz );
  castFamilyLab.yz *= 1.0
    + ${glsl(FAMILY_WASH.chromaLift - 1)} * smoothstep( ${glsl(FAMILY_WASH.liftFrom[0])}, ${glsl(FAMILY_WASH.liftFrom[1])}, castFamilyChroma )
    + ${glsl(FAMILY_WASH.metalLift)} * smoothstep( ${glsl(FAMILY_WASH.metalFrom[0])}, ${glsl(FAMILY_WASH.metalFrom[1])}, castMetalness )
      * smoothstep( ${glsl(FAMILY_WASH.metalChroma[0])}, ${glsl(FAMILY_WASH.metalChroma[1])}, castFamilyChroma );
  // Lifted as far toward that as light can go: a colour the tone mapping cannot show brighter keeps the family's own.
  vec3 castLifted = castSceneRaw( castLinear( castFamilyLab ) );
  vec3 castReach = mix( vec3( 1.0 ), castFamily / max( castFamily - castLifted, 1e-6 ), vec3( lessThan( castLifted, vec3( 0.0 ) ) ) );
  vec3 castLit = mix( castC, mix( castFamily, castLifted, clamp( min( castReach.r, min( castReach.g, castReach.b ) ), 0.0, 1.0 ) ), castWash );

  // Three bands: core shadow, terminator, lit. The darker bands are made on the colour as the screen shows it
  // (tone mapping bends hue in the dark), then turned back into the light that shows them.
  vec3 castLab = castOklab( castDisplay( castLit ) );
  vec3 castMid = castScene( castTone( castLab, ${band(CAST_TONES.mid)} ) );
  vec3 castCore = castScene( castTone( castLab, ${blend(CAST_TONES.shadow, CAST_TONES.metalShadow, 'castMetal')} ) );
  float castAwake = castStep( ${glsl(CAST_BANDS.shadow)}, castNdl );
  float castLitBand = castStep( ${glsl(CAST_BANDS.lit)}, castNdl );
  vec3 castTone3 = mix( mix( castCore, castMid, castAwake ), castLit, castLitBand );
  vec3 castBands = vec3( castLitBand, castAwake * ( 1.0 - castLitBand ), 1.0 - castAwake );

  // Metal: a broad sky sheen on the faces that reflect the upper half of the world.
  vec3 castR = reflect( -castV, castN );
  float castSky = ( inverseTransformDirection( castR, viewMatrix ) ).y;
  vec3 castSheen = mix( castLit, vec3( 1.0 ), 0.35 );
  castTone3 = mix( castTone3, max( castTone3, castSheen ), castStep( 0.45, castSky ) * castMetal * castAwake * 0.6 );

  // One hard highlight band, warm on paint, the part's own colour on metal.
  vec3 castH = normalize( castL + castV );
  float castCurve = length( fwidth( castN ) ) / max( length( fwidth( vViewPosition ) ), 1e-5 );
  float castRound = max( smoothstep( 0.4, 1.2, castCurve ), castFacet );
  float castSpec = castStep( castGloss, dot( castN, castH ) ) * castAwake * castRound * clamp( castShine * castShineGain, 0.0, 1.0 );
  vec3 castHigh = mix( vec3( ${HIGHLIGHT_WARM.map(glsl).join(', ')} ), mix( castLit, vec3( 1.0 ), 0.45 ), castMetal );
  castTone3 = mix( castTone3, max( castTone3, castHigh ), castSpec );

  // A light rim on the edges turned away from the key, as seen on screen.
  // It reaches RIM_WIDTH in from the silhouette (pixels to the silhouette: how far N·V is from 0 over how fast it
  // falls), at least RIM_MIN_PIXELS. A flat face has no such fall: it takes the rim only once nearly edge on, and
  // sooner on a small fighter.
  float castFacing = clamp( dot( castN, castV ), 0.0, 1.0 );
  float castFresnel = 1.0 - castFacing;
  vec2 castAway = -castL.xy;
  float castSide = dot( castN.xy, castAway ) / max( length( castN.xy ) * length( castAway ), 1e-4 );
  float castPixel = abs( vViewPosition.z ) * length( fwidth( vViewPosition.xy / vViewPosition.z ) ) * 0.7071;
  float castRimWorld = ${glsl(RIM_WIDTH)} / max( castPixel, 1e-6 );
  float castRimPixels = max( ${glsl(RIM_MIN_PIXELS)}, castRimWorld );
  float castEdgeOn = mix( ${glsl(RIM_EDGE)}, ${glsl(RIM_EDGE_ON)}, smoothstep( 1.0, 3.0, castRimWorld ) );
  float castToEdge = castFacing / max( fwidth( castFacing ), 1e-4 );
  float castRimBand = castStep( ${glsl(RIM_EDGE)}, castFresnel ) * castStep( 0.05, castSide )
    * max( 1.0 - smoothstep( castRimPixels - 0.5, castRimPixels + 0.5, castToEdge ), castStep( castEdgeOn, castFresnel ) )
    * clamp( castRim * castRimGain, 0.0, 1.0 );
  vec3 castRimTone = mix( castLit, castRimColor, ${glsl(RIM_MIX)} );
  castTone3 = mix( castTone3, max( castTone3, castRimTone ), castRimBand );

  // Spot lights (the online pedestals) add their colour in the same bands.
  #if NUM_SPOT_LIGHTS > 0
    IncidentLight castSpotLight;
    for ( int castI = 0; castI < NUM_SPOT_LIGHTS; castI ++ ) {
      getSpotLightInfo( spotLights[ castI ], -vViewPosition, castSpotLight );
      float castSpotNdl = dot( castN, castSpotLight.direction );
      castTone3 += castLit * castSpotLight.color * castStep( 0.0, castSpotNdl ) * RECIPROCAL_PI;
    }
  #endif

  // Emissive parts are lights: flat, in a lighter tint of their own colour as the screen shows it (lightness
  // raised in OKLab, hue kept), brighter than any paint up to LAMP_PEAK, never washed to white. A tint is taken
  // only as far as the screen can still show it with LAMP_CHROMA_KEEP of its chroma and the light stays under
  // LAMP_PEAK, so a stronger role is never paler and a vivid blue never turns. On the high tier lights mark
  // themselves as glow sources (the alpha written after opaque_fragment).
  vec3 castE = totalEmissiveRadiance;
  float castRatio = max( castE.r, max( castE.g, castE.b ) ) / max( max( castC.r, max( castC.g, castC.b ) ), 0.05 );
  float castGlow = smoothstep( ${glsl(GLOW_RATIO[0])}, ${glsl(GLOW_RATIO[1])}, castRatio );
  vec3 castLamp = castC + castE;
  castLamp *= ${glsl(LAMP_TOP)} / max( ${glsl(LAMP_TOP)}, max( castLamp.r, max( castLamp.g, castLamp.b ) ) );
  if ( castGlow > 0.0 ) {
    vec3 castLampLab = castOklab( castDisplay( castLamp ) );
    vec2 castLampAb = castLampLab.yz * mix( ${glsl(LAMP_CHROMA_KEEP)}, ${glsl(LAMP_BOSS_CHROMA_KEEP)}, smoothstep( ${glsl(LIGHT_FIGHTER)}, ${glsl(LIGHT_BOSS)}, castLampGain ) );
    float castLampTop = mix( castLampLab.x, 1.0, ${glsl(LAMP_TINT)} * castLampGain );
    float castLampL = castLampLab.x;
    if ( castLampFits( vec3( castLampTop, castLampAb ) ) ) castLampL = castLampTop;
    else {
      float castLampOver = castLampTop;
      for ( int castI = 0; castI < ${LAMP_STEPS}; castI ++ ) {
        float castTry = 0.5 * ( castLampL + castLampOver );
        if ( castLampFits( vec3( castTry, castLampAb ) ) ) castLampL = castTry; else castLampOver = castTry;
      }
    }
    if ( castLampFits( vec3( castLampL, castLampLab.yz ) ) ) castLampAb = castLampLab.yz;
    castLamp = castScene( castLinear( vec3( castLampL, castLampAb ) ) );
    castLamp *= min( 1.0, ${glsl(LAMP_PEAK * PAINT_CAP)} / max( luminance( castLamp ), 1e-4 ) );
  }
  castLamp *= mix( 0.85, 1.0, castAwake );
  ${GLOW_MASK} = castGlow;
  vec3 castPaint = castTone3 + castE;
  castPaint *= ${glsl(PAINT_CAP)} / max( ${glsl(PAINT_CAP)}, luminance( castPaint ) );
  outgoingLight = mix( castPaint, castLamp, castGlow );

  // Measurement views (finish probe only). 3 draws the lit band everywhere as the part draws it (its own
  // emission and the paint cap included), so a shadow can be set against the very same pixel lit.
  if ( castView > 0.5 ) {
    vec3 castLitPaint = castLit + castE;
    castLitPaint *= ${glsl(PAINT_CAP)} / max( ${glsl(PAINT_CAP)}, luminance( castLitPaint ) );
    outgoingLight = castView < 1.5 ? castBands : castView < 2.5 ? vec3( castRimBand ) : castView < 3.5 ? mix( castLitPaint, castLamp, castGlow ) : vec3( castGlow );
    ${GLOW_MASK} = 0.0;
  }
}
`;

/**
 * After `opaque_fragment`, on the high tier only: an opaque cast surface writes into the alpha the share of a
 * light's glow it takes. Paint and ink: `GLOW_ON_PAINT`. A light: 0, which also marks it as a glow source
 * (alpha under `GLOW_ON_PAINT`). Everything else keeps 1 and takes the glow in full; blending only ever
 * raises an alpha, so nothing else reads as a light. The final pass writes alpha 1 to the screen.
 */
export const CAST_GLOW_MASK = /* glsl */ `
#ifdef OPAQUE
  if ( castHdr > 0.5 ) gl_FragColor.a = ${glsl(GLOW_ON_PAINT)} * ( 1.0 - ${GLOW_MASK} * castLampGain ) + ${glsl(SHIELD_MARK)} * castShield * ( 1.0 - ${GLOW_MASK} );
#endif
`;

/** The fragment shader rewrite behind `finishCast`, exposed for tests. */
export function castFragment(fragmentShader: string): string {
  return fragmentShader
    .replace('void main() {', `${CAST_PARS}\nvoid main() {`)
    .replace('#include <opaque_fragment>', `${CAST_BODY}\n#include <opaque_fragment>\n${CAST_GLOW_MASK}`);
}

// ---- The same arithmetic on the CPU, for tests. Colours are linear sRGB, as three keeps them. ----

export type Lab = [number, number, number];

export function toOklab([r, g, b]: readonly number[]): Lab {
  const c = [r!, g!, b!].map((v) => Math.max(0, v));
  const l = Math.cbrt(0.4122214708 * c[0]! + 0.5363325363 * c[1]! + 0.0514459929 * c[2]!);
  const m = Math.cbrt(0.2119034982 * c[0]! + 0.6806995451 * c[1]! + 0.1073969566 * c[2]!);
  const s = Math.cbrt(0.0883024619 * c[0]! + 0.2817188376 * c[1]! + 0.6299787005 * c[2]!);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function rgbOf([L, A, B]: readonly number[]): [number, number, number] {
  const l = (L! + 0.3963377774 * A! + 0.2158037573 * B!) ** 3;
  const m = (L! - 0.1055613458 * A! - 0.0638541728 * B!) ** 3;
  const s = (L! - 0.0894841775 * A! - 1.291485548 * B!) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inside = (rgb: readonly number[]): boolean => Math.min(...rgb) >= -1e-4 && Math.max(...rgb) <= 1.0001;

/** Linear sRGB of an OKLab colour that fits the screen, keeping its lightness and hue (as `castLinear`). */
export function fromOklab([L, A, B]: Lab): [number, number, number] {
  let rgb = rgbOf([L, A, B]);
  if (!inside(rgb)) {
    let fits = 0;
    let fails = 1;
    for (let i = 0; i < GAMUT_STEPS; i++) {
      const half = 0.5 * (fits + fails);
      if (inside(rgbOf([L, A * half, B * half]))) fits = half; else fails = half;
    }
    rgb = rgbOf([L, A * fits, B * fits]);
  }
  return rgb.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number];
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * What a part is made of, for the family's wash: roughness and metalness, or a
 * toon material (no reflection; its `metalness` is its finish kind's metal, 0 or 1).
 */
export interface WashSurface {
  roughness: number;
  metalness: number;
  toon: boolean;
}

/** The surface a material gives the wash (a toon material's metal is read from its finish, when it has one). */
export function washSurfaceOf(material: THREE.MeshStandardMaterial | THREE.MeshToonMaterial): WashSurface {
  return 'roughness' in material
    ? { roughness: material.roughness, metalness: material.metalness, toon: false }
    : { roughness: 1, metalness: castUniformsOf(material)?.castMetal.value ?? 0, toon: true };
}

/** The lit band's colour (linear sRGB) for a builder colour, as the shader makes it. `wash` 1 is the game, 0 the bolder look. */
export function familyLit(color: readonly number[], surface: WashSurface, wash = 1): [number, number, number] {
  const c = [color[0]!, color[1]!, color[2]!];
  let family: number[];
  if (surface.toon) {
    family = c.map((v, i) => Math.min(1, v * FAMILY_WASH.toon[i]!));
  } else {
    const m = surface.metalness;
    const k = 1 - surface.roughness;
    const reflect = FAMILY_WASH.reflect.map((r) => r + FAMILY_WASH.smooth * k + FAMILY_WASH.smoothSquared * k * k);
    family = c.map((v, i) => Math.min(1, v * (1 - m) * FAMILY_WASH.diffuse[i]! + (0.04 + (v - 0.04) * m) * reflect[i]!));
  }
  const lab = toOklab(displayOf(family));
  const chroma = Math.hypot(lab[1], lab[2]);
  const lift = 1 + (FAMILY_WASH.chromaLift - 1) * smoothstep(FAMILY_WASH.liftFrom[0], FAMILY_WASH.liftFrom[1], chroma)
    + FAMILY_WASH.metalLift * smoothstep(FAMILY_WASH.metalFrom[0], FAMILY_WASH.metalFrom[1], surface.toon ? 0 : surface.metalness)
      * smoothstep(FAMILY_WASH.metalChroma[0], FAMILY_WASH.metalChroma[1], chroma);
  const lifted = sceneOf(fromOklab([lab[0], lab[1] * lift, lab[2] * lift]), false);
  const reach = Math.max(0, Math.min(1, ...lifted.map((v, i) => (v < 0 ? family[i]! / Math.max(family[i]! - v, 1e-6) : 1))));
  return c.map((v, i) => v + (family[i]! + (lifted[i]! - family[i]!) * reach - v) * wash) as [number, number, number];
}

/** A darker band of a lit colour (OKLab of the screen colour), as `castTone` makes it: the screen colour, linear. */
export function tone(lab: Lab, band: ToneBand): [number, number, number] {
  const [ca, cb] = CAST_TONES.coolDirection;
  const c = Math.hypot(lab[1], lab[2]);
  const hue = c > 1e-5 ? [lab[1] / c, lab[2] / c] : [ca, cb];
  const angle = Math.atan2(hue[1]!, hue[0]!);
  const weak = 1 - smoothstep(CAST_TONES.weakChroma[0], CAST_TONES.weakChroma[1], c);
  const white = (1 - smoothstep(CAST_TONES.white[0], CAST_TONES.white[1], c)) * smoothstep(CAST_TONES.whiteLight[0], CAST_TONES.whiteLight[1], lab[0]);
  const [w0, w1, w2, w3] = CAST_TONES.warm.map(deg) as [number, number, number, number];
  const warm = smoothstep(w0, w1, angle) * (1 - smoothstep(w2, w3, angle)) * smoothstep(CAST_TONES.warmChroma[0], CAST_TONES.warmChroma[1], c);
  const k = band.turn + (1 - band.turn) * weak;
  let turned = [hue[0]! + (ca - hue[0]!) * k, hue[1]! + (cb - hue[1]!) * k];
  const length = Math.hypot(turned[0]!, turned[1]!);
  turned = length > 1e-4 ? [turned[0]! / length, turned[1]! / length] : [ca, cb];
  let spin = Math.atan2(turned[1]!, turned[0]!) - angle;
  spin -= 2 * Math.PI * Math.floor((spin + Math.PI) / (2 * Math.PI));
  const most = deg(CAST_TONES.turnMost) + (Math.PI - deg(CAST_TONES.turnMost)) * weak;
  spin = Math.max(-most, Math.min(most, spin));
  turned = [Math.cos(angle + spin), Math.sin(angle + spin)];
  const warmAngle = Math.max(angle - deg(band.warmTurn), Math.min(angle, deg(CAST_TONES.warmEdge)));
  let direction = [turned[0]! + (Math.cos(warmAngle) - turned[0]!) * warm, turned[1]! + (Math.sin(warmAngle) - turned[1]!) * warm];
  const dl = Math.hypot(direction[0]!, direction[1]!);
  direction = [direction[0]! / dl, direction[1]! / dl];
  if (white > 0.5) direction = [ca, cb];
  const dark = Math.min(1, lab[0] / CAST_TONES.floor);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  let L = Math.max(lab[0] * mix(band.lightness, band.warmLightness, warm), Math.min(lab[0] * CAST_TONES.darkKeep, CAST_TONES.floor));
  L = mix(L, Math.max(lab[0] * band.lightness, Math.min(lab[0], band.whiteLightness)), white);
  const strength = mix(Math.max(c * mix(band.chroma, band.warmChroma, warm), band.chromaFloor * dark), band.whiteChroma, white);
  return fromOklab([L, direction[0]! * strength, direction[1]! * strength]);
}

const mulRows = (m: readonly (readonly number[])[], v: readonly number[]): number[] => m.map((row) => row[0]! * v[0]! + row[1]! * v[1]! + row[2]! * v[2]!);

/** Scene-linear light to the screen's linear colour, as `castDisplay`. */
export function displayOf(x: readonly number[]): [number, number, number] {
  const { a, b, c, d, e } = ACES_FIT;
  const v = mulRows(ACES_IN, x.map((value) => value * PRESENTATION_EXPOSURE / 0.6)).map((w) => (w * (w + a) - b) / (w * (c * w + d) + e));
  return mulRows(ACES_OUT, v).map((w) => Math.min(1, Math.max(0, w))) as [number, number, number];
}

/** The scene-linear light that shows as a screen colour, as `castScene` (or `castSceneRaw`, unclipped). */
export function sceneOf(y: readonly number[], clip = true): [number, number, number] {
  const { a, b, c, d, e } = ACES_FIT;
  const v = mulRows(ACES_OUT_INVERSE, y).map((w) => Math.min(1, Math.max(0, w))).map((w) => {
    const qa = w * c - 1;
    const qb = w * d - a;
    const qc = w * e + b;
    return (-qb - Math.sqrt(Math.max(qb * qb - 4 * qa * qc, 0))) / (2 * qa);
  });
  return mulRows(ACES_IN_INVERSE, v).map((w) => (clip ? Math.max(0, w) : w) * 0.6 / PRESENTATION_EXPOSURE) as [number, number, number];
}

/** The finish's metal for a surface: as `standardSurface` reads it, or on a toon material its kind's own (0 or 1, carried in `metalness`). */
export function metalOf(surface: WashSurface): number {
  return surface.toon ? Math.min(1, Math.max(0, surface.metalness)) : smoothstep(0.45, 0.75, surface.metalness);
}

/** The three bands a builder colour shades to, as the shader makes them (linear sRGB, scene light). */
export function castTones(color: THREE.Color, surface: WashSurface = { roughness: 1, metalness: 0, toon: false }, wash = 1): {
  lit: [number, number, number]; mid: [number, number, number]; shadow: [number, number, number];
} {
  const lit = familyLit([color.r, color.g, color.b], surface, wash);
  const lab = toOklab(displayOf(lit));
  const metal = metalOf(surface);
  const core = Object.fromEntries(Object.entries(CAST_TONES.shadow).map(([key, value]) => {
    const deep = CAST_TONES.metalShadow[key as keyof ToneBand];
    return [key, value + (deep - value) * metal];
  })) as unknown as ToneBand;
  return {
    lit,
    mid: sceneOf(tone(lab, CAST_TONES.mid)),
    shadow: sceneOf(tone(lab, core)),
  };
}

const luminanceOf = (rgb: readonly number[]): number => 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;

/** As `castLampFits`: the colour shows as itself and stays under `LAMP_PEAK`. */
function lampFits(lab: Lab): boolean {
  const rgb = rgbOf(lab);
  if (!inside(rgb)) return false;
  const scene = sceneOf(rgb, false);
  if (Math.min(...scene) < -1e-4) return false;
  const back = displayOf(scene);
  return Math.max(...back.map((v, i) => Math.abs(v - rgb[i]!))) < LAMP_ROUND_TRIP && luminanceOf(scene) <= LAMP_PEAK * PAINT_CAP;
}

/**
 * A light as the shader draws it, on the CPU for tests: its own colour (builder
 * colour plus emission, brightest channel `LAMP_TOP`) lifted into a lighter
 * tint as far as `LAMP_CHROMA_KEEP` of its chroma still shows as itself under
 * `LAMP_PEAK`, at its whole chroma where that shows too. `gain` is its role's
 * strength. Scene-linear light, lit side.
 */
export function lampOf(color: readonly number[], emissive: readonly number[], gain = 1): [number, number, number] {
  const own = color.map((c, i) => c + emissive[i]!);
  const top = Math.max(LAMP_TOP, ...own);
  const lab = toOklab(displayOf(own.map((c) => c * LAMP_TOP / top)));
  const keep = lampChromaKeep(gain);
  let ab: [number, number] = [lab[1] * keep, lab[2] * keep];
  const highest = lab[0] + (1 - lab[0]) * LAMP_TINT * gain;
  let lightness = lab[0];
  if (lampFits([highest, ab[0], ab[1]])) lightness = highest;
  else {
    let over = highest;
    for (let i = 0; i < LAMP_STEPS; i++) {
      const half = 0.5 * (lightness + over);
      if (lampFits([half, ab[0], ab[1]])) lightness = half; else over = half;
    }
  }
  if (lampFits([lightness, lab[1], lab[2]])) ab = [lab[1], lab[2]];
  const scene = sceneOf(fromOklab([lightness, ab[0], ab[1]]));
  const scale = Math.min(1, LAMP_PEAK * PAINT_CAP / Math.max(luminanceOf(scene), 1e-4));
  return scene.map((c) => c * scale) as [number, number, number];
}

/** OKLab lightness, chroma and hue (degrees) of a linear sRGB colour. */
export function lightnessChroma(rgb: readonly number[]): { lightness: number; chroma: number; hue: number } {
  const [L, A, B] = toOklab(rgb);
  return { lightness: L, chroma: Math.hypot(A, B), hue: (Math.atan2(B, A) * 180) / Math.PI };
}
