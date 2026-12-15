package ir.asapp.money;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.regex.Pattern;

/**
 * Wakes up when any SMS arrives (even with the app closed). It keeps nothing: the SMS stays in the phone's inbox,
 * where the app reads it. If the app is on screen it is told to read now; otherwise, for an SMS that looks like a
 * bank transaction, a notification says so and opens the app, which records it.
 */
public class SmsReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "bank_sms";
    private static final int NOTE_ID = 4004;
    /** Words that bank transaction SMS use (Persian), and a number. */
    private static final Pattern BANKISH = Pattern.compile("(مانده|موجودی|برداشت|واریز|مبلغ|خرید|انتقال)");

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0) return;
        StringBuilder body = new StringBuilder();
        for (SmsMessage p : parts) if (p != null && p.getDisplayMessageBody() != null) body.append(p.getDisplayMessageBody());
        String text = body.toString().replace('ي', 'ی').replace('ك', 'ک');
        if (!BANKISH.matcher(text).find() || !text.matches("(?s).*[0-9۰-۹].*")) return;

        SmsReaderPlugin plugin = SmsReaderPlugin.active;
        if (plugin != null && SmsReaderPlugin.visible) {
            // The SMS is written to the inbox a moment after this broadcast: let the app read it shortly.
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(plugin::newSms, 1500);
            return;
        }
        notifyUser(ctx);
    }

    private static void notifyUser(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "پیامک بانک", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("A&S")
            .setContentText("تراکنش بانکی تازه رسید. برای ثبت، بزن.")
            .setContentIntent(pi)
            .setAutoCancel(true);
        nm.notify(NOTE_ID, b.build());
    }

    static void clearNotification(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTE_ID);
    }
}
