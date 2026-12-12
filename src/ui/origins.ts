import { cloudPeak } from './cloudPeak';
import { kiteport } from './kiteport';
import { shrine } from './shrine';

/** Delay in seconds from the panel change, position in percent of the shot. */
interface Call {
  line: string;
  delay: number;
  x: number;
  y: number;
}

/** Each painting has an opening shot and a payoff. Most use a 400-unit frame. */
interface Origin {
  place: string;
  before: string;
  after: string;
  openingCall?: Call;
  closingCall?: Call;
  paint: (after: boolean) => string;
}

const row = (n: number, paint: (i: number) => string) => Array.from({ length: n }, (_, i) => paint(i)).join('');
const at = (x: number, y: number, scale: number, art: string, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${art}</g>`;
const star = '<path fill="#fff7ab" d="M0-40L6-9L31 0L6 7L0 40L-7 7L-31 0L-7-9Z"/>';
const spark = '<path fill="#fff" d="M0-17L4-5L15 0L4 4L0 17L-4 4L-15 0L-4-5Z"/>';
const eyes = '<g fill="#fffbd0"><ellipse cx="-9" cy="0" rx="4" ry="7"/><ellipse cx="9" cy="0" rx="4" ry="7"/></g>';
const heart = '<path fill="#ff4773" stroke="#fff3cf" stroke-width="3" d="M0 27C-63-17-15-44 0-19C15-44 63-17 0 27Z"/>';
const bow = `<g transform="translate(16 -26) rotate(18)" stroke="#6d1540" stroke-width="2">
  <path fill="#ff4273" d="M0 0Q-22-21-15 9L0 3L15 9Q22-21 0 0Z"/><circle r="5" fill="#ffde69"/></g>`;
const boat = `<path fill="#fa6947" d="M-48 4H50L31 26H-32Z"/><path d="M-4 5V-68H2V5Z"/>
  <path fill="#fff3ba" d="M-10-59V-2H-46ZM7-44L40-3H7Z"/><path fill="#ff5363" d="M0-69L27-61L0-54Z"/>`;
const house = `<path d="M-41 31V-4H-54L0-47L25-27V-42H36V-16L56-4H41V31Z"/><path fill="#fff296" d="M-29 2H-9V19H-29ZM9 2H29V19H9Z"/>`;
const fire = `<path fill="#ff4724" d="M0 38Q-48 33-33-25L-22-7Q2-38-8-63Q24-46 23-14L34-24Q52 32 0 38Z"/>
  <path fill="#ffe04a" d="M0 38Q-30 36-21-9L-12 3L7-36Q5-20 19-4Q36 30 0 38Z"/>
  <path fill="#fffddf" d="M0 38Q-14 30-10 14L-4 19L5-7Q26 29 0 38Z"/>`;
const chick = `<g stroke="#17203e" stroke-width="2.6" stroke-linejoin="round">
  <path fill="#ffa33f" d="M-10 24L-21 32H-4L0 26L5 32H22L9 22Z"/>
  <path fill="#263761" d="M-23 14Q-36 6-40-8L-24-2Q-26-32-4-32L-8-39L7-32Q24-29 24-4L41-12Q38 7 23 15Q20 32 0 32T-23 14"/>
  <path fill="#fff8dc" stroke="none" d="M0-12C-8-24-22-13-17 1C-10 8-20 25 0 27C20 25 10 8 17 1C22-13 8-24 0-12"/>
  <path d="M-10-5V-1M10-5V-1" stroke-width="5" stroke-linecap="round"/>
  <path fill="#ffac43" d="M-7 1H7L0 8Z"/>
  <path stroke="#ff8d89" stroke-linecap="round" d="M-16 3h4M12 3h4"/></g>`;
const rocket = `<path d="M-17 7Q-44 22-40 53L0 32L40 53Q44 22 17 7" fill="#ff4653"/>
  <path fill="#fff7db" d="M-17 35Q-35-31 0-68Q35-31 17 35Z"/><path d="M-19-34Q-12-58 0-68Q12-58 19-34Z" fill="#ff4653"/>
  <circle r="14"/><circle r="9" fill="#38dffc"/><path d="M-16 35H16V44H-16Z"/>`;
const bot = `<rect x="-28" y="-25" width="56" height="43" rx="13"/>${eyes}
  <path d="M-14 20H14V43H-14ZM-13 42L-21 54H-10L-4 42M5 42L14 53H23L13 42"/>
  <path d="M-9 24L-35 33M10 25L35 16M0-22V-36" fill="none" stroke="currentColor" stroke-width="6"/><circle cy="-37" r="6"/>`;
const skater = `<g fill="#317699" color="#317699" stroke="#befdff" stroke-width="3">${bot}</g>`;
const miner = (i: number, free: boolean) => `
  <g stroke="#221536" stroke-width="4" stroke-linejoin="round">
    <path d="M-12 15L-14 41H-24V48H-4L0 32L4 48H24V41H14L12 15" fill="#533868"/>
    <path d="M-15 12H15V34H-15Z" fill="#ee7147"/>
    <path d="M-10 22H10" stroke="#fff699"/>
    <path d="M-14 20L-30 24L-39 9M14 20L30 24L39 9" fill="none" stroke-width="7" stroke-linecap="round"/>
    <rect x="-28" y="-23" width="56" height="40" rx="13" fill="#38294d"/>
    <path d="M-28-13Q-27-39 0-39T28-13H33V-7H-33V-13Z" fill="${['#ffbd32','#ff7754','#50e1db'][i]}"/>
    <circle cy="-22" r="10" fill="#fff8ad"/><circle cy="-23" r="5" fill="white" stroke="none"/>
    ${free && i === 1 ? '<path d="M-16 6q5-12 10 0M6 6q5-12 10 0" fill="none" stroke="#fffbd0" stroke-linecap="round"/>' : eyes}
  </g>`;
const passenger = (safe: boolean, hat: string) => `<circle r="11" fill="#32233f"/>
  <path fill="${hat}" d="M-14-4L-8-6L-6-13H7L9-6L15-4V-2H-14Z"/>
  ${safe ? '<path d="M-6 3q2-5 4 0M2 3q2-5 4 0" stroke="#fff8d5" fill="none" stroke-width="2"/>' :
    '<path d="M-4 0V4M4 0V4" stroke="#fff" stroke-width="3"/><circle cy="7" r="2" fill="#fff"/>'}
  <path d="M-13 18Q-11 8 0 10Q11 8 13 18Z" fill="#372442"/>`;
const engine = (safe: boolean) => `
  <path fill="#422748" stroke="#251933" stroke-width="5" d="M-17 225V182H6L-6 134H48L35 181H99V114H196V243H-27Z"/>
  <path d="M5 181H100V197H5ZM91 104H204V119H91ZM-6 134H48V144H-6Z" fill="#d95345"/>
  <path d="M-20 222H195M21 181V213M68 181V213M87 119H208" stroke="#ffbd56" stroke-width="6"/>
  <path fill="#ffda73" d="M112 130H141V171H112ZM152 130H181V171H152Z"/>
  ${at(126,153,1,passenger(safe,'#ee6760'))}${at(166,153,1,passenger(safe,'#43bce6'))}
  <path fill="#fdf1b2" opacity=".38" d="M-11 191L-123 171V223L-11 204Z"/>${lit('<circle cx="-10" cy="197" r="11" fill="#fff6ad"/>')}
  ${row(3,i=>at(24+68*i,243,1,'<circle r="33"/><circle r="23" fill="#976167"/><path class="bf-spokes" d="M-23 0H23M0-23V23M-16-16L16 16M16-16L-16 16" stroke="#352540" stroke-width="5"/><circle r="8"/>'))}
  <path d="M20 243H162" stroke="#f68750" stroke-width="6" stroke-linecap="round"/>
  ${row(4,i=>motion('steam',at(21,122,.6+i*.08,'<circle r="17" fill="#ffebd5"/>'),-i*.46))}`;
const caveIn = (breaking: boolean) => row(6, i => {
  const rock = at(0, 0, 1, '<path fill="#483364" stroke="currentColor" stroke-width="6" d="M-57 3L-22-59L42-43L61 33L-21 66Z"/><path fill="#856299" d="M-53 3L-21-55L38-40L-6-28Z"/>', i * 27);
  const x = 113 + i % 3 * 90;
  const y = 215 + Math.floor(i / 3) * 79 + (i === 1 ? 38 : 0);
  const dx = [-158, -78, 188, -124, 76, 168][i];
  const dy = [-136, -226, -174, -82, -112, -93][i];
  return at(x, y, 1, breaking
    ? `<g class="bf-shatter" style="--dx:${dx}px;--dy:${dy}px;animation-delay:${i % 3 * .028}s">${rock}</g>`
    : rock);
});
const ridge = '<path d="M-60 340L27 304L66 307L159 273L232 300L316 284L479 342V475H-60Z"/>';
const waves = '<path d="M-20 308Q84 339 187 311T420 312V460H-20Z"/>';
const motion = (name: string, art: string, delay = 0) =>
  `<g class="bf-${name}" style="animation-delay:${delay}s">${art}</g>`;
const lit = (shape: string) => `<g class="bf-lit">${shape}</g>`;

export const origins: Readonly<Record<string, Origin>> = {
  volt: {
    place: 'Neon Rooftop',
    before: 'The power went out.',
    after: 'Volt lit up the whole city.',
    closingCall: { line: 'Thanks, Volt!', delay: 1.74, x: 61, y: 26 },
    paint: on => row(8, i => {
      const h = [170, 218, 147, 266, 312, 161, 195, 136][i]!;
      return at(i*55, 392-h, 1, `<path d="M-31 0H-15V-16H-3V-44H2V-16H14V0H31V330H-31Z"/>
        ${on ? row(15, j => `<rect x="${-20+j%3*15}" y="${10+Math.floor(j/3)*23}" width="8" height="14" fill="${j%4 ? '#b5ffff' : '#fff091'}"/>`) : ''}`);
    }) + lit(on ? '<path fill="white" d="M276-38L181 28L222 22L201 62L246 11L213 16Z"/>' + at(220,42,1.3,star) : at(220,42,.38,spark)),
  },
  kaze: {
    place: 'Cloud Peak',
    before: 'A gust swept a baby bird out of its nest.',
    after: 'Kaze caught the wind and gave the little one a ride home.',
    paint: cloudPeak,
  },
  grim: {
    place: 'Crystal Cavern',
    before: 'A cave-in trapped three miners.',
    openingCall: { line: 'We can’t get out!', delay: .16, x: 70, y: 22 },
    after: 'Grim stomped once. The rocks flew apart.',
    closingCall: { line: 'We’re out!', delay: 2.48, x: 70, y: 29 },
    paint: on => `<path d="M-40 370L18 185L88 90L229 27L352 113L448 370V456H-40Z"/>
      <path fill="${on ? '#ffdc8a' : '#120d26'}" d="M79 350V210Q172 48 307 189L333 350Z"/>
      ${ridge}
      ${on ? row(3, i => i === 1
        ? `<g class="bf-miner-escape">${at(206,180,.88,miner(i,true))}</g>`
        : motion('rescue',at(116+i*91,259,1,miner(i,true)),.42+i*.32))
        : at(206,180,.88,miner(1,false))}
      ${caveIn(on)}`,
  },
  ace: {
    place: 'The Neon West',
    before: 'The townspeople were riding home when the train’s brakes failed.',
    after: 'Ace saved them with his lasso. The townspeople made him sheriff.',
    paint: on => `<path d="M-40 277H440V293H-40ZM0 290L100 413H132L36 290M340 290L275 426H309L372 290"/>
      <g class="bf-train" transform="translate(${on ? 86 : 253} 0)">${engine(on)}</g>
      ${on ? '<g class="bf-sheriff-star">'+lit(at(213,84,1.2,'<path fill="#ffcf44" d="M0-57L16-17L61-15L27 13L36 55L0 32L-36 55L-27 13L-61-15L-16-17Z"/>'+spark))+'</g>' : ''}`,
  },
  blaze: {
    place: 'Ember Valley',
    before: 'Every fire in the village went out. Blaze had one ember.',
    after: 'He shared it until every house was warm again.',
    paint: on => row(5,i => at(20+i*92,250+Math.cos(i*3)*24,.88,
      `<path d="M-59 123V0H-77L0-65L29-42V-74H48V-23L76 0H60V123Z"/>
       <path fill="${on ? '#c55b42' : '#50426f'}" d="M-77 0L0-65L76 0H47L0-38L-47 0Z"/>
       <path fill="#e2f2ff" d="M-80 0L0-69L79 0L62-4L44-20L33-20L0-52L-39-18L-57-13Z"/>
       <rect x="-15" y="53" width="30" height="52" rx="9" fill="${on ? '#ff9940' : '#3b315c'}"/>
       <path class="bf-hearth" style="animation-delay:${i*.23}s" fill="${on ? '#ffdf61' : '#584870'}" d="M-33 17H-14V41H-33ZM-6 17H13V41H-6ZM21 17H40V41H21Z"/>
       ${on ? '<path d="M38-84Q-23-107 20-143T11-197Q87-161 48-131T38-84" fill="#fff4ce" opacity=".6"/>' : ''}`))
      + ridge + lit(at(194, on ? 126 : 145, on ? 1.26 : .57, fire)),
  },
  nova: {
    place: 'Moonspire',
    before: 'A little boat lost its way when the North Star fell.',
    after: 'Nova put the star back and guided the sailors home.',
    paint: on => {
      const points = [[17,220],[113,83],[202,150],[282,65],[371,142],[304,214],[202,150],[143,240]];
      return `<path stroke="#fffac2" stroke-width="2" fill="none" stroke-dasharray="${on ? '0' : '6 9'}" d="M${points.join(' ')}"/>
        ${points.map(([x,y],i)=>at(x!,y!,i===3 ? 1.58 : .51,i===3&&on ? motion('replace-star',lit(star),2.42) : i===3 ? '<circle r="19" stroke="#fff" stroke-dasharray="4 6" fill="none"/>' : lit(star))).join('')}
        <path d="M-68 310Q5 288 55 308T155 308T255 308T355 308T488 308V460H-68Z" fill="#1b3b6b"/>
        <g class="bf-homeward">${at(on ? 318 : 138,295,1.04,boat+at(20,-9,.73,passenger(on,'#ff5940')),on ? -4 : -18)}</g>
        ${on ? at(410,282,.84,house) : at(215,282,.77,lit(star))}`;
    },
  },
  shade: {
    place: 'Midnight Shrine',
    before: 'Shade lit the mountain path for travelers lost at night.',
    after: 'Nobody ever saw their guide. Only the lanterns.',
    paint: shrine,
  },
  titan: {
    place: 'Launch Bay',
    before: 'The hangar door jammed. Three bots were trapped.',
    after: 'Titan lifted the door and held it for the last little bot.',
    paint: on => `<path d="M-10 360V51L56 8H344L410 51V360H359V70H41V360Z"/>
      <path fill="#ffb340" d="M43 68H357V345H43Z"/>
      ${row(3,i=>motion('evacuate',at(95+i*104,267,i ? 1.14 : .88,`<g color="#363451" fill="#232242">${bot}
        <rect x="-29" y="-26" width="58" height="46" rx="14" fill="${['#ff6548','#71f8d8','#92aaff'][i]}" stroke="#252241" stroke-width="4"/>
        <rect x="-23" y="-15" width="46" height="29" rx="10"/>${eyes}
        <path d="M-8 26H8" stroke="#53ffdb" stroke-width="5"/></g>`),1.04+(2-i)*.5))}
      ${motion('gate',at(0,on ? -240 : -32,1,`<path fill-rule="evenodd" d="M38 12H362V364H38Z M56 258H344V319H56Z"/>
        <rect x="56" y="258" width="288" height="61" fill="#b0faff" fill-opacity=".1" stroke="#526486" stroke-width="6"/>
        ${row(5,i=>`<path stroke="#526486" stroke-width="5" d="M41 ${68+40*i}H359"/>`)}
        <path stroke="#ffbd3b" stroke-width="25" stroke-dasharray="24 15" d="M44 346H357"/>`))}
      <path d="M-30 333H430V450H-30Z"/>`,
  },
  comet: {
    place: 'Starfall Post Office',
    before: '“I miss you, Mom.” The letter was addressed to the Moon.',
    after: 'Comet flew it there. Mom wrote back, “I miss you too!”',
    paint: on => at(285,95,1,'<circle r="83" fill="#fff6cf"/><g fill="#f2dfa7"><circle cx="-39" cy="-40" r="13"/><circle cx="-52" cy="-17" r="6"/><circle cx="3" cy="48" r="14"/></g><path fill="#eedaa4" d="M0-76A80 80 0 0 1 0 76Q122-9 0-76"/>')
      + at(290,91,.84,house + at(0,2,.58,passenger(on,'#fc6794'))) + (on ? motion('delivery', at(308,34,.66,heart)) : '')
      + (on ? '<g class="bf-mail-rocket">' + rocket + '<path fill="#ffcf45" d="M-15 43H15L0 179Z"/><path fill="white" d="M-9 43H9L0 105Z"/></g>' : '')
      + (on ? '<g class="bf-delivery">' : '')
      + at(on ? 318 : 140,on ? 111 : 224,on ? .52 : 1.1,
        '<rect x="-88" y="-54" width="176" height="108" rx="9" fill="#fff4c9" stroke="#703052" stroke-width="5"/><path stroke="#eb5363" stroke-width="8" d="M-84-49L0 12L84-49" fill="none"/>'+at(0,8,.9,heart), -12) + (on ? '</g>' : ''),
  },
  rex: {
    place: 'Clock Garden',
    before: 'An egg was tangled in the vines. It squeaked.',
    after: 'Rex bit through the vines. The chick looked up at him.',
    closingCall: { line: 'Mama!', delay: 2.06, x: 74, y: 16 },
    paint: on => `${ridge}<ellipse cx="210" cy="223" rx="102" ry="118" fill="#e8fba9" stroke="#27384c" stroke-width="6"/>
      <path fill="#99cc78" d="M231 112Q345 213 247 308L204 340Q392 309 283 144Z"/>
      ${row(5,i=>at(150+i*26,248+i*37%60,.75+i%2*.46,'<ellipse rx="11" ry="15" fill="#7bb97d"/>',i*23))}
      ${on ? motion('hatch',at(217,138,2.1,chick))+'<path fill="#e8fba9" d="M113 202L151 169L187 211L234 177L259 212L300 179V249H114Z"/>' :
        '<path d="M204 103L227 142L197 155L233 201" stroke="currentColor" stroke-width="6" fill="none"/>'}
      ${row(on ? 2 : 5,i=>`<path d="M-18 ${366-i*55}Q180 ${i%2 ? 460-i*40 : 204-i*42} 423 ${320-i*52}" fill="none" stroke="currentColor" stroke-width="12"/><path fill="#3b9736" d="M80 ${352-i*52}q-24-38-53-14q14 37 53 14Z"/>`)}`,
  },
  frost: {
    place: 'Ice Kingdom',
    before: 'The ice cracked between a chick and its mom.',
    after: 'Frost froze a bridge. The chick hopped back to Mom.',
    paint: on => `${waves}<path fill="#99efff" d="M-34 246H120L93 310H-23ZM236 246H430V302H270Z"/>
      <path fill="#fff" d="M-34 246L70 224L120 246ZM236 246L301 225H430V246Z"/>
      ${on ? '<path class="bf-freeze" fill="#cffaff" d="M29 247L271 241L279 262L217 268L207 290L199 269L130 262L111 282L94 263L27 262Z"/>' : ''}
      ${motion('cross-ice',at(on ? 151 : 307,197,1.36,chick))}${at(75,185,1.6,chick)}`,
  },
  zapDrone: {
    place: 'Signal Tower',
    before: 'A little bot ran out of power halfway home.',
    after: 'Zap-Drone shared a charge. Two eyes blinked back on.',
    paint: on => `${ridge}<path d="M44 327L87 102H102L142 327H116L96 190L70 327Z"/><circle cx="94" cy="108" r="13" fill="#fff378"/>
      ${row(3,i=>motion('radio',at(97,108,1+i*.46,'<path fill="none" d="M21-38Q65 0 21 38" stroke="#cbffff" stroke-width="6"/>'),i*.31))}
      ${on ? '<path class="bf-share-spark" fill="#c1fffe" stroke="#3fabed" stroke-width="3" d="M146 168L224 179L205 199L263 237L178 209L192 189Z"/>' : ''}
      ${at(288,231,1.36,`<g class="bf-flat-bot" fill="#485798" color="#758bd3">
        ${bot}<rect x="-26" y="-23" width="52" height="39" rx="12" fill="#111d45" stroke="#abc9ff" stroke-width="4"/>
        ${on ? eyes : '<path stroke="#ff6a73" stroke-width="4" d="M-16 3H-4M5 3H17"/>'}
        <rect x="-9" y="22" width="18" height="10" rx="2" fill="${on ? '#96ff83' : '#ff6c70'}"/></g>`,on ? 0 : 32)}
      ${on ? motion('thanks',lit(at(288,132,1.11,heart)),1.51) : ''}`,
  },
  miniDragon: {
    place: 'Kiteport',
    before: 'Mini Dragon hatched in a balloon falling out of the sky.',
    after: 'One fiery hiccup sent it straight back up.',
    paint: kiteport,
  },
  ghostBuddy: {
    place: 'Moonlit Graveyard',
    before: 'The ghost in the pink bow was afraid of the dark.',
    after: 'Ghost Buddy sang to her. Soon she sang the loudest!',
    paint: on => `${ridge}${row(4,i=>at(58+i*93,277+Math.cos(i*4)*14,.97,
      '<path d="M-31 68V-14A31 31 0 0 1 31-14V68Z"/><path fill="#8064b3" d="M-4-27H4V-15H18V-7H4V9H-4V-7H-18V-15H-4Z"/>',i*8-12))}
      ${!on ? at(236,174,1.48,`<path fill="#f2e5ff" d="M-31 34V-6A31 31 0 0 1 31-6V34L15 23L0 34L-13 22Z"/>
        <path d="M-20-9L-7-13M7-13L20-9M-7 14Q0 6 7 14" stroke="#2e1d59" fill="none" stroke-width="4"/>
        <ellipse cx="-12" rx="4" ry="6"/><ellipse cx="12" rx="4" ry="6"/><path fill="#4dbafc" d="M-18 3Q-28 19-18 19T-18 3"/>${bow}`) : ''}
      ${on ? row(4,i=>motion('song',at(65+i*92,153+Math.sin(i*2)*43,i===2 ? 1.47 : 1.08,
        '<path fill="#f2e5ff" d="M-28 31V-6A28 28 0 0 1 28-6V31L15 22L0 34L-13 24Z"/>' +
        (i===2 ? bow + '<path d="M-16-5q5-11 10 0M6-5q5-11 10 0" stroke="currentColor" stroke-width="4" fill="none"/><ellipse cy="10" rx="8" ry="10"/>' :
        '<ellipse cx="-10" cy="-5" rx="4" ry="6"/><ellipse cx="10" cy="-5" rx="4" ry="6"/><ellipse cy="9" rx="5" ry="7"/>'),i*11-18),i*.32)) : ''}
      ${row(on ? 5 : 1,i=>at(on ? 45+i*73 : 133,on ? 49+18*Math.cos(i*3) : 134,on ? .7 : 1.08,
        '<path fill="#ffe995" d="M0-29L27-36V-17L6-12V19C6 39-32 39-28 21Q-24 8 0 11Z"/>',i*15-32))}`,
  },
  rustyPistol: {
    place: 'The Neon West',
    before: 'Grandpa lost his sheriff’s star down the well.',
    after: 'Ace fished it out. Grandpa pinned the star on Ace.',
    paint: on => on ? at(200,205,2.27,lit('<path fill="#ffc13d" d="M0-61L17-20L63-16L29 14L38 58L0 33L-38 58L-29 14L-63-16L-17-20Z"/><circle r="21" fill="#a54c26"/>'+spark)) :
      `<path d="M71 331V115H91V331H309V115H329V331ZM29 120L200 39L371 120ZM44 223H355V356H44Z"/>
       <path stroke="currentColor" stroke-width="5" d="M200 80V184"/><path d="M163 167H237L224 219H176Z"/>${at(197,249,.58,star)}${ridge}`,
  },
  practiceSword: {
    place: 'Cloud Peak Dojo',
    before: 'The new kid sat alone outside the dojo.',
    after: 'Kaze scooted over. “There’s room for one more.”',
    paint: on => `<path fill="#203354" d="M42 300H358V328H42ZM88 156H105V314H88ZM295 156H312V314H295Z"/>
      <path d="M23 165Q110 155 200 70Q290 155 377 165L340 184H60Z"/><path fill="#e35659" d="M48 166H352V180H48Z"/>
      ${at(on ? 150 : 201,245,1.02,bot)}${at(on ? 239 : 350,254,.85,`<g fill="#2773aa" color="#2773aa">${bot}</g>`)}
      ${on ? at(195,207,.65,heart) : ''}`,
  },
  laserRifle: {
    place: 'Prism Tower',
    before: 'The sun never reached the library below Prism Tower.',
    after: 'Titan tilted the mirrors so everyone could read.',
    paint: on => `<path d="M47 64H71V315H47ZM329 64H353V315H329Z"/>
      <path fill="none" stroke="#fff7bd" stroke-width="8" d="M120 0L70 95${on ? 'L329 145L70 201L329 237L70 294' : ''}"/>
      <g transform="translate(197 324)"><path fill="${on ? '#fffbb3' : '#797899'}" d="M-123-45Q-49-60 0-25Q49-60 123-45V27Q49 12 0 47Q-49 12-123 27Z"/>
      <path fill="none" stroke="#a86f67" stroke-width="6" d="M0-24V43M-94-24L-32-16M32-16L94-24M-94-5L-32 3M32 3L94-5"/></g>
      ${lit(at(on ? 70 : 71,on ? 294 : 95,1.25,star))}`,
  },
  rocketLauncher: {
    place: 'Comet’s Workshop',
    before: 'Grandpa was too sick to see the shooting stars.',
    after: 'Comet’s fireworks filled Grandpa’s window with stars.',
    paint: on => on ? row(8,i=>at(80+i*37,153+Math.sin(i*5)*76+i*11,.75,
      motion('drifter','<path fill="#ffaf46" d="M0 0L89-179L33-24Z"/>'+star,-i*.32)))
      + row(2,i=>at(110+i*154,104+i*42,1,motion('hatch',row(9,j=>at(0,0,1,
        '<path stroke="#fff6bd" stroke-width="5" stroke-linecap="round" d="M0-24V-45M0-55V-58"/>',40*j)),.36+i*.58)))
      + '<path d="M45 9V354H368V9H350V331H210V9H191V331H62V9Z"/>' + at(112,288,1,bot) :
      at(209,215,1.95,motion('drifter',rocket),22)+ridge,
  },
  energyKatana: {
    place: 'Moonspire',
    before: 'The lighthouse went dark. The ferry lost its way.',
    after: 'Shade left a ribbon of light to guide the ferry in.',
    paint: on => `<circle cx="${on ? 106 : 182}" cy="174" r="87" fill="#fff7c9"/>
      <circle cx="${on ? 302 : 206}" cy="174" r="88" fill="#854bae"/>
      ${on ? lit('<path fill="#fafcff" d="M125 354L190 190L278 22L212 203Z"/>'+at(201,191,1.24,star)) : ''}${waves}${at(on ? 104 : 318,291,.92,boat)}`,
  },
  thunderHammer: {
    place: 'The Echo Caves',
    before: 'The valley’s last rain cloud was trapped in crystal.',
    after: 'Grim cracked the crystal. Down came the rain!',
    paint: on => `<path d="M38 363L99 158L174 330L212 85L338 303L373 176L410 393Z"/>
      <path fill="#855bed" d="M124 285L98 127L205 31L294 148L257 320Z"/><path fill="#d6acff" d="M98 127L205 31L155 165L124 285Z"/>
      ${on ? lit('<path fill="#fff261" d="M231 74L141 206L198 193L166 290L260 152L206 167Z"/>') : ''}
      ${at(202,on ? 78 : 177,on ? 1.4 : .88,`<path fill="#c3cef9" stroke="#422a75" stroke-width="5" d="M-46 23A25 25 0 1 1-39-25A37 37 0 0 1 33-20A25 25 0 1 1 42 23Z"/>
        <path fill="none" stroke="#75eaff" stroke-width="8" stroke-linecap="round" d="M-31 36l-6 12M0 36l-6 12M31 36l-6 12"/>`)}${ridge}
      ${on ? '<path fill="none" stroke="#ffeb9c" stroke-width="8" d="M222 148L170 110L183 84L158 73L170 50"/>' + row(12,i=>at(55+i*27,233+i*59%102,.75,'<path d="M-4-22L-11 5" stroke="#87eaff" stroke-width="8" stroke-linecap="round"/>')) : ''}`,
  },
  stickyBomb: {
    place: 'Kiteport Candy Fair',
    before: 'The candy cart got stuck at the bottom of the hill.',
    after: 'Rex blew a bubble big enough to float it to the fair.',
    paint: on => at(198,on ? 185 : 260,1,motion('drifter',`<path d="M-83 76V-9H-71V76H71V-9H83V76ZM-92 52H92V114H-92Z"/>
      ${row(6,i=>`<path fill="${i%2 ? '#fff3b3' : '#ea4961'}" d="M${-99+i*33} -14h33v40q-16 18-33 0Z"/>`)}
      <circle cy="-62" r="${on ? 94 : 34}" fill="#ff79c1"/><ellipse cx="-19" cy="-76" rx="11" ry="17" fill="#ffdeee"/>`),on ? -14 : 0),
  },
  mineLayer: {
    place: 'Clock Garden',
    before: 'The baker kept sleeping through the morning bell.',
    after: 'Titan grew a giant alarm clock. It woke the whole town!',
    paint: on => row(on ? 1 : 5,i=>at(on ? 200 : 72+i*64,on ? 206 : 214+61*Math.cos(i*3),on ? 1.93 : .77,
      `<path d="M-4 28H4V180H-4Z"/>
        ${on ? '<path fill="#ff7261" stroke="currentColor" stroke-width="3" d="M-66-42Q-50-83-22-65ZM66-42Q50-83 22-65Z"/><path fill="none" stroke="#fff7b0" stroke-width="4" stroke-linecap="round" d="M-72-48L-82-56M-63-60L-67-72M72-48L82-56M63-60L67-72"/>' : ''}
        <circle r="56"/><circle r="43" fill="#ffde88"/>
        <path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="6" d="M0-33V0L21 10"/>${at(-34,-27,.72,spark)}`))+ridge+at(326,296,1.04,house),
  },
  lightningStaff: {
    place: 'Storm Orchard',
    before: 'A storm blew the fireflies away from their tree.',
    after: 'Volt lit every branch so they could find it again.',
    paint: on => `<path d="M151 324L186 209L62 118L180 167L130 63L208 153L264 60L240 156L350 108L218 208L250 335Z"/>
      ${on ? [[62,118],[130,63],[264,60],[350,108],[189,148],[245,152],[208,215]].map(([x,y])=>at(x!,y!,.95,lit(star))).join('') :
      '<path fill="#fff492" d="M256-13L158 89L209 72L199 138L256 42L198 59Z"/>'}${ridge}
      ${row(6,i=>at(on ? 73+i*49 : 63+i*52, on ? 84+Math.sin(i*4)*65 : 268+i%2*22,.67,
        '<ellipse fill="#fff" cx="-9" cy="-9" rx="8" ry="11"/><ellipse fill="#fff" cx="9" cy="-9" rx="8" ry="11"/><circle r="12" fill="#ffdf37"/>'))}`,
  },
  freezeWand: {
    place: 'The Winter Fair',
    before: 'A little chick hatched too late to see the snow.',
    after: 'Frost saved one perfect snowflake just for her.',
    paint: on => `${on ? '<circle cx="291" cy="134" r="67" fill="#ffbb3d"/>' : ''}
      ${at(170,177,on ? 1.33 : .86,lit(row(6,i=>`<path transform="rotate(${i*60})" d="M0 0V-88M-25-66L0-43L25-66" stroke="#c7ffff" fill="none" stroke-width="10"/>`)))}${ridge}${at(269,279,1.33,chick)}`,
  },
  fireWave: {
    place: 'Ember Coast',
    before: 'The tide left three baby turtles shivering on the sand.',
    after: 'Blaze warmed a wave to carry them out to sea.',
    paint: on => `<circle cx="192" cy="${on ? 236 : 120}" r="79" fill="#ffc850"/>
      <path d="M1 331Q68 81 266 168Q162 174 205 239T412 184V460H1Z"/>
      ${on ? '<path fill="#ffb958" d="M0 325Q46 103 243 165Q90 182 0 368Z"/>' : ''}
      ${row(3,i=>at(91+i*94,on ? 259-42*Math.sin(i*1.7) : 313+i%2*12,.87,
        '<path fill="#9de675" d="M-19 0L-43-21L-34 2L-46 20L-16 12L14 32L25 5L17-28Z"/><circle fill="#b0f073" cx="29" cy="-6" r="16"/><circle cx="34" cy="-11" r="4"/><ellipse fill="#2ab398" stroke="#083957" stroke-width="4" rx="28" ry="22"/><path fill="#c8ff54" d="M-16 3L-4-12L14-4L10 11L-9 13Z"/>',on ? -16 : 0))}`,
  },
  blackHoleOrb: {
    place: 'The Silent Observatory',
    before: 'Eleven baby stars were lost in the dark.',
    after: 'Nova gathered them in her orb for the trip home.',
    paint: on => `<circle cx="200" cy="182" r="${on ? 126 : 51}"/>
      <ellipse cx="200" cy="182" rx="185" ry="42" fill="none" stroke="#cf8cff" stroke-width="11" transform="rotate(-27 200 182)"/>
      ${row(11,i=>at(200+Math.cos(4*i)*(on?80:155),182+Math.sin(i*4)*(on?76:144),.56,lit(spark)))}`,
  },
  magmaCannon: {
    place: 'Mount Rumble',
    before: 'A cold snap froze the pipes in Ember Valley.',
    after: 'Grim thawed the pipes with hot rocks. Water at last!',
    paint: on => `<path d="M-10 389L153 132H231L417 389Z"/>
      <path d="M153 132H231L276 196L213 164L176 251L173 169L107 194Z" fill="#ff7739"/>
      ${on ? row(7,i=>at(50+i*49,240-Math.sin(i*.56)*161,.53,lit(fire),i*10-30)) : at(191,111,.85,fire)}${ridge}${row(4,i=>at(48+98*i,326,.84,house))}
      ${at(202,270,1.1,`<path stroke="#152047" stroke-width="30" fill="none" d="M-39 74V0H19V17"/>
        <path stroke="#aebdd9" stroke-width="20" fill="none" d="M-39 74V0H19V17"/>
        <path fill="#f95158" d="M-29-16V-24H3V-16H-8V-9H-18V-16Z"/>
        ${on ? '<path fill="#69e3ff" d="M11 17H27V52L47 43L36 60L67 69H-14L6 61L-7 48L11 54Z"/><path stroke="white" stroke-width="4" d="M16 19V50"/>' :
          '<path fill="#bceaff" d="M5 17H33L27 39L21 28L13 50Z"/>'}`)}`,
  },
  frostSaber: {
    place: 'Polar Lake',
    before: 'The skaters got lost when the northern lights faded.',
    after: 'The skaters followed Kaze’s glowing trail back to shore.',
    paint: on => `${row(on ? 1 : 4,i=>`<path fill="none" stroke="${i%2 ? '#ad8aff' : '#7effed'}" stroke-width="${on ? 18 : 10}" d="M13 ${on ? 297 : 73+i*26}q79-73 171-5t217-37"/>`)}
      <path d="M0 294L121 149L183 252L266 147L430 305V428H0Z"/>
      ${on ? lit('<path fill="#71ffec" d="M30 331L202 286L171 314L371 285L142 347L171 316Z"/>'+at(175,312,.89,star)) : ''}${at(358,251,.89,house)}${at(on ? 273 : 85,277,.69,skater)}${at(on ? 219 : 31,289,.57,skater)}`,
  },
};
