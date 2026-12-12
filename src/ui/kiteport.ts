import type { Object3D, PerspectiveCamera } from 'three';

const ramp = (t: number, start: number, end: number) => Math.min(1, Math.max(0, (t - start) / (end - start)));
function ease(t: number, a: number, b: number) {
  const p = ramp(t, a, b);
  return p * p * (3 - 2 * p);
}
const breath = (t: number) => ease(t, 5.32, 5.6) - ease(t, 6.75, 7.07);

// The egg close-up, free fall, ignition and climb have independent lenses.
export function dragonFrame(t: number) {
  const frame = (x: number, y: number, size: number, yaw: number, tilt: number) => ({
    x, y, size, yaw, tilt, alpha: ease(t, .91, 1.06), cutIn: 0, accent: 1, color: '#ffe681',
  });
  if (t < 2.35) {
    const rise = ease(t, .91, 1.39);
    const leap = ease(t, 1.87, 2.54);
    return frame(50 - 14 * leap, 52 - 15 * rise - 19 * leap + 2 * ease(t, 1.4, 1.91),
      .28 + .53 * rise, -.38 * leap, .06 * rise + .24 * leap);
  }
  if (t < 5) {
    const p = ramp(t, 2.35, 5);
    const tuck = ease(t, 2.83, 3.69);
    const pull = ease(t, 4.08, 5);
    return frame(36 - 13 * Math.sin(p * Math.PI) - 4 * pull,
      39 - 15 * Math.sin(p * Math.PI) + 48 * p * p - 28 * ease(t, 4.35, 5),
      .37 + .24 * p, -.61 + 1.05 * tuck, .1 - 1.66 * tuck + 1.07 * pull);
  }
  if (t < 7.65) {
    const recoil = breath(t);
    const lift = ease(t, 6.78, 7.7);
    const inhale = Math.sin(Math.PI * ramp(t, 5, 5.54));
    return frame(28 - 4 * inhale - 2 * recoil + 7 * lift, 46 - 4 * inhale + 2 * recoil - 14 * lift,
      .92 + .03 * inhale - .24 * lift, .47, -.55 + .32 * inhale + .32 * lift);
  }
  const glide = ramp(t, 7.65, 10);
  return frame(23 + 49 * glide, 56 - 25 * Math.sin(glide * 2.86),
    .32 + .71 * glide ** 2, .78 - .95 * ease(t, 8.54, 10), -.39 - .17 * Math.sin(glide * Math.PI) + .4 * glide);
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
      const phase = t * 11.6 - 1.6;
      const stroke = up * (1 - dive - .8 * glide);
      for (const { side, wing, elbow, tip, leg, arm } of wings) {
        wing.rotation.z = side * (.35 + stroke * .87 * Math.sin(phase) - dive * .87 - glide * .26);
        wing.rotation.y = side * (.2 + dive * .91 + .25 * Math.sin(phase - .7) * stroke);
        elbow.rotation.z = side * stroke * .29 * Math.sin(phase - .61);
        tip.rotation.z = side * stroke * .39 * Math.sin(phase - 1.2);
        leg.rotation.x = .78 * up + dive * .68 + .15 * side;
        arm.rotation.x = .78 * up + .62 * dive - .49 * reach;
        arm.rotation.z = side * (.26 + .23 * up + .38 * glide);
      }
      head.rotation.x = -.49 * level - .22 * dive + .03 * reach + .28 * (1 - up) - .22 * ease(t, 1.11, 1.56) * (1 - up);
      head.rotation.y = -.38 * ease(t, 1.26, 1.71) + .38 * ease(t, 1.74, 2.29);
      jaw.rotation.x = .72 * reach;
      tail.rotation.x = -.3 * up + .23 * Math.sin(phase * .5);
      tail.rotation.y = .29 * Math.sin(phase * .5 - 1.1);
    },
    mouth() {
      camera.updateMatrixWorld();
      return head.localToWorld(snout.set(0, -.36, .8)).project(camera);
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
const airship = `<g stroke="#4b274c" stroke-width="7" fill="none">
    <path d="M-182-160L-86 142M182-160L86 142M-97-74L-61 131M97-74L61 131"/>
    <path d="M-93 114L-68 48H68L93 114"/></g>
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
      silk.setAttribute('transform', `scale(1 ${.8+.2*ease(t, 5.62, 7.32)})`);
      flame.style.opacity = String(ease(t, 5.6, 5.78));
      flame.setAttribute('transform', `scale(1 ${1+.12*Math.sin(35*t)})`);
      const fire = breath(t);
      jet.style.opacity = String(Math.min(1, fire * 3));
      if (fire > 0) {
        embers.forEach((ember, i) => {
          const p = (t * (1.8 + i%3 * .32) + i * .618) % 1;
          const dy = (i%2 ? 1 : -1) * (25+i%5*9 + 96*p*p);
          ember.setAttribute('transform', `translate(${71+455*p} ${dy}) rotate(${dy*.21}) scale(${Math.sin(Math.PI*p)})`);
        });
        const f = dragonFrame(t);
        const sx = 16 * f.x + mouth.x * 800 * f.size / aspect;
        const sy = 9 * f.y - mouth.y * 450 * f.size;
        const angle = Math.atan2(y-sy, x-sx) * 180 / Math.PI;
        const length = Math.hypot(x-sx,y-sy) * ease(t,5.32,5.61) / 492;
        jet.setAttribute('transform', `translate(${sx} ${sy}) rotate(${angle}) scale(${length} ${fire*(1+.14*Math.sin(39*t))})`);
      }
    }
  };
}
