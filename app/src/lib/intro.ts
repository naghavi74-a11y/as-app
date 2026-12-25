import { barsAfterIntro } from './phone';

/** The bars of the browser or phone: the logo's dark during the motion, the app's graphite after it. */
const bars = () => {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#171c1f');
  barsAfterIntro();
};

/** Ends the start-up motion of index.html: when it has played (or on a tap), it fades and the app is there. */
export function endIntro() {
  const el = document.getElementById('intro');
  if (!el) return bars();
  const out = () => {
    if (el.classList.contains('is-out')) return;
    el.classList.add('is-out');
    bars();
    setTimeout(() => el.remove(), 360);
  };
  el.addEventListener('pointerdown', out);
  const played = Promise.all((el.getAnimations?.({ subtree: true }) ?? []).map((a) => a.finished)).catch(() => undefined);
  // With "reduce motion" nothing plays: the logo stands still for a moment. Never longer than 2.5 seconds.
  Promise.race([played.then(() => new Promise((r) => setTimeout(r, 180))), new Promise((r) => setTimeout(r, 2500))]).then(out);
}
