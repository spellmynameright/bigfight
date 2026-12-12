// Atlas coordinates are measured on the source sheets. Sea level is the
// first straight row of each capstone, excluding its antialiased fringe.
export const stages = {
  kiteport: {
    width: 26, first: 17, mist: 0x86bfe3, map: [0, 704],
    ground: [19, 184, 1634, 414],
    bays: [0, 201, 420, 658, 977, 1218, 1437, 1634],
    names: ['bow', 'west-winch', 'west-port', 'turbine', 'east-port', 'east-winch', 'stern'],
    decks: [['sea-wing', 5.5, [95, 729, 647, 128]], ['sun-wing', 4.6, [930, 729, 647, 128]]],
    mid: [['ship', 972, 352, 114, 0.56], ['cloud', 128, 519, 425, 0.62]],
    near: [['cloud', 1379, 590, 507, 0.94], ['cloud', 5, 688, 573, 0.97]],
    tiles: [3, 6, '#1b3452', '#203d5c', '#50819a'],
  },
  clockgarden: {
    width: 28, first: 20, mist: 0xb478a6, map: [704, 757],
    ground: [32, 196, 1608, 445],
    bays: [0, 199, 355, 620, 1072, 1299, 1407, 1608],
    names: ['arch', 'wisteria', 'hibiscus', 'escapement', 'rose', 'vine', 'east-arch'],
    decks: [['pergola', 10, [151, 733, 534, 135], [986, 733, 534, 135]]],
    mid: [['mill', 1078, 307, 149, 0.48], ['balloon', 612, 184, 54, 0.52]],
    near: [['cloud', 1361, 632, 561, 0.8], ['cloud', 61, 649, 592, 0.81]],
    tiles: [3, 3, '#392852', '#422f5c', '#93648b'],
  },
  moonspire: {
    width: 27, first: 23, mist: 0x594ba3, map: [1472, 700],
    ground: [26, 181, 1619, 488],
    bays: [0, 264, 418, 625, 996, 1258, 1402, 1619],
    names: ['apogee', 'west-arc', 'equinox', 'astrolabe', 'solstice', 'east-arc', 'perigee'],
    decks: [['transit', 9, [137, 749, 555, 117], [979, 749, 555, 117]], ['crown', 6.5, [979, 749, 555, 117]]],
    mid: [['palace', 475, 468, 148, 0.51], ['saturn', 924, 209, 182, 0.48]],
    near: [['cloud', 64, 625, 558, 0.79], ['cloud', 1354, 669, 612, 0.85]],
    tiles: [3, 3, '#20204c', '#29285a', '#5769a2'],
  },
};

export const props = {
  ship: [73, 0, 488, 477], mill: [637, 0, 397, 477], palace: [1214, 0, 337, 477],
  cloud: [10, 501, 594, 401], balloon: [671, 480, 330, 461], saturn: [1103, 520, 560, 370],
};

// Tile edges wrap on both axes. Stagger the seams on the harbor's long planks.
export function surface([cols, rows, base, light, rim]) {
  const w = 512 / cols, h = 512 / rows;
  const plates = [];
  for (let y = 0; y < rows; y++) {
    for (let x = -1; x < cols; x++) {
      const plank = rows > cols;
      const left = x * w + (plank && y % 2 ? w / 2 : 0);
      const id = (x + cols) % cols;
      plates.push(`<g transform="translate(${left} ${y * h})">
        <rect width="${w - 2}" height="${h - 2}" rx="5" fill="${(id + y) % 3 ? base : light}"/>
        <rect width="${w - 2}" height="${h - 2}" rx="5" fill="url(#edge)"/>
        <path d="M5 2H${w - 7}" stroke="${rim}" stroke-width="3"/>
        ${plank ? `<circle cx="12" cy="12" r="4" fill="#988475"/><path d="M19 42Q57 33 88 41T150 38" fill="none" stroke="#121b39" opacity=".42" stroke-width="2"/>`
          : `<path d="M12 37V12H37M${w - 12} ${h - 37}v25h-25" stroke="${rim}" stroke-width="3" fill="none"/>`}
      </g>`);
    }
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs><linearGradient id="edge" x2="0" y2="1">
      <stop stop-color="#c4dcff" stop-opacity=".09"/><stop offset=".24" stop-color="#c4dcff" stop-opacity="0"/>
      <stop offset=".91" stop-color="#121029" stop-opacity=".03"/><stop offset="1" stop-color="#0b102b" stop-opacity=".52"/>
    </linearGradient></defs>
    <rect width="512" height="512" fill="#111832"/>${plates.join('')}</svg>`);
}
