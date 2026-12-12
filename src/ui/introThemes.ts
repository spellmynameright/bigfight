import { relicScenes } from './introLandmarks';
import type { PlateTheme } from '../stages/plates';
import { poseFall, poseFightStance, poseIdle, poseJump, poseLanding, poseRun, type Pose } from '../rigs/poses';

interface IntroTheme {
  title: string;
  world: PlateTheme;
  level?: number;
  ink: string;
  light: string;
  seconds: number;
  // Fractions of the entrance, before the first hit. The pose functions share scratch storage.
  arrive?: (p: number) => { pose: Pose; yaw: number };
  scenery: () => string;
}

// Coordinates share the model's square frame. Keep the centre clear for the live rig.
// Only authored shapes go into the SVG. No save or network text is interpolated.
const repeat = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('');
const pair = (shape: string) => shape + `<g transform="translate(600 0) scale(-1 1)">${shape}</g>`;
const glint = '<path d="M0 -26Q3 -3 18 0Q3 3 0 26Q-3 3 -18 0Q-3 -3 0 -26" fill="#fffde6"/>';
const flecks = (shape: string, count = 18) => repeat(count, i => {
  const x = (i * 137 + 37) % 600, y = (i * 63 + 115) % 500;
  return `<g transform="translate(${x} ${y}) scale(${.32 + i % 5 * .15})">
    <g class="bf-drift" style="animation-delay:-${i * .37}s">${shape}</g></g>`;
});
const leaf = '<path d="M-22 10Q-12 -18 20 -11Q13 12 -22 10" fill="#cfff56"/><path d="M-22 10L20 -11Q13 12 -22 10" fill="#44c057"/>';
const rock = '<path fill="#301941" stroke="#190f33" stroke-width="3" d="M-14 -15L9 -21L22 2L5 19L-17 12Z"/><path fill="#f8ad7c" d="M-14 -15L9 -21L16 -9L-5 -4L-17 12Z"/>';
const flake = `<g fill="none" stroke="#eeffff" stroke-width="3">${repeat(6, i => `<path transform="rotate(${60*i})" d="M0 0V-23M-7 -17L0 -10L7 -17"/>`)}</g>`;
const arc = (d: string, color: string) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="16" opacity=".6"/><path d="${d}" fill="none" stroke="white" stroke-width="5"/>`;

// The dockyard, garden and winter legends each borrow a different light from their home stage.
function relic(id: keyof typeof relicScenes, title: string, world: PlateTheme, ink: string, light: string, seconds: number): IntroTheme {
  return { title, world, ink, light, seconds, scenery: () => relicScenes[id] };
}

const relics = {
  rustyPistol: relic('rustyPistol', 'Grandpa’s Star', 'kiteport', '#2d1838', '#ffce67', .94),
  practiceSword: relic('practiceSword', 'Eleven Names', 'peak', '#102942', '#a8ffda', .71),
  laserRifle: relic('laserRifle', 'Prism Tower', 'rooftop', '#201456', '#f778ed', .47),
  rocketLauncher: relic('rocketLauncher', 'Skyfall', 'finale', '#121646', '#73cfff', .78),
  energyKatana: relic('energyKatana', 'Twin Moons', 'moonspire', '#210e49', '#c895ff', .58),
  thunderHammer: relic('thunderHammer', 'Echo Cave', 'cavern', '#210d3d', '#ffcc3e', 1.1),
  stickyBomb: relic('stickyBomb', 'Bubble Trouble', 'kiteport', '#44143e', '#ff659d', .82),
  mineLayer: relic('mineLayer', 'Midnight Garden', 'clockgarden', '#122d38', '#bef16a', .93),
  lightningStaff: relic('lightningStaff', 'Spark Bloom', 'peak', '#141548', '#ffee64', .49),
  freezeWand: relic('freezeWand', 'The Last Snowflake', 'ice', '#102a60', '#89efff', .92),
  fireWave: relic('fireWave', 'Ember Coast', 'volcano', '#380d31', '#ff8137', .66),
  blackHoleOrb: relic('blackHoleOrb', 'Lost Stars', 'moonspire', '#130d36', '#d68aff', 1.18),
  magmaCannon: relic('magmaCannon', 'Mount Rumble', 'volcano', '#330926', '#ff523f', 1),
  frostSaber: relic('frostSaber', 'Northern Lights', 'ice', '#0e2141', '#67ffe5', .84),
};


export const introThemes: Readonly<Record<string, IntroTheme>> = {
  ...relics,
  volt: {
    title: 'High Voltage', world: 'rooftop', ink: '#071351', light: '#43e8ff', seconds: .45,
    arrive: p => ({ pose: p < .65 ? poseRun(p * .53, 1.3) : poseLanding(p - .65), yaw: 1.05 * (1-p) ** 2 }),
    scenery: () => `<g class="bf-electric">${pair(
      arc('M94 -39L186 99L131 86L243 286L46 225L194 412L129 391L173 510', '#16caff') +
      '<path fill="#ffec60" d="M185 255L16 165L91 293L-55 218L114 332L68 215ZM143 104L33 36L87 104L68 74Z"/>'
    )}</g>${flecks('<path fill="#feff96" d="M14 -21L-14 4H-3L-9 23L16 -6H4Z"/>', 12)}`,
  },
  kaze: {
    title: 'Whirlwind', world: 'peak', ink: '#032e3a', light: '#87ffb1', seconds: .7,
    arrive: p => ({ pose: p < .74 ? poseJump(p * .55) : poseLanding(p - .74), yaw: Math.PI * 2 * (1-p) ** 1.45 }),
    scenery: () => `<g transform="rotate(-15 300 300)"><g class="bf-gust" fill="#eaffe7">
      <path d="M564 105C-227 103 -25 435 608 278C54 486 -362 54 564 105"/>
      <path d="M62 437C558 439 790 203 264 255C751 145 769 411 62 437"/>
      <path d="M180 294C-44 285 32 129 444 127C173 149 -61 233 180 294M511 414Q313 517 111 472Q308 488 511 414"/>
      </g></g>${flecks(leaf, 29)}`,
  },
  grim: {
    title: 'The Stampede', world: 'cavern', ink: '#260c36', light: '#ed80ff', seconds: .76,
    arrive: p => ({ pose: p < .68 ? poseRun(.8*p, 1.18) : poseLanding(p - .68), yaw: -.74 * (1-p) + .18 * Math.sin(p * Math.PI * 3) }),
    scenery: () => `<g class="bf-quake">${pair(`<path fill="#401446" stroke="#ffa34b" stroke-width="5" d="M277 512L16 460L157 453L52 400L190 435L83 300L244 396Z"/>
      <path fill="#ffe279" d="M262 495L35 438L174 456L74 368L205 429L173 355Z"/>
      <path fill="#ffcf74" d="M283 511L111 535L140 547L-42 583L117 544L75 531Z"/>
      ${repeat(6, i => `<g transform="translate(${20 + (i*67)%154} ${155 + 44*i}) rotate(${i*54}) scale(${.44 + .24*(i%4)})">${rock}</g>`)}`)}</g>`,
  },
  ace: {
    title: 'Neon Sheriff', world: 'kiteport', level: 19, ink: '#391430', light: '#ffcf55', seconds: .89,
    arrive: p => ({ pose: p < .6 ? poseIdle(p) : poseFightStance(p), yaw: -2.7 * (1-p*p*(3-2*p)) }),
    scenery: () => `<circle fill="#fff7a0" cx="300" cy="237" r="194"/>
      <path fill="#a63748" d="M-144 612V395L-47 311L-38 236L27 230L45 315L98 338L116 198L165 198L201 394L406 406L438 313L491 299L518 212H594L612 323L779 394V612Z"/>
      <g transform="translate(300 300)"><g class="bf-badge"><circle r="202" stroke="#cf6b23" stroke-width="22" fill="#713234"/><circle r="204" stroke="#ffe981" stroke-width="13" fill="none"/>
      ${repeat(6, i => `<g transform="rotate(${i*60})"><path fill="#ffbe33" stroke="#803123" stroke-width="6" d="M-84 -145L0 -268L84 -145L0 0Z"/><path fill="#ffed92" d="M-78 -145L0 -260V0Z"/><circle cy="-255" r="19" fill="#fff291" stroke="#b35417" stroke-width="6"/></g>`)}
      </g></g>${flecks(glint, 11)}`,
  },
  blaze: {
    title: 'Wildfire', world: 'volcano', ink: '#340725', light: '#ff6736', seconds: .58,
    arrive: p => ({ pose: p < .47 ? poseLanding(p) : poseJump((p-.47)*.45), yaw: 1.8 * (1-p) ** 2 }),
    scenery: () => `<g class="bf-flames">${pair(`<path fill="#e62438" d="M310 535C28 597 84 283 10 221Q91 234 115 318C44 115 219 185 164 8C361 140 157 304 300 251Z"/>
      <path fill="#ff8e13" d="M308 521Q105 541 83 324L139 378C92 198 212 231 195 81C296 238 150 213 301 351Z"/>
      <path fill="#fff992" d="M306 509Q186 520 127 393L186 421Q148 319 213 249L209 324L317 365Z"/>`)}</g>
      <g class="bf-claws" fill="#fff8bf">${repeat(3,i => `<path transform="translate(${i*41} 0)" d="M-52 518Q154 168 489 54Q185 208 -52 518"/>`)}</g>
      ${flecks('<path fill="#ffc829" d="M-3 18Q-19 8 8 -22Q4 -6 9 -3Q11 12 -3 18"/>', 26)}`,
  },
  nova: {
    title: 'Star Hopper', world: 'moonspire', level: 25, ink: '#230947', light: '#ff99eb', seconds: 1.05,
    arrive: p => ({ pose: p < .45 ? poseJump(p) : p < .84 ? poseFall(p-.45) : poseLanding(p-.84), yaw: -Math.PI*2*(1-p)**2 }),
    scenery: () => `<g transform="rotate(-29 300 300)"><g class="bf-orbits">
      <ellipse cx="300" cy="300" rx="329" ry="130" fill="none" stroke="#ffcd56" stroke-width="14"/>
      <ellipse cx="300" cy="300" rx="352" ry="149" fill="none" stroke="#fff6c1" stroke-width="3"/>
      <ellipse cx="300" cy="300" rx="288" ry="98" fill="none" stroke="#fffdeb" stroke-width="5"/>
      <circle cx="584" cy="236" r="43" fill="#f264bd" stroke="#ffe990" stroke-width="6"/>
      <path fill="#ffcbff" d="M552 251Q542 194 603 208Q565 214 552 251"/>
      <circle cx="7" cy="358" r="23" fill="#85efff" stroke="#fff" stroke-width="4"/>
      </g></g>${flecks(glint, 30)}`,
  },
  shade: {
    title: 'Midnight Mirage', world: 'moonspire', level: 24, ink: '#180934', light: '#ed67ff', seconds: .79,
    arrive: p => ({ pose: p < .62 ? poseRun(p*.8, 1.3) : poseLanding(p-.62), yaw: 1.2*Math.sin(2*Math.PI*p) }),
    scenery: () => `<circle cx="293" cy="233" r="213" fill="#ffbbe6" opacity=".25"/>
      <circle cx="293" cy="233" r="197" fill="#ffddff"/><path d="M95 238Q94 72 285 36Q148 89 95 238" fill="white"/>
      <g fill="#210e3d">${pair(`<path d="M90 535L116 212H148L130 535ZM24 147Q121 177 304 161V197Q116 213 54 189ZM70 228H305V247H85Z"/>
        <path d="M4 139Q149 167 304 150V166Q141 192 28 160Z" fill="#9b1d64"/>
        <path d="M69 183V227" stroke="#210e3d" stroke-width="4"/><rect x="54" y="221" width="30" height="45" rx="13" fill="#ff5181" stroke="#250839" stroke-width="5"/><rect x="63" y="227" width="10" height="31" rx="5" fill="#ffe6aa"/>`)}</g>
      <g class="bf-cross">${arc('M-3 508Q143 321 581 72M45 114Q260 184 596 495','#ef39f5')}</g>
      <g fill="#1d0d37">
        <path d="M-18 471H618L696 541V622H-96V541Z"/>
        <path fill="#694684" d="M-18 471H618L696 536H-96Z"/>
        <path fill="#aa77af" d="M-18 471H618L629 480H-29Z"/>
        <path fill="#423063" d="M34 509H600L696 536H-96Z"/>
        <path fill="none" stroke="#291641" stroke-width="4" d="M-58 504H659M122 472L59 536M478 472L541 536M300 472V504"/>
        <path fill="none" stroke="#eda8da" stroke-width="4" d="M-96 536H696M64 504H155M416 504H502"/>
        ${pair('<path fill="#493061" d="M92 546H237L225 559H92Z"/><path fill="#ffa3c1" d="M128 492q-20-4-18-11l7 3 2-3q9 3 9 11M80 514q-12 7-23 0l8-1 1-4q7 0 14 5"/>')}
        <path fill="#ffacd8" d="M300 541L305 550L320 554L305 558L300 567L295 558L280 554L295 550Z"/>
      </g>
      ${flecks('<path fill="#ff93cc" d="M-16 10Q-12 -11 8 -14L4 -7L13 -9Q8 9 -16 10"/>', 22)}`,
  },
  titan: {
    title: 'Heavy Metal', world: 'launch', ink: '#091a2b', light: '#ffc74f', seconds: .92,
    arrive: p => ({ pose: p < .59 ? poseFall(.35*p) : poseLanding(p-.59), yaw: -.54 * (1-p) ** 3 }),
    scenery: () => `<g transform="translate(300 300)"><g class="bf-cogs">
      <circle r="220" fill="none" stroke="#0d1930" stroke-width="54"/>
      ${repeat(16,i => `<g transform="rotate(${i*22.5})"><path d="M-28 -217L-21 -277H21L28 -217Z" fill="#0d1930"/>
        <path d="M-17 -242L-10 -267H12L15 -242Z" fill="#f8a72b"/><path d="M-37 -205H37" stroke="#ffd960" stroke-width="7"/></g>`)}
      </g></g>${pair(`<g class="bf-press"><path fill="#152035" stroke="#020b18" stroke-width="6" d="M-218 181H28L82 244V365L10 422H-218Z"/>
      <path fill="#527084" d="M-200 187H24L69 245H-200Z"/><path fill="#6699aa" d="M-200 373H59L8 412H-200Z"/>
      ${repeat(5,i=>`<path transform="translate(${-44*i} 0)" fill="#ffbe21" d="M52 263H28L-7 353H17Z"/>`)}</g>`)}`,
  },
  comet: {
    title: 'Rocket Rush', world: 'finale', ink: '#10154c', light: '#46ccff', seconds: .67,
    arrive: p => ({ pose: p < .71 ? poseJump(p*.64) : poseLanding(p-.71), yaw: (1-p)*(-1.6 + Math.sin(p*5)) }),
    scenery: () => `<g transform="rotate(-39 300 300)">${repeat(9,i=>`<g transform="translate(${(i*137)%527} ${50+i*63}) scale(${.45+i%3*.32})">
      <g class="bf-meteor" style="animation-delay:-${.21*i}s">
      <path fill="#ff6038" d="M-502 -19L0 -29Q65 0 0 29L-332 13L-130 2Z"/>
      <path fill="#ffcf4a" d="M-248 -15L0 -22L21 0L0 24L-164 11L-60 2Z"/>
      <path fill="white" d="M-114 0L0 -17Q34 0 0 17Z"/></g></g>`)}</g>${flecks(glint, 10)}`,
  },
  rex: {
    title: 'King of Chomp', world: 'clockgarden', level: 20, ink: '#052826', light: '#97ed41', seconds: .73,
    arrive: p => ({ pose: p < .85 ? poseRun(p*.85, .93) : poseFightStance(p), yaw: .8 * Math.sin(4.5*p) * (1-p) }),
    scenery: () => `${pair(`<g transform="translate(33 515)">${repeat(5,i=>`<g transform="rotate(${-41+i*22}) scale(${.8+i%2*.38})">
      <path d="M0 0Q-84 -142 0 -275Q23 -215 34 -165L10 -178L36 -142Q46 -67 0 0" fill="#087552"/>
      <path d="M0 0Q-84 -142 0 -275Q-14 -83 0 0" fill="#70cd2c"/></g>`)}</g>`)}
      ${repeat(2,j=>`<g transform="rotate(${j*180} 300 300)"><g class="bf-jaws">
      <path d="M42 321C26 -33 574 -33 558 321Q300 -77 42 321" fill="#072831" stroke="#051826" stroke-width="8"/>
      ${repeat(9,i=>`<g transform="rotate(${(i-4)*17} 300 304)"><path d="M267 77Q291 61 333 77L295 ${i%3===0?160:131}Z" fill="#ffffbb" stroke="#122b2b" stroke-width="6"/></g>`)}</g></g>`)}`,
  },
  frost: {
    title: 'Snow Day', world: 'ice', ink: '#0e2059', light: '#53eaff', seconds: .84,
    arrive: p => ({ pose: p < .78 ? poseLanding(p*.3) : poseFightStance(p), yaw: -.85 * (1-p) ** 2 }),
    scenery: () => `${pair(repeat(4,i=>`<g transform="translate(${232-i*21} 513) rotate(${-12-i*13}) scale(${1.03-i*.131})">
      <g class="bf-spire" style="animation-delay:${.18+i*.06}s">
      <path d="M-54 -280L0 -433L58 -308L44 0H-38Z" fill="#4894ff" stroke="#9dfcff" stroke-width="6"/>
      <path d="M-54 -280L0 -433L-2 -255L-38 0Z" fill="#ceffff"/><path d="M-2 -255L58 -308L44 0L-38 0Z" fill="#47dafe"/>
      <path d="M0 -433L58 -308L34 -318L-2 -255Z" fill="white"/></g></g>`))}
      ${flecks(flake, 23)}`,
  },
  zapDrone: {
    title: 'Radar Online', world: 'rooftop', ink: '#031f39', light: '#01ffde', seconds: .74,
    scenery: () => `<g transform="translate(300 300)" fill="none" stroke="#56fff2">
      <circle r="231" stroke-width="15" stroke-dasharray="5 15"/><circle r="210" stroke-width="2"/>
      <g class="bf-radar"><circle r="253" stroke-width="12" stroke-dasharray="110 287.4"/>
      <path d="M0 0L0 -231A231 231 0 0 1 231 0Z" fill="#12ffee" opacity=".3"/>
      <path d="M0 0H235" stroke="white" stroke-width="4"/></g>
      ${repeat(4,i=>`<path transform="rotate(${i*90})" stroke-width="10" d="M-221 -149V-221H-149"/>`)}</g>
      <path class="bf-scan" stroke="#ceffff" stroke-width="8" d="M43 300H557"/>`,
  },
  miniDragon: {
    title: 'First Flight', world: 'kiteport', level: 18, ink: '#181540', light: '#ffd17a', seconds: .87,
    scenery: () => `<g transform="translate(79 293) scale(.93)"><g class="bf-festival">
      <path d="M-48-51L-18 15M48-51L18 15M-17-43V15M17-43V15" fill="none" stroke="#442444" stroke-width="4"/>
      <path d="M-24 10H24L18 42H-18Z" fill="#bd5142" stroke="#59203e" stroke-width="4"/>
      <path d="M-26 10H26" stroke="#ffd65c" stroke-width="7"/>
      <path d="M-19-33C-24-61-77-73-77-131C-77-215 77-215 77-131C77-73 24-61 19-33Z" fill="#eb4762" stroke="#6c2344" stroke-width="5"/>
      <path fill="#ffe59f" fill-rule="evenodd" d="M0-191C-61-190-76-120-14-35H14C76-120 61-190 0-191Z
        M0-191C-28-181-36-113-7-35H7C36-113 28-181 0-191Z"/>
      <path d="M-23-35H23" stroke="#382659" stroke-width="12"/>
      <circle cy="-120" r="24" fill="#302658" stroke="#ffd777" stroke-width="4"/>
      <path fill="#ffe7af" d="M0-139L5-126L18-120L5-114L0-101L-5-114L-18-120L-5-126Z"/>
      <path fill="#ffb43e" d="M-9 4Q-10-12 0-23Q12-5 8 4Z"/></g></g>
      ${flecks(glint, 17)}`,
  },
  ghostBuddy: {
    title: 'Boo Crew', world: 'graveyard', ink: '#180b46', light: '#b682ff', seconds: 1.12,
    scenery: () => `<path fill="#e9d6ff" d="M385 39A214 214 0 1 0 504 337A192 192 0 0 1 385 39"/>
      ${repeat(5,i=>`<g transform="translate(${[83,469,526,107,414][i]} ${[310,103,321,464,492][i]}) scale(${.65+i%3*.19})">
      <g class="bf-wisp" style="animation-delay:-${.47*i}s">
      <path d="M-46 56Q-61 -52 0 -52Q50 -53 43 13Q40 42 61 47Q38 63 15 48L0 63L-21 47Z" fill="#a0fff3" stroke="#6748c0" stroke-width="5"/>
      <path d="M-18 -11V5M15 -11V5" stroke="#26104d" stroke-width="10" stroke-linecap="round"/></g></g>`)}
      ${flecks(glint, 13)}`,
  },
};
