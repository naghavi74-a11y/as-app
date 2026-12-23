/**
 * Hiding the phone's keyboard is not Back (Shahab, 0.18.0). The keyboard's own hide button sits where Back is, and some
 * phones tell the app "Back" as well as closing the keyboard, so the form or the screen behind it closed too. A Back that
 * comes while the keyboard is open, or right after it closed, only belongs to the keyboard.
 *
 * The browser never says "the keyboard is open": it is when a text field has the focus and the page is clearly shorter
 * than the tallest it has been at this width.
 */
const EDITS = /^(text|search|tel|url|email|password|number|)$/;
const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && EDITS.test(el.getAttribute('type') ?? '')));
};
const height = () => (window.visualViewport ? window.visualViewport.height * window.visualViewport.scale : window.innerHeight);

/** A keyboard is at least this tall; the address bar coming and going is less. */
const KEYBOARD = 120;
/** The Back of the hide button arrives within this time after the keyboard is gone (ms). */
const LATE = 450;

let width = 0;
let tallest = 0;
let open = false;
let closedAt = -Infinity;

function look() {
  if (window.innerWidth !== width) {
    width = window.innerWidth;
    tallest = 0;
  }
  const h = height();
  tallest = Math.max(tallest, h);
  const now = tallest - h > KEYBOARD && (open || typing());
  fit(now);
  if (open && !now) closedAt = performance.now();
  open = now;
}

/**
 * Windows fit above the keyboard (Shahab, 0.18.3). Most phones lay the keyboard over the page without making the page
 * shorter, so a form's end and its Save button were under it and could not be scrolled to. While it is open, --vh is the
 * height that can be seen and --vt how far the browser has pushed the page up; `.sheet-backdrop` and other full-screen
 * layers use them (styles.css). `kb-open` = the keyboard is on the screen.
 */
let shownH = 0;
function fit(now: boolean) {
  const root = document.documentElement;
  const vv = window.visualViewport;
  root.classList.toggle('kb-open', now);
  const h = now && vv ? Math.round(vv.height) : 0;
  if (h) root.style.setProperty('--vt', `${Math.max(0, Math.round(vv!.offsetTop))}px`);
  else root.style.removeProperty('--vt');
  if (h === shownH) return;
  shownH = h;
  if (!h) return void root.style.removeProperty('--vh');
  root.style.setProperty('--vh', `${h}px`);
  // The box being typed in stays in view in the shorter window.
  requestAnimationFrame(() => {
    const el = typing() ? document.activeElement : null;
    if (el?.closest('.search-box')) showSearch(el);
    else if (el?.closest('.sheet-body, .onboard')) el.scrollIntoView({ block: 'nearest' });
  });
}

/** With the keyboard open, a search box goes to the top of its form: what is left of the screen is for the answers. */
export function showSearch(near: Element | null) {
  if (document.documentElement.classList.contains('kb-open')) near?.closest('.sheet-body')?.querySelector('.search-box')?.scrollIntoView({ block: 'start' });
}

export function watchKeyboard(): () => void {
  look();
  const vv = window.visualViewport;
  window.addEventListener('resize', look);
  vv?.addEventListener('resize', look);
  vv?.addEventListener('scroll', look);
  document.addEventListener('focusin', look);
  return () => {
    window.removeEventListener('resize', look);
    vv?.removeEventListener('resize', look);
    vv?.removeEventListener('scroll', look);
    document.removeEventListener('focusin', look);
  };
}

/** True when this Back came from hiding the keyboard; the field also loses the focus, so the next Back is a real one. */
export function backIsKeyboard(): boolean {
  look();
  const yes = open || performance.now() - closedAt < LATE;
  if (!yes) return false;
  if (open && typing()) (document.activeElement as HTMLElement).blur();
  open = false;
  closedAt = -Infinity;
  return true;
}
