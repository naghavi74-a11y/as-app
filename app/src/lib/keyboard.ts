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
  if (open && !now) closedAt = performance.now();
  open = now;
}

export function watchKeyboard(): () => void {
  look();
  const vv = window.visualViewport;
  window.addEventListener('resize', look);
  vv?.addEventListener('resize', look);
  document.addEventListener('focusin', look);
  return () => {
    window.removeEventListener('resize', look);
    vv?.removeEventListener('resize', look);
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
