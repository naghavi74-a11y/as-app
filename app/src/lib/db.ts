import Dexie, { type Table } from 'dexie';
import { EXPENSE_TREE, INCOME_TREE, type CatSeed } from '../data/categories';

export type TxKind = 'expense' | 'income' | 'transfer';
export type WalletType = 'cash' | 'bank' | 'digital';
export type Network = 'tron' | 'ton' | 'evm' | 'btc';

export interface Holding {
  id: string;
  asset: string;
  amount: string;
}

export interface ChainItem {
  network: string;
  asset: string;
  amount: number;
}

export interface Wallet {
  id: string;
  type: WalletType;
  /** Built-in wallets (the default cash wallet) show a translated name until the user renames them. */
  builtin?: 'cash';
  name: string;
  bankCode?: string;
  cardLast4?: string;
  /** Opening balance in rials (cash and bank wallets). */
  initialBalance: number;
  archived: boolean;
  order: number;
  createdAt: number;
  /** Digital wallets: addresses read from blockchains, and amounts typed by hand. */
  addresses?: { id: string; network: Network; address: string }[];
  holdings?: Holding[];
  chainCache?: { at: number; items: ChainItem[]; errors: string[] };
  showIn?: 'local' | 'usdt';
}

export interface Category {
  id: string;
  parentId: string | null;
  kind: 'expense' | 'income';
  /** Built-in names; a user rename goes in `name` and wins in both languages. */
  fa?: string;
  en?: string;
  name?: string;
  icon?: string;
  order: number;
  archived: boolean;
  builtin: boolean;
}

export interface Tx {
  id: string;
  kind: TxKind;
  /** Whole rials, always positive. */
  amount: number;
  walletId: string;
  toWalletId?: string;
  /** Transfer fee in rials, paid from `walletId`. */
  fee?: number;
  categoryId?: string;
  note?: string;
  /** Gregorian 'YYYY-MM-DD'; shown in Jalali. */
  date: string;
  createdAt: number;
  updatedAt: number;
}

export interface Price {
  asset: string;
  /** Price of one unit in rials, from Nobitex. */
  rials?: number;
  at?: number;
  /** Price typed by the user; wins over the fetched one. */
  manualRials?: number;
}

export class ASDatabase extends Dexie {
  wallets!: Table<Wallet, string>;
  categories!: Table<Category, string>;
  txs!: Table<Tx, string>;
  prices!: Table<Price, string>;

  constructor() {
    super('as-db');
    this.version(1).stores({
      wallets: 'id, type, order',
      categories: 'id, parentId, kind, order',
      txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
      prices: 'asset',
    });
    this.on('populate', (tx) => {
      tx.table('wallets').add({
        id: 'cash',
        type: 'cash',
        builtin: 'cash',
        name: '',
        initialBalance: 0,
        archived: false,
        order: 0,
        createdAt: Date.now(),
      } satisfies Wallet);
      tx.table('categories').bulkAdd(seedCategories());
    });
  }
}

function seedCategories(): Category[] {
  const out: Category[] = [];
  const walk = (list: CatSeed[], kind: Category['kind'], parentId: string | null, parentIcon?: string) => {
    list.forEach((c, i) => {
      out.push({
        id: c.id,
        parentId,
        kind,
        fa: c.fa,
        en: c.en,
        icon: c.icon ?? parentIcon,
        order: i,
        archived: false,
        builtin: true,
      });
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
