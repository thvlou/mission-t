import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createInput } from '../src/input.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const keys = Array.from(html.matchAll(/data-hold="(\w+)"/g), m => m[1]);
assert.deepEqual(keys.sort(), ['boost','down','left','lift','right','shift','up']);
const buttons = Object.fromEntries(keys.map(key => {
  const btn = new EventTarget();
  const classes = new Set();
  btn.dataset = {hold:key};
  btn.classList = {add:k=>classes.add(k), remove:k=>classes.delete(k)};
  return [key,btn];
}));
globalThis.window = new EventTarget();
globalThis.document = { querySelectorAll(selector) {
  assert.equal(selector, '[data-hold]');
  return Object.values(buttons);
}};
const input = createInput(() => {});
function emit(name,type='pointerdown') { buttons[name].dispatchEvent(new Event(type)); }
emit('up');emit('left');emit('shift');emit('boost');
assert.deepEqual(input.read(),{throttle:1,spin:1,lift:false,boost:true,shift:true});
emit('up','pointerup'); emit('left','pointercancel'); emit('shift','lostpointercapture'); emit('boost','pointerup');
emit('down');emit('right');emit('lift');
assert.deepEqual(input.read(),{throttle:-1,spin:-1,lift:true,boost:false,shift:false});
window.dispatchEvent(new Event('blur'));
assert.ok(Object.values(input.held).every(state=>!state));
console.log('PASS: 7 HUD pad bindings, simultaneous steering/drift/boost, release, cancel and blur');
