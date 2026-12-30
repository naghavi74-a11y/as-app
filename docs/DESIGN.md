# TraWealth design system: "Graphite & Turquoise" (0.12.0)

The look of the app on the web and in the Android app. Everything here is in code:
the tokens are in `app/src/styles/tokens.css` and the components are in `app/src/styles.css`. Change the token, not the screens.
(0.10.0 was "Lapis & Saffron"; Shahab asked for no blue and no yellow. Since 0.34.0 yellow, `--amber*`, has one meaning: a cheque that isn't confirmed in Sayad.)

## One system for every page (0.35.0, Shahab: "as if one designer made it")
Every screen is built from the same parts. Their sizes stand once in `tokens.css` ("The parts of the app"); the rules are Part 8 of `styles.css`. A new screen uses these classes and brings no radius, height, shadow or heading size of its own.

| Part | Look | Classes, code |
|---|---|---|
| Card | 22px corner, 18px inside, hairline, no shadow; also the hero and the vault | `.card`, `.hero`, `.vault`; `--card-r`, `--card-pad` |
| Box with an icon and a name | 18px corner | `.more-tile`, `.choice`, `.op-tile`, `.export-format`, `.wallet-tile`, `.act-list`; `--tile-r` |
| Anything pressed or typed into | 14px corner, 50px high (40 for small ones), flat | `.btn-primary`, `.btn-ghost`, `.input`, `.picker-btn`, `.when-btn`, `.segmented`, `.act-btn`; `--ctl-r`, `--ctl-h`, `--ctl-h-sm` |
| Row of a list | 60px or more: a 40px tile, name (`md`, 700) over a small grey line, amount; one line between rows, none after the last | `.tx-row`, `.list-row`, `.stmt-row`, `.cat-row`; `--row-h`, `--row-pad` |
| Tile behind an icon | rounded square, 40px (32 in headings and dense lists), soft tint with the icon in the colour | `.tx-icon`, `.list-icon`, `.choice-icon`, `.act-icon`, `.cat-icon`, `.bank-badge.is-soft`; `--mark`, `--mark-sm` |
| Round | only people, coins and a picture that stands alone in the middle (64px) | `.avatar`, `.empty`, `.confirm-icon`; `--disc` |
| Icon | Lucide, one line weight; 14, 16, 18, 20, 24 (28 alone) | `--icon-w`; never `strokeWidth` on an icon |

- **Headings:** a tab's page `--fs-h1`; a page with a back arrow, a window or a popup `--fs-h2`; a card or section `h2` = `lg`; a group of rows (a day, "Returned cheques", "Cash and banks") = one small grey label (`.list-title`), red only for something late or returned.
- **Buttons:** one filled button finishes something (Save, Log in, Settle). What a page lets you start stands side by side, unfilled, with the icon in its colour: `<Acts><ActBtn tone="out" | "in" | "buy" …/></Acts>`. "+ Add" is always in the page's head. Delete = `DeleteButton`.
- **Switch between options** (`.segmented`): a groove and a white thumb on every ground (`--track`, `--thumb`); a colour only in the word (Expense red, Income green).
- **A picked box or chip:** turquoise line and soft ground. A field that is still empty has a normal line and grey words; a dashed line means only "a place to add something".
- **A full window is a page:** same ground, same white cards, same head. Small windows (bottom sheet, popup) keep quiet cards.
- **The currency stands after the number** in every row, in Persian on its left.
- Text on red, green or violet buttons = `--on-red`, `--on-mint`, `--on-transfer`.
- Checked by `npx tsx tests/design-system.test.mts`.

## Direction
Persian turquoise (firoozeh) set in dark stone. Calm enough to trust with money, with one bright colour.
**The one bold thing is the Home "vault" card.** Everything around it stays quiet: flat surfaces, hairline borders.

## Colour, 60-30-10
| Share | Role | Token | Light | Dark |
|---|---|---|---|---|
| 60% | Background and surfaces | `--bg`, `--surface`, `--surface-2`, `--line` | #f3f5f4 / #fff / #eaeeed / #dde3e2 | #0d1011 / #161b1d / #212829 / #293133 |
| 30% | Graphite: the vault, the lock, the menu dock, titles, main buttons | `--stone`, `--brand-deep`, `--title`, `--btn` | #171c1f | #1b2224 (main buttons turn turquoise) |
| 10% | Turquoise: the add button, the active-tab marker, links and picked items (`--brand`, its dark shade) | `--accent`, `--accent-ink`, `--brand`, `--brand-soft` | #2fdccc / #04211f / #0a7672 / #daf3f0 | #2fdccc / #04211f / #4fdccd / #143735 |
| meaning | Money (outside 60-30-10, never used for decoration) | `--red` expense, `--mint` income, `--transfer` violet | #cb2323 / #0f7a38 / #7447da | #ff7070 / #58d98a / #b49cff |
| meaning | The two other kinds of "+" | `--invest` bronze (investment), `--people` rose (receivables & payables) | #8a5527 / #b02f78 | #dcae80 / #f08cc0 |
| state | Warning, focus | `--warn`, `--focus` | #a8480f / turquoise | #f5a672 / turquoise |

The rules: every expense, withdrawal or debt increase is red. Income and money owed to you are green. Transfers are violet, never the brand colours.
Turquoise is never the colour of an amount of money. Text on turquoise is `--accent-ink`, never white (contrast).
Every text colour has at least 4.5:1 contrast on its background, in both themes.

## Fits every phone (0.12.0)
- `--u` is one pixel of the 390px-wide design. It grows and shrinks with the phone's width (0.9 to 1.1), and type and spacing are made from it.
- Heights follow the phone's height (`dvh`): the dock (`--nav-h`), sheets, the lock's number pad. A phone on its side gets a side dock.
- `--sa-t/r/b/l` keep everything clear of the notch, the status bar and the gesture bar, in the browser and in the Android app.
- **Nothing scrolls sideways.** Wide tables use `components/FitTable.tsx`: a table when it fits, a stacked list when it doesn't.
  The only exception (Shahab, 0.14.0): Home's accounts and assets are one row each that is swiped (`SwipeRow`), the next tile always peeks in. Long amounts shrink to fit (container units).

## Errors in forms (0.15.0, Ali)
Red box, a circle with "!" and the message under the field; one red-soft line above Save with the first message and how many more. Save is always on.
Messages say what to do next ("Pick a category"), never what the user did wrong. Code: `components/Form.tsx`.

## Text
Say it once. A card has its title and its data, with no line explaining what the card is for. Text under a control is only for an error, a state,
or something about money or safety that the user can't see from the screen.

## Type
- **One font for everything: Vazirmatn** (`--font`; Shahab, 0.28.0; before, titles were in Lalezar). Only size and weight change. No `font-family` in styles.css.
- Titles and big amounts: weight `--fw-title` (800), size `--fs-h1` 25 (screen title, sums) or `--fs-h2` 20.5 (sheet title, smaller sums). Big amounts use close digits
  (`proportional-nums`), numbers in lists stand in columns (`tabular-nums`).
- Scale: `--fs-2xs` 11.5 · `xs` 12.5 · `sm` 13.5 · `md` 15 · `lg` 16.5 · `xl` 19 · `2xl` 24 · `3xl` 30 · `4xl` 40 (px).
- `--fs-field` 16: the smallest text in any box the user types into (iPhone zooms the page below 16px).

## Space, radius, elevation
- Spacing on a 4px grid: `--s-1` 4 … `--s-10` 40, with half steps (`--s-2h` = 10).
- Radius grows with the size of the thing: `--r-xs` 6 for small marks, `sm` 10, `md` 14 for controls, `lg` 18 for tiles, `xl` 22 for cards,
  `2xl` 28 for the hero, sheets and the dock, and `pill` for chips.
- Flat by default. Only floating things are lifted (`--lift`): the dock, sheets, toasts, the vault and the main button.

## Card language (not every card is the same box)
- **Vault** (`.vault`): the Home total only. Graphite with a turquoise glow and coin rings, white text.
- **Hero** (`.hero`): the summary at the top of a detail screen (an account, a person, assets). It has a tinted turquoise background and a big amount.
- **Card** (`.card`): white surface, hairline border, for content lists.
- **Tile** (`.quick-btn`, `.more-tile`, `.wallet-tile`): a small, tappable square with an icon on a tinted disc.
- **Alert** (`.budget-alert`): a red line around a soft red card.
- **Action bar** (`.act-bar`, 0.34.0): the add buttons of a page, under its sums; it stays at the top while the page scrolls. The Upcoming tab has it only while nothing is entered yet (0.35.0).
- **Category rows** (`.cat-row`, 0.34.0): one category per line, its icon on a disc in one of ten colours (`--cat-1`…`--cat-10`), an arrow when it has sub-categories, which open below it.
- **Code boxes** (`.code-boxes`, 0.34.0): the login code; the boxes light up, join and become a check mark once it is accepted.
- **Empty** (`.empty`): a dashed border and the icon on a turquoise disc. It says what to do next.
- Inside a small window (bottom sheet, popup), cards turn quiet (`--surface-2`, no border); in a full window they look as on a page (0.35.0).

## Navigation
- Phones and tablets: a floating graphite dock at the bottom. It has the turquoise add button in the middle, and a turquoise marker slides to the active tab.
- **Computers and tablets show the phone's app, unchanged, in a 430px column in the middle** (Shahab, 0.28.0; like Snapp's web app), with quiet sides (`--surface-2`).
  No screen has a wide layout: never add a `(min-width)` rule. Tokens: `--app-w`, `--side` (free space beside the column, 0 on a phone; every `position: fixed` thing starts
  from it) and `--vw` (1% of the app's width; never write `vw`). A mouse pulls the accounts and assets rows like a finger.

## App lock (0.12.0)
- Setting it up is one full screen (`LockFlow` in `components/Lock.tsx`), one question at a time: choose a PIN, type it again, turn on the fingerprint
  (only when the phone has one), done. The same screen changes the PIN or turns the lock off.
- The number pad sits in the lower part of the screen, under the thumb. On a phone on its side it goes beside the dots.
- On the Security screen the lock is a switch; the fingerprint switch and "Change PIN" stand under it only while it is on (0.38.0).

## Security and backup (0.38.0, Shahab)
- What is still to do (log in, main password, recovery code) is the card on top. Then four groups with a small heading, each one `.act-list`: Account, App lock, Backup, The app. Never a list inside a card.
- A row says one thing and its state under it ("Last backup: …"). A problem is said in red in the row it belongs to.
- Drive or a file is asked in a small window after "Back up now" / "Restore a backup"; never one row for each on the page.
- One "Log out", the last thing on the page, for the account and Google Drive together.

## Motion
Motion answers the user, with one moment on load (the vault's sheen and the total counting up).
- Press: every tappable thing springs to 95% (`--spring`).
- Switch: segmented controls slide a thumb. For Expense / Income / Transfer, the thumb takes the money colour.
- Open: sheets spring up over a blurred backdrop. `details` sections open smoothly to their height.
- Arrive: a new screen's parts settle in from top to bottom, 40ms apart. Screens slide forward or back (View Transitions).
- Data: chart columns rise one after another, lines draw themselves, and bars grow to their value. Numbers being read show a shimmer (`.skeleton`).
- Deleting: `ConfirmPopup` (a small box in the middle: red round icon, the question, what else goes with it, a red and a plain button of equal size);
  a page's own delete button is the last thing on it, full width, with words (`DeleteButton`).
- Confirm: toasts spring in. A successful save shows the turquoise tick (`tone: 'ok'`).
- All of it is off under `prefers-reduced-motion`. No animation blocks a tap.

## Brand
The logo is Shahab's own set of files (30 Dec 2026, 0.38.0), kept as it came in `docs/brand/logo`: **a white T and W with two arrows** running in opposite directions on a blue ground, and the name in script. Its blues are only for
the logo: the app's own colours stay. Never redraw it. Where the name would be too small to read (icons, tabs) only the symbol is used. `docs/brand/make_brand.py` puts the files in place and makes the few the set doesn't have; `docs/brand/render.cjs` draws the PNGs.
| File in `app/public` | From the set | Use |
|---|---|---|
| `brand/tile.svg` (= `icon.svg`) | `3-app-icon/app-icon` | The symbol on its ground, on any background (`<LogoMark>`: login page) |
| `brand/name-on-dark.svg` | `1-logo/horizontal-on-dark` | Symbol and name (`<LogoHorizontal>`: lock screen). No logo in More → About, only the name as text (Shahab) |
| `brand/tab-icon.svg`, `favicon.ico` | `4-web/favicon` | The browser's tab |
| `icon-192/512.png`, `apple-touch-icon.png` | `4-web` | Home screen of the web version |
| `icon-maskable-512.png`, `brand/badge.png` | made from the set | The icon a phone cuts to its own shape; the sign on a notification |
| `link-preview.jpg` | `5-social/link-preview` | The picture of a shared link |
| Android `ic_launcher_*`, `ic_stat_as`, `ic_splash`, `splash.png` | made from the set | Launcher icon (ground, symbol, themed-icon layer), notification sign, start-up picture |

`5-social` and the big icons in `3-app-icon` are for the store pages and social media; the app doesn't use them.

## Accessibility
- Text contrast is AA or better in both themes. Turquoise always carries dark text.
- Focus is always visible (`--focus`: turquoise).
- Touch targets are at least 40px, and main actions are 48px.
- Colour is never the only signal: amounts carry + and −, and tabs carry labels.
- Every motion respects reduced-motion.

## Charts (0.14.0)
- A number that has parts, a direction or a history gets a picture: pie for shares, columns for months and days, a line for net worth, a ring for one percentage.
- Six colours in fixed order (`--c1` … `--c6`), everything smaller is one grey part (`--c-rest`). Checked for colour-blind users in both themes.
  Money in stays green and money out stays red (`--chart-in`, `--chart-out`). Every chart has its numbers beside or under it.
- Charts keep left-to-right time in English and right-to-left in Persian; the numbers of the axis have their own space.

## Start-up (0.24.0)
- 0.25.1 (Shahab): the motion starts only when the app's first screen is complete behind it (data, fonts, pictures; at most 6 seconds); until then the dim symbol waits, breathing softly.
- The symbol waits dim in the middle (Android's own start-up picture is the same, so nothing jumps); the two arrows run in opposite directions, the T grows down, the W is drawn
  up to its tip, the name writes itself, then it fades into the app (about 2 seconds, once per visit, a tap skips it). With "reduce motion" the logo only stands there for a moment.
- The ground is `#071a2b`, the dark the logo set is shown on; the same in `index.html`, the manifest, `styles.xml`, `MainActivity` and `splash.png`.
- The bars of the phone and the browser have that dark until then, the app's graphite after (`lib/intro.ts`, `PhonePlugin.introDone()`).

## Reports (0.14.1)
- A report on the phone is: one big number, its picture, then rows (`components/ReportRows.tsx`: name, a small line under it, the amount at the end).
  Never a table with columns to scroll. What a report shows is decided in `lib/report/screen.ts` (`lookOf()`).
- The picture follows the question (`components/Visuals.tsx`): amounts over time = columns; how a total came to be = waterfall; parts of many = map of boxes;
  better or worse = two-way bars; a balance over time = step line; what is coming = timeline.
- One heat map, the days of spending in Reports → Summary (0.32.0, Shahab), in five colours (`--hot-1` … `--hot-5`: mint, turquoise, violet, magenta, wine), the same in the light and the dark theme, each clearly
  darker than the last, so it reads without seeing colours. A month is a calendar of round spots that grow with the amount; no list of transactions under it.
  Empty cells are neutral grey, and always "less … more" under them. Touch, slide or
  the arrow keys pick a part; its number stands above the picture.
- Summary (0.32.0, Shahab's screenshots): in against out is always the lines of `SumCard`, with the change next to the label and small facts under the total. An account = its closing balance beside its name, then in and out on
  their own lines whose bars compare the two; accounts nothing happened to are folded away. Every row can be tapped (the account's statement, the person).
- A report's page is `--bg` with white cards. Filters live in one sheet and show as chips that can be removed.

## Boxes and small windows (0.14.1)
- Every choice from a list is a `PickField` (accounts `WalletField`, banks `BankField`), never the phone's own list.
- A small choice (time) opens a small window in the middle, not a page.

## The dock (0.15.2)
- 0.29.0 (Shahab's reference): the top edge dips in a soft curve around the add button (`.nav-shape`, `--nav-cut`). The bar still floats with the same round ends; the cut is a mask, the shadow follows it.
- Smaller and pill-shaped (`--nav-h`, `--r-pill`). The add button is a circle whose middle sits on the dock's top edge, so half of it stands out
  (`--nav-out`), with a ring in the page's colour. Content and toasts keep clear of it. On a phone on its side it sits inside.
- A row that can be moved has its handle at the start, before the icon; the actions stay at the end.

## Loans, instalments and trades (0.18.5, Shahab)
- **Long form** = the amount on top, then `FormPart` cards (icon on a turquoise disc + title), one subject each, and one Hero card with the result.
- **Instalment table** (`ScheduleTable`): one row = number in a circle, date with its state under it, amount. Years are small headings. Paid = the whole row
  green with only the word "Paid"; late = red circle, next = turquoise ring. The pencil column is there only while editing.
- **Trade card** (`.trade`): buy = violet with the arrow going in, sale = green with the arrow going out (word + arrow + colour, never colour alone). Quantity
  is the first thing on the other side; then price per unit and fee (quiet), total (bold), and for a sale a strip with profit or loss.
- **Moving parts stay light**: fixed bars are solid (no blur), swipe rows don't snap, and nothing on the page listens to touches with `passive: false`.
- In Persian, a cell or flex item with `.num` runs left to right: put `.num` on a span inside, and margins on its neighbour.

## Loans and instalment purchases (0.31.0, Shahab)
- **List**: one hero (left to pay, then this month), then a card per plan: logo, name, next date, instalment, a bar with one piece per instalment (green paid, red late), what is left. Finished ones are folded.
- **Two tiles** (`.plan-types`): Loan, Instalment purchase; the same tiles start a new one and stand on top of the form. A purchase then asks where (`.plan-shops`): Snapp Pay, DigiPay, another shop.
  Never put the two companies next to Loan. A company's ways of paying = `.way-card`, name and one line of dates and fee.
- **Upcoming** only lists: its three add buttons show while nothing is in it.
- **Page of a plan**: hero, the next instalment (tap = pay), facts, schedule. What isn't known (total, interest) isn't shown.

## Amounts, reminders and cheques (0.19.0, Shahab)
- **Amount field** (`AmountInput`, small ones `.money-box`): the number, its unit, and one "000" button (`ZerosButton`) at the far end. No other buttons; the words below.
- **Reminder** (`RemindField`): four equal tiles in one row, a number (or a bell) over two words.
- **A sum to pay and a sum to receive** (`SumRows`): two full-width rows, red and green, each with its arrow, words and amount on one line; both rows
  have the same text size (`--n` = characters of the longer one).
- **Cheque page** (`.chq-paper`): laid out like the paper cheque: bank and status, amount, words, who, when, Sayad ID. A red or green top edge says pay or receive.
  Under it one main button, the rarer ones smaller, then details, history and Delete.
- **Returned** = the whole row / card on `--red-soft`, a filled red warning sign and the heading "Returned cheques": never colour alone.

## Actions, budgets and alerts (0.20.0, Shahab)
- **List of actions** (`.act-list` + `ActRow`): never a pile of outlined buttons. Icon on a soft disc, words, an arrow when it opens something. Red only for deleting and
  leaving, always last. What can't be done now stays there, grey, with the reason in a few words.
- **Overall limit** (`.budget-total`): the only dial in Budgets; categories keep their bars. Turquoise, red from 85%; the mark on the dial is the 85%.
- **Badge** (`.budget-badge`): a filled red pill with a sign and words, only for "Limit reached".
- **Message on top** (`.budget-pop`): for something that happened and matters now; over every window, 9 seconds, closes with X, a tap opens the page. Everything else stays a toast.

## Month card and choosing SMS (0.21.0, Shahab)
- **Month card** (`.month-sum`): income, expense, net; one amount per line, never boxes side by side. All three amounts share one size (`--n` = characters of the longest). The bars are
  shares of the bigger one of income and expense.
- **Choosing several things** (`.sms-pick`): the whole row is the tick box (24px box, at least 64px high), chosen = `--brand-soft` and a filled tick, never colour alone. Count and sums
  stay in view above the button, and the button says what it will do ("Combine 3 SMS").
- **A row the app filled in** (`.cmb-sms`): short, one line and a small line; the pencil opens its fields.

## Merging accounts (0.22.0, Shahab)
- **One question at a time** (`.merge-q`): bars for the steps, the account's logo and name in the middle, then its balances as big cards (`.merge-opt`: icon, big amount,
  where it is from, a tick). Never a list of several accounts with their choices on one page. Back goes to the account before; what was picked stays.

## Debts and credits (0.27.0, Shahab)
- The list: one `SumCard` (they owe you, you owe, which side you are on), tabs, then a card per group with the same rows as Transactions (`.tx-row`); the letter's disc has the group's colour.
- A person: hero with the side in words + colour, the balance once, then paid and received; Pay / Receive tiles with Settle under them, filled in turquoise (`--accent`) in both themes, only the word, in the middle: no amount, icon or arrow (0.34.1, Shahab; grey when nothing is left); statement rows = arrow, "Paid · what", amount, running balance.
- A tap on a line = a small window in the middle with `ActRow`s. No long press (removed in 0.34.1, Shahab): a tap opens the person, Settle is a visible button.

## Coin and the transaction rows (0.29.0, Shahab)
- **Coin** (`Mascot.tsx`): one soft turquoise shape, two eyes, a small smile; no rim, cheeks or outline. It breathes, blinks and looks aside, and winks while its message is open.
- **A transaction is two lines, never three** (`TxRow.tsx`): what it was and the amount; then account, time, instalment, tags and the fee. Both use the whole row. A long account name is cut first; a tag
  without room is left out.

## Checkboxes (0.32.0, Shahab)
- One look for all: a 24px box with `--r-tick` corners and a 2px `--muted` line, at the start of a full-width row of at least 52px with a hairline frame. The whole row is the target.
- On = filled `--brand` with the mark, and the row gets `--brand-soft` and a `--brand` frame: three signs, never colour alone. Works by itself for every `<input type="checkbox">` in a `.check-row`.
- An on/off setting that is saved at once is a `Switch`, one of several is a `Segmented` or a list, never a checkbox.
