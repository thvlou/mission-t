import * as THREE from 'three';
import { rng } from './road.js';

export const daylight = new URLSearchParams(globalThis.location?.search).get('road') !== 'classic';

// Periodic lattice noise so tiles and the panorama close at their seams.
function noise(seed) {
  const random = rng(seed);
  const grid = Float32Array.from({length:65536}, random);
  function sample(x,y,n,m) { return grid[((y%m)&255)*256+((x%n)&255)]; }
  const ease = v => v*v*(3-2*v);
  return (u,v,n,m=n) => {
    const x=u*n,y=v*m,i=Math.floor(x),j=Math.floor(y);
    const t=ease(x-i),s=ease(y-j);
    return (1-s)*((1-t)*sample(i,j,n,m)+t*sample(i+1,j,n,m))
      + s*((1-t)*sample(i,j+1,n,m)+t*sample(i+1,j+1,n,m));
  };
}
export function finishRoad(ctx,w,h,kind) {
  const pixels=ctx.getImageData(0,0,w,h), data=pixels.data;
  const random=rng(514),field=noise(64);
  const grass=kind==='grass',wall=kind==='wall';
  const wear = new Float32Array(w);
  if(kind==='road') for(let x=0;x<w;x++){
    const d=x/w*15.2-6.6;
    for(const centre of [-3.7,0,3.7]) {
      wear[x]+=13*Math.exp(-(((Math.abs(d-centre)-.82)/.34)**2));
    }
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*(y*w+x),u=x/w,v=y/h;
    const low=field(u,v,8,4)-.5, mid=field(u,v,54,grass?64:13)-.5;
    let k=low*(grass?48:15)+mid*(grass?42:13)+(random()-.5)*(grass?45:32);
    if(wall) k-=32*Math.exp(-u*13)+(y<3?43:0)+field(u,v,4,100)*15;
    if(!grass&&!wall) k-=wear[x]+(random()<.015?28:0);
    for(let c=0;c<3;c++)data[i+c]+=k;
  }
  ctx.putImageData(pixels,0,0);
}

export function woodland() {
  const g=new THREE.IcosahedronGeometry(1,2),a=g.attributes.position;
  const normal=g.attributes.normal;
  const colors=[],field=noise(312);
  for(let i=0;i<a.count;i++){
    const x=a.getX(i),y=a.getY(i),z=a.getZ(i);
    const k=field((x+1)/2,(z+1)/2,9)+.45*field((y+1)/2,(x+1)/2,14);
    const fleck=field((x+z+2)/4,(y-z+2)/4,31)-.5;
    const r=(.77+.31*k+.12*fleck)*(1-.24*y);
    a.setXYZ(i,x*r,y*(.96+.18*k),z*r);
    // Rounded crown normals with small variations baked into the shared vertices.
    const nx=x+.22*fleck, ny=y+.15*k, nz=z-.23*fleck;
    const inv=1/Math.hypot(nx,ny,nz);
    normal.setXYZ(i,nx*inv,ny*inv,nz*inv);
    const t=.24+.38*(y+1)+.31*k+.27*fleck;
    colors.push(t*(1+.13*y),t,t*(.87-.12*y));
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return g;
}

export function mountainSky(scene,renderer) {
  const original={background:scene.background,environment:scene.environment,fog:scene.fog};
  const w=2048,h=1024,canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h),data=pixels.data;
  const f=noise(1982);
  for(let x=0;x<w;x++){
    const u=x/w;
    const ridges=[.426,.455,.485].map((base,i)=>base+.07*(f(u,.21*i,14)-.5)
      +.022*(f(u,.26*i,43)-.5)+.009*f(u,.34*i,129));
    for(let y=0;y<h;y++){
      const v=y/h,idx=(y*w+x)*4;
      const t=Math.min(1,(v/.49)**3);
      const cloud=Math.max(0,f(u,v,21,17)+.43*f(u,v,76,66)+.15*f(u,v,164,143)-.94)*.83;
      let r=56+159*t+170*cloud,g=116+111*t+120*cloud,b=175+59*t+75*cloud;
      for(let i=0;i<3;i++)if(v>ridges[i]){
        const k=14*f(u,v,132)+19*f(u,v,48,8);
        r=149-i*34+k;g=172-i*28+k;b=186-i*25+k;
      }
      if(v>.52){r=65;g=69;b=55;}
      data[idx]=r; data[idx+1]=g; data[idx+2]=b; data[idx+3]=255;
    }
  }
  ctx.putImageData(pixels,0,0);
  const sky=new THREE.CanvasTexture(canvas);
  sky.colorSpace=THREE.SRGBColorSpace;sky.mapping=THREE.EquirectangularReflectionMapping;
  const pmrem=new THREE.PMREMGenerator(renderer);
  const env=pmrem.fromEquirectangular(sky);pmrem.dispose();
  const day={background:sky,environment:env.texture,fog:new THREE.Fog('#a8bbc4',68,315)};
  return active=>Object.assign(scene,active?day:original);
}
