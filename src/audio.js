// Engines are engine-sim recordings (tools/engine-sim): for each car an idle loop plus dyno-held RPM
// loops at full throttle (on-load) and closed throttle (off-load), listed in assets/audio/engines.json.
// The mixer plays the two recordings either side of the current revs, pitched to match, and blends the
// on- and off-load sets by throttle. See tools/build-drive-sounds.py and tools/build-road-fx.py.
// The existing tyre take carries the upper register of a sustained slide.
const VOICES = {
  // Firing pulses per revolution, intake resonance, high shelf at full load, exhaust body.
  'vertigo-gt':    { order:4, intake:1130, edge:4, bass:2 },
  'vertigo-arc':   { order:3, intake:950,  edge:6, bass:1 },
  'vertigo-apex':  { order:6, intake:1780, edge:5, bass:0 },
  'vertigo-grand': { order:6, intake:830,  edge:1, bass:3 },
  'vertigo-terra': { order:4, intake:640,  edge:2, bass:3 },
  'vertigo-r':     { order:5, intake:2100, edge:6, bass:1 },
};
const BEDS = ['boost','lift','rubber','rush','scrape','drift'];
const SHOTS = ['impact0','impact1','impact2','concrete0','concrete1','concrete2','land','vent'];
const VOLUME = 0.8;
const AUDIO = (path) => new URL(`../assets/audio/${path}`, import.meta.url);
// Speed (m/s) at which each gear reaches the redline; the game's top speed is the last one.
const GEARS = [18, 29, 41, 56, 72, 92];
const UPSHIFT = 0.97;     // share of a gear's top speed at which it shifts up
const DOWNSHIFT = 0.6;    // share of the lower gear's top speed below which it shifts down
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
let manifest = null;

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.vehicle = null;
    this.set = null;     // the current car's playing layers
    this.beds = new Map();
    this.shots = new Map();
    this.impactIndex = 0;
    this.lastImpact = this.lastVent = -1;
    this.scrapeUntil = -1;
    this.paused = false;
    this.loadToken = 0;
    this.rpm = 0;
    this.gear = 0;
    this.load = 0;
    this.lastT = 0;
    this.wasOnGas = false;
  }

  // Swaps in a car's engine; safe to call before audio has started.
  setVehicle(id) {
    if (id === this.vehicle) return;
    this.vehicle = id;
    if (this.ctx) this.loadSet();
  }

  // The engine set for the car currently chosen, once it is playing.
  get current() {
    return this.set?.id === this.vehicle ? this.set : null;
  }

  async decode(path) {
    const res = await fetch(AUDIO(path));
    if (!res.ok) throw new Error(`${res.status} for ${path}`);
    return this.ctx.decodeAudioData(await res.arrayBuffer());
  }

  loop(buffer, gain, t) {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.connect(gain);
    s.start(t, Math.random() * buffer.duration);
    return s;
  }

  async loadSet() {
    const id = this.vehicle, token = ++this.loadToken, ctx = this.ctx;
    if (!id) return;
    try {
      manifest ||= fetch(AUDIO('engines.json')).then((r) => r.json());
      const spec = (await manifest)[id];
      if (!spec) throw new Error(`no engine recordings for ${id}`);
      // Both sets start from the idle loop; it is fetched once and played twice.
      const decoded = new Map();
      const layer = async (rpm, file, bus) => {
        if (!decoded.has(file)) decoded.set(file, this.decode(`engines/${id}/${file}`));
        return { rpm, file, bus, buffer: await decoded.get(file) };
      };
      const [on, off] = await Promise.all([
        Promise.all([layer(spec.idle, 'idle.wav', 'on'), ...spec.on.map((r) => layer(r, `on-${r}.wav`, 'on'))]),
        Promise.all([layer(spec.idle, 'idle.wav', 'off'), ...spec.off.map((r) => layer(r, `off-${r}.wav`, 'off'))]),
      ]);
      if (token !== this.loadToken) return;
      const t = ctx.currentTime;
      if (this.set) for (const l of [...this.set.on, ...this.set.off]) {
        l.gain.gain.setTargetAtTime(0, t, .018);
        l.src.stop(t + .12);
      }
      const start = (l) => {
        l.gain = ctx.createGain();
        l.gain.gain.value = 0;
        l.gain.connect(l.bus === 'on' ? this.onBus : this.offBus);
        l.src = this.loop(l.buffer, l.gain, t);
        return l;
      };
      this.set = { id, spec, on: on.map(start), off: off.map(start) };
      this.rpm = spec.idle;
      this.voice = VOICES[id] ?? VOICES['vertigo-gt'];
      this.body.gain.setTargetAtTime(this.voice.bass, t, .04);
      this.load = 0;
      this.wasOnGas = false;
    } catch (err) {
      if (token === this.loadToken) console.warn('Engine recordings failed to load; using the synthesised motor.', err);
    }
  }

  async loadShared() {
    await Promise.all([...BEDS, ...SHOTS].map(async name => {
      try {
        const file = { boost: 'afterburn', lift: 'plume', scrape: 'grind' }[name] ?? name;
        const buffer = await this.decode(name === 'drift' ? 'drift.wav' : `drive/${file}.wav`);
        if (SHOTS.includes(name)) { this.shots.set(name, buffer); return; }
        const gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner?.();
        gain.gain.value = 0;
        if (pan) gain.connect(pan).connect(this.out);
        else gain.connect(this.out);
        this.beds.set(name, { gain: gain.gain, pan: pan?.pan, src: this.loop(buffer, gain, this.ctx.currentTime) });
      } catch (err) { console.warn('Missing sound:', name, err); }
    }));
  }

  bed(name, amount, rate, side = 0, release = .1, attack = .035) {
    const layer = this.beds.get(name);
    if (!layer) return;
    const t = this.ctx.currentTime;
    layer.gain.setTargetAtTime(amount, t, amount ? attack : release);
    if (amount) {
      layer.src.playbackRate.setTargetAtTime(rate, t, .055);
      layer.pan?.setTargetAtTime(side, t, .045);
    }
  }

  shot(name, amount, rate = 1, side = 0, delay = 0) {
    const buffer = this.shots.get(name);
    if (!buffer || this.muted || this.paused) return;
    const ctx = this.ctx, src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    gain.gain.value = amount;
    src.connect(gain);
    if (side && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = side;
      gain.connect(pan).connect(this.out);
    } else gain.connect(this.out);
    src.start(ctx.currentTime + delay);
  }

  impact(power, side, wall = true) {
    if (!this.ctx || this.paused) return;
    const t = this.ctx.currentTime;
    if (t - this.lastImpact < .075) return;
    this.lastImpact = t;
    const force = clamp(power / 21, .09, 1);
    const sample = (wall ? 'concrete' : 'impact') + this.impactIndex++ % 3;
    if (!this.shots.has(sample)) return this.hit(force, 920);
    if (wall) {
      this.shot(sample, .10 + .81 * force**.65, 1.08 - .21 * force, side * .56);
    } else {
      this.shot(sample, .19 + .71 * Math.sqrt(force), 1 - .26 * force, side * .54);
      this.shot('land', .48 * force, .73, side * .18, .025);
    }
  }

  scrape(speed, side) {
    if (!this.ctx || this.paused) return;
    this.scrapeUntil = this.ctx.currentTime + .075;
    this.scrapeSpeed = Math.min(1, speed / 53);
    this.scrapeSide = side;
  }

  syncVolume() {
    if (!this.ctx) return;
    const quiet = this.paused || this.muted || document.hidden;
    this.out.gain.setTargetAtTime(quiet ? 0 : VOLUME, this.ctx.currentTime, .012);
  }

  setPaused(paused) {
    this.paused = paused;
    this.syncVolume();
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  // Browsers only let audio start from a user gesture, and may hand back a suspended context even
  // then (or suspend it when the tab is hidden), so every gesture also resumes it.
  start() {
    if (this.muted) return;
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.syncVolume();
    // Engine, jets and tyres can all peak together; a gentle limiter keeps that from clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = .003;
    limiter.release.value = .14;
    this.out.connect(limiter).connect(ctx.destination);

    const bus = (to, value = 0) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
    // Keep the fundamental intact. Moving midrange and intake noise follow the firing order.
    const eq = (type, hz, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = hz; f.Q.value = q;
      return f;
    };
    this.body = eq('lowshelf', 210, .7);
    this.presence = eq('peaking', 1100, 1.35);
    this.bite = eq('highshelf', 1550, .7);
    this.body.connect(this.presence).connect(this.bite).connect(this.out);
    const rumbleCut = eq('highpass', 34, .65);
    rumbleCut.connect(this.body);
    this.engineGain = bus(rumbleCut);
    this.onBus = bus(this.engineGain);
    this.offBus = bus(this.engineGain);


    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(0, Math.random() * 2); return s; };

    this.intake = eq('bandpass', 980, 3.2);
    this.breath = bus(this.engineGain);
    noise().connect(this.intake).connect(this.breath);

    // Forced induction the recordings lack: turbo intake whoosh and supercharger whine, both following revs.
    this.turboFilter = ctx.createBiquadFilter();
    this.turboFilter.type = 'bandpass';
    this.turboFilter.Q.value = 1.2;
    this.turboGain = bus(this.engineGain);
    noise().connect(this.turboFilter).connect(this.turboGain);
    this.whine = ctx.createOscillator();
    this.whine.type = 'triangle';
    this.whineGain = bus(this.engineGain);
    this.whine.connect(this.whineGain);
    this.whine.start();

    // Electric motor whine, until the engine recordings arrive
    this.motor = ctx.createOscillator();
    this.motor.type = 'sawtooth';
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 900;
    this.motorGain = bus(this.out);
    this.motor.connect(motorFilter).connect(this.motorGain);
    this.motor.start();

    // Jet noise for attitude puffs and missing samples
    this.jetFilter = ctx.createBiquadFilter();
    this.jetFilter.type = 'bandpass';
    this.jetFilter.Q.value = 0.8;
    this.jetGain = bus(this.out);
    noise().connect(this.jetFilter).connect(this.jetGain);

    // Tyre squeal: narrow-band noise around 1–2 kHz plus a faint wavering tone, until the recording arrives.
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1400;
    this.squealFilter.Q.value = 9;
    this.squealTone = ctx.createOscillator();
    this.squealTone.type = 'triangle';
    this.squealTone.frequency.value = 1100;
    this.squealGain = bus(this.out);
    const toneGain = bus(this.squealGain, 0.05);
    noise().connect(this.squealFilter).connect(this.squealGain);
    this.squealTone.connect(toneGain);
    this.squealTone.start();

    this.ready = Promise.all([this.loadSet(), this.loadShared()]);
  }

  // Slip angle changes the balance of tread scrub and squeal. Airborne tyres go quiet.
  skid(level, car) {
    if (!this.ctx || this.paused) return;
    const t = this.ctx.currentTime, speed = car?.speed ?? 0, lateral = car?.vlat ?? 0;
    const angle = Math.atan2(Math.abs(lateral), Math.max(2, speed));
    const v = clamp(speed / 55, 0, 1), dirt = !!car?.offroad;
    const slip = clamp(level * (.62 + angle * 1.7), 0, 1) * Math.min(1, speed / 7);
    const side = clamp(lateral / 15, -1, 1) * .38;
    const wobble = .026 * Math.sin(t*23) + .017 * Math.sin(t*7.3);
    const scrub = car?.airborne ? 0 : dirt ? v * .5 + slip * .24 : Math.sqrt(slip)*.27;
    this.bed('rubber', scrub, .61 + .54*v + .17*slip, side);
    this.bed('drift', dirt ? 0 : slip**1.45 * .41, .74 + v*.18 + slip*.13 + wobble, side, .085);
    this.squealFilter.frequency.setTargetAtTime(880 + 420*v + 300*slip + wobble*1900, t, .035);
    this.squealTone.frequency.setTargetAtTime(820 + 290*v + 220*slip + wobble*1200, t, .03);
    const edge = this.beds.has('drift') ? .15 : .39;
    this.squealGain.gain.setTargetAtTime(dirt ? 0 : slip*edge, t, slip ? .04 : .08);
  }

  toggle() {
    this.muted = !this.muted;
    this.syncVolume();
    if (!this.muted) this.start();
    return this.muted;
  }

  // Hold the torque envelope across shifts. Pitch slides to the next ratio independently.
  revsFor(speed, throttle, rolling, spec) {
    const { idle, redline } = spec;
    if (rolling) {
      while (this.gear < GEARS.length - 1 && speed > GEARS[this.gear] * UPSHIFT) this.gear++;
      while (this.gear > 0 && speed < GEARS[this.gear - 1] * DOWNSHIFT) this.gear--;
    }
    const geared = speed / GEARS[this.gear] * redline;
    // Pulling away the clutch slips, so the engine sits above idle with the throttle down.
    const slip = idle + Math.max(0, throttle) * (redline - idle) * 0.32;
    if (!rolling) return idle + Math.max(0, throttle) * (redline - idle) * 0.8;
    return clamp(Math.max(geared, this.gear === 0 ? slip : idle), idle, redline);
  }

  update(sim, throttle) {
    if (!this.ctx) return;
    if (this.paused) return;
    const t = this.ctx.currentTime, dt = clamp(t - this.lastT, 0, 0.1);
    this.lastT = t;
    const speed = Math.hypot(sim.vx, sim.vy);
    const rolling = sim.state === 'track' || sim.state === 'landed';
    const j = sim.jets;
    const set = this.current;
    if (set) {
      const { spec } = set;
      const target = this.revsFor(speed, throttle, rolling, spec);
      const inertia = target > this.rpm ? .105 : .185;
      this.rpm += (target - this.rpm) * (1 - Math.exp(-dt / inertia));
      const wanted = j.boost ? 1 : Math.max(0, throttle);
      this.load += (wanted - this.load) * (1 - Math.exp(-dt / .092));
      mixLayers(set.on, this.rpm, t);
      mixLayers(set.off, this.rpm, t);
      this.onBus.gain.setTargetAtTime(Math.sin(this.load * Math.PI / 2), t, 0.03);
      this.offBus.gain.setTargetAtTime(Math.cos(this.load * Math.PI / 2), t, 0.03);
      this.engineGain.gain.setTargetAtTime(.75, t, .065);
      const x = this.rpm / spec.redline;
      if (spec.turbo && this.wasOnGas && throttle <= 0 && !j.boost && x > .63 && t - this.lastVent > .65) {
        this.lastVent = t;
        this.shot('vent', .105*spec.turbo*x, 1.06);
      }
      this.wasOnGas = throttle > .1;
      const fire = this.rpm * this.voice.order / 60;
      const open = this.load * x;
      this.presence.frequency.setTargetAtTime(this.voice.intake*.56 + fire*1.25, t, .04);
      this.presence.gain.setTargetAtTime(1 + open*4, t, .045);
      this.bite.gain.setTargetAtTime(-2 + this.voice.edge*open, t, .055);
      this.intake.frequency.setTargetAtTime(this.voice.intake*.65 + fire*1.85, t, .04);
      this.breath.gain.setTargetAtTime(open*.108, t, .04);
      this.turboFilter.frequency.setTargetAtTime(1400 + this.rpm * 0.45, t, 0.05);
      this.turboGain.gain.setTargetAtTime((spec.turbo || 0) * this.load * x * x * 0.12, t, 0.08);
      this.whine.frequency.setTargetAtTime(this.rpm * 0.42, t, 0.04);
      this.whineGain.gain.setTargetAtTime((spec.supercharger || 0) * (0.004 + this.load * 0.02) * x, t, 0.06);
      this.motorGain.gain.setTargetAtTime(0, t, 0.08);
    } else {
      this.motor.frequency.setTargetAtTime(70 + speed * 14, t, 0.05);
      this.motorGain.gain.setTargetAtTime(rolling ? 0.06 + Math.abs(throttle) * 0.08 + Math.min(speed, 90) * 0.0008 : 0.012, t, 0.08);
      this.engineGain.gain.setTargetAtTime(0, t, 0.08);
    }

    const v = Math.min(speed / 72, 1);
    this.bed('rush', v*v*(rolling ? .19 : .27), .63 + .63*v);
    const scrape = t < this.scrapeUntil;
    const drag = this.scrapeSpeed ?? 0;
    this.bed('scrape', scrape ? .11 + .36*Math.sqrt(drag) : 0, .69 + drag*.56, (this.scrapeSide || 0)*.65, .075, .024);
    // Keep both nozzles running silently between taps. Reopening the valve ramps
    // the same stream back up without stacking ignition transients.
    this.bed('boost', j.boost ? (j.drift ? .27 : .41 + .05*v) : 0, .89 + .27*v, 0, .137, .058);
    this.bed('lift', j.lift ? .39 : 0, clamp(.97 + sim.vy*.009 + v*.06, .84, 1.16), 0, .185, .071);
    const fallback = (j.lift && !this.beds.has('lift') ? .21 : 0) + (j.boost && !this.beds.has('boost') ? .095 : 0);
    this.jetFilter.frequency.setTargetAtTime(j.boost ? 2250 : 300, t, .05);
    this.jetGain.gain.setTargetAtTime(fallback + (j.spin ? .08 : 0), t, .085);
  }

  hit(strength = 1, cutoff = 300) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + 0.6);
  }

  chime(good) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const notes = good ? [660, 880, 1320] : [520, 390];
    notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + i * 0.11);
      g.gain.linearRampToValueAtTime(0.18, t + i * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.5);
      o.connect(g).connect(this.out);
      o.start(t + i * 0.11);
      o.stop(t + i * 0.11 + 0.6);
    });
  }
}

// Plays the two recordings either side of rpm, each pitched to rpm, crossfaded by where rpm sits
// between them on a log scale (pitch is heard logarithmically). layers are sorted by rpm.
function mixLayers(layers, rpm, t) {
  let i = 0;
  while (i < layers.length - 2 && rpm >= layers[i + 1].rpm) i++;
  const a = layers[i], b = layers[i + 1] || a;
  const x = b === a ? 0 : clamp(Math.log(rpm / a.rpm) / Math.log(b.rpm / a.rpm), 0, 1);
  layers.forEach((l, k) => {
    const w = k === i ? Math.cos(x * Math.PI / 2) : k === i + 1 ? Math.sin(x * Math.PI / 2) : 0;
    l.gain.gain.setTargetAtTime(w, t, 0.03);
    l.src.playbackRate.setTargetAtTime(clamp(rpm / l.rpm, 0.5, 2), t, 0.03);
  });
}
