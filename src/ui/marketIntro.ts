import { INTRO_SCALE, INTRO_TURN } from './menuFraming';
import { duels, duelTime } from './originDuels';
import { landings } from './introLandmarks';
import { IntroActing } from './introActing';
import { dragonFlight } from './kiteport';
import * as THREE from 'three';
import { characterById } from '../data/characters';
import { sidekickById } from '../data/sidekicks';
import { weaponById } from '../data/weapons';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { el, uiRoot } from './dom';
import { icon } from './icons';
import type { Game } from '../Game';
import { plateUrl } from '../stages/plates';
import { introThemes } from './introThemes';
import { IntroStory, REVEAL } from './introStory';
import { storyFrame, storyPose } from './storyMotion';
import { calmMotion, menuButton } from './menuKit';
import { disposeWeapon, MenuStage } from './menuStage';
import { tippedPrize } from './portraits';
import { shrineTrails, sneeze } from './introEffects';
import { ACTION_SECONDS, takes, WeaponShow } from './weaponShow';
import type { FxSettings } from '../render/fx/viewSettings';
import './marketIntro.css';

const BANNERS = {
  weapons: ['sword', 'WEAPON CRAFTED!'],
  fighters: ['crown', 'NEW FIGHTER!'],
  sidekicks: ['sidekick', 'NEW SIDEKICK!'],
} as const;

type Shelf = keyof typeof BANNERS;
interface Prize { id: string; name: string; line: string }

/** Keep the turn centred on the visible model, excluding glows and the rig's invisible joints. */
function centre(subject: THREE.Object3D, span: number): THREE.Group {
  const box = new THREE.Box3();
  subject.updateMatrixWorld(true);
  subject.traverseVisible((node) => {
    if (node instanceof THREE.Mesh && !(node instanceof THREE.SkinnedMesh)) box.expandByObject(node, true);
  });
  if (box.isEmpty()) box.setFromObject(subject, true);
  const size = box.getSize(new THREE.Vector3());
  subject.position.sub(box.getCenter(new THREE.Vector3()));
  const pivot = new THREE.Group();
  pivot.add(subject);
  pivot.scale.setScalar(span / Math.max(size.x, size.y, 0.01));
  return pivot;
}

/** A replay only runs the presentation. It has no access to the save or the purchase. */
export class MarketIntro {
  readonly root = uiRoot('bf-menu bf-market-intro');
  private readonly stage: MenuStage;
  private readonly pivot?: THREE.Group;
  private readonly flap?: (time: number, dt: number) => void;
  private readonly fly?: (time: number, dt: number) => void;
  private readonly free?: () => void;
  private readonly effects?: ReturnType<typeof shrineTrails | typeof sneeze>;
  private readonly acting?: IntroActing;
  private readonly story: IntroStory;
  private readonly dragon?: ReturnType<typeof dragonFlight>;
  private show?: WeaponShow;
  private drawnChapter?: string;
  private age = 0;
  private readonly enterAt: number;
  private finishAt = Infinity;

  constructor(private readonly shelf: Shelf, item: Prize, private readonly calm: boolean, close: () => void, fresh: boolean, settings: FxSettings) {
    const root = this.root;
    root.dataset.shelf = shelf;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'bf-intro-kind bf-intro-name');
    root.setAttribute('aria-describedby', 'bf-intro-line');

    const art = el('div', 'bf-intro-art', root);
    art.setAttribute('aria-hidden', 'true');
    const theme = introThemes[item.id]!;
    root.dataset.intro = item.id;
    root.style.setProperty('--night', theme.ink);
    root.style.setProperty('--prize', theme.light);
    this.enterAt = 1.15 + theme.seconds;
    root.style.setProperty('--arrival', this.enterAt + 's');
    root.style.setProperty('--near', `url("${plateUrl(theme.world, 'near', theme.level)}")`);
    root.style.setProperty('--sky', `url("${plateUrl(theme.world, 'far', theme.level)}")`);
    const scene = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    scene.setAttribute('viewBox', '0 0 600 600');
    scene.classList.add('bf-intro-scene');
    scene.innerHTML = theme.scenery() + (landings[item.id] ?? '');
    el('div', 'bf-intro-scenery', art).append(scene);
    const host = el('div', 'bf-intro-hero', art);
    this.stage = new MenuStage(host, { calm, aimedOutside: shelf !== 'fighters' });
    if (shelf === 'fighters') {
      const rig = this.stage.fighter(item.id, {
        ring: false, pose: 'stance', turn: INTRO_TURN, already: true, scale: INTRO_SCALE,
        entrance: theme.arrive && {
          seconds: REVEAL + this.enterAt,
          sample: p => {
            const t = p * (REVEAL + this.enterAt);
            return t < REVEAL
              ? { pose: storyPose(item.id, t), yaw: storyFrame(item.id, t).yaw }
              : theme.arrive!((t - REVEAL) / this.enterAt);
          },
        },
      });
      if (!calm && item.id === 'shade') this.effects = shrineTrails(this.stage.scene, rig.root);
      const def = characterById(item.id);
      const last = def.combo[def.combo.length - 1]!;
      this.finishAt = this.enterAt + def.combo.slice(0, -1).reduce((t, hit) => t + hit.windup + hit.active + hit.recover, last.windup);
      this.acting = new IntroActing(item.id, rig, this.finishAt + last.active + last.recover, { camera: this.stage.camera, host });
    } else {
      if (shelf === 'weapons') {
        const def = weaponById(item.id);
        const model = buildWeaponModel(def);
        this.pivot = centre(tippedPrize(def, model), 1.47);
        this.free = () => disposeWeapon(model);
      } else {
        const companion = sidekickById(item.id);
        const rig = buildApprovedRig(subjectById(item.id), 1);
        rig.setShadow(null, 0);
        const facing = new THREE.Group();
        facing.rotation.y = -Math.PI / 2 + 0.42;
        facing.add(rig.root);
        const dragon = this.dragon = companion.builder === 'dragon' ? dragonFlight(rig.root, this.stage.camera) : undefined;
        const flap = this.flap = (time: number, dt: number) => {
          rig.setPose({ motion: { kind: 'ready', time } }, 1);
          rig.update(dt);
          dragon?.pose(time);
        };
        flap(0, 0);
        const pivot = this.pivot = centre(facing, companion.builder === 'dragon' ? 1.16 : 1.29);
        this.acting = new IntroActing(item.id, rig);
        if (dragon) {
          pivot.rotation.order = 'ZYX';
          if (!calm) this.effects = sneeze(this.stage.scene, rig.joints.head);
        }
        this.fly = (t, dt) => {
          flap(dragon ? t + REVEAL : t, dt);
          const p = Math.min(t / this.enterAt, 1);
          const fade = (1 - p) ** 2;
          if (dragon) {
            const ease = THREE.MathUtils.smoothstep;
            const wind = ease(t, .52, 1.11) - ease(t, 1.14, 1.35);
            const bounce = ease(t, 1.24, 1.52) - ease(t, 1.53, 2.22);
            pivot.rotation.set(.15 * bounce, .64 * fade - .15 + .64 * wind + .48 * bounce, .21 * fade - .27 * wind + .32 * bounce);
            pivot.position.set(-.28 * fade - .22 * bounce, -.24 * fade + .023 * Math.sin(11.6 * t) - .08 * wind + .12 * bounce,
              -.84 * fade - .59 * bounce);
          } else if (item.id === 'zapDrone') {
            pivot.rotation.y = Math.PI * 2 * fade - .39 + .19 * Math.sin(t * 2);
            pivot.rotation.z = .16 * Math.sin(p * Math.PI * 3) * fade;
            pivot.position.y = .036 * Math.sin(5 * t);
          } else {
            pivot.rotation.y = -.41 + .32 * Math.sin(t * 1.9);
            pivot.rotation.z = .21 * Math.cos(t * 2.6);
            pivot.position.y = .12 * Math.sin(2.6 * t);
          }
        };
        this.free = () => rig.dispose();
      }
      this.stage.scene.add(this.pivot);
      this.stage.camera.position.z = 1 / Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2));
    }

    if (shelf === 'weapons') {
      // Fragments leave the impact point in streaks, then the four larger stars hold the silhouette.
      for (let i = 0; i < 18; i++) {
        const shard = el('i', 'bf-intro-shard', art);
        shard.style.setProperty('--angle', (i * 20 + (i % 3) * 6) + 'deg');
        shard.style.setProperty('--distance', (38 + i % 5 * 6) + 'cqw');
      }
      for (let i = 0; i < 4; i++) el('i', 'bf-intro-star', art);
    }

    const copy = el('div', 'bf-intro-copy', root);
    const [symbol, words] = BANNERS[shelf];
    const banner = el('div', 'bf-intro-banner', copy);
    banner.id = 'bf-intro-kind';
    icon(symbol, '', banner);
    el('span', '', banner).textContent = !fresh ? theme.title.toUpperCase() : words;
    const name = el('h2', 'bf-intro-name', copy);
    name.id = 'bf-intro-name';
    name.textContent = item.name;
    name.classList.toggle('bf-intro-short', item.name.length <= 6);
    const line = el('p', 'bf-intro-line', copy);
    line.id = 'bf-intro-line';
    line.textContent = item.line;
    if (shelf === 'sidekicks') {
      const seconds = sidekickById(item.id).fireInterval;
      line.textContent += ` Attacks every ${seconds} seconds.`;
    }
    if (shelf === 'weapons' && !calm) {
      const parts = Object.keys(weaponById(item.id).recipe);
      for (const [i, part] of parts.entries()) {
        const piece = icon(part, 'bf-intro-part', art);
        const angle = i * Math.PI * 2 / parts.length - 0.75;
        piece.style.setProperty('--x', Math.cos(angle) * 38 + 'cqw');
        piece.style.setProperty('--y', Math.sin(angle) * 38 + 'cqw');
      }
    }
    const buttons = el('div', 'bf-intro-buttons', copy);
    const done = menuButton(fresh ? 'GOT IT!' : 'BACK', close, { tone: 'sun', size: 'xl', className: 'bf-intro-done', parent: buttons });
    done.dataset.back = '';
    const take = shelf === 'weapons' ? takes[item.id] : undefined;
    const endFight = () => {
      if (!this.show) return;
      this.show.dispose();
      this.show = undefined;
      if (this.pivot) this.pivot.visible = true;
      else this.stage.setFightersVisible(true);
    };
    const duel = duels[item.id];
    const cut = duelTime(item.id);
    this.story = new IntroStory(root, item.id, calm, () => {
      this.age = 0;
      endFight();
      this.stage.restartEntrance(REVEAL);
      this.fly?.(0, 0);
      this.stage.update(0);
      done.focus({ preventScroll: true });
    }, close, take && {
      seconds: take.seconds ?? ACTION_SECONDS,
      name: item.name,
      title: take.goal,
      start: () => {
        if (this.pivot) this.pivot.visible = false;
        this.show = new WeaponShow(weaponById(item.id), this.stage.camera, settings, calm);
        this.stage.scene.add(this.show.scene);
        this.render();
      },
    }, duel && {
      at: cut, line: duel.line,
      start: () => {
        this.stage.setFightersVisible(false);
        this.show = new WeaponShow(item.id, this.stage.camera, settings, calm);
        this.stage.scene.add(this.show.scene);
        this.render();
      },
      end: t => {
        endFight();
        this.age = t;
        this.stage.restartEntrance(t);
        this.stage.update(0);
      },
    }, this.dragon && {
      mouth: this.dragon.mouth,
      still: t => {
        const frame = storyFrame(item.id, t);
        this.age = t;
        this.flap!(t, 0);
        this.pivot!.rotation.set(0, frame.yaw, frame.tilt);
        this.pivot!.position.set(0, 0, 0);
      },
    });
    if (take) {
      menuButton('ACTION', () => this.story.playAction(), {
        tone: 'grape', className: 'bf-intro-action', parent: buttons,
      }).setAttribute('aria-label', 'Watch the weapon in action');
    }
    const replay = menuButton('', () => {
      this.age = 0;
      this.stage.restartEntrance();
      this.story.start();
      art.classList.remove('bf-intro-finish');
      // Completed entrance animations are no longer in getAnimations().
      root.classList.add('bf-intro-reset');
      void root.offsetWidth;
      root.classList.remove('bf-intro-reset');
      this.update(0);
    }, { iconName: 'again', className: 'bf-icon-button bf-intro-replay', tone: 'grape', parent: buttons });
    replay.setAttribute('aria-label', 'Replay intro');
    this.update(0);
    this.render();
  }

  update(dt: number): void {
    if (this.calm) return;
    if (this.show) {
      this.show.update(dt);
      this.story.update(dt);
      return;
    }
    if (this.story.active) {
      this.age += dt;
      if (this.pivot) {
        this.flap?.(this.age, dt);
        const frame = storyFrame(this.root.dataset.intro!, this.age);
        this.pivot.rotation.set(0, frame.yaw, frame.tilt);
        this.pivot.position.set(0, 0, 0);
      }
      this.stage.update(dt);
      this.story.update(dt);
      return;
    }
    if (!this.pivot && this.age >= this.enterAt && this.age < this.finishAt + .4) dt *= .66;
    const previous = this.age;
    this.age += dt;
    const t = this.age;
    if (this.pivot) {
      if (this.shelf === 'weapons') {
        const wind = Math.max(0, 1 - Math.max(0, t - .19) / (this.enterAt - .19)) ** 3;
        // Start deeper in the shot so long tips stay in frame during the turn.
        this.pivot.position.z = -1.45 * wind;
        this.pivot.rotation.y = -wind * Math.PI * 1.8 + Math.sin(t * 1.7) * 0.21;
        this.pivot.rotation.z = -wind * 0.95 + Math.sin(t * 2.3) * 0.04;
        this.pivot.position.y = Math.sin(t * 2.3) * 0.035;
      } else {
        this.fly?.(t, dt);
      }
    } else if (previous < this.enterAt && t >= this.enterAt) {
      this.stage.play('hit');
    } else if (previous < this.finishAt && t >= this.finishAt) {
      this.root.querySelector('.bf-intro-art')?.classList.add('bf-intro-finish');
    }
    this.stage.update(dt);
  }

  render(): void {
    const chapter = this.root.dataset.chapter ?? 'title';
    if (this.calm && this.drawnChapter === chapter && !this.stage.measure()) return;
    this.drawnChapter = chapter;
    if (this.show) {
      this.stage.measure();
      this.show.draw(() => {
        if (this.root.dataset.intro === 'volt') this.story.connectGrid(this.show!);
        this.stage.render(true);
      });
    } else if (this.acting) {
      this.stage.measure();
      const time = this.story.active ? this.age : REVEAL + this.age;
      this.acting.draw(time, () => {
        this.effects?.draw(time);
        if (this.root.dataset.intro === 'volt' && time >= 4.5 && time < 5.6) {
          this.story.aimCharge(this.acting!.handPoint(this.stage.camera), time);
        }
        if (this.root.dataset.intro === 'ace' && this.story.active && time >= 4.45 && time <= 7.5) {
          this.story.aimLasso(this.acting!.handPoint(this.stage.camera), time);
        }
        if (this.dragon && this.story.active) this.story.aimFlight();
        this.stage.render(true);
      });
    } else this.stage.render();
  }

  dispose(): void {
    this.show?.dispose();
    this.story.dispose();
    this.effects?.dispose();
    this.acting?.dispose();
    this.free?.();
    this.stage.dispose();
    this.root.remove();
  }
}

/** The parent keeps its exact selection, scroll and animation time while the intro borrows the canvas. */
export function showIntro(game: Game, root: HTMLElement, stage: MenuStage, trigger: HTMLElement | null,
  shelf: Shelf, item: Prize, fresh: boolean): void {
  if (root.inert || !root.isConnected) return;
  let intro: MarketIntro;
  game.screens.push({
    enter() {
      intro = new MarketIntro(shelf, item, calmMotion(game), () => game.screens.pop(), fresh, game.save.settings);
      root.inert = true;
    },
    update(_game, dt) { intro.update(dt); },
    render() { intro.render(); },
    exit() {
      stage.mount();
      intro.dispose();
      root.inert = false;
      stage.render();
      trigger?.focus({ preventScroll: true });
    },
  });
}

export function fighterIntro(game: Game, root: HTMLElement, stage: MenuStage, fresh: boolean) {
  return (id: string, trigger: HTMLButtonElement) => {
    const def = characterById(id);
    showIntro(game, root, stage, trigger, 'fighters', {
      id, name: def.name, line: def.tagline,
    }, fresh);
  };
}
