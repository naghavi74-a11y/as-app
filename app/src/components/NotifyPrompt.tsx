/**
 * The question for notifications (0.34.0, Shahab): a small window from the bottom, some days after the first use (lib/notify-ask.ts). It
 * comes only while nothing is open and nothing is being typed, a little after the start, and any way of closing it means "Later".
 * What it promises is what really comes: the Android app has the evening reminder, new bank SMS and budgets; the web version the due dates.
 */
import { useEffect, useState } from 'react';
import { Bell, CalendarClock, Gauge, MessageSquareText, Moon } from 'lucide-react';
import { openWindows } from '../lib/back';
import type { Key } from '../lib/i18n';
import { askedSoFar, neverAsk, timeToAsk, wasAsked } from '../lib/notify-ask';
import { askNotifications, notifyStatus } from '../lib/phone';
import { useSettings } from '../lib/settings';
import { isAndroidApp } from '../lib/sms-native';
import { onboardedAt, typing } from './Onboarding';
import { usePush } from './Push';
import { Sheet, useToast } from './ui';

/** Seconds in the app, on screen, before it comes. */
const SHOW_AFTER = 20;

export function NotifyPrompt({ ready }: { ready: boolean }) {
  const { t } = useSettings();
  const toast = useToast();
  const push = usePush();
  const [open, setOpen] = useState(false);
  const android = isAndroidApp();
  const possible = android || push.state === 'off' || push.state === 'install';

  useEffect(() => {
    if (!ready || !possible || open || !timeToAsk(Date.now(), onboardedAt(), askedSoFar())) return;
    let seen = 0;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      if (++seen < SHOW_AFTER || openWindows() || typing()) return;
      window.clearInterval(timer);
      if (android && (await notifyStatus()).on) return;
      if (openWindows() || typing()) return;
      wasAsked();
      setOpen(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ready, possible, open, android]);

  const yes = async () => {
    setOpen(false);
    if (!android) return push.set(true);
    if (await askNotifications()) {
      neverAsk();
      toast({ text: t('push.hello'), tone: 'ok' });
    }
  };
  const list: [typeof Bell, Key][] = android
    ? [[MessageSquareText, 'push.ask.sms'], [Moon, 'push.ask.evening'], [Gauge, 'push.ask.budget']]
    : [[CalendarClock, 'push.ask.due'], [Moon, 'push.ask.evening']];

  return (
    <>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('push.ask.title')}
        footer={
          <div className="guide-foot">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>{t('push.ask.later')}</button>
            <button type="button" className="btn-primary" onClick={yes}>{t(push.state === 'install' ? 'push.how' : 'push.ask.yes')}</button>
          </div>
        }
      >
        <div className="ask-notify">
          <span className="ask-bell" aria-hidden="true"><Bell size={28} /></span>
          <p>{t(android ? 'push.ask.textApp' : 'push.ask.text')}</p>
          <ul>
            {list.map(([Icon, k]) => <li key={k}><Icon size={20} aria-hidden="true" /> {t(k)}</li>)}
          </ul>
        </div>
      </Sheet>
      {push.ui}
    </>
  );
}
