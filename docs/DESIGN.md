# A&S design system: "Lapis & Saffron" (Part 7, 0.10.0)

The look of the app on the web and in the Android app. Everything here is in code:
the tokens are in `app/src/styles/tokens.css` and the components are in `app/src/styles.css`. Change the token, not the screens.

## Direction
Persian tilework: deep lapis-lazuli blue with gold flecks, and saffron yellow. The app is for young Iranians,
so it should feel warm and a little playful (the Coin mascot, the poster-style titles) but still be calm enough to trust with money.
**The one bold thing is the Home "vault" card.** Everything around it stays quiet: flat surfaces, hairline borders.

## Colour, 60-30-10
| Share | Role | Token | Light | Dark |
|---|---|---|---|---|
| 60% | Background and surfaces | `--bg`, `--surface`, `--surface-2`, `--line` | #eef1f9 / #fff / #e8ecf7 / #dce1f0 | #0b0e2a / #151a40 / #1e2452 / #272e60 |
| 30% | Brand lapis: the vault, the menu dock, titles, links, picked items, hero cards | `--lapis-deep`, `--lapis`, `--lapis-soft` | #161d63 / #2b3bb8 / #e3e7fb | #1b2276 / #8f9cff / #232a63 |
| 10% | Saffron accent: **only** the add button, main buttons, the active-tab marker, the toast tick | `--saffron`, `--saffron-ink`, `--saffron-soft` | #ffb21e / #2a1a00 / #fff1d1 | #ffc23d |
| meaning | Money (outside 60-30-10, never used for decoration) | `--red` expense, `--mint` income, `--transfer` violet | #e03131 / #0f9f74 / #7357f0 | #ff6b6b / #34d39e / #a993ff |
| meaning | The two other kinds of "+" (0.10.3) | `--invest` ochre (investment), `--people` teal (receivables & payables) | #a25f00 / #0b7489 | #f0b453 / #4cc3dc |
| state | Warning, focus | `--warn`, `--focus` | #a15c00 / lapis | #f0b34a / saffron |

The rules: every expense, withdrawal or debt increase is red. Income and money owed to you are green. Transfers are violet, never the brand colours.
Text on saffron is `--saffron-ink`, never white (contrast).

## Type
- **Vazirmatn** (`--font`) for all reading text and numbers in lists.
- **Lalezar** (`--display`), the Tehran cinema-poster face, only for screen titles, sheet titles, the date on Home,
  big amounts (the vault, hero cards, the amount being typed) and empty-state headings. It is bundled from npm, so it works offline.
- Scale: `--fs-2xs` 11.5 · `xs` 12.5 · `sm` 13.5 · `md` 15 · `lg` 16.5 · `xl` 19 · `2xl` 24 · `3xl` 30 · `4xl` 40 (px).
- `--fs-field` 16: the smallest text in any box the user types into (iPhone zooms the page below 16px).

## Space, radius, elevation
- Spacing on a 4px grid: `--s-1` 4 … `--s-10` 40, with half steps (`--s-2h` = 10).
- Radius grows with the size of the thing: `--r-xs` 6 for small marks, `sm` 10, `md` 14 for controls, `lg` 18 for tiles, `xl` 22 for cards,
  `2xl` 28 for the hero, sheets and the dock, and `pill` for chips.
- Flat by default. Only floating things are lifted (`--lift`): the dock, sheets, toasts, the vault and the main button.

## Card language (not every card is the same box)
- **Vault** (`.vault`): the Home total only. Lapis stone, khatam tile pattern, gold flecks, white text.
- **Hero** (`.hero`): the summary at the top of a detail screen (an account, a person, assets). It has a tinted lapis background and a Lalezar amount.
- **Card** (`.card`): white surface, hairline border, for content lists.
- **Tile** (`.quick-btn`, `.more-tile`, `.wallet-tile`, `.cat-tile`): a small, tappable square with an icon on a tinted disc.
- **Alert** (`.budget-alert`): a red edge fading into the card.
- **Empty** (`.empty`): a dashed border and the icon on a lapis disc. It says what to do next.
- Inside a sheet, cards turn quiet (`--surface-2`, no border).

## Navigation
- Phones and tablets: a floating lapis dock at the bottom. It has the saffron add button in the middle, and a saffron marker slides to the active tab.
- 900px and wider: the dock becomes a side rail with the logo, and the content gets wider.
- 1180px and wider: Home has two columns. The money is on one side, and what needs attention (due, alerts, recent) is on the other.

## Motion
Motion answers the user, with one moment on load (the vault's sheen and the total counting up).
- Press: every tappable thing springs to 95% (`--spring`).
- Switch: segmented controls slide a thumb. For Expense / Income / Transfer, the thumb takes the money colour.
- Open: sheets spring up over a blurred backdrop. `details` sections open smoothly to their height.
- Arrive: a new screen's parts settle in from top to bottom, 40ms apart. Screens slide forward or back (View Transitions).
- Data: chart columns rise one after another, lines draw themselves, and bars grow to their value. Numbers being read show a shimmer (`.skeleton`).
- Confirm: toasts spring in. A successful save shows the saffron tick (`tone: 'ok'`).
- All of it is off under `prefers-reduced-motion`. No animation blocks a tap.

## Brand
The mark is the **"&" coin**: a saffron coin with a minted dotted rim and a lapis "&". The "&" is the "and" in A&S (Ali & Shahab).
The coin ties it to money and to Coin, the mascot. Files are in `app/public/brand`, made by `docs/brand/make_brand.py`, and the PNGs come from `docs/brand/render.cjs`.
| File | Use |
|---|---|
| `mark.svg` | The mark alone, on any background (`<LogoMark>`) |
| `logo-horizontal-light.svg` / `-dark.svg` | Mark and wordmark on light or dark (`<LogoHorizontal tone>`) |
| `logo-horizontal-mono.svg`, `mark-mono-dark.svg`, `mark-mono-light.svg` | One colour, for print and stamps |
| `app-icon.svg` (= `public/icon.svg`), `favicon.svg` | App icon, and the browser tab icon (simpler, no rim) |
| `public/icon-192/512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | PWA and iPhone home screen |
| Android `mipmap-*/ic_launcher*.png`, `drawable-v24/ic_launcher_foreground.xml`, `drawable/ic_launcher_monochrome.xml`, `drawable*/splash.png` | Launcher icon, adaptive icon (lapis background, coin foreground, themed-icon layer) and splash screens |

## Accessibility
- Text contrast is AA or better in both themes. Saffron always carries dark text.
- Focus is always visible (`--focus`: lapis in light, saffron in dark).
- Touch targets are at least 40px, and main actions are 48px.
- Colour is never the only signal: amounts carry + and −, and tabs carry labels.
- Every motion respects reduced-motion.
