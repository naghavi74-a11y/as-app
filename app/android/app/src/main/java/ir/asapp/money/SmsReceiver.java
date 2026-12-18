package ir.asapp.money;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.regex.Pattern;

/**
 * Wakes up when an SMS arrives (even with the app closed), only while automatic reading is on in the app
 * (SmsReaderPlugin.setAuto). It keeps nothing and sends nothing: the SMS stays in the phone's inbox, where the app
 * reads it on the device. If the app is on screen it is told to read now; otherwise, for an SMS that clearly reports
 * a finished bank transaction (an amount + "withdrawn / deposited / balance"), a notification opens the app.
 *
 * 0.9.5 (Shahab, 18 Dec: Google Play Protect called the 0.9.4 APK harmful): no word lists for codes and no
 * copies of SMS text here any more. All sorting of codes, adverts and reminders happens in the app (sms-filter.ts).
 */
public class SmsReceiver extends BroadcastReceiver {
    static final String PREFS = "as_sms";
    private static final String CHANNEL = "bank_sms";
    private static final int NOTE_ID = 4004;
    static final String OPEN_EXTRA = "as_open";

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
        if (!autoOn(ctx)) return;
        SmsReaderPlugin plugin = SmsReaderPlugin.active;
        if (plugin != null && SmsReaderPlugin.visible) {
            // The SMS is written to the inbox a moment after this broadcast: let the app read it shortly.
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(plugin::newSms, 1500);
            return;
        }
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0) return;
        StringBuilder body = new StringBuilder();
        for (SmsMessage p : parts) if (p != null && p.getDisplayMessageBody() != null) body.append(p.getDisplayMessageBody());
        if (transaction(body.toString())) notifyUser(ctx);
    }

    private static void notifyUser(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "پیامک بانک", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(ctx, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_EXTRA, "sms");
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = "پیامک بانکی تازه رسید. برای دیدن و ثبت، بزن.";
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("A&S")
            .setContentText(text)
            .setContentIntent(pi)
            .setAutoCancel(true);
        nm.notify(NOTE_ID, b.build());
    }

    static void clearNotification(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTE_ID);
    }
}
