/**
 * "Update" on the Security screen (0.30.0, Shahab): the places the newest app can be got from. Myket first; direct download
 * is shown and gets connected later.
 */
import { openOutside } from './phone';
import { isAndroidApp } from './sms-native';

/**
 * The app's own page on Myket, as copied from the browser: https://myket.ir/app/<app id>. Empty = not there yet: the row says
 * "Coming soon". Filling it in is all that is left to do.
 */
export const MYKET_PAGE = '';

/** The addresses to try, best first: the Myket app right on our page (Myket's own `myket://details` link), then its web page. */
export function myketLinks(page: string): string[] {
  const id = page.match(/^https:\/\/(?:www\.)?myket\.ir\/app\/([\w.]+)/)?.[1];
  return id ? [`myket://details?id=${id}`, page] : [];
}

/** False when nothing on the phone could open it. */
export async function openMyket(page = MYKET_PAGE): Promise<boolean> {
  const links = myketLinks(page);
  if (!links.length) return false;
  if (isAndroidApp()) return openOutside(links);
  // A browser can't tell whether the Myket app is there, so it gets the web page (which offers the app itself).
  window.open(page, '_blank', 'noopener');
  return true;
}
