"""Render the original character scores with uv run --with numpy --with scipy scripts/intro-score.py [id ...]."""
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

RATE = 44100
BAR = 2.5  # Two bars per story panel. The title lands at the start of bar five.
OUT = Path(__file__).resolve().parents[1] / "public/music/intros"

# Tonic, pulses per bar, featured instrument, answering voice, rhythm section,
# six bass notes (relative to tonic), and two phrases in semitones. Dots hold.
SCORES = {
    "rustyPistol": (50, 6, "whistle", "twang", "gallop", [0,5,7,5,0,0],
                    "4 . 2 0 . 4 7 . 12 9 . 7", "2 4 7 11 . . 9 7 . 4 2 ."),
    "practiceSword": (60, 4, "wood", "silk", "march", [0,5,4,7,0,0],
                      "0 2 4 . 7 4 2 .", "4 7 . 11 12 . 14 11"),
    "laserRifle": (55, 6, "pulse", "glass", "drive", [0,7,-2,5,0,0],
                   "12 7 3 . 12 10 7 . 14 12 10 .", "7 12 15 17 . . 14 10 . 7 . 5"),
    "rocketLauncher": (48, 5, "horn", "reed", "drive", [0,-3,5,7,0,0],
                       "7 . 4 7 . 12 14 . 16 .", "9 11 12 . . 14 16 19 14 ."),
    "energyKatana": (57, 3, "silk", "choir", "march", [0,-5,3,1,0,0],
                     "0 1 7 . 8 7", "12 . 13 12 8 1"),
    "thunderHammer": (43, 4, "iron", "horn", "march", [0,-2,3,-4,0,0],
                      "12 . . 10 7 . 3 5", "15 . 14 10 8 7 . 3"),
    "stickyBomb": (58, 5, "wood", "spark", "gallop", [0,2,5,7,0,0],
                   "0 . 4 7 4 . 7 12 11 .", "2 . 5 9 7 . 4 2 . 7"),
    "mineLayer": (47, 4, "spark", "iron", "wood", [0,3,-2,-5,0,0],
                  "0 7 3 7 0 7 5 10", "10 . 7 3 5 . 2 5"),
    "lightningStaff": (54, 6, "glass", "pulse", "drive", [0,2,-3,7,0,0],
                       "12 11 7 4 2 . 7 9 12 14 . 16", "9 7 4 . 12 11 7 4 . 14 11 ."),
    "freezeWand": (59, 4, "box", "choir", "waltz", [0,5,-3,7,0,0],
                   "7 . 4 2 0 4 7 .", "12 . 11 9 7 9 14 ."),
    "fireWave": (52, 6, "growl", "twang", "gallop", [0,3,-4,-2,0,0],
                 "0 . 3 7 12 10 7 . 5 3 . 5", "8 12 . 15 . 12 14 10 7 5 . 3"),
    "blackHoleOrb": (48, 3, "choir", "iron", "wood", [0,-1,-5,1,0,0],
                     "12 . 8 7 6 .", "5 7 8 13 . 12"),
    "magmaCannon": (45, 6, "iron", "wood", "drive", [0,3,5,3,0,0],
                    "0 . 7 3 . 5 7 10 7 5 . 3", "12 . 10 12 . 15 10 7 5 3 . 7"),
    "frostSaber": (55, 3, "glass", "reed", "wood", [0,-3,5,7,0,0],
                   "12 . 11 7 4 7", "9 14 . 16 14 11"),
    "volt": (52, 5, "pulse", "spark", "drive", [0,-5,-2,3,0,0],
             "0 . 7 12 . 10 7 . 3 5", "7 10 12 . 15 14 . 10 7 ."),
    "kaze": (57, 4, "reed", "silk", "wood", [0,-5,2,-5,0,0],
             "12 . 14 16 19 . 16 14", "9 12 14 . 19 21 . 19"),
    "grim": (46, 3, "horn", "iron", "march", [0,-2,-5,-7,0,0],
             "0 . . 3 5 7", "10 . 8 7 . 3"),
    "ace": (55, 6, "twang", "whistle", "gallop", [0,-5,-3,2,0,0],
            "7 . 9 10 . 9 7 . . 3 5 7", "12 . . 15 . 12 10 9 7 . . 5"),
    "blaze": (50, 4, "growl", "horn", "drive", [0,-4,3,-2,0,0],
              "0 . 0 3 7 . . 5", "8 . 10 12 . 15 14 10"),
    "nova": (58, 3, "glass", "choir", "waltz", [0,4,5,7,0,0],
             "4 7 14 . 12 .", "9 12 16 19 . 14"),
    "shade": (54, 4, "silk", "reed", "wood", [0,-7,1,-5,0,0],
              "12 . 7 8 . . 7 1", "13 12 . 8 7 . 5 ."),
    "titan": (45, 5, "iron", "growl", "march", [0,0,-2,-5,0,0],
              "0 . 0 . . 7 6 5 . 3", "10 . . 7 3 5 . 6 7 ."),
    "comet": (53, 4, "horn", "pulse", "gallop", [0,5,9,7,0,0],
              "0 7 12 . . 11 9 7", "9 . 12 14 16 . 19 ."),
    "rex": (51, 6, "wood", "horn", "wood", [0,3,5,-2,0,0],
            "0 3 . 7 10 . 7 . 3 5 . 3", "12 . 10 7 . 5 3 5 7 . . 10"),
    "frost": (56, 3, "choir", "glass", "waltz", [0,-3,5,2,0,0],
              "7 . . 11 12 .", "16 . 14 . 9 11"),
    "zapDrone": (59, 5, "spark", "pulse", "drive", [0,5,7,-3,0,0],
                 "4 7 . 4 12 11 7 . 2 .", "7 . 9 7 4 . 14 12 11 9"),
    "miniDragon": (55, 4, "reed", "wood", "march", [0,7,5,2,0,0],
                   "0 4 7 4 9 . 7 .", "12 11 12 . 16 . 14 7"),
    "ghostBuddy": (60, 3, "box", "whistle", "waltz", [0,-4,5,7,0,0],
                   "12 . 7 3 2 .", "8 . 7 5 11 ."),
}
MAJOR = {"rustyPistol", "practiceSword", "rocketLauncher", "stickyBomb", "lightningStaff", "freezeWand", "frostSaber",
         "kaze", "nova", "comet", "frost", "zapDrone", "miniDragon"}
TAU = 2 * np.pi


def render(name):
    key, beats, lead, reply, drums, roots, call, answer = SCORES[name]
    rng = np.random.default_rng(key * 103 + beats)
    mix = np.zeros((int(RATE * 16), 2))
    beat = BAR / beats

    def place(at, wave, amp, pan=0):
        start = round(at * RATE)
        out = mix[start:start + len(wave)]
        out += wave[:len(out), None] * amp * np.sqrt([1 - pan, 1 + pan])

    def note(at, n, length, voice, amp, pan=0):
        freq = 440 * 2 ** ((key + n - 69) / 12)
        release = .48 if voice in ("strings", "choir", "glass", "box") else .15
        t = np.arange(int((length + release) * RATE)) / RATE
        x = TAU * freq * t
        attack = .009
        if voice == "bass":
            y = np.sin(x) + .29 * np.sin(2*x) + .19 * np.sin(3*x)
        elif voice in ("strings", "choir", "horn", "growl"):
            attack = {"strings": .31, "choir": .18, "horn": .065, "growl": .025}[voice]
            swell = 1 - np.exp(-t / attack)
            x += .14 * np.sin(31*t) * swell
            y = (np.sin(x * .995) + np.sin(x * 1.005)) * .35 + .62 * np.sin(x)
            y += (.15 + .23*swell) * np.sin(2*x) + .16*np.sin(3*x)
            if voice == "choir":
                y += .22*np.sin(4*x) + .12*np.sin(6*x)
            if voice in ("horn", "growl"):
                y = np.tanh((1.5 if voice == "horn" else 3.4) * (y + .24*np.sin(5*x)))
        elif voice in ("reed", "whistle"):
            attack = .045
            x += .19*np.sin(t*33) - .55*(1-np.exp(-t*32))
            y = np.sin(x) + (.31 if voice == "reed" else .06)*np.sin(2*x) + .1*np.sin(3*x)
            y += rng.normal(0, .028, len(t))*np.exp(-4*t)
        elif voice in ("pulse", "spark"):
            y = np.sin(x + 1.6*np.sin((2 if voice == "pulse" else 3)*x)*np.exp(-13*t))
            y += .28*np.sin(x*2.01) + .16*np.sin(x*3)
            y *= .54 + .46*np.exp(-5*t)
        else:
            mod, index, decay = {
                "silk": (2.01, 2.7, 3.8), "twang": (1.002, 3.4, 2.4), "iron": (2.72, 2.1, 3),
                "glass": (3.99, .72, 1.7), "box": (5.18, .86, 2.7), "wood": (3.01, 1.4, 6),
            }[voice]
            attack = .002
            if voice in ("twang", "silk"):
                x += 1.9*(1-np.exp(-24*t)) + .17*np.sin(32*t)
            y = np.sin(x + index*np.exp(-6*t)*np.sin(x*mod)) + .24*np.sin(2.004*x)
            y *= np.exp(-decay*t)
        env = np.minimum(1, t/attack) * np.clip((length+release-t)/release, 0, 1)**2
        place(at, y*env, amp, pan)

    def hit(at, hz, amp, pan=0, hiss=0):
        t = np.arange(int(RATE * .86))/RATE
        y = np.sin(TAU*(hz*t + 2.6*(1-np.exp(-38*t)))) * np.exp(-t*8)
        y += rng.normal(0, .11+hiss, len(t))*np.exp(-t*(65 if not hiss else 20))
        place(at, y*np.minimum(1,t*680), amp, pan)

    for bar, root in enumerate(roots):
        start = bar*BAR
        third = 4 if (root in (0, 5, 7)) == (name in MAJOR) else 3
        chord = [root, root+7, root+12+third, root+19]
        for i, n in enumerate(chord):
            note(start, n, BAR, "strings", (.065 if bar < 2 else .095), (-1)**i*.53)
        note(start, root-12, BAR*.94, "bass", .26 if bar < 2 else .36)
        if bar >= 1:
            for j in range(2*beats):
                n = chord[[0, 1, 2, 3, 2, 1][j % 6]]
                if drums == "drive" or j % 2 == 0 or bar == 3:
                    note(start+j*beat/2, n, beat*.44, "glass" if drums == "waltz" else "silk",
                         (.075 if bar == 1 else .14)*(1-.08*j if bar == 5 else 1), (-1)**(j//2)*.48)
        if bar < 5:
            phrase = (call if bar in (0, 2, 4) else answer).split()
            for j, pitch in enumerate(phrase):
                if pitch == ".":
                    continue
                dur = next((k for k in range(j+1,len(phrase)) if phrase[k] != "."), len(phrase))-j
                at = start+j*beat/2
                n = int(pitch)
                note(at, n, dur*beat*.46, reply if bar == 2 else lead, .4, -.1)
                if bar >= 3:
                    note(at, n-12 if n >= 7 else n+12, dur*beat*.41, reply, .18, .23)
        else:
            for i, n in enumerate([0, 7, 12, 24]):
                note(start+i*.078, n, 1.65, reply if i%2 else lead, .25, (i-1)*.18)
        hit(start, 49, .38 if bar < 2 else .67)
        if 1 <= bar <= 4:
            for j in range(1, beats):
                at = start+j*beat
                if drums == "wood":
                    hit(at+beat*.5, 145 if j%2 else 97, .32, (-1)**j*.42)
                elif drums == "gallop":
                    hit(at-beat*.28, 120, .21, .3)
                    hit(at, 76, .33)
                elif drums == "waltz":
                    note(at, chord[2], beat*.6, "box", .14, .36)
                else:
                    hit(at, 153 if j%2 else 54, .44, 0, .45 if j%2 else 0)
                    if drums == "drive":
                        hit(at+beat*.5, 315, .13, -.42, .56)
        if bar in (1, 3):
            t = np.arange(int(RATE*1.48))/RATE
            air = sosfilt(butter(2, [.018,.28], btype="bandpass", output="sos"), rng.normal(size=len(t)))
            place(start+BAR-1.48, air*(t/1.48)**3, .17)
            place(start+BAR, air*np.exp(-4*t), .21)
            for j in range(4):
                hit(start+BAR-beat*(1-j/4), 85-j*6, .17+.06*j, (j-2)*.25)
    # A short stereo room and a tempo-locked cross echo. Ring out before the menu comes back.
    delay = round(beat*.75*RATE)
    mix[delay:] += mix[:-delay, ::-1] * .16
    for side in range(2):
        t = np.arange(int(RATE*1.9))/RATE
        ir = rng.normal(size=len(t))*np.exp(-t*3.6)*np.minimum(1,t*23)
        ir /= np.linalg.norm(ir)
        mix[:,side] += .26*fftconvolve(mix[:,side], ir)[:len(mix)]
    mix = sosfilt(butter(2, [33, 15100], btype="bandpass", fs=RATE, output="sos"), mix, axis=0)
    mix *= np.clip((len(mix)-np.arange(len(mix)))/(RATE*1.42),0,1)[:,None]
    mix = .84*np.tanh(mix*.23/np.sqrt(np.mean(mix**2)))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2",
                    "-i", "-", "-b:a", "144k", str(OUT / (name+".mp3"))], input=mix.astype("<f4").tobytes(), check=True)
    print(name, round(20*np.log10(np.sqrt(np.mean(mix**2))), 1), "dB RMS", flush=True)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for character in sys.argv[1:] or SCORES:
        render(character)
