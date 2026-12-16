package ir.asapp.money;

import android.Manifest;
import android.content.Intent;
import android.provider.Settings;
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

/**
 * Bank SMS for the A&S app (Part 4, 0.7.0).
 *
 * The web part (src/lib/sms-native.ts) reads the SMS inbox from the last time it looked ("readInbox"), every time the
 * app starts or comes back to the screen, and when SmsReceiver says a new SMS has arrived ("sms" event). It reads,
 * recognises and records bank SMS itself; nothing leaves the phone. Only SMS are read, never sent.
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

    /** Opened from the bank SMS notification: tell the web part to show the SMS screen. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && "sms".equals(intent.getStringExtra(SmsReceiver.OPEN_EXTRA))) {
            intent.removeExtra(SmsReceiver.OPEN_EXTRA);
            JSObject o = new JSObject();
            o.put("target", "sms");
            notifyListeners("open", o, true);
        }
    }

    /** Whether the app was started by the bank SMS notification (asked once at start). */
    @PluginMethod
    public void openedFrom(PluginCall call) {
        JSObject r = new JSObject();
        Intent i = getActivity() != null ? getActivity().getIntent() : null;
        boolean sms = i != null && "sms".equals(i.getStringExtra(SmsReceiver.OPEN_EXTRA));
        if (sms) i.removeExtra(SmsReceiver.OPEN_EXTRA);
        r.put("sms", sms);
        call.resolve(r);
    }

    /** Turns the receiver on / off (it ignores SMS while automatic reading is off). */
    @PluginMethod
    public void setAuto(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getContext().getSharedPreferences(SmsReceiver.PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean("auto", on).apply();
        call.resolve();
    }

    /** SMS the receiver kept while the app was closed (emptied after this): [{ address, body, date }]. */
    @PluginMethod
    public void takePending(PluginCall call) {
        org.json.JSONArray list = SmsReceiver.take(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < list.length(); i++) {
            org.json.JSONObject m = list.optJSONObject(i);
            if (m == null) continue;
            JSObject o = new JSObject();
            o.put("address", m.optString("address", ""));
            o.put("body", m.optString("body", ""));
            o.put("date", m.optLong("date", 0L));
            out.put(o);
        }
        JSObject r = new JSObject();
        r.put("messages", out);
        call.resolve(r);
    }

    private boolean smsGranted() {
        return getPermissionState("sms") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sms", smsGranted());
        // Android 13+ blocks "restricted" permissions (SMS among them) for apps installed from an APK file rather
        // than an app store: the request then fails without asking. The user must allow it in App info first.
        r.put("sideloaded", sideloaded());
        r.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(r);
    }

    /** True when the app wasn't installed by an app store (e.g. from a downloaded APK file). */
    private boolean sideloaded() {
        try {
            String pkg = getContext().getPackageName();
            String installer;
            if (Build.VERSION.SDK_INT >= 30) {
                installer = getContext().getPackageManager().getInstallSourceInfo(pkg).getInstallingPackageName();
            } else {
                installer = getContext().getPackageManager().getInstallerPackageName(pkg);
            }
            return installer == null || installer.equals("com.google.android.packageinstaller") || installer.equals("com.android.packageinstaller");
        } catch (Exception e) {
            return true;
        }
    }

    /** Opens this app's "App info" page (where "Allow restricted settings" and the SMS permission are). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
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

    /** SMS in the inbox received after `since` (ms), oldest first: [{ address, body, date }]. */
    @PluginMethod
    public void readInbox(PluginCall call) {
        if (!smsGranted()) {
            call.reject("no-permission");
            return;
        }
        long since = call.getLong("since", 0L);
        int limit = call.getInt("limit", 500);
        JSArray list = new JSArray();
        String[] cols = { "address", "body", "date" };
        try (Cursor c = getContext().getContentResolver().query(
                Uri.parse("content://sms/inbox"), cols, "date > ?", new String[] { String.valueOf(since) }, "date ASC")) {
            if (c != null) {
                int n = 0;
                while (c.moveToNext() && n < limit) {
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
}
