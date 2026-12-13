import { CAMERA_RISE, FOOT_ROOM, INTRO_SCALE, INTRO_TURN, MENU_SPAN, portraitFit } from './menuFraming';
import { clearIntroArms } from './introClearance';
import { IntroActing } from './introActing';
import * as THREE from 'three';
import { HitResolver } from '../combat/HitResolver';
import { TIMESTEP } from '../config';
import { EventBus, events } from '../core/events';
import { createSimRngSet } from '../core/rng';
import { characterById } from '../data/characters';
import { enemyById } from '../data/enemies';
import type { WeaponDef } from '../data/types';
import type { WorldCtx } from '../entities/Entity';
import { Fighter } from '../entities/Fighter';
import { enemyCharacter } from '../entities/Mob';
import { ProjectileManager } from '../entities/Projectile';
import { subjectById } from '../mockup/styles/catalog';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CameraRig } from '../render/CameraRig';
import { FxDirector } from '../render/fx/FxDirector';
import { MotionFx } from '../render/fx/motionFx';
import { type FxSettings, fxSettings, setFxSettingsSource } from '../render/fx/viewSettings';
import { Particles } from '../render/Particles';
import { Trails } from '../render/Trails';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildCharacterRig } from '../rigs/characterBuilders';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { duels, duelTime, fightInputs, fightTick } from './originDuels';
import { storyFrame, storyPose } from './storyMotion';
import { PoseFollow } from './poseFollow';
import { weaponEffects } from './weaponEffects';

// The story clock stops for the fight. Sample both sides because the
// fighter may have crossed the picture or turned to face a second attacker.
function bookend(id: string, t: number) {
  return { ...storyFrame(id, t), pose: storyPose(id, t) };
}

interface Take {
  star: string;
  foes: [string, number][];
  // How fast to play the frames between the windup and first contact.
  speed: number;
  approachFrame?: number;
  seconds?: number;
}

export const ACTION_SECONDS = 3.75;
export const takes: Record<string, Take & { goal: string }> = {
  rustyPistol: { goal: 'Ace kept a bandit from taking Grandpa’s star.',
    star: 'ace', foes: [['captain', 4.3]], speed: .24 },
  practiceSword: { goal: 'Kaze showed the new kid a move to try.',
    star: 'kaze', foes: [['skeleton', 1.8]], speed: .14 },
  laserRifle: { goal: 'Titan drove the raiders away from the mirrors.',
    star: 'titan', foes: [['skeleton', 3.4], ['captain', 4.95]], speed: .2 },
  rocketLauncher: { goal: 'Comet cleared the roof for Grandpa’s show.',
    star: 'comet', foes: [['captain', 4.5], ['slime', 5.65]], speed: .46 },
  energyKatana: { goal: 'Shade cleared the pier for the ferry.',
    star: 'shade', foes: [['skeleton', 2], ['ghost', 3.75]], speed: .14 },
  thunderHammer: { goal: 'Grim kept a lava slime away from the rain cloud.',
    star: 'grim', foes: [['magmaSlime', 2.2]], speed: .27 },
  stickyBomb: { goal: 'Rex chased a candy thief away from the cart.',
    star: 'rex', foes: [['captain', 5.65]], speed: .55, approachFrame: 64 },
  mineLayer: { goal: 'Titan caught a thief sneaking into the bakery.',
    star: 'titan', foes: [['skeleton', 4.1]], speed: .59, approachFrame: 43 },
  lightningStaff: { goal: 'Volt kept the fireflies safe from two hungry pests.',
    star: 'volt', foes: [['ghost', 3.5], ['skeleton', 5]], speed: .27 },
  freezeWand: { goal: 'Frost stopped a lava slime from melting her snowflake.',
    star: 'frost', foes: [['magmaSlime', 4]], speed: .32 },
  fireWave: { goal: 'Blaze drove the raiders away from the turtles.',
    star: 'blaze', foes: [['frostGhost', 3.6], ['skeleton', 5.1]], speed: .38 },
  blackHoleOrb: { goal: 'Nova drew the raiders away from the baby stars.',
    star: 'nova', foes: [['ghost', 3.25], ['skeleton', 4.75]], speed: .63, seconds: 5.6 },
  magmaCannon: { goal: 'Grim cleared the path to the water pipes.',
    star: 'grim', foes: [['captain', 4.85], ['slime', 6]], speed: .42 },
  frostSaber: { goal: 'Kaze kept the way home clear for the skaters.',
    star: 'kaze', foes: [['captain', 1.94], ['slime', 3.6]], speed: .14 },
};

/** A self-contained fight driven by the same inputs and hit resolver as a match. */
export class WeaponShow {
  readonly scene = new THREE.Scene();
  private readonly shots = new ProjectileManager(this.scene, 2);
  private readonly physics = new PhysicsWorld();
  private readonly hits = new HitResolver();
  private readonly ctx: WorldCtx;
  private readonly lens: CameraRig;
  private readonly fx: FxDirector;
  private readonly motion: MotionFx;
  private readonly priorSettings = fxSettings();
  private readonly cast: Fighter[];
  private readonly hero: Fighter;
  private readonly acting?: IntroActing;
  private readonly take: Take;
  private readonly aim = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly gaze = new THREE.Quaternion();
  private readonly view = new THREE.Matrix4();
  private readonly previousPosition: THREE.Vector3;
  private readonly tween: ReturnType<typeof samples>;
  private readonly heroTurn = new THREE.Group();
  private readonly accents: ReturnType<typeof weaponEffects>;
  private readonly entry?: ReturnType<typeof bookend>;
  private readonly exit?: ReturnType<typeof bookend>;
  private frame = 0;
  private bank = 0;
  private elapsed = 0;
  private impact = Infinity;
  private released = false;

  constructor(private weapon: WeaponDef | string, private camera: THREE.PerspectiveCamera, settings: FxSettings, private readonly calm: boolean) {
    this.previousPosition = camera.position.clone();
    const duel = typeof weapon === 'string' ? duels[weapon]! : undefined;
    this.take = typeof weapon === 'string'
      ? { star: weapon, foes: duel!.rushes.map(([kind, x]) => [kind, x]), speed: 1 }
      : takes[weapon.id]!;
    const fighter = characterById(this.take.star);
    // A scripted up follow-up is a leaping finisher. Keep the aerial move
    // and its timing here while player inputs use the grounded launcher.
    const def = duel && fighter.routes
      ? { ...fighter, routes: { ...fighter.routes, rise: fighter.routes.air } }
      : fighter;
    const hero = this.hero = new Fighter(def, 'player', buildCharacterRig(def));
    hero.slotIndex = 0;
    if (typeof weapon !== 'string') hero.equipWeapon(weapon, buildWeaponModel(weapon));
    else {
      hero.facing = this.take.foes[0]![1] < 0 ? -1 : 1;
      const at = duelTime(weapon);
      this.exit = bookend(weapon, at);
      // Shade and Volt cut from a separate close-up into the establishing wide.
      if (weapon !== 'shade' && weapon !== 'volt') {
        this.entry = bookend(weapon, at - 1e-6);
        hero.rig.setFacing(hero.facing);
        hero.rig.update(.5);
      }
      if (weapon === 'shade') this.acting = new IntroActing(weapon, hero.rig);
      // Carry the opponent clear before the rescue resumes. Match balance stays untouched.
      this.hits.tuneImpact = (_, box, kb) => {
        if (!/(Finisher|Air|Break)$/.test(box.def.id)) {
          // Keep the second blow in reach in the staged combinations.
          if (weapon === 'grim' && box.def.id === 'grimJab1') return { knockback: kb * .7, showcase: false };
          return weapon === 'volt' ? { knockback: kb * .64, showcase: false } : undefined;
        }
        const angle = weapon === 'shade' ? 31 : weapon === 'volt' ? 23 : Math.min(78, Math.max(19, box.def.angleDeg));
        return { knockback: kb * 2.15, angle, showcase: false };
      };
    }
    this.cast = [hero, ...this.take.foes.map(([kind, x]) => {
      const enemy = enemyById(kind);
      const actor = new Fighter(enemyCharacter(enemy), 'enemy', buildApprovedRig(subjectById(kind), enemy.proportions.height));
      actor.facing = x < 0 ? 1 : -1;
      actor.body.pos.x = x;
      return actor;
    })];
    // At this point the stage contains only the pooled shots.
    const joints = [...this.scene.children];
    for (const f of this.cast) {
      joints.push(f.group, ...PoseFollow.jointsOf(f.group, null));
      f.body.grounded = true;
      this.scene.add(f.group);
    }
    this.tween = samples(joints);
    this.heroTurn.add(hero.group);
    this.scene.add(this.heroTurn);
    this.ctx = {
      players: [hero], nearestAlivePlayer: () => hero,
      particles: new Particles(this.scene), trails: new Trails(this.scene), rng: createSimRngSet(17),
      stage: {
        colliders: { solids: [{ minX: -20, maxX: 20, minY: -1, maxY: 0 }], oneWays: [] },
        blast: { left: -30, right: 30, top: 20, bottom: -10 }, respawnPoint: { x: 0, y: 0 },
      },
      requestHitbox: h => this.hits.submit(h),
      fireProjectile: (shot, attack, x, y, facing, faction, team, power, slot) =>
        this.shots.fire(shot, x, y, facing, faction, team, power, attack, slot),
      shotInFlight: slot => this.shots.inFlight(slot),
    };
    const view = { ...settings, shake: false, haptics: false, damageNumbers: false, reducedMotion: calm };
    const bus = calm ? new EventBus() : events;
    this.lens = new CameraRig(camera, { settings: () => view });
    this.fx = new FxDirector(this.scene, {
      camera: this.lens, localSlot: 0, settings: () => view, teamColor: () => typeof weapon === 'string' ? duel!.color : weapon.color, vibrate: null, bus,
    });
    this.motion = new MotionFx(this.fx);
    this.accents = weaponEffects(weapon, this.fx, bus);
    // Settle the enemies facing the hero before the camera opens.
    for (const foe of this.cast.slice(1)) {
      foe.rig.useFightStance?.();
      foe.rig.setFacing(foe.facing);
      foe.rig.update(.5);
    }
    if (calm) {
      // Seek to a single contact illustration without playing a whole fight's sounds at once.
      events.withListenersOf(bus, () => {
        while (this.frame < 120 && !Number.isFinite(this.impact)) this.step();
        for (let i = 0; i < 4; i++) this.step();
      });
      this.elapsed = 1.5;
    } else this.step();
    this.tween.capture();
  }

  update(dt: number): void {
    this.elapsed += dt;
    if (typeof this.weapon === 'string') {
      this.bank = (1 + fightTick(duels[this.weapon]!, this.elapsed) - this.frame) * TIMESTEP;
    } else {
      const after = this.elapsed - this.impact;
      const speed = this.frame < 23 ? .68 : after < 0 ? this.take.speed
        : this.weapon.ability.projectile?.field ? 1.45 : after < .8 ? .21 : .55;
      this.bank += dt * speed;
    }
    while (this.bank >= TIMESTEP) {
      this.step();
      this.bank -= TIMESTEP;
    }
  }

  private step(): void {
    const { ctx, cast, hero, shots } = this;
    this.tween.capture();
    this.hits.beginStep();
    if (typeof this.weapon === 'string') fightInputs(duels[this.weapon]!, this.frame, cast);
    else hero.intents.weaponPressed = this.frame === 23;
    const bodies = [];
    for (const f of cast) {
      if (f !== hero && this.take.approachFrame) {
        f.intents.moveX = this.frame >= this.take.approachFrame && !f.damage ? -1 : 0;
      }
      f.update(ctx, TIMESTEP);
      if (f.hitstopTimer <= 0) bodies.push(f.body);
    }
    shots.update(ctx, TIMESTEP, cast);
    this.physics.step(bodies, ctx.stage.colliders, TIMESTEP);
    for (const f of cast) f.afterPhysics(ctx);
    shots.submitHitboxes(ctx);
    this.hits.resolve(cast);
    if (cast.some(f => f.damage > 0)) this.impact = Math.min(this.impact, this.elapsed);
    ctx.trails.update(TIMESTEP);
    ctx.particles.update(TIMESTEP);
    const flight = shots.threats;
    if (typeof this.weapon !== 'string' && this.weapon.ability.projectile?.sticky && flight.length) this.released = true;
    this.accents.flight(flight, this.frame);
    this.motion.update(cast, flight, TIMESTEP);
    this.fx.update(TIMESTEP);
    // Blend the live recovery into the next shot's planted stance on simulation ticks.
    if (this.exit) {
      const { frames } = duels[this.take.star]!;
      const strike = frames[frames.length - 2]!, end = frames[frames.length - 1]!;
      const recover = strike + Math.floor((end - strike) * .46);
      if (this.frame > recover) {
        hero.rig.setPose(this.exit.pose, THREE.MathUtils.smoothstep(this.frame, recover, end - 2));
      } else if (this.entry && this.frame < 9) {
        hero.rig.setPose(this.entry.pose, 1 - THREE.MathUtils.smoothstep(this.frame, 0, 9));
      }
    }
    this.frame++;
  }

  draw(render: () => void): void {
    this.tween.blend(this.bank / TIMESTEP);
    // Slow motion can display a single tick for several frames. Sample the
    // two shader clocks at the same fraction as the rig, keeping the still
    // illustration and all event times on the original simulation clock.
    const ink = this.fx.material.uniforms.uTime!;
    const edge = this.fx.edgeBack.material.uniforms.uTime!;
    const now = ink.value;
    try {
      if (!this.calm) ink.value = edge.value = now - TIMESTEP + this.bank;
      if (!this.acting) clearIntroArms(this.take.star, this.hero.rig);
      this.frameCamera();
      if (this.exit && this.weapon !== 'volt') {
        const { pulses } = duels[this.take.star]!;
        const beat = 5 / pulses[pulses.length - 1]!;
        const last = pulses[pulses.length - 2]! * beat;
        const enter = 1 - THREE.MathUtils.smoothstep(this.elapsed, 0, pulses[0]! * beat);
        const leave = THREE.MathUtils.smoothstep(this.elapsed, last + .2, 4.98);
        if (this.entry && enter) this.matchStory(this.entry, enter);
        if (leave) this.matchStory(this.exit, leave);
      }
      if (this.acting) this.acting.draw(this.elapsed, render, true);
      else render();
    } finally {
      ink.value = edge.value = now;
      if (this.exit && this.camera.view?.enabled) this.camera.clearViewOffset();
      this.tween.restore();
      this.heroTurn.rotation.y = 0;
    }
  }

  // Project the visible, interpolated actor into the story painting. The
  // current breaks on contact, even if a finisher carries the actor offscreen.
  trackOpponent(index: number, point: THREE.Vector3): boolean {
    const foe = this.cast[1 + index];
    if (!foe || foe.damage) return false;
    this.camera.updateMatrixWorld();
    point.copy(foe.group.position);
    point.y += foe.body.height * .58;
    point.project(this.camera);
    point.set(800 * (1 + point.x), 450 * (1 - point.y), 0);
    return true;
  }

  // Recreate the square MenuStage portrait in the full-screen lens. A
  // shifted frustum keeps the face head-on at the left or right of the shot.
  private matchStory(shot: ReturnType<typeof bookend>, weight: number) {
    const { camera, hero } = this;
    const { lerp } = THREE.MathUtils;
    const fit = portraitFit(hero.def.proportions.height) * INTRO_SCALE;
    const span = MENU_SPAN / fit;
    const distance = span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const target = this.aim.set(hero.group.position.x, span / 2 - FOOT_ROOM / fit, 0);
    const eye = this.eye.set(0, CAMERA_RISE / fit, distance).add(target);
    const gaze = this.gaze.setFromRotationMatrix(this.view.lookAt(eye, target, camera.up));
    camera.position.lerp(eye, weight);
    camera.quaternion.slerp(gaze, weight);
    const zoom = lerp(1, shot.size, weight);
    const w = camera.aspect;
    camera.setViewOffset(w, 1, w * ((1 - 1/zoom) / 2 + (.5 - shot.x/100) * weight / zoom),
      (1 - 1/zoom) / 2 + (.5 - shot.y/100) * weight / zoom, w / zoom, 1 / zoom);
    const yaw = -Math.PI / 2 + INTRO_TURN + shot.yaw;
    hero.group.quaternion.slerp(this.gaze.setFromAxisAngle(camera.up, yaw), weight);
    // The attackers rush in from the wings before contact. Leave the
    // simulation untouched and restore the interpolated groups after draw.
    if (shot === this.entry) {
      const rush = 1 - THREE.MathUtils.smoothstep(this.elapsed, 0, .36);
      for (let i = 1; i < this.cast.length; i++) {
        const foe = this.cast[i]!;
        foe.group.position.x += Math.sign(foe.body.pos.x) * span * w * .56 * rush ** 2;
      }
    }
  }

  private frameCamera(): void {
    const { camera, elapsed } = this;
    if (this.weapon === 'shade') {
      const turn = THREE.MathUtils.smoothstep(elapsed, 1.54, 2.92);
      const close = THREE.MathUtils.smoothstep(elapsed, 3.88, 4.95);
      const x = .94 + 1.76 * THREE.MathUtils.smoothstep(elapsed, 0, 1.72) - 3.05 * turn
        + .52 * close;
      const impact = Math.max(0, 1 - Math.abs(elapsed - 10 / 3) * 2.2);
      const height = Math.max(3.55, 5.8 / camera.aspect) - .55 * close - .48 * impact;
      camera.position.set(x, height * .26 + .44, height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
      camera.lookAt(x, height * .26, 0);
      return;
    }
    if (typeof this.weapon === 'string') {
      const { rushes, pulses, frames } = duels[this.weapon]!;
      const beat = 5 / pulses[pulses.length - 1]!;
      const second = rushes[1];
      // Lead the turn into the next approach, then settle back on the rescuer.
      const pivot = second ? frames.findIndex(f => f > second[3]) : 0;
      const turn = pivot > 0 ? THREE.MathUtils.smoothstep(elapsed,
        pulses[pivot - 1]! * beat, pulses[pivot]! * beat) : 0;
      const side = THREE.MathUtils.lerp(Math.sign(rushes[0]![1]), Math.sign(second?.[1] ?? 0), turn);
      const finish = pulses[pulses.length - 2]! * beat;
      const strike = Math.exp(-((elapsed - finish) ** 2) * 15);
      const settle = THREE.MathUtils.smoothstep(elapsed, finish + .24, 5);
      const open = 1 - THREE.MathUtils.smoothstep(elapsed, 0, pulses[0]! * beat);
      const flank = second && second[1] * rushes[0]![1] < 0;
      const wide = flank ? 1 - THREE.MathUtils.smoothstep(elapsed, .18, 1.24) : 0;
      const x = (this.hero.group.position.x + side * (.7 + open * .55 - settle * .58)) * (1 - wide);
      // Move around the planted fighter as they turn back to the rescue.
      const rooftop = this.weapon === 'volt';
      const orbit = side * (.28 * open + (rooftop ? 1.27 : .86) * settle);
      const focus = this.hero.group.position.x;
      const height = Math.max(5.5 / camera.aspect, this.hero.body.height * 1.67, 3.5)
        + open * .52 - strike * .34 - settle * .37;
      const span = Math.max(height, wide * 9.3 / camera.aspect);
      const distance = span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      // Hold the same screen position through the change from the wide camera
      // to the square portrait lens, including on wider phone screens.
      const offset = rooftop ? THREE.MathUtils.lerp(x - focus,
        (.5 - this.exit!.x / 100) * span * camera.aspect, settle) : x - focus;
      camera.position.set(focus + Math.cos(orbit) * offset + Math.sin(orbit) * distance,
        span * .245 + .49, Math.cos(orbit) * distance - Math.sin(orbit) * offset);
      camera.lookAt(focus + Math.cos(orbit) * offset, span * .245, -Math.sin(orbit) * offset);
      return;
    }
    const end = this.take.foes[this.take.foes.length - 1]![1];
    const opening = 1 - THREE.MathUtils.smoothstep(elapsed, 0, 1.16);
    const follow = THREE.MathUtils.smoothstep(elapsed - this.impact, 0, 1.2);
    const finish = this.take.seconds ?? ACTION_SECONDS;
    const close = THREE.MathUtils.smoothstep(elapsed, finish - 1.16, finish - .04);
    // The thrown item leaves the hand. Bring it back for the closing portrait.
    if (this.released) {
      const socket = this.hero.rig.weaponSocket;
      socket.visible = close > 0;
      socket.scale.multiplyScalar(Math.min(1, close * 3));
    }
    // Turn on the way in and out. Keep the original fighting angle through contact.
    this.heroTurn.rotation.y = -.8 * (1 - THREE.MathUtils.smoothstep(elapsed, .12, .79)) - .6 * close;
    const width = end + 2.9 + follow * 1.4;
    const portrait = Math.max(3.4, this.hero.body.height * 1.62, 4.25 / camera.aspect);
    const height = THREE.MathUtils.lerp(Math.max(3.6 + .35 * follow, width / camera.aspect), portrait, opening + close);
    const distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)));
    const x = THREE.MathUtils.lerp(end * .5 + follow * .5, .34, opening + close);
    camera.position.set(x, .28 * height + .55, distance);
    camera.lookAt(x, .28 * height, 0);
  }

  dispose(): void {
    this.acting?.dispose();
    this.accents.dispose();
    this.fx.dispose();
    this.lens.dispose();
    const previous = this.priorSettings;
    setFxSettingsSource(() => previous);
    this.shots.dispose();
    for (const f of this.cast) f.dispose();
    this.ctx.trails.dispose();
    this.ctx.particles.dispose();
    this.scene.removeFromParent();
    this.camera.position.copy(this.previousPosition);
    this.camera.rotation.set(0, 0, 0);
  }
}

// Interpolate the real pose between fixed ticks, especially during the slowest sword strokes.
// Restore it after drawing so neither the next physics step nor a second draw inherits the blend.
function samples(nodes: THREE.Object3D[]) {
  const sample = () => ({
    position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3(), visible: true,
  });
  const joints = nodes.map(node => ({ node, previous: sample(), current: sample(), angles: new THREE.Euler() }));
  type Sample = ReturnType<typeof sample>;
  function copy(out: Sample, from: Sample) {
    out.position.copy(from.position);
    out.quaternion.copy(from.quaternion);
    out.scale.copy(from.scale);
    out.visible = from.visible;
  }
  return {
    capture() {
      for (const { node, previous } of joints) copy(previous, node);
    },
    blend(alpha: number) {
      for (const { node, previous, current, angles } of joints) {
        angles.copy(node.rotation);
        copy(current, node);
        if (!node.visible || !previous.visible) continue;
        node.position.lerpVectors(previous.position, current.position, alpha);
        node.quaternion.slerpQuaternions(previous.quaternion, current.quaternion, alpha);
        node.scale.lerpVectors(previous.scale, current.scale, alpha);
      }
    },
    restore() {
      // Rigs animate individual Euler axes. A quaternion round trip can change two axes
      // by pi when facing left, which would reverse the next turn.
      for (const { node, current, angles } of joints) {
        node.position.copy(current.position);
        node.rotation.copy(angles);
        node.scale.copy(current.scale);
        node.visible = current.visible;
      }
    },
  };
}
