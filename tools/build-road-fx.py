"""Mission T: additional road contact and exhaust samples. Leaves the approved lift take intact."""
from pathlib import Path
import numpy as np
import wave

out = Path(__file__).resolve().parents[1] / 'assets/audio/drive'
rate = 32000
rng = np.random.default_rng(38274)

def band(t, low, high):
    f = np.fft.rfftfreq(len(t), 1/rate)
    mask = (1 - np.exp(-(f/low)**4)) * np.exp(-(f/high)**4)
    x = np.fft.irfft(np.fft.rfft(rng.normal(size=len(t))) * mask, n=len(t))
    return x/x.std()

def decay(t, start, length, rise=.001):
    u = np.maximum(t-start,0)
    return (1-np.exp(-u/rise))*np.exp(-u/length)

def write(name, x, loop=False):
    x -= x.mean()
    if not loop:
        x[:16] *= np.linspace(0,1,16)
        x[-1280:] *= np.linspace(1,0,1280)
    x = np.tanh(x / x.std() * (.22 if loop else .245))
    with wave.open(str(out/(name+'.wav')), 'wb') as w:
        w.setparams((1,2,rate,len(x),'NONE',''))
        w.writeframes(np.rint(30700*x).astype('<i2').tobytes())

def grains(t, count, cyclic=False):
    # Cascading fragments on impact, irregular aggregate under continuous abrasion.
    y = np.zeros_like(t)
    for i in range(count):
        at = rng.uniform(0,t[-1]) if cyclic else .006 + min(.65,rng.exponential(.113))
        duration = rng.uniform(.0014,.011)
        u = np.arange(int(rate*duration*5))/rate
        grit = band(u, rng.uniform(460,1550), rng.uniform(2600,7200))
        level = rng.uniform(.18,.85) * (1 if cyclic else np.exp(-at*4.8))
        y[(round(at*rate)+np.arange(len(u)))%len(y)] += level*grit*decay(u,0,duration,.0003)
    return y

t = np.arange(int(rate*.82))/rate
for i in range(3):
    # Short broad pressure wave, body flex, rough spall and a much quieter scatter.
    base = 1.12*band(t,46,148)*decay(t,0,.071,.003)
    base += .78*band(t,120,413)*decay(t,.003,.058)
    base += .48*band(t,350,1950)*decay(t,.001,.032)
    base += .29*band(t,980,5180)*decay(t,.002,.017)
    base += .33*band(t,110,720)*decay(t,rng.uniform(.028,.052),.084,.012)
    base += .19*grains(t,95)
    write('concrete'+str(i),base)

t = np.arange(4*rate)/rate
pressure = .83+.13*band(t,1,6)+.075*band(t,8,28)
friction = .52*band(t,80,282)+.61*band(t,212,785)+.37*band(t,710,2160)
edge = .26*band(t,1240,5200)+.09*band(t,2300,7200)
write('grind',pressure*friction+(.65+.26*band(t,9,79))*edge+.38*grains(t,1320,True),True)

# Continuous combustion under the air stream. No impulse on key-down.
heat = .96+.077*band(t,1,8)+.057*band(t,11,44)
flame = .42*band(t,80,185)+.68*band(t,155,520)+.48*band(t,405,1120)
jet = .48*band(t,860,2750)+.37*band(t,2300,5800)+.12*band(t,5100,8700)
# Saturated exhaust pulses give the flame a rough edge without a trigger pop.
flutter = np.clip(1 + .17*band(t,15,49) + .09*band(t,52,98), .48, 1.6)
throat = .65*band(t,94,210) + .48*band(t,190,380)
roar = .74*flame + .57*np.tanh(1.55*(throat + .42*flame))
write('afterburn',heat*flutter*roar+jet*(.64+.18*flutter+.08*band(t,5,47)),True)
