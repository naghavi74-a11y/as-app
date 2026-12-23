package ir.asapp.money;

import android.Manifest;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.json.JSONException;

/**
 * Bank SMS for the A&S app (Part 4, 0.7.0).
 *
 * The web part (src/lib/sms-native.ts) reads the SMS inbox from the last time it looked ("readInbox"), every time the
 * app starts or comes back to the screen, and when SmsReceiver says a new SMS has arrived ("sms" event). It records
 * only SMS of the numbers the user linked to an account (0.16.0), chosen from the phone's chats ("chats"); nothing
 * leaves the phone. Only SMS are read, never sent.
 */
@CapacitorPlugin(
    name = "SmsReader",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS }),
        @Permission(alias = "notify", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class SmsReaderPlugin extends Plugin {

    /** The running plugin (null when the app is closed) and whether the app is on screen. */
    static volatile SmsReaderPlugin active;
    static volatile boolean visible;

    @Override
    public void load() {
        active = this;
        visible = true;
    }

    @Override
    protected void handleOnResume() {
        visible = true;
        SmsReceiver.clearNotification(getContext());
    }

    @Override
    protected void handleOnPause() {
        visible = false;
    }

    @Override
    protected void handleOnDestroy() {
        if (active == this) active = null;
        visible = false;
    }

    /** Called by SmsReceiver while the app is on screen. */
    void newSms() {
        notifyListeners("sms", new JSObject(), true);
    }

    private static Set<String> keysOf(PluginCall call) {
        Set<String> keys = new HashSet<>();
        JSArray list = call.getArray("keys");
        if (list == null) return null;
        try {
            for (Object k : list.toList()) keys.add(String.valueOf(k));
        } catch (JSONException e) {
            return keys;
        }
        return keys;
    }

    /** Turns the receiver on / off, and tells it the numbers linked to an account (it ignores all others). */
    @PluginMethod
    public void setAuto(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        android.content.SharedPreferences.Editor p = getContext().getSharedPreferences(SmsReceiver.PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean("auto", on);
        Set<String> keys = keysOf(call);
        if (keys != null) p.putStringSet("keys", keys);
        p.apply();
        call.resolve();
    }

    /** Older versions kept SMS in the receiver; nothing is kept now, so this is always empty (the app reads the inbox). */
    @PluginMethod
    public void takePending(PluginCall call) {
        SmsReceiver.clearOld(getContext());
        JSObject r = new JSObject();
        r.put("messages", new JSArray());
        call.resolve(r);
    }

    private boolean smsGranted() {
        return getPermissionState("sms") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sms", smsGranted());
        call.resolve(r);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (smsGranted() && (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == PermissionState.GRANTED)) {
            status(call);
            return;
        }
        String[] aliases = Build.VERSION.SDK_INT >= 33 ? new String[] { "sms", "notify" } : new String[] { "sms" };
        requestPermissionForAliases(aliases, call, "accessDone");
    }

    @PermissionCallback
    private void accessDone(PluginCall call) {
        status(call);
    }

    /** SMS in the inbox received after `since` (ms), oldest first (or `newest` first), of these senders if `keys` is given: [{ address, body, date }]. */
    @PluginMethod
    public void readInbox(PluginCall call) {
        if (!smsGranted()) {
            call.reject("no-permission");
            return;
        }
        long since = call.getLong("since", 0L);
        int limit = call.getInt("limit", 500);
        Set<String> keys = keysOf(call);
        boolean newest = Boolean.TRUE.equals(call.getBoolean("newest", false));
        JSArray list = new JSArray();
        String[] cols = { "address", "body", "date" };
        try (Cursor c = getContext().getContentResolver().query(
                Uri.parse("content://sms/inbox"), cols, "date > ?", new String[] { String.valueOf(since) }, newest ? "date DESC" : "date ASC")) {
            if (c != null) {
                int n = 0;
                while (n < limit && c.moveToNext()) {
                    if (keys != null && !keys.contains(SenderKey.of(c.getString(0)))) continue;
                    JSObject m = new JSObject();
                    m.put("address", c.getString(0));
                    m.put("body", c.getString(1));
                    m.put("date", c.getLong(2));
                    list.put(m);
                    n++;
                }
            }
        } catch (Exception e) {
            call.reject("read-failed: " + e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("messages", list);
        call.resolve(r);
    }

    /** One sender in the inbox. */
    private static final class Chat {
        String address;
        int count;
        long date;
        final JSArray bodies = new JSArray();
    }

    /**
     * The SMS chats of the phone, newest first, for choosing the bank's number: [{ address, key, count, date, bodies }].
     * `per` = how many of the newest SMS of each come along; none for a person's number.
     */
    @PluginMethod
    public void chats(PluginCall call) {
        if (!smsGranted()) {
            call.reject("no-permission");
            return;
        }
        int per = call.getInt("per", 12);
        // Reading a full inbox takes a moment: not on the bridge's own thread.
        new Thread(() -> {
            Map<String, Chat> all = new LinkedHashMap<>();
            String[] cols = { "address", "body", "date" };
            try (Cursor c = getContext().getContentResolver().query(Uri.parse("content://sms/inbox"), cols, null, null, "date DESC")) {
                while (c != null && c.moveToNext()) {
                    String address = c.getString(0);
                    String key = SenderKey.of(address);
                    if (key.isEmpty()) continue;
                    Chat chat = all.get(key);
                    if (chat == null) {
                        chat = new Chat();
                        chat.address = address;
                        chat.date = c.getLong(2);
                        all.put(key, chat);
                    }
                    chat.count++;
                    if (chat.count <= per && !SenderKey.personal(key)) chat.bodies.put(c.getString(1) == null ? "" : c.getString(1));
                }
            } catch (Exception e) {
                call.reject("read-failed: " + e.getMessage());
                return;
            }
            JSArray list = new JSArray();
            for (Map.Entry<String, Chat> x : all.entrySet()) {
                JSObject o = new JSObject();
                o.put("key", x.getKey());
                o.put("address", x.getValue().address);
                o.put("count", x.getValue().count);
                o.put("date", x.getValue().date);
                o.put("bodies", x.getValue().bodies);
                list.put(o);
            }
            JSObject r = new JSObject();
            r.put("chats", list);
            call.resolve(r);
        }).start();
    }
}
