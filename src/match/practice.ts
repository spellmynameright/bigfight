import { LAUNCH_FIELD_Y, LAUNCH_LIMIT, LAUNCH_PAD_EDGE } from '../data/stages';
import type { Body } from '../physics/Body';
import type { StateIO } from '../net/snapshots';

export const WINDUP_FRAMES = 600;
export const LAUNCH_FRAMES = 1200;
export const POST_SPACING = 10;
export const LESSON_STEPS = 5;
export const LESSON_CELEBRATION_FRAMES = 22;

export interface PracticeState {
  readonly kind: 'launch' | 'lesson';
  /** A hit after the wind-up starts the run even before the bag crosses the pad. */
  launched: boolean;
  landed: boolean;
  /** 0 until the run ends. 1 = rest, 2 = limit, 3 = time. */
  finish: number;
  lessonStep: number;
  lessonFirstJump: boolean;
  lessonSince: number;
}

export function createPractice(kind: PracticeState['kind']): PracticeState {
  return { kind, launched: false, landed: false, finish: 0, lessonStep: 0, lessonFirstJump: false, lessonSince: 0 };
}

export function syncPractice(state: PracticeState, io: StateIO): void {
  state.launched = io.bool(state.launched);
  state.landed = io.bool(state.landed);
  state.finish = io.i32(state.finish);
  state.lessonStep = io.i32(state.lessonStep);
  state.lessonFirstJump = io.bool(state.lessonFirstJump);
  state.lessonSince = io.i32(state.lessonSince);
}

export function practiceKnockback(state: PracticeState, frame: number, base: number): number {
  if (state.kind === 'lesson') {
    return state.lessonStep < LESSON_STEPS - 1 ? base * 0.25 : Math.max(23, base);
  }
  // The spring inside the launch bag gives every move lift. Stronger hits
  // compress the stuffing further, up to the bag's speed limit.
  const full = Math.min(64, 42 + base * 0.37);
  return frame <= WINDUP_FRAMES ? full * 0.25 : full;
}

export function practiceLaunchAngle(angle: number): number {
  return 36 + (angle - 36) * 0.29;
}

export function keepBagOnPad(body: Body): void {
  const edge = LAUNCH_PAD_EDGE - body.halfW;
  if (body.pos.x > edge) {
    body.pos.x = edge;
    body.vel.x = Math.min(0, body.vel.x);
  } else if (body.pos.x < -edge) {
    body.pos.x = -edge;
    body.vel.x = Math.max(0, body.vel.x);
  }
}

export function bounceOnField(state: PracticeState, body: Body, fallSpeed: number): void {
  if (state.landed || !state.launched || !body.grounded || body.pos.y !== LAUNCH_FIELD_Y || fallSpeed <= 0) return;
  state.landed = true;
  body.vel.y = Math.min(8, Math.max(3, fallSpeed * 0.35));
  body.vel.x *= 0.78;
  body.grounded = false;
}

export function launchDistanceAt(body: Body): number {
  return Math.min(LAUNCH_LIMIT, body.pos.x) - LAUNCH_PAD_EDGE;
}

export function launchFinish(state: PracticeState, frame: number, body: Body): number {
  if (state.launched && body.pos.x >= LAUNCH_LIMIT) return 2;
  if (state.launched && body.grounded && Math.abs(body.vel.x) < 0.15 && body.vel.y === 0) return 1;
  return frame >= WINDUP_FRAMES + LAUNCH_FRAMES ? 3 : 0;
}

export interface LessonActions {
  moved: boolean;
  doubleJumped: boolean;
  attackedBag: boolean;
  usedWeapon: boolean;
  launchedBag: boolean;
}

export function advanceLesson(state: PracticeState, frame: number, actions: LessonActions): boolean {
  const step = state.lessonStep;
  if (step >= LESSON_STEPS || (step > 0 && frame - state.lessonSince < LESSON_CELEBRATION_FRAMES)) return false;
  const action = [actions.moved, actions.doubleJumped, actions.attackedBag, actions.usedWeapon, actions.launchedBag][step];
  if (!action) return false;
  state.lessonStep += 1;
  state.lessonSince = frame;
  return state.lessonStep === LESSON_STEPS;
}
