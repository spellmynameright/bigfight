"""Through-composed music for the bridge duel and the balloon rescue.

Beats are scored against the action. All instruments, ambience and foley are
synthesized here so a fresh render needs no sample packs or network access.
"""
import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

TAU = np.pi * 2


class Stage:
    def __init__(self, rate, seconds, bpm):
        self.rate = rate
        self.rng = np.random.default_rng(bpm)
        self.beat = 60 / bpm
        self.dry = np.zeros((rate * seconds, 2))
        self.room = np.zeros_like(self.dry)

    def clock(self, seconds):
        return np.arange(round(self.rate * seconds)) / self.rate

    def place(self, at, wave, gain, pan, send):
        start = round(at * self.beat * self.rate)
        end = min(start + len(wave), len(self.dry))
        if start >= end:
            return
        stereo = wave[:end-start, None] * gain * np.sqrt([1-pan, 1+pan])
        self.dry[start:end] += stereo
        self.room[start:end] += stereo * send

    def noise(self, t, low, high):
        sos = butter(2, [low, high], btype='bandpass', fs=self.rate, output='sos')
        wave = sosfilt(sos, self.rng.normal(size=len(t)))
        return wave / np.std(wave)

    def pick(self, at, note, gain, pan=0, ring=1.1, bell=False):
        t = self.clock(ring)
        f = 440 * 2 ** ((note-69)/12)
        # A plucked string sharpens under the pick, then relaxes. The point
        # of contact determines which harmonics survive the initial scrape.
        p = TAU * f * (t + .00036 * (1-np.exp(-62*t)))
        wave = np.zeros_like(t)
        modes = [1, 2.01, 3.97, 5.42, 6.93] if bell else range(1, 14)
        for k in modes:
            if f*k > 15000:
                break
            amp = np.sin(k*.58)/k if not bell else 1/k**1.38
            wave += amp * np.sin(p*k*(1+.000034*k*k)) * np.exp(-t*(2.8+.21*k*k)/ring)
        wave += self.noise(t, 1200, 6400) * np.exp(-190*t) * .1
        wave *= np.minimum(1, t*430) * np.clip((ring-t)*20, 0, 1)
        self.place(at, wave, gain, pan, .4 if bell else .22)

    def line(self, at, note, beats, gain, pan=0, voice='strings'):
        length = beats*self.beat
        t = self.clock(length+.16)
        f = 440 * 2 ** ((note-69)/12)
        attack = min(length*.37, .18 if voice == 'strings' else .055)
        env = (1-np.exp(-t/attack*2)) * np.clip((length+.16-t)/.18, 0, 1)**2
        env *= .78 + .22*np.sin(np.pi*np.minimum(1, t/length))
        if voice == 'bass':
            phase = TAU*f*(t+.0013*(1-np.exp(-t*64)))
            wave = np.tanh(1.46*np.sin(phase)+.48*np.sin(2*phase)+.23*np.sin(3*phase))
            self.place(at, wave*env, gain, pan, .035)
            return
        for cents in (-7, 0, 7):
            wobble = self.rng.uniform(4.65, 5.35)
            vibrato = .00015*np.sin(TAU*t*wobble)*np.minimum(t*3, 1)
            pitch = t + vibrato - .00094*(1-np.exp(-t*41))
            phase = TAU*f*2**(cents/1200)*pitch + self.rng.uniform(-.6, .6)
            if voice == 'flute':
                wave = np.sin(phase) + .18*np.sin(phase*2) + .12*np.sin(phase*3)
                wave += .033*self.noise(t, 900, 4700)
            elif voice == 'horn':
                wave = np.sin(phase + .69*env*np.sin(phase))
                wave += .24*env*np.sin(3*phase) + .15*env**2*np.sin(4*phase)
            else:
                wave = sum(np.sin(h*phase)/h**1.18 for h in range(1, 12))
                wave += .055*self.noise(t, 1200, 5600)
            self.place(at, wave*env, gain*.46, pan + cents*.05, .28)

    def drum(self, at, gain, pitch=56, pan=0):
        t = self.clock(.99)
        p = TAU*pitch*(t+.011*(1-np.exp(-130*t))+.012*(1-np.exp(-14*t)))
        skin = sum(a*np.sin(k*p)*np.exp(-d*t) for k, a, d in
                   [(1, 1, 5.3), (1.58, .58, 8), (2.14, .36, 11), (3.06, .27, 17), (4.8, .21, 22)])
        skin += self.noise(t, 230, 3800)*(.42*np.exp(-t*101)+.13*np.exp(-t*19))
        self.place(at, np.tanh(skin*1.7)*np.minimum(1,t*640), gain, pan, .2)

    def rush(self, at, beats, low, high, gain, pan=0, peak=.65):
        t = self.clock(beats*self.beat)
        p = t / (beats*self.beat)
        env = np.minimum(p/peak, (1-p)/(1-peak))
        self.place(at, self.noise(t, low, high)*env**1.4, gain, pan, .25)

    def finish(self):
        # Independent diffuse tails and cross reflections, no bass in the room return.
        for i in (0, 1):
            t = self.clock(2.45)
            ir = self.noise(t, 155, 5900)*np.exp(-3.2*t)*np.minimum(t*18, 1)
            ir /= np.linalg.norm(ir)
            self.dry[:,i] += fftconvolve(self.room[:,i], ir)[:len(self.dry)]
            delay = round(self.rate*(.17+.047*i))
            self.dry[delay:,i] += self.room[:-delay,1-i]*.39
        mix = sosfilt(butter(2, 33, btype='highpass', fs=self.rate, output='sos'), self.dry, axis=0)
        mix *= np.clip((len(mix)-np.arange(len(mix)))/(self.rate*1.14), 0, 1)[:,None]
        return .83*np.tanh(mix*.236/np.sqrt(np.mean(mix**2)))


def shrine(rate):
    s = Stage(rate, 21, 144)
    # D minor. A five-note call in the empty shrine, answered in harmonics.
    for at, note, gain in [(0, 50, .75), (.13, 57, .51), (.21, 62, .46),
                           (1.5, 69, .71), (2.25, 72, .32), (2.5, 74, .67),
                           (4, 77, .69), (4.75, 76, .25), (5, 72, .43), (6, 69, .62),
                           (7.5, 65, .33), (8, 64, .72), (9.5, 69, .55), (10, 70, .5)]:
        s.pick(at, note, gain, -.29, 1.65)
    s.rush(0, 9, 280, 1450, .038, .48)
    s.drum(0, .72)
    s.drum(4.5, .61, 76, -.23)
    s.drum(8, .77)
    s.rush(8.1, 3.79, 440, 7500, .118, .1, .91)
    for i, note in enumerate([50, 57, 64, 65, 69, 76]):
        s.pick(10+i*.25, note, .28+i*.05, .5-i*.16, .45)
    for at, chord in [(0,[38,57,64]), (4,[34,53,62]), (8,[33,52,61]),
                      (12,[38,53,57]), (16,[34,53,62]), (20,[36,55,64]),
                      (24,[34,50,57]), (28,[36,52,55]), (32,[33,52,61]),
                      (36,[38,53,57]), (40,[34,53,62]), (44,[38,53,57,62])]:
        for i, note in enumerate(chord):
            s.line(at, note, 3.56 if at != 44 else 4.21, .13 if i else .22, -.47+.32*i)
    # The same two three-beat phrases accompany the two approaches. Leave
    # space after the last downbeat for the captain's flight across the moon.
    for at in [12, 36]:
        for offset, note in [(0,38), (1.5,38), (3,38), (4,34), (5.5,34), (6,36), (7.5,36), (8,38)]:
            s.line(at+offset, note-12, .88 if offset < 8 else 2.3, .45, voice='bass')
            s.drum(at+offset, .73 if offset % 1 else .94, 53)
        for i in range(36):
            s.rush(at+i*.25, .18, 5900, 12700, [.082,.022,.047,.033][i%4], (-1)**i*.36, .08)
        for i in [1,2,3,6,7,8]:
            s.rush(at+i-.38, .49, 360, 5100, .14, -.39 if i<4 else .39, .76)
            s.drum(at+i, .8, 94 if i%3 else 63, -.23 if i<4 else .23)
            s.rush(at+i, .52, 790, 8700, .26, peak=.043)
        for i, note in enumerate([74,72,69,65,69,72,70,65,67,69,72,76,77,76,72,69,74]):
            s.pick(at+i*.5, note, .63 if i%2 == 0 else .31, .27, .84)
        for i in [0, 3, 6, 8]:
            s.line(at+i, 50 if i != 6 else 48, .58 if i != 8 else 1.8, .4, -.22, 'horn')
    s.rush(19.99, 2.4, 2600, 12600, .12, peak=.025)
    s.pick(20, 86, .32, .48, 2.44, True)
    # The guide vanishes. The rhythm drops out, and the lanterns answer.
    for at, note, beats in [(24,69,1.2),(25.5,72,.4),(26,74,2.1),(28.5,76,.44),(29,72,1.9),(31,69,.7),(32,64,2)]:
        s.line(at, note, beats, .19, .21, 'flute')
        s.pick(at, note-12, .45, -.31, 1.27)
    for i, note in enumerate([74,77,81,84,86,88,89,93]):
        s.pick(25.4+i*.61, note, .2, (-1)**i*.47, 1.72, True)
    for i in range(8):
        s.drum(32+i*.44, .21+.065*i, 68+i*3, -.38+i*.08)
    s.rush(32, 4.2, 660, 7800, .17, peak=.94)
    for at, note in [(36,74),(37.5,77),(38,81),(40,82),(42,79),(44,74)]:
        s.line(at, note, 1.33 if at < 44 else 3.7, .18, .16, 'flute')
    s.pick(44.1, 86, .41, -.38, 2.54, True)
    return s.finish()


def first_flight(rate):
    s = Stage(rate, 16, 144)
    # A three-beat lilt. The little call from the shell becomes the horn
    # melody when the balloon breaks through the clouds.
    for i, note in enumerate([74,79,81,83,86,91]):
        s.pick(i*.5, note, .27+i*.04, -.44+i*.13, 1.28, True)
    for i, gain in enumerate([.22,.095,.29,.43,.12]):
        s.rush([.72,.81,1.74,2.22,2.36][i], .24, 830, 6900, gain, .14, .06)
    s.rush(.01, 12, 250, 930, .09, -.3)
    s.rush(5.5, 6.3, 410, 3800, .17, .32, .66)
    s.drum(2.4, .73, 77)
    s.drum(5.65, .93, 56)
    # Downward string figures in the rain. Hold out the third until the fire catches.
    chords = [[40,55,59,66], [36,52,55,62], [33,48,55,64], [35,50,54,62],
              [38,50,57,64], [38,54,60,69], [31,50,59,67], [36,52,55,64],
              [31,50,59,66], [40,55,59,67], [36,52,55,64], [31,50,59,67]]
    for bar, chord in enumerate(chords):
        at = bar*3
        for i, note in enumerate(chord):
            s.line(at, note, 2.94 if bar != 11 else 3.6, (.2 if i else .29)*(.58 if bar < 2 else 1), -.46+i*.28)
        order = [3,2,1,2,1,0] if 2 <= bar <= 4 else [0,1,2,3,2,1]
        for i, index in enumerate(order):
            s.pick(at+i*.5, chord[index]+12, .34 if i%3 else .51, -.34+i*.11, .73)
        if 2 <= bar <= 10:
            s.drum(at, .54 if bar < 6 else .82, 61)
            s.drum(at+2.51, .35, 117, .24)
            s.rush(at+1, .4, 2600, 11700, .076, .46, .06)
            s.rush(at+2, .31, 2400, 12500, .081, -.46, .06)
    for at, note, beats in [(3,83,.72),(4,81,.55),(4.5,79,1.27),(6,76,1.5),(7.5,72,.45),
                            (8,69,.8),(9,71,1.85),(11,66,.64),(12,69,.71)]:
        s.line(at, note, beats, .23, -.19, 'flute')
    # Breath, then a rolling ignition with a low body under the hiss.
    s.rush(11.6, 1.31, 820, 3600, .17, -.44, .84)
    s.drum(13, .84, 53)
    s.rush(12.88, 4.2, 55, 398, .39, .13, .27)
    for i in range(13):
        s.rush(13+i*.24, .76, 460, 3200, .075+i%3*.023, -.4+i*.065, .21)
    for i, note in enumerate([62,66,69,72,74,78,81,84]):
        s.pick(16+i*.25, note, .33, -.43+i*.12, .96)
    for at in (18,24,33):
        s.rush(at, 2.53, 3100, 13500, .145, .05, .025)
        s.drum(at, .85, 55)
    for at, note, beats in [(18,71,1.4),(19.5,74,.45),(20,79,1),(21,76,1.9),(23,74,.76),
                            (24,79,1.42),(25.5,81,.46),(26,83,1.1),(27,86,2.1),(29,83,.81),
                            (30,84,1.38),(31.5,83,.5),(32,81,.82),(33,79,3.4)]:
        s.line(at, note-12, beats, .36, -.18, 'horn')
        s.line(at, note, beats, .17, .31, 'flute')
        s.pick(at, note+12, .16, .24, 1.18, True)
    return s.finish()


SCENES = {'shade': shrine, 'miniDragon': first_flight}
