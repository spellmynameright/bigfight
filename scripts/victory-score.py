"""Render with uv run --with numpy --with scipy scripts/victory-score.py [boss ...]."""
import subprocess
import sys
from pathlib import Path

import numpy as np

from story_scores import Stage, snare, whistle

# Four beats in three seconds. Each call from the soloist gets an answer
# from another instrument, then they get to finish the phrase together.
# The last movement quotes the six earlier calls in the same key.
PARTS = {
    # key, voice, question, answer, turnaround, bass path in scale degrees
    'skeletonKing': (50, 'horn', [0, 0, 2, 4], [2, 4, 5, 7], [7, 4, 5, 2], [0, 3, 5, 4]),
    'giantGhost': (53, 'flute', [7, 6, 4, 2], [2, 1, 4, 0], [5, 4, 6, 7], [5, 3, 0, 4]),
    'giantEagle': (55, 'flute', [0, 1, 4, 5], [7, 8, 9, 11], [10, 9, 6, 4], [0, 5, 3, 4]),
    'lavaGolem': (48, 'horn', [0, 4, 3, 2], [0, 4, 7, 9], [4, 3, 1, 2], [5, 1, 3, 4]),
    'galeCrab': (52, 'whistle', [4, 2, 3, 1], [1, 2, 4, 7], [8, 6, 4, 2], [3, 0, 1, 4]),
    'bellBloom': (57, 'strings', [7, 4, 7, 2], [4, 7, 4, 9], [7, 6, 5, 4], [5, 2, 3, 4]),
    'orbitOwl': (51, 'strings', [7, 3, 2, 1], [0, 4, 7, 11], [8, 6, 7, 9], [0, 3, 1, 4]),
}


def score(name):
    base, voice, call, answer, bridge, bass = PARTS[name]
    finale = name == 'orbitOwl'
    bars = 19 if finale else 16
    s = Stage(44100, bars * 3, 80)

    def solo(at, notes, instrument, volume, pan, rhythm=(0, .75, 1.5, 2.5)):
        for i, (d, offset) in enumerate(zip(notes, rhythm)):
            pitch = degree(d) + 12
            duration = (rhythm[i+1] if i < 3 else 3.95) - offset
            if instrument in ('pluck', 'bells'):
                s.pick(at+offset, pitch, volume, pan, 1.45, instrument == 'bells')
            elif instrument == 'whistle':
                whistle(s, at+offset, pitch, duration*.84, volume*.39)
            else:
                s.line(at+offset, pitch, duration*.94, volume*.38, pan, instrument)

    for bar in range(bars):
        t = bar * 4
        # The raised third arrives only as the friends begin to work together.
        scale = (0, 2, 3, 5, 7, 8, 10) if bar < 7 else (0, 2, 4, 5, 7, 9, 11)

        def degree(d):
            return base + scale[d % 7] + 12 * (d // 7)

        last = bar == bars-1
        root = 0 if last else 4 if bar == bars-2 else bass[bar % 4]
        soft = bar in (2, 3, 4, 9)
        chord = [degree(root+j) for j in (0, 2, 4)]
        if bar != 9:
            s.line(t, chord[0]-12, 3.5 if soft else 2.4, .25, voice='bass')
            for i, note in enumerate(chord):
                s.line(t+.035*i, note, 3.66, .061 if soft else .087, (i-1)*.42)
        if last:
            for j, n in enumerate((0, 4, 7, 9, 11, 14)):
                s.pick(t+.106*j, degree(n), .51, -.35+.14*j, 2.33, j >= 3)
            s.line(t, base+12, 2.3, .22, voice='horn')
            continue
        if bar in (6, 10, bars-2):
            s.rush(t+1, 3.3, 400, 5600, .072, -.3, .85)
        if bar in (0, 7, 11, bars-2):
            s.drum(t, .46, 64)
        if 7 <= bar < bars-1 and not soft:
            for j, index in enumerate((0, 2, 1, 2, 0, 1)):
                s.pick(t+(0, .5, 1.5, 2, 2.75, 3.5)[j], chord[index], .26, (-1)**j*.38, .83)
            if name in ('galeCrab', 'skeletonKing', 'lavaGolem'):
                s.drum(t+2, .23, 72)
                if name != 'skeletonKing' or bar != 11:
                    snare(s, t+3, .14)
        if finale and 9 <= bar < 15:
            _, timbre, phrase, *_ = list(PARTS.values())[bar-9]
            solo(t, phrase, timbre, .69, (-1)**bar*.25)
        elif bar in (0, 4, 7, 10, 12):
            solo(t, call, 'pluck' if bar < 7 else voice, .68, -.28)
        elif bar in (1, 5, 8, 11, 13):
            solo(t, answer, 'bells' if bar < 7 or name == 'bellBloom' else 'flute',
                 .53, .28, (0, 1.5, 2, 2.75))
        elif bar in (2, 6, bars-2):
            solo(t, bridge, voice, .47, -.12, (0, .5, 1, 2))
        elif bar >= 14:
            solo(t, answer, 'horn', .63, .17)
            solo(t, [v+7 for v in call], 'bells', .43, -.28)
        else:
            s.pick(t+.5, chord[1]+12, .43, -.35, 2.15, True)
            s.pick(t+1.5, chord[0]+12, .39, .35, 1.8, True)
    mix = s.finish()
    if name == 'bellBloom':
        # Leave the space after Mum's second note to the bud.
        t = np.arange(len(mix)) / s.rate
        mix *= np.interp(t, [30, 30.8, 33.3, 34.2], [1, 0, 0, 1])[:, None]
    return mix


if __name__ == '__main__':
    folder = Path(__file__).resolve().parents[1] / 'public/music/intros'
    for boss in sys.argv[1:] or PARTS:
        mix = score(boss)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', '44100',
                        '-ac', '2', '-i', '-', '-b:a', '144k', str(folder/(boss+'.mp3'))],
                       input=mix.astype('<f4').tobytes(), check=True)
        print(boss, len(mix)/44100, flush=True)
