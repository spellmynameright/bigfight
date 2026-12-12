"""Through-composed music for the Origins stories.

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



def guitar(s, at, note, beats, gain, pan, heavy=False):
    """A bent bridge pickup and spring echo, or a muted, overdriven fifth."""
    t = s.clock(beats*s.beat + .09)
    f = 440 * 2**((note-69)/12)
    bend = .0014 if heavy else -.0048
    phase = TAU*f*(t + bend*(1-np.exp(-24*t)) + .00016*np.sin(TAU*5*t)*np.minimum(1, 4*t))
    wave = np.zeros_like(t)
    for h in range(1, 15):
        wave += np.sin(h*phase*(1+.000018*h*h))*np.sin(h*.42)*np.exp(-t*(1+.21*h))/h**.88
    wave += .115*s.noise(t, 740, 5200)*np.exp(-t*94)
    if heavy:
        wave += .37*np.sin(phase*1.497)*np.exp(-t*1.8)
    amp = np.tanh(wave*(4.8 if heavy else 1.9))
    amp = sosfilt(butter(2, [95, 2800 if heavy else 4600], fs=s.rate, btype='bandpass', output='sos'), amp)
    amp *= np.minimum(1, t*560)*np.minimum(1, (t[-1]-t)*13)
    s.place(at, amp, gain, pan, .13 if heavy else .38)
    if not heavy:
        s.place(at+.32, amp, gain*.23, -pan, .34)


def whistle(s, at, note, beats, gain):
    t = s.clock(beats*s.beat)
    f = 440 * 2**((note-69)/12)
    pitch = 1 - .135*np.exp(-37*t) + .009*np.sin(TAU*5.2*t)*np.minimum(1, 3*t)
    phase = TAU*f*np.cumsum(pitch)/s.rate
    breath = np.sin(phase) + .06*np.sin(2*phase) + .028*s.noise(t, 1200, 4400)
    env = np.minimum(1, t*29)*np.minimum(1, (t[-1]-t)*12)
    s.place(at, breath*env, gain, .16, .55)


def snare(s, at, gain):
    t = s.clock(.41)
    snap = s.noise(t, 1250, 8900)*np.exp(-t*17)
    snap += .86*np.sin(TAU*184*(t+.002*(1-np.exp(-90*t))))*np.exp(-t*23)
    s.place(at, np.tanh(snap)*np.minimum(1, t*1000), gain, .09, .32)


def neon_west(rate):
    # Nine beats to the ambush. The train rhythm runs through the bandit
    # attacks, then drops out under the whistle when the rope goes taut.
    s = Stage(rate, 21, 144)
    s.rush(0, 8, 180, 950, .055, .52)
    for at, n, beats in [(0,40,1.4),(1.5,47,.47),(2,52,1.45),(3.5,55,.43),(4,54,.56),
                         (4.75,52,1.9),(7,47,.48),(7.75,50,.55),(8.5,51,.4)]:
        guitar(s, at, n, beats, .65, -.34)
    for at, n, beats in [(2,83,1.45),(3.5,79,.47),(4,78,.66),(4.75,76,2.15),
                         (7,71,1.35),(8.5,75,.44),(21,83,.89),(22,86,.49),
                         (22.5,88,1.45),(24,90,1.38),(25.5,86,.47),(26,83,1.86),
                         (28,81,.67),(28.75,83,1.24),(30,79,2.65),(33,76,1.87)]:
        whistle(s, at, n, beats, .3)
    # Rail joints, offbeat high hats and a syncopated sub pulse.
    for beat in range(1, 24):
        for off, pan in [(.5,-.46),(.76,.46)]:
            s.rush(beat+off, .14, 4400, 11300, .092, pan, .06)
        if beat % 2 == 1:
            s.drum(beat, .45 if beat < 9 else 1.08, 53)
        else:
            snare(s, beat, .31 if beat < 8 else .77)
    for at, root in [(9,40),(12,36),(15,38),(18,35),(21,35),(36,40),(39,38)]:
        for off, step in [(0,0),(.75,12),(1.5,7),(2,0),(2.5,12)]:
            s.line(at+off, root+step, .33, .49, 0, 'bass')
        for i, step in enumerate([12,19,24,31,24,19,12,19,24,31,36,31]):
            s.pick(at+i/4, root+step, .23 if i%3 else .39, (-1)**i*.49, .31)
    for at, n, beats in [(9,52,.96),(10,55,.42),(10.5,59,1.36),(12,60,1.25),(13.5,59,.45),
                         (14,55,.86),(15,57,.65),(15.75,54,.71),(16.5,50,.45),(17,47,2.3),
                         (19.5,51,.45),(20,54,.53),(20.75,59,1.49),(22.5,63,1.43)]:
        guitar(s, at, n, beats, .76, -.18)
    s.rush(22.7, 1.48, 440, 4900, .32, -.18, .89)
    for at, bass, chord in [(24,31,[55,59,62]),(27,38,[54,57,62]),(30,36,[52,55,60]),
                            (33,35,[51,54,59]),(36,40,[52,55,59]),(39,38,[54,57,62]),(42,40,[56,59,64])]:
        s.drum(at, 1.15, 55)
        s.line(at, bass, 2.72, .45, 0, 'bass')
        for i, n in enumerate(chord):
            guitar(s, at+i*.044, n, 2.38, .35, -.55+i*.52)
            s.line(at, n, 2.85, .22, .4-i*.4)
        s.pick(at+.75, chord[2]+12, .46, .28, 1.48, True)
    for at, n, beats in [(36,83,1.4),(37.5,79,.43),(38,78,.82),(39,81,1.68),(41,83,.9),(42,88,3.8)]:
        whistle(s, at, n, beats, .36)
    return s.finish()


def crystal_cavern(rate):
    s = Stage(rate, 21, 144)
    # The miners knock three times. The same intervals return in the horns.
    s.line(0, 38, 7, .35, 0, 'bass')
    s.rush(0, 6, 62, 430, .14)
    for at, note in [(4.8,62),(5.88,65),(6.91,69)]:
        s.drum(at, .48, 142, .29)
        s.pick(at, note, .86, .39, 1.64, True)
        s.pick(at+.53, note, .22, -.65, 1.34, True)
    s.rush(6.88, 2.14, 350, 5700, .25, -.23, .96)
    for at, n in [(0,38),(1.5,33),(3,38),(8,33),(8.5,36),(9,38),(10.5,38),(11,41),
                  (12,45),(13.5,38),(14,36),(15,34),(16.5,34),(17,36),(18.5,33),
                  (19,38),(36,38),(37.5,38),(38,41),(39,45),(40.5,36),(41,33),(42,38)]:
        length = 2.8 if at in (19,42) else .39 if at % 1 or at in (8,14,38,41) else .94
        for pan in [-.59,.59]:
            guitar(s, at + (.029 if pan > 0 else 0), n + pan*.09, length, .47, pan, True)
        s.line(at, n, length, .42, 0, 'bass')
        s.drum(at, .85 if length < .5 else 1.17, 52)
    for at in (11,14,17,19,27,33,38,41):
        snare(s, at, .94)
        s.drum(at+.04, .68, 103, -.22)
    for at, n, length in [(9,50,1.9),(11,53,.9),(12,57,1.4),(14,55,1.9),(16,53,.95),
                          (17,52,1.5),(19,50,2.5),(24,53,1.8),(26,57,.95),(27,60,2.7),
                          (30,62,1.45),(31.5,60,.42),(32,57,.76),(33,55,2.66),
                          (36,62,1.89),(38,65,.85),(39,69,1.89),(41,64,.87),(42,62,3.65)]:
        s.line(at, n, length, .59, -.11, 'horn')
        s.line(at+.028, n+12, length, .22, .31)
    # The gap at the apex leaves room for the stomp and tumbling stone.
    s.rush(22.6, 1.4, 110, 1800, .24, 0, .94)
    s.drum(24, 1.62, 48)
    s.rush(24, 2.72, 40, 250, .4, 0, .04)
    for i in range(21):
        s.drum(24+s.rng.uniform(.03,1.64), .24, s.rng.uniform(150,380), s.rng.uniform(-.8,.8))
    for at, root, chord in [(24,34,[53,58,62]),(27,41,[53,57,60]),(30,36,[55,60,64]),
                            (33,33,[52,57,61]),(36,38,[53,57,62]),(39,36,[55,60,64]),(42,38,[54,57,62])]:
        s.line(at, root, 2.83, .34, 0, 'bass')
        for i, note in enumerate(chord):
            s.line(at, note, 3.02, .22, -.48+i*.48)
            s.pick(at+i*.5, note+12, .33, .28-i*.28, 1.4, True)
        if at in (27,30,33):
            s.drum(at, .84, 62)
            s.drum(at+1.5, .53, 94, .37)
    return s.finish()


SCENES = {'shade': shrine, 'miniDragon': first_flight, 'grim': crystal_cavern, 'ace': neon_west}
