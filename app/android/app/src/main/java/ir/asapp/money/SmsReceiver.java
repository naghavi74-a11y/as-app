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
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Wakes up when any SMS arrives (even with the app closed). Stage 1 + 2 of SMS reading (0.9.1, Shahab 16 Dec):
 * - Only when automatic reading is on in the app (SmsReaderPlugin.setAuto).
 * - Codes / second passwords / login messages / adverts / SMS without an amount are dropped here (same rules as
 *   src/lib/sms-filter.ts), so they never raise a notification.
 * - Any other SMS is SAVED here first (a small queue, "pending"), then the app takes it (takePending), saves it in its
 *   own SMS list and reads it. The notification therefore always points to an SMS that is kept and shown on the
 *   app's SMS screen (recorded, or waiting for the user's review); tapping it opens that screen.
 */
public class SmsReceiver extends BroadcastReceiver {
    static final String PREFS = "as_sms";
    private static final String CHANNEL = "bank_sms";
    private static final int NOTE_ID = 4004;
    static final String OPEN_EXTRA = "as_open";

    private static final String CODE_WORD = "(?:رمز|کد|پسورد|گذرواژه|password|passcode|code|pin|otp)";
    private static final String CODE_KIND = "(?:پویا|پویای|یک\\s*بار|یکبار|موقت|دوم|ورود|تایید|تأیید|امنیتی|فعال\\s*سازی|فعالسازی|اینترنتی|یکتا|احراز|شناسایی|تراکنش|خرید|عبور|verification|one[\\s-]*time|login|security)";
    private static final Pattern OTP_PAIR = Pattern.compile(CODE_WORD + "[^\\n\\d]{0,12}" + CODE_KIND + "|" + CODE_KIND + "[^\\n\\d]{0,6}" + CODE_WORD, Pattern.CASE_INSENSITIVE);
    private static final Pattern OTP_WARN = Pattern.compile("(به\\s*(?:هیچ\\s*)?(?:کس|شخص|عنوان)|در\\s*اختیار\\s*(?:دیگران|کسی|هیچ)|افشا|ندهید|نگویید|اعلام\\s*نکنید|do\\s*not\\s*share|don'?t\\s*share)", Pattern.CASE_INSENSITIVE);
    private static final Pattern OTP_TIME = Pattern.compile("(اعتبار|معتبر|منقضی|انقضا|expire|valid)[^\\n]{0,25}(ثانیه|دقیقه|second|minute|\\d{1,2}:\\d{2})", Pattern.CASE_INSENSITIVE);
    private static final Pattern OTP_CODE = Pattern.compile(CODE_WORD + "[^\\n\\d]{0,20}[:：]?\\s*\\d{4,8}(?!\\d|,)", Pattern.CASE_INSENSITIVE);
    private static final Pattern DONE_TX = Pattern.compile("(مانده|موجودی|برداشت\\s*شد|واریز\\s*شد|انجام\\s*شد|کسر\\s*شد|پرداخت\\s*شد|منتقل\\s*شد|نشست|پرید|بدهکار|بستانکار)");
    private static final Pattern AUTH = Pattern.compile("(ورود\\s*(?:موفق|ناموفق)?\\s*به\\s*(?:حساب|اینترنت\\s*بانک|همراه\\s*بانک|اپلیکیشن|برنامه|سامانه|پنل)|تغییر\\s*(?:رمز|کلمه\\s*عبور)|دستگاه\\s*(?:جدید|دیگری)|login|sign[\\s-]*in|logged\\s*in|تلاش\\s*ناموفق)", Pattern.CASE_INSENSITIVE);
    private static final Pattern ADS = Pattern.compile("(تخفیف|جایزه|قرعه\\s*کشی|قرعه‌کشی|هدیه|جشنواره|کمپین|ثبت\\s*نام|ثبت‌نام|دانلود|نصب\\s*کنید|کلیک|پیشنهاد\\s*ویژه|فرصت|طرح\\s*جدید|اعطای|تسهیلات\\s*ویژه|بدون\\s*ضامن|لغو\\s*\\d{1,2}|انصراف\\s*\\d{1,2})", Pattern.CASE_INSENSITIVE);
    private static final Pattern REMIND = Pattern.compile("(مهلت\\s*پرداخت|یادآوری|سررسید|بدهی\\s*شما|لطفا\\s*(?:نسبت\\s*به\\s*)?پرداخت|جهت\\s*پرداخت|قابل\\s*پرداخت|صورتحساب)");
    private static final Pattern LINK = Pattern.compile("(https?://|www\\.|\\b[a-z0-9-]+\\.(?:ir|com|me|app|link)\\b)", Pattern.CASE_INSENSITIVE);
    private static final Pattern MONEY = Pattern.compile("(ریال|تومان|مبلغ|برداشت|واریز|خرید|انتقال|پرداخت|مانده|موجودی|rial|irr)", Pattern.CASE_INSENSITIVE);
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

    /** Stage 2 (same as sms-filter.ts prefilter): true when the SMS may be a transaction. */
    static boolean candidate(String raw) {
        String s = normalize(raw);
        boolean done = DONE_TX.matcher(s).find();
        boolean pair = OTP_PAIR.matcher(s).find();
        int signs = (pair ? 1 : 0) + (OTP_WARN.matcher(s).find() ? 1 : 0) + (OTP_TIME.matcher(s).find() ? 1 : 0) + (OTP_CODE.matcher(s).find() ? 1 : 0);
        if ((pair && (!done || signs >= 2)) || (!done && signs >= 2)) return false;
        if (AUTH.matcher(s).find() && !done) return false;
        if (!done && ADS.matcher(s).find() && (LINK.matcher(s).find() || !AMOUNT.matcher(s).find() || s.contains("لغو") || s.contains("انصراف"))) return false;
        if (!done && REMIND.matcher(s).find()) return false;
        return MONEY.matcher(s).find() && AMOUNT.matcher(s.replaceAll("\\d{1,2}:\\d{2}", "")).find();
    }

    static boolean autoOn(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("auto", false);
    }

    /** Stage 1: keeps the SMS until the app takes it. */
    static synchronized void keep(Context ctx, String address, String body, long date) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray list = new JSONArray(p.getString("pending", "[]"));
            JSONObject m = new JSONObject();
            m.put("address", address == null ? "" : address);
            m.put("body", body);
            m.put("date", date);
            list.put(m);
            while (list.length() > 300) list.remove(0);
            p.edit().putString("pending", list.toString()).commit();
        } catch (Exception ignored) {
        }
    }

    /** The kept SMS, emptied. */
    static synchronized JSONArray take(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray list = new JSONArray(p.getString("pending", "[]"));
            p.edit().putString("pending", "[]").commit();
            return list;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        if (!autoOn(ctx)) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null || parts.length == 0) return;
        StringBuilder body = new StringBuilder();
        String address = "";
        for (SmsMessage p : parts) {
            if (p == null) continue;
            if (p.getDisplayMessageBody() != null) body.append(p.getDisplayMessageBody());
            if (address.isEmpty() && p.getDisplayOriginatingAddress() != null) address = p.getDisplayOriginatingAddress();
        }
        String text = body.toString();
        if (text.trim().isEmpty() || !candidate(text)) return;

        keep(ctx, address, text, System.currentTimeMillis());
        SmsReaderPlugin plugin = SmsReaderPlugin.active;
        if (plugin != null && SmsReaderPlugin.visible) {
            plugin.newSms();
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
        Intent open = new Intent(ctx, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(OPEN_EXTRA, "sms");
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int n = 0;
        try {
            n = new JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("pending", "[]")).length();
        } catch (Exception ignored) {
        }
        String text = n > 1 ? n + " پیامک بانکی تازه ذخیره شد. برای دیدن و ثبت، بزن." : "پیامک بانکی تازه ذخیره شد. برای دیدن و ثبت، بزن.";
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
