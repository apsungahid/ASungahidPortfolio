// Motion and feedback, shared by the public site and the admin (the look is in css/motion.css).
// The rule: the more often something is used, the less it moves. Tabs, menus and stepping through photos
// stay instant; rarer moments (opening the viewer, a dialog, a finished Save) get a short animation.
// With "reduce motion" on nothing grows, slides or stretches: the same moments fade instead.
import { h, reducedMotion } from './util.js';

const OUT = 'cubic-bezier(.2, .8, .2, 1)';

// ---- staged focus: a popup shows first, then the focus ring lands ----
// The focus itself moves at once (for the keyboard and screen readers); only its ring waits.
export function stageFocus(el, ms = 180) {
  if (!el) return;
  el.classList.add('stage-wait');
  el.focus({ preventScroll: true });
  setTimeout(() => el.classList.remove('stage-wait'), reducedMotion() ? 0 : ms);
}

// ---- pulse to confirm: one quick ring ----
export function pulse(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove('pulse');
  void el.offsetWidth; // start again when pressed twice
  el.classList.add('pulse');
}
document.addEventListener('animationend', e => { if (e.animationName === 'pulse-ring') e.target.classList.remove('pulse'); });
// Action buttons. Not the small arrows and tabs, which are pressed over and over.
document.addEventListener('click', e => {
  const b = e.target.closest?.('.b:not(.icon), .btn');
  if (b && !b.disabled) pulse(b);
});

// ---- rubber band: past the top or end the page stretches a little and springs back ----
// Mouse wheel and touchpad. Phones, tablets and Macs already do this themselves.
const NATIVE_BOUNCE = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
const MAX = 36, GIVE = 160; // furthest stretch in px, and how much scrolling gets close to it
// A box that scrolls by itself, or the map, keeps the wheel for itself.
function ownsWheel(node) {
  for (; node && node !== document.body; node = node.parentElement) {
    if (node.classList?.contains('leaflet-container')) return true;
    if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return true;
  }
  return false;
}
export function rubberBand(page, blocked = () => false) {
  if (NATIVE_BOUNCE || !page) return;
  let pull = 0, timer = 0;
  const settle = () => { pull = 0; page.classList.add('band-back'); page.style.transform = ''; };
  page.addEventListener('transitionend', e => { if (e.target === page) page.classList.remove('band-back'); });
  window.addEventListener('wheel', e => {
    if (e.defaultPrevented || e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (reducedMotion() || blocked() || document.querySelector('dialog[open]') || ownsWheel(e.target)) return;
    const se = document.scrollingElement;
    const past = (e.deltaY < 0 && se.scrollTop <= 0) || (e.deltaY > 0 && se.scrollTop + window.innerHeight >= se.scrollHeight - 1);
    if (!past) { if (pull) settle(); return; }
    pull -= e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // lines to pixels
    const stretch = Math.sign(pull) * MAX * (1 - Math.exp(-Math.abs(pull) / GIVE));
    page.classList.remove('band-back');
    page.style.transform = `translateY(${stretch.toFixed(1)}px)`;
    clearTimeout(timer); timer = setTimeout(settle, 120);
  }, { passive: true });
}
// The same for a sideways carousel: one small give when asked to go past its first or last panel.
export function nudge(el, dir) {
  if (reducedMotion() || el.getAnimations().length) return;
  el.animate([{ transform: 'none' }, { transform: `translateX(${-dir * 28}px)`, offset: .35 }, { transform: 'none' }], { duration: 420, easing: OUT });
}

// ---- grow an element from one box to another (rects from getBoundingClientRect) ----
export function growFrom(el, from, to, ms = 340) {
  return el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, transformOrigin: '0 0' },
    { transform: 'none', transformOrigin: '0 0' }], { duration: ms, easing: OUT });
}

// ---- Doherty threshold: work that takes over 400 ms shows a bar at the top and a spinner on the pressed button ----
const DOHERTY = 400;
let pending = 0, showTimer = 0, stopTimer = 0, bar = null, pressed = null, spinning = null;
document.addEventListener('click', e => { const b = e.target.closest?.('button'); if (b) pressed = { b, at: Date.now() }; }, true);
document.addEventListener('submit', e => { if (e.submitter) pressed = { b: e.submitter, at: Date.now() }; }, true);
function showBusy() {
  if (!bar) { bar = h('div', { class: 'busy-bar', 'aria-hidden': 'true' }); document.body.append(bar); void bar.offsetWidth; }
  // Inside an open dialog the page (and a bar in it) is covered, so the bar goes into the dialog.
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (bar.parentNode !== host) host.append(bar);
  bar.classList.add('on');
  if (pressed && pressed.b.isConnected && Date.now() - pressed.at < 2000 && !pressed.b.matches('.tab, .icon')) { spinning = pressed.b; spinning.classList.add('is-busy'); }
}
function hideBusy() {
  clearTimeout(showTimer); showTimer = 0;
  if (bar) { bar.classList.remove('on'); if (bar.parentNode !== document.body) document.body.append(bar); }
  if (spinning) { spinning.classList.remove('is-busy'); spinning = null; }
}
// Wraps a request. A Save and the reload right after it count as one wait.
export function busyWhile(promise) {
  pending++; clearTimeout(stopTimer);
  if (!showTimer) showTimer = setTimeout(showBusy, DOHERTY);
  const done = () => { if (--pending === 0) stopTimer = setTimeout(hideBusy, 60); };
  promise.then(done, done);
  return promise;
}
