// A small DOM stand-in for the SVG speedometer, no renderer or CDN required.
import assert from 'node:assert/strict';
import {Gauge} from '../src/gauge.js';
import {VEHICLES} from '../src/vehicles.js';
class Element {
  constructor(tag){
    this.tag=tag;
    this.children=[];
    this.dataset={};
    this.style={setProperty:(key,val)=>this.style[key]=val};
    this.attributes={};
    this.classList={toggle:(name,on)=>this[name]=on};
  }
  setAttribute(key,value){this.attributes[key]=String(value);}
  append(n){this.children=this.children.filter(item=>item!==n);this.children.push(n);}
  replaceChildren(){this.children=[];}
  nodes(){return [this,...this.children.flatMap(n=>n.nodes())];}
}
globalThis.document={createElementNS:(ns,tag)=>new Element(tag)};
const dash=new Element('section'),root=new Element('div'),g=new Gauge(root,dash);
for (const car of VEHICLES) {
  g.setTheme(car.theme);
  for (const max of [320,240]) {
    g.setMax(max);
    for (const speed of [0,1,99,100,Math.round(max*.8),max,max+10,0]) {
      g.update(1,speed,true);
      assert.equal(dash.boosting,true);
      assert.equal(root.attributes['aria-valuenow'],String(Math.min(speed,max)));
      assert.equal(g.speed.textContent,speed);
      assert(Math.abs(parseFloat(g.fill.attributes['stroke-dasharray'])-Math.min(100,100*speed/max))<.01);
      g.update(.26,speed,false);
      assert.equal(dash.boosting,false);
      assert.equal(root.children.length,1);
      const nodes=root.nodes();
      for (const el of nodes) for (const attr of Object.values(el.attributes))
        assert(!/NaN|Infinity|undefined/.test(attr),car.name+' invalid SVG '+attr);
      assert.equal(nodes.filter(n=>n.attributes.class==='readout').length,1);
    }
  }
  console.log('PASS',car.name,dash.dataset.gauge);
}
