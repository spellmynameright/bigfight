/** Each painting has a quiet state and an answer, drawn in the same 400-unit frame. */
interface Origin {
  place: string;
  before: string;
  after: string;
  paint: (after: boolean) => string;
}

const row = (n: number, paint: (i: number) => string) => Array.from({ length: n }, (_, i) => paint(i)).join('');
const at = (x: number, y: number, scale: number, art: string, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${art}</g>`;
const star = '<path fill="#fff7ab" d="M0-40L6-9L31 0L6 7L0 40L-7 7L-31 0L-7-9Z"/>';
const spark = '<path fill="#fff" d="M0-17L4-5L15 0L4 4L0 17L-4 4L-15 0L-4-5Z"/>';
const eyes = '<g fill="#fffbd0"><ellipse cx="-9" cy="0" rx="4" ry="7"/><ellipse cx="9" cy="0" rx="4" ry="7"/></g>';
const lantern = `<path d="M-12-25V-31A12 14 0 0 1 12-31V-25M0 21V43" fill="none" stroke="currentColor" stroke-width="4"/>
  <rect x="-21" y="-25" width="42" height="51" rx="15" fill="#ff7742"/>
  <ellipse rx="14" ry="23" fill="#ffdc64"/><ellipse rx="7" ry="21" fill="#fffbc8"/>
  <path d="M-15-27H15V-21H-15ZM-15 21H15V27H-15ZM0 36L6 53H-6Z"/>`;
const fire = `<path fill="#ff4724" d="M0 38Q-48 33-33-25L-22-7Q2-38-8-63Q24-46 23-14L34-24Q52 32 0 38Z"/>
  <path fill="#ffe04a" d="M0 38Q-30 36-21-9L-12 3L7-36Q5-20 19-4Q36 30 0 38Z"/>
  <path fill="#fffddf" d="M0 38Q-14 30-10 14L-4 19L5-7Q26 29 0 38Z"/>`;
const chick = `<path d="M-23 14Q-36 6-40-8L-24-2Q-26-32 0-32Q24-32 24-4L41-12Q38 7 23 15Q20 32 0 32T-23 14"/>
  <ellipse fill="#fff9e7" cy="13" rx="15" ry="16"/>${eyes}<path fill="#ffa539" d="M-7 0H7L0 7Z"/>`;
const balloon = `<path d="M-18 41L-10 67H10L18 41" stroke="currentColor" stroke-width="3" fill="none"/>
  <path d="M-18 41Q-80-43 0-52Q80-43 18 41Z" fill="#fc5065"/>
  <path d="M-8 41Q-44-41 0-52Q44-41 8 41Z" fill="#fff6b0"/><path d="M-15 58H15L10 75H-10Z"/>`;
const rocket = `<path d="M-17 7Q-44 22-40 53L0 32L40 53Q44 22 17 7" fill="#ff4653"/>
  <path fill="#fff7db" d="M-17 35Q-35-31 0-68Q35-31 17 35Z"/><path d="M-19-34Q-12-58 0-68Q12-58 19-34Z" fill="#ff4653"/>
  <circle r="14"/><circle r="9" fill="#38dffc"/><path d="M-16 35H16V44H-16Z"/>`;
const bot = `<rect x="-28" y="-25" width="56" height="43" rx="13"/>${eyes}
  <path d="M-14 20H14V43H-14ZM-13 42L-21 54H-10L-4 42M5 42L14 53H23L13 42"/>
  <path d="M-9 24L-35 33M10 25L35 16M0-22V-36" fill="none" stroke="currentColor" stroke-width="6"/><circle cy="-37" r="6"/>`;
const ridge = '<path d="M-60 340L27 304L66 307L159 273L232 300L316 284L479 342V475H-60Z"/>';
const waves = '<path d="M-20 308Q84 339 187 311T420 312V460H-20Z"/>';
const motion = (name: string, art: string, delay = 0) =>
  `<g class="bf-${name}" style="animation-delay:${delay}s">${art}</g>`;
const lit = (shape: string) => `<g class="bf-lit">${shape}</g>`;

export const origins: Readonly<Record<string, Origin>> = {
  volt: {
    place: 'Neon Rooftop',
    before: 'The whole city went dark. Volt had one charge left.',
    after: 'Volt gave it all. The city sent it back.',
    paint: on => row(8, i => {
      const h = [170, 218, 147, 266, 312, 161, 195, 136][i]!;
      return at(i*55, 392-h, 1, `<path d="M-31 0H-15V-16H-3V-44H2V-16H14V0H31V330H-31Z"/>
        ${on ? row(15, j => `<rect x="${-20+j%3*15}" y="${10+Math.floor(j/3)*23}" width="8" height="14" fill="${j%4 ? '#b5ffff' : '#fff091'}"/>`) : ''}`);
    }) + lit(on ? '<path fill="white" d="M276-38L181 28L222 22L201 62L246 11L213 16Z"/>' + at(220,42,1.3,star) : at(220,42,.38,spark)),
  },
  kaze: {
    place: 'Cloud Peak',
    before: 'Kaze tied a wish to a kite. The wind stole it.',
    after: 'By sunrise, Kaze could outrun the wind.',
    paint: on => motion('drifter', at(on ? 105 : 250, on ? 175 : 99, on ? 1.37 : .77,
      `<path stroke="#ffffff" stroke-width="2" fill="none" d="M0 85Q12 148-94 144T-241 194"/>
       <path fill="#f44554" d="M0-69L67-15L0 89L-67-15Z"/><path fill="#fff099" d="M0-69V89L-67-15H67Z"/>
       <path d="M-67-15H67M0-69V89" stroke="currentColor" stroke-width="3"/>${at(0,-14,.6,star)}
       <path fill="#ff4569" d="M-33 111L-12 124L-1 100L13 127L-12 124L-24 143Z"/>`, on ? -18 : 25))
      + '<path d="M0 387L164 268L211 314L325 201L470 370V460H0Z"/>',
  },
  grim: {
    place: 'Crystal Cavern',
    before: 'Three little taps came from behind the rockslide.',
    after: 'Grim answered with one big stomp. Three miners walked out.',
    paint: on => `<path d="M-40 370L18 185L88 90L229 27L352 113L448 370V456H-40Z"/>
      <path fill="${on ? '#ffdc8a' : '#120d26'}" d="M79 350V210Q172 48 307 189L333 350Z"/>
      ${on ? row(3, i => at(133+i*70, 243+i%2*21, 1, bot+at(0,-25,.35,star))) :
      row(6, i => at(113+i%3*81,215+Math.floor(i/3)*87,1,'<path fill="#483364" stroke="currentColor" stroke-width="6" d="M-57 3L-22-59L42-43L61 33L-21 66Z"/>',i*27))
      + row(3, i => at(147+i*47,139-Math.sin(i*1.6)*17,.6,spark))}${ridge}`,
  },
  ace: {
    place: 'The Neon West',
    before: 'Ace was a ranch hand when the night train lost its brakes.',
    after: 'One lasso stopped that train. The town pinned on a star.',
    paint: on => `<path d="M-40 277H440V293H-40ZM0 290L100 413H132L36 290M340 290L275 426H309L372 290"/>
      <g class="bf-train" transform="translate(${on ? 86 : 187} 0)"><path d="M-17 225V182H6L-6 134H48L35 181H99V114H196V243H-27Z"/>
      <path fill="#ffda73" d="M112 130H141V171H112ZM152 130H181V171H152Z"/><circle cx="-10" cy="197" r="11" fill="#fff6ad"/>
      ${row(3,i=>at(24+68*i,243,1,'<circle r="33"/><circle r="19" fill="#976167"/><circle r="8"/>'))}</g>
      ${on ? '<path fill="none" stroke="#ffde81" stroke-width="6" d="M-99 192Q214 84 168 180T108 175L-49 242"/>'+lit(at(213,84,1.2,'<path fill="#ffcf44" d="M0-57L16-17L61-15L27 13L36 55L0 32L-36 55L-27 13L-61-15L-16-17Z"/>'+spark)) : ''}`,
  },
  blaze: {
    place: 'Ember Valley',
    before: 'On the coldest night, Blaze kept one last ember alive.',
    after: 'By morning, every chimney in the valley was warm.',
    paint: on => row(5,i => at(20+i*92,250+Math.cos(i*3)*24,.88,
      `<path d="M-59 123V0H-77L0-65L29-42V-74H48V-23L76 0H60V123Z"/>
       <path fill="${on ? '#ffdf61' : '#584870'}" d="M-33 17H-14V41H-33ZM-6 17H13V41H-6ZM21 17H40V41H21Z"/>
       ${on ? '<path d="M38-84Q-23-107 20-143T11-197Q87-161 48-131T38-84" fill="#fff4ce" opacity=".6"/>' : ''}`))
      + ridge + lit(at(194, on ? 126 : 145, on ? 1.26 : .57, fire)),
  },
  nova: {
    place: 'Moonspire',
    before: 'Every night, Nova counted the stars. One was missing.',
    after: 'She jumped higher each night until she put it back.',
    paint: on => {
      const points = [[17,220],[113,83],[202,150],[282,65],[371,142],[304,272],[202,150],[143,290]];
      return `<path stroke="#fffac2" stroke-width="2" fill="none" stroke-dasharray="${on ? '0' : '6 9'}" d="M${points.join(' ')}"/>
        ${points.map(([x,y],i)=>at(x!,y!,i===3 ? 1.58 : .51,i===3&&!on ? '<circle r="19" stroke="#fff" stroke-dasharray="4 6" fill="none"/>' : lit(star))).join('')}
        ${on ? '' : at(194,299,.97,lit(star))}`;
    },
  },
  shade: {
    place: 'Midnight Shrine',
    before: 'Shade lit the mountain path for travelers lost at night.',
    after: 'Nobody ever saw their guide. Only the lanterns.',
    paint: on => `<path d="M29 37Q190 75 371 37L351 71L313 77V108H341V123H313L324 352H277L284 123H114L123 352H76L87 123H49V108H87V77L49 70ZM114 81V108H284V81Z" fill-rule="evenodd"/>
      ${ridge}${row(on ? 8 : 1,i=>at(186+Math.sin(i*1.34)*110,176+i*20,1.1-i*.085,motion('wake',lit(lantern),i*.19),9*Math.sin(i)))}`,
  },
  titan: {
    place: 'Launch Bay',
    before: 'Titan was built to shut the hangar doors.',
    after: 'When the alarms rang, Titan held them open for every last bot.',
    paint: on => `<path d="M-10 360V51L56 8H344L410 51V360H359V70H41V360Z"/>
      <path fill="#ffb340" d="M43 68H357V345H43Z"/>
      ${row(3,i=>at(95+i*104,260,1.42,bot))}
      ${motion('gate',at(0,on ? -240 : -45,1,`<path d="M38 59H362V364H38Z"/>
        ${row(6,i=>`<path stroke="#526486" stroke-width="5" d="M41 ${84+40*i}H359"/>`)}
        <path stroke="#ffbd3b" stroke-width="25" stroke-dasharray="24 15" d="M44 346H357"/>`))}
      <path d="M-30 333H430V450H-30Z"/>`,
  },
  comet: {
    place: 'Starfall Post Office',
    before: 'One letter waited for years. Its address? The Moon.',
    after: 'Comet built a rocket and finished the route.',
    paint: on => at(285,95,1,'<circle r="83" fill="#fff6cf"/><path fill="#eedaa4" d="M0-76A80 80 0 0 1 0 76Q122-9 0-76"/>')
      + (on ? motion('drifter',at(146,215,1.36,rocket+'<path fill="#ffcf45" d="M-15 43H15L0 179Z"/><path fill="white" d="M-9 43H9L0 105Z"/>',41)) : '')
      + at(on ? 266 : 140,on ? 85 : 224,on ? .48 : 1.1,
        '<rect x="-88" y="-54" width="176" height="108" rx="9" fill="#fff4c9"/><path stroke="#eb5363" stroke-width="8" d="M-84-49L0 12L84-49" fill="none"/><circle r="17" fill="#e33044"/>'+spark, -12),
  },
  rex: {
    place: 'Clock Garden',
    before: 'Rex heard a squeak inside the vines. An egg!',
    after: 'One chomp freed a tiny friend who called Rex “Mama!”',
    paint: on => `${ridge}<ellipse cx="210" cy="223" rx="102" ry="118" fill="#e8fba9"/>
      ${on ? at(217,138,2.1,chick)+'<path fill="#e8fba9" d="M113 202L151 169L187 211L234 177L259 212L300 179V249H114Z"/>' :
        '<path d="M204 103L227 142L197 155L233 201" stroke="currentColor" stroke-width="6" fill="none"/>'}
      ${row(on ? 2 : 5,i=>`<path d="M-18 ${366-i*55}Q180 ${i%2 ? 460-i*40 : 204-i*42} 423 ${320-i*52}" fill="none" stroke="currentColor" stroke-width="12"/><path fill="#3b9736" d="M80 ${352-i*52}q-24-38-53-14q14 37 53 14Z"/>`)}`,
  },
  frost: {
    place: 'Ice Kingdom',
    before: 'The sea split the ice. One chick stayed behind.',
    after: 'Frost froze a bridge all the way home.',
    paint: on => `${waves}<path fill="#99efff" d="M-34 246H120L93 310H-23ZM236 246H430V302H270Z"/>
      <path fill="#fff" d="M-34 246L70 224L120 246ZM236 246L301 225H430V246Z"/>
      ${on ? '<path fill="#cffaff" d="M29 247L271 241L279 262L217 268L207 290L199 269L130 262L111 282L94 263L27 262Z"/>' : ''}
      ${at(on ? 151 : 307,197,1.36,chick)}${at(75,185,1.6,chick)}`,
  },
  zapDrone: {
    place: 'Signal Tower',
    before: 'A broken radio picked up a tiny call for help.',
    after: 'Zap-Drone followed that signal and found a best friend.',
    paint: on => `${ridge}<path d="M44 327L87 102H102L142 327H116L96 190L70 327Z"/><circle cx="94" cy="108" r="13" fill="#fff378"/>
      ${row(3,i=>at(97,108,1+i*.46,'<path fill="none" d="M21-38Q65 0 21 38" stroke="#cbffff" stroke-width="6"/>'))}
      ${at(288,236,1.34,bot,on ? 0 : 32)}
      ${on ? lit(at(276,130,1.2,'<path fill="#ff4d87" d="M0 30L-26 5C-55-29-10-44 0-17C14-44 57-29 26 5Z"/>')) : ''}`,
  },
  miniDragon: {
    place: 'Kiteport',
    before: 'Mini Dragon hatched in a balloon falling out of the sky.',
    after: 'One fiery hiccup sent it straight back up.',
    paint: on => motion('drifter',at(199,on ? 159 : 207,2.35,balloon+(on ? lit(at(0,44,.44,fire)) : ''),on ? -6 : 29))
      + at(40,129,.56,balloon,-8) + at(359,248,.78,balloon,13),
  },
  ghostBuddy: {
    place: 'Moonlit Graveyard',
    before: 'Ghost Buddy practiced a scary howl. It came out as a song.',
    after: 'By midnight, the whole graveyard was singing along.',
    paint: on => `${ridge}${row(4,i=>at(58+i*93,277+Math.cos(i*4)*14,.97,
      '<path d="M-31 68V-14A31 31 0 0 1 31-14V68Z"/><path fill="#8064b3" d="M-4-27H4V-15H18V-7H4V9H-4V-7H-18V-15H-4Z"/>',i*8-12))}
      ${on ? row(4,i=>motion('song',at(65+i*92,153+Math.sin(i*2)*43,1.16,
        '<path fill="#f2e5ff" d="M-28 31V-6A28 28 0 0 1 28-6V31L15 22L0 34L-13 24Z"/><ellipse cx="-10" cy="-5" rx="4" ry="6"/><ellipse cx="10" cy="-5" rx="4" ry="6"/><ellipse cy="9" rx="5" ry="7"/>',i*11-18),i*.32)) : ''}
      ${row(on ? 5 : 1,i=>at(on ? 45+i*73 : 173,on ? 49+18*Math.cos(i*3) : 163,on ? .7 : 1.7,
        '<path fill="#ffe995" d="M0-29L27-36V-17L6-12V19C6 39-32 39-28 21Q-24 8 0 11Z"/>',i*15-32))}`,
  },
  rustyPistol: {
    place: 'The Neon West',
    before: 'Ace found a rusty old prize at the bottom of a well.',
    after: 'Under the mud was a star just like Grandpa’s.',
    paint: on => on ? at(200,205,2.27,lit('<path fill="#ffc13d" d="M0-61L17-20L63-16L29 14L38 58L0 33L-38 58L-29 14L-63-16L-17-20Z"/><circle r="21" fill="#a54c26"/>'+spark)) :
      `<path d="M71 331V115H91V331H309V115H329V331ZM29 120L200 39L371 120ZM44 223H355V356H44Z"/>
       <path stroke="currentColor" stroke-width="5" d="M200 80V184"/><path d="M163 167H237L224 219H176Z"/>${at(197,249,.58,star)}${ridge}`,
  },
  practiceSword: {
    place: 'Cloud Peak Dojo',
    before: 'Eleven kids carved their initials into the same practice sword.',
    after: 'Every one of them grew up to be a fighter.',
    paint: on => `<path d="M38 316H362V394H38ZM71 180H328L200 73Z"/>
      ${row(11,i=>on ? at(62+i*27,226+Math.abs(i-5)*8,.49,lit(star)) :
        at(82+i*24,247,.87,'<path d="M0 0L-7 53L9 0Z"/>',12))}`,
  },
  laserRifle: {
    place: 'Prism Tower',
    before: 'A single sunbeam slipped inside Volt’s tower.',
    after: 'It bounced between the mirrors for a hundred years.',
    paint: on => `<path d="M47 64H71V315H47ZM329 64H353V315H329Z"/>
      <path fill="none" stroke="#fff7bd" stroke-width="8" d="M120 0L70 95${on ? 'L329 145L70 201L329 237L70 294' : ''}"/>
      ${lit(at(on ? 70 : 71,on ? 294 : 95,1.25,star))}`,
  },
  rocketLauncher: {
    place: 'Comet’s Workshop',
    before: 'Comet promised to bring home a piece of the sky.',
    after: 'The sky sent a whole meteor shower instead.',
    paint: on => on ? row(8,i=>at(80+i*37,153+Math.sin(i*5)*76+i*11,.75,
      motion('drifter','<path fill="#ffaf46" d="M0 0L89-179L33-24Z"/>'+star,-i*.32))) :
      at(209,215,1.95,motion('drifter',rocket),22)+ridge,
  },
  energyKatana: {
    place: 'Moonspire',
    before: 'For one breath, the twin moons lined up.',
    after: 'When they parted, a ribbon of light stayed behind.',
    paint: on => `<circle cx="${on ? 106 : 182}" cy="174" r="87" fill="#fff7c9"/>
      <circle cx="${on ? 302 : 206}" cy="174" r="88" fill="#854bae"/>
      ${on ? lit('<path fill="#fafcff" d="M125 354L190 190L278 22L212 203Z"/>'+at(201,191,1.24,star)) : ''}${ridge}`,
  },
  thunderHammer: {
    place: 'The Echo Caves',
    before: 'Grim heard thunder deep underground, even on sunny days.',
    after: 'A tiny storm was trapped in the biggest crystal.',
    paint: on => `<path d="M38 363L99 158L174 330L212 85L338 303L373 176L410 393Z"/>
      <path fill="#855bed" d="M124 285L98 127L205 31L294 148L257 320Z"/><path fill="#d6acff" d="M98 127L205 31L155 165L124 285Z"/>
      ${on ? lit('<path fill="#fff261" d="M231 74L141 206L198 193L166 290L260 152L206 167Z"/>') : at(212,154,.75,star)}${ridge}`,
  },
  stickyBomb: {
    place: 'Kiteport Candy Fair',
    before: 'A bubblegum contest got a little out of hand.',
    after: 'The champion’s bubble took the whole candy stand with it.',
    paint: on => at(198,on ? 185 : 260,1,motion('drifter',`<path d="M-83 76V-9H-71V76H71V-9H83V76ZM-92 52H92V114H-92Z"/>
      ${row(6,i=>`<path fill="${i%2 ? '#fff3b3' : '#ea4961'}" d="M${-99+i*33} -14h33v40q-16 18-33 0Z"/>`)}
      <circle cy="-62" r="${on ? 94 : 34}" fill="#ff79c1"/><ellipse cx="-19" cy="-76" rx="11" ry="17" fill="#ffdeee"/>`),on ? -14 : 0),
  },
  mineLayer: {
    place: 'Clock Garden',
    before: 'Every midnight, a new clock grew in the garden.',
    after: 'Rex dug up the very first one. It was still ticking.',
    paint: on => row(on ? 1 : 5,i=>at(on ? 200 : 72+i*64,on ? 188 : 214+61*Math.cos(i*3),on ? 2.35 : .77,
      `<path d="M-4 28H4V180H-4Z"/><circle r="56"/><circle r="43" fill="#ffde88"/>
        <path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="6" d="M0-33V0L21 10"/>${at(-34,-27,.72,spark)}`))+ridge,
  },
  lightningStaff: {
    place: 'Storm Orchard',
    before: 'Lightning struck the old tree seven nights in a row.',
    after: 'On the eighth morning, every branch bloomed with sparks.',
    paint: on => `<path d="M151 324L186 209L62 118L180 167L130 63L208 153L264 60L240 156L350 108L218 208L250 335Z"/>
      ${on ? [[62,118],[130,63],[264,60],[350,108],[189,148],[245,152],[208,215]].map(([x,y])=>at(x!,y!,.95,lit(star))).join('') :
      '<path fill="#fff492" d="M256-13L158 89L209 72L199 138L256 42L198 59Z"/>'}${ridge}`,
  },
  freezeWand: {
    place: 'The Winter Fair',
    before: 'Frost wished the last snowflake of winter would stay.',
    after: 'It followed Frost all the way into summer.',
    paint: on => `${on ? '<circle cx="291" cy="134" r="67" fill="#ffbb3d"/>' : ''}
      ${at(170,177,on ? 1.33 : .86,lit(row(6,i=>`<path transform="rotate(${i*60})" d="M0 0V-88M-25-66L0-43L25-66" stroke="#c7ffff" fill="none" stroke-width="10"/>`)))}${ridge}`,
  },
  fireWave: {
    place: 'Ember Coast',
    before: 'Blaze raced the sunset down to the sea.',
    after: 'One wave caught the sun and never cooled off.',
    paint: on => `<circle cx="192" cy="${on ? 236 : 120}" r="79" fill="#ffc850"/>
      <path d="M1 331Q68 81 266 168Q162 174 205 239T412 184V460H1Z"/>
      ${on ? row(4,i=>at(89+i*48,211+Math.cos(i*2)*20,.82,lit(fire),28)) : ''}`,
  },
  blackHoleOrb: {
    place: 'The Silent Observatory',
    before: 'Nova kept a list of stars that disappeared.',
    after: 'She found them all inside one tiny orb.',
    paint: on => `<circle cx="200" cy="182" r="${on ? 126 : 51}"/>
      <ellipse cx="200" cy="182" rx="185" ry="42" fill="none" stroke="#cf8cff" stroke-width="11" transform="rotate(-27 200 182)"/>
      ${row(11,i=>at(200+Math.cos(4*i)*(on?80:155),182+Math.sin(i*4)*(on?76:144),.56,lit(spark)))}`,
  },
  magmaCannon: {
    place: 'Mount Rumble',
    before: 'Everyone in Ember Valley knew when the mountain sneezed.',
    after: 'A glowing stone landed in every backyard.',
    paint: on => `<path d="M-10 389L153 132H231L417 389Z"/>
      <path d="M153 132H231L276 196L213 164L176 251L173 169L107 194Z" fill="#ff7739"/>
      ${on ? row(7,i=>at(50+i*49,240-Math.sin(i*.56)*161,.53,lit(fire),i*10-30)) : at(191,111,.85,fire)}${ridge}`,
  },
  frostSaber: {
    place: 'Polar Lake',
    before: 'The northern lights fell asleep on a frozen lake.',
    after: 'At dawn, one streak of green stayed in the ice.',
    paint: on => `${row(on ? 1 : 4,i=>`<path fill="none" stroke="${i%2 ? '#ad8aff' : '#7effed'}" stroke-width="${on ? 18 : 10}" d="M13 ${on ? 297 : 73+i*26}q79-73 171-5t217-37"/>`)}
      <path d="M0 294L121 149L183 252L266 147L430 305V428H0Z"/>
      ${on ? lit('<path fill="#71ffec" d="M30 331L202 286L171 314L371 285L142 347L171 316Z"/>'+at(175,312,.89,star)) : ''}`,
  },
};
