import * as THREE from 'three';

// Metal sparks as streaks: each spark is a thin camera-facing quad stretched along its velocity,
// white-hot when it leaves the contact and cooling through orange to red as it falls, bouncing once
// off the road. Colours run above 1 so the bloom pass gives them a glow; they are saturated enough
// to read against the pale road and walls.
const HOT = [5.2, 2.85, .85], WARM = [3.6, .76, .065], COOL = [1.1, .12, .012];

// A rounded incandescent tip, tapered filament and soft halo in one draw.
function sparkMap() {
  const w = 128, h = 32, data = new Uint8Array(w*h*4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x/(w-1), v = 2*y/(h-1)-1;
    const d = v / (.32 + .68*u);
    const tip = Math.exp(-(((u-.88)/.095)**2 + 7*v*v));
    const glow = .24*Math.exp(-5*d*d) + .9*Math.exp(-42*d*d);
    const alpha = Math.min(1, (glow * Math.sqrt(u) + tip*.55) * Math.min(1,(1-u)*12));
    data.set([255, 178+77*tip, 90+165*tip, 255*alpha], (y*w+x)*4);
  }
  const map = new THREE.DataTexture(data,w,h);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export class Sparks {
  constructor(max = 600) {
    this.max = max;
    this.next = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.follow = new Float32Array(max * 2);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.floor = new Float32Array(max);
    this.width = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    const uv = new Float32Array(max*8);
    for (let i=0; i<max; i++) uv.set([1,1,1,0,0,1,0,0],i*8);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv,2));
    this.pos = new Float32Array(max * 4 * 3);
    this.col = new Float32Array(max * 4 * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: sparkMap(), blending: THREE.AdditiveBlending, forceSinglePass: true,
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.camDir = new THREE.Vector3();
  }

  emit(x, y, z, vx, vy, vz, { life = 0.45, width = 0.035, floor = -1e9, carry } = {}) {
    const i = this.next;
    this.next = (i + 1) % this.max;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.follow[2*i] = carry?.x ?? 0;
    this.follow[2*i+1] = carry?.z ?? 0;
    this.life[i] = life;
    this.age[i] = 0;
    this.floor[i] = floor;
    this.width[i] = width;
  }

  // A spray from a contact point: carried along with the car, thrown out along the normal
  // (nx, nz) and up, the faster the harder the hit.
  burst(at, n, carry, power, floor) {
    const k = Math.min(1, power / 15);
    for (let j = 0; j < n; j++) {
      const out = 2 + Math.random() * 6 * (0.4 + k);
      const back = 0.24 + Math.random() * 0.58;
      this.emit(at.x, at.y + Math.random() * 0.25, at.z,
        carry.x * back + (at.nx || 0) * out + (Math.random() - 0.5) * 5,
        .35 + Math.random() ** 2 * 4.1 * (.5 + k),
        carry.z * back + (at.nz || 0) * out + (Math.random() - 0.5) * 5,
        { life: .19 + Math.random() * .32, width: .034 + Math.random() * .035, floor, carry });
    }
  }

  shift(dx, dz) {
    for (let i = 0; i < this.max; i++) {
      this.p[i * 3] -= dx;
      this.p[i * 3 + 2] -= dz;
    }
  }

  clear() {
    this.life.fill(0);
  }

  update(dt, camera) {
    camera.getWorldDirection(this.camDir);
    const cd = this.camDir;
    const P = this.p, V = this.v, pos = this.pos, col = this.col;
    for (let i = 0; i < this.max; i++) {
      const o = i * 3, q = i * 12, c = i * 16;
      if (this.life[i] <= 0) {
        col.fill(0, c, c + 16);
        continue;
      }
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.life[i] = 0;
        col.fill(0, c, c + 16);
        continue;
      }
      // Fall with a little air drag; bounce once off the road, losing most of the speed.
      const drag = Math.exp(-1.6 * dt);
      V[o] *= drag; V[o + 2] *= drag;
      V[o + 1] = V[o + 1] * drag - 14 * dt;
      P[o] += V[o] * dt; P[o + 1] += V[o + 1] * dt; P[o + 2] += V[o + 2] * dt;
      if (P[o + 1] < this.floor[i]) {
        P[o + 1] = this.floor[i];
        V[o + 1] = Math.abs(V[o + 1]) * 0.3;
        V[o] *= 0.6; V[o + 2] *= 0.6;
      }
      // The camera tracks the car. Slow fragments trail in the opposite direction.
      const vx = V[o] - this.follow[2*i], vy = V[o + 1], vz = V[o + 2] - this.follow[2*i+1];
      const sp = Math.hypot(vx, vy, vz) || 1;
      const len = Math.min(.72, .11 + sp * (.014 + .23*this.width[i]));
      const dx = vx / sp, dy = vy / sp, dz = vz / sp;
      let sx = dy * cd.z - dz * cd.y, sy = dz * cd.x - dx * cd.z, sz = dx * cd.y - dy * cd.x;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const w = this.width[i] * (1 - 0.5 * (this.age[i] / this.life[i]));
      sx *= w / sl; sy *= w / sl; sz *= w / sl;
      const ax = P[o], ay = P[o + 1], az = P[o + 2];
      const bx = ax - dx * len, by = Math.max(this.floor[i],ay - dy * len), bz = az - dz * len;
      pos[q] = ax + sx; pos[q + 1] = ay + sy; pos[q + 2] = az + sz;
      pos[q + 3] = ax - sx; pos[q + 4] = ay - sy; pos[q + 5] = az - sz;
      pos[q + 6] = bx + sx; pos[q + 7] = by + sy; pos[q + 8] = bz + sz;
      pos[q + 9] = bx - sx; pos[q + 10] = by - sy; pos[q + 11] = bz - sz;
      // Colour cools with age; the tail of the streak is dimmer than the head.
      const t = this.age[i] / this.life[i];
      const from = t < 0.35 ? HOT : WARM, to = t < 0.35 ? WARM : COOL;
      const u = t < 0.35 ? t / 0.35 : (t - 0.35) / 0.65;
      const r = from[0] + (to[0] - from[0]) * u, g = from[1] + (to[1] - from[1]) * u, b = from[2] + (to[2] - from[2]) * u;
      const a = 1 - t * t;
      for (let k = 0; k < 4; k++) {
        const tail = k >= 2 ? 0.35 : 1;
        col[c + k * 4] = r; col[c + k * 4 + 1] = g; col[c + k * 4 + 2] = b; col[c + k * 4 + 3] = a * tail;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
