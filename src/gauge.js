// One SVG per driver. Only the speed, arc, pointer and boost state change per frame.
const NS = 'http://www.w3.org/2000/svg';
const profiles = {
  classic: ['GT', '#ffc689', '#ff564c', 86, 72, 238],
  ring: ['ARC', '#85ecff', '#35afff', 82, 67, 264],
  segments: ['APEX', '#e5cbff', '#b283ff', 106, 87, 192],
  minimal: ['GRAND', '#96efcc', '#38c79b', 98, 87, 204],
  rugged: ['TERRA', '#ffbe75', '#ff643a', 94, 79, 214],
  track: ['R', '#ffdf64', '#fdaf24', 0, 0, 0],
};
const add = (parent, tag, attrs) => {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
};
let uid = 0;
export class Gauge {
  constructor(root, dash) {
    this.root = root;
    this.dash = dash;
    this.max = 240;
    this.kmh = 0;
    this.hold = 0;
    this.uid = 'mtDial' + ++uid;
    this.setTheme({gauge:'classic',accent:'#d23437',grad:['#ffe2a8','#ff9a5c','#f05a3a','#d23437'],boost:['#ff9e57','#ff4d2e','#ff1a3c','#c8001e']});
  }
  setMax(max) {
    if (max > 0 && max !== this.max) { this.max = max; this.build(); }
  }
  setTheme(theme) {
    this.theme = theme;
    this.kind = Object.hasOwn(profiles, theme.gauge) ? theme.gauge : 'classic';
    this.dash.dataset.gauge = this.kind;
    const style = this.dash.style;
    style.setProperty('--g-accent',theme.accent);
    style.setProperty('--g-boost',theme.boost[1]);
    style.setProperty('--g-fill','linear-gradient(90deg,'+theme.grad[3]+','+theme.grad[1]+')');
    style.setProperty('--g-fill-boost','linear-gradient(90deg,'+theme.boost[3]+','+theme.boost[1]+')');
    this.build();
  }
  build() {
    const kind = this.kind;
    const [model,ice,accent,cy,r,sweep] = profiles[kind];
    const id = this.uid;
    const cx=110;
    this.root.replaceChildren();
    this.root.setAttribute('role','meter');
    this.root.setAttribute('aria-label',model+' · km/h');
    this.root.setAttribute('aria-valuemin','0');
    this.root.setAttribute('aria-valuemax',this.max);
    const svg=add(this.root,'svg',{viewBox:'0 0 220 160','aria-hidden':true});
    const defs=add(svg,'defs',{});
    const fade=(name,colors,vertical=false)=>{
      const g=add(defs,'linearGradient',{id:id+name,...(name==='Light'||name==='Boost'?{gradientUnits:'userSpaceOnUse',x1:18,y1:0,x2:202,y2:0}:{x1:0,y1:0,x2:vertical?0:1,y2:vertical?1:0})});
      colors.forEach((c,i)=>add(g,'stop',{offset:i/(colors.length-1),'stop-color':c}));
      return 'url(#'+id+name+')';
    };
    const face=fade('Face',['#29313b','#111721','#0c1018'],true);
    const edge=fade('Edge',['#77828f','#374252','#606776'],true);
    const color=fade('Light',[ice,accent]);
    const hot=fade('Boost',[ice,this.theme.boost[1],this.theme.boost[0]]);
    const path=(d,stroke,width,attrs={})=>add(svg,'path',{d,fill:'none',stroke,'stroke-width':width,...attrs});
    const txt=(x,y,text,size,fill,weight=600,tracking=0)=>{
      const n=add(svg,'text',{x,y,'text-anchor':'middle',style:'font-size:'+size+'px;fill:'+fill+';font-weight:'+weight+';letter-spacing:'+tracking+'px;font-variant-numeric:tabular-nums'});
      n.textContent=text;
      return n;
    };
    const dot=(x,y,r,fill)=>add(svg,'circle',{cx:x,cy:y,r,fill});
    const angle=p=>-sweep/2+p*sweep;
    const polar=(rad,p)=>{
      const a=angle(p)*Math.PI/180;
      return [cx+rad*Math.sin(a),cy-rad*Math.cos(a)];
    };
    const arc=(rad,a=0,b=1)=>'M'+polar(rad,a)+'A'+rad+','+rad+' 0 '+(sweep*(b-a)>180?1:0)+' 1 '+polar(rad,b);
    const line=(a,b)=>'M'+a+'L'+b;
    const dark='#414b5a', gray='#c5cdd8';
    let speedY=103, unitY=124, modelY=57, size=49, nameX=110,unitX=110;
    let d=arc(r),width=4,segments=0,marker;
    const graduations=(count,major,rad,depth,labelR)=>{
      for (let i=0;i<=count;i++) {
        const p=i/count, big=i%major===0;
        path(line(polar(rad,p),polar(rad-(big?depth:depth*.44),p)),big?ice:'#8290a0',big?1.8:1);
        if (big && labelR) {
          const [x,y]=polar(labelR,p);
          txt(x,y+3,Math.round(this.max*p),9.3,gray).setAttribute('class','scale-label');
        }
      }
    };
    if(kind==='track'){
      path('M14 14H206L216 24V134L201 149H19L4 134V24Z',edge,1.6,{fill:face});
      d='M18 49H202';width=15;segments=26;
      for(let i=0;i<=4;i++)txt(20+i*45,33,this.max*i/4,10,gray);
      path('M175 60H202','#ff5034',2);
      path('M20 129H200',dark,1);
      modelY=117;nameX=29;unitY=117;unitX=182;speedY=116;size=56;
      path('M14 120L21 100',accent,3);
    }else if(kind==='segments'){
      path('M7 110L18 61Q110 -38 202 61L213 110L177 146H43Z',edge,1.4,{fill:face,'stroke-linejoin':'round'});
      width=13;segments=29;
      path(arc(76),accent,1.2,{opacity:.6});
      graduations(16,4,68,6,0);
      path('M53 131H80M140 131H167',accent,1.5);
      modelY=65;speedY=116;unitY=135;size=54;
    }else if(kind==='rugged'){
      path('M36 13H184L207 40V122L179 150H41L13 122V40Z',edge,2.2,{fill:face});
      for(const x of [28,192])for(const y of [44,117])dot(x,y,2.4,'#647181');
      width=12;segments=16;d=arc(70);
      graduations(32,4,58,7,0);
      path('M54 130H83M137 130H166',dark,3);
      unitY=134;speedY=114;modelY=68;
      marker=add(svg,'path',{d:'M105 10H115L110 17Z',fill:ice});
    }else if(kind==='minimal'){
      path('M11 114V95C11 -18 209 -18 209 95V114Q209 143 180 143H40Q11 143 11 114Z',edge,1.2,{fill:face});
      width=2.8;d=arc(84);
      graduations(32,8,78,7,60);
      modelY=62;speedY=106;unitY=126;size=45;
      path('M44 123H77M143 123H176',accent,1);
      marker=dot(cx,cy-84,3.8,ice);
    }else{
      dot(cx,81,78,edge);dot(cx,81,76.5,face);
      if(kind==='classic'){
        d=arc(68);width=3.6;
        graduations(40,5,63,6,49);
        path(arc(73,.85,1),'#ff514f',2.5);
        marker=add(svg,'path',{d:'M108 14H112L110 30Z',fill:'#ff594b'});
        modelY=67;speedY=105;unitY=125;size=38;
      }else{
        path(arc(72),'#5c7483',1);
        graduations(48,8,60,6,0);
        marker=dot(cx,cy-r,4.6,'white');
        path('M94 134Q110 128 126 134',accent,1.6);
        modelY=59;speedY=103;unitY=121;size=46;
      }
    }
    const band={pathLength:100};
    if(segments){
      const mask=add(defs,'mask',{id:id+'Cuts',maskUnits:'userSpaceOnUse',x:0,y:0,width:220,height:160});
      add(mask,'path',{d,stroke:'white',fill:'none','stroke-width':width+2,pathLength:100,'stroke-dasharray':(79/segments)+' '+(21/segments)});
      band.mask='url(#'+id+'Cuts)';
    }
    path(d,dark,width,band);
    this.fill=path(d,color,width,band);
    this.boost=path(d,hot,width,{...band,class:'g-boost'});
    if(marker)svg.append(marker);
    this.marker=marker;
    this.angle=angle;
    this.cy=cy;
    txt(nameX,modelY,model,kind==='track'?19:11,ice,750,kind==='track'?0:2);
    this.speed=txt(110,speedY,'0',size,'#fafbfe',kind==='minimal'?450:680,-1.6);
    this.speed.setAttribute('class','readout');
    txt(unitX,unitY,'km/h',11.6,gray,550,.7).setAttribute('class','reading-unit');
    path(kind==='track'?'M72 138H148':'M99 143H121',ice,2.6,{'stroke-linecap':'round',class:'g-boost'});
    this.pct=-1;
    this.last=-1;
    this.update(0,this.kmh,false);
  }
  update(dt, kmh, boosting) {
    this.hold=boosting ? .22 : Math.max(0,this.hold-dt);
    this.dash.classList.toggle('boosting',this.hold>0);
    this.kmh+=(kmh-this.kmh)*(1-Math.exp(-dt*16));
    const pct=Math.min(1,Math.max(0,this.kmh/this.max));
    const speed=Math.max(0,Math.round(kmh));
    if(speed!==this.last){
      this.speed.textContent=speed;
      this.root.setAttribute('aria-valuenow',Math.min(speed,this.max));
      this.root.setAttribute('aria-valuetext',speed+' km/h');
      this.last=speed;
    }
    if(Math.abs(pct-this.pct)>.0005){
      this.pct=pct;
      for(const p of [this.fill,this.boost])p.setAttribute('stroke-dasharray',(pct*100).toFixed(2)+' 100');
      this.marker?.setAttribute('transform','rotate('+this.angle(pct)+' 110 '+this.cy+')');
    }
  }
}
