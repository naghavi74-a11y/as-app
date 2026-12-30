/**
 * The TraWealth brand: Shahab's logo set of 30 Dec 2026 (0.38.0), kept in docs/brand/logo and put in public/brand by docs/brand/make_brand.py;
 * see docs/DESIGN.md for when to use which one.
 */
const src = (f: string) => `${import.meta.env.BASE_URL}brand/${f}`;

/** The symbol on its blue ground, like the app's icon. Reads on light and dark backgrounds. */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return <img className={'logo-mark' + (className ? ' ' + className : '')} src={src('tile.svg')} width={size} height={size} alt="" aria-hidden="true" />;
}

/** The symbol + the name in script, for dark grounds only (the lock screen). */
export function LogoHorizontal({ height = 36 }: { height?: number }) {
  return <img className="logo-h" src={src('name-on-dark.svg')} height={height} alt="TraWealth" />;
}
