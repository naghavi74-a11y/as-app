package ir.asapp.money;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.util.Calendar;

/**
 * Every evening at 10 o'clock (Shahab, 0.14.0): "record what is left of today", with how many bank transactions still
 * wait for their details (a number the app writes down; no transaction or SMS is read here).
 *
 * The alarm needs no special permission, so Android may show it a few minutes after ten. Android drops alarms when the
 * phone restarts; it is set again when the app opens or any SMS arrives (SmsReceiver), so the app needs no "start with
 * the phone" permission (Google Play Protect, see SmsReceiver).
 */
public class Reminder extends BroadcastReceiver {
    static final String PREFS = "as_phone";
    private static final int HOUR = 22;
    private static final int NOTE_ID = 2200;

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static int day(Calendar c) {
        return c.get(Calendar.YEAR) * 1000 + c.get(Calendar.DAY_OF_YEAR);
    }

    /** Sets the next alarm, or takes it away when the user turned the reminder off. */
    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 0, new Intent(ctx, Reminder.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        SharedPreferences p = prefs(ctx);
        // Not before the app has been opened and told us what the user wants.
        if (!p.getBoolean("remind", false)) {
            am.cancel(pi);
            return;
        }
        Calendar now = Calendar.getInstance();
        Calendar at = (Calendar) now.clone();
        at.set(Calendar.HOUR_OF_DAY, HOUR);
        at.set(Calendar.MINUTE, 0);
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        if (!at.after(now)) {
            // Past ten and today's was not shown yet (the alarm is on its way): keep it, don't jump to tomorrow.
            if (now.get(Calendar.HOUR_OF_DAY) == HOUR && p.getInt("shown", 0) != day(now)) at.setTimeInMillis(now.getTimeInMillis() + 60_000);
            else at.add(Calendar.DAY_OF_YEAR, 1);
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.getTimeInMillis(), pi);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        SharedPreferences p = prefs(ctx);
        if (p.getBoolean("remind", false)) {
            p.edit().putInt("shown", day(Calendar.getInstance())).apply();
            boolean en = "en".equals(p.getString("lang", "fa"));
            int left = p.getInt("todo", 0) + p.getInt("fresh", 0);
            String text = left > 0
                ? (en ? left + (left == 1 ? " bank transaction still needs" : " bank transactions still need") + " details." : Notes.digits(left) + " تراکنش بانکی هنوز جزئیات ندارد.")
                : (en ? "Anything left from today? Add it now." : "اگر چیزی از امروز مانده، همین حالا اضافه‌اش کن.");
            Notes.show(ctx, NOTE_ID, "evening", en ? "Evening reminder" : "یادآوری شب", en ? "Record today’s transactions" : "تراکنش‌های امروز را ثبت کن", text, left > 0 ? "sms" : "add:expense");
        }
        schedule(ctx);
    }
}
