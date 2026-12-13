import type { StoryCue } from '../audio/sfx';
import type { BossId } from '../data/types';
import type { ActingGesture } from './storyMotion';

export type Shot = 'wide' | 'hero' | 'boss' | 'then' | 'now' | 'action';
type Line = readonly [
  start: number,
  speaker: 'hero' | 'boss' | 'guest',
  text: string,
  shot: Shot,
  gesture: ActingGesture,
];
type Action = [seconds: number, pose: ActingGesture];
interface Script {
  title: string;
  accent: string;
  guest?: { id: string; name: string };
  lines: Line[];
  actions: Action[];
  sounds: [time: number, cue: StoryCue][];
  payoff: number;
  seconds: number;
}

// Let the listener respond after the cut. Stunts replace the conversational
// poses during their own interval, so a line change can't interrupt a jump.
function direct(script: Script): Script {
  const first = script.actions[0]![0];
  const last = script.actions[script.actions.length - 1]![0];
  const dialogue: Action[] = [];
  for (const [time, , , , pose] of script.lines) {
    const at = time === 0 ? 0 : time + 0.65;
    if (at < first || at > last) dialogue.push([at, pose]);
  }
  return { ...script, actions: [...dialogue, ...script.actions].sort((a, b) => a[0] - b[0]) };
}

export function panelAt(story: Script, time: number) {
  const next = story.lines.findIndex(([start]) => start > time + 1e-8);
  return next < 0 ? story.lines.length - 1 : Math.max(0, next - 1);
}

export function actingAt(id: BossId, time: number) {
  const { actions, seconds } = bossStories[id];
  const next = actions.findIndex(([t]) => t > time);
  const [start, from] = actions[next < 0 ? actions.length - 1 : Math.max(0, next - 1)]!;
  const [end, to] = actions[next] ?? [seconds, from];
  const duration = Math.min(end - start, 1.38);
  const amount = duration > 0 ? Math.min(1, Math.max(0, 1 - (end - time) / duration)) : 1;
  return { from, to, amount };
}

export const bossStories: Record<BossId, Script> = {
  skeletonKing: direct({
    title: 'The offbeat king',
    accent: '#ffda61',
    guest: { id: 'skeleton', name: 'Pip' },
    seconds: 48,
    payoff: 33,
    lines: [
      [0, 'boss', 'Battalion! Fall in! ...Where did everybody go?', 'wide', 'guard'],
      [3.6, 'guest', 'We’re a band, Your Majesty. We liked being a band.', 'hero', 'listen'],
      [7.5, 'hero', 'Pip, there’s a boot print in your drum.', 'hero', 'bow'],
      [10.7, 'boss', 'That is a very royal footprint.', 'boss', 'watch'],
      [13.7, 'boss', 'They laughed at my dancing. Even the bats.', 'then', 'listen'],
      [17.5, 'boss', 'So I stomped the music flat. Nobody laughs at an army.', 'boss', 'watch'],
      [21.6, 'guest', 'I liked your dance. I was trying to play along.', 'wide', 'look'],
      [25.4, 'hero', 'That funny little skip? Pip, give me two taps.', 'hero', 'point'],
      [29, 'guest', 'On what?', 'wide', 'scan'],
      [31.5, 'boss', 'My cape will do. Here, Pip. You lead.', 'action', 'bow'],
      [35, 'hero', 'Left, left, oops! Left, left, oops!', 'wide', 'stomp'],
      [38.5, 'guest', 'Look! Even the bats are doing the oops!', 'now', 'lift'],
      [42, 'boss', 'Pip? May I join your band?', 'boss', 'watch'],
      [45, 'guest', 'Only if you do the oops.', 'wide', 'wave'],
    ],
    actions: [
      [30, 'watch'],
      [31.6, 'bow'],
      [32.8, 'listen'],
      [33.4, 'stomp'],
      [33.8, 'coil'],
      [34.2, 'stomp'],
      [34.6, 'brace'],
      [35.2, 'wave'],
      [36, 'stomp'],
      [36.5, 'coil'],
      [37.1, 'stomp'],
      [38, 'lift'],
    ],
    sounds: [
      [32.8, 'flutter'],
      ...Array.from({ length: 16 }, (_, i): [number, StoryCue] => [33 + i * 0.375, 'drum']),
      [45.7, 'drum'],
      [46.075, 'drum'],
      [46.825, 'drum'],
    ],
  }),
  giantGhost: direct({
    title: 'One last ferry',
    accent: '#78f5ee',
    guest: { id: 'ghost', name: 'Boo' },
    seconds: 48,
    payoff: 31,
    lines: [
      [0, 'boss', 'You beat me. You still can’t see the way out.', 'wide', 'brace'],
      [3.7, 'guest', 'Captain? The ferry’s going in circles!', 'then', 'scan'],
      [7.3, 'hero', 'You blew out the lights. Those are your passengers!', 'hero', 'point'],
      [11.4, 'boss', 'I take them home. Then it’s just me on a cold deck.', 'boss', 'listen'],
      [15.6, 'boss', 'So I hid the shore in fog. Nobody leaves a lost ship.', 'wide', 'bow'],
      [19.4, 'guest', 'I came back to ask if I could be your first mate.', 'hero', 'look'],
      [23.3, 'guest', 'I’ve been right here, bumping into the same lamp.', 'wide', 'scan'],
      [27.3, 'hero', 'I’ll light one lamp. Can you clear a path to shore?', 'action', 'spark'],
      [31, 'boss', 'All that fog is mine. One BIG breath...', 'boss', 'brace'],
      [34.6, 'boss', 'Lights up! Everybody gets to go home.', 'wide', 'lift'],
      [38, 'guest', 'There’s the dock, Captain! Everybody off!', 'now', 'wave'],
      [41.3, 'boss', 'First mate, do you know any songs?', 'boss', 'listen'],
      [44.7, 'guest', 'One. It’s ninety verses long.', 'wide', 'wave'],
    ],
    actions: [
      [25, 'gather'],
      [26.85, 'spark'],
      [27.8, 'lift'],
      [29.4, 'reach'],
      [30.9, 'brace'],
      [33.7, 'coil'],
      [34.8, 'release'],
      [36, 'wave'],
    ],
    sounds: [
      [4.2, 'lowBell'],
      [22.7, 'drum'],
      [24.7, 'drum'],
      [26.9, 'twinkle'],
      [31.5, 'breeze'],
      [33.9, 'breeze'],
      [34.6, 'twinkle'],
      [35, 'twinkle'],
      [35.4, 'twinkle'],
      [38.4, 'highBell'],
    ],
  }),
  giantEagle: direct({
    title: 'The crash pile',
    accent: '#ffe185',
    guest: { id: 'miniEagle', name: 'Pico' },
    seconds: 48,
    payoff: 32,
    lines: [
      [0, 'boss', 'Stay back! Nobody takes my nest apart!', 'wide', 'guard'],
      [3.5, 'hero', 'Your nest has mittens. And somebody’s sock.', 'hero', 'bow'],
      [7.1, 'guest', 'It’s my crash pile. I keep landing on my beak.', 'hero', 'listen'],
      [10.6, 'boss', 'Last time he fell, I was one wingbeat too late.', 'boss', 'watch'],
      [14.5, 'boss', 'I swooped down and took every quilt in the village.', 'then', 'scan'],
      [18.6, 'guest', 'Dad, the village is freezing. And I’m still scared.', 'boss', 'bow'],
      [22.2, 'hero', 'What if you catch the wind instead of catching Pico?', 'wide', 'fan'],
      [26.2, 'boss', 'A little lift? I can do that.', 'boss', 'look'],
      [28.6, 'hero', 'Copy me, Pico! Bend. Hop. Squish!', 'action', 'coil'],
      [31.1, 'guest', 'Bend... hop... Dad! I’m doing a LOOP!', 'action', 'look'],
      [36, 'guest', 'I landed! On the ground! On PURPOSE!', 'wide', 'wave'],
      [39.3, 'boss', 'Quilts going home! I’ll take the whole pile.', 'now', 'salute'],
      [43, 'boss', 'Wait. Where did that sock go?', 'wide', 'scan'],
      [45.6, 'guest', 'Dad. Your HEAD.', 'boss', 'point'],
    ],
    actions: [
      [28.5, 'point'],
      [29.3, 'coil'],
      [29.75, 'release'],
      [30.25, 'coil'],
      [30.8, 'reach'],
      [32.2, 'look'],
      [34, 'point'],
      [35.5, 'wave'],
      [36.3, 'point'],
      [37.3, 'wave'],
    ],
    sounds: [
      [1.2, 'flutter'],
      [15, 'breeze'],
      [29.5, 'flutter'],
      [30.3, 'drum'],
      [31.1, 'breeze'],
      [31.42, 'flutter'],
      [32.99, 'twinkle'],
      [34.86, 'drum'],
      [39.7, 'flutter'],
      [45.7, 'pop'],
    ],
  }),
  lavaGolem: direct({
    title: 'The last kernel',
    accent: '#ffcd64',
    guest: { id: 'magmaSlimeSmall', name: 'Ember' },
    seconds: 48,
    payoff: 33,
    lines: [
      [0, 'boss', 'Something smells like... butter?', 'wide', 'scan'],
      [3, 'guest', 'Your stomps popped the WHOLE cornfield!', 'then', 'brace'],
      [6.5, 'hero', 'That was the seed corn. What will they plant now?', 'hero', 'bow'],
      [10.4, 'boss', 'I burned the supper table. They never asked me back.', 'boss', 'listen'],
      [14.3, 'boss', 'No harvest, no supper. Then we’re ALL left out.', 'wide', 'watch'],
      [18.2, 'guest', 'I saved one. I’m too little to pop it.', 'hero', 'look'],
      [21.5, 'boss', 'Give it here! I’ll... oh.', 'boss', 'guard'],
      [24.3, 'hero', 'Ember, plant it. Big guy, hold out your hands.', 'action', 'gather'],
      [27.6, 'hero', 'Just enough warmth to hatch a baby bird.', 'hero', 'bow'],
      [31.4, 'boss', 'Just a tiny flame? I’ve never done tiny before.', 'action', 'watch'],
      [34.4, 'guest', 'A sprout! We can grow the whole field back!', 'wide', 'lift'],
      [38, 'boss', 'I’ll tend it. Every day. Even if I eat alone.', 'now', 'salute'],
      [42, 'guest', 'Alone? I brought supper.', 'hero', 'look'],
      [44.6, 'boss', 'Please don’t say popcorn.', 'wide', 'wave'],
    ],
    actions: [
      [24.3, 'gather'],
      [26.5, 'point'],
      [27.4, 'coil'],
      [28.4, 'bow'],
      [29.4, 'watch'],
      [31, 'listen'],
      [32.9, 'coil'],
      [34, 'lift'],
      [35.2, 'look'],
    ],
    sounds: [
      [3.3, 'pop'],
      [3.72, 'pop'],
      [3.94, 'pop'],
      [4.21, 'pop'],
      [22, 'drum'],
      [28.4, 'drum'],
      [32.2, 'flutter'],
      [33.2, 'twinkle'],
      [35, 'flutter'],
      [45.9, 'pop'],
    ],
  }),
  galeCrab: direct({
    title: 'Open claw',
    accent: '#70f2ed',
    seconds: 48,
    payoff: 34,
    lines: [
      [0, 'boss', 'No more kites. I cut the very last string.', 'wide', 'guard'],
      [3.5, 'hero', 'The kids spent all spring on those!', 'then', 'scan'],
      [6.6, 'boss', 'Every year they ask me to fly one.', 'boss', 'listen'],
      [10, 'boss', 'Every year I try to hold on and... snip.', 'wide', 'watch'],
      [13.5, 'boss', 'I couldn’t bear another snip. So I snipped them all.', 'boss', 'brace'],
      [17.4, 'hero', 'Hang on. Look at the face on this one.', 'hero', 'bow'],
      [20.6, 'boss', 'Big claws. Crooked grin. Is that... me?', 'action', 'point'],
      [24, 'hero', 'It says “For our friend. Loop goes over your claw.”', 'hero', 'lift'],
      [28, 'boss', 'They made me one I can’t cut.', 'boss', 'watch'],
      [31, 'boss', 'My sail has silk to spare. Let’s mend theirs first.', 'action', 'gather'],
      [35, 'hero', 'I’ve got the loop. Give us a breeze!', 'wide', 'release'],
      [38.2, 'boss', 'Steady now... easy does it...', 'action', 'reach'],
      [41, 'hero', 'Every kite in the port is flying!', 'now', 'wave'],
      [44.4, 'boss', 'I’m holding on! Not one single snip!', 'wide', 'wave'],
    ],
    actions: [
      [30, 'gather'],
      [31.8, 'draw'],
      [33, 'reach'],
      [34.4, 'coil'],
      [35.3, 'lift'],
      [36.1, 'release'],
      [38.7, 'point'],
      [40.4, 'look'],
    ],
    sounds: [
      [1, 'drum'],
      [12.7, 'pop'],
      [21, 'twinkle'],
      [32, 'flutter'],
      [33.4, 'flutter'],
      [34, 'twinkle'],
      [35.4, 'breeze'],
      [37.1, 'breeze'],
      [39.5, 'flutter'],
      [41.4, 'breeze'],
    ],
  }),
  bellBloom: direct({
    title: 'The quiet beat',
    accent: '#ffaed9',
    seconds: 48,
    payoff: 34,
    lines: [
      [0, 'boss', 'Ding! Dong! Again! Wake UP!', 'wide', 'brace'],
      [3, 'hero', 'It’s midnight. You woke the whole valley.', 'then', 'scan'],
      [6.6, 'boss', 'Every spring, Mum rang the garden awake.', 'boss', 'listen'],
      [10.2, 'boss', 'This is my first spring without her.', 'boss', 'watch'],
      [13.7, 'boss', 'I cracked her little bell. I can’t get it right.', 'wide', 'bow'],
      [17.5, 'hero', 'You’ve played every note. Did she ever stop?', 'hero', 'listen'],
      [21.1, 'boss', 'After the second ding. She’d lean down, like this.', 'boss', 'bow'],
      [25, 'hero', 'Let’s try it her way. Then listen.', 'wide', 'point'],
      [28, 'boss', 'Ding... dong...', 'action', 'listen'],
      [30.5, 'boss', '', 'action', 'bow'],
      [33.6, 'hero', 'Bonk! That little bud rang your cracked bell!', 'action', 'look'],
      [37.4, 'boss', 'Oh, Mum. You were waiting for them to play back.', 'boss', 'watch'],
      [41.3, 'boss', 'Sleep tight, valley. I’ll wait till sunrise.', 'wide', 'salute'],
      [44.8, 'boss', 'Your turn, little ones.', 'now', 'lift'],
    ],
    actions: [
      [24, 'bow'],
      [25.4, 'point'],
      [27, 'watch'],
      [28.8, 'listen'],
      [31.8, 'bow'],
      [33.6, 'look'],
      [34.6, 'wave'],
      [36.4, 'listen'],
    ],
    sounds: [
      [0.2, 'highBell'],
      [0.6, 'lowBell'],
      [1, 'highBell'],
      [1.3, 'lowBell'],
      [1.5, 'highBell'],
      [1.7, 'lowBell'],
      [28.3, 'highBell'],
      [29.52, 'lowBell'],
      [33.24, 'bonk'],
      [45, 'highBell'],
      [45.65, 'lowBell'],
      [46.35, 'bonk'],
    ],
  }),
  orbitOwl: direct({
    title: 'The way home',
    accent: '#b9beff',
    guest: { id: 'frostGhost', name: 'Flurry' },
    seconds: 57,
    payoff: 41,
    lines: [
      [0, 'boss', 'You can have the tower. The stars stay with me.', 'wide', 'guard'],
      [4, 'guest', 'Please, I only need one. The North Star.', 'hero', 'listen'],
      [7.4, 'guest', 'We follow it across the ice. My family’s out there.', 'then', 'scan'],
      [11.5, 'hero', 'Owl? Your wing is leaking light.', 'boss', 'point'],
      [14.6, 'boss', 'One little star fell. I caught her just in time.', 'boss', 'watch'],
      [18.5, 'boss', 'So I pulled down every star. No more falling.', 'wide', 'look'],
      [22.3, 'hero', 'Look at the little one. She’s fading in there.', 'action', 'reach'],
      [26, 'boss', 'I keep watch all night. What if I miss one?', 'boss', 'bow'],
      [29.7, 'guest', 'On the ice, we tie our scarves together.', 'hero', 'gather'],
      [33.2, 'hero', 'Here. Two lights. I’ll hold this end.', 'action', 'spark'],
      [36.7, 'boss', 'If one slips... the others will catch her.', 'wide', 'reach'],
      [40.3, 'boss', 'All right, little lights. Back to work. Together!', 'action', 'lift'],
      [44.3, 'guest', 'There’s north! Look, they’re coming!', 'now', 'wave'],
      [47.7, 'boss', 'The smallest one is leading them home.', 'wide', 'look'],
      [51, 'boss', 'And who watches the sky while I sleep?', 'boss', 'listen'],
      [54.5, 'guest', 'We do. My family takes turns. Goodnight, Owl.', 'wide', 'wave'],
    ],
    actions: [
      [30, 'look'],
      [32.5, 'gather'],
      [33.7, 'spark'],
      [34.8, 'lift'],
      [36.4, 'reach'],
      [38, 'brace'],
      [39.5, 'coil'],
      [40.9, 'release'],
      [42.3, 'lift'],
      [43.7, 'look'],
    ],
    sounds: [
      [11.7, 'twinkle'],
      [15.3, 'flutter'],
      [23, 'lowBell'],
      [33.8, 'twinkle'],
      [35, 'twinkle'],
      [39.8, 'breeze'],
      [40.9, 'drum'],
      [41.34, 'twinkle'],
      [41.78, 'flutter'],
      [42.22, 'pop'],
      [42.66, 'breeze'],
      [43.1, 'highBell'],
      [43.54, 'twinkle'],
      [48, 'twinkle'],
    ],
  }),
};
