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

const panels: Record<string, (art: string, on: boolean) => string> = {
  volt: (art,on) => skyline(on) + group(831,94,1.49,art) + (on ? sparks : ''),
  kaze: art => `<g class="bf-cloudbank">${clouds}</g>
    <path fill="#152742" d="M0 473L274 271L430 444L572 373L1023 703H0Z"/>
    <path fill="#adffe1" d="M0 473L274 271L430 444L271 339L170 392L236 336Z"/>${art}`,
  grim: (art,on) => group(724,45,1.89,art) + frame + (on ? fragments : ''),
  ace: (art,on) => `<circle cx="1180" cy="362" r="224" fill="#ffcf88"/>
    <path d="M0 528L203 433L224 252H381L447 492L676 571L1479 336L1600 452V711H0Z" fill="#873557"/>
    ${group(828,93,1.7,art)}
    <path d="M0 558H1600V590H0Z"/>${line(9,i=>group(i*200,576,1,'<path d="M-93 0H-62L0 66L62 0H93L11 94H-11Z"/>'))}
    ${on ? '<path class="bf-catch" d="M643 458Q941 494 992 414T935 395Q861 472 1047 480" stroke="#ffed9d" fill="none" stroke-width="9"/>' : ''}`,
  blaze: (art,on) => `<g fill="#3a2949">${firs}</g>${group(666,119,1.76,art)}
    ${line(38,i=>group(i*191%1600,i*103%570,1,`<circle class="bf-ash" style="animation-delay:-${i*.47}s" r="${i%5+2}" fill="${on?'#ffe27b':'#fff'}"/>`))}`,
  nova: art => stars + group(643,90,1.71,art),
  comet: art => stars + group(792,56,1.59,art),
  titan: art => gantry + group(678,42,1.85,art),
  rex: art => branches + group(783,110,1.65,art),
  frost: art => ice + `<path fill="#3264a4" d="M0 477H1600V699H0Z"/>
    ${line(22,i=>`<path d="M${i*197%1600} ${511+i*37%168}h${22+i*73%163}" stroke="#8aedff" stroke-width="4"/>`)}` + group(732,140,1.54,art),
  zapDrone: (art,on) => skyline(on) + group(724,97,1.82,art),
  ghostBuddy: (art,on) => `<circle cx="1124" cy="383" r="252" fill="#ffceaa"/><g fill="#392462">${firs}</g>`
    + group(704,110,1.86,art) + (on ? echoes : ''),
};

export function stageOrigin(id: string, art: string, on: boolean) {
  return panels[id]?.(art, on) ?? art;
}
