const byId = id => document.getElementById(id);
const menu = byId('utilities');
const more = byId('moreBtn');
const compact = matchMedia('(max-width: 1050px)');
const open = () => more.getAttribute('aria-expanded') === 'true';
function setOpen(value) {
  more.setAttribute('aria-expanded', String(value));
  menu.classList.toggle('expanded', value);
}
more.addEventListener('click', () => {
  if (!byId('tune').hidden) byId('tuneBtn').click();
  setOpen(!open());
});
compact.addEventListener('change', () => setOpen(false));
document.addEventListener('pointerdown', event => {
  if (!menu.contains(event.target) && !more.contains(event.target)) setOpen(false);
});
document.addEventListener('focusin', event => {
  if (!menu.contains(event.target) && event.target !== more) setOpen(false);
});
menu.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target || ['mapBtn','camBtn','muteBtn'].includes(target.id)) return;
  setOpen(false);
});
function closeTune() {
  if (!byId('tune').hidden) byId('tuneBtn').click();
  (compact.matches ? more : byId('tuneBtn')).focus();
}
byId('tuneClose').addEventListener('click', closeTune);
// Prevent Enter on a focused control from also restarting the game.
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('.cars.open,.driver-card:not([hidden])')) {
    if (open()) { setOpen(false); more.focus(); }
    else if (!byId('tune').hidden) closeTune();
    else return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }
  if (event.target.closest?.('.bar button, .panel button, .retry') && event.key === 'Enter') {
    event.stopPropagation();
  }
}, true);
const pause = byId('pauseBtn');
function updatePause() { pause.title = pause.textContent.trim() + ' (P)'; }
new MutationObserver(updatePause).observe(pause, {childList:true});
