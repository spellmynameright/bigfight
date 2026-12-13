import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Rig } from '../rigs/FighterRig';

// Fitted in each joint's bind space. Keep the cuff separate so the hand can
// reach forward without forcing the elbow out past the shoulder.
type Ball = readonly [y: number, z: number, radius: number];
type Fit = readonly [head: Ball, chest: Ball, glove: Ball, cuff: Ball];
const fits: Record<string, Fit> = {
  volt: [[.11,.04,.49],[.68,0,.54],[-.61,.11,.3],[-.31,.02,.3]],
  kaze: [[.04,0,.39],[.55,0,.36],[-.54,.03,.15],[-.27,.02,.23]],
  grim: [[-.06,.1,.78],[1.32,0,.9],[-.42,.16,.48],[-.23,.15,.45]],
  ace: [[.04,.01,.36],[.48,0,.42],[-.44,.08,.29],[-.14,.02,.26]],
  blaze: [[.01,.03,.4],[.49,0,.49],[-.56,.03,.34],[-.25,.06,.29]],
  nova: [[.02,0,.36],[.47,0,.42],[-.44,.08,.29],[-.14,.02,.26]],
  shade: [[.04,0,.39],[.48,0,.45],[-.48,.08,.24],[-.13,.07,.27]],
  titan: [[.07,0,.41],[.82,0,.68],[-.68,.12,.39],[-.29,.15,.5]],
  comet: [[0,.04,.67],[1.32,0,.56],[-.39,.14,.38],[-.24,.14,.37]],
  rex: [[0,.14,.49],[.4,0,.52],[-.43,.15,.31],[-.18,.05,.24]],
  frost: [[0,.04,.75],[1.32,0,.87],[-.4,.17,.43],[-.21,.16,.41]],
  miniDragon: [[0,.12,.69],[1.08,0,.6],[-.2,.16,.23],[-.1,.04,.15]],
};

const inverse = new Matrix4(), relative = new Matrix4();
const face = new Vector3(), body = new Vector3(), palm = new Vector3(), cuff = new Vector3();
const upper = new Vector3(), lower = new Vector3();
const axis = new Vector3(), out = new Vector3(), point = new Vector3();
const rotation = new Quaternion();

// Run on the final interpolated pose, inside the renderer's save/restore.
// Swing the intact arm out along a single arc, keeping the wrist and grip
// attached. Searching this arc avoids flipping sides when a fist crosses
// the centre of the head. Clear poses pass through without any rotation.
export function clearIntroArms(id: string, rig: Rig, headMargin = 0) {
  const fit = fits[id];
  if (!fit) return;
  const [head, chest, glove, sleeve] = fit;
  const j = rig.joints;
  j.torso.updateWorldMatrix(true, false);
  inverse.copy(j.torso.matrixWorld).invert();
  j.head.updateWorldMatrix(true, false);
  relative.multiplyMatrices(inverse, j.head.matrixWorld);
  face.set(0, head[0], head[1]).applyMatrix4(relative);
  const radius = (head[2] + headMargin) * relative.getMaxScaleOnAxis();
  body.set(0, chest[0], chest[1]);
  for (const side of [-1, 1]) {
    const arm = side < 0 ? j.armL : j.armR;
    const fore = side < 0 ? j.foreArmL : j.foreArmR;
    if (arm.parent !== j.torso) continue;
    // A fully folded elbow can put the palm inside its own shoulder.
    // Limit that bend before trying to steer the entire arm.
    upper.copy(fore.position);
    lower.set(0, glove[0], glove[1]).applyQuaternion(fore.quaternion);
    const limit = id === 'comet' ? 1.38 : 1.83;
    if (upper.angleTo(lower) > limit) {
      // The cast bends toward local +Z around the elbow's -X hinge. At a
      // full fold the shortest arc reverses and sends the fist behind the
      // elbow. Keep the forward bend even when the two bones are parallel.
      axis.crossVectors(upper, lower).normalize();
      if (axis.x >= 0) axis.set(-1, 0, 0);
      point.copy(upper).normalize().applyAxisAngle(axis, limit);
      fore.quaternion.premultiply(rotation.setFromUnitVectors(lower.normalize(), point));
    }
    fore.updateWorldMatrix(true, false);
    relative.multiplyMatrices(inverse, fore.matrixWorld);
    const scale = relative.getMaxScaleOnAxis();
    palm.set(0, glove[0], glove[1]).applyMatrix4(relative).sub(arm.position);
    cuff.set(0, sleeve[0], sleeve[1]).applyMatrix4(relative).sub(arm.position);
    function outside(offset: Vector3, r: number) {
      point.copy(offset).applyQuaternion(rotation).add(arm.position);
      return point.distanceToSquared(face) >= (radius + r * scale) ** 2
        && point.distanceToSquared(body) >= (chest[2] + r * scale) ** 2;
    }
    function clear(angle: number) {
      rotation.setFromAxisAngle(axis, angle);
      return outside(palm, glove[2]) && outside(cuff, sleeve[2]);
    }
    rotation.identity();
    if (outside(palm, glove[2]) && outside(cuff, sleeve[2])) continue;
    out.set(side, 0, .25).normalize();
    point.addVectors(palm, cuff);
    axis.crossVectors(point, out).normalize();
    const step = point.angleTo(out) / 12;
    let high = step;
    for (let i = 1; i < 12 && !clear(high); i++) high += step;
    let low = high - step;
    for (let i = 0; i < 9; i++) {
      const mid = (low + high) / 2;
      if (clear(mid)) high = mid;
      else low = mid;
    }
    arm.quaternion.premultiply(rotation.setFromAxisAngle(axis, high));
  }
}
