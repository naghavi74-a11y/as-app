/**
 * Notifications of the web version (0.33.0, lib/push.ts): the setting in More, the line in "What's due", and the steps for an iPhone,
 * which allows them only for an app on its Home Screen. The Android app has its own notifications and shows none of this.
 */
import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import type { Key } from '../lib/i18n';
import { localDigits } from '../lib/money';
import { isIos, pushState, turnOff, turnOn } from '../lib/push';
import { accountState } from '../lib/server';
import { neverAsk } from '../lib/notify-ask';
import { useSettings } from '../lib/settings';
import { guideText } from './Guide';
import { Segmented, Sheet, useToast } from './ui';

export function usePush() {
  const { t } = useSettings();
  const toast = useToast();
  const [, again] = useState(0);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState(false);
  useEffect(() => {
    const f = () => again((n) => n + 1);
    window.addEventListener('as-push-changed', f);
    return () => window.removeEventListener('as-push-changed', f);
  }, []);
  const state = pushState();
  const blocked: Key = isIos() ? 'push.blockedIos' : 'due.notifyBlocked';
  const set = async (on: boolean) => {
    if (busy) return;
    if (on && state === 'install') return setSteps(true);
    if (on && (state === 'old' || state === 'blocked')) return toast({ text: t(state === 'old' ? 'push.old' : blocked), tone: 'warn' });
    setBusy(true);
    try {
      if (!on) {
        neverAsk(); // off on purpose: NotifyPrompt.tsx leaves this device alone
        return await turnOff();
      }
      const r = await turnOn();
      if (r === 'on') toast({ text: t('push.hello'), tone: 'ok' });
      else if (r === 'open') toast({ text: t('due.notifyOnToast') });
      else toast({ text: t(r === 'blocked' ? blocked : 'push.failed'), tone: 'warn' });
    } finally {
      setBusy(false);
      again((n) => n + 1);
    }
  };
  return { state, busy, set, blocked, ui: <IosSteps open={steps} onClose={() => setSteps(false)} /> };
}

/** How the app gets on the Home Screen. Who isn't logged in does that first: the app there starts without Safari's data. */
function IosSteps({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useSettings();
  const safari = /Safari\//.test(navigator.userAgent) && !/(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA)\//.test(navigator.userAgent);
  const list: Key[] = [...(accountState() === 'out' ? ['push.ios.login' as const] : []), ...(safari ? [] : ['push.ios.safari' as const]), 'push.ios.share', 'push.ios.add', 'push.ios.open', 'push.ios.on'];
  return (
    <Sheet open={open} onClose={onClose} title={t('push.iosTitle')}>
      <ol className="guide-steps">
        {list.map((k, i) => <li key={k}><span aria-hidden="true">{localDigits(String(i + 1), lang)}</span><span>{guideText(t(k), t)}</span></li>)}
      </ol>
    </Sheet>
  );
}

/** More → Settings. */
export function PushSetting({ push }: { push: ReturnType<typeof usePush> }) {
  const { t } = useSettings();
  const { state, busy, set, blocked, ui } = push;
  if (state === 'none') return null;
  return (
    <div className="setting">
      <span className="setting-label">{t('push.title')}</span>
      {state === 'install' ? (
        <button type="button" className="chip" onClick={() => set(true)}><Bell size={16} aria-hidden="true" /> {t('push.how')}</button>
      ) : state === 'old' || state === 'blocked' ? (
        <span className="setting-hint">{t(state === 'old' ? 'push.old' : blocked)}</span>
      ) : (
        <Segmented<'on' | 'off'>
          label={t('push.title')}
          value={state}
          onChange={(v) => !busy && set(v === 'on')}
          options={[{ value: 'on', label: t('more.on') }, { value: 'off', label: t('more.off') }]}
        />
      )}
      {ui}
    </div>
  );
}

/** The line on top of "What's due". */
export function NotifyCard() {
  const { t } = useSettings();
  const { state, busy, set, blocked, ui } = usePush();
  if (state === 'none') return null;
  const on = state === 'on';
  const no = state === 'blocked' || state === 'old';
  return (
    <div className="notify-row">
      {on ? <BellRing size={18} className="is-in" aria-hidden="true" /> : no ? <BellOff size={18} className="muted" aria-hidden="true" /> : <Bell size={18} className="muted" aria-hidden="true" />}
      <span className="small">{t(on ? 'due.notifyOn' : state === 'blocked' ? blocked : state === 'old' ? 'push.old' : 'due.notifyAsk')}</span>
      {on ? (
        <button type="button" className="link-btn" disabled={busy} onClick={() => set(false)}>{t('due.notifyTurnOff')}</button>
      ) : !no ? (
        <button type="button" className="chip" disabled={busy} onClick={() => set(true)}>{t(state === 'install' ? 'push.how' : 'due.notifyTurnOn')}</button>
      ) : null}
      {ui}
    </div>
  );
}
