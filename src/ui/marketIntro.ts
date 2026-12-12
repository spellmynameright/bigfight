import * as THREE from 'three';
import { characterById } from '../data/characters';
import { sidekickById } from '../data/sidekicks';
import { weaponById } from '../data/weapons';
import { subjectById } from '../mockup/styles/catalog';
import { buildApprovedRig } from '../rigs/ApprovedRig';
import { buildWeaponModel } from '../rigs/weaponBuilders';
import { el, uiRoot } from './dom';
import { icon } from './icons';
import { menuButton } from './menuKit';
import { disposeWeapon, MenuStage } from './menuStage';
import { tippedPrize } from './portraits';
import './marketIntro.css';

const BANNERS = {
  weapons: ['sword', 'WEAPON CRAFTED!'],
  fighters: ['crown', 'NEW FIGHTER!'],
  sidekicks: ['sidekick', 'NEW SIDEKICK!'],
} as const;

type Shelf = keyof typeof BANNERS;
interface Prize { id: string; name: string; line: string; color: string }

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
  private readonly root = uiRoot('bf-menu bf-market-intro');
  private readonly stage: MenuStage;
  private readonly pivot?: THREE.Group;
  private readonly fly?: (time: number, dt: number) => void;
  private readonly free?: () => void;
  private age = 0;
  private finishAt = Infinity;

  constructor(private readonly shelf: Shelf, item: Prize, private readonly calm: boolean, close: () => void) {
    const root = this.root;
    root.dataset.shelf = shelf;
    root.style.setProperty('--prize', item.color);
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'bf-intro-kind bf-intro-name');
    root.setAttribute('aria-describedby', 'bf-intro-line');

    const art = el('div', 'bf-intro-art', root);
    art.setAttribute('aria-hidden', 'true');
    el('div', 'bf-intro-rays', art);
    el('div', 'bf-intro-burst', art);
    const host = el('div', 'bf-intro-hero', art);
    this.stage = new MenuStage(host, { calm, aimedOutside: shelf !== 'fighters' });
    if (shelf === 'fighters') {
      this.stage.fighter(item.id, { ring: false, pose: 'stance', turn: 0.38, already: true, scale: 1.03 });
      const def = characterById(item.id);
      const last = def.combo[def.combo.length - 1]!;
      this.finishAt = 0.42 + def.combo.slice(0, -1).reduce((t, hit) => t + hit.windup + hit.active + hit.recover, last.windup);
      art.style.setProperty('--finish', '#' + def.palette.accent.toString(16).padStart(6, '0'));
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
        this.fly = (time, dt) => {
          rig.setPose({ motion: { kind: companion.builder === 'dragon' ? 'run' : 'ready', time } }, 1);
          rig.update(dt);
        };
        this.fly(0, 0);
        this.pivot = centre(facing, companion.builder === 'dragon' ? 1.16 : 1.29);
        this.free = () => rig.dispose();
      }
      this.stage.scene.add(this.pivot);
      this.stage.camera.position.z = 1 / Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2));
    }

    // Fragments leave the impact point in streaks, then the four larger stars hold the silhouette.
    for (let i = 0; i < 18; i++) {
      const shard = el('i', 'bf-intro-shard', art);
      shard.style.setProperty('--angle', (i * 20 + (i % 3) * 6) + 'deg');
      shard.style.setProperty('--distance', (38 + i % 5 * 6) + 'cqw');
    }
    for (let i = 0; i < 4; i++) el('i', 'bf-intro-star', art);

    const copy = el('div', 'bf-intro-copy', root);
    const [symbol, words] = BANNERS[shelf];
    const banner = el('div', 'bf-intro-banner', copy);
    banner.id = 'bf-intro-kind';
    icon(symbol, '', banner);
    el('span', '', banner).textContent = words;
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
    const done = menuButton('GOT IT!', close, { tone: 'sun', size: 'xl', className: 'bf-intro-done', parent: buttons });
    done.dataset.back = '';
    if (!calm) {
      const replay = menuButton('', () => {
        this.age = 0;
        art.classList.remove('bf-intro-finish');
        // Completed entrance animations are no longer in getAnimations().
        root.classList.add('bf-intro-reset');
        void root.offsetWidth;
        root.classList.remove('bf-intro-reset');
      }, { iconName: 'again', className: 'bf-icon-button bf-intro-replay', tone: 'grape', parent: buttons });
      replay.setAttribute('aria-label', 'Replay intro');
    }
    done.focus({ preventScroll: true });
    this.update(0);
    this.stage.render();
  }

  update(dt: number): void {
    if (this.calm) return;
    const previous = this.age;
    this.age += dt;
    const t = this.age;
    if (this.pivot) {
      const spinTime = Math.max(0, t - (this.shelf === 'weapons' ? 0.19 : 0));
      const wind = Math.max(0, 1 - spinTime / 0.67) ** 3;
      if (this.shelf === 'weapons') {
        // Start deeper in the shot so long tips stay in frame during the turn.
        this.pivot.position.z = -1.45 * wind;
        this.pivot.rotation.y = -wind * Math.PI * 1.8 + Math.sin(t * 1.7) * 0.21;
        this.pivot.rotation.z = -wind * 0.95 + Math.sin(t * 2.3) * 0.04;
        this.pivot.position.y = Math.sin(t * 2.3) * 0.035;
      } else {
        this.fly?.(t, dt);
        this.pivot.rotation.y = -wind * 1.6 + Math.sin(t * 2) * 0.23;
        this.pivot.rotation.z = wind * 0.72 + Math.sin(t * 3.4) * 0.06;
        this.pivot.position.y = Math.sin(t * 3.4) * 0.07 - Math.sin(wind * Math.PI) * 0.24;
      }
    } else if (previous < 0.42 && t >= 0.42) {
      this.stage.play('hit');
    } else if (previous < this.finishAt && t >= this.finishAt) {
      this.root.querySelector('.bf-intro-art')?.classList.add('bf-intro-finish');
    }
    this.stage.update(dt);
  }

  render(): void {
    if (!this.calm || this.stage.measure()) this.stage.render();
  }

  dispose(): void {
    this.free?.();
    this.stage.dispose();
    this.root.remove();
  }
}
