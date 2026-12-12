import type { Object3D, PerspectiveCamera } from 'three';

const ramp = (t: number, start: number, end: number) => Math.min(1, Math.max(0, (t - start) / (end - start)));
function ease(t: number, a: number, b: number) {
  const p = ramp(t, a, b);
  return p * p * (3 - 2 * p);
}
const pulse = (t: number, a: number, b: number, c: number, d: number) => ease(t, a, b) - ease(t, c, d);
const cough = (t: number) => pulse(t, 4.41, 4.57, 4.62, 4.87);
const hiccup = (t: number) => pulse(t, 5.32, 5.53, 5.59, 6.13);
const breath = (t: number) => ease(t, 5.32, 5.6) - ease(t, 6.75, 7.07);

// The egg close-up, free fall, ignition and climb have independent lenses.
export function dragonFrame(t: number) {
  const frame = (x: number, y: number, size: number, yaw: number, tilt: number) => ({
    x, y, size, yaw, tilt, alpha: ease(t, .91, 1.06), cutIn: 0, accent: 1, color: '#ffe681',
  });
  if (t < 2.35) {
    const rise = ease(t, .91, 1.39);
    const wobble = pulse(t, 1.32, 1.55, 1.57, 1.85);
    const spring = pulse(t, 1.76, 1.97, 2, 2.21);
    const leap = ease(t, 1.99, 2.46);
    return frame(50 + 3 * wobble - 14 * leap, 52 - 15 * rise + 3 * wobble + 5 * spring - 8 * leap,
      .28 + .52 * rise - .08 * leap, -.27 * wobble - .66 * leap, -.19 * wobble + .38 * leap);
  }
  if (t < 5) {
    // One bad wingbeat tips him over. He catches the falling basket
    // with his eyes before he can level his body.
    const p = ramp(t, 2.35, 5);
    const tumble = ease(t, 2.77, 3.94);
    const pull = ease(t, 3.89, 4.54);
    const drop = ease(t, 2.85, 4.31);
    const arc = Math.sin(Math.PI * tumble);
    return frame(34 - 13 * Math.sin(p * Math.PI) + 5 * arc - 4 * cough(t),
      41 - 13 * Math.sin(p * Math.PI) + 42 * drop - 18 * pull - 4 * cough(t),
      .42 + .21 * p + .09 * arc, -.57 + 1.03 * ease(t, 2.84, 3.76),
      .28 - (Math.PI * 2 + 1.81) * tumble + 1.14 * pull + .27 * cough(t));
  }
  if (t < 7.65) {
    const recoil = breath(t);
    const lift = ease(t, 6.78, 7.7);
    const inhale = Math.sin(Math.PI * ramp(t, 5, 5.54));
    const kick = hiccup(t);
    const gust = Math.sin(16 * t) * recoil;
    return frame(29 - 4 * inhale - 2 * recoil - 8 * kick + 7 * lift,
      46 - 5 * inhale + 2 * recoil + 7 * kick - 14 * lift + 1.2 * gust,
      .92 + .05 * inhale - .24 * lift, .47, -.55 + .36 * inhale + .32 * lift + .31 * kick + .04 * gust);
  }
  const glide = ramp(t, 7.65, 10);
  const roll = ease(t, 8.13, 9.17);
  return frame(21 + 51 * glide, 56 - 24 * Math.sin(glide * 2.86) - 6 * Math.sin(roll * Math.PI),
    .39 + .64 * glide ** 2, .78 - .95 * ease(t, 8.54, 10),
    -.39 - .17 * Math.sin(glide * Math.PI) + .4 * glide + 2 * Math.PI * roll);
}

// Apply the wing stroke after the breathing pose. Elbows lead the tips on the
// downstroke, while the legs fold back and the head stays level in a bank.
export function dragonFlight(root: Object3D, camera: PerspectiveCamera) {
  const joint = (name: string) => root.getObjectByName(name)!;
  const head = joint('head-0');
  const jaw = joint('dragon-jaw');
  const tail = joint('tail-0');
  const wings = (['L','R'] as const).map((side, i) => ({
    side: i ? 1 : -1, wing: joint('wing' + side + '-0'), tip: joint('wingTip' + side),
    elbow: joint('wingElbow' + side), leg: joint('leg' + side + '-0'), arm: joint('arm' + side + '-0'),
  }));
  const snout = head.position.clone();
  return {
    pose(t: number) {
      const dive = ease(t, 2.78, 3.4) - ease(t, 4.1, 4.8);
      const reach = breath(t);
      const level = ease(t, 2.48, 3.55) - ease(t, 8.46, 9.88);
      const glide = ease(t, 7.63, 8.2) - ease(t, 9.18, 10.3);
      const up = ease(t, 1.39, 1.96);
      const scramble = pulse(t, 2.12, 2.66, 3.14, 3.69);
      const catchAir = pulse(t, 3.78, 4.09, 4.18, 4.5);
      const curl = pulse(t, 1.71, 1.96, 2.02, 2.24) + pulse(t, 3, 3.34, 3.58, 3.91);
      const kick = hiccup(t);
      const bank = Math.sin(Math.PI * ease(t, 8.13, 9.17));
      const phase = t * 11.6 - 1.6 + 2 * Math.PI * ease(t, 2.16, 3.04);
      const stroke = up * (1 - dive - .8 * glide) * (1 - .7 * kick);
      const gasp = cough(t);
      const sneeze = pulse(t, 11.15, 11.38, 11.43, 11.84);
      const brace = pulse(t, 10.61, 11.08, 11.16, 11.36);
      const gulp = pulse(t, 4.9, 5.21, 5.28, 5.44);
      for (const { side, wing, elbow, tip, leg, arm } of wings) {
        wing.rotation.z = side * (.35 + stroke * .87 * Math.sin(phase) - dive * .87 - glide * .26
          + 1.03 * catchAir + .63 * kick + .4 * gulp - .55 * brace + .51 * sneeze) + .67 * scramble + .58 * bank;
        wing.rotation.y = side * (.2 + dive * .91 + .25 * Math.sin(phase - .7) * stroke
          - .73 * catchAir + .36 * curl + .21 * kick) + .36 * bank;
        elbow.rotation.z = side * stroke * .29 * Math.sin(phase - .61);
        tip.rotation.z = side * stroke * .39 * Math.sin(phase - 1.2);
        leg.rotation.x = .78 * up + dive * .68 + .15 * side - 1.28 * curl - .91 * kick - .83 * sneeze
          + side * (.87 * scramble * Math.sin(phase) + .63 * bank);
        arm.rotation.x = .78 * up + .62 * dive - .49 * reach - 1.54 * curl - .82 * gulp - .96 * brace
          - 1.05 * catchAir + .6 * kick + .8 * side * scramble * Math.cos(phase);
        arm.rotation.z = side * (.26 + .23 * up + .38 * glide + .91 * scramble + .54 * kick + .42 * bank + .87 * sneeze);
      }
      head.rotation.x = -.49 * level - .22 * dive + .03 * reach + .28 * (1 - up) - .22 * ease(t, 1.11, 1.56) * (1 - up);
      head.rotation.y = -.38 * ease(t, 1.26, 1.71) + .38 * ease(t, 1.74, 2.29);
      head.rotation.x += .43 * curl - .28 * catchAir - .38 * gulp + .27 * kick + .19 * gasp;
      head.rotation.z = .29 * scramble - .4 * bank;
      jaw.rotation.x = .72 * reach + .48 * gasp + .3 * gulp + .58 * sneeze;
      tail.rotation.x = -.3 * up + .23 * Math.sin(phase * .5);
      tail.rotation.y = .29 * Math.sin(phase * .5 - 1.1) - .7 * scramble + .77 * bank;
      tail.rotation.x += .72 * curl - .43 * catchAir - .46 * kick;
    },
    mouth() {
      camera.updateMatrixWorld();
      return head.localToWorld(snout.set(0, -.432, .707)).project(camera);
    },
  };
}

const repeat = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i)).join('');
const star = '<path fill="#fff7bd" d="M0-39L9-10L35 0L9 11L0 39L-10 11L-35 0L-10-10Z"/>';
const cloud = `<path fill="url(#kp-mist)" d="M-339 83Q-319 11-211 19Q-173-57-116-32C-79-191 148-181 164-44Q255-70 265 9Q340 3 377 86Z"/>`;
const harbor = `<path fill="#494470" d="M-244 0L-125 151L-96 142L-48 232L-10 272L57 220L106 109L143 126L250 0Z"/>
  <path fill="#836698" d="M-244 0L-105 112L-79 94L-12 270L-25 34L79 89L106 44L172 73L250 0Z"/>
  <path fill="#50828e" d="M-261 1Q-245-47-171-34Q-127-98-76-39H170Q230-47 261 2L110 33L-126 29Z"/>
  <path fill="#ffd286" d="M-251-5L-88-10L168-11L241 2L73 12L-176 6Z"/>
  ${repeat(5,i=>`<g transform="translate(${-150+70*i} -12) scale(${i===2?1.63:.7+(i%2)*.28})">
    <path fill="#ffe3bf" d="M-32 0V-115H32V0Z"/><path fill="#ad7494" d="M0 0V-115H32V0Z"/>
    <path fill="#a03565" d="M-53-99Q-19-125 0-198Q14-131 53-99Z"/>
    <path stroke="#60376a" stroke-width="5" d="M0-189V-233"/><path fill="#ffda83" d="M0-231L51-220L0-205Z"/>
    <path fill="#614471" d="M-18-41V-71Q-6-92 6-71V-41Z"/>
    <path stroke="#efac72" stroke-width="7" d="M-38-94H38M-37-32H39"/>
    <path fill="#874a75" d="M-11 0V-13Q0-30 11-13V0Z"/></g>`)}`;
const basket = `<path d="M-112 0H112L91 117Q0 146-91 117Z" fill="url(#kp-wicker)" stroke="#552844" stroke-width="9"/>
  ${repeat(4,i=>`<path fill="none" stroke="#692d45" stroke-width="6" d="M${-104+4*i} ${24+24*i}q${104-4*i} 21 ${208-8*i} 0"/>`)}
  <path d="M-74 0L-61 121M74 0L61 121" stroke="#572c48" stroke-width="17"/>
  <rect x="-120" y="-9" rx="9" width="240" height="26" fill="#ffbd65" stroke="#6e3444" stroke-width="7"/>
  <path d="M-50 18H50V74L0 113L-50 74Z" fill="#193c69" stroke="#ffcf69" stroke-width="6"/>
  <g transform="translate(0 57) scale(.73)">${star}</g>`;
// The little courier holds on through the drop, ducks at the flare,
// then raises a wing to the hatchling as the balloon climbs away.
const courier = `<g id="kp-pilot">
  <path fill="#ffb540" stroke="#552844" stroke-width="5" d="M-26 27Q-37-14 0-17Q32-12 26 27Z"/>
  <g id="kp-wave"><path fill="#ffd15a" stroke="#552844" stroke-width="5" d="M18 7Q36-28 56-22L52-10L60-11Q57 10 26 17Z"/></g>
  <ellipse cy="-15" rx="33" ry="30" fill="#ffda58" stroke="#552844" stroke-width="5"/>
  <path fill="#8b434d" stroke="#552844" stroke-width="5" d="M-36-20C-38-62 35-66 37-20L32-2L18-15H-21L-34-3Z"/>
  <path d="M-36-31L37-33" stroke="#ffc660" stroke-width="7"/>
  ${[-16,13].map(x=>`<g transform="translate(${x} -21)"><circle r="15" stroke="#512951" stroke-width="4" fill="#ffedbb"/>
    <circle r="11" fill="#214265"/><circle cx="-4" cy="-4" r="4" fill="#86efff"/></g>`).join('')}
  <path fill="#f87435" stroke="#702a32" stroke-width="3" d="M-14-3L-2-10L9-3L-2 5Z"/>
</g>`;
const airship = `<g stroke="#4b274c" stroke-width="7" fill="none">
    <path d="M-182-160L-86 142M182-160L86 142M-97-74L-61 131M97-74L61 131"/>
    <path d="M-93 114L-68 48H68L93 114"/></g>
  ${courier}
  <g transform="translate(0 118)">${basket}</g>
  <path d="M-45 21H45L30 65H-30Z" fill="#482e53" stroke="#eb9556" stroke-width="7"/>
  <g id="kp-silk">
    <path fill="url(#kp-silk-red)" stroke="#56254b" stroke-width="9" d="M-78-54C-99-157-290-220-290-405C-290-738 290-738 290-405C290-220 99-157 78-54Z"/>
    ${[-1,1].map(side=>`<g transform="scale(${side} 1)">
      <path fill="url(#kp-cream)" d="M30-60C36-186 99-266 99-425Q99-618 0-649C171-649 222-536 219-417C216-270 70-144 63-60Z"/>
      <path fill="#433263" d="M0-327Q79-233 159-324Q246-263 284-369L272-307Q229-203 154-278Q56-191 0-263Z"/>
      <path fill="none" stroke="#ffd67b" stroke-width="9" d="M0-331Q79-235 159-328Q246-263 284-369"/>
      <path fill="#461e5f" opacity=".24" d="M0-648C187-648 344-424 6-58H77C103-168 287-232 287-408Q288-643 0-648"/>
      </g>`).join('')}
    <circle cy="-411" r="87" fill="#423463" stroke="#ffcb71" stroke-width="11"/>
    <g transform="translate(0 -411) scale(1.8)">${star}</g>
    <path d="M-96-85H96L76-38H-76Z" fill="#4b2651" stroke="#ffcb71" stroke-width="7"/>
    <ellipse cy="-42" rx="72" ry="10" fill="#391f49"/>
  </g>
  <g id="kp-flame"><ellipse cy="-80" rx="219" ry="260" fill="url(#kp-glow)"/>
    <path fill="#ff952c" d="M-31 24Q-61-6-32-57L-24-23L0-113Q49-41 29 24Z"/>
    <path fill="#fff3a1" d="M-17 23L-2-55L18 23Z"/></g>`;

const nest = `<path stroke="#4b3255" stroke-width="31" d="M518 626L322-10M1082 626L1278-10"/>
  <path stroke="#f7ad6b" stroke-width="12" d="M518 626L322-10M1082 626L1278-10"/>
  <ellipse cx="800" cy="571" rx="335" ry="71" fill="#351f49"/>
  <g id="kp-egg">
    <ellipse rx="380" ry="370" fill="url(#kp-glow)"/>
    <g id="kp-cap"><path fill="url(#kp-cream)" stroke="#6c3050" stroke-width="9"
      d="M-162 26C-144-302 144-302 162 26L77-27L31 24L-37-15L-90 39Z"/>
      <path fill="#d57959" d="M0-166L33-117L0-77L-33-117Z"/>
      <ellipse fill="#f39e6f" cx="-86" cy="-74" rx="24" ry="35"/>
      <path id="kp-crack" d="M-38-13L-13-53L-18-68L20-124" fill="none" stroke="#70345a" stroke-width="11"/></g>
    <path fill="url(#kp-cream)" stroke="#6c3050" stroke-width="9"
      d="M-162 26Q-176 193 0 193Q176 193 162 26L77-27L31 24L-37-15L-90 39Z"/>
    ${repeat(3,i=>`<path fill="#f39e6f" transform="translate(${(i-1)*85} 93)" d="M0-32L26 0L0 39L-26 0Z"/>`)}
  </g>
  <g transform="translate(800 575) scale(2.96)">${basket}</g>`;

export function kiteport(after: boolean) {
  const shade = (id: string, top: string, bottom: string) =>
    `<linearGradient id="kp-${id}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
  return `<defs>
    ${shade('storm','#20254f','#9b9edb')}${shade('blue','#166dcd','#8ce6ed')}
    ${shade('cream','#ffffd8','#eaa061')}${shade('silk-red','#ff6765','#ae1d54')}
    ${shade('wicker','#eea255','#a5473e')}${shade('mist','#fff4df','#acafff00')}
    <radialGradient id="kp-glow"><stop stop-color="#fff9b9"/><stop offset=".46" stop-color="#ffbc48" stop-opacity=".71"/>
      <stop offset="1" stop-color="#ff7c26" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#kp-storm)"/>
  <g id="kp-sun"><rect width="1600" height="900" fill="url(#kp-blue)"/>
    <g transform="translate(963 334)"><circle r="695" fill="url(#kp-glow)"/>
    ${repeat(12,i=>`<path fill="#fffdeb" opacity=".17" transform="rotate(${30*i})" d="M0 0L-98-1220H155Z"/>`)}
    <circle r="170" fill="#fffcde"/></g>
    <g transform="translate(169 441) scale(.79)">${harbor}</g>
    <g transform="translate(1411 518) scale(1.16)">${harbor}</g></g>
  <g id="kp-clouds">${repeat(16,i=>`<g transform="translate(${i*347%1980-150} ${i*139-158}) scale(${.65+i%4*.26})">${cloud}</g>`)}</g>
  <g id="kp-wind" fill="#dcfdff">${repeat(2,k=>`<g transform="translate(0 ${k*1050})">${repeat(63,i=>`<path transform="translate(${i*487%1860-130} ${i*77%1050-92})"
    d="M0 0l-17 -${92+i*29%129}L4 0Z"/>`)}</g>`)}</g>
  <g id="kp-nest">${after ? '' : nest}</g><g id="kp-ship">${airship}</g>
  <g id="kp-sputter" opacity="0">
    <ellipse rx="100" ry="74" fill="url(#kp-glow)"/>
    <path fill="none" stroke="#ffe6ce" stroke-width="10" d="M6-35C49-36 48 37 5 38C-22 38-25 21-21 5Q-17-33 6-35"/>
    ${repeat(7, i=>`<g transform="rotate(${i*51}) translate(56 0) scale(.37)">${star}</g>`)}
  </g>
  <g id="kp-jet" opacity="0"><ellipse cx="427" rx="280" ry="177" fill="url(#kp-glow)"/>
    ${['#ff4a24','#ffaf1a','#fff8b2'].map((color,i)=>`<path fill="${color}" transform="scale(1 ${1-i*.32})" d="M0-5Q100-33 186-32L152-59Q310-38 386-91L355-59Q536-128 520 3Q502 107 326 55L348 84Q237 74 135 35L163 32Q43 29 0 5Z"/>`).join('')}
    <g id="kp-embers">${repeat(16,i=>`<path fill="${i%2?'#fffab7':'#ffae22'}"
      d="M-20 0L0-4L14 0L0 5Z"/>`)}</g>
  </g>`;
}

// Only move groups between frames. Project the jaw through the same camera
// as the model, then connect it to the moving burner in the painted sky.
export function directFlight(svg: SVGSVGElement) {
  const part = (id: string) => svg.querySelector<SVGGElement>('#kp-' + id)!;
  const ship = part('ship'), nest = part('nest'), egg = part('egg'), cap = part('cap'), crack = part('crack');
  const flame = part('flame'), silk = part('silk'), jet = part('jet'), sun = part('sun');
  const pilot = part('pilot'), wave = part('wave'), sputter = part('sputter');
  const clouds = part('clouds'), wind = part('wind');
  const embers = Array.from(part('embers').children);
  return (t: number, mouth: { x: number; y: number }, aspect: number) => {
    const close = t < 2.35;
    nest.style.display = close ? '' : 'none';
    ship.style.display = close ? 'none' : '';
    const fall = ease(t, 2.3, 5);
    const rise = ease(t, 6.44, 8);
    const clear = ease(t, 6.34, 7.73);
    sun.style.opacity = String(clear);
    clouds.style.opacity = String(.45 + .4 * clear);
    clouds.setAttribute('transform', `translate(${-38*t} ${-176 - t*48 - 630*fall + 855*rise + 136*Math.max(0,t-8)})`);
    wind.style.opacity = String((.18 + .38 * fall) * (1 - rise));
    wind.setAttribute('transform', `translate(0 ${-((t*516+fall*1232)%1050)})`);
    if (close && egg) {
      const hatch = ease(t, .91, 1.32);
      egg.setAttribute('transform', `translate(800 ${391 + hatch*127}) rotate(${Math.sin(t*37)*t*5*(1-hatch)})`);
      cap.setAttribute('transform', `translate(${317*hatch} ${-472*hatch}) rotate(${hatch*89})`);
      crack.style.opacity = String(ease(t, .28, .76));
      egg.style.opacity = String(1 - hatch);
    } else {
      const rescue = t >= 5 && t < 7.65;
      const x = t < 5 ? 852 + 212 * fall : rescue ? 1071 + 38 * rise : 1116 - 123 * (t - 7.65);
      const y = t < 5 ? 451 + 119 * fall : rescue ? 403 - 207 * rise : 523 - 39 * (t - 7.65);
      const size = t < 5 ? .64 + .15 * fall : rescue ? 1.31 : .76 - .122 * (t - 7.65);
      const tilt = t < 5 ? -27 + 52 * fall : 16 * (1 - rise) - 6 * rise;
      ship.setAttribute('transform', `translate(${x} ${y}) rotate(${tilt}) scale(${size})`);
      const duck = pulse(t, 5.33, 5.54, 6.32, 6.87);
      const cheer = ease(t, 6.88, 7.56);
      pilot.setAttribute('transform', `translate(${-50 + 12 * cheer} ${96 + 66 * duck - 11 * cheer}) scale(1.23) rotate(${-tilt * .8 - 9 - 8 * Math.sin(t * 8)})`);
      wave.setAttribute('transform', `rotate(${72 - cheer * (101 + 34 * Math.sin(16*t))} 23 8)`);
      silk.setAttribute('transform', `scale(1 ${.8+.2*ease(t, 5.62, 7.32)})`);
      flame.style.opacity = String(ease(t, 5.6, 5.78));
      flame.setAttribute('transform', `scale(1 ${1+.12*Math.sin(35*t)})`);
      const f = dragonFrame(t);
      const sx = 16 * f.x + mouth.x * 800 * f.size / aspect;
      const sy = 9 * f.y - mouth.y * 450 * f.size;
      const puff = ramp(t, 4.5, 4.98);
      sputter.style.opacity = String(Math.sin(Math.PI * puff));
      if (puff > 0 && puff < 1) {
        sputter.setAttribute('transform', `translate(${sx + 200*puff} ${sy - 96*puff*puff}) rotate(${-18 + 42*puff}) scale(${.21+puff} ${.26+puff})`);
      }
      const fire = breath(t);
      jet.style.opacity = String(Math.min(1, fire * 3));
      if (fire > 0) {
        embers.forEach((ember, i) => {
          const p = (t * (1.8 + i%3 * .32) + i * .618) % 1;
          const dy = (i%2 ? 1 : -1) * (25+i%5*9 + 96*p*p);
          ember.setAttribute('transform', `translate(${71+455*p} ${dy}) rotate(${dy*.21}) scale(${Math.sin(Math.PI*p)})`);
        });
        const angle = Math.atan2(y-sy, x-sx) * 180 / Math.PI;
        const length = Math.hypot(x-sx,y-sy) * ease(t,5.32,5.61) / 492;
        jet.setAttribute('transform', `translate(${sx} ${sy}) rotate(${angle}) scale(${length} ${fire*(1+.14*Math.sin(39*t))})`);
      }
    }
  };
}
