import { clearIntroArms } from './introClearance';
import * as THREE from 'three';
import type { Rig } from '../rigs/FighterRig';

const ease = THREE.MathUtils.smoothstep;
const beat = (t: number, start: number, peak: number, release: number, end: number) =>
  ease(t, start, peak) - ease(t, release, end);

// The broad snout curves away in both directions. Sample the upper muzzle and
// the jaw underneath it so the corners stay on the cheek even in profile.
function snout(x: number, y: number) {
  const upper = 1 - (x / .51) ** 2 - ((y + .16) / .29) ** 2;
  const lower = 1 - (x / .46) ** 2 - ((y + .35) / .1) ** 2;
  return Math.max(.4 + .48 * Math.sqrt(Math.max(0, upper)), .44 + .33 * Math.sqrt(Math.max(0, lower)));
}

class Smile {
  private readonly layers: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];

  constructor(parent: THREE.Object3D, private readonly dragon: boolean) {
    for (const color of [0x371537, 0xff7185, 0xfff6d9]) {
      if (!dragon && color === 0xfff6d9) break;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 32, 8),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      mesh.userData.noOutline = true;
      mesh.frustumCulled = false;
      mesh.visible = false;
      parent.add(mesh);
      this.layers.push(mesh);
    }
  }

  draw(grin: number, open: number, visible: boolean) {
    const width = this.dragon ? .074 + .313 * grin : .054 + .058 * grin;
    const depth = this.dragon ? .028 + .135 * open : .022 + .099 * open;
    for (const [index, mesh] of this.layers.entries()) {
      const tongue = index === 1, teeth = index === 2;
      mesh.visible = visible && (!tongue || open > .17) && (!teeth || grin > .56);
      if (!mesh.visible) continue;
      const points = mesh.geometry.attributes.position!;
      for (let i = 0; i <= 32; i++) {
        const v = (i - 16) / 16;
        const u = v * (tongue ? .57 : teeth ? .81 : 1);
        const x = width * u;
        const round = Math.sqrt(1 - u * u);
        const top = this.dragon ? -.225 + .072 * grin * u * u - .017 * grin * u : 1.215 + .018 * grin * u * u;
        const bottom = top - depth * round * (1 - .41 * grin * u * u);
        const start = tongue ? bottom + depth * .09 : teeth ? top - depth * .08 : top;
        const finish = tongue ? start + depth * .37 * (1 - v * v)
          : teeth ? start - depth * .18 * (1 - v ** 4) : bottom;
        for (let j = 0; j <= 8; j++) {
          const y = start + j / 8 * (finish - start);
          points.setXYZ(j * 33 + i, x, y, (this.dragon ? snout(x, y) + .012 : .409) + index * .004);
        }
      }
      points.needsUpdate = true;
    }
  }

  hide() {
    for (const mesh of this.layers) mesh.visible = false;
  }

  dispose() {
    for (const mesh of this.layers) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

// Pitch down, turn, tip to the side, eyes wide (+) or narrowed (-).
type Cue = [seconds: number, pitch: number, yaw: number, tilt: number, eyes: number];
const looks: Record<string, Cue[]> = {
  shade: [
    [1.98,.2,0,0,-.35], [2.48,-.13,.22,-.13,.1], [3.18,-.08,.16,0,0],
    [3.35,-.12,.21,.05,.1], [3.57,-.04,.33,.17,.53], [3.79,.03,-.44,-.08,.22],
    [4.12,.07,-.15,-.09,-.44], [4.39,.1,.12,-.12,-.25], [4.91,-.08,-.21,.1,-.49],
    [5,.08,-.16,.04,-.21], [5.28,-.07,.21,-.08,.14], [5.59,.23,.11,0,-.79],
    [5.78,.18,.11,0,-.74], [6.06,-.08,.08,.11,.01], [6.35,0,0,0,-.43], [7,0,0,0,0],
    [8.38,.1,0,0,0], [8.68,.11,-.37,.08,.06], [9.1,.08,-.35,.07,0],
    [9.36,-.07,-.77,-.11,.44], [9.63,.04,-.71,.05,-.18], [9.89,-.09,.17,0,-.4],
  ],
  miniDragon: [
    [1,.08,0,.11,-.4], [1.32,-.04,.17,-.17,.23], [1.69,.12,.12,-.24,.13],
    [1.96,.08,.32,.12,.21], [2.24,.18,.26,0,-.32], [2.69,.21,.18,-.15,.29],
    [3.26,.33,.2,0,-.84], [3.91,.1,0,0,.2], [4.35,.16,0,0,.11], [4.59,.09,0,0,-.78], [4.96,0,-.27,.17,.22],
    [5.32,0,0,0,-.29], [6.76,0,0,0,-.3], [7.28,0,0,0,.27], [8.13,.21,.14,0,.08],
    [9.09,.21,-.32,.13,0], [9.47,.15,-.29,.26,-.17], [9.88,-.06,-.19,.12,.06],
    [10,0,0,0,0], [10.54,.19,-.27,-.14,.12], [10.93,-.26,-.13,-.16,-.34],
    [11.12,-.56,.06,-.12,-.86], [11.34,.33,.05,.11,-.9], [11.61,-.21,.09,.07,.24],
    [12.21,-.29,.42,-.15,.08], [12.66,.17,-.29,.2,-.46], [12.95,-.03,-.21,.08,0],
  ],
  ghostBuddy: [[1.5,0,0,0,.23],[2.92,0,0,0,-.5],[3.41,0,0,0,.36],[4.32,0,0,0,.08],[7.57,0,0,0,-.34],[8.88,0,0,0,.17]],
  zapDrone: [[.6,0,0,0,-.68],[1.21,0,0,0,.21],[2.3,0,0,0,-.2],[4.1,0,0,0,.26],[6.6,0,0,0,-.38],[8.2,0,0,0,.27]],
  // Count three taps, then look back toward the miners.
  grim: [[1.73,.06,0,0,0],[2,.04,-.18,-.24,.18],[2.45,.1,-.26,-.32,.06],[2.88,.09,-.13,-.35,-.17],[3.41,-.21,.08,.07,.28],[4.2,0,0,0,-.26],[7,0,0,0,0],[8.48,.14,.29,.11,.15],[9.23,-.13,.04,-.09,-.11]],
  volt: [[2.3,0,0,0,0],[2.86,.31,-.19,.13,-.36],[3.74,.19,.18,-.19,-.62],[3.75,0,0,0,0],[4.31,-.14,.12,0,.27],[5.1,0,0,0,-.21],[7.6,0,0,0,-.57],[8.4,.08,.04,.09,.25],[9.4,-.1,-.28,-.09,.12]],
  kaze: [[.82,.28,.12,-.11,.1],[1.99,-.05,.35,.12,.17],[2.37,-.32,-.18,.18,.35],[3.84,0,0,0,-.29],[5.16,-.15,.12,-.14,0],[5.78,.13,-.26,.09,-.45],[6.58,0,0,0,-.15],[9.19,-.21,.21,.17,.16]],
  ace: [[1.48,-.11,.26,.17,.26],[1.94,.14,-.3,-.08,-.26],[2.81,0,0,0,0],[7.89,0,0,0,-.16],[8.47,.31,-.21,.17,.1],[9.09,-.06,-.26,-.17,.04],[9.42,.15,-.18,-.21,-.08],[9.87,-.04,-.19,-.1,0]],
  blaze: [[0,.19,.08,.14,.02],[.75,.26,.17,.2,-.21],[1.45,.08,-.16,-.08,.24],[2.13,-.08,.12,0,0],[5.8,0,0,0,-.25],[7.23,-.22,.21,-.17,.1],[8.75,-.11,-.33,.21,.12],[9.44,.08,-.12,.12,-.13]],
  nova: [[.32,-.07,-.31,.1,0],[1.01,-.15,.03,-.1,0],[1.74,-.22,.39,-.15,.11],[2.34,-.16,.24,.27,.28],[3.58,0,0,0,-.21],[6.43,-.18,.12,.08,0],[8.13,-.29,-.31,.19,.14],[9.78,.04,-.14,-.09,.04]],
  titan: [[1.23,0,0,0,0],[1.63,.19,.34,0,.16],[1.91,.19,-.37,0,.12],[2.46,-.17,0,0,-.26],[4.5,0,0,0,0],[6.07,.16,.21,.06,-.4],[7.58,.32,-.27,0,-.13],[8.62,.12,.24,0,.26],[9.33,-.18,.03,.04,0]],
  comet: [[2.98,0,0,0,0],[3.35,.31,.13,-.12,-.14],[3.82,-.29,.23,.17,.27],[4.18,-.15,-.18,-.21,.1],[5,0,0,0,-.24],[7.23,0,0,0,0],[8.7,-.14,.22,.27,.2],[9.42,.07,-.31,-.14,0]],
  rex: [[.64,.29,.21,.18,.13],[1.22,.19,-.19,-.17,.24],[2.76,0,0,0,-.22],[7.81,0,0,0,0],[8.38,.19,.14,-.17,.24],[8.68,-.12,-.12,.21,.26],[9.14,.23,.19,-.23,0],[9.59,.11,.14,-.16,-.26]],
  frost: [[2.39,0,0,0,0],[2.86,.16,.19,.13,.08],[3.41,.25,-.21,-.18,.26],[3.94,-.16,.13,.08,-.27],[4.52,0,0,0,0],[7.85,.21,.15,-.18,.11],[8.86,.16,-.21,.12,-.14],[9.49,-.05,.02,.13,0]],
};

const guard: Cue[] = [
  [0,.12,0,0,-.25], [1.32,0,0,0,-.47], [1.51,-.15,-.63,.13,.26],
  [1.73,.06,-1.18,.18,.03], [1.88,.16,-.21,-.11,-.45], [2.17,0,0,0,-.2],
  [3.41,0,0,0,-.35], [3.83,.21,.18,-.08,-.17], [4.2,.08,.58,.12,.05],
  [4.68,-.11,.74,.05,.21], [5,.06,.54,-.04,0],
];

// An actor's last beat on the title card starts after the entrance combo.
const signatures: Record<string, Cue> = {
  shade: [.66,.32,-.49,-.17,-.54], ace: [.31,.21,-.29,-.21,-.1],
  nova: [.72,-.28,.33,-.19,.25], kaze: [.36,-.19,-.32,.15,-.33],
  titan: [.52,.27,.34,0,-.22], grim: [.7,-.24,.19,.17,-.23],
  comet: [.47,.07,-.28,.26,.18], blaze: [.54,-.11,-.23,-.22,.07],
  frost: [.32,.12,-.21,.2,-.13], volt: [.52,-.22,.31,.09,.35],
  rex: [.6,.22,-.21,-.24,.13],
};

function sample(keys: Cue[], t: number, out: Cue) {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1]![0] < t) i++;
  const a = keys[i]!, b = keys[i + 1] ?? a;
  const p = a === b ? 0 : ease(t, a[0], b[0]);
  for (let k = 1; k < 5; k++) out[k] = THREE.MathUtils.lerp(a[k]!, b[k]!, p);
}

// Only hold the acting pose for the draw. Neither the simulation nor the next
// frame's follow-through should inherit a second copy of a turn or a blink.
export class IntroActing {
  private readonly face = [0,0,0,0,0] as Cue;
  private readonly eyes: THREE.Object3D[] = [];
  private readonly brows: THREE.Object3D[] = [];
  private readonly smile?: Smile;
  private readonly lamps: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = [];
  private readonly light?: THREE.MeshBasicMaterial;
  private readonly mouth?: THREE.Object3D;
  private readonly boots: { node: THREE.Object3D; bounds: THREE.Box3; sole: THREE.Vector3 }[] = [];
  private readonly parts;
  private readonly palm = new THREE.Vector3();
  private readonly sword?: THREE.Object3D;

  constructor(private readonly id: string, private readonly rig: Rig, private readonly comboEnd = 0,
    private readonly landing?: { camera: THREE.Camera; host: HTMLElement }) {
    const { head, torso, armL, armR, foreArmL, foreArmR } = rig.joints;
    rig.root.traverse(node => {
      if (/^eye-(left|right|\d+)$/.test(node.name) || node.userData.eye) this.eyes.push(node);
      if (/^brow[LR](-\d+)?$/.test(node.name)) this.brows.push(node);
    });
    if (signatures[id] && id !== 'nova') {
      for (const [long, short] of [['left', 'L'], ['right', 'R']] as const) {
        const node = rig.root.getObjectByName('ankle-' + long)
          ?? rig.root.getObjectByName('ankle' + short)
          ?? rig.root.getObjectByName('relic.ankle.' + short + '.0');
        if (node) this.boots.push({ node, bounds: new THREE.Box3(), sole: new THREE.Vector3() });
      }
      if (this.boots.length === 2 && landing) landing.host.dataset.planted = '';
    }
    if (id === 'shade') {
      this.light = new THREE.MeshBasicMaterial();
      for (const eye of this.eyes) for (const part of eye.children) {
        if (part instanceof THREE.Mesh && part.userData.noOutline) this.lamps.push({ mesh: part, material: part.material });
      }
    }
    this.mouth = rig.root.getObjectByName('wisp-smile') ?? rig.root.getObjectByName('mouth-0') ?? rig.root.getObjectByName('mouth');
    if (id === 'miniDragon') this.smile = new Smile(head, true);
    if (id === 'ghostBuddy') this.smile = new Smile(torso, false);
    this.sword = rig.root.getObjectByName('relic-kaze-sword');
    const nodes = [rig.joints.hips, rig.joints.legL, rig.joints.legR, head, torso, armL, armR, foreArmL, foreArmR, ...this.eyes, ...this.brows];
    if (this.sword) nodes.push(this.sword);
    if (this.boots.length) nodes.push(rig.root);
    if (this.mouth) nodes.push(this.mouth);
    this.parts = nodes.map(node => ({
      node, scale: node.scale.clone(), position: node.position.clone(), turn: node.quaternion.clone(),
    }));
  }

  // On the reward card, the entrance track supplies any jump height.
  // Take out the lift of the supporting boot after all pose blending. Keep
  // the other foot free to step, and restore the root with the acting pose.
  private plantBoots() {
    const { root } = this.rig;
    let low = Infinity;
    for (const { node, bounds } of this.boots) {
      node.updateWorldMatrix(true, false);
      low = Math.min(low, bounds.setFromObject(node, true).min.y);
    }
    if (!Number.isFinite(low)) return;
    // MenuStage only scales and translates the fighter holder.
    const parent = root.parent?.matrixWorld.elements;
    const floor = parent?.[13] ?? 0;
    root.position.y -= (low - floor) / (parent?.[5] || 1);
    if (!this.landing) return;
    const { camera, host } = this.landing;
    for (const [i, { sole, bounds }] of this.boots.entries()) {
      const weight = 1 - ease(bounds.min.y - low, .01, .14);
      bounds.getCenter(sole).setY(floor).project(camera);
      host.style.setProperty('--foot-' + i, `${(50 + sole.x * 50).toFixed(2)}% ${(50 - sole.y * 50).toFixed(2)}%`);
      host.style.setProperty('--weight-' + i, weight.toFixed(2));
    }
  }

  // Sample inside draw, after the shoulder, elbow and clearance pass.
  handPoint(camera: THREE.Camera): THREE.Vector3 {
    const arm = this.rig.joints.foreArmL;
    arm.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    if (this.id === 'ace') this.palm.set(0, -.44, .08);
    else this.palm.set(0, -.71, .11);
    return this.palm.applyMatrix4(arm.matrixWorld).project(camera);
  }

  draw(t: number, render: () => void, duel = false) {
    const { id, face, rig: { joints: j }, mouth } = this;
    const showing = mouth?.visible;
    const keys = duel ? guard : looks[id];
    if (!keys) return render();
    for (const { node, scale, position, turn } of this.parts) {
      scale.copy(node.scale);
      position.copy(node.position);
      turn.copy(node.quaternion);
    }
    try {
      sample(keys, t, face);
      const title = signatures[id];
      let flourish = 0;
      if (title && !duel && t >= 9.75) {
        const end = 1 - ease(t, 9.75, 10);
        const at = 10 + this.comboEnd + title[0];
        flourish = beat(t, at - .31, at, at + .34, at + 1.04);
        for (let k = 1; k < 5; k++) face[k] = face[k]! * end + title[k]! * flourish;
      }
      const [,pitch,yaw,tilt,wide] = face;
      const buddy = id === 'zapDrone' || id === 'ghostBuddy';
      const head = buddy ? j.torso : j.head;
      head.rotateY(yaw);
      head.rotateX(pitch);
      head.rotateZ(tilt);
      if (this.boots.length && !duel && t >= 10) this.plantBoots();
      let wink = 0;
      if (id === 'shade') {
        const cross = duel ? beat(t, 1.42, 1.67, 1.71, 1.94) : 0;
        const sweep = duel ? beat(t, 3.82, 4.38, 4.58, 5.05) : flourish;
        j.torso.rotateY(-.4 * cross + (duel ? .52 : -.39) * sweep);
        if (duel) j.hips.rotateY(.62 * sweep);
        j.armR.rotateX(.28 * cross + .21 * sweep);
        j.armR.rotateZ(.43 * cross + .55 * sweep);
        j.foreArmR.rotateX(-.16 * sweep);
        j.armL.rotateZ(-.65 * sweep);
        j.foreArmL.rotateX(.49 * cross);
        // Compress around the hips, carry the rotation through the apex,
        // then open the legs as he vanishes into the petals.
        if (!duel && t > 6.75 && t < 7.18) {
          const tuck = beat(t, 6.75, 6.86, 7, 7.16);
          j.hips.rotateX(2 * Math.PI * ease(t, 6.75, 7.15));
          j.legR.rotateX(-1.73 * tuck);
          j.legL.rotateX(-.43 * tuck);
          j.armR.rotateX(.92 * tuck);
          j.armL.rotateX(-.64 * tuck);
        }
        const flash = duel ? beat(t, 1.35, 1.56, 1.84, 2.51) + beat(t, 3, 3.26, 3.53, 4.31)
          : beat(t, 3.48, 3.74, 4.48, 4.94) + flourish;
        this.light!.color.setHex(0xff71d9).lerp(white, flash);
        for (const lamp of this.lamps) lamp.mesh.material = this.light!;
      } else if (id === 'miniDragon') {
        const pride = ease(t, 7.04, 7.76);
        const gasp = beat(t, 1.09, 1.28, 1.43, 1.73) + beat(t, 2.18, 2.53, 3.96, 4.42);
        const tickle = beat(t, 10.38, 10.75, 11.93, 12.45);
        const grin = (.64 - .57 * gasp + .36 * pride) * (1 - tickle);
        const puff = beat(t, 4.39, 4.54, 4.67, 4.8) + beat(t, 5.07, 5.32, 7.07, 7.21)
          + beat(t, 11.15, 11.31, 11.49, 11.69);
        this.smile!.draw(grin * (1 - puff), .12 + .75 * gasp + .87 * pride, puff < 1);
        wink = beat(t, 9.46, 9.57, 9.73, 9.87);
      } else if (id === 'ghostBuddy') {
        const sing = beat(t, 2.22, 2.9, 3.5, 4.01) + beat(t, 5.47, 5.81, 9.58, 10.34);
        const note = .5 + .5 * Math.sin(t * 12);
        this.smile!.draw(1 - .81 * sing * note, .57 + sing * (.43 - .64 * note), true);
        j.armL.rotateZ(-sing * (.66 + .31 * note));
        j.armR.rotateZ(sing * (.98 - .31 * note));
        wink = beat(t, 10.55, 10.77, 11.01, 11.21);
      } else if (id === 'zapDrone') {
        const scan = beat(t, 1, 1.56, 3.4, 4.35);
        head.rotateY(scan * Math.sin(5 * t) * .42);
        head.rotateX(.31 * beat(t, 10.73, 10.95, 11.02, 11.31));
        wink = beat(t, 9.28, 9.41, 9.65, 9.79) + beat(t, 11.18, 11.29, 11.55, 11.69);
      } else {
        if (id === 'ace') wink = beat(t, 9.21, 9.32, 9.54, 9.67) + flourish;
        if (id === 'comet' || id === 'blaze') wink = flourish;
        if (id === 'ace') head.rotateX(-.27 * wink);
        if (id === 'grim') j.torso.rotateZ(-.19 * beat(t, 1.72, 2.32, 2.85, 3.45));
        j.torso.rotateZ(.61 * tilt * flourish);
        j.armL.rotateZ(-flourish * (id === 'volt' || id === 'comet' ? .97 : .32));
        j.armR.rotateZ(flourish * (id === 'grim' || id === 'nova' ? .92 : .29));
      }
      for (const eye of this.eyes) {
        const side = Math.sign(eye.position.x);
        eye.scale.y *= (1 + wide) * (side < 0 ? 1 - .91 * wink : 1);
        eye.rotateZ(side * (.19 * -wide + .12 * wink));
        eye.position.x += .019 * yaw;
      }
      for (const brow of this.brows) {
        const side = Math.sign(brow.position.x);
        brow.position.y += .11 * wide + side * tilt * .095;
        brow.rotateZ(-side * (.76 * wide + .19 * wink));
      }
      if (this.mouth) {
        if (this.smile) this.mouth.visible = false;
        else this.mouth.scale.x *= 1 + .26 * flourish - .27 * wide;
      }
      // Turn Kaze's wrist out to carry the blade clear of his hat.
      this.sword?.rotateY(1.18);
      if (id === 'volt' && !duel && t > 10) {
        // A glove can clear the visor in depth but still hide it head-on.
        // Open the guard around the shoulder as Volt turns to the viewer.
        const guardWidth = .4 * beat(t, 10.8, 11.54, 12.67, 13.12);
        j.armL.rotateOnWorldAxis(up, -guardWidth - .95 * beat(t, 11.8, 12.01, 12.13, 12.32));
        j.armR.rotateOnWorldAxis(up, guardWidth);
        const open = beat(t, 12.15, 12.36, 12.52, 12.73);
        j.armR.rotateX(.48 * open);
        j.armL.rotateX(.35 * open);
      }
      clearIntroArms(id, this.rig);
      render();
    } finally {
      for (const { node, scale, position, turn } of this.parts) {
        node.position.copy(position);
        node.scale.copy(scale);
        node.quaternion.copy(turn);
      }
      for (const lamp of this.lamps) lamp.mesh.material = lamp.material;
      if (mouth) mouth.visible = showing!;
      this.smile?.hide();
    }
  }

  dispose() {
    this.smile?.dispose();
    this.light?.dispose();
  }
}

const up = new THREE.Vector3(0, 1, 0);
const white = new THREE.Color(0xfff7ff);
