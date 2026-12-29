import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { appState, goBack, keepState, openWindows, undoingBack, whenSettled } from './lib/back';
import { backIsKeyboard } from './lib/keyboard';
import { Guide, guideDone } from './components/Guide';
import { useWelcomed } from './components/Onboarding';
import { NotifyPrompt } from './components/NotifyPrompt';
import { reducedMotion, useToast } from './components/ui';
import { BottomNav, type Tab } from './components/BottomNav';
import { CombinedSheet, type CombinedStart } from './components/CombinedSheet';
import { InvestSheet, isUnlinkedInvestment, type InvestMode, type InvestState } from './components/InvestSheet';
import { PersonOpSheet, type PersonSheetState } from './components/PersonOpSheet';
import { TxSheet, type TxSheetState } from './components/TxSheet';
import type { AddKind } from './components/KindPicker';
import { SmsKindSheet } from './components/SmsKindSheet';
import { db, type Entry } from './lib/db';
import { smsDraft, smsWaiting } from './lib/sms-kind';
import { refreshDigitalWallets } from './lib/crypto/portfolio';
import { CategoriesScreen } from './screens/Categories';
import { Home } from './screens/Home';
import { More } from './screens/More';
import { PeopleScreen, PersonDetail } from './screens/People';
import { BudgetsScreen } from './screens/Budgets';
import { DueScreen, DueWatcher } from './screens/Due';
import { BudgetWatcher } from './components/BudgetAlert';
import { SmsScreen, useSmsTodo } from './screens/Sms';
import { SecurityScreen } from './screens/Security';
import { backupToDrive, startAutoBackup } from './lib/auto-backup';
import { prepareGoogle } from './lib/google-drive';
import { checkInbox, isAndroidApp, startSmsWatch } from './lib/sms-native';
import { askOnce, tellPhone, watchTargets, type OpenTarget } from './lib/phone';
import { useSettings } from './lib/settings';
import { smsTodo } from './lib/sms-record';
import { Reports } from './screens/Reports';
import { Transactions } from './screens/Transactions';
import { TagDetail, TagsScreen } from './screens/Tags';
import { WalletDetail, WalletsScreen } from './screens/Wallets';
import { AssetDetail } from './screens/AssetPage';
import { AssetsScreen } from './screens/Assets';
import { SmsChatScreen, SmsChatsScreen } from './screens/SmsChats';

/** Routes live in the address hash; Back is in lib/back.ts. */
type Route = Tab | 'wallets' | 'categories' | 'people' | 'budgets' | 'tags' | 'due' | 'sms' | 'security' | 'assets' | `asset:${string}` | `wallet:${string}` | `person:${string}` | `tag:${string}` | 'smschats' | `smschat:${string}`;
const TABS: Tab[] = ['home', 'transactions', 'reports', 'more'];
const SUB = ['wallets', 'categories', 'people', 'budgets', 'tags', 'due', 'sms', 'security', 'assets'];

/**
 * A bank SMS handed to the app by an automation ("?sms=…" or "#sms:…", e.g. an iPhone Shortcuts automation that runs
 * when a bank SMS arrives). The share path was removed (Shahab, 15 Dec); the paste box stays on the SMS screen for now. Read once at start; the address is
 * cleaned so a reload doesn't record it again.
 */
function takeSharedSms(): string | undefined {
  const q = new URLSearchParams(window.location.search);
  let text = q.get('sms') || '';
  const h = window.location.hash;
  if (!text && h.startsWith('#sms:')) {
    try {
      text = decodeURIComponent(h.slice(5));
    } catch {
      text = h.slice(5);
    }
  }
  if (!text.trim()) return undefined;
  history.replaceState(history.state, '', window.location.pathname + '#sms');
  return text;
}
const SHARED_SMS = takeSharedSms();

/**
 * Android's Back button (Shahab, 0.8.4 and 0.14.1): the newest open window closes first, then the screens that were
 * opened come back one by one; only Back on Home leaves the app. In the browser the same steps come from lib/back.ts.
 */
function listenBackButton(leave: () => void): () => void {
  if (Capacitor.getPlatform() !== 'android') return () => undefined;
  const sub = CapApp.addListener('backButton', () => {
    // The keyboard's hide button is no Back (Shahab, 0.18.0).
    if (backIsKeyboard()) return;
    if (openWindows()) goBack();
    else if (readRoute() === 'home') CapApp.exitApp();
    else leave();
  });
  return () => {
    sub.then((h) => h.remove());
  };
}

/** How deep a screen is: the tabs 0, their screens 1, one item (an account, a person…) 2. Decides the slide direction. */
const depth = (r: Route) => (TABS.includes(r as Tab) ? 0 : SUB.includes(r) ? 1 : r.startsWith('smschat:') ? 3 : 2);

const readRoute = (): Route => {
  let h = window.location.hash.replace('#', '');
  try {
    h = decodeURIComponent(h);
  } catch {
    /* keep it as it is */
  }
  if (TABS.includes(h as Tab) || SUB.includes(h) || h.startsWith('wallet:') || h.startsWith('asset:') || h.startsWith('person:') || h.startsWith('tag:') || ((h === 'smschats' || h.startsWith('smschat:')) && isAndroidApp())) return h as Route;
  return 'home';
};

/** The bottom tab a screen belongs to: the one it was opened from (Shahab, 0.14.1), never a fixed one. */
const readTab = (r: Route): Tab => (TABS.includes(r as Tab) ? (r as Tab) : TABS.includes(appState().asTab as Tab) ? (appState().asTab as Tab) : 'more');

/** Back where the screen was scrolled to; its lists come from the database, so it may take a moment to be long enough. */
function scrollBack(y: number) {
  const start = performance.now();
  const step = () => {
    window.scrollTo({ top: y });
    if (Math.abs(window.scrollY - y) > 2 && performance.now() - start < 600) requestAnimationFrame(step);
  };
  step();
}

export function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [tab, setTab] = useState<Tab>(() => readTab(readRoute()));
  const [txSheet, setTxSheet] = useState<TxSheetState>({ open: false, kind: 'expense' });
  const [combined, setCombined] = useState<{ open: boolean; edit?: Entry; start?: CombinedStart }>({ open: false });
  const [invest, setInvest] = useState<InvestState>({ open: false });
  const [personSheet, setPersonSheet] = useState<PersonSheetState>({ open: false });
  /** A bank SMS waiting to be told what it was (0.13.0). */
  const [asking, setAsking] = useState<Entry | undefined>();
  const [dueCount, setDueCount] = useState(0);
  // Part 7: the short guide, once, after the login page (which comes a while after the app: Onboarding.tsx).
  const welcomed = useWelcomed();
  const [guide, setGuide] = useState(false);
  useEffect(() => { if (welcomed && !guideDone()) setGuide(true); }, [welcomed]);
  const current = useRef(route);
  const { t, lang, evening } = useSettings();
  const toast = useToast();
  /** The budgets screen opened to add one. */
  const [newBudget, setNewBudget] = useState(false);
  /** The account whose page asked for its bank's SMS number (0.16.0). */
  const [linkFor, setLinkFor] = useState<string | undefined>();
  const openChats = (walletId?: string) => {
    setLinkFor(walletId);
    go('smschats');
  };

  /** Shows the screen the address says. */
  const show = (y = 0) => {
    const next = readRoute();
    const apply = () => {
      flushSync(() => { setRoute(next); setTab(readTab(next)); });
      current.current = next;
      if (y) scrollBack(y);
      else window.scrollTo({ top: 0 });
    };
    // The same screen (a window over it closed): it stays exactly where it is.
    if (next === current.current) return setTab(readTab(next));
    // Part 7: screens slide in (forward) or out (back) where the browser supports View Transitions.
    if (!('startViewTransition' in document) || reducedMotion()) return apply();
    const a = depth(current.current);
    const b = depth(next);
    document.documentElement.dataset.nav = b === a ? 'tab' : b > a ? 'fwd' : 'back';
    document.startViewTransition(apply);
  };
  const go = (r: Route) => whenSettled(() => {
    if (r === readRoute()) return;
    keepState({ asY: window.scrollY });
    const st = appState();
    history.pushState({ asTab: TABS.includes(r as Tab) ? r : readTab(readRoute()), asIndex: (st.asIndex ?? 0) + 1 }, '', '#' + r);
    show();
  });
  /** The arrow of a screen: the screen before it, or its tab when the app was opened right on it. */
  const back = () => whenSettled(() => {
    if (appState().asIndex) return goBack();
    history.replaceState({ asTab: readTab(readRoute()) }, '', '#' + (depth(readRoute()) ? readTab(readRoute()) : 'home'));
    show();
  });
  const backRef = useRef(back);
  backRef.current = back;

  useEffect(() => {
    const onHash = () => undoingBack() || show(appState().asY);
    window.addEventListener('hashchange', onHash);
    const offBack = listenBackButton(() => backRef.current());
    refreshDigitalWallets();
    // A bank SMS while the app is open: offer to record it at once (0.14.0).
    startSmsWatch(() => toast({ text: text.current('ph.newTx'), action: { label: text.current('ph.record'), run: () => target.current('sms') } }));
    const offTargets = watchTargets((x) => target.current(x));
    startAutoBackup(text.current('more.version'), () => {
      prepareGoogle();
      const run = () => backupToDrive(text.current('more.version'), true).then(() => toast({ text: text.current('bk.driveDone'), tone: 'ok' }), () => toast({ text: text.current('bk.driveFailed'), tone: 'warn' }));
      toast({ text: text.current('bk.autoAsk'), action: { label: text.current('bk.autoGo'), run } });
    });
    return () => {
      window.removeEventListener('hashchange', onHash);
      offBack();
      offTargets();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openNew = () => setTxSheet({ open: true, kind: 'expense' });
  const closeForms = () => {
    setTxSheet((s) => ({ ...s, open: false, edit: undefined }));
    setCombined({ open: false });
    setInvest({ open: false });
    setPersonSheet({ open: false });
    setAsking(undefined);
  };
  /** The six kinds of "+" (0.10.3, Ali): opens the form of one kind and closes the others. */
  const addKind = (k: AddKind) => {
    closeForms();
    if (k === 'combined') setCombined({ open: true });
    else if (k === 'invest') setInvest({ open: true });
    else if (k === 'person') setPersonSheet({ open: true });
    else setTxSheet({ open: true, kind: k });
  };
  /** Investment (0.10.2): its own form, from "+", Home and Assets. */
  const openInvest = (mode?: InvestMode, assetId?: string, at?: string) => setInvest({ open: true, mode, assetId, at });
  const recordPerson = (s: Omit<PersonSheetState, 'open'>) => setPersonSheet({ open: true, ...s });
  /** Opens the right form for any entry; a bank SMS still waiting is asked what it was first (0.13.0, Ali). */
  const openEntry = (e: Entry) => (smsWaiting(e) ? setAsking(e) : openForm(e));
  /** An SMS entry as the kind the user picked: that kind's form, filled in from the SMS. */
  const openSmsAs = (e: Entry, k: AddKind) => {
    const d = smsDraft(e, k);
    closeForms();
    if (k === 'invest') setInvest({ open: true, edit: d });
    else openForm(d);
  };
  const changeSmsKind = async (id: string, k: AddKind) => {
    const e = await db.entries.get(id);
    if (e) openSmsAs(e, k);
  };
  const openForm = (e: Entry) => {
    // A buy or sale (0.9.7) opens the Investment form; an old "Investment" expense opens it to be linked (0.10.2).
    if (e.aq || isUnlinkedInvestment(e)) return setInvest({ open: true, edit: e });
    if (e.meta.form === 'combined') setCombined({ open: true, edit: e });
    else if (e.meta.form === 'person') setPersonSheet({ open: true, edit: e });
    else setTxSheet({ open: true, kind: e.kind as TxSheetState['kind'], edit: e });
  };
  /** What a notification, or the menu on a long press of the icon, asked for (0.14.0, Shahab). */
  const openTarget = async (x: OpenTarget) => {
    closeForms();
    if (x === 'add:budget') {
      go('budgets');
      return setNewBudget(true);
    }
    if (x === 'budgets' || x === 'due') return go(x);
    if (x !== 'sms') return addKind(x === 'add:invest' ? 'invest' : 'expense');
    go('sms');
    if (isAndroidApp()) await checkInbox().catch(() => 0);
    // Straight to the newest one that waits for "what was this?".
    const [newest] = await smsTodo();
    if (newest) openEntry(newest);
  };
  const text = useRef(t);
  text.current = t;
  const target = useRef(openTarget);
  target.current = openTarget;

  // Android keeps the menu's names, the user's language and the number still waiting for the evening reminder.
  const waiting = useSmsTodo().length;
  useEffect(() => { tellPhone(lang, t); }, [lang, waiting, evening]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (welcomed && !guide && guideDone()) askOnce(); }, [welcomed, guide]);

  const closeTx = useCallback(() => setTxSheet((s) => ({ ...s, open: false, edit: undefined })), []);

  return (
    <div className="shell">
      <main className="content">
        {route === 'home' && (
          <Home onSeeAll={() => go('transactions')} onOpen={openEntry} onWallets={() => go('wallets')} onWallet={(id) => go(`wallet:${id}`)} onBudgets={() => go('budgets')} onDue={() => go('due')} onSms={() => go('sms')} onAsset={(id) => go(`asset:${id}`)} onAssets={() => go('assets')} />
        )}
        {route === 'due' && <DueScreen onBack={back} onOpenEntry={openEntry} />}
        {route === 'security' && <SecurityScreen onBack={back} />}
        {route === 'sms' && <SmsScreen onBack={back} onOpenEntry={openEntry} onChats={() => openChats()} onChat={(k) => { setLinkFor(undefined); go(`smschat:${k}`); }} incoming={SHARED_SMS} />}
        {route === 'smschats' && <SmsChatsScreen onBack={back} onOpen={(k) => go(`smschat:${k}`)} />}
        {route.startsWith('smschat:') && <SmsChatScreen id={route.slice(8)} forWallet={linkFor} onBack={back} onAccounts={() => go('wallets')} />}
        {route === 'transactions' && <Transactions onAdd={openNew} onOpen={openEntry} />}
        {route === 'reports' && <Reports onOpen={openEntry} onPeople={() => go('people')} onPerson={(id) => go(`person:${id}`)} />}
        {route === 'more' && <More onWallets={() => go('wallets')} onCategories={() => go('categories')} onPeople={() => go('people')} onBudgets={() => go('budgets')} onTags={() => go('tags')} onDue={() => go('due')} onSms={() => go('sms')} onSecurity={() => go('security')} onAssets={() => go('assets')} onGuide={() => setGuide(true)} />}
        {route === 'assets' && <AssetsScreen onBack={back} onOpenWallet={(id) => go(`wallet:${id}`)} onOpenAsset={(id) => go(`asset:${id}`)} onInvest={openInvest} onOpenEntry={openEntry} />}
        {route.startsWith('asset:') && <AssetDetail id={route.slice(6)} onBack={back} onInvest={openInvest} onOpenEntry={openEntry} onOpenWallet={(id) => go(`wallet:${id}`)} />}
        {route === 'tags' && <TagsScreen onBack={back} onOpen={(id) => go(`tag:${id}`)} />}
        {route.startsWith('tag:') && <TagDetail id={route.slice(4)} onBack={back} onOpenEntry={openEntry} />}
        {route === 'budgets' && <BudgetsScreen onBack={back} add={newBudget} onAddOpened={() => setNewBudget(false)} />}
        {route === 'wallets' && <WalletsScreen onBack={back} onOpen={(id) => go(`wallet:${id}`)} />}
        {route === 'categories' && <CategoriesScreen onBack={back} />}
        {route === 'people' && <PeopleScreen onBack={back} onOpen={(id) => go(`person:${id}`)} onRecord={recordPerson} />}
        {route.startsWith('wallet:') && <WalletDetail id={route.slice(7)} onBack={back} onOpenEntry={openEntry} onInvest={openInvest} onOpenAsset={(id) => go(`asset:${id}`)} onSmsNumbers={openChats} />}
        {route.startsWith('person:') && (
          <PersonDetail id={route.slice(7)} onBack={back} onRecord={recordPerson} onOpenEntry={openEntry} />
        )}
      </main>
      <BottomNav tab={tab} onTab={go} onAdd={openNew} badge={{ home: dueCount }} />
      <DueWatcher onCount={setDueCount} />
      <NotifyPrompt ready={welcomed && !guide} />
      <BudgetWatcher onOpen={() => target.current('budgets')} />
      <TxSheet
        state={txSheet}
        onClose={closeTx}
        onKind={addKind}
        onSmsKind={changeSmsKind}
        onInvest={(convert) => { closeTx(); setInvest({ open: true, edit: convert }); }}
      />
      <CombinedSheet open={combined.open} edit={combined.edit} start={combined.start} onClose={() => setCombined({ open: false })} onKind={addKind} onSmsKind={changeSmsKind} />
      <InvestSheet state={invest} onClose={() => setInvest((s) => ({ ...s, open: false, edit: undefined }))} onKind={addKind} onSmsKind={changeSmsKind} />
      <PersonOpSheet state={personSheet} onClose={() => setPersonSheet({ open: false })} onKind={addKind} onSmsKind={changeSmsKind} />
      <SmsKindSheet entry={asking} onClose={() => setAsking(undefined)} onPick={openSmsAs} onFlipped={setAsking} />
      {guide && <Guide onClose={() => setGuide(false)} />}
    </div>
  );
}
