"""Create the original mono effect bank for Mission T. Python 3 + NumPy, no external samples."""
from pathlib import Path
import wave
import numpy as np

OUT = Path(__file__).resolve().parents[1] / 'assets/audio/drive'
OUT.mkdir(exist_ok=True)
sr = 32000
rng = np.random.default_rng(731)
pi = np.pi

def clock(seconds):
    return np.arange(round(seconds * sr)) / sr

def band(t, lo, hi):
    # Circular filtering keeps the derivative continuous across a loop boundary.
    f = np.fft.rfftfreq(len(t), 1/sr)
    mask = np.exp(-(f/hi)**4) * (1-np.exp(-(f/lo)**4))
    x = np.fft.irfft(np.fft.rfft(rng.normal(size=len(t))) * mask, n=len(t))
    return x/x.std()

def osc(t, hz):
    return np.sin(2*pi*np.cumsum(np.broadcast_to(hz, t.shape))/sr)

def ring(t, hz, decay, start=0, drop=0):
    u = np.maximum(t-start, 0)
    return np.sin(2*pi*(hz*u + drop*.02*(1-np.exp(-u/.02))))*np.exp(-u/decay)

def env(t, start, decay, attack=.001):
    u = np.maximum(t-start, 0)
    return (1-np.exp(-u/attack))*np.exp(-u/decay)

def save(name, x, loop=False):
    x = x - x.mean()
    if not loop:
        x *= np.minimum(1,np.arange(len(x))/16)*np.minimum(1,np.arange(len(x))[::-1]/640)
    x = np.tanh(x/x.std()*(.21 if loop else .29))
    x *= .94/np.max(abs(x))
    with wave.open(str(OUT/(name+'.wav')), 'wb') as out:
        out.setparams((1,2,sr,len(x),'NONE',''))
        out.writeframes((x*32767).astype('<i2').tobytes())

# Crumpling sheet metal: frame, buckling panels, fastener clicks and late reflections.
for i in range(3):
    t=clock(.84)
    x=1.6*ring(t,54+6*i,.105,drop=96)+ring(t,109+8*i,.067,drop=53)
    x+=band(t,90,390)*env(t,0,.083)*1.6
    for j in range(14):
        start=.002 if j==0 else .008+rng.exponential(.078)
        x+=band(t,300,6100)*env(t,start,rng.uniform(.005,.024))*.82*np.exp(-start*8)
    for f in (249,417,713,947,1382,2155,3721):
        x+=ring(t,f*rng.uniform(.9,1.1),rng.uniform(.055,.19),rng.uniform(.003,.048))*.21
    x+=.18*np.roll(x,1060)+.095*np.roll(x,2480)
    save('impact'+str(i),x)
t=clock(.46)
save('land',ring(t,59,.075,drop=64)+band(t,70,240)*env(t,0,.058)+
     .35*band(t,280,2300)*(env(t,.005,.023)+env(t,.084,.023)))
t=clock(.305)
save('shift',ring(t,94,.04,drop=45)+.6*band(t,110,520)*env(t,.005,.034)+
     .42*band(t,450,3500)*env(t,.018,.016)+.28*ring(t,344,.04,.047))
t=clock(.45)
x=np.zeros_like(t)
for start,level in [(0,1),(.057,.42),(.185,.56),(.225,.22)]:
    x+=level*(ring(t,96,.034,start,130)+band(t,100,1280)*env(t,start,.018))
save('overrun',x)

# Each sustained bed is periodic, including its amplitude modulation.
t=clock(2.5)
save('scrape',(.48+.26*abs(band(t,4,31)))*(.67*band(t,220,1180)+
     .35*band(t,1500,7200)+.38*band(t,2200,2570))+.34*band(t,57,260),True)
save('rubber',(.65+.19*band(t,4,17))*(band(t,100,480)+.46*band(t,490,1450))+
     .19*band(t,1630,4800),True)
save('rush',band(t,40,210)+.28*band(t,230,880)+.12*band(t,1200,5300),True)
# Nitro: pressure hiss above the engine, with a narrow nozzle resonance.
# No discrete ignition or release hit. Attack and decay are controlled by the mixer.
t=clock(4)
flow=1+.036*band(t,1,5)+.019*band(t,7,28)
spray=.38*band(t,430,1280)+.58*band(t,1240,3530)+.46*band(t,3000,6700)
spray+=.19*band(t,5200,9700)+.09*band(t,1470,1630)
save('nitro',flow*spray,True)

# Lift: a rolling exhaust core and a separate, slower plume of turbulent air.
core=.67*band(t,52,162)+.65*band(t,118,390)+.39*band(t,280,760)
plume=.43*band(t,450,1670)+.31*band(t,1380,3950)+.17*band(t,3400,7200)
swirl=band(t,.8,4)
save('plume',core*(.94+.107*swirl+.054*band(t,7,39))+
     plume*(.88-.062*swirl+.063*band(t,2,18)),True)

# A small, soft pressure bleed only for turbo cars when leaving the throttle.
t=clock(.56)
save('vent',(.5*band(t,640,1670)+.42*band(t,1520,4200)+.14*band(t,3200,6800))*
     env(t,0,.107,.041))
