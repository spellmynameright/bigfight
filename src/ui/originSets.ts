// Scenery uses the same 1600 x 900 stage as the action. Local drawings in
// origins.ts supply the moving props, with the floor at y=660 in this view.
const line = (n: number, art: (i: number) => string) => Array.from({ length: n }, (_, i) => art(i)).join('');
const group = (x: number, y: number, scale: number, art: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${art}</g>`;
const paired = (art: string) => art + `<g transform="translate(1600 0) scale(-1 1)">${art}</g>`;
const spire = `<path d="M-67 0L-48-195L0-266L40-187L65 0Z" fill="#623b9f"/>
  <path d="M0-266L-9-57L-48-195Z" fill="#febfee"/><path d="M-67 0L-48-195L-9-57L40-187L33 0Z" fill="#a666e1"/>
  <path d="M-9-57L0-266L40-187Z" fill="#cc8bfa"/>`;
const clouds = line(6,i=>group(i*330-50,231+i*123%271,.7+i%3*.3,
  '<path fill="#fff1cf" opacity=".6" d="M-211 5Q-155-10-137-27Q-78-93-21-38Q66-79 86-26L201-14L145-4L284 6Z"/>'));
const firs = line(31,i=>group(i*54,603+Math.sin(i)*37,.41+i%6*.09,
  '<path d="M0-252L-47-158L-19-169L-72-86L-35-97L-91 2L-8-14V131H8V-14L96 5L38-97L72-84L22-169L48-158Z"/>'));
const stars = line(82,i=>`<circle cx="${i*373%1600}" cy="${i*i*71%540}" r="${i%3+1}" fill="#fff5a9"/>`);
const skyline = (on: boolean) => line(16,i=>{
  const y=246+i*113%274;
  return group(i*115-38,y,1,`<path d="M0 468V0H17V-22H49V-57H55V-22H91V0H110V468Z"/>
    <path fill="#503c92" d="M0 0H19V491H0Z"/>
    <path d="M0 0H110" stroke="#fa74c3" stroke-width="5"/>
    <g class="bf-power" style="animation-delay:${i*.075}s" fill="${on ? '#72f8ff':'#372960'}">
    ${line(16,j=>`<rect x="${27+j%3*26}" y="${19+Math.floor(j/3)*35}" width="15" height="21" rx="2"/>`)}</g>`);
});

const rock = `<path d="M0 42L-31 25L-38-13L-14-37L32-27L44 10Z" fill="#342050" stroke="#190f2e" stroke-width="5"/>
  <path d="M-38-13L-14-37L32-27L8-5Z" fill="#af78cf"/>`;
const fragments = line(12,i=>group(1120+(i%4-1.5)*87,426+Math.floor(i/4)*79,.73+i%4*.16,
  `<g class="bf-shatter" style="--dx:${(i%4-1.5)*245}px;--dy:${-221-i*79%262}px;animation-delay:${i%4*.036}s">${rock}</g>`));
const frame = paired(`<path d="M0 0H204L133 110L165 267L88 282L143 622L235 707H0Z"/>
  ${group(76,668,1.38,spire)}${group(190,669,.74,spire)}${group(229,687,.47,spire)}`);
const branches = paired(line(4,i=>`<path d="M${i*124} -11q91 60 0 166t-13 241" stroke="#202942" stroke-width="${18-i*3}" fill="none"/>
  ${line(5,j=>group(i*124+(j<2?37:-39),100+63*j,.66,`<path fill="${j%2?'#54b64a':'#24623b'}" d="M0 0Q6-61 88-39Q61 10 0 0"/><path d="M0 0L80-36L36-5Z" fill="#9ce673"/>`))}`));
const ice = paired(`<path d="M0 298L73 339L231 109L379 337L484 286L817 580H0Z" fill="#434596"/>
  <path d="M75 339L231 109L379 337L269 254L244 305L189 228Z" fill="#c7f9ff"/>`);
const gantry = `<path fill="#161736" d="M0 0H1600V105H0ZM0 110H178V692H0ZM1540 110H1600V680H1540Z"/>
  ${line(12,i=>group(i*144,96,1,'<path d="M0 0H124L114 9H10Z" fill="#a9ebff"/>'))}
  <path d="M0 510H1600V676H0Z" fill="#28274d"/>
  <path d="M0 529H1600M0 571H1600" stroke="#504c77" stroke-width="12"/>
  <path d="M67 610H1599" stroke="#ffad49" stroke-width="14" stroke-dasharray="49 23"/>`;
const echoes = line(6,i=>`<path class="bf-echo" style="animation-delay:${i*.29}s" fill="none" stroke="#fff9ac" stroke-width="7" d="M403 421Q715 ${144+i*97} 975 292"/>`);
// Each rooftop sends one spark back to Volt. Delay the flight until that
// building has power and aim the last arrivals at the opened gauntlets.
const sparks = line(11, n => {
  const i = n < 3 ? n + 1 : n + 4;
  const x = i * 115 + 22, y = 275 + i * 113 % 274;
  const arc = `M${x} ${y}Q${(x + 542) / 2} ${36 + n * 59 % 220} ${n < 3 ? 402 : 666} ${270 + n * 27 % 81}`;
  const delay = .36 + .19 * n;
  return `<g class="bf-return" fill="none" stroke-linecap="round">
    <path style="animation-delay:${delay}s" pathLength="100" stroke="#38ddff" stroke-width="8" d="${arc}"/>
    <path style="animation-delay:${delay}s" pathLength="100" stroke="#fffaca" stroke-width="13" d="${arc}"/>
    </g>`;
});

const powerCell = (on: boolean) => group(1216,312,1,`
  <path d="M-73 356V-71H-31V-97H31V-71H73V356Z" fill="#161638" stroke="#535c97" stroke-width="8"/>
  <rect x="-56" y="-53" width="112" height="172" rx="12" fill="#1e2044" stroke="${on ? '#b0fff8' : '#ff566a'}" stroke-width="7"/>
  ${line(5,i=>`<rect x="-43" y="${86-i*31}" width="86" height="23" rx="4" class="bf-cell" style="animation-delay:${i*.12}s" fill="${on ? '#60fff4' : i ? '#34305e' : '#ff455a'}"/>`)}
  <path d="M14-42L-32 43H-2L-16 99L34 18H6Z" fill="#fff99d" stroke="#262452" stroke-width="6"/>
  <path d="M-53 157H53M-53 183H53M-53 209H53" stroke="#55517a" stroke-width="10"/>
`);
// Two neighbours run onto the balcony once the lights reach their apartment.
const neighbours = (on: boolean, occupied = on) => group(967,561,1,`
  <path fill="#161638" stroke="#6658b0" stroke-width="7" d="M-140 142V-161H132V142Z"/>
  <path fill="${on ? '#ffe593' : '#22224d'}" stroke="${on ? '#ffaf57' : '#403971'}" stroke-width="7" d="M-116 60V-137H108V60Z"/>
  <path d="M-116-63H108M-13-137V60" stroke="${on ? '#bc6254' : '#403971'}" stroke-width="9"/>
  ${!occupied ? '' : line(2,i=>group(i?52:-55, i?28:5, i ? .74 : 1,`
    <g class="bf-neighbour" style="animation-delay:${1.16+i*.18}s" fill="#211940">
      <path d="M-41 66Q-39-16-12-20H12Q44-12 42 66Z"/>
      <circle cy="-45" r="36"/>
      ${i?'<circle cx="27" cy="-78" r="17"/><circle cx="-27" cy="-78" r="17"/>':'<path d="M-65-59H26Q16-111-25-85Q-42-81-40-64Z"/>'}
      <path stroke="#fff3a5" stroke-width="6" d="M-22-50V-40M-4-50V-40M-22-32Q-12-21-4-32" fill="none" stroke-linecap="round"/>
      <g transform="translate(29 3)"><g class="bf-hello" style="animation-delay:${i*.19}s">
        <path d="M0 0Q30-15 29-63" stroke="#211940" stroke-linecap="round" stroke-width="19" fill="none"/>
        <circle cx="29" cy="-63" r="14"/>
      </g></g>
    </g>`))}
  <path d="M-156 49H153V136H-156Z" fill="#151437"/><path d="M-156 49H153" stroke="#52efff" stroke-width="11"/>
  <path d="M-149 72H145" stroke="#6451ac" stroke-width="8"/>`);
const grid = (on: boolean) => `<g>${skyline(on)}</g>
  ${powerCell(on)}
  ${neighbours(on)}
  ${on ? sparks : `<g class="bf-failure">${skyline(true)}${powerCell(true)}${neighbours(true, false)}</g>`}
  ${on ? '' : line(2,()=>`<g class="bf-siphon" fill="none" stroke-linecap="round">
    <path stroke="#f16aff" stroke-width="12"/><path stroke="#fff4b1" stroke-width="6" pathLength="100"/></g>`)}
  <g class="bf-recharge" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <path pathLength="100" stroke="#25f2ff" stroke-width="32"/>
    <path pathLength="100" stroke="#fffbd3" stroke-width="12"/>
  </g>`;
const mine = paired(`<path fill="#291937" d="M0 0H521L405 71L382 202L322 77L123 194L64 323L0 266Z"/>
  <path d="M32 73Q220 209 504 92" fill="none" stroke="#221536" stroke-width="7"/>
  ${line(4,i=>group(117+i*98,119+Math.sin(i)*17,.79,
    '<path d="M0 1V36" stroke="#231a40" stroke-width="6"/><path d="M-17 32H17L23 76H-22Z" fill="#eb7640" stroke="#321b43" stroke-width="6"/><rect class="bf-lit" x="-9" y="41" width="18" height="26" fill="#ffe897"/>'))}`);
const westernSky = `<g fill="#d67664">${line(6,i=>group(i*307,530,.76+i%4*.17,
  '<path d="M-211 22L-93-52L-66-182L-47-194L-34-270H51L74-195L111-178L132-65L219 26Z"/>'))}</g>
  <g fill="#f7b574">${clouds}</g>`;
const aurora = line(11,i=>`<path class="bf-aurora" style="animation-delay:-${i*.3}s" d="M0 ${141+i*9}C350 348 742 -196 1060 83S1390 196 1620 99"
  stroke="${i<6?'#72fff3':'#d4b0ff'}" opacity="${.35-i*.024}" stroke-width="12" fill="none"/>`);
const nightSea = `<path d="M0 572Q110 544 213 580T416 579T631 559T820 591V678H0Z" fill="#1b3b6b"/>
  ${line(14,i=>`<path class="bf-ripple" d="M${i*233%736} ${601+i*31%53}h${45+i*3}" stroke="#74d8fb" opacity=".57" stroke-width="5"/>`)}`;
const orbit = line(3,i=>`<path class="bf-orbit" style="animation-delay:-${i*.7}s" d="M891 423Q${1010+i*123} 30 1282 150" stroke="#fff6a8" stroke-dasharray="9 18" stroke-width="4" fill="none"/>`);
const clockwork = paired(line(2,i=>group(i*201-35,441+i*140,1.03-i*.35,
  `<g class="bf-clockwork" opacity=".55" stroke="#829b56" fill="none"><circle r="189" stroke-width="42" stroke-dasharray="34 32"/>
    <circle r="162" stroke-width="19"/><circle r="63" stroke-width="18"/>
    ${line(8,j=>`<path transform="rotate(${45*j})" stroke-width="17" d="M0 63V159"/>`)}</g>`)));
const graves = paired(`<path d="M0 603H311M0 559H311" stroke="#201330" stroke-width="12"/>
  ${line(7,i=>group(i*47,553+Math.sin(i)*19,1,'<path d="M-7 117V-12L-20-8L0-47L20-8L7-12V117Z"/>'))}`);

const panels: Record<string, (art: string, on: boolean) => string> = {
  volt: (art,on) => group(831,94,1.49,art) + grid(on),
  kaze: art => `<g class="bf-cloudbank">${clouds}</g>
    <path fill="#152742" d="M0 473L274 271L430 444L572 373L1023 703H0Z"/>
    <path fill="#adffe1" d="M0 473L274 271L430 444L271 339L170 392L236 336Z"/>${art}`,
  grim: (art,on) => mine + group(724,45,1.89,art) + frame + (on ? fragments : ''),
  ace: (art,on) => `<circle cx="1180" cy="362" r="224" fill="#ffcf88"/>${westernSky}
    <path d="M0 528L203 433L224 252H381L447 492L676 571L1479 336L1600 452V711H0Z" fill="#873557"/>
    ${group(828,93,1.7,art)}
    <path d="M0 558H1600V590H0Z"/>${line(9,i=>group(i*200,576,1,'<path d="M-93 0H-62L0 66L62 0H93L11 94H-11Z"/>'))}
    ${on ? '<path class="bf-catch" d="M643 458Q941 494 992 414T935 395Q861 472 1047 480" stroke="#ffed9d" fill="none" stroke-width="9"/>' : ''}`,
  blaze: (art,on) => `<g fill="#3a2949">${firs}</g>${group(666,119,1.76,art)}
    ${line(38,i=>group(i*191%1600,i*103%570,1,`<circle class="bf-ash" style="animation-delay:-${i*.47}s" r="${i%5+2}" fill="${on?'#ffe27b':'#fff'}"/>`))}`,
  nova: art => stars + nightSea + group(643,90,1.71,art),
  comet: art => stars + orbit + group(792,56,1.59,art),
  titan: art => gantry + group(678,42,1.85,art),
  rex: art => clockwork + branches + group(783,110,1.65,art),
  frost: art => aurora + ice + `<path fill="#3264a4" d="M0 477H1600V699H0Z"/>
    ${line(22,i=>`<path d="M${i*197%1600} ${511+i*37%168}h${22+i*73%163}" stroke="#8aedff" stroke-width="4"/>`)}` + group(732,140,1.54,art),
  zapDrone: (art,on) => skyline(on) + group(724,97,1.82,art),
  ghostBuddy: (art,on) => `<circle cx="1124" cy="383" r="252" fill="#ffceaa"/><g fill="#392462">${firs}</g>`
    + graves + group(704,110,1.86,art) + (on ? echoes : ''),
};

export function stageOrigin(id: string, art: string, on: boolean) {
  return panels[id]?.(art, on) ?? art;
}
