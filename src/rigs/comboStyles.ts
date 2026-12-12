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
    { at: .285, pose: contact }, { at: followAt, pose: follow },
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
    key(17,18,[-43,19],[78,19],[-31,4],[40,57]), key(-12,29,[-21,65],[133,2],[-19,8],[6,12]), volt),
  voltFinisher: move(.18, key(-15,0,[-32,120,19],[-32,120,19],[29,60],[29,60]),
    key(16,0,[105,0],[105,0],[31,43,9],[-32,4,9]), key(-6,0,[108,11,34],[108,11,34],[18,22],[1,8]), volt,.52),

  // Kaze flies low, springs onto one foot, then unfurls into a cartwheel.
  kazeJab1: move(.06, key(20,28,[-47,69],[70,31],[44,74],[-13,23]),
    key(26,-15,[100,4],[-58,13,14],[35,30],[-44,5]), key(18,-24,[117,5],[-67,16],[51,71],[-35,6]), kaze),
  kazeJab2: move(.13, key(5,-16,[23,81],[44,51],[81,117],[-7,12]),
    key(-17,8,[-67,11],[49,62],[109,4],[-8,0]), key(-8,24,[-56,35],[36,80],[87,26],[-17,5]), kaze,.53),
  kazeFinisher: move(.12, key(24,19,[-64,14],[10,83],[53,92],[40,85]),
    key(-11,-8,[-50,14],[49,74],[101,3],[-37,31]), key(27,8,[122,11],[103,7],[-47,9],[98,2]), kaze),

  // Grim swings out wide, scoops back up, then dives horns first.
  grimJab1: move(.15, key(-5,31,[-55,47,42],[28,81],[30,45],[16,30]),
    key(18,-12,[82,34,22],[22,71],[23,29],[-19,6],-8), key(24,-39,[109,46,-9],[-18,54],[32,45],[-22,5],-9), grim),
  grimJab2: move(.16, key(28,-28,[46,64],[-28,29,37],[30,54],[39,74],-10),
    key(12,14,[-19,48],[71,45],[-22,12],[29,31]), key(-11,32,[-42,44],[127,31],[-18,7],[12,17],9), grim),
  grimFinisher: move(.19, key(-23,0,[139,34,34],[139,34,34],[37,68],[37,68],8),
    key(46,0,[83,19,28],[83,19,28],[46,65],[-42,4],-32), key(46,0,[69,34,38],[69,34,38],[55,94],[-34,9],-38), grim,.48),

  // Ace shoots from the hip, tips the hat on a high boot and loops a cross.
  aceJab1: move(.09, key(-12,21,[-24,51],[69,91],[-11,4],[15,30],-12),
    key(10,-13,[99,3],[34,86],[-23,9],[16,18],-7), key(-9,-32,[114,12],[36,79],[-21,6],[20,25]), ace,.5),
  aceJab2: move(.08, key(13,-14,[34,96],[58,98],[12,24],[78,114],-21),
    key(-28,21,[-50,26],[66,88],[-22,6],[118,4],-19), key(-6,35,[-42,7],[53,97],[-14,8],[91,58],-15), ace),
  aceFinisher: move(.15, key(-19,36,[132,41,46],[48,47],[-14,2],[48,76]),
    key(19,-17,[113,6,14],[-19,28],[23,20],[-31,2]), key(24,-38,[79,17,5],[-51,35],[34,46],[-26,8],-12), ace),

  // Blaze rakes down, whips the other foot across and pounces with crossed paws.
  blazeJab1: move(.12, key(-3,28,[153,19,31],[7,85],[36,60],[7,19]),
    key(18,-13,[94,9,13],[21,96],[30,44],[-21,3]), key(23,-32,[73,11,-8],[69,55],[43,71],[-31,10]), blaze),
  blazeJab2: move(.1, key(12,-28,[10,72],[-36,33],[6,22],[73,106]),
    key(-6,21,[46,60],[-38,25,44],[-25,10],[94,7,9]), key(12,32,[67,38],[-63,31],[-22,8],[60,38,24]), blaze),
  blazeFinisher: move(.1, key(33,8,[-41,66,26],[-62,45,32],[49,97],[34,74],7),
    key(32,-12,[111,5,-9],[91,12,-14],[76,107],[-46,27]), key(32,22,[81,14,37],[145,6,38],[36,54],[-51,6],-14), blaze),

  // Nova conducts alternating arcs with the free hand, rising to a star point.
  novaJab1: move(.08, key(-9,23,[33,91,21],[117,34,42],[16,42],[38,66]),
    key(-8,-6,[82,0],[149,12,39],[14,38],[39,72]), key(-2,-26,[101,5],[-13,41,48],[32,54],[19,36]), nova),
  novaJab2: move(.12, key(-12,-25,[148,17,28],[21,99],[45,67],[9,27]),
    key(3,11,[163,3,33],[72,17],[40,72],[10,32]), key(-12,23,[81,10,45],[115,16],[46,73],[-9,20]), nova),
  novaFinisher: move(.17, key(24,-9,[-27,42],[-27,42],[55,101],[45,85],-6),
    key(12,-7,[110,8],[-62,6,38],[-33,9],[83,113],13), key(-18,9,[165,8],[128,8,44],[-12,23],[34,63],15), nova),

  // Shade cuts across the body's centre line, sweeps low and folds into a reverse roll.
  shadeJab1: move(.07, key(25,-35,[37,112,-10],[-24,33],[-27,8],[45,77]),
    key(24,-7,[92,13,6],[-32,25,34],[-42,7],[50,69],-5), key(14,34,[132,13,37],[-54,24],[4,14],[31,47]), shade,.51),
  shadeJab2: move(.1, key(31,-9,[-63,7],[73,29],[38,91],[42,97]),
    key(-25,-14,[-26,25],[88,46],[65,3],[29,48]), key(-8,-40,[28,72],[43,86],[88,4,30],[25,54]), shade),
  shadeFinisher: move(.13, key(30,-14,[31,112],[24,86],[44,89],[61,101]),
    key(-27,-17,[49,33],[-74,13],[47,90],[97,4]), key(6,21,[19,86],[63,46],[132,6],[42,111]), shade),

  // Titan braces, drives one piston high and one low, then drops a single massive fist.
  titanJab1: move(.14, key(2,21,[-42,83,15],[9,55],[24,44,16],[19,38,14]),
    key(9,-6,[112,1],[7,26,22],[32,44,8],[-26,7]), key(12,-9,[107,0],[-12,37],[35,51],[-24,9]), titan,.5),
  titanJab2: move(.18, key(13,-16,[41,18],[-45,106],[11,31],[34,58]),
    key(17,6,[20,20,26],[77,0],[-18,7],[38,62]), key(25,10,[6,36,18],[81,1],[-25,7],[44,74]), titan,.49),
  titanFinisher: move(.2, key(-17,19,[176,9,12],[80,31],[57,87],[13,24]),
    key(26,-12,[97,2],[-54,9,30],[46,69],[-31,8]), key(33,-23,[78,6],[-66,14,38],[58,107],[-22,15]), titan,.5),

  // Comet bounds from knee to knee and streams into a flying one-arm salute.
  cometJab1: move(.08, key(-10,13,[-34,111],[22,88],[46,85],[17,23]),
    key(-7,-18,[-56,14],[48,92],[114,55],[-22,8]), key(-12,-27,[-42,30],[70,81],[102,27],[-12,4]), comet,.47),
  cometJab2: move(.1, key(17,-18,[68,34],[-55,77],[13,21],[58,89]),
    key(4,16,[-48,18],[101,8],[-15,2],[110,94]), key(6,13,[-63,6],[116,9],[-23,3],[79,32]), comet),
  cometFinisher: move(.10, key(26,20,[-35,53],[-52,32],[47,86],[29,62]),
    key(37,-7,[144,1],[-69,0],[-21,47],[-57,6],6), key(23,-14,[161,0],[-64,4],[17,65],[-37,34],13), comet),

  // Rex snaps forward with his whole head, stomps out, then sweeps his tail around.
  rexJab1: move(.14, key(-16,8,[12,42],[12,42],[18,32],[24,42],21),
    key(32,0,[95,30],[64,41],[25,25],[-31,6],-27), key(39,0,[68,37],[52,43],[31,44],[-26,7],-40), rex,.47),
  rexJab2: move(.16, key(-9,-5,[57,42],[34,68],[98,83],[13,35],11),
    key(2,7,[25,54],[39,58],[79,3,18],[6,16],-15), key(26,0,[15,65],[21,68],[34,7],[4,32],-18), rex,.54),
  rexFinisher: move(.16, key(18,-39,[35,72],[19,62],[24,43],[31,58],-16),
    key(15,0,[21,71],[21,71],[40,62],[16,33],-8), key(26,21,[16,37],[41,56],[10,31],[51,72],-18), rex),

  // Frost scoops with both mitts, swings a backhand and claps down in a wide V.
  frostJab1: move(.13, key(19,1,[-30,25,39],[-30,25,39],[34,64],[30,57]),
    key(8,0,[72,19,12],[72,19,12],[15,28,12],[14,23,14]), key(-8,0,[118,18,24],[118,18,24],[7,17],[21,23]), frost),
  frostJab2: move(.12, key(8,33,[73,31],[61,96,-22],[21,34],[31,43]),
    key(8,-8,[51,35],[94,22,19],[21,32],[-7,8]), key(-1,-41,[8,54],[127,11,53],[7,5],[-21,8]), frost),
  frostFinisher: move(.18, key(-11,0,[158,4,51],[158,4,51],[51,89],[51,89],13),
    key(23,0,[99,2,-9],[99,2,-9],[39,69,19],[39,69,19],-17), key(31,0,[73,13,43],[73,13,43],[51,99,24],[51,99,24],-26), frost,.5),

  // Volt folds into a kneeling discharge or kicks out both thrusters.
  voltBreak: move(.13, key(-14,-5,[163,16],[158,15],[41,84],[29,61]),
    key(26,0,[68,8],[67,10],[51,70],[13,95],-10), key(24,0,[79,7],[79,7],[55,88],[9,108],-14), volt,.50),
  voltAir: move(.12, key(17,4,[50,76],[50,76],[95,119],[95,119]),
    key(-28,1,[-54,9],[-54,9],[76,1],[76,1]), key(-37,-8,[-16,36],[-17,38],[68,0],[64,0]), volt,.56),

  // Kaze splits along the floor, or catches the opponent on the rising
  // leg of a scissors kick and rolls forward over it.
  kazeBreak: move(.11, key(37,25,[-44,30],[62,62],[33,83],[56,105]),
    key(35,-12,[-77,2],[26,98],[72,0],[-49,16],10), key(18,-35,[-35,5],[48,65],[78,7,20],[-33,13]), kaze,.56),
  kazeAir: move(.09, key(-10,4,[43,36],[-51,40],[54,92],[36,61]),
    key(-24,-11,[26,96],[-86,12],[117,1],[-58,18]), key(13,9,[-42,52],[47,27],[5,87],[114,4]), kaze,.62),

  // Grim lifts with the horns, then has to catch his balance. In the air
  // the elbows clear the ears before both fists come down.
  grimBreak: move(.17, key(43,-7,[-47,38,30],[-47,38,30],[49,90],[30,80],-33),
    key(28,0,[65,17,24],[65,17,24],[41,54],[-29,4],-15), key(-24,5,[142,6,43],[142,6,43],[6,15],[-11,3],24), grim,.64),
  grimAir: move(.15, key(-21,0,[185,3],[185,3],[69,81],[69,81],19),
    key(36,1,[74,5],[74,5],[-31,57],[-28,43],-18), key(34,0,[85,19,31],[85,19,31],[29,67],[32,74],-23), grim,.54),

  // Ace ducks under the brim for a boot sweep. The airborne version
  // leans all the way back, bracing the hat with the opposite hand.
  aceBreak: move(.10, key(-13,26,[17,104],[83,80],[42,88],[24,47],-14),
    key(-20,-15,[-59,8],[71,97],[71,0],[32,78],-10), key(7,-29,[9,40],[81,83],[52,21],[24,70],-15), ace,.56),
  aceAir: move(.11, key(-6,-22,[83,81],[11,45],[33,30],[103,110]),
    key(-37,10,[67,102],[-63,16],[-8,62],[98,0],-13), key(-24,29,[85,79],[-26,8],[41,99],[72,7]), ace,.58),

  // Blaze slides beneath a guard, then slashes up. The diving swipe
  // starts curled tight and opens from the toes through the far paw.
  blazeBreak: move(.10, key(29,21,[-43,32,41],[47,67],[50,103],[28,71]),
    key(40,-8,[85,7],[-43,21],[59,95],[-56,7],-8), key(14,-43,[142,6,37],[-73,18],[44,58],[-35,4]), blaze,.62),
  blazeAir: move(.14, key(-4,36,[150,15],[56,78],[78,105],[89,106]),
    key(39,-6,[92,4],[-52,8,35],[-24,65],[-49,13],-16), key(33,-32,[90,8],[98,17],[32,68],[-19,26],-19), blaze,.53),

  // Nova pushes from an orbiting guard, or reaches straight up with
  // one arm while the free arm and leg trace opposite arcs.
  novaBreak: move(.12, key(-19,-39,[126,16,42],[2,117],[27,85],[43,91],8),
    key(9,14,[-12,6,47],[89,6],[12,60],[63,96]), key(-8,32,[8,20,63],[112,4],[39,75],[24,65]), nova),
  novaAir: move(.13, key(26,14,[-24,40],[92,54],[91,110],[73,78],-14),
    key(11,-13,[113,4],[-44,3,43],[-12,32],[77,102],12), key(-17,13,[160,1],[10,9,76],[-24,9],[61,100],21), nova,.59),

  // Shade drops under the counter, scythes back with the far elbow,
  // then disappears behind a raised knee on the airborne heel drop.
  shadeBreak: move(.09, key(41,-41,[16,122],[-41,26],[57,105],[32,80]),
    key(21,24,[-74,4],[80,47],[-38,4],[58,80],-12), key(-8,48,[-51,19],[122,38,34],[-27,3],[28,32]), shade,.53),
  shadeAir: move(.11, key(-27,31,[-55,28],[32,90],[142,18],[71,84]),
    key(-5,-9,[-65,8,28],[51,77],[59,0],[-40,41],-15), key(27,-29,[-23,34],[106,24],[28,6],[-24,71],-21), shade,.51),

  // Titan locks a ram against a planted shoulder. For the drop he
  // retracts both knees into the body, then stamps the chassis down.
  titanBreak: move(.19, key(14,32,[-49,103],[29,43],[40,77],[37,69],-11),
    key(28,-7,[82,2],[15,77],[56,83],[-33,6],-18), key(32,-12,[82,1],[-9,63],[61,104],[-27,5],-21), titan,.48),
  titanAir: move(.17, key(14,0,[89,37,47],[89,37,47],[98,117],[98,117],-13),
    key(-11,0,[149,6,36],[149,6,36],[39,1],[39,1],-17), key(21,0,[24,32,57],[24,32,57],[42,63],[42,63],-22), titan,.63),

  // Comet shoots feet first along the floor or folds into a dive, with
  // the other arm and both boots streaming out in the slipstream.
  cometBreak: move(.12, key(13,-25,[7,73],[57,90],[73,115],[60,91]),
    key(-21,11,[-63,12],[71,81],[90,1],[43,94]), key(-17,23,[-57,26],[65,68],[70,6],[46,98]), comet),
  cometAir: move(.14, key(-25,21,[117,25],[37,54],[85,99],[32,88],11),
    key(36,-4,[116,1],[-71,3],[-56,9],[-34,30],-22), key(33,-19,[106,11],[-67,7],[47,69],[-17,12],-17), comet,.54),

  // Rex scoops up with his snout. In the air the jaws lead a long
  // horizontal bound and shut before the feet come through.
  rexBreak: move(.12, key(42,8,[2,76],[3,68],[42,92],[55,96],-39),
    key(38,-6,[64,51],[23,79],[42,62],[-35,4],-11), key(-17,0,[96,52],[51,74],[18,26],[-22,13],26), rex,.63),
  rexAir: move(.10, key(-11,12,[6,61],[8,72],[63,78],[81,99],33),
    key(44,0,[50,75],[17,58],[-47,17],[-31,59],-22), key(53,-13,[23,73],[13,58],[-36,46],[17,79],-45), rex,.51),

  // Frost bowls with one mitt, and opens both arms for a flying bear hug.
  frostBreak: move(.15, key(18,38,[-65,8,43],[71,39],[48,82],[32,59]),
    key(31,-14,[74,4,9],[-15,49,54],[49,89],[-24,14],-17), key(14,-47,[104,8],[-32,23,35],[51,87],[-29,6]), frost,.57),
  frostAir: move(.14, key(-13,0,[77,4,75],[77,4,75],[70,91],[72,95],13),
    key(15,0,[106,13,20],[99,8,19],[-12,47],[44,70]), key(37,3,[81,57,-15],[78,49,-18],[16,71],[32,67],-22), frost,.56),
};

// Counter-rotation at the hips, independent of the shoulder keys. The
// planted leg absorbs the stop while the chest and trailing gear continue.
// Each row is [load, strike, follow-through, recoil] in profile degrees.
type WeightShift = readonly [number, number, number, number];
export const HIP_PITCH: Readonly<Record<string, WeightShift>> = {
  voltJab1: [-5, 6, 3, -4], voltJab2: [7, -4, -10, 3], voltFinisher: [-8, 8, -6, 4],
  kazeJab1: [5, 11, 3, -4], kazeJab2: [9, -11, -6, 8], kazeFinisher: [12, -4, 6, -7],
  grimJab1: [-10, 7, 13, 4], grimJab2: [13, 2, -12, -4], grimFinisher: [-12, 9, 14, 5],
  aceJab1: [-8, -4, -12, 3], aceJab2: [-5, 7, 9, -3], aceFinisher: [-13, 8, 17, -6],
  blazeJab1: [-7, 6, 13, 6], blazeJab2: [7, -8, 9, 2], blazeFinisher: [9, 13, 17, 7],
  novaJab1: [9, -7, -12, 3], novaJab2: [-9, 3, -6, -10], novaFinisher: [16, -6, -17, -4],
  shadeJab1: [4, 10, -5, 3], shadeJab2: [13, -9, -16, 7], shadeFinisher: [17, 2, 5, 10],
  titanJab1: [-7, 5, 7, -2], titanJab2: [4, 9, 12, 2], titanFinisher: [-16, 6, 14, 8],
  cometJab1: [-9, 3, -9, 7], cometJab2: [6, -7, 1, 11], cometFinisher: [13, 16, 7, -8],
  rexJab1: [-11, 9, 16, -2], rexJab2: [-8, 6, 14, 3], rexFinisher: [4, 7, 2, 9],
  frostJab1: [11, 3, -13, 1], frostJab2: [-9, 7, 3, -8], frostFinisher: [-12, 4, 15, 4],
  voltBreak: [-6, 9, 12, -4], voltAir: [13, -8, -14, 7],
  kazeBreak: [12, -8, -12, 9], kazeAir: [8, -5, 10, -3],
  grimBreak: [13, 6, -16, 6], grimAir: [-13, 13, 18, 8],
  aceBreak: [-7, -6, -10, 7], aceAir: [7, -11, -16, 3],
  blazeBreak: [11, 6, -8, 2], blazeAir: [-16, 12, 10, 7],
  novaBreak: [-8, 13, -4, -7], novaAir: [11, -12, -15, 7],
  shadeBreak: [19, 5, -11, 3], shadeAir: [-14, 4, 19, 8],
  titanBreak: [-4, 11, 9, 3], titanAir: [12, -8, 15, 10],
  cometBreak: [11, -9, -13, 5], cometAir: [-15, 11, 9, 5],
  rexBreak: [18, 8, -14, -2], rexAir: [-14, 15, 19, 7],
  frostBreak: [5, 9, 2, -9], frostAir: [-8, 9, 17, 10],
};
