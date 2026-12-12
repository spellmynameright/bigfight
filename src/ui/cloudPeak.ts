// The wind that sweeps the chick off the pine comes back under its wings.
// All positions use the same 1600 x 900 shot as the runner.
const bird = (adult: boolean) => {
  const back = adult ? '#129aae' : '#ff9c22';
  const crown = adult ? '#50ebe0' : '#ffe65a';
  return `<g stroke="#172445" stroke-width="5" stroke-linejoin="round">
    <path fill="${back}" d="M-31 12L-76-4L-67 18L-83 25Q-42 38-22 32"/>
    <path fill="${crown}" d="M-43 3Q-44-34-13-38L-25-55Q-5-57 4-43L14-54L16-37C58-27 56 49 3 47Q-42 47-43 3Z"/>
    <path fill="#fff7da" stroke="none" d="M-30 28Q-12 24-6 3Q1-22 39-16Q55 30 13 43Q-12 49-30 28"/>
    <path fill="#ff7940" d="M36-2L58 5L37 12Z"/>
    <g class="bf-peep-eye"><ellipse cx="19" cy="-7" rx="7" ry="10" fill="#172445"/><circle cx="21" cy="-11" r="3.5" fill="white" stroke="none"/></g>
    <path class="bf-peep-smile" fill="none" stroke-linecap="round" d="M10-5Q18-18 27-5"/>
    <ellipse cx="10" cy="8" rx="9" ry="5" fill="#ff8981" stroke="none"/>
    <g class="bf-peep-wing"><path d="M-12 7Q-17-14-60-21L-56-7L-65-8Q-42 32-12 7Z" fill="${back}"/>
      <path stroke="none" fill="${crown}" d="M-18 2L-47-12Q-38 2-18 2"/></g>
    </g>`;
};

export function cloudPeak(after: boolean) {
  return `<path fill="#215569" d="M663 680L991 390L1090 443L1387 228L1670 533V702Z"/>
    <path fill="#9cedcc" d="M1090 443L1387 228L1560 414L1392 311L1420 364L1318 334Z"/>
    <path fill="#14354a" d="M1641 22L1518 187L1491 355Q1400 408 1126 341Q1166 397 1280 416L1448 436L1380 719H1650Z"/>
    <path fill="#397264" d="M1589 109L1535 211L1511 371L1387 406L1497 400L1441 643L1516 475Z"/>
    <path fill="#136367" d="M1660 223Q1620 97 1501 104L1520 131Q1450 112 1404 166Q1455 154 1461 175L1413 208Q1540 188 1553 235Z"/>
    <path fill="#67d685" d="M1605 122Q1516 61 1404 166L1500 137L1471 155Z"/>
    <path fill="#432341" d="M1133 308Q1256 240 1449 312L1425 368H1178Z"/>
    <g data-gust fill="none" stroke-linecap="round" stroke="#d1fff4">
      <path stroke-width="11" pathLength="100" d="M1610 152Q1413 118 1224 204C1066 268 953 29 1083 50C1178 71 998 211 673 187"/>
      <path stroke-width="5" pathLength="100" d="M1510 115Q1330 125 1192 206T788 255"/>
    </g>
    <g data-parent>${bird(true)}</g>
    ${after ? '<g data-breeze fill="none" stroke-linecap="round"><path stroke="#51ffe9" opacity=".56" stroke-width="36" d="M858 332C1042 488 1121 15 1288 273"/><path stroke="#fff" stroke-width="8" d="M858 332C1042 488 1121 15 1288 273"/></g>' : ''}
    <g data-chick>${bird(false)}</g>
    <path stroke="#38203b" stroke-width="8" d="M1128 290Q1257 332 1455 288L1420 365Q1258 420 1169 354Z" fill="#b4582b"/>
    <path fill="#fcc354" d="M1116 277L1374 325L1191 314L1277 351L1150 319ZM1240 339L1466 269L1430 314ZM1220 371L1422 332L1379 365Z"/>
    <path data-love fill="#ff4275" stroke="#fff7dc" stroke-width="5" d="M0 31C-69-20-15-46 0-17C15-46 69-20 0 31Z"/>`;
}

const ramp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => ramp(v) ** 2 * (3 - 2 * ramp(v));

export function rescueFrame(t: number) {
  const gust = smooth((t - .7) / 1.32);
  const fall = ramp((t - 2.02) / 2.89);
  const catchUp = ramp((t - 6.72) / 1.2);
  const lift = smooth((t - 7.92) / 1.03);
  const hug = smooth((t - 9) / .58);
  // During the close-up the camera cuts down the slope ahead of Kaze.
  const x = t < 5 ? 1220 - 333 * gust + 255 * fall : 1150 - 189 * catchUp + 285 * lift + 19 * hug;
  const y = t < 5 ? 265 - 72 * gust - 81 * Math.sin(gust * Math.PI) + 371 * fall * fall :
    96 + 211 * catchUp ** 2 - 47 * lift - 134 * Math.sin(lift * Math.PI) + 13 * hug;
  return { x, y, lift, hug, flutter: gust * (1 - lift) };
}

export function directRescue(svg: SVGSVGElement) {
  const baby = svg.querySelector('[data-chick]')!;
  const parent = svg.querySelector('[data-parent]')!;
  const wind = svg.querySelector('[data-gust]')!;
  const adultWing = parent.querySelector('.bf-peep-wing')!;
  const wing = baby.querySelector('.bf-peep-wing')!;
  const breeze = svg.querySelector('[data-breeze]');
  const heart = svg.querySelector('[data-love]')!;
  const eyes = svg.querySelectorAll('.bf-peep-eye');
  const smiles = svg.querySelectorAll('.bf-peep-smile');
  return (t: number) => {
    const { x,y,lift,hug,flutter } = rescueFrame(t);
    const gust = smooth((t - .25) / 2.03);
    wind.setAttribute('stroke-dasharray', '39 140');
    wind.setAttribute('stroke-dashoffset', String(39 - gust * 139));
    wind.setAttribute('opacity', String(.81 * Math.sin(gust * Math.PI)));
    adultWing.setAttribute('transform', `rotate(${flutter * (16 + 22 * Math.sin(t * 10)) - 36 * hug} -14 4)`);
    baby.setAttribute('transform', `translate(${x} ${y}) rotate(${flutter * 21 * Math.sin(t * 7) - 15 * hug}) scale(1.26)`);
    wing.setAttribute('transform', `rotate(${flutter * (27 + 53 * Math.sin(t * 22))} -14 4)`);
    parent.setAttribute('transform', `translate(${1379 - hug * 8} ${235 + hug * 7}) rotate(${hug * -17 - 8 * flutter}) scale(-1.75 1.75)`);
    breeze?.setAttribute('stroke-dasharray', `${610 * smooth((t - 7.78) / 1.14)} 900`);
    breeze?.setAttribute('opacity', String(smooth((t - 7.72) / .19) * (1 - lift ** 4)));
    heart.setAttribute('transform', `translate(1294 ${178 - hug * 69}) scale(${hug * 1.18})`);
    for (const e of eyes) e.setAttribute('opacity', String(1 - hug));
    for (const e of smiles) e.setAttribute('opacity', String(hug));
  };
}
