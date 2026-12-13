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

// The same cue starts each kernel's flight and its sound, even after a seek.
export const stompPops = [
  { at: 0.48, land: 1.46, flight: 1.11 },
  { at: 1.04, land: 2.98, flight: 1.23 },
  { at: 1.39, land: 2.15, flight: 0.94 },
];
export const harvestPops = [
  { at: 45.8, land: 1.38, flight: 1.22 },
  { at: 46.03, land: -0.83, flight: 1.05 },
  { at: 46.17, land: 0.66, flight: 0.94 },
  { at: 46.34, land: -0.45, flight: 1.09 },
  { at: 46.52, land: 0.22, flight: 0.9 },
];

export const bossStories: Record<BossId, Script> = {
  skeletonKing: direct({
    title: 'The offbeat king',
    accent: '#ffda61',
    guest: { id: 'skeleton', name: 'Pip' },
    seconds: 48,
    payoff: 33,
    lines: [
      [0, 'boss', 'I surrender! Just don’t let the band play!', 'wide', 'guard'],
      [3.6, 'guest', 'How can we? Somebody broke my drum!', 'hero', 'listen'],
      [7.5, 'hero', 'Pip, look! A boot print!', 'hero', 'bow'],
      [10.7, 'boss', 'My boot. I stomped on your drum.', 'boss', 'watch'],
      [13.7, 'boss', 'I was dancing. I tripped, hopped... WHOOPS!', 'then', 'listen'],
      [17.5, 'boss', 'They laughed. I got mad and banned music.', 'boss', 'watch'],
      [21.6, 'guest', 'That hop you did could be a dance move!', 'wide', 'look'],
      [25.4, 'hero', 'Let’s call it the Whoops! Hit it, Pip!', 'hero', 'point'],
      [29, 'guest', 'With a hole this big?', 'wide', 'scan'],
      [31.5, 'boss', 'Sorry, Pip. I’ll use my cape to fix it.', 'action', 'bow'],
      [35, 'hero', 'Two little hops, then a BIG hop! WHOOPS!', 'wide', 'stomp'],
      [38.5, 'guest', 'Even the bats are doing the Whoops!', 'now', 'lift'],
      [42, 'boss', 'Music’s back! May I have this dance?', 'boss', 'watch'],
      [45, 'guest', 'You lead, Your Majesty! WHOOPS!', 'wide', 'wave'],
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
    title: 'The lonely lighthouse',
    accent: '#78f5ee',
    guest: { id: 'ghost', name: 'Boo' },
    seconds: 48,
    payoff: 31,
    lines: [
      [0, 'boss', 'Please... don’t look at me.', 'wide', 'listen'],
      [3.7, 'guest', 'Help! The ferry can’t dock in this fog!', 'then', 'scan'],
      [7.3, 'hero', 'Why did you cover the island in fog?', 'hero', 'point'],
      [11.4, 'boss', 'It’s my birthday. I thought everyone forgot.', 'boss', 'listen'],
      [15.6, 'boss', 'I made the fog so no one would see me cry.', 'wide', 'bow'],
      [19.4, 'guest', 'You can cry in front of me. I’m your friend.', 'hero', 'look'],
      [23.3, 'guest', 'Your friends on that ferry planned a surprise party!', 'wide', 'scan'],
      [27.3, 'hero', 'I’ve got the light. Can you clear the fog?', 'action', 'spark'],
      [31, 'boss', 'My fog trapped you! I’m sorry, everyone!', 'boss', 'brace'],
      [34.6, 'boss', 'Follow my lights! I’ll guide you in!', 'wide', 'lift'],
      [38, 'guest', 'Oh no! I spoiled the surprise party!', 'now', 'wave'],
      [41.3, 'boss', 'What party? I didn’t hear a thing.', 'boss', 'listen'],
      [44.7, 'guest', 'Good! The cake’s still a secret! ...Oops.', 'wide', 'wave'],
    ],
    actions: [
      [25, 'gather'],
      [26.85, 'spark'],
      [27.8, 'lift'],
      [29.4, 'reach'],
      [30.9, 'watch'],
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
      [0, 'boss', 'Please! My son needs those blankets!', 'wide', 'guard'],
      [3.5, 'hero', 'Those are the town’s quilts! And a sock?', 'hero', 'bow'],
      [7.1, 'guest', 'I’m learning to fly. That’s my crash pile.', 'hero', 'listen'],
      [10.6, 'boss', 'Pico fell. I was too late to catch him.', 'boss', 'watch'],
      [14.5, 'boss', 'So I took every quilt to soften his fall.', 'then', 'scan'],
      [18.6, 'guest', 'Dad, the kids are cold. I’m still scared.', 'boss', 'bow'],
      [22.2, 'hero', 'What if you used your wings to help Pico?', 'wide', 'fan'],
      [26.2, 'boss', 'One flap could lift him!', 'boss', 'look'],
      [28.6, 'hero', 'Hop! Bend your knees to land.', 'action', 'coil'],
      [31.1, 'guest', 'Hop... WHOA! Dad, I’m doing a LOOP!', 'action', 'look'],
      [36, 'guest', 'I landed! No blankets needed!', 'wide', 'wave'],
      [39.3, 'boss', 'I’m sorry I took your quilts. Here you go!', 'now', 'salute'],
      [43, 'boss', 'Wait. Where’s that red sock?', 'wide', 'scan'],
      [45.6, 'guest', 'On your head, Dad!', 'boss', 'point'],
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
      [0, 'boss', 'I’ll stop stomping. You win.', 'wide', 'scan'],
      [3, 'guest', 'Your hot feet popped our whole cornfield!', 'then', 'brace'],
      [6.5, 'hero', 'We need those seeds! Why were you so mad?', 'hero', 'bow'],
      [10.4, 'boss', 'Last year I burned the picnic table.', 'boss', 'listen'],
      [14.3, 'boss', 'They left me out. So I stomped on the corn.', 'wide', 'watch'],
      [18.2, 'guest', 'I saved one seed. Can you help, Golem?', 'hero', 'look'],
      [21.5, 'boss', 'I’m sorry. Let me help replant.', 'boss', 'guard'],
      [24.3, 'hero', 'A little warmth helps seeds grow.', 'action', 'gather'],
      [27.6, 'hero', 'Ember, plant it. Golem, warm the soil.', 'hero', 'bow'],
      [31.4, 'boss', 'Just a flicker. How’s that?', 'action', 'watch'],
      [34.4, 'guest', 'It grew! Let’s save seeds from each cob!', 'wide', 'lift'],
      [38, 'boss', 'I’ll replant every row I ruined!', 'now', 'salute'],
      [42, 'guest', 'Join us for the picnic, Golem!', 'hero', 'look'],
      [44.6, 'boss', 'Two rows to plant. One for popcorn!', 'wide', 'wave'],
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
      ...stompPops.map(({ at }): [number, StoryCue] => [at, 'pop']),
      [3.3, 'pop'],
      [3.72, 'pop'],
      [3.94, 'pop'],
      [4.21, 'pop'],
      [22, 'drum'],
      [28.4, 'drum'],
      [32.2, 'flutter'],
      [33.2, 'twinkle'],
      [35, 'flutter'],
      ...harvestPops.map(({ at }): [number, StoryCue] => [at, 'pop']),
    ],
  }),
  galeCrab: direct({
    title: 'Open claw',
    accent: '#70f2ed',
    seconds: 48,
    payoff: 34,
    lines: [
      [0, 'boss', 'Yes, I cut the kids’ kite strings.', 'wide', 'guard'],
      [3.5, 'hero', 'Why ruin the kids’ kite festival?', 'then', 'scan'],
      [6.6, 'boss', 'I wanted to fly a kite with them.', 'boss', 'listen'],
      [10, 'boss', 'But every time I grip the string... snip!', 'wide', 'watch'],
      [13.5, 'boss', 'I was jealous. So I cut their strings too.', 'boss', 'brace'],
      [17.4, 'hero', 'Wait. Look at the face on this kite.', 'hero', 'bow'],
      [20.6, 'boss', 'Big claws. Goofy grin. Is that... me?', 'action', 'point'],
      [24, 'hero', 'The kids made this kite just for you.', 'hero', 'lift'],
      [28, 'boss', 'I’m sorry I spoiled the festival.', 'boss', 'watch'],
      [31, 'boss', 'Help me mend the strings with my ribbon!', 'action', 'gather'],
      [35, 'hero', 'Here. Slip this loop over your claw.', 'wide', 'release'],
      [38.2, 'boss', 'A little breeze... It’s flying!', 'action', 'reach'],
      [41, 'hero', 'You did it! All their kites are flying!', 'now', 'wave'],
      [44.4, 'boss', 'No snips! I’m flying a tiny me!', 'wide', 'wave'],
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
      [0, 'boss', 'Don’t stop me! Wake up, flowers!', 'wide', 'brace'],
      [3, 'hero', 'Your bells are scaring the flowers!', 'then', 'scan'],
      [6.6, 'boss', 'Mom woke them with two notes every spring.', 'boss', 'listen'],
      [10.2, 'boss', 'It’s my first spring without her.', 'boss', 'watch'],
      [13.7, 'boss', 'I rang so hard I cracked her bell.', 'wide', 'bow'],
      [17.5, 'hero', 'What did Mom do after those two notes?', 'hero', 'listen'],
      [21.1, 'boss', 'She’d bend down close. Just like this.', 'boss', 'bow'],
      [25, 'hero', 'Try two soft notes. Then listen.', 'wide', 'point'],
      [28, 'boss', 'Ding... dong...', 'action', 'listen'],
      [30.5, 'boss', '', 'action', 'bow'],
      [33.6, 'hero', 'BONK! That bud rang the cracked bell!', 'action', 'look'],
      [37.4, 'boss', 'Mom was waiting for them to play along!', 'boss', 'watch'],
      [41.3, 'boss', 'I’m sorry I scared you, little buds.', 'wide', 'salute'],
      [44.8, 'boss', 'Two soft notes. Then it’s your turn!', 'now', 'lift'],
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
      [0, 'boss', 'I hid the lake’s star under my wing.', 'wide', 'guard'],
      [4, 'guest', 'But my family follows it home!', 'hero', 'listen'],
      [7.4, 'guest', 'Now they’re lost on the frozen lake!', 'then', 'scan'],
      [11.5, 'guest', 'Why did you take it, Owl?', 'boss', 'point'],
      [14.6, 'boss', 'Promise you won’t laugh? I’m an owl...', 'boss', 'watch'],
      [18.5, 'boss', '...and I’m afraid of the dark.', 'wide', 'look'],
      [22.3, 'hero', 'So you took it for a night-light?', 'action', 'reach'],
      [26, 'boss', 'Yes. I left them in the dark. I’m sorry.', 'boss', 'bow'],
      [29.7, 'guest', 'Thanks for giving it back, Owl!', 'hero', 'gather'],
      [33.2, 'hero', 'I’ll lift it. Can you light the others?', 'action', 'spark'],
      [36.7, 'boss', 'I’ll light a path for your family!', 'wide', 'reach'],
      [40.3, 'boss', 'One star... two... all the way home!', 'action', 'lift'],
      [44.3, 'guest', 'They see it! They’re coming home!', 'now', 'wave'],
      [47.7, 'boss', 'Next time, I’ll ask for help.', 'wide', 'look'],
      [51, 'boss', 'Flurry? Will you sit with me?', 'boss', 'listen'],
      [54.5, 'guest', 'Of course. I’m right here.', 'wide', 'wave'],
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
