// The reward camera sees a 600-unit square. Ground crosses y=495, with
// enough room in front for a step towards the camera during the combo.
const repeat = (n: number, fn: (i: number) => string) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const mirror = (art: string) => art + `<g transform="translate(600 0) scale(-1 1)">${art}</g>`;
const at = (x: number, y: number, s: number, art: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${art}</g>`;
const glint = '<path fill="#fffbd0" d="M0-19L5-4L20 0L5 4L0 19L-5 4L-20 0L-5-4Z"/>';
const ember = '<path fill="#ff5632" d="M-8 13Q-24-4-3-12L-1-31Q26-4 9 14Z"/><path fill="#fff8ae" d="M-6 12Q-10 5 4-8L7 12Z"/>';
const rivet = '<circle r="7" fill="#181635"/><path d="M-4-2H3" stroke="#a7bbdf" stroke-width="3"/>';
const lamps = (color: string) => repeat(7, i => `<path class="bf-runlight" style="animation-delay:${i*.12}s" d="M${47+i*78} 550h39l-7 9h-40Z" fill="${color}"/>`);
const stars = repeat(16,i => at(22 + i * 173 % 560, i*i*37%418, .32+i%3*.18,
  `<g class="bf-pulse-light" style="animation-delay:-${i*.27}s">${glint}</g>`));
const ridge = '<path fill="#24163f" d="M-130 471L46 369L92 382L173 291L290 455L501 317L540 378L626 299L722 524H-130Z"/>';
const cloud = '<path d="M-112 0Q-85-37-56-23Q-20-101 42-44Q75-57 95-12L151 0Z" fill="#fff8e7"/>';
const leaves = repeat(9,i=>at(i*71,466+i%3*8,.44+i%4*.12,
  '<path fill="#1d6e51" d="M0 20Q-8-60-79-76Q-77-20 0 20Q88-28 67-92Q7-34 0 20"/><path d="M0 21Q-39-76 14-113Q45-49 0 21" fill="#90dd34"/>'));
const roof = repeat(13,i=> {
  const y = 299 + i*93%157;
  return `<g transform="translate(${i*67-108} ${y})"><path fill="#1b1751" d="M0 181V0H14V-21H38V0H60V181Z"/>
    <path d="M27-22V-59" stroke="#28124e" stroke-width="5"/><circle cy="-60" cx="27" r="5" fill="#ff5589"/>
    <path class="bf-runlight" style="animation-delay:-${i*.27}s" d="M9 11H43M9 31H43M9 51H43M9 71H43" stroke="#51f6ff" stroke-dasharray="9 6" stroke-width="9"/></g>`;
});
const floe = `<path fill="#13449d" d="M0 531L90 469H507L594 522L540 588L395 628L58 593Z"/>
  <path fill="#66cffa" d="M0 531L117 545L143 615L53 590ZM333 550L400 528L365 607L325 615ZM450 534L594 522L519 580Z"/>
  <path fill="#afffff" stroke="#f7ffff" stroke-width="9" d="M5 522L103 465L244 479L366 465L506 471L590 521L422 542L332 536L259 553L114 541Z"/>
  <path fill="#56bbed" d="M15 518L161 501L97 515L203 525L55 529ZM540 494L427 510L501 509L436 527L570 514Z"/>`;
const ribbon = '<path fill="none" stroke="#fff2a3" stroke-width="5" d="M-80 426Q300 536 680 426"/>';
const note = '<path fill="#ffee9d" d="M0 0V-39L42-49V-8a12 9-17 1 1-6-6V-35L6-27V0a12 9-17 1 1-6-6Z"/>';
const planets = `<circle fill="#502965" cx="300" cy="357" r="192"/><path fill="#e06cc1" d="M119 301Q229 82 440 229Q218 133 119 301"/>
  <ellipse transform="rotate(-18 300 350)" fill="none" stroke="#e093eb" stroke-width="17" cx="300" cy="350" rx="332" ry="89"/>`;

// Little pieces of the place the fighter has just come from.
export const landings: Record<string, string> = {
  volt: roof + `<path fill="#191342" d="M-85 467H683V611H-85Z"/>
    <path fill="#354fa5" d="M30 467H570L690 528H-90Z"/>
    <path stroke="#7cfbff" stroke-width="5" fill="none" d="M-45 472H646M-30 521H613M-15 489H95L131 510H181M430 515H472L496 487H632"/>
    ${mirror(at(92,488,1,rivet))}${lamps('#7cfff4')}`,
  kaze: `<g opacity=".72">${at(127,432,1.4,cloud)}${at(478,456,1.9,cloud)}</g>
    ${mirror('<path d="M-124 380Q106 451 135 357L133 385Q56 463-114 407Z" fill="#174838"/><path d="M104 345H135V475H104Z" fill="#573947"/><path d="M96 350L119 327L141 350V362H96Z" fill="#ffe8a1"/>')}
    <path fill="#0c2c36" d="M-96 473Q300 426 696 473V608H-96Z"/>
    <path d="M-96 488Q300 429 696 488V541Q299 511-96 541Z" fill="#439481"/>
    ${repeat(11,i=>`<path d="M${i*55+20} 465l${(i-5)*14} 70" stroke="#184754" stroke-width="4"/>`)}
    <path d="M-80 535Q300 506 680 535" fill="none" stroke="#c3ffb8" stroke-width="7"/>`,
  grim: `<path fill="#241439" d="M-42 520L118 477L250 462L517 473L672 536L498 608L39 581Z"/>
    <path fill="#805590" d="M-26 521L115 466L478 462L640 510L461 535L324 526L217 552Z"/>
    <path fill="#ffd861" d="M73 509L231 516L181 527L266 520L188 545L206 528ZM372 508L553 484L442 509L518 521Z"/>
    ${mirror('<path fill="#bd65f5" d="M8 531L5 396L35 351L53 401L28 542ZM59 544L64 444L96 419L103 450L82 538Z"/><path fill="#ffb9fd" d="M5 396L35 351L16 490ZM64 444L96 419L70 489Z"/>')}`,
  ace: `<path d="M-68 470H644V590H-68Z" fill="#431e34"/>${repeat(13,i=>`<path fill="${i%2?'#ab5143':'#88363b'}" d="M${i*53-38} 470h50l${(i-6)*15} 89h-62Z"/>`)}
    <path d="M-66 479H669M-81 535H667" stroke="#421a35" stroke-width="14"/>
    <path d="M-66 475H669M-81 531H667" stroke="#ffbf70" stroke-width="5"/>
    ${repeat(7,i=>at(51+i*83,540,.72,rivet))}`,
  blaze: `<path fill="#492036" d="M-44 503L96 475L204 458L502 469L651 521L480 598L20 572Z"/>
    <path fill="#98344c" d="M-44 503L95 469L368 461L565 479L651 521L445 539L310 531L129 548Z"/>
    <path fill="#ff6827" d="M-17 526L207 503L160 531L311 519L233 536L172 586L172 551L61 577L132 531ZM407 504L545 486L490 517L686 503L510 544L464 586L463 526Z"/>
    <path fill="#ffed7f" d="M30 524L196 506L147 529L192 515ZM451 512L532 492L496 510Z"/>
    ${mirror(at(95,492,1.1,'<g class="bf-pulse-light">'+ember+'</g>'))}`,
  nova: stars + `<g transform="translate(298 540)">
    ${repeat(3,i=>`<ellipse rx="${109+i*55}" ry="${12+i*9}" stroke="${i===1?'#ffa7fc':'#ffe897'}" stroke-width="4" fill="none" stroke-dasharray="99 17" class="bf-pulse-light" style="animation-delay:-${i*.4}s"/>`)}
    </g>${at(138,490,.9,glint)}${at(458,467,1.2,glint)}`,
  titan: `<path d="M-77 455H666V656H-77Z" fill="#121431"/>
    <path d="M-77 470H666L722 528H-122Z" fill="#59698a"/>
    <path d="M-20 475H620M-53 520H645" stroke="#afccec" stroke-width="5"/>
    ${mirror('<path d="M59 473H92L38 524H1ZM151 473H167L134 524H109Z" fill="#242341"/>')}
    ${repeat(15,i=>`<path d="M${i*44} 541h25l-14 24h-25Z" fill="#ffba48"/>`)}`,
  comet: `<path fill="#222459" d="M-84 462H659V603H-84Z"/><path fill="#6d6fba" d="M-35 474H630L682 530H-97Z"/>
    ${mirror('<path fill="#ffeec8" d="M124 470L170 470L65 530H-2Z"/><path fill="#ec525d" d="M110 492H131L94 512H73Z"/>')}
    <path d="M-41 535H663" stroke="#ffcec0" stroke-width="5"/>${lamps('#ff8d66')}
    ${at(493,438,.82,'<g class="bf-letter"><path fill="#fff0c4" d="M-40-24H40V24H-40Z"/><path stroke="#f04860" stroke-width="5" fill="none" d="M-40-24L0 5L40-24"/></g>')}`,
  rex: leaves + `<path fill="#14393d" d="M-53 493Q299 412 666 501L543 596H58Z"/>
    <path fill="#449446" d="M-38 504Q217 411 652 495L529 551L420 540L362 556L248 542L180 560Z"/>
    <path fill="#b7ef4f" d="M12 506L161 480L73 509L184 522L124 537ZM439 521L563 486L508 514L624 502L513 538Z"/>
    ${at(114,488,.86,'<ellipse rx="28" ry="34" fill="#fffad2"/><path d="M-23-10L-6 5L9-5L24 9" fill="none" stroke="#8cb57a" stroke-width="5"/>')}`,
  frost: floe + mirror(at(66,479,.62,glint)),
  zapDrone: roof + `<path d="M-62 510H660V654H-62Z" fill="#15153c"/>${lamps('#24ffd4')}
    ${repeat(3,i=>`<ellipse class="bf-pulse-light" cx="300" cy="507" rx="${82+i*51}" ry="${10+i*9}" style="animation-delay:-${i*.38}s" stroke="#46ffdf" stroke-width="4" fill="none"/>`)}`,
  miniDragon: `<g opacity=".72">${at(525,520,1.64,cloud)}${at(96,548,1.3,cloud)}</g>${ribbon}
    ${repeat(15,i=>`<path transform="translate(${i*53-56} ${481 - 55*((i*53-356)/380)**2})" fill="${['#ff5375','#ffd14a','#43bbef'][i%3]}" d="M-17 0H17L0 34Z"/>`)}`,
  ghostBuddy: `<path fill="#201344" d="M-36 551Q329 468 664 533V679H-36Z"/>
    ${mirror('<path fill="#211546" d="M42 534V397Q80 330 118 397V530Z"/><path d="M74 398H88V446H74Z" fill="#aa78eb"/>')}
    ${repeat(6,i=>at(42+i*93,472+i%2*38,.55+i%3*.16,`<g class="bf-wisp" style="animation-delay:-${i*.44}s">${note}</g>`))}`,
};

const crystal = '<path fill="#6130ac" d="M0-141L53-62L35 68L-32 84L-58-59Z"/><path fill="#c7f4ff" d="M0-141L-58-59L-24 57L-16-51Z"/><path fill="#cf8cff" d="M0-141L53-62L33 40L17-44Z"/>';
const sun = '<circle cx="301" cy="296" r="210" fill="#ff9954"/><path fill="#ffe783" d="M101 273A202 202 0 0 1 501 273Z"/>';
const rays = (n: number, art: string) => repeat(n,i=>`<g transform="rotate(${i*360/n} 300 300)">${art}</g>`);
const bubble = '<circle r="64" fill="#f14ab3" fill-opacity=".61" stroke="#ffc9ff" stroke-width="6"/><path d="M-47-10Q-40-46 1-46" stroke="#fff" fill="none" stroke-width="11" stroke-linecap="round"/><path d="M35 31L42 22" stroke="#92fbff" stroke-width="9"/>';
const star = '<path fill="#ffcb45" stroke="#fffaac" stroke-width="6" d="M0-64L18-21L68-21L28 10L42 57L0 29L-42 57L-28 10L-68-21L-18-21Z"/>';
const bloom = rays(5,'<path fill="#ffcb54" d="M300 300Q210 258 300 209Q390 258 300 300"/>');
const snow = rays(6,'<path fill="none" stroke="#e4ffff" stroke-width="9" d="M300 300V49M252 94L300 138L348 94M269 162L300 192L331 162"/>');
const aurora = repeat(14,i=>`<path class="bf-curtain" style="animation-delay:-${i*.19}s" opacity=".53"
  d="M${i*53-85} ${82+72*Math.sin(i*.6)}l58 -33 80 282-53 31Z" fill="${i%3?'#4affcd':'#b8ffa5'}"/>`);

// The relic remains a live model. The moving illustration behind it carries
// the last visual clue from its story into the reveal.
export const relicScenes = {
  rustyPistol: sun + ridge + at(299,283,3.53,`<g class="bf-unseal">${star}</g>`) + stars,
  practiceSword: `<circle cx="300" cy="300" r="198" fill="#176064" stroke="#a2ffdd" stroke-width="8"/>
    ${rays(11,at(300,65,.57,'<g class="bf-pulse-light">'+star+'</g>'))}
    ${mirror('<path d="M80 476L104 232L163 431L131 476Z" fill="#193747"/>')}${landings.kaze}`,
  laserRifle: `<g transform="rotate(-15 300 300)">${repeat(6,i=>`<path fill="none" stroke="${['#ff3988','#ff945a','#fff569','#92ffd9','#53d5ff','#ad71ff'][i]}" stroke-width="13" d="M-80 97L300 302L710 ${31+i*90}"/>`)}
    <path fill="#6934a8" fill-opacity=".58" stroke="#ffefff" stroke-width="12" d="M57 474L296 41L548 474Z"/></g>${stars}`,
  rocketLauncher: stars + planets + repeat(6,i=>at(80+i*104,i*147%519,.5+i%3*.22,
    `<g transform="rotate(-34)"><g class="bf-comet-fall" style="animation-delay:-${i*.53}s"><path fill="#ff693e" d="M-36 0L0-231L36 0Z"/><circle r="34" fill="#ffefac"/>${glint}</g></g>`)),
  energyKatana: stars + `<g class="bf-twin">
    <circle cx="182" cy="230" r="156" fill="#ffdeaf"/><circle cx="431" cy="371" r="162" fill="#c999ff"/>
    <path fill="#6636a3" d="M289 299A156 156 0 0 1 506 226Q308 210 356 526Q211 462 289 299Z"/></g>
    <path d="M-32 467Q405 465 603 69Q413 515-32 467" fill="#fff4d0"/>${ridge}`,
  thunderHammer: `<g class="bf-pulse-light">${rays(7,'<path fill="#ffdc42" d="M304-4L223 107L280 89L245 198L355 51L302 77Z"/>')}</g>
    ${mirror(at(98,378,1.6,crystal)+at(185,453,.82,crystal))}${landings.grim}`,
  stickyBomb: repeat(12,i=>at(297+234*Math.cos(i*.524),290+226*Math.sin(i*.524),.45+i%5*.22,
    `<g class="bf-wisp" style="animation-delay:-${i*.52}s">${bubble}</g>`)) +
    `<path d="M-116 500Q71 460 305 507T707 498V605H-116Z" fill="#f53795"/>
    ${repeat(11,i=>`<circle cx="${i*67-35}" cy="${502+Math.sin(i)*12}" r="39" fill="${i%2?'#ffdfed':'#fb63af'}"/>`)}`,
  mineLayer: `<circle cx="300" cy="290" r="226" fill="#10505b" stroke="#e7c668" stroke-width="20"/>
    ${rays(12,'<path d="M300 86V118" stroke="#fff5ae" stroke-width="14"/>')}
    <g class="bf-clock-hand"><path fill="#ffd979" d="M290 298L300 77L310 298L233 403Z"/></g>${leaves}`,
  lightningStaff: `<path fill="#34314d" d="M226 507L286 334L102 265L35 162L167 248L276 261L181 122L274 179L329 253L487 94L449 209L571 178L396 269L350 333L421 532Z"/>
    ${repeat(9,i=>at(309+219*Math.cos(i*.47+2.75),294+187*Math.sin(i*.47+2.75),.38+i%3*.13,
      `<g class="bf-pulse-light" style="animation-delay:-${i*.24}s"><g transform="translate(-300 -300)">${bloom}</g>${glint}</g>`))}
    ${leaves}`,
  freezeWand: `<circle cx="300" cy="292" r="201" fill="#3b88d0"/><g class="bf-crystal-turn">${snow}</g>${floe}${stars}`,
  fireWave: sun + `<g class="bf-tide">
    ${repeat(4,i=>`<path transform="translate(0 ${i*49})" fill="${['#fff481','#ff922b','#ec423e','#92214d'][i]}" d="M-110 353Q24 216 191 318T502 311Q586 217 497 148Q656 156 728 333V550H-110Z"/>`)}
    </g>${stars}`,
  blackHoleOrb: `<g class="bf-spiral">${rays(5,'<path fill="#be77fe" d="M300 102Q49 139 96 432Q-22 128 300 102"/>'+at(285,60,.65,glint))}</g>
    <circle cx="300" cy="300" r="164" fill="#170933" stroke="#ffaffd" stroke-width="9"/>${stars}`,
  magmaCannon: `<path fill="#442044" d="M-107 500L162 243L244 127H364L518 354L698 563Z"/>
    <path fill="#ff672c" d="M36 451L237 122H365L561 460L354 261L490 408L292 199L124 420L197 268Z"/>
    ${repeat(13,i=>at(42+i*46,372-i*129%273,.75+i%3*.48,`<g class="bf-cinder" style="animation-delay:-${i*.21}s">${ember}</g>`))}
    ${landings.blaze}`,
  frostSaber: aurora + stars + ridge + floe,
};
