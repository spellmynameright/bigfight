import type { Pose } from './poses';

// Profile-space key poses in degrees. Each limb has a swing, a fold and an
// optional outward flare. Positive pitch drives the shoulders toward the foe.
type Limb = [swing: number, fold: number, flare?: number];
type Key = { at: number; pose: Pose };
const rad = Math.PI / 180;

function key(pitch: number, twist: number, right: Limb, left: Limb, step: Limb, trail: Limb, chin = 0): Pose {
  return {
    torso: { z: -pitch * rad, y: twist * rad },
    head: { z: (pitch * .68 + chin) * rad, y: -twist * .76 * rad, x: twist * .15 * rad },
    armR: { z: right[0] * rad, x: -(right[2] ?? 0) * rad }, foreArmR: { z: right[1] * rad },
    armL: { z: left[0] * rad, x: (left[2] ?? 0) * rad }, foreArmL: { z: left[1] * rad },
    legR: { z: step[0] * rad, x: -(step[2] ?? 0) * rad }, shinR: { z: -step[1] * rad },
    legL: { z: trail[0] * rad, x: (trail[2] ?? 0) * rad }, shinL: { z: -trail[1] * rad },
  };
}

// Time in poseAttack's normalized contact clock. A short hold makes the
// silhouette read through hit stop. The return anticipates the next move.
function move(loadAt: number, load: Pose, contact: Pose, follow: Pose, returnTo: Pose, followAt = .61): Key[] {
  return [
    { at: 0, pose: returnTo }, { at: loadAt, pose: load },
    { at: .30, pose: contact }, { at: followAt, pose: follow },
    { at: 1, pose: returnTo },
  ];
}

const volt = key(3, -8, [25,75], [18,88], [12,18], [-7,8]);
const kaze = key(12, 20, [-12,58], [42,54], [33,37], [-21,5]);
const grim = key(16, 0, [9,73,18], [9,73,18], [21,34,12], [14,25,12], -8);
const ace = key(-4, -19, [4,43], [36,75], [-12,5], [18,22]);
const blaze = key(18, -14, [4,105,18], [43,68,13], [30,52], [-12,19]);
const nova = key(-6, 10, [35,69,22], [18,42,28], [8,20], [34,57]);
const shade = key(22, -23, [-18,60], [45,48], [-19,14], [41,63]);
const titan = key(5, 0, [9,45,14], [9,45,14], [20,28,13], [12,22,14]);
const comet = key(11, 14, [14,84], [23,78], [25,42], [-15,12]);
const rex = key(20, 0, [28,62], [28,62], [22,38], [-14,10], -9);
const frost = key(10, -11, [20,57,24], [20,57,24], [22,38,9], [13,27,9]);

export const COMBO_KEYS: Readonly<Record<string, readonly Key[]>> = {
  // Volt locks each elbow in turn, then fires both arms in parallel.
  voltJab1: move(.14, key(-7,16,[-20,106],[41,65],[16,30],[8,20]),
    key(5,-9,[96,0],[12,87],[18,20],[-17,4]), key(4,-6,[93,0],[-7,95],[12,15],[-9,4]), volt,.46),
  voltJab2: move(.11, key(1,-20,[55,36],[-27,109],[-8,3],[26,43]),
    key(12,13,[4,54],[85,4],[-22,5],[20,19]), key(8,5,[15,62],[111,0],[-10,8],[14,17]), volt),
  voltFinisher: move(.18, key(-15,0,[-32,120,19],[-32,120,19],[29,60],[29,60]),
    key(9,0,[98,0],[98,0],[11,12,9],[-21,8,9]), key(16,0,[114,0,7],[114,0,7],[22,28],[-25,4]), volt,.52),

  // Kaze flies low, springs onto one foot, then unfurls into a cartwheel.
  kazeJab1: move(.06, key(20,28,[-47,69],[70,31],[44,74],[-13,23]),
    key(26,-15,[100,4],[-58,13,14],[35,30],[-44,5]), key(18,-24,[117,5],[-67,16],[51,71],[-35,6]), kaze),
  kazeJab2: move(.13, key(5,-16,[23,81],[44,51],[81,117],[-7,12]),
    key(-17,8,[-67,11],[49,62],[109,4],[-8,0]), key(-8,24,[-56,35],[36,80],[87,26],[-17,5]), kaze,.53),
  kazeFinisher: move(.12, key(24,19,[-64,14],[10,83],[53,92],[40,85]),
    key(9,-8,[105,4],[38,45],[75,38],[-32,28]), key(7,8,[29,48],[110,2],[-18,32],[93,11]), kaze),

  // Grim swings out wide, scoops back up, then dives horns first.
  grimJab1: move(.15, key(-5,31,[-55,47,42],[28,81],[30,45],[16,30]),
    key(18,-12,[82,34,22],[22,71],[23,29],[-19,6],-8), key(24,-39,[109,46,-9],[-18,54],[32,45],[-22,5],-9), grim),
  grimJab2: move(.16, key(28,-28,[46,64],[-28,29,37],[30,54],[39,74],-10),
    key(12,14,[-19,48],[71,45],[-22,12],[29,31]), key(-11,32,[-42,44],[127,31],[-18,7],[12,17],9), grim),
  grimFinisher: move(.19, key(-23,0,[139,34,34],[139,34,34],[37,68],[37,68],8),
    key(33,0,[91,6,12],[91,6,12],[32,38],[-32,7],-22), key(39,0,[84,18,26],[84,18,26],[44,61],[-24,12],-25), grim,.48),

  // Ace tips back under the brim, snaps from the hip and throws a long looping cross.
  aceJab1: move(.09, key(-12,21,[-24,51],[69,91],[-11,4],[15,30],-12),
    key(-4,-21,[82,6],[34,86],[-23,9],[16,18],-7), key(-9,-32,[114,12],[36,79],[-21,6],[20,25]), ace,.5),
  aceJab2: move(.08, key(5,-32,[49,70],[-9,88],[18,24],[-14,5]),
    key(6,29,[8,32],[109,9,12],[8,6],[27,37],-8), key(10,40,[-18,24],[75,42,-12],[6,7],[21,29]), ace),
  aceFinisher: move(.15, key(-19,36,[132,41,46],[48,47],[-14,2],[48,76]),
    key(19,-17,[113,6,14],[-19,28],[23,20],[-31,2]), key(27,-38,[72,16,5],[-51,35],[34,46],[-26,8],-12), ace),

  // Blaze rakes down, whips the other foot across and pounces with crossed paws.
  blazeJab1: move(.12, key(-3,28,[153,19,31],[7,85],[36,60],[7,19]),
    key(18,-13,[94,9,13],[21,96],[30,44],[-21,3]), key(29,-32,[58,7,-8],[69,55],[43,71],[-31,10]), blaze),
  blazeJab2: move(.1, key(12,-28,[10,72],[-36,33],[6,22],[73,106]),
    key(-6,21,[46,60],[-38,25,44],[-25,10],[94,7,9]), key(12,32,[67,38],[-63,31],[-22,8],[60,38,24]), blaze),
  blazeFinisher: move(.1, key(33,8,[-41,66,26],[-62,45,32],[49,97],[34,74],7),
    key(22,-12,[108,5,-9],[83,18,-14],[48,70],[-37,24]), key(31,15,[80,15,28],[133,6,21],[25,23],[-41,8],-8), blaze),

  // Nova conducts alternating arcs with the free hand, rising to a star point.
  novaJab1: move(.08, key(-9,23,[33,91,21],[117,34,42],[16,42],[38,66]),
    key(-8,-6,[82,0],[149,12,39],[14,38],[39,72]), key(-2,-26,[101,5],[-13,41,48],[32,54],[19,36]), nova),
  novaJab2: move(.12, key(-12,-25,[148,17,28],[21,99],[45,67],[9,27]),
    key(3,11,[163,3,33],[72,17],[40,72],[10,32]), key(-12,23,[81,10,45],[115,16],[46,73],[-9,20]), nova),
  novaFinisher: move(.17, key(24,-9,[-27,42],[-27,42],[55,101],[45,85],-6),
    key(-6,5,[101,26],[57,34,32],[7,22],[57,92],8), key(-18,9,[165,8],[128,8,44],[-12,23],[34,63],15), nova),

  // Shade cuts across the body's centre line, sweeps low and folds into a reverse roll.
  shadeJab1: move(.07, key(25,-35,[37,112,-10],[-24,33],[-27,8],[45,77]),
    key(24,-7,[92,13,6],[-32,25,34],[-42,7],[50,69],-5), key(14,34,[132,13,37],[-54,24],[4,14],[31,47]), shade,.51),
  shadeJab2: move(.1, key(31,-9,[-63,7],[73,29],[38,91],[42,97]),
    key(-25,-14,[-26,25],[88,46],[65,3],[29,48]), key(-8,-40,[28,72],[43,86],[88,4,30],[25,54]), shade),
  shadeFinisher: move(.13, key(30,-14,[31,112],[24,86],[44,89],[61,101]),
    key(11,-22,[80,33],[-47,16],[47,80],[84,8]), key(22,21,[14,72],[55,66],[103,6],[42,102]), shade),

  // Titan braces, drives one piston high and one low, then drops a single massive fist.
  titanJab1: move(.17, key(2,21,[-49,83,15],[9,55],[24,44,16],[19,38,14]),
    key(9,-6,[112,1],[7,26,22],[32,44,8],[-26,7]), key(12,-9,[107,0],[-12,37],[35,51],[-24,9]), titan,.5),
  titanJab2: move(.18, key(13,-16,[41,18],[-45,106],[11,31],[34,58]),
    key(17,6,[20,20,26],[77,0],[-18,7],[38,62]), key(25,10,[6,36,18],[81,1],[-25,7],[44,74]), titan,.49),
  titanFinisher: move(.2, key(-17,19,[176,9,12],[80,31],[57,87],[13,24]),
    key(17,-12,[85,2],[-44,21,21],[49,65],[-23,4]), key(32,-18,[55,6],[-65,14,27],[55,94],[-24,15]), titan,.5),

  // Comet bounds from knee to knee and streams into a flying one-arm salute.
  cometJab1: move(.08, key(-10,13,[-34,111],[22,88],[46,85],[17,23]),
    key(2,-18,[87,9],[-32,44],[56,84],[-22,8]), key(-10,-27,[117,15],[-50,34],[41,63],[-12,4]), comet,.47),
  cometJab2: move(.1, key(17,-18,[68,34],[-55,77],[13,21],[58,89]),
    key(16,18,[-63,8],[110,0],[-21,24],[65,85]), key(23,8,[-73,6],[91,4],[-31,9],[33,55]), comet),
  cometFinisher: move(.14, key(26,20,[-70,53],[-52,32],[47,86],[29,62]),
    key(28,-7,[128,1],[-69,0],[22,42],[-50,16],6), key(19,-14,[151,0],[-64,4],[-8,26],[-43,24],9), comet),

  // Rex snaps forward with his whole head, stomps out, then sweeps his tail around.
  rexJab1: move(.14, key(-16,8,[12,42],[12,42],[18,32],[24,42],21),
    key(32,0,[95,30],[64,41],[25,25],[-31,6],-27), key(39,0,[68,37],[52,43],[31,44],[-26,7],-40), rex,.47),
  rexJab2: move(.16, key(-9,-5,[57,42],[34,68],[98,83],[13,35],11),
    key(2,7,[25,54],[39,58],[79,3,18],[6,16],-15), key(26,0,[15,65],[21,68],[34,7],[4,32],-18), rex,.54),
  rexFinisher: move(.16, key(18,-39,[35,72],[19,62],[24,43],[31,58],-16),
    key(22,9,[96,17],[27,59],[45,74],[18,26],-12), key(19,24,[27,42],[73,28],[24,38],[44,67],-11), rex),

  // Frost scoops with both mitts, swings a backhand and claps down in a wide V.
  frostJab1: move(.13, key(19,1,[-30,25,39],[-30,25,39],[34,64],[30,57]),
    key(8,0,[72,19,12],[72,19,12],[15,28,12],[14,23,14]), key(-8,0,[118,18,24],[118,18,24],[7,17],[21,23]), frost),
  frostJab2: move(.12, key(8,33,[73,31],[61,96,-22],[21,34],[31,43]),
    key(8,-8,[51,35],[94,22,19],[21,32],[-7,8]), key(-1,-41,[8,54],[127,11,53],[7,5],[-21,8]), frost),
  frostFinisher: move(.18, key(-11,0,[158,4,51],[158,4,51],[51,89],[51,89],13),
    key(10,0,[77,9,-6],[77,9,-6],[29,46,22],[29,46,22],-14), key(21,0,[56,5,37],[56,5,37],[43,83,24],[43,83,24],-19), frost,.5),
};
