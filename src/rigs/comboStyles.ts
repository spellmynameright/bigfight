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
    key(26,0,[68,8],[67,10],[61,101],[32,124],-10), key(24,0,[79,7],[79,7],[55,88],[9,108],-14), volt,.50),
  voltAir: move(.12, key(17,4,[50,76],[50,76],[95,119],[95,119]),
    key(-28,1,[-54,9],[-54,9],[76,1],[76,1]), key(-37,-8,[-16,36],[-17,38],[68,0],[64,0]), volt,.56),

  // Kaze splits along the floor, or catches the opponent on the rising
  // leg of a scissors kick and rolls forward over it.
  kazeBreak: move(.11, key(37,25,[-44,30],[62,62],[33,83],[56,105]),
    key(35,-12,[-77,2],[26,98],[76,3],[-57,21],-4), key(18,-35,[-35,5],[48,65],[78,7,20],[-33,13]), kaze,.56),
  kazeAir: move(.09, key(-10,4,[43,36],[-51,40],[54,92],[36,61]),
    key(-24,-11,[26,96],[-86,12],[117,1],[-58,18]), key(13,9,[-42,52],[47,27],[5,87],[114,4]), kaze,.62),

  // Grim lifts with the horns, then has to catch his balance. In the air
  // the elbows clear the ears before both fists come down.
  grimBreak: move(.17, key(43,-7,[-47,38,30],[-47,38,30],[49,90],[30,80],-33),
    key(28,0,[65,17,24],[65,17,24],[52,83],[-42,6],-27), key(-24,5,[142,6,43],[142,6,43],[6,15],[-11,3],24), grim,.64),
  grimAir: move(.15, key(-21,0,[185,3],[185,3],[69,81],[69,81],19),
    key(36,1,[74,5],[74,5],[-31,57],[-28,43],-18), key(34,0,[85,19,31],[85,19,31],[29,67],[32,74],-23), grim,.54),

  // Ace ducks under the brim for a boot sweep. The airborne version
  // leans all the way back, bracing the hat with the opposite hand.
  aceBreak: move(.10, key(-13,26,[17,104],[83,80],[42,88],[24,47],-14),
    key(-20,-15,[-59,8],[71,97],[73,0],[55,113],-21), key(7,-29,[9,40],[81,83],[52,21],[24,70],-15), ace,.56),
  aceAir: move(.11, key(-6,-22,[83,81],[11,45],[33,30],[103,110]),
    key(-37,10,[67,102],[-63,16],[-8,62],[98,0],-13), key(-24,29,[85,79],[-26,8],[41,99],[72,7]), ace,.58),

  // Blaze slides beneath a guard, then slashes up. The diving swipe
  // starts curled tight and opens from the toes through the far paw.
  blazeBreak: move(.10, key(29,21,[-43,32,41],[47,67],[50,103],[28,71]),
    key(40,-8,[85,7],[-43,21],[63,106],[-61,9],-14), key(14,-43,[142,6,37],[-73,18],[44,58],[-35,4]), blaze,.62),
  blazeAir: move(.14, key(-4,36,[150,15],[56,78],[78,105],[89,106]),
    key(39,-6,[92,4],[-52,8,35],[-24,65],[-49,13],-16), key(33,-32,[90,8],[98,17],[32,68],[-19,26],-19), blaze,.53),

  // Nova pushes from an orbiting guard, or reaches straight up with
  // one arm while the free arm and leg trace opposite arcs.
  novaBreak: move(.12, key(-19,-39,[126,16,42],[2,117],[27,85],[43,91],8),
    key(24,14,[-12,6,47],[81,6],[41,95],[69,111],-11), key(-8,32,[8,20,63],[112,4],[39,75],[24,65]), nova),
  novaAir: move(.13, key(26,14,[-24,40],[92,54],[91,110],[73,78],-14),
    key(11,-13,[113,4],[-44,3,43],[-12,32],[77,102],12), key(-17,13,[160,1],[10,9,76],[-24,9],[61,100],21), nova,.59),

  // Shade drops under the counter, scythes back with the far elbow,
  // then disappears behind a raised knee on the airborne heel drop.
  shadeBreak: move(.09, key(41,-41,[16,122],[-41,26],[57,105],[32,80]),
    key(37,24,[-74,4],[77,36],[-51,6],[64,102],-25), key(-8,48,[-51,19],[122,38,34],[-27,3],[28,32]), shade,.53),
  shadeAir: move(.11, key(-27,31,[-55,28],[32,90],[142,18],[71,84]),
    key(-5,-9,[-65,8,28],[51,77],[59,0],[-40,41],-15), key(27,-29,[-23,34],[106,24],[28,6],[-24,71],-21), shade,.51),

  // Titan locks a ram against a planted shoulder. For the drop he
  // retracts both knees into the body, then stamps the chassis down.
  titanBreak: move(.19, key(14,32,[-49,103],[29,43],[40,77],[37,69],-11),
    key(28,-7,[82,2],[15,77],[62,102],[-42,8],-18), key(32,-12,[82,1],[-9,63],[61,104],[-27,5],-21), titan,.48),
  titanAir: move(.17, key(14,0,[89,37,47],[89,37,47],[98,117],[98,117],-13),
    key(-11,0,[149,6,36],[149,6,36],[39,1],[39,1],-17), key(21,0,[24,32,57],[24,32,57],[42,63],[42,63],-22), titan,.63),

  // Comet shoots feet first along the floor or folds into a dive, with
  // the other arm and both boots streaming out in the slipstream.
  cometBreak: move(.12, key(13,-25,[7,73],[57,90],[73,115],[60,91]),
    key(-21,11,[-63,12],[71,81],[87,1],[55,117],-19), key(-17,23,[-57,26],[65,68],[70,6],[46,98]), comet),
  cometAir: move(.14, key(-25,21,[117,25],[37,54],[85,99],[32,88],11),
    key(36,-4,[116,1],[-71,3],[-56,9],[-34,30],-22), key(33,-19,[106,11],[-67,7],[47,69],[-17,12],-17), comet,.54),

  // Rex scoops up with his snout. In the air the jaws lead a long
  // horizontal bound and shut before the feet come through.
  rexBreak: move(.12, key(42,8,[2,76],[3,68],[42,92],[55,96],-39),
    key(38,-6,[64,51],[23,79],[58,94],[-48,8],-21), key(-17,0,[96,52],[51,74],[18,26],[-22,13],26), rex,.63),
  rexAir: move(.10, key(-11,12,[6,61],[8,72],[63,78],[81,99],33),
    key(44,0,[50,75],[17,58],[-47,17],[-31,59],-22), key(53,-13,[23,73],[13,58],[-36,46],[17,79],-45), rex,.51),

  // Frost bowls with one mitt, and opens both arms for a flying bear hug.
  frostBreak: move(.15, key(18,38,[-65,8,43],[71,39],[48,82],[32,59]),
    key(31,-14,[74,4,9],[-15,49,54],[58,97],[-35,23],-23), key(14,-47,[104,8],[-32,23,35],[51,87],[-29,6]), frost,.57),
  frostAir: move(.14, key(-13,0,[77,4,75],[77,4,75],[70,91],[72,95],13),
    key(15,0,[106,13,20],[99,8,19],[-12,47],[44,70]), key(37,3,[81,57,-15],[78,49,-18],[16,71],[32,67],-22), frost,.56),

  // Volt ratchets one elbow up, straightens both coils in the air, then
  // vents through the feet with the arms thrown back by the rebound.
  voltRise: move(.13, key(24,19,[-33,93],[69,79],[50,95],[25,57],-9),
    key(4,-13,[119,22],[-27,88],[17,25],[-23,4],18), key(-12,-21,[166,3],[31,79],[4,5],[-12,9],20), volt,.54),
  voltSky: move(.09, key(2,0,[56,101],[56,101],[52,68],[77,97],11),
    key(-4,0,[159,4,16],[159,4,16],[34,64],[-22,14],25), key(-9,0,[174,7,32],[174,7,32],[-15,4],[17,49],14), volt,.49),
  voltDive: move(.14, key(23,0,[68,55],[68,55],[97,113],[97,113],-23),
    key(-12,0,[-61,6,31],[-61,6,31],[20,1,11],[20,1,11],-31), key(29,0,[9,81],[9,81],[67,63],[67,63],-17), volt,.6),

  // Kaze splits high off one planted foot. The other leg cuts the return
  // arc in the air. A bent back knee opens into a gliding heel strike.
  kazeRise: move(.09, key(24,29,[-57,17],[77,78],[93,115],[28,55],7),
    key(-35,12,[-54,7],[47,91],[118,2],[-4,15],16), key(-42,-22,[15,51],[111,12],[156,5],[14,23],-13), kaze,.53),
  kazeSky: move(.09, key(-16,-28,[55,61],[-48,23],[42,109],[102,96],18),
    key(-61,8,[14,62],[68,76],[-43,14],[148,4],-14), key(-48,28,[-67,9],[48,79],[126,14],[74,59],10), kaze,.62),
  kazeDive: move(.1, key(-21,-19,[81,54],[9,88],[123,75],[-15,33],-25),
    key(-22,9,[104,2],[-63,10],[38,0],[-35,61],-31), key(15,33,[48,64],[-74,9],[16,6],[13,102],-24), kaze,.5),

  // Grim heaves the horns through a rising arc. Both fists close over
  // the crown on the way up and swing as a single weight on the way down.
  grimRise: move(.16, key(47,0,[-47,16,28],[-47,16,28],[52,102],[40,84],-41),
    key(25,0,[-55,15,34],[-55,15,34],[33,44],[-22,6],28), key(-16,0,[52,27,41],[52,27,41],[9,11],[-18,6],38), grim,.56),
  grimSky: move(.13, key(33,7,[6,55,62],[6,55,62],[71,101],[58,83],-14),
    key(3,0,[147,10,24],[147,10,24],[24,48],[-24,21],26), key(-17,0,[166,7,-3],[166,7,-3],[-23,37],[-22,31],23), grim,.58),
  grimDive: move(.17, key(-11,0,[167,25],[167,25],[57,102],[57,102],-14),
    key(60,0,[53,2],[53,2],[-23,65],[-23,65],-36), key(45,0,[32,24,38],[32,24,38],[36,78],[36,78],-29), grim,.56),

  // Ace draws the elbow from the belt while holding the brim. The boot
  // flicks over the hat, then one spur drops out of a seated tuck.
  aceRise: move(.09, key(6,31,[-22,72],[76,96],[39,70],[-7,13],-15),
    key(-13,-17,[109,14],[86,87],[21,21],[-26,4],16), key(-24,-32,[138,4],[74,102],[-9,7],[32,54],25), ace,.5),
  aceSky: move(.1, key(11,18,[75,82],[-39,35],[79,103],[51,86],16),
    key(-46,-9,[75,95],[-58,13],[141,3],[6,73],9), key(-39,-32,[64,117],[43,37],[159,22],[48,94],-15), ace,.5),
  aceDive: move(.11, key(-13,34,[20,82],[79,98],[73,99],[107,105],-23),
    key(-19,-8,[-45,13],[76,100],[32,2],[104,81],-34), key(17,-28,[-17,49],[84,83],[6,12],[79,112],-18), ace,.49),

  // Blaze rakes up from all fours. The second paw overtakes the first
  // above the ears. A single extended claw leads the steep pounce.
  blazeRise: move(.1, key(44,31,[-5,38],[63,32],[56,102],[37,86],-18),
    key(19,-9,[136,6,-7],[-66,18],[39,49],[-39,8],20), key(-12,-39,[162,7,32],[69,22],[12,28],[-25,26],12), blaze,.57),
  blazeSky: move(.11, key(17,-24,[86,73],[32,71],[89,119],[8,64],18),
    key(-7,8,[104,8],[153,2],[91,105],[-34,27],20), key(-23,27,[166,3,28],[133,21,-9],[-6,43],[-16,16],10), blaze,.52),
  blazeDive: move(.12, key(8,34,[152,28],[53,56],[89,100],[57,103],-29),
    key(55,-7,[56,2],[-61,12,38],[-43,32],[-19,63],-25), key(48,-39,[23,16,19],[89,8],[18,89],[-43,41],-19), blaze,.51),

  // Nova opens an orbit with the far hand, reaches through it, then
  // points one foot below her while the other folds across the knee.
  novaRise: move(.13, key(12,-36,[137,21,38],[-14,59],[27,68],[44,92],3),
    key(-8,14,[-36,12,49],[115,7],[-12,4],[34,53],22), key(-16,39,[98,4,61],[169,2],[17,24],[-4,29],21), nova,.59),
  novaSky: move(.11, key(-8,27,[36,91],[91,23,62],[72,95],[13,42],9),
    key(-5,-10,[167,1],[-47,7,55],[-5,21],[83,114],27), key(6,-29,[188,4],[123,16,54],[28,47],[-21,26],12), nova,.55),
  novaDive: move(.13, key(-14,-18,[136,28],[45,89],[93,111],[56,91],-13),
    key(8,16,[173,4],[89,5,44],[1,1],[85,121],-36), key(-11,38,[132,9,48],[-13,6,68],[-8,4],[43,72],-21), nova,.63),

  // Shade hides the lead hand behind a knee, unwraps an elbow, then
  // cuts straight down in a narrow silhouette with the trailing leg folded.
  shadeRise: move(.08, key(39,-31,[-37,28],[22,107],[28,67],[79,102],-18),
    key(14,19,[-62,14],[118,28],[-22,4],[57,89],13), key(-15,42,[-22,44],[158,9],[-29,17],[21,33],21), shade,.52),
  shadeSky: move(.08, key(14,-9,[26,91],[56,98],[63,110],[46,85],15),
    key(1,-9,[142,26],[96,51],[82,116],[-34,8],22), key(-21,22,[154,2,28],[-21,39],[36,102],[12,57],12), shade,.54),
  shadeDive: move(.09, key(27,23,[46,97],[73,93],[97,118],[61,99],-25),
    key(19,-16,[-64,2],[151,7],[7,1],[-22,83],-42), key(32,-29,[-54,5],[99,8],[19,28],[97,116],-19), shade,.53),

  // Titan braces low, then extends a piston all the way past the shoulder.
  // In flight the other fist leads. Both heavy soles drop in parallel.
  titanRise: move(.18, key(29,13,[-21,63,22],[72,57],[38,86],[45,89],-23),
    key(6,-11,[124,6],[22,42,34],[19,29],[-19,7],18), key(-6,-18,[167,0],[-15,16,42],[15,16],[-14,3],23), titan,.55),
  titanSky: move(.17, key(16,-18,[34,65],[17,97],[47,91],[67,98],-4),
    key(0,8,[-16,8,42],[163,1],[34,57],[-13,6],26), key(-14,18,[19,36],[175,1],[18,39],[-29,14],16), titan,.49),
  titanDive: move(.17, key(12,0,[37,51,52],[37,51,52],[104,123],[104,123],-21),
    key(6,0,[124,6,57],[124,6,57],[5,1,21],[5,1,21],-35), key(27,0,[62,39,38],[62,39,38],[29,46],[29,46],-18), titan,.61),

  // Comet raises the knee with the leading fist. The silhouette lengthens
  // on ascent and tips headlong as the back arm catches up on the dive.
  cometRise: move(.11, key(28,21,[-16,68],[34,97],[59,107],[21,53],-13),
    key(11,-8,[133,3],[-73,9],[98,105],[-16,6],20), key(-15,-17,[154,1],[-31,28],[125,89],[-23,4],21), comet,.57),
  cometSky: move(.10, key(20,19,[50,86],[76,51],[71,109],[51,78],13),
    key(9,-7,[168,2],[-56,5],[-28,4],[61,87],20), key(-7,-18,[174,0],[-43,8],[-17,8],[6,34],26), comet,.53),
  cometDive: move(.14, key(-17,19,[99,63],[24,89],[83,101],[49,87],-12),
    key(68,-4,[69,1],[-67,4],[-54,8],[-47,27],-34), key(50,12,[52,4],[54,5],[13,66],[-37,42],-21), comet,.61),

  // Rex snaps the jaws skyward, then tucks the tail and bicycles his
  // feet over the opponent, stamping through with the trailing foot.
  rexRise: move(.15, key(44,8,[7,58],[15,39],[47,89],[26,76],-24),
    key(13,-3,[37,54],[12,67],[29,39],[-18,12],39), key(-17,0,[69,41],[43,51],[12,16],[-9,7],52), rex,.55),
  rexSky: move(.13, key(29,-16,[51,63],[17,78],[91,103],[57,86],-19),
    key(-11,4,[61,39],[37,54],[77,109],[-24,37],56), key(-21,11,[22,69],[15,61],[14,47],[33,81],34), rex,.49),
  rexDive: move(.14, key(-7,-12,[71,49],[37,74],[89,103],[93,91],-23),
    key(-17,12,[23,55],[4,39],[73,92],[26,2],-38), key(31,0,[46,53],[61,18],[8,14],[41,54],-33), rex,.51),

  // Frost scoops with both palms. A wide overhead clap narrows to a
  // point. Both mitts hit the ground and spread apart on the landing.
  frostRise: move(.16, key(34,0,[-26,21,39],[-26,21,39],[54,98],[47,91],-19),
    key(5,0,[111,9,21],[111,9,21],[32,46],[23,38],21), key(-16,0,[148,4,44],[148,4,44],[17,25],[12,18],23), frost,.61),
  frostSky: move(.15, key(17,0,[74,12,75],[74,12,75],[43,83],[68,97],11),
    key(-5,0,[142,9,17],[142,9,17],[56,72],[23,63],18), key(-14,0,[154,6,-8],[154,6,-8],[-12,23],[-8,21],28), frost,.51),
  frostDive: move(.15, key(5,0,[143,15,42],[143,15,42],[83,111],[83,111],-18),
    key(47,0,[48,1,13],[48,1,13],[-34,37],[-27,53],-31), key(33,0,[61,16,58],[61,16,58],[38,73],[37,74],-23), frost,.58),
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
  voltRise: [11, -6, -12, 4], voltSky: [13, -3, -8, 6], voltDive: [-12, 5, 14, -7],
  kazeRise: [12, -13, -17, 9], kazeSky: [-6, -24, -14, 13], kazeDive: [9, 4, 18, -8],
  grimRise: [14, 7, -14, 8], grimSky: [16, -7, -13, 6], grimDive: [-9, 19, 22, -7],
  aceRise: [7, -5, -9, 3], aceSky: [9, -21, -16, 7], aceDive: [-5, 6, 12, -4],
  blazeRise: [16, 6, -12, 9], blazeSky: [13, -7, -16, 4], blazeDive: [-7, 21, 17, -11],
  novaRise: [6, -4, -13, 5], novaSky: [-9, -2, 7, -6], novaDive: [-12, 3, -7, 5],
  shadeRise: [16, 4, -14, 8], shadeSky: [12, -7, -10, 4], shadeDive: [11, 6, 18, -8],
  titanRise: [13, -4, -6, 5], titanSky: [16, -8, -14, 5], titanDive: [-12, 2, 15, -6],
  cometRise: [16, 3, -9, 6], cometSky: [12, -5, -8, 4], cometDive: [-11, 23, 17, -9],
  rexRise: [14, 1, -9, 8], rexSky: [13, -12, -16, 7], rexDive: [9, 2, 17, -5],
  frostRise: [12, -6, -14, 9], frostSky: [13, -9, -17, 8], frostDive: [-9, 18, 11, -7],
};
