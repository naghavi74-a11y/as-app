import Dexie, { type Table } from 'dexie';
import { bankByCard, bankByCode, defaultBankName, MERGED_BANKS, MERGED_NAMES } from '../data/banks';
import { EXPENSE_TREE, INCOME_TREE, TRANSFER_FEE_CATEGORY, type CatSeed } from '../data/categories';
import { recognize } from './crypto/recognize';
import { EVM_NETS } from './crypto/networks';
import type { Bal, CustomToken } from './crypto/readers';
import type { FailKind } from './crypto/net';
import type { TransferType } from './bank-fees';
import { exactPlan, paidByPlan } from './plan-exact';
import { senderKey } from './sms';
import { venueByName } from '../data/venues';
import type { FundKind } from '../data/assets';

/** 'asset' (0.9.7): something owned that has a market price (gold, coins, currencies, stocks, funds, bonds…). */
/** 'exchange' / 'broker' (0.18.0, Shahab): hold cash (their ledger balance) and coins / stocks at the same time (lib/trade.ts). */
export type WalletType = 'cash' | 'bank' | 'digital' | 'asset' | 'exchange' | 'broker';

/** Accounts with money in them (what is paid from / into). Digital wallets and assets are valued at market. */
export const isMoney = (w: { type: WalletType }) => w.type === 'cash' || w.type === 'bank' || isVenue(w);
/** An exchange or broker: its cash is money, what it holds is valued like any other asset. */
export const isVenue = (w: { type: WalletType }) => w.type === 'exchange' || w.type === 'broker';
/** The money Home's total counts: cash and bank accounts. Cash at an exchange or broker is not in it (Shahab, 0.18.5). */
export const inHomeTotal = (w: { type: WalletType }) => isMoney(w) && !isVenue(w);
/** Coins can be kept here. */
export const holdsCoins = (w: { type: WalletType }) => w.type === 'digital' || w.type === 'exchange';
/** The order of the kinds of account on Home (Shahab, 0.18.4): cash, banks, exchanges and brokers, then digital wallets. */
export const accountRank = (w: { type: WalletType }) => (w.type === 'cash' ? 0 : w.type === 'bank' ? 1 : isVenue(w) ? 2 : 3);
/** Is this account cash? No bank takes a fee from cash, so no fee is asked for it (Shahab, 22 Dec). */
export const isCash = (wallets: { id: string; type: WalletType }[], id: string) => wallets.find((w) => w.id === id)?.type === 'cash';

/** Where an asset's live price comes from (0.9.7). */
export type AssetSource =
  /** tgju.org market key, in rials per unit (gold per gram, coins per piece, currencies per unit). `mul` scales it. */
  | { kind: 'tgju'; key: string; mul?: number }
  /** A world price in US dollars (tgju key) × the dollar in rials × `mul` (platinum, copper). */
  | { kind: 'tgjuUsd'; key: string; mul: number }
  /** Tehran stock exchange / Farabourse (tsetmc.com) instrument: stocks, ETFs and traded funds, bonds. */
  | { kind: 'tse'; /** tsetmc's code; '' until its site could be asked for it (0.14.0). */ insCode: string; symbol: string }
  /** A crypto coin (0.13.0): its key in crypto/coins.ts, priced like digital wallets (Nobitex, Bitpin, world price). */
  | { kind: 'coin'; key: string }
  | { kind: 'none' };

/** What an asset wallet holds. Its ledger balance (w:<id>) is what it cost; its value is quantity × price. */
export interface AssetInfo {
  /**
   * The group on the Assets screen. 'crypto' (0.13.0): one coin; the wallet (id 'coin.<key>') holds only its cost, the
   * coins themselves are in digital wallets (lib/crypto/holdings.ts).
   */
  group: 'metal' | 'coin' | 'currency' | 'crypto' | 'stock' | 'fund' | 'bond' | 'other';
  /** Preset id from data/assets.ts ('gold18', 'emami', 'usd'…), or 'custom'. */
  preset: string;
  /** Funds: the official kind (data/assets.ts). Before 0.26.0 often wrong: read it with `kindOf()` (tse-kind.ts), never directly. */
  sub?: FundKind;
  /** The day of the list that put `group` and `sub` right (0.26.0, `rightKind()`). */
  listed?: string;
  /** Exchange instruments: the official full name on tsetmc (the wallet name is the symbol). */
  fullName?: string;
  /** Unit word key: 'gram' | 'mesghal' | 'piece' | 'unit' | 'share' | 'kg' | 'ounce'; coins: 'sym:USDT'. */
  unit: string;
  /** Quantity owned when added (before TraWealth); trades add `entry.aq.q`. */
  qty0: number;
  /** What was owned before or written down later, one by one (0.24.0, lots.ts): `qty0` and `initialBalance` are their sums. Missing = all in one. */
  lots?: OwnedLot[];
  /** What one unit of `qty0` cost, as the user typed it (0.18.4): shown instead of total ÷ quantity, which rounds. */
  price0?: number;
  src: AssetSource;
  /** A price typed by the user (rials per unit), used when there is no live price. */
  price?: number;
  priceAt?: number;
  /**
   * Exchange instruments (0.18.0): the broker account they are kept at, for units whose trade names no broker (owned
   * before, or paid from a bank account). See `heldAt()` in trade.ts.
   */
  broker?: string;
  /** 'otc' = Farabourse; the trading fee is a little different there. */
  market?: 'otc';
  /** Owned before, cost not given and no price yet: the first price found sets the cost (profit counts from then). */
  costTBD?: boolean;
}
/** Some of an asset the user wrote down as owned (not bought in the app). Read with `lotsOf()`, saved with `withLots()` (lots.ts). */
export interface OwnedLot {
  id: string;
  q: number;
  /** Rials, all of it (0 = not known). */
  cost: number;
  /** The price of one, as typed. */
  price?: number;
  /** The broker, exchange or wallet it is kept at. */
  at?: string;
  /** The day (and time) it was added to an asset that was there already; missing = owned before everything else. */
  date?: string;
  time?: string;
  /** When it was written down (ms): its place among the trades of the same minute (0.35.3). */
  createdAt?: number;
  /** The name it had as an asset of its own, before the same assets became one. */
  note?: string;
  /** No cost given: the first price found becomes it. */
  tbd?: true;
}
/** Networks of the first digital-wallet version (before 0.4.0); kept to convert old data. */
export type Network = 'tron' | 'ton' | 'evm' | 'btc';

/** An amount typed by hand: any coin, fiat cash or gold. */
export interface Holding {
  id: string;
  /** Coin key (crypto/coins.ts) or fiat/gold key. */
  asset: string;
  amount: string;
  /** Network, when known (e.g. a Monero address added by hand). */
  net?: string;
  /** The address it belongs to, or any note. */
  note?: string;
  /** Coins moved between two of the user's wallets (0.13.0): both sides share this id; the giving side is negative. */
  move?: string;
}

/** An address, account key or name the app reads by itself. */
export interface CryptoSource {
  id: string;
  /** The cleaned text: address, account key (xpub…) or name (vitalik.eth). */
  value: string;
  kind: 'address' | 'xpub' | 'name';
  /** What it is (recognition key, e.g. "btc.nativeSegwit"); for the description. */
  what: string;
  /** Networks to check. */
  nets: string[];
  /** Network-specific form of the address. */
  forNet?: Record<string, string>;
  /** Extra detail from recognition (descriptor address type, XRP destination tag, Cosmos prefix). */
  extra?: string;
  /** For names: the address the name pointed to at the last read. */
  resolved?: string;
  label?: string;
  addedAt: number;
}

/** The last reading of a digital wallet's addresses. */
export interface CryptoCache {
  /** Last reading (networks where the addresses live). */
  at: number;
  /** Last reading of every possible network. */
  fullAt: number;
  bals: (Bal & { src: string })[];
  /** Per address: networks where it was found (has history or balance). */
  live: Record<string, string[]>;
  /** Per address: how many networks were checked at the last full reading. */
  checked: Record<string, number>;
  fails: { src: string; net: string; kind: FailKind }[];
}

export interface ChainItem {
  network: string;
  asset: string;
  amount: number;
  /** The address this balance was read from (kept so a failed re-read can fall back to the last good one). */
  address?: string;
}

export interface Wallet {
  id: string;
  type: WalletType;
  /** Built-in wallets (the default cash wallet) show a translated name until the user renames them. */
  builtin?: 'cash';
  name: string;
  bankCode?: string;
  /** Full 16-digit card number (bank wallets). Stored only on this device. */
  cardNumber?: string;
  /** Kept for wallets created before card numbers were required. */
  cardLast4?: string;
  accountNumber?: string;
  sheba?: string;
  /** Opening balance in rials (cash and bank wallets). */
  initialBalance: number;
  archived: boolean;
  order: number;
  createdAt: number;
  /** Addresses, account keys and names the app reads (digital wallets, 0.4.0+). */
  sources?: CryptoSource[];
  crypto?: CryptoCache;
  /** Tokens the user added by contract. */
  customTokens?: CustomToken[];
  /** Token coin keys the user hid (spam). */
  hiddenTokens?: string[];
  /**
   * Bank SMS (Part 4, 0.7.0): what in an SMS points to this account, learnt when the user picked this account for
   * an SMS ('a:<account number>' or 'c:<last 4 card digits>'). No index, so no schema change.
   */
  smsKeys?: string[];
  /** 0.16.0 (Ali): the bank's SMS numbers the user linked to this account (`senderKey()`); only these are recorded. */
  smsFrom?: string[];
  /** Exchange and broker accounts (0.18.0): which one (data/venues.ts); missing = one the user named. */
  venue?: string;
  /** The trading fee of this account in percent (exchanges); missing = the venue's usual one. */
  tradeFee?: number;
  /** Asset wallets (type 'asset', 0.9.7): what is held and where its price comes from. */
  asset?: AssetInfo;
  /** Not used since 0.18.2: everything shows on Home (Shahab). Old data may still carry it. */
  home?: boolean;
  /** Before 0.4.0. Converted to `sources` by the v5 upgrade. */
  addresses?: { id: string; network: Network; address: string }[];
  holdings?: Holding[];
  chainCache?: {
    at: number;
    items: ChainItem[];
    /** Old format (before 0.3.3): "network: message". */
    errors: string[];
    /** Addresses that could not be read last time, and why. */
    fails?: { network: Network; address: string; kind: 'busy' | 'invalid' | 'offline' | 'other' }[];
  };
  showIn?: 'local' | 'usdt';
}

export interface Category {
  id: string;
  parentId: string | null;
  kind: 'expense' | 'income';
  fa?: string;
  en?: string;
  name?: string;
  icon?: string;
  order: number;
  archived: boolean;
  builtin: boolean;
  /** Deleted by the user, but something still needs its name (past entries, a repeating item, the app itself): in no list any more (0.37.0). */
  gone?: boolean;
  /** Never saved: a category the app no longer has, shown as this one (lib/retired.ts). */
  into?: string;
}

/** A person (or business) the user has a running account with: customer, supplier, friend, family. */
export interface Person {
  id: string;
  name: string;
  /** 'lender' (0.6.0): someone who lent you money. A loan's bank is kept in the loan itself (0.15.0). */
  role: 'customer' | 'supplier' | 'lender' | 'other';
  phone?: string;
  note?: string;
  archived: boolean;
  createdAt: number;
}

/**
 * Double-entry: every entry is a set of lines; total debits always equal total credits.
 * Account keys: "w:<walletId>" (money accounts), "p:<personId>" (receivable/payable),
 * "c:<categoryId>" (income and expense).
 *   Wallet balance  = opening + debits − credits
 *   Person balance  = debits − credits  (> 0 they owe you, < 0 you owe them)
 *   Expense total   = debits − credits;  Income total = credits − debits
 */
export interface Line {
  a: string;
  dr: number;
  cr: number;
}

export type EntryKind = 'expense' | 'income' | 'transfer' | 'combined' | 'person';
/**
 * With a person: 'pay' = you gave (money from an account, or goods/services you sold on credit);
 * 'receive' = you got (money into an account, or goods/services you bought on credit).
 * Before v0.3.2 there were four operations; 'theyOwe' became 'pay' and 'iOwe' became 'receive' (Dexie v4).
 */
export type PersonOp = 'pay' | 'receive';

export interface Leg {
  id: string;
  side: 'from' | 'to';
  type: 'wallet' | 'person' | 'category';
  ref: string;
  amount: number;
  /** For a "to person" leg: the expense category of what was bought (records the bill and its payment together). */
  forCategory?: string;
  /** This row's own note (0.10.1, opened with "+ add note"). */
  note?: string;
  /**
   * Project / event / member ids of this row only (category rows, and person rows with `forCategory`).
   * Since 0.5.1; the entry's own `tags` then holds all rows' labels together, for searching.
   */
  tags?: string[];
  /** A source account's bank fee in rials (side 'from', type 'wallet'). Since 0.6.2; before, one fee per entry. */
  fee?: number;
  /** How the money was sent, which set the default fee (0.9.2): card-to-card, Paya, Satna or Pol. */
  feeType?: TransferType;
  /**
   * An asset row (0.10.2, Ali): `ref` is an asset wallet and `q` the quantity (always > 0): side 'to' = bought,
   * side 'from' = sold. `amount` is the money paid / received for it.
   */
  q?: number;
  /** A sold asset row: its cost at the average cost when sold. The difference to `amount` is the profit or loss. */
  cost?: number;
  /** An asset row's trading fee (0.18.0), already inside `amount`: see `TradeFee`. */
  tfee?: number;
  tkind?: string;
  /** Coins (0.13.0): see `CoinSide`. `open` can sit on any row (a simple sale keeps it on the money row). */
  at?: string;
  read?: boolean;
  open?: number;
  openQ?: number;
  /** 0.21.0: the bank SMS this row came from (`SmsPart.id`), so that it leaves together with its SMS. */
  sms?: string;
}

/** What a buy or sale of a crypto coin says besides its quantity (0.13.0). Stocks (0.18.0): only `at`. */
export interface CoinSide {
  /** The digital wallet, exchange or broker the coins / stocks went to / came from. */
  at?: string;
  /** That wallet's amount of this coin is read from its address: the trade tells only the cost, the quantity is not added. */
  read?: boolean;
  /**
   * Sale of units whose cost was never known (owned before TraWealth): `openQ` units, `open` rials of the price. That part is
   * opening capital (no profit or loss is made up). Negative `openQ` = units lost on the way (network fees).
   */
  open?: number;
  openQ?: number;
}

/** The form that produced an entry, kept so it can be edited the same way. Lines are the accounting truth. */
export type EntryMeta =
  /** `feeType` (0.9.2): card-to-card, Paya, Satna or Pol, chosen with the bank fee. Older entries have none. */
  | { form: 'simple'; amount: number; walletId: string; toWalletId?: string; categoryId?: string; fee?: number; feeType?: TransferType }
  /** `fee` + `feeWalletId`: the single fee of entries from before 0.6.2 (now each source leg has its own `fee`). */
  | { form: 'combined'; legs: Leg[]; fee?: number; feeWalletId?: string }
  | { form: 'person'; op: PersonOp; personId: string; amount: number; counter: string; fee?: number; feeType?: TransferType };

export interface Entry {
  id: string;
  kind: EntryKind;
  /** Gregorian 'YYYY-MM-DD'; shown in Jalali. */
  date: string;
  /** 'HH:MM'. New entries always have one; entries from before Part 2b may not. */
  time?: string;
  note?: string;
  lines: Line[];
  /** Every account key in `lines`, for fast statements. */
  accts: string[];
  meta: EntryMeta;
  createdAt: number;
  updatedAt: number;
  /** Project, event and household-member ids the entry belongs to (at most one of each kind). Since 0.5.0. */
  tags?: string[];
  /** What made this entry (0.6.0): a recurring item, an instalment of a plan, or a cheque. */
  src?: EntrySource;
  /**
   * Asset trade (0.9.7): the asset wallet and the quantity it gained (+, bought) or lost (−, sold), with the price per
   * unit. The money side is a normal transfer (buy) or combined entry (sell, with the gain or loss).
   */
  aq?: { w: string; q: number; price: number } & Omit<CoinSide, 'open'> & TradeFee;
}

/**
 * The fee a broker or exchange took (0.18.0, Shahab), in rials. It is part of the trade: a buy costs price × quantity +
 * fee, a sale brings price × quantity − fee, so the amounts and the profit already hold it. Kept to show and to edit.
 */
export interface TradeFee {
  fee?: number;
  /** Which tariff (trade-fees.ts). */
  feeKind?: string;
}

export interface EntrySource {
  /** 'sms' (0.7.0): recorded from a bank SMS; `id` = the SMS fingerprint (sms.ts smsKey), `text` = the SMS. */
  kind: 'rec' | 'plan' | 'cheque' | 'sms';
  id: string;
  /** Instalment number (plans). */
  n?: number;
  /** The due date it was recorded for. */
  due?: string;
  /** Cheques: what was done ('cash', 'pass'). Plans: 'start' / 'down' for the opening entries. SMS: 'todo' = details not added yet. */
  act?: string;
  /** SMS: the message as pasted. */
  text?: string;
  /** 0.14.0: recorded by itself on its due date (nobody confirmed it yet): its bank SMS may still correct account and date. */
  auto?: boolean;
  /** 0.8.3: fingerprint of the bank SMS that confirmed this entry (e.g. an instalment), so the SMS isn't recorded again. */
  sms?: string;
  /** 0.36.0: instalments of several Snapp Pay or DigiPay purchases paid as one (`DueItem.key` in due.ts): each purchase keeps an entry of its own. */
  bill?: string;
  /** 0.21.0: every bank SMS grouped in this combined entry, when there is more than one (sms-group.ts). `id` / `text` are the first one's. */
  parts?: SmsPart[];
}

/** One bank SMS of a combined entry: what is needed to record it on its own again. */
export interface SmsPart {
  /** Fingerprint of the SMS (sms.ts smsKey). */
  id: string;
  text?: string;
  dir: 'in' | 'out';
  walletId: string;
  /** In rials, without the fee. */
  amount: number;
  fee?: number;
  feeType?: TransferType;
  date: string;
  time?: string;
  note?: string;
}

/**
 * The "other side" of a person entry for balances from before the user started with TraWealth
 * (e.g. an old loan). Shown as "opening balance"; the trial balance shows it as opening capital.
 */
export const OPENING_ACCOUNT = 'e:opening';

/** How often something repeats. Months and years follow the Jalali calendar. */
export interface Repeat {
  unit: 'day' | 'week' | 'month' | 'year';
  /** Every n units. */
  n: number;
  /** Months and years: the Jalali day of the month (1–31; shorter months use their last day). */
  day?: number;
}

/** A transaction that repeats (rent, salary, internet, subscriptions). */
export interface Recurring {
  id: string;
  kind: 'expense' | 'income' | 'transfer';
  amount: number;
  /** Optional since 0.19.0 (Shahab), like `toWalletId`: without one it is asked each time the item is recorded. */
  walletId?: string;
  toWalletId?: string;
  categoryId?: string;
  tags?: string[];
  note?: string;
  repeat: Repeat;
  /** The next date it is due (not recorded or skipped yet). */
  next: string;
  /** Last date it may happen (optional). */
  until?: string;
  /** Until 0.18.5: recorded by itself on the due date. Not used any more (0.19.0, Shahab): every due item only reminds. */
  auto?: boolean;
  /** Remind this many days before (0 = on the day). */
  remind: number;
  paused?: boolean;
  createdAt: number;
}

/** One instalment of a plan. Paid = an entry exists with src {kind:'plan', id, n}. */
export interface PlanRow {
  n: number;
  due: string;
  /** The part that reduces the debt. */
  principal: number;
  /** Interest / markup / fee part (an expense). */
  interest: number;
  /** Paid before the plan was added to TraWealth (no entry). */
  pre?: boolean;
}

/** A loan taken, or something bought in instalments. What is left lives in its own schedule, never in People. */
export interface Plan {
  id: string;
  kind: 'loan' | 'purchase';
  name: string;
  /** 0.15.0 (Ali), all optional, only to show: the bank that gave the loan (data/banks.ts), or another lender / the seller by name. */
  bank?: string;
  lender?: string;
  /** Before 0.15.0 the lender / seller was a person; still shown for plans saved then (`lenderName()` in due-text.ts). */
  personId?: string;
  /**
   * Loans: the account the loan money came into. No account is set for the instalments (0.19.0, Shahab): it is asked when one
   * is paid. Plans saved before may hold the account their instalments were paid from; it is never filled in from here.
   */
  walletId?: string;
  /** Amount borrowed / financed (after the down payment). */
  principal: number;
  /** Purchases: the full price and its expense category; the down payment. */
  price?: number;
  categoryId?: string;
  down?: number;
  /** Annual rate in % (if the schedule was calculated from it). */
  rate?: number;
  /** Loans (0.8.2): fees, commission or down payment paid when the loan is received (an expense). Purchases (0.31.0): the subscription of a credit. */
  fee?: number;
  /** 0.31.0 (data/bnpl.ts): bought with Snapp Pay or DigiPay, in which way, on which day; DigiPay's fee in %. */
  provider?: string;
  way?: string;
  boughtOn?: string;
  feePct?: number;
  /** 0.31.0: only the instalment amount and how many are left are known: no loan amount, no interest (every row is all `principal`). */
  noTotal?: boolean;
  /**
   * 0.8.3: a loan to be received (or a purchase made) on a later date. Nothing touches any balance until that day;
   * then startPlans() records the opening entries and removes this.
   */
  pendingStart?: { date: string; label: string; feeLabel?: string; downWalletId?: string };
  /** Category for the interest / markup part. */
  interestCategory: string;
  rows: PlanRow[];
  /** Until 0.18.5, see Recurring.auto. */
  auto?: boolean;
  remind: number;
  tags?: string[];
  note?: string;
  createdAt: number;
}

export type ChequeStatus = 'waiting' | 'cashed' | 'bounced' | 'cancelled' | 'passed';
/** A cheque you wrote (out) or received (in). */
export interface Cheque {
  id: string;
  dir: 'out' | 'in';
  amount: number;
  /** Due date (تاریخ سررسید). */
  due: string;
  /** Date written (optional). */
  issued?: string;
  /** Out: who it is paid to. In: who gave it. */
  personId?: string;
  /** What it pays for (out: expense) or what it is (in: income), when not (only) a person's debt. */
  categoryId?: string;
  /** Out: the bank account it is drawn on. In: the account it was deposited to (when cashed). */
  walletId?: string;
  /** In: the drawer's bank (code from data/banks). */
  bank?: string;
  /** 16-digit Sayad number (شناسه صیاد). */
  sayad?: string;
  serial?: string;
  /** Registered (out) / confirmed (in) in the Sayad system. */
  registered?: boolean;
  status: ChequeStatus;
  statusDate?: string;
  /** In, passed on: given to this person (or spent on this category). */
  passedTo?: string;
  passedCategory?: string;
  history?: { date: string; status: ChequeStatus; note?: string }[];
  remind: number;
  tags?: string[];
  note?: string;
  createdAt: number;
}

export type TagKind = 'project' | 'event' | 'member';
/**
 * A project (e.g. "Kitchen renovation"), an event (e.g. "Kish trip") or a household member (e.g. "Sara"),
 * defined by the user. Entries can be assigned to one of each, to see their income and expense apart.
 * Everything but the name is optional.
 */
export interface Tag {
  id: string;
  kind: TagKind;
  name: string;
  icon?: string;
  /** One of the palette names in Tags.tsx. */
  color?: string;
  note?: string;
  /** Gregorian 'YYYY-MM-DD'. */
  from?: string;
  to?: string;
  /** Rials. Projects and events: for their whole life. Members: per month. */
  budget?: number;
  /** Finished projects/events leave the pickers but keep their reports. */
  done?: boolean;
  order: number;
  createdAt: number;
}

/** A monthly spending limit. id = 'total' for the overall limit, or 'c:<categoryId>' for one category (with its sub-categories). */
export interface Budget {
  id: string;
  amount: number;
  createdAt: number;
}

export interface Price {
  asset: string;
  rials?: number;
  at?: number;
  manualRials?: number;
  /** Change over the last 24 hours, in percent. */
  change24?: number;
  /** Where the price came from. */
  /** 'approx' (0.9.8): worked out from the world price (Nobitex PAXG / USDT, CoinGecko rates) when tgju is unreachable. */
  src?: 'nobitex' | 'bitpin' | 'global' | 'service' | 'tgju' | 'tse' | 'approx';
}

/**
 * One SMS the phone received (Part 4, 0.9.1, Shahab 16 Dec), saved BEFORE it is read, so none is lost and each is
 * processed once. Kept on this device only (not synced, not in backups: it holds the raw text).
 */
export interface SmsRecord {
  /** Fingerprint of sender + text (the same SMS from the inbox and from the live receiver gets the same id). */
  id: string;
  from: string;
  body: string;
  /** When the phone received it (ms). */
  at: number;
  /**
   * new = saved, not read yet · wait = the AI couldn't be reached, tried again later · recorded = an entry exists
   * (entryId) · review = the user must look at it (why) · ignored = not a transaction (category) · rejected = the user
   * said it isn't one.
   */
  status: 'new' | 'wait' | 'recorded' | 'review' | 'ignored' | 'rejected';
  category?: string;
  /** Who decided: 'rules' | 'ai' | 'user'. */
  by?: string;
  why?: string;
  /** Reading of the transaction (amount in rials, dir…) for review and recording. */
  parsed?: import('./sms').ParsedSms;
  entryId?: string;
  /** TraWealth balance minus the bank's balance in the SMS right after it (when they differ). */
  balanceDiff?: number;
  tries?: number;
  updatedAt: number;
}

/**
 * A number that is not linked to an account (0.16.0, Ali; sms-senders.ts): suggested because its SMS look like a bank's, or
 * set aside by the user. The linked numbers are on the accounts (`Wallet.smsFrom`). On this device only.
 */
export interface SmsSender {
  /** senderKey(): the short code / number / name, normalised. */
  id: string;
  status: 'suggest' | 'other';
  /** Bank code (data/banks.ts) when known. */
  bank?: string;
  /** The engine (sms-judge.ts), or the user (never changed by the app). */
  by: 'engine' | 'user';
  why?: string;
  /** Start of one SMS from this sender, to show on the senders list. */
  sample?: string;
  firstAt: number;
  updatedAt: number;
}

/** Part 1 transaction shape, kept only to convert old data. */
interface LegacyTx {
  id: string;
  kind: 'expense' | 'income' | 'transfer';
  amount: number;
  walletId: string;
  toWalletId?: string;
  fee?: number;
  categoryId?: string;
  note?: string;
  date: string;
  createdAt: number;
  updatedAt: number;
}

export class ASDatabase extends Dexie {
  wallets!: Table<Wallet, string>;
  categories!: Table<Category, string>;
  entries!: Table<Entry, string>;
  people!: Table<Person, string>;
  budgets!: Table<Budget, string>;
  prices!: Table<Price, string>;
  tags!: Table<Tag, string>;
  recurring!: Table<Recurring, string>;
  plans!: Table<Plan, string>;
  cheques!: Table<Cheque, string>;
  smsInbox!: Table<SmsRecord, string>;
  smsSenders!: Table<SmsSender, string>;

  constructor() {
    super('as-db');
    this.version(1).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      prices: 'asset',
    });
    this.version(2)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, createdAt',
        people: 'id, name',
        prices: 'asset',
      })
      .upgrade(async (tx) => {
        const old = (await tx.table('txs').toArray()) as LegacyTx[];
        const converted = old.map(legacyToEntry);
        if (converted.length) await tx.table('entries').bulkAdd(converted);
      });
    this.version(3).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      entries: 'id, date, kind, *accts, createdAt',
      people: 'id, name',
      budgets: 'id',
      prices: 'asset',
    });
    // v4 (0.3.2): same tables. People entries move to two operations; bank cards of neo-banks
    // (Blu, Wepod) saved under the mother bank are re-labelled.
    this.version(4)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
      })
      .upgrade(async (tx) => {
        await tx.table('entries').toCollection().modify((e: Entry) => {
          if (e.meta.form !== 'person') return;
          const op = e.meta.op as string;
          if (op === 'theyOwe') e.meta.op = 'pay';
          else if (op === 'iOwe') e.meta.op = 'receive';
        });
        await tx.table('wallets').toCollection().modify((w: Wallet) => {
          if (w.type !== 'bank' || !w.cardNumber) return;
          const found = bankByCard(w.cardNumber);
          if (!found?.parent || found.parent !== w.bankCode) return;
          const mother = bankByCode(w.bankCode);
          // Rename only if the user kept the automatic name ("بانک سامان" / "Saman Bank").
          if (mother && (w.name === defaultBankName(mother, 'fa') || w.name === defaultBankName(mother, 'en'))) {
            w.name = defaultBankName(found, w.name === defaultBankName(mother, 'en') ? 'en' : 'fa');
          }
          w.bankCode = found.code;
        });
      });
    // v5 (0.4.0): digital wallets keep "sources" (any address format, account key or name) instead of
    // the four fixed networks. Old addresses are recognised again; old readings are dropped (read again).
    this.version(5)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
      })
      .upgrade(async (tx) => {
        await tx.table('wallets').toCollection().modify((w: Wallet) => {
          if (w.type !== 'digital') return;
          const sources: CryptoSource[] = [...(w.sources ?? [])];
          for (const a of w.addresses ?? []) {
            const r = recognize(a.address);
            const ok = r.kind === 'address' || r.kind === 'xpub' || r.kind === 'name';
            const fallback: Record<Network, string[]> = { evm: EVM_NETS.map((n) => n.id), tron: ['tron'], ton: ['ton'], btc: ['btc'] };
            sources.push({
              id: a.id,
              value: ok ? r.value : a.address,
              kind: ok ? (r.kind as CryptoSource['kind']) : 'address',
              what: ok ? r.what : a.network,
              nets: ok ? r.nets : fallback[a.network],
              forNet: r.forNet,
              addedAt: Date.now(),
            });
          }
          w.sources = sources;
          delete w.addresses;
          delete w.chainCache;
        });
      });
    // v6 (0.5.0): projects, events and household members (table `tags`); entries can carry `tags`
    // (multi-entry index for fast reports). Nothing in existing data changes.
    this.version(6).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      entries: 'id, date, kind, *accts, *tags, createdAt',
      people: 'id, name',
      budgets: 'id',
      prices: 'asset',
      tags: 'id, kind, order',
    });
    // v7 (0.6.0): recurring items, instalment plans and cheques. Existing data doesn't change.
    this.version(7).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      entries: 'id, date, kind, *accts, *tags, createdAt',
      people: 'id, name',
      budgets: 'id',
      prices: 'asset',
      tags: 'id, kind, order',
      recurring: 'id, next',
      plans: 'id',
      cheques: 'id, due, status',
    });
    // v8 (0.6.2): banks merged into Sepah, and Ayandeh (now Melli), leave the bank list: accounts and received
    // cheques move to the new bank (an automatic account name follows); cards with Blu's new prefix are labelled
    // Blu; the new expense category "Investment" is added. Nothing else changes.
    this.version(8)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
      })
      .upgrade(async (tx) => {
        await tx.table('wallets').toCollection().modify((w: Wallet) => {
          if (w.type !== 'bank') return;
          const old = w.bankCode;
          if (old && MERGED_BANKS[old]) {
            const now = bankByCode(MERGED_BANKS[old])!;
            const was = MERGED_NAMES[old];
            if (w.name === `بانک ${was.fa}` || w.name === was.fa) w.name = defaultBankName(now, 'fa');
            else if (w.name === `${was.en} Bank` || w.name === was.en) w.name = defaultBankName(now, 'en');
            w.bankCode = now.code;
          }
          // A neo-bank card saved under its mother bank (e.g. Blu's 62198618 saved as Saman): label it.
          const found = w.cardNumber ? bankByCard(w.cardNumber) : undefined;
          if (found?.parent && found.parent === w.bankCode) {
            const mother = bankByCode(w.bankCode)!;
            if (w.name === defaultBankName(mother, 'fa')) w.name = defaultBankName(found, 'fa');
            else if (w.name === defaultBankName(mother, 'en')) w.name = defaultBankName(found, 'en');
            w.bankCode = found.code;
          }
        });
        await tx.table('cheques').toCollection().modify((c: Cheque) => {
          if (c.bank && MERGED_BANKS[c.bank]) c.bank = MERGED_BANKS[c.bank];
        });
        if (!(await tx.table('categories').get('investing'))) {
          const tops = (await tx.table('categories').toArray()).filter((c: Category) => c.kind === 'expense' && !c.parentId);
          const other = tops.find((c: Category) => c.id === 'expense.other');
          const order = other ? other.order : tops.length;
          if (other) await tx.table('categories').update('expense.other', { order: order + 1 });
          await tx.table('categories').add({ id: 'investing', parentId: null, kind: 'expense', fa: 'سرمایه‌گذاری', en: 'Investment', icon: 'TrendingUp', order, archived: false, builtin: true } satisfies Category);
        }
      });
    // v9 (0.8.2, Shahab's loan rules): a loan received is income, every instalment / fee / down payment is an expense;
    // nothing about a plan is a debt in People any more. Plan entries made before are converted (planEntryV9), and
    // the income category "Loan received" is added. Nothing else changes.
    this.version(9)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
      })
      .upgrade(async (tx) => {
        await addLoanIncomeCategory(tx.table('categories'));
        const plans = new Map(((await tx.table('plans').toArray()) as Plan[]).map((p) => [p.id, p]));
        const list = ((await tx.table('entries').toArray()) as Entry[]).filter((e) => e.src?.kind === 'plan');
        for (const e of list) {
          const plan = plans.get(e.src!.id);
          if (!plan) continue;
          const next = planEntryV9(e, plan);
          if (next === null) await tx.table('entries').delete(e.id);
          else if (next !== e) await tx.table('entries').put(next);
        }
      });
    // v10 (0.9.1): every received SMS is saved first (smsInbox) and then read; nothing else changes.
    this.version(10).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      entries: 'id, date, kind, *accts, *tags, createdAt',
      people: 'id, name',
      budgets: 'id',
      prices: 'asset',
      tags: 'id, kind, order',
      recurring: 'id, next',
      plans: 'id',
      cheques: 'id, due, status',
      smsInbox: 'id, status, at',
    });
    // v11 (0.9.6): bank senders. SMS put on the review list by the app before (many not from banks) are read again
    // through the sender check; the ones the user already decided on stay as they are.
    this.version(11)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        await tx
          .table('smsInbox')
          .where('status')
          .equals('review')
          .modify((r: SmsRecord) => {
            if (r.by === 'user' || !r.from) return;
            r.status = 'new';
            r.why = undefined;
            r.tries = 0;
            r.updatedAt = Date.now();
          });
      });
    // v12 (0.9.7, Ali 18 Dec): bank senders by KEYWORDS, no AI. Senders the 0.9.6 AI judged are forgotten and checked
    // again by keywords; SMS that waited for the AI, or were set aside because the AI said "not a bank", are read again.
    // Assets need no new table (asset wallets); the "loss on selling assets" expense category is added.
    this.version(12)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        const aiSenders = new Set<string>();
        await tx
          .table('smsSenders')
          .filter((s: { id: string; by: string }) => s.by === 'ai')
          .each((s: SmsSender) => void aiSenders.add(s.id));
        if (aiSenders.size) await tx.table('smsSenders').bulkDelete([...aiSenders]);
        await tx
          .table('smsInbox')
          .filter((r: SmsRecord) => r.by !== 'user' && (r.status === 'wait' || (r.status === 'ignored' && r.why === 'not a bank sender')))
          .modify((r: SmsRecord) => {
            r.status = 'new';
            r.why = undefined;
            r.tries = 0;
            r.updatedAt = Date.now();
          });
        const cats = tx.table('categories');
        if ((await cats.get('investing')) && !(await cats.get(ASSET_LOSS_CATEGORY.id))) await cats.add({ ...ASSET_LOSS_CATEGORY, parentId: 'investing' });
      });
    // v13 (0.10.1, a tester + Ali): asset-buying categories under Investment; melted gold counted in grams.
    this.version(13)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        const cats = tx.table('categories');
        const have = (await cats.toArray()) as Category[];
        const next = v13Categories(have);
        if (next !== have) await cats.bulkPut(next.filter((c) => c.parentId === 'investing'));
        const moved = new Set<string>();
        await tx
          .table('wallets')
          .filter((w: Wallet) => v13Wallet(w) !== w)
          .modify((w: Wallet) => {
            Object.assign(w, v13Wallet(w));
            moved.add(w.id);
          });
        if (moved.size) {
          await tx
            .table('entries')
            .filter((e: Entry) => !!e.aq && moved.has(e.aq.w))
            .modify((e: Entry) => void Object.assign(e, v13Entry(e, moved)));
          await tx.table('prices').delete('tgju:mesghal');
        }
      });
    // v14 (0.10.3, Ali): Investment leaves the expense categories. Unused ones are deleted, used ones (old entries,
    // budgets, repeats…) are hidden; "loss on selling assets" becomes a top-level expense of its own.
    this.version(14)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        const used = new Set<string>();
        await tx.table('entries').each((e: Entry) => { for (const a of e.accts ?? []) if (a.startsWith('c:')) used.add(a.slice(2)); });
        await tx.table('budgets').each((b: Budget) => { if (b.id.startsWith('c:')) used.add(b.id.slice(2)); });
        for (const name of ['recurring', 'plans', 'cheques']) await tx.table(name).each((x: { categoryId?: string }) => { if (x.categoryId) used.add(x.categoryId); });
        const cats = tx.table('categories');
        const { put, del } = v14Categories((await cats.toArray()) as Category[], used);
        if (del.length) await cats.bulkDelete(del);
        if (put.length) await cats.bulkPut(put);
      });
    // v15 (0.14.1, Shahab): instalments to the rial, nothing rounded to a toman (plan-exact.ts).
    this.version(15)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        const plans = (await tx.table('plans').toArray()) as Plan[];
        if (!plans.length) return;
        const paid = paidByPlan((await tx.table('entries').toArray()) as Entry[]);
        const next = plans.map((p) => exactPlan(p, paid.get(p.id) ?? new Set())).filter((p, i) => p !== plans[i]);
        if (next.length) await tx.table('plans').bulkPut(next);
      });
    // v16 (0.16.0, Ali): SMS only from numbers linked to an account. The keyword verdicts on senders go; numbers the user
    // had marked as a bank are linked when they have one account there; what the user refused stays refused. SMS of other
    // numbers that were only set aside are deleted (they are still in the phone); recorded ones and their entries stay.
    this.version(16)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        const senders = (await tx.table('smsSenders').toArray()) as { id: string; status: string; bank?: string; by: string; firstAt?: number }[];
        const wallets = ((await tx.table('wallets').toArray()) as Wallet[]).filter((w) => w.type === 'bank' && !w.archived);
        const linked = new Set<string>();
        await tx.table('smsSenders').clear();
        for (const s of senders.filter((x) => x.by === 'user')) {
          const own = s.status === 'bank' && s.bank ? wallets.filter((w) => w.bankCode === s.bank) : [];
          if (own.length === 1) {
            own[0].smsFrom = [...new Set([...(own[0].smsFrom ?? []), senderKey(s.id)])]; // the key drops the 98 since 0.16.0
            await tx.table('wallets').update(own[0].id, { smsFrom: own[0].smsFrom });
            linked.add(senderKey(s.id));
          } else if (s.status === 'other') await tx.table('smsSenders').put({ id: senderKey(s.id), status: 'other', by: 'user', firstAt: s.firstAt ?? Date.now(), updatedAt: Date.now() });
        }
        await tx.table('smsInbox').toCollection().modify((r: SmsRecord, ref: { value?: SmsRecord }) => {
          if (!r.from || linked.has(senderKey(r.from))) return;
          if (r.status === 'ignored' && r.by !== 'user') delete ref.value;
          else if (r.status === 'review' || r.status === 'new' || r.status === 'wait') Object.assign(r, { status: 'ignored', category: 'other', by: 'rules', why: 'not linked', updatedAt: Date.now() });
          else if (r.status === 'recorded' && !r.why) r.why = 'not linked'; // the old check's own choice: shown to the user to keep or delete
        });
      });
    // v17 (0.18.0, Shahab): exchanges become accounts of their own, holding cash and coins. A digital wallet that only had an
    // exchange's name (made with "where do you keep it?") becomes that exchange's account; its coins stay in it.
    this.version(17)
      .stores({
        wallets: 'id, type, order',
        categories: 'id, parentId, kind, order',
        txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
        entries: 'id, date, kind, *accts, *tags, createdAt',
        people: 'id, name',
        budgets: 'id',
        prices: 'asset',
        tags: 'id, kind, order',
        recurring: 'id, next',
        plans: 'id',
        cheques: 'id, due, status',
        smsInbox: 'id, status, at',
        smsSenders: 'id, status',
      })
      .upgrade(async (tx) => {
        await tx.table('wallets').toCollection().modify((w: Wallet) => void Object.assign(w, v17Wallet(w)));
      });
    // 0.24.0: `asset.lots`. Nothing to change in the data here (lotsOf() reads both; the same assets become one in same-asset.ts, on
    // every start); the new number keeps older apps from changing an asset's quantity without its list.
    this.version(18).stores({});
    this.on('populate', (tx) => {
      tx.table('wallets').add(cashWallet());
      tx.table('categories').bulkAdd(seedCategories());
    });
  }
}

/** The built-in cash wallet every new phone starts with. */
export const cashWallet = (): Wallet => ({ id: 'cash', type: 'cash', builtin: 'cash', name: '', initialBalance: 0, archived: false, order: 0, createdAt: Date.now() });

/** Expense category for a loss when an asset is sold for less than it cost (0.9.7). */
export const ASSET_LOSS_CATEGORY: Category = { id: 'investing.loss', parentId: null, kind: 'expense', fa: 'زیان فروش دارایی', en: 'Loss on selling assets', icon: 'TrendingDown', order: 0, archived: false, builtin: true };
/**
 * v14 (0.10.3, Ali: "delete investment from expenses"): the Investment branch goes. Its categories that nothing uses are
 * deleted; used ones stay hidden (old entries keep their name and can still be linked to an asset). "Loss on selling
 * assets" (a real expense) becomes a top-level expense, just before "Other expenses".
 */
export function v14Categories(cats: Category[], used: Set<string>): { put: Category[]; del: string[] } {
  const put: Category[] = [];
  const del: string[] = [];
  const branch = cats.filter((c) => (c.id === 'investing' || c.id.startsWith('investing.')) && c.id !== ASSET_LOSS_CATEGORY.id);
  const keep = (c: Category) => used.has(c.id) || cats.some((x) => x.parentId === c.id && x.id !== ASSET_LOSS_CATEGORY.id && used.has(x.id));
  for (const c of branch) {
    if (!keep(c)) del.push(c.id);
    else put.push({ ...c, archived: true, ...(c.parentId === 'investing' && !keep(cats.find((x) => x.id === 'investing') ?? c) ? { parentId: null } : {}) });
  }
  const loss = cats.find((c) => c.id === ASSET_LOSS_CATEGORY.id);
  if (loss && loss.parentId !== null) {
    const other = cats.find((c) => c.id === 'expense.other');
    const order = other ? other.order : cats.filter((c) => c.kind === 'expense' && !c.parentId).length;
    if (other && other.order <= order) put.push({ ...other, order: order + 1 });
    put.push({ ...loss, parentId: null, order });
  }
  return { put, del };
}

/** Expense categories that bought an asset in 0.10.1 (v13); removed again by v14. */
export const ASSET_BUY_CATEGORIES: Category[] = [
  { id: 'investing.gold', fa: 'طلا، سکه و فلزات', en: 'Gold, coins & metals', icon: 'Coins' },
  { id: 'investing.fx', fa: 'ارز', en: 'Foreign currency', icon: 'Banknote' },
  { id: 'investing.stock', fa: 'سهام و صندوق', en: 'Stocks & funds', icon: 'ChartLine' },
  { id: 'investing.bond', fa: 'اوراق', en: 'Bonds', icon: 'FileText' },
  { id: 'investing.other', fa: 'سایر دارایی‌ها', en: 'Other assets', icon: 'Gem' },
].map((c, order) => ({ ...c, parentId: 'investing', kind: 'expense' as const, order, archived: false, builtin: true }));

/** v13: adds the asset-buying categories under Investment (loss on selling moves after them). Same array when nothing changes. */
export function v13Categories(cats: Category[]): Category[] {
  if (!cats.some((c) => c.id === 'investing')) return cats;
  const missing = ASSET_BUY_CATEGORIES.filter((c) => !cats.some((x) => x.id === c.id));
  if (!missing.length) return cats;
  const out = cats.map((c) => (c.id === ASSET_LOSS_CATEGORY.id ? { ...c, order: ASSET_BUY_CATEGORIES.length } : c));
  return [...out, ...missing.map((c) => ({ ...c }))];
}

const MESGHAL_GRAMS = 4.6083;
/** v13: melted gold held in mesghal becomes grams (quantity × 4.6083, price per unit ÷ 4.6083). Same object when nothing changes. */
export function v13Wallet(w: Wallet): Wallet {
  const a = w.asset;
  if (w.type !== 'asset' || !a || a.preset !== 'mesghal' || a.unit !== 'mesghal') return w;
  return {
    ...w,
    asset: {
      ...a,
      unit: 'gram',
      qty0: a.qty0 * MESGHAL_GRAMS,
      src: { kind: 'tgju', key: 'mesghal', mul: 1 / MESGHAL_GRAMS },
      ...(a.price ? { price: Math.round(a.price / MESGHAL_GRAMS) } : {}),
    },
  };
}
/** v13: a buy/sell of melted gold counted in mesghal, in grams. */
export function v13Entry(e: Entry, moved: Set<string>): Entry {
  if (!e.aq || !moved.has(e.aq.w)) return e;
  return { ...e, aq: { ...e.aq, q: e.aq.q * MESGHAL_GRAMS, price: Math.round(e.aq.price / MESGHAL_GRAMS) } };
}

/** v17: a digital wallet with an exchange's name and no address is that exchange's account. Same object when nothing changes. */
export function v17Wallet(w: Wallet): Wallet {
  if (w.type !== 'digital' || w.sources?.length || w.addresses?.length) return w;
  const v = venueByName(w.name, 'exchange');
  return v ? { ...w, type: 'exchange', venue: v.code } : w;
}

/** Income category for a gain when an asset is sold for more than it cost. */
export const ASSET_GAIN_CATEGORY = 'investment.sale';

/** Income category for a loan received (0.8.2). */
export const LOAN_IN_CATEGORY: Category = { id: 'loan_in', parentId: null, kind: 'income', fa: 'دریافت وام', en: 'Loan received', icon: 'Landmark', order: 0, archived: false, builtin: true };

async function addLoanIncomeCategory(table: Table<Category, string>) {
  if (await table.get(LOAN_IN_CATEGORY.id)) return;
  const tops = (await table.toArray()).filter((c) => c.kind === 'income' && !c.parentId);
  const other = tops.find((c) => c.id === 'income.other');
  const order = other ? other.order : tops.length;
  if (other) await table.update('income.other', { order: order + 1 });
  await table.add({ ...LOAN_IN_CATEGORY, order });
}

/**
 * v9: one entry of an instalment plan, under the 0.8.2 rules. Returns the new entry, the same entry when nothing
 * changes, or null when it must go (an opening debt that moved no money).
 */
export function planEntryV9(e: Entry, plan: Plan): Entry | null {
  const m = e.meta;
  const instCat = plan.kind === 'purchase' ? plan.categoryId ?? 'loans.bnpl' : 'loans.bank';
  const make = (kind: 'income' | 'expense', amount: number, walletId: string, categoryId: string, fee?: number): Entry => {
    const meta = { form: 'simple' as const, amount, walletId, categoryId, ...(fee ? { fee } : {}) };
    const lines = simpleLines(kind, meta);
    return { ...e, kind, meta, lines, accts: acctsOf(lines), updatedAt: Date.now() };
  };
  const walletLeg = (legs: Leg[]) => legs.find((l) => l.side === 'from' && l.type === 'wallet');
  if (e.src?.act === 'start') {
    if (m.form === 'person') {
      if (plan.kind === 'loan' && m.counter.startsWith('w:')) return make('income', m.amount, m.counter.slice(2), 'loan_in', m.fee);
      return null; // opening debt or a purchase on credit: no money moved
    }
    if (m.form === 'combined') {
      const w = walletLeg(m.legs);
      if (!w) return null;
      return { ...make('expense', w.amount, w.ref, plan.categoryId ?? 'loans.bnpl', w.fee), src: { ...e.src, act: 'down' } };
    }
    return e;
  }
  if (e.src?.n) {
    if (m.form === 'person' && m.counter.startsWith('w:')) return make('expense', m.amount, m.counter.slice(2), instCat, m.fee);
    if (m.form === 'combined') {
      const w = walletLeg(m.legs);
      if (w) return make('expense', w.amount, w.ref, instCat, w.fee);
    }
  }
  return e;
}

function legacyToEntry(t: LegacyTx): Entry {
  const meta: EntryMeta = { form: 'simple', amount: t.amount, walletId: t.walletId, toWalletId: t.toWalletId, categoryId: t.categoryId, fee: t.fee };
  const lines = simpleLines(t.kind, meta);
  return { id: t.id, kind: t.kind, date: t.date, note: t.note, lines, accts: acctsOf(lines), meta, createdAt: t.createdAt, updatedAt: t.updatedAt };
}

/** A bank fee: an expense ("bank fees › transfer fees") paid from a wallet. */
export const feeLines = (walletId: string, fee: number): Line[] => [
  { a: 'c:' + TRANSFER_FEE_CATEGORY, dr: fee, cr: 0 },
  { a: 'w:' + walletId, dr: 0, cr: fee },
];

/** Lines for the simple forms (expense, income, transfer), each with an optional bank fee from the (source) wallet. */
export function simpleLines(kind: 'expense' | 'income' | 'transfer', m: Extract<EntryMeta, { form: 'simple' }>): Line[] {
  const w = (id: string) => 'w:' + id;
  const lines: Line[] =
    kind === 'expense'
      ? [{ a: 'c:' + m.categoryId, dr: m.amount, cr: 0 }, { a: w(m.walletId), dr: 0, cr: m.amount }]
      : kind === 'income'
        ? [{ a: w(m.walletId), dr: m.amount, cr: 0 }, { a: 'c:' + m.categoryId, dr: 0, cr: m.amount }]
        : [{ a: w(m.toWalletId!), dr: m.amount, cr: 0 }, { a: w(m.walletId), dr: 0, cr: m.amount }];
  if (m.fee) lines.push(...feeLines(m.walletId, m.fee));
  return lines;
}

export const acctsOf = (lines: Line[]) => [...new Set(lines.map((l) => l.a))];

export function seedCategories(): Category[] {
  const out: Category[] = [];
  const walk = (list: CatSeed[], kind: Category['kind'], parentId: string | null, parentIcon?: string) => {
    list.forEach((c, i) => {
      out.push({ id: c.id, parentId, kind, fa: c.fa, en: c.en, icon: c.icon ?? parentIcon, order: i, archived: false, builtin: true });
      if (c.children) walk(c.children, kind, c.id, c.icon ?? parentIcon);
    });
  };
  walk(EXPENSE_TREE, 'expense', null);
  walk(INCOME_TREE, 'income', null);
  return out;
}

export const db = new ASDatabase();

/** Unique id that also works on plain-http test addresses, where crypto.randomUUID is missing. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto && window.isSecureContext) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
