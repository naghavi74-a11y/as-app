/**
 * One Back for the whole app (Shahab, 0.14.1): the phone's Back button, the browser's Back, the swipe and the arrows on
 * the screen all do the same thing, step by step: the newest open window closes first (a report, a form, a list), then
 * the screen before it comes back where it was left. Before this only screens were in the browser's history, so Back
 * inside a report jumped to the tab before Reports.
 *
 * How: every open window adds one entry to the history ("guard", `asDepth` = how many windows are open). Back removes a
 * guard and closes its window; a window closed by its own button takes its guard back. `asTab` = the bottom tab a screen
 * was opened from, `asIndex` = how many screens were opened before it, `asY` = how far it was scrolled.
 */
import { useEffect, useRef, useState } from 'react';
import { backIsKeyboard, watchKeyboard } from './keyboard';

interface AppState { asDepth?: number; asTab?: string; asIndex?: number; asY?: number }
export const appState = (): AppState => (history.state ?? {}) as AppState;
/** Changes what is kept with the current history entry. */
export const keepState = (x: AppState) => history.replaceState({ ...appState(), ...x }, '');

const windows: { close: () => void }[] = [];
export const openWindows = () => windows.length;
const depth = () => appState().asDepth ?? 0;

/** A step back of our own is on its way (its popstate must not close anything). */
let stepping = false;
let waiting: (() => void)[] = [];
let timer = 0;
/** The app itself asked for this Back (its arrow, or the phone's button after its own check). */
let own = false;
/** A Back that only hid the keyboard is being taken back: the screen must not move. */
let undoing = false;
export const undoingBack = () => undoing;
/** Back asked for by the app: always a real one. Guards of windows that just closed are passed too, or a page that leaves
 *  right after its "Delete this?" box would stay where it is (0.20.0). */
export function goBack() {
  own = true;
  history.go(-1 - Math.max(0, depth() - windows.length));
}

/** Makes the number of guards the same as the number of open windows. */
function settle() {
  if (stepping) return;
  const want = windows.length;
  const have = depth();
  for (let i = have + 1; i <= want; i++) history.pushState({ ...appState(), asDepth: i }, '');
  if (want < have) {
    stepping = true;
    history.go(want - have);
    // The browser didn't answer (nothing there to go back to): carry on.
    window.setTimeout(() => stepping && arrived(), 500);
  }
}
function arrived() {
  stepping = false;
  undoing = false;
  const run = waiting;
  waiting = [];
  run.forEach((f) => f());
  plan();
}
/** Soon, once React has closed and opened what it is busy with: a window replaced by another keeps its guard. */
const plan = (ms = 30) => {
  window.clearTimeout(timer);
  timer = window.setTimeout(settle, ms);
};
/** Runs now, or right after a step back that is still on its way. */
export const whenSettled = (f: () => void) => (stepping ? void waiting.push(f) : f());

export function startBack(): () => void {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const onPop = () => {
    if (stepping) return arrived();
    const asked = own;
    own = false;
    // Hiding the keyboard is not Back (Shahab, 0.18.0): one step forward again, nothing closes.
    if (!asked && backIsKeyboard()) {
      stepping = undoing = true;
      history.forward();
      window.setTimeout(() => stepping && arrived(), 500);
      return;
    }
    const d = depth();
    if (d < windows.length) [...windows.slice(d)].reverse().forEach((w) => w.close());
    // A window that stays (it only went one step back inside itself) gets its guard again.
    plan(120);
  };
  window.addEventListener('popstate', onPop);
  const offKeyboard = watchKeyboard();
  plan();
  return () => {
    window.removeEventListener('popstate', onPop);
    offKeyboard();
  };
}

/** While `open`, Back calls `close` instead of leaving the screen. */
export function useBackClose(open: boolean, close: () => void) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    if (!open) return;
    const w = { close: () => ref.current() };
    windows.push(w);
    plan();
    return () => {
      windows.splice(windows.indexOf(w), 1);
      plan();
    };
  }, [open]);
}

const kept = new Map<string, unknown>();
/** Like useState, but the screen finds it again when it is shown the next time (the tab or month it was on). */
export function useKept<T>(key: string, first: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : first));
  return [v, (x: T) => { kept.set(key, x); set(x); }];
}
