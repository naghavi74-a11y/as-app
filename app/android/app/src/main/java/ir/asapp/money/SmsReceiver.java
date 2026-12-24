package ir.asapp.money;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import java.util.regex.Pattern;

/**
 * Wakes up when an SMS arrives (even with the app closed), only while automatic reading is on in the app
 * (SmsReaderPlugin.setAuto). It keeps nothing and sends nothing: the SMS stays in the phone's inbox, where the app
 * reads it on the device. If the app is on screen it is told to read now; otherwise, for an SMS from a number the user
 * linked to an account (0.16.0) that reports a finished transaction, a notification opens the app.
 *
 * 0.9.5 (Shahab, 18 Dec: Google Play Protect called the 0.9.4 APK harmful): no word lists for codes and no
 * copies of SMS text here any more. All sorting of codes, adverts and reminders happens in the app (sms-filter.ts).
 */
public class SmsReceiver extends BroadcastReceiver {
    static final String PREFS = "as_sms";
    private static final int NOTE_ID = 4004;

    /** A finished transaction: the bank says money moved or what is left. */
    private static final Pattern DONE_TX = Pattern.compile("(مانده|موجودی|برداشت\\s*شد|واریز\\s*شد|انجام\\s*شد|کسر\\s*شد|پرداخت\\s*شد|منتقل\\s*شد|بدهکار|بستانکار)");
    private static final Pattern MONEY = Pattern.compile("(ریال|تومان|مبلغ|برداشت|واریز|خرید|انتقال|پرداخت|مانده|موجودی)");
    private static final Pattern AMOUNT = Pattern.compile("\\d{1,3}(?:,\\d{3})+|\\d{4,}");

    /** Western digits and Persian letters, as in sms.ts normalizeSms. */
    static String normalize(String s) {
        StringBuilder b = new StringBuilder(s.length());
        for (char ch : s.toCharArray()) {
            if (ch >= '۰' && ch <= '۹') b.append((char) ('0' + (ch - '۰')));
            else if (ch >= '٠' && ch <= '٩') b.append((char) ('0' + (ch - '٠')));
            else if (ch == 'ي' || ch == 'ى') b.append('ی');
            else if (ch == 'ك') b.append('ک');
            else if (ch == '٬' || ch == '،') b.append(',');
            else if (ch == '\u200c') b.append(' ');
            else if (ch == '*' || ch == '\r' || ch == '‎' || ch == '‏' || ch == 'ـ') continue;
            else b.append(ch);
        }
        return b.toString();
    }

    /** Worth a notification: clearly a finished bank transaction. */
    static boolean transaction(String raw) {
        String s = normalize(raw);
        return DONE_TX.matcher(s).find() && MONEY.matcher(s).find() && AMOUNT.matcher(s.replaceAll("\\d{1,2}:\\d{2}", "")).find();
    }

    /** The number is linked to one of the user's accounts. */
    private static boolean linked(Context ctx, String from) {
        java.util.Set<String> keys = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getStringSet("keys", null);
        return keys != null && keys.contains(SenderKey.of(from));
    }

    static boolean autoOn(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("auto", false);
    }

    /** Older versions kept SMS here; drop anything left over (nothing is kept any more). */
    static void clearOld(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (p.contains("pending")) p.edit().remove("pending").apply();
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        Reminder.schedule(ctx); // the evening reminder, lost when the phone restarts
        if (!autoOn(ctx)) return;
        SmsReaderPlugin plugin = SmsReaderPlugin.active;
        if (plugin != null && SmsReaderPlugin.visible) {
            // The SMS is written to the inbox a moment after this broadcast: let the app read it shortly.
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(plugin::newSms, 1500);
            return;
        }
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0 || parts[0] == null || !linked(ctx, parts[0].getDisplayOriginatingAddress())) return;
        StringBuilder body = new StringBuilder();
        for (SmsMessage p : parts) if (p != null && p.getDisplayMessageBody() != null) body.append(p.getDisplayMessageBody());
        if (!transaction(body.toString())) return;
        notifyUser(ctx);
        // The app still runs behind another one: it records the SMS now, so a budget that gets full is told at once (0.20.0).
        if (plugin != null) new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(plugin::newSms, 1500);
    }

    /** "A new bank transaction: record it." Several unseen ones are counted in one notification (only the count is kept). */
    private static void notifyUser(Context ctx) {
        SharedPreferences p = Reminder.prefs(ctx);
        int n = p.getInt("fresh", 0) + 1;
        p.edit().putInt("fresh", n).apply();
        boolean en = "en".equals(p.getString("lang", "fa"));
        String title = n == 1 ? (en ? "New bank transaction" : "تراکنش بانکی تازه") : (en ? n + " new bank transactions" : Notes.digits(n) + " تراکنش بانکی تازه");
        Notes.show(ctx, NOTE_ID, "bank_tx", en ? "Bank transactions" : "تراکنش بانکی", title, en ? "Tap to record it." : "برای ثبت کردنش بزن.", "sms");
    }

    static void clearNotification(Context ctx) {
        Notes.cancel(ctx, NOTE_ID);
    }
}
