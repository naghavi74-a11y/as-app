/**
 * The TraWealth brand: Shahab's logo set of 30 Dec 2026 (0.38.0), kept in docs/brand/logo and put in public/brand by docs/brand/make_brand.py;
 * see docs/DESIGN.md for when to use which one.
 */
const src = (f: string) => `${import.meta.env.BASE_URL}brand/${f}`;

/** The symbol on its blue ground, like the app's icon. Reads on light and dark backgrounds. */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return <img className={'logo-mark' + (className ? ' ' + className : '')} src={src('tile.svg')} width={size} height={size} alt="" aria-hidden="true" />;
}

/** The symbol + the name in script. `tone` = the background it sits on; `theme` = the app's own, light or dark. */
export function LogoHorizontal({ height = 36, tone = 'theme' }: { height?: number; tone?: 'light' | 'dark' | 'theme' }) {
  const img = (on: 'light' | 'dark', cls = '') => <img className={'logo-h' + cls} src={src(`name-on-${on}.svg`)} height={height} alt="TraWealth" />;
  // Both are in the page and the theme shows one (styles.css): the theme can also be the phone's own.
  return tone === 'theme' ? <>{img('light', ' is-for-light')}{img('dark', ' is-for-dark')}</> : img(tone);
}
