import * as THREE from 'three';

/**
 * How a menu fighter's body follows the pose it is given: every joint is
 * pulled toward its place by a critically damped spring, so it gathers speed,
 * arrives without overshooting, and keeps its speed when the pose it follows
 * jumps (a dance's next key pose, a new move, a change of look). A plain
 * blend toward the pose would set off at full speed on the frame a pose
 * changes, and stop dead if the pose changed back.
 */

/** How quickly a joint closes on its place, per second: it is there in about a fifth of a second. */
export const FOLLOW_RATE = 20;

interface JointState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  /** Speeds: of the place and size per second, and of the turn as a rotation vector per second. */
  move: THREE.Vector3;
  turn: THREE.Vector3;
  grow: THREE.Vector3;
}

const target = new THREE.Quaternion();
const inverse = new THREE.Quaternion();
const error = new THREE.Quaternion();
const errorVector = new THREE.Vector3();
const scratch = new THREE.Vector3();

/** A rotation as a rotation vector: its axis times its angle, the short way round. */
function rotationVector(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  const sign = q.w < 0 ? -1 : 1;
  const w = Math.min(1, q.w * sign);
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  const angle = 2 * Math.acos(w);
  const k = s < 1e-6 ? 2 : angle / s;
  return out.set(q.x * sign * k, q.y * sign * k, q.z * sign * k);
}

function fromRotationVector(v: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const angle = v.length();
  if (angle < 1e-9) return out.set(0, 0, 0, 1);
  return out.setFromAxisAngle(scratch.copy(v).divideScalar(angle), angle);
}

/**
 * One step of a critically damped spring toward `goal`, exact for any step
 * length: the offset `x` from the goal and its speed `v` are updated in place.
 */
function spring(x: THREE.Vector3, v: THREE.Vector3, dt: number, rate: number): void {
  const decay = Math.exp(-rate * dt);
  // x' = (x + (v + rate x) dt) e^(-rate dt);  v' = (v - rate (v + rate x) dt) e^(-rate dt)
  const ax = v.x + rate * x.x;
  const ay = v.y + rate * x.y;
  const az = v.z + rate * x.z;
  x.set((x.x + ax * dt) * decay, (x.y + ay * dt) * decay, (x.z + az * dt) * decay);
  v.set((v.x - rate * ax * dt) * decay, (v.y - rate * ay * dt) * decay, (v.z - rate * az * dt) * decay);
}

/** Every joint of one rig and where it is drawn, following the pose the rig is given. */
export class PoseFollow {
  private readonly joints = new Map<THREE.Object3D, JointState>();

  /**
   * The joints worth following: every node of the body under `root` that is
   * not a drawn part and not inside what the fighter holds (those never move
   * against the hand). `root` itself is placed by the stage.
   */
  static jointsOf(root: THREE.Object3D, holding: THREE.Object3D | null): THREE.Object3D[] {
    const found: THREE.Object3D[] = [];
    const walk = (node: THREE.Object3D) => {
      for (const child of node.children) {
        if (child instanceof THREE.Mesh || child === holding) continue;
        found.push(child);
        walk(child);
      }
    };
    walk(root);
    return found;
  }

  /**
   * The rig's nodes now hold the pose to follow. Moves each joint `dt`
   * seconds along its spring toward that pose and leaves it where it is
   * drawn. `jump` puts every joint on its pose at rest.
   */
  follow(joints: readonly THREE.Object3D[], dt: number, jump: boolean): void {
    for (const node of joints) {
      let state = this.joints.get(node);
      if (!state || jump) {
        state = state ?? {
          position: new THREE.Vector3(),
          quaternion: new THREE.Quaternion(),
          scale: new THREE.Vector3(),
          move: new THREE.Vector3(),
          turn: new THREE.Vector3(),
          grow: new THREE.Vector3(),
        };
        state.position.copy(node.position);
        state.quaternion.copy(node.quaternion);
        state.scale.copy(node.scale);
        state.move.set(0, 0, 0);
        state.turn.set(0, 0, 0);
        state.grow.set(0, 0, 0);
        this.joints.set(node, state);
        continue;
      }
      if (dt > 0) {
        errorVector.copy(state.position).sub(node.position);
        spring(errorVector, state.move, dt, FOLLOW_RATE);
        state.position.copy(node.position).add(errorVector);

        errorVector.copy(state.scale).sub(node.scale);
        spring(errorVector, state.grow, dt, FOLLOW_RATE);
        state.scale.copy(node.scale).add(errorVector);

        target.copy(node.quaternion);
        error.copy(state.quaternion).multiply(inverse.copy(target).invert());
        rotationVector(error, errorVector);
        spring(errorVector, state.turn, dt, FOLLOW_RATE);
        state.quaternion.copy(fromRotationVector(errorVector, error).multiply(target)).normalize();
      }
      node.position.copy(state.position);
      node.quaternion.copy(state.quaternion);
      node.scale.copy(state.scale);
    }
  }

  /** Puts `node` back where it is drawn (after something set it straight to its pose). */
  redraw(node: THREE.Object3D): void {
    const state = this.joints.get(node);
    if (!state) return;
    node.position.copy(state.position);
    node.quaternion.copy(state.quaternion);
    node.scale.copy(state.scale);
  }

  /**
   * Takes over another rig's joints as they are drawn and moving, matched by
   * their path from the rig's root: the same body in other clothes carries
   * on without a jump. Joints with no match start at rest on their pose.
   */
  carryFrom(other: PoseFollow, mine: readonly THREE.Object3D[], theirs: readonly THREE.Object3D[], myRoot: THREE.Object3D, theirRoot: THREE.Object3D): void {
    const byPath = new Map<string, THREE.Object3D>();
    for (const node of theirs) byPath.set(pathOf(node, theirRoot), node);
    for (const node of mine) {
      const match = byPath.get(pathOf(node, myRoot));
      const state = match ? other.joints.get(match) : undefined;
      if (!state) continue;
      this.joints.set(node, {
        position: state.position.clone(),
        quaternion: state.quaternion.clone(),
        scale: state.scale.clone(),
        move: state.move.clone(),
        turn: state.turn.clone(),
        grow: state.grow.clone(),
      });
    }
  }

}

/**
 * The same spring for one number (a lift or a turn of the whole body): the
 * value drawn and its speed, `dt` seconds on toward `goal`.
 */
export function springNumber(value: number, speed: number, goal: number, dt: number): [number, number] {
  scratchOffset.set(value - goal, 0, 0);
  scratchSpeed.set(speed, 0, 0);
  spring(scratchOffset, scratchSpeed, dt, FOLLOW_RATE);
  return [goal + scratchOffset.x, scratchSpeed.x];
}
const scratchOffset = new THREE.Vector3();
const scratchSpeed = new THREE.Vector3();

/** A node's place in its rig: the names down from the root, each with its count among same-named siblings. */
function pathOf(node: THREE.Object3D, root: THREE.Object3D): string {
  const parts: string[] = [];
  for (let at: THREE.Object3D | null = node; at && at !== root; at = at.parent) {
    const parent: THREE.Object3D | null = at.parent;
    const name = at.name || at.type;
    let nth = 0;
    if (parent) {
      for (const sibling of parent.children) {
        if (sibling === at) break;
        if ((sibling.name || sibling.type) === name) nth += 1;
      }
    }
    parts.push(nth ? `${name}:${nth}` : name);
  }
  return parts.reverse().join('/');
}
