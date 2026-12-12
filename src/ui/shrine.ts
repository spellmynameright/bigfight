// A side view along the bridge, then the travelers' view up the mountain.
const repeat = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join('');
const place = (x: number, y: number, scale: number, art: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${art}</g>`;

const eaves = `<path fill="#130f32" d="M-67 0h134v56H-67z"/>
  <path fill="#fa8564" d="M-60 13H60V32H-60Z"/>
  ${repeat(12,i=>`<path fill="#3b153a" d="M${-60+i*10} 7h4v27h-4z"/>`)}
  <path fill="#211443" d="M-112 -16Q-70 1 0-46Q70 1 112-16L96 2Q0 24-96 2Z"/>
  <path fill="#a985e6" d="M-112-16Q-70 1 0-46Q70 1 112-16Q69 9 0-39Q-68 9-112-16Z"/>`;
const temple = `<path d="M-5 -223L5-223L9 1H-9Z"/><circle cy="-206" r="12"/>
  ${repeat(4,i=>place(0, -143+i*50, .67+i*.15,eaves))}`;
const pine = `<path d="M0-227L-51-139L-24-145L-81-64L-38-78L-97-7L-8-26V28H8V-23L90-3L38-80L77-63L22-149L49-140Z"/>`;
const flower = `<g>${repeat(5,i=>`<path transform="rotate(${72*i})" d="M0 0Q-20-14-5-25L0-21L5-25Q21-16 0 0"/>`)}
  <circle fill="#ffc285" r="4"/></g>`;
const branch = `<path fill="#180e33" d="M-50 42L295 104L506 78L292 119L219 115L337 172L481 196L304 184L179 113L63 100L163 232L-33 121Z"/>
  ${repeat(66,i=>`<g fill="${['#632456','#ab376f','#eb6995','#2d1748'][i%4]}">${place(i*73%505, (i%3 ? 96 : 177)+i*137%61-31, .36+i%8*.105,flower)}</g>`)}`;
const gate = `<path fill="#160d32" d="M-278 -343Q0-277 278-343L249-301L194-292V-249H231V-220H194L210 16H128L138-219H-138L-128 16H-210L-194-220H-231V-249H-194V-292L-249-301Z
  M-138-283V-249H138V-283Z" fill-rule="evenodd"/>
  <path fill="#b93554" d="M-262-320Q0-265 262-320L247-301Q0-254-247-301Z
  M-228-243H228V-225H-228ZM-182-287H-147L-143 0H-192ZM146-287H182L191 0H141Z"/>
  <path fill="#f58469" d="M-150-282H-140L-134-46H-145ZM143-282H153L150-46H137ZM-229-245H229V-239H-229Z"/>
  <path fill="#291037" d="M-206-45H-124V5H-206ZM124-45H206V5H124Z"/>
  <rect x="-29" y="-296" width="58" height="73" rx="5" fill="#271135" stroke="#e9a04f" stroke-width="6"/>
  <path fill="#ffdf81" d="M0-286L6-266L20-258L6-253L0-234L-6-253L-20-258L-6-266Z"/>
  <path d="M-148-215Q0-140 148-215" fill="none" stroke="#ffbd65" stroke-width="7"/>
  ${repeat(5,i=>place((i-2)*49,-177-(i-2)**2*4,.65,'<path fill="#fff1ce" d="M-7-3H9L2 17H13L-1 44L1 25H-13Z"/>'))}`;

function lamp(x: number, y: number, size: number, when: number) {
  return place(x,y,size,`<path fill="#1b1031" d="M-92 229L-86-119H-69L-59 229ZM-106-124H29V-110H-106ZM-75-56L-12-120H-34L-75-81Z"/>
    <path d="M0-115V-46M0 45V92" fill="none" stroke="#331230" stroke-width="5"/>
    <g class="bf-paper" style="animation-delay:${-x/100}s">
      <rect x="-36" y="-50" width="72" height="100" rx="27" fill="#512149"/>
      <g class="bf-kindle" style="animation-delay:${when}s">
        <circle fill="url(#sh-glow)" r="165"/>
        <rect x="-36" y="-50" width="72" height="100" rx="27" fill="#ff623b"/>
        <ellipse rx="27" ry="47" fill="#ffb82d"/><ellipse rx="15" ry="46" fill="#fff4a7"/>
        ${repeat(6,i=>`<path d="M-34 ${-31+i*12}q34 9 68 0" fill="none" stroke="#b03328" stroke-width="2" opacity=".48"/>`)}
        <path fill="#fff8c8" d="M0-29L7-7L21 0L7 7L0 29L-7 7L-21 0L-7-7Z"/>
      </g>
      <path fill="#2c1432" d="M-25-57H25V-44H-25ZM-25 44H25V57H-25Z"/>
      <path fill="#eb4253" d="M0 59L10 93L0 87L-10 93Z"/><circle cy="61" r="6" fill="#ffca52"/>
    </g>`);
}

const traveler = `<g fill="#1a0e2e">
  <path class="bf-stride" d="M-5-41L-14 0H-2L6-39Z"/><path class="bf-stride bf-other" d="M0-40L5 0H17L10-41Z"/>
  <path d="M-17-77Q-6-89 13-79L26-22H-24Z"/><circle cy="-95" r="20"/>
  <path d="M-42-96L-2-122L42-96Q0-90-42-96Z" fill="#f48d4a"/>
  <path d="M-42-96L-2-122L42-96L-3-115Z" fill="#ffc078"/>
  <path d="M-17-82Q-55-58-75-81Q-55-48-14-72L16-75L17-84Z" fill="#fc5358"/>
  <rect x="-25" y="-73" width="37" height="38" rx="7" fill="#ce5040" stroke="#e88952" stroke-width="3"/>
  <path d="M-26-56H12M-6-72V-36" stroke="#d98a4e" stroke-width="3"/></g>`;

export function shrine(after: boolean): string {
  return `<defs>
    <linearGradient id="sh-night" x2="0" y2="1"><stop stop-color="#100f38"/><stop offset=".43" stop-color="#5b4baa"/>
      <stop offset=".68" stop-color="#f587ad"/><stop offset="1" stop-color="#322258"/></linearGradient>
    <linearGradient id="sh-moon" x2="0" y2="1"><stop stop-color="#fffddd"/><stop offset="1" stop-color="#ffe2b4"/></linearGradient>
    <radialGradient id="sh-glow"><stop stop-color="#ffec77"/><stop offset=".34" stop-color="#ff8a33" stop-opacity=".62"/>
      <stop offset="1" stop-color="#ff6027" stop-opacity="0"/></radialGradient>
    <radialGradient id="sh-haze"><stop stop-color="#ffe3fb"/><stop offset="1" stop-color="#ffb4e4" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#sh-night)"/>
    ${repeat(95,i=>`<circle cx="${i*743%1600}" cy="${(i*i*43)%422}" r="${.65+i%4*.49}" fill="#ffeec9"/>`)}
    <g transform="translate(${after?820:1090} 326)"><circle fill="url(#sh-haze)" r="389"/>
      <circle fill="url(#sh-moon)" r="177"/><path fill="#fadcbd" d="M-151-65Q-105-159 0-159Q-79-136-151-65Z"/>
    </g>
    <path fill="#ead1eb" opacity=".62" d="M-70 364Q40 329 341 326T723 278L592 308L914 306L691 323L712 331ZM940 391Q1202 392 1290 337L1258 361L1670 309L1714 363Z"/>
    <path fill="#785296" d="M0 480L243 296L502 520L674 384L795 515L908 420L989 498L1270 322L1600 478V900H0Z"/>
    <path fill="#b578a8" d="M140 377L243 296L371 407L256 344L265 362L233 341ZM1156 393L1270 322L1385 377L1276 352L1299 378L1267 361Z"/>
    <g fill="#35225e">${place(after?1260:1130,519,.94,temple)}${place(237,486,.59,temple)}
      <path d="M0 407Q260 493 362 460L663 604L1157 486L1386 516L1600 361V900H0Z"/>
      ${repeat(39,i=>place(i*44,481+Math.sin(i*.22)*64,.23+i%5*.043,pine))}
    </g>
    <path fill="#aa75d5" opacity=".43" d="M0 527Q574 646 1600 485V634Q1099 557 0 701Z"/>
    <g fill="#160e33">${repeat(14,i=>place(i<7?i*75:1600-(i-7)*71,641,1.33-i%7*.14,pine))}</g>
    ${after ? `<path fill="#25163f" d="M0 639Q893 521 1600 639V900H0Z"/>
      ${place(820,579,.49,gate)}
      <path fill="#805388" d="M761 571L894 571L1371 899H211Z"/>
      ${repeat(14,i=>`<path d="M${760-i*i*2.9} ${578+i*i*1.8}h${130+i*i*5.48}" stroke="#3b254e" stroke-width="${2+i*.65}"/>`)}
      ${place(820,671,1.26,gate)}
      ${repeat(5,i=>lamp(711-i*i*29,550+i*i*5,.24+i*i*.063,2.95-i*.43)+lamp(935+i*i*30,550+i*i*5,.24+i*i*.063,3.13-i*.43))}
      <g class="bf-vanish" fill="none" stroke-linecap="round">
        <path d="M510 511Q760 556 1030 449T1660 176" stroke="#a154f9" stroke-width="36"/>
        <path d="M510 511Q760 556 1030 449T1660 176" stroke="#fff6c5" stroke-width="7"/>
        <path d="M630 578Q1001 529 1201 364T1640 282" stroke="#ff82c2" stroke-width="11"/>
      </g>
      <g class="bf-hikers">${place(747,707,1.13,traveler)}${place(845,724,.82,traveler)}</g>` :
      `${place(1210,654,.92,gate)}
      <path fill="#29143a" d="M0 556H1600V573H0ZM0 613H1600V627H0Z"/>
      ${repeat(18,i=>place(i*98,548,1,'<path fill="#331a43" d="M-9 0H9V149H-9Z"/><path fill="#f46d50" d="M-13-9H13V3H-13Z"/>'))}
      ${lamp(337,426,1.06,.84)}${lamp(621,411,1.12,1.4)}${lamp(937,413,1.12,2.47)}${lamp(1477,428,1.05,2.82)}
      <path fill="#201234" d="M0 649H1600V900H0Z"/><path fill="#945182" d="M0 652H1600V696H0Z"/>
      ${repeat(26,i=>`<path d="M${i*64} 652l${i*4-50} 44" stroke="#4a245a" stroke-width="4"/>`)}`}
    ${branch}<g transform="translate(1600 0) scale(-.82 .83)">${branch}</g>`;
}
