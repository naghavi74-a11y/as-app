/**
 * The TraWealth brand (0.24.0): the T and W with two arrows and the name in script, Shahab's final logo. The files live in public/brand (made by
 * docs/brand/make_brand.py); see docs/DESIGN.md for when to use which one.
 */
const src = (f: string) => `${import.meta.env.BASE_URL}brand/${f}`;

/** The mark alone: the tile. Reads on light and dark backgrounds. */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return <img className={'logo-mark' + (className ? ' ' + className : '')} src={src('mark.svg')} width={size} height={size} alt="" aria-hidden="true" />;
}

/** The symbol + the name in script. `tone` = the background it sits on. */
export function LogoHorizontal({ height = 36, tone = 'light' }: { height?: number; tone?: 'light' | 'dark' }) {
  return <img className="logo-h" src={src(tone === 'dark' ? 'logo-horizontal-dark.svg' : 'logo-horizontal-light.svg')} height={height} alt="TraWealth" />;
}
