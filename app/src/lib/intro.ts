/**
 * The start-up motion of index.html (0.25.1, Shahab: "the app screen loads completely first, then the logo animation begins").
 * The logo waits, dim, while the app gets ready behind it; then its motion plays from the beginning; then it fades and the app
 * is there. What should be seen or asked only after it (the total rolling up, the fingerprint) waits for `introOver()`.
 */

/** The screen is ready when nothing was added to it for this long. */
const QUIET = 250;
/** The longest wait for the screen: a phone that never gets quiet still sees its app. */
const LONGEST = 6000;

let done: () => void = () => undefined;
const over = typeof document !== 'undefined' && document.getElementById('intro') ? new Promise<void>((r) => { done = r; }) : Promise.resolve();
/** Resolves when the motion has ended (at once when there is none, on a reload). */
export const introOver = () => over;

const onScreen = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
};

/**
 * The first screen, whichever it is (Home, the lock…), stands complete: the user's data was read, nothing new comes in, fonts and
 * pictures are there, and the phone has time again, so the motion doesn't stumble. Counted in frames: a page in the background waits.
 */
function screenReady(root: HTMLElement, data: Promise<unknown>): Promise<void> {
  return new Promise((ready) => {
    const start = performance.now();
    let changed = start;
    let read = false;
    let before = start;
    let smooth = 0;
    const seen = new MutationObserver(() => { changed = performance.now(); });
    seen.observe(root, { childList: true, subtree: true });
    data.catch(() => undefined).then(() => { read = true; changed = performance.now(); });
    const frame = () => {
      const now = performance.now();
      smooth = now - before < 60 ? smooth + 1 : 0;
      before = now;
      const still = read && root.childElementCount > 0 && smooth >= 5 && now - changed > QUIET;
      if ((still && document.fonts?.status !== 'loading' && [...root.querySelectorAll('img')].every((i) => i.complete || !onScreen(i))) || now - start > LONGEST) {
        seen.disconnect();
        ready();
      } else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** Plays the motion once the screen behind it is ready, then takes it away; a tap ends it. `onEnd`: the app is coming into view. */
export function playIntro(data: Promise<unknown>, onEnd: () => void) {
  const end = () => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#171c1f'); // the browser's bars: the app's graphite
    onEnd();
    done();
  };
  const el = document.getElementById('intro');
  if (!el) return end();
  const out = () => {
    if (el.classList.contains('is-out')) return;
    el.classList.add('is-out');
    end();
    setTimeout(() => el.remove(), 360);
  };
  el.addEventListener('pointerdown', out);
  screenReady(document.getElementById('root')!, data).then(() => {
    if (el.classList.contains('is-out')) return;
    el.classList.add('is-go');
    const played = Promise.all((el.getAnimations?.({ subtree: true }) ?? []).map((a) => a.finished)).catch(() => undefined);
    // With "reduce motion" nothing plays: the logo stands still for a moment. Never longer than 2.5 seconds.
    Promise.race([played.then(() => new Promise((r) => setTimeout(r, 180))), new Promise((r) => setTimeout(r, 2500))]).then(out);
  });
}
