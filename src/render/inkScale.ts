/**
 * The inked look (warnings and fight effects) keeps its lines a fixed width in
 * screen pixels: widths are written for 1080 rows and scaled by the rows the
 * picture is drawn at, held between two thirds and double so a phone's lines
 * never vanish and a 4K screen's never turn into slabs.
 */
import * as THREE from 'three';

export const INK_ROWS = 1080;
export const INK_SCALE_MIN = 0.67;
export const INK_SCALE_MAX = 2;

const bufferSize = new THREE.Vector2();

/** The scale for a picture `rows` tall. */
export function inkScaleForRows(rows: number): number {
  return Math.min(INK_SCALE_MAX, Math.max(INK_SCALE_MIN, rows / INK_ROWS));
}

/** The scale for whatever the renderer is drawing into right now. */
export function inkScale(renderer: THREE.WebGLRenderer): number {
  const target = renderer.getRenderTarget();
  return inkScaleForRows(target ? target.height : renderer.getDrawingBufferSize(bufferSize).y);
}
