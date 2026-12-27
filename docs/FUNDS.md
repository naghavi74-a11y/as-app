# Kinds of funds and their trading fees

What the app calls a fund's kind is the official type at FIPIRAN, the fund site of the Securities and Exchange Organization (SEO). Nothing is guessed: a fund that can't be told is asked.
Checked on 26 Dec 2026 (5 Dey 1405): of the 361 symbols in FIPIRAN's live list, 349 are in the app under the same symbol and none has another kind. The others are six funds FIPIRAN writes with another symbol than the
exchange (پایش = دینا, ثابت اکسیژن = روال, اکسیژن = رواج, جام = جام طلا, سحرخیز = سافرون, زرایران = زریران), three venture funds (تهران1, تهران2, آتی1) that are told by their name, and three symbols written for two funds
(اطلس, افق ملت, and نگین: at the exchange it is «زمین و ساختمان نگین شهرری», the gold fund is «نگین فارس»).

## The kinds

| Kind (`FundKind`) | FIPIRAN type | What it holds | What sets it apart | Examples |
|---|---|---|---|---|
| Fixed income `fixed` | 4 | Mostly bonds, bank deposits and treasury bills; a small part in shares | Lowest risk; the price rises slowly or a profit is paid each month | کمند، پارند، ارمغان |
| Equity `equity` | 6 | Mostly shares (at least 70%) of many companies | Moves with the share market | آگاس، اطلس |
| Equity, leveraged `leveraged` | 22 | Shares, bought partly with the money of the fund's "ordinary" units | The traded ("premium") units gain and lose more than the market | جهش، اهرم، توان |
| Equity, sector `sector` | 21 | Shares of one industry | Depends on that industry alone | دارا یکم، پالایش |
| Equity, index `index` | 23 | The shares of an index, in the same proportions | Follows the index, nobody picks shares | آرام، هم وزن |
| Commodity `commodity` | 5 | Deposit certificates of the commodity exchange: gold, silver, saffron and others | Follows the price of the goods (and the dollar), not of shares | طلا، عیار، سافرون، نهال |
| Mixed `mixed` | 7 | About half shares (40 to 60%), the rest fixed income | Between equity and fixed income | شیلد، آسام |
| Capital guaranteed `guaranteed` | 24 | Mostly shares, with a guarantor | The guarantor covers a loss of the first capital, under the fund's own conditions | ضمان، گارانتی |
| Real estate `estate` | 18, 14 | Buildings and land, rent and sales | Follows property prices | کلید، دانیک |
| Fund of funds `fof` | 17 | Units of other funds | Spread over several funds | صنم، خوشه |
| Venture `venture` | 12 | Start-ups | High risk, years until a result, few trades | رویش، پیشرفت |
| Private equity `private` | 16 | Companies that aren't on the exchange | Grows a company and sells it, few trades | ثروت، کمان |
| Project `project` | 13 | One project, such as a power plant | Its result is the project's | سولار، پرند |

Leveraged, sector and index funds are equity funds at the SEO too (their type names start with «در سهام»).
FIPIRAN's other types have no traded units: 11 market making, 25 supplementary pension, 0 and 19 inactive.

The sources give the share limits differently: for fixed income one page says under 10% shares (rule of Ordibehesht 1402), Farabi says 70 to 90% in bonds and deposits; for mixed funds 40 to 60% shares, Farabi 60%.
The app doesn't use these numbers; the kind always comes from FIPIRAN.

## The fee of each kind

Percent of the trade, buy / sell, for trades since Aban 1404. Only a suggestion: the form always lets the user type what the broker's statement says.

| What is traded | Buy | Sell | How sure |
|---|---|---|---|
| Equity, leveraged, sector, index | 0.232 | 0.2375 | The guide Shahab sent, Farabi, Fardaname |
| Fixed income | 0.0375 | 0.0375 | The guide, Farabi, Fardaname, Hafez, Charisma (7 Azar 1405) |
| Mixed, capital guaranteed | 0.1215 | 0.13225 | The guide, Farabi; Fardaname for both kinds |
| Commodity | 0.12 | 0.12 | The guide, Farabi, Fardaname, Ebidar |
| Real estate | 0.03625 | 0.03625 | **Estimate**: twice the old rate |
| Fund of funds | 0.1135 | 0.1135 | **Estimate**: twice the old rate |
| Venture, private, project | 0.217 | 0.217 | **Estimate**: twice the old rate |
| Shares, Tehran exchange | 0.3712 | 0.88 | The guide, Farabi (0.5% tax is in the sale) |
| Shares, Farabourse | 0.3632 | 0.88 | The guide |

- **Not settled:** Ebidar (16 Azar 1405) gives slightly lower numbers: equity 0.2245 / 0.23, mixed 0.1175 / 0.12625, fixed income 0.036875. A table at Aseman has the same fixed-income number, while its text says 0.0375.
  The app keeps the numbers most pages give; the difference is at most 7,500 Toman on a trade of 100 million. A real broker's statement would settle it.
- A change of the fixed-income fee on 18 Mehr 1405 is mentioned in the guide; no page confirms it.

## How the app decides (`app/src/lib/tse-kind.ts`)
1. The symbol is in `app/src/data/funds.ts` or `shares.ts`: that kind (shares also say Tehran exchange or Farabourse).
2. A new symbol: the exchange's own name of it ("…-اهرمی", "…-د", "ص.س.املاک…").
3. The name says nothing: the form asks, nothing is chosen for the user.

The fee comes from the kind (`feeKindOf()` in `trade-fees.ts`). Assets saved with a wrong kind by older versions are put right when the app starts (`rightKind()` in `unify()`); fees of trades already recorded are not changed.

## To bring the list up to date
- FIPIRAN: `https://www.fipiran.ir/services/fund/fundcompare` (POST, body `{}`) gives `fundType`, `smallSymbolName` and `insCode`; `…/fundtype` (GET) the names of the types. It answers only from Iran.
  Match by `insCode`, never by the symbol alone. Names and symbols of the exchange: tsetmc.com.
- Change `funds.ts` / `shares.ts` and set `LISTED` to that day, then run `npx tsx tests/fund-kinds.test.mts` in `app/`.

Sources: fipiran.ir · tsetmc.com · irfarabi.com/amoozin/fund-investment-fee and /types-of-investment-funds · fardaname.com/investment-fund-fees-1405 · ebidar.com/education/investment-fund-fee · asemanamc.com/fixed-income-fund-fees ·
learning.emofid.com/reduction-of-trading-fees (the old rates) · hamedsaghafi.com/fa/stock-trading-fee and /investment-funds · the fee guide Shahab sent.
