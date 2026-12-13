import type { StoryCue } from '../audio/sfx';
import type { BossId } from '../data/types';
import type { ActingGesture } from './storyMotion';

type Line = readonly [speaker: 'hero' | 'boss' | 'guest', text: string];
type Action = readonly [seconds: number, pose: ActingGesture];
interface Story {
  title: string;
  accent: string;
  guest?: { id: string; name: string };
  lines: [Line, Line, Line, Line, Line];
  actions: Action[];
  payoff: number;
  sounds: readonly (readonly [time: number, cue: StoryCue])[];
}

// Five illustrated panels, on the same clock as the fighter's entrance music.
export const LINE_SECONDS = 3.2;
export const STORY_SECONDS = 5 * LINE_SECONDS;
export const bossStories: Record<BossId, Story> = {
  skeletonKing: {
    title: 'The midnight band', accent: '#ffda61', guest: { id: 'skeleton', name: 'Pip' },
    lines: [
      ['boss', 'Quiet! My littlest knight has a solo.'],
      ['guest', 'My knees keep knocking. Everybody can hear!'],
      ['hero', 'I hear a beat. Can I stomp along?'],
      ['guest', 'One, two... one, two, THREE!'],
      ['boss', 'Pip, you’re promoted to royal drummer!'],
    ],
    actions: [[0,'brace'],[1,'scan'],[3,'listen'],[5,'bow'],[6.8,'point'],[7.4,'stomp'],[7.8,'coil'],[8.4,'stomp'],[8.8,'coil'],[9.5,'lift'],[10,'watch'],[12,'wave'],[14,'salute'],[15,'wave']],
    sounds: Array.from({ length: 12 }, (_, i) => [9.6 + i * Math.PI / 10.65, 'drum'] as const),
    payoff: 9.6,
  },
  giantGhost: {
    title: 'A little night light', accent: '#78f5ee', guest: { id: 'ghost', name: 'Boo' },
    lines: [
      ['boss', 'Wait! Did you hear that tiny “boo”?'],
      ['guest', 'I lost my crew. I’m scared of the dark.'],
      ['hero', 'Follow my light. I’ll stay right here.'],
      ['guest', 'Captain! I found you!'],
      ['boss', 'And I was scared to sail without you.'],
    ],
    actions: [[0,'scan'],[1,'listen'],[3.2,'look'],[4.3,'bow'],[6.2,'gather'],[7.2,'spark'],[8.6,'lift'],[10.2,'point'],[12,'watch'],[14,'wave']],
    sounds: [[7.25, 'twinkle']],
    payoff: 7.25,
  },
  giantEagle: {
    title: 'First flight', accent: '#ffe185', guest: { id: 'miniEagle', name: 'Pico' },
    lines: [
      ['boss', 'We can’t fly home. Pico won’t take off.'],
      ['guest', 'What if I forget how to land?'],
      ['hero', 'Bend your knees. Hop! I’ll go first.'],
      ['guest', 'I’m flying! Look, no... feet!'],
      ['boss', 'Perfect landing. Now teach me that loop!'],
    ],
    actions: [[0,'look'],[2,'listen'],[4,'listen'],[5,'watch'],[6.3,'point'],[7.1,'coil'],[7.55,'release'],[8.05,'coil'],[8.6,'reach'],[10,'look'],[11.8,'point'],[13.3,'wave'],[14.1,'point'],[15.1,'wave']],
    sounds: [[8.9, 'flutter'], [9.22, 'flutter'], [10.79, 'twinkle']],
    payoff: 9.8,
  },
  lavaGolem: {
    title: 'The last kernel', accent: '#ffcd64', guest: { id: 'magmaSlimeSmall', name: 'Ember' },
    lines: [
      ['boss', 'Oh no! That was our last corn kernel.'],
      ['guest', 'I tried to pop it. I’m too little.'],
      ['hero', 'A little heat is just right. Try again!'],
      ['guest', 'POP! Did I do that?'],
      ['boss', 'You did! We’re going to need a bigger bowl.'],
    ],
    actions: [[0,'brace'],[1.4,'scan'],[3.2,'bow'],[5,'listen'],[6.5,'gather'],[7.4,'point'],[8.6,'watch'],[9.6,'brace'],[10.2,'lift'],[11.6,'look'],[13,'wave'],[15,'salute']],
    sounds: [[9.7, 'pop']],
    payoff: 9.7,
  },
  galeCrab: {
    title: 'Special delivery', accent: '#70f2ed',
    lines: [
      ['boss', 'I pinched the mail kite. Now it won’t fly!'],
      ['hero', 'What’s in that last letter?'],
      ['boss', 'A birthday wish for my sister. I wrote it.'],
      ['hero', 'You make the breeze. I’ll give it a lift!'],
      ['boss', 'There it goes! Happy birthday, little sis!'],
    ],
    actions: [[0,'watch'],[1,'bow'],[3.4,'point'],[4.4,'listen'],[6.2,'watch'],[8,'salute'],[9.4,'coil'],[10.4,'release'],[11,'lift'],[12.2,'look'],[13.4,'wave']],
    sounds: [[10.4, 'breeze']],
    payoff: 10.4,
  },
  bellBloom: {
    title: 'The missing chime', accent: '#ffaed9',
    lines: [
      ['boss', 'The garden clock forgot its last note.'],
      ['hero', 'Let’s listen. High, low... then what?'],
      ['boss', 'I can’t remember. The buds won’t open!'],
      ['hero', 'What if the last note is both together?'],
      ['boss', 'Good morning, sleepyheads!'],
    ],
    actions: [[0,'scan'],[1.2,'look'],[3.3,'listen'],[4,'point'],[4.8,'listen'],[6,'watch'],[7.6,'bow'],[9.3,'gather'],[10.4,'lift'],[11.6,'look'],[13,'wave'],[15,'salute']],
    sounds: [[3.9, 'highBell'], [5, 'lowBell'], [10.4, 'highBell'], [10.4, 'lowBell']],
    payoff: 10.4,
  },
  orbitOwl: {
    title: 'A sky for everyone', accent: '#b9beff',
    lines: [
      ['boss', 'I hid the stars. One fell last night.'],
      ['hero', 'You were keeping them safe?'],
      ['boss', 'But now nobody can find the way home.'],
      ['hero', 'Then let’s give them a sky to hold on to.'],
      ['boss', 'A constellation! They can hold each other.'],
    ],
    actions: [[0,'look'],[2,'watch'],[3.3,'listen'],[5.7,'look'],[7.4,'bow'],[9.3,'gather'],[10.2,'release'],[11,'lift'],[12.7,'point'],[14.1,'look'],[15.2,'wave']],
    sounds: [[12.1, 'twinkle'], [12.62, 'twinkle'], [13.14, 'twinkle']],
    payoff: 10.2,
  },
};

// Frame boundaries must drive both the camera and the text, including after a seek.
export function panelAt(time: number) {
  return Math.min(STORY_SECONDS / LINE_SECONDS - 1, Math.floor((time + 1e-8) / LINE_SECONDS));
}

export function actingAt(id: BossId, time: number) {
  const keys = bossStories[id].actions;
  const next = keys.findIndex(([t]) => t > time);
  const [start, from] = keys[next < 0 ? keys.length - 1 : Math.max(0, next - 1)]!;
  const [end, to] = keys[next] ?? [STORY_SECONDS, from];
  return { from, to, amount: Math.min(1, Math.max(0, (time - start) / (end - start))) };
}
