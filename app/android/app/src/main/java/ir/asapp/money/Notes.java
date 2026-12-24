package ir.asapp.money;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** The app's notifications (0.14.0): a bank transaction to record, and the evening reminder. A tap opens the right form. */
final class Notes {
    /** What to open in the app: "sms", "add:expense", "add:invest", "add:budget", "budgets" (App.tsx openTarget). */
    static final String OPEN_EXTRA = "as_open";

    private Notes() {}

    static Intent open(Context ctx, String target) {
        return new Intent(ctx, MainActivity.class)
            .setAction("ir.asapp.money.OPEN." + target)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_EXTRA, target);
    }

    static void show(Context ctx, int id, String channel, String channelName, String title, String text, String target) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_HIGH));
        PendingIntent pi = PendingIntent.getActivity(ctx, id, open(ctx, target), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        nm.notify(id, new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_as)
            .setColor(0xFF0B8F86)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build());
    }

    static void cancel(Context ctx, int id) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(id);
    }

    static String digits(int n) {
        StringBuilder b = new StringBuilder();
        for (char c : String.valueOf(n).toCharArray()) b.append((char) ('۰' + (c - '0')));
        return b.toString();
    }
}
