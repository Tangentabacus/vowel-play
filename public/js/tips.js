/* ---------- tooltips ----------
   Anything with data-tip gets a small tooltip: after a short pause on mouse hover, or when it
   gets keyboard focus. Touch screens don't get hover tips (a tap is an action, not a hover).
   step(el, text) shows the same tooltip as a nudge toward the next thing to do; the game decides
   when (main.js, on the same clock as its word hints). */
const HOVER_DELAY = 450;
const tip = document.createElement('div');
tip.id = 'tip';
tip.className = 'tip';
tip.setAttribute('role', 'tooltip');
tip.hidden = true;
document.body.append(tip);

let timer = 0, anchor = null, stepUntil = 0, stepTimer = 0;

function place(el) {
  const r = el.getBoundingClientRect();
  tip.style.left = '0px'; tip.style.top = '0px';
  const t = tip.getBoundingClientRect();
  const above = r.top - t.height - 10 > 6;
  const x = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
  const y = above ? r.top - t.height - 10 : r.bottom + 10;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
  tip.classList.toggle('below', !above);
  tip.style.setProperty('--ax', Math.max(12, Math.min(t.width - 12, r.left + r.width / 2 - x)) + 'px');
}

function show(el, text, kind = '') {
  if (!el || !text || !el.isConnected) return;
  anchor = el;
  tip.textContent = text;
  tip.className = 'tip ' + kind;
  tip.hidden = false;
  place(el);
  tip.classList.remove('in'); void tip.offsetWidth; tip.classList.add('in');
  if (!kind) el.setAttribute('aria-describedby', 'tip');
}
export function hideTip() {
  clearTimeout(timer); clearTimeout(stepTimer);
  if (anchor) anchor.removeAttribute('aria-describedby');
  anchor = null; stepUntil = 0;
  tip.hidden = true;
}
export function stepShowing() { return performance.now() < stepUntil; }

// A nudge toward the next step (stays up until the player does something, or `ms` passes).
export function step(el, text, ms = 6500) {
  clearTimeout(timer); clearTimeout(stepTimer);
  show(el, text, 'step');
  stepUntil = performance.now() + ms;
  stepTimer = setTimeout(hideTip, ms);
}

const target = (e) => e.target.closest && e.target.closest('[data-tip]');
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || stepShowing()) return;
  const el = target(e);
  if (!el || el === anchor) return;
  clearTimeout(timer);
  if (anchor) hideTip();
  timer = setTimeout(() => show(el, el.dataset.tip), HOVER_DELAY);
});
document.addEventListener('pointerout', (e) => {
  if (e.pointerType !== 'mouse' || stepShowing()) return;
  const el = target(e);
  if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
  clearTimeout(timer);
  if (anchor === el) hideTip();
});
document.addEventListener('focusin', (e) => {
  const el = target(e);
  if (!el || !el.matches(':focus-visible') || stepShowing()) return;
  clearTimeout(timer);
  timer = setTimeout(() => show(el, el.dataset.tip), HOVER_DELAY);
});
document.addEventListener('focusout', () => { if (!stepShowing()) { clearTimeout(timer); if (anchor) hideTip(); } });
// any real input ends a tooltip (and a nudge: the player is doing something)
document.addEventListener('pointerdown', () => hideTip(), { capture: true });
document.addEventListener('keydown', (e) => { if (e.key !== 'Tab') hideTip(); }, { capture: true });
addEventListener('resize', () => { if (anchor && !tip.hidden) place(anchor); });
