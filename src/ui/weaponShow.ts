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
import { PoseFollow } from './poseFollow';
import { weaponEffects } from './weaponEffects';

interface Take {
  star: string;
  foes: [string, number][];
  // How fast to play the frames between the windup and first contact.
  speed: number;
  approachFrame?: number;
  seconds?: number;
}

export const ACTION_SECONDS = 3.75;
export const takes: Record<string, Take> = {
  rustyPistol: { star: 'ace', foes: [['captain', 4.3]], speed: .24 },
  practiceSword: { star: 'kaze', foes: [['skeleton', 1.8]], speed: .14 },
  laserRifle: { star: 'titan', foes: [['skeleton', 3.4], ['captain', 4.95]], speed: .2 },
  rocketLauncher: { star: 'comet', foes: [['captain', 4.5], ['slime', 5.65]], speed: .46 },
  energyKatana: { star: 'shade', foes: [['skeleton', 2], ['ghost', 3.75]], speed: .14 },
  thunderHammer: { star: 'grim', foes: [['magmaSlime', 2.2]], speed: .27 },
  stickyBomb: { star: 'rex', foes: [['captain', 5.65]], speed: .55, approachFrame: 64 },
  mineLayer: { star: 'titan', foes: [['skeleton', 4.1]], speed: .59, approachFrame: 43 },
  lightningStaff: { star: 'volt', foes: [['ghost', 3.5], ['skeleton', 5]], speed: .27 },
  freezeWand: { star: 'frost', foes: [['magmaSlime', 4]], speed: .32 },
  fireWave: { star: 'blaze', foes: [['frostGhost', 3.6], ['skeleton', 5.1]], speed: .38 },
  blackHoleOrb: { star: 'nova', foes: [['ghost', 3.25], ['skeleton', 4.75]], speed: .63, seconds: 5.6 },
  magmaCannon: { star: 'grim', foes: [['captain', 4.85], ['slime', 6]], speed: .42 },
  frostSaber: { star: 'kaze', foes: [['captain', 1.94], ['slime', 3.6]], speed: .14 },
};

const shrineFight: Take = { star: 'shade', foes: [['skeleton', 3.2], ['captain', -3.25]], speed: 1 };

// Map score beats at 144 bpm to simulation ticks. Keep the recovery in slow motion.
const shrineKeys = [[0, 0], [1, 14], [2, 25], [3, 39], [4, 48], [6, 73], [7, 84], [8, 98], [9, 105], [12, 124]] as const;
function shrineTick(time: number): number {
  const beat = time * 2.4;
  const keys = shrineKeys;
  for (let i = 1; i < keys.length; i++) {
    const [start, from] = keys[i - 1]!;
    const [end, to] = keys[i]!;
    if (beat <= end) return THREE.MathUtils.lerp(from, to, (beat - start) / (end - start));
  }
  return keys[keys.length - 1]![1];
}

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
  private readonly previousPosition: THREE.Vector3;
  private readonly tween: ReturnType<typeof samples>;
  private readonly heroTurn = new THREE.Group();
  private readonly accents: ReturnType<typeof weaponEffects>;
  private frame = 0;
  private bank = 0;
  private elapsed = 0;
  private impact = Infinity;
  private released = false;

  constructor(private weapon: WeaponDef | 'shade', private camera: THREE.PerspectiveCamera, settings: FxSettings, calm: boolean) {
    this.previousPosition = camera.position.clone();
    this.take = weapon === 'shade' ? shrineFight : takes[weapon.id]!;
    const def = characterById(this.take.star);
    const hero = this.hero = new Fighter(def, 'player', buildCharacterRig(def));
    hero.slotIndex = 0;
    if (weapon !== 'shade') hero.equipWeapon(weapon, buildWeaponModel(weapon));
    if (weapon === 'shade') {
      this.acting = new IntroActing(weapon, hero.rig);
      // Let a finisher carry the raider clear of the bridge. Match balance stays untouched.
      this.hits.tuneImpact = (_, box, kb) => box.def.id === 'shadeFinisher'
        ? { knockback: kb * 2.15, angle: 31, showcase: false } : undefined;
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
      camera: this.lens, localSlot: 0, settings: () => view, teamColor: () => weapon === 'shade' ? 0xe594ff : weapon.color, vibrate: null, bus,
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
    if (this.weapon === 'shade') {
      this.bank = (1 + shrineTick(this.elapsed) - this.frame) * TIMESTEP;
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

  private shrineInputs(): void {
    const { hero, frame, cast } = this;
    const first = cast[1]!;
    const second = cast[2]!;
    first.intents.moveX = first.damage ? 0 : -1;
    first.intents.attackPressed = frame === 11;
    second.intents.moveX = frame >= 17 && !second.damage ? 1 : 0;
    second.intents.attackPressed = frame === 69;
    hero.intents.moveX = frame < 10 ? 1 : frame >= 51 && frame < 70 ? -1 : 0;
    hero.intents.aimX = frame < 51 ? 1 : -1;
    hero.intents.attackPressed = frame >= 10 && frame < 41 || frame >= 69 && frame < 104;
  }

  private step(): void {
    const { ctx, cast, hero, shots } = this;
    this.tween.capture();
    this.hits.beginStep();
    if (this.weapon === 'shade') this.shrineInputs();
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
    if (this.weapon !== 'shade' && this.weapon.ability.projectile?.sticky && flight.length) this.released = true;
    this.accents.flight(flight, this.frame);
    this.motion.update(cast, flight, TIMESTEP);
    this.fx.update(TIMESTEP);
    this.frame++;
  }

  draw(render: () => void): void {
    this.tween.blend(this.bank / TIMESTEP);
    try {
      if (!this.acting) clearIntroArms(this.take.star, this.hero.rig);
      this.frameCamera();
      if (this.acting) this.acting.draw(this.elapsed, render, true);
      else render();
    } finally {
      this.tween.restore();
      this.heroTurn.rotation.y = 0;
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
