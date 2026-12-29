package ir.asapp.money;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/**
 * The app outside its own screen (0.14.0, Shahab; web part: src/lib/phone.ts): the menu on a long press of its icon, the
 * evening reminder, and what a tap on a notification or a menu item should open.
 */
@CapacitorPlugin(name = "Phone", permissions = { @Permission(alias = "notify", strings = { "android.permission.POST_NOTIFICATIONS" }) })
public class PhonePlugin extends Plugin {

    @Override
    public void load() {
        Reminder.schedule(getContext());
    }

    private static String target(Intent i) {
        // Opened again from the recent apps: Android hands over the old intent; it was already dealt with.
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        String t = i.getStringExtra(Notes.OPEN_EXTRA);
        i.removeExtra(Notes.OPEN_EXTRA);
        return t;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String t = target(intent);
        if (t == null) return;
        JSObject o = new JSObject();
        o.put("target", t);
        notifyListeners("open", o, true);
    }

    /** What the app was started for (asked once at start). */
    @PluginMethod
    public void openedFor(PluginCall call) {
        JSObject r = new JSObject();
        String t = getActivity() != null ? target(getActivity().getIntent()) : null;
        if (t != null) r.put("target", t);
        call.resolve(r);
    }

    /** The start-up motion is over (lib/intro.ts): the bars get the app's graphite (styles.xml). */
    @PluginMethod
    public void introDone(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            MainActivity a = (MainActivity) getActivity();
            a.runOnUiThread(() -> a.bars(0xFF171C1F));
        }
        call.resolve();
    }

    /** The user's choice for the evening reminder, the language, and how many transactions wait for details now. */
    @PluginMethod
    public void setState(PluginCall call) {
        Reminder.prefs(getContext()).edit()
            .putBoolean("remind", Boolean.TRUE.equals(call.getBoolean("remind", true)))
            .putString("lang", call.getString("lang", "fa"))
            .putInt("todo", call.getInt("todo", 0))
            .putInt("fresh", 0)
            .apply();
        Reminder.schedule(getContext());
        shortcuts(call.getString("addTx", ""), call.getString("addInvest", ""), call.getString("addBudget", ""));
        call.resolve();
    }

    private void shortcuts(String tx, String invest, String budget) {
        List<ShortcutInfoCompat> list = new ArrayList<>();
        add(list, "add:expense", tx, R.drawable.ic_sc_add);
        add(list, "add:invest", invest, R.drawable.ic_sc_invest);
        add(list, "add:budget", budget, R.drawable.ic_sc_budget);
        if (!list.isEmpty()) ShortcutManagerCompat.setDynamicShortcuts(getContext(), list);
    }

    private void add(List<ShortcutInfoCompat> list, String target, String label, int icon) {
        if (label == null || label.isEmpty()) return;
        list.add(new ShortcutInfoCompat.Builder(getContext(), target)
            .setShortLabel(label)
            .setIcon(IconCompat.createWithResource(getContext(), icon))
            .setRank(list.size())
            .setIntent(Notes.open(getContext(), target))
            .build());
    }

    @PluginMethod
    public void notifyStatus(PluginCall call) {
        JSObject r = new JSObject();
        boolean on = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        r.put("on", on);
        // Android doesn't ask (again): only its own settings can turn them on.
        r.put("denied", !on && (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == PermissionState.DENIED || getPermissionState("notify") == PermissionState.GRANTED));
        call.resolve(r);
    }

    /** 0.34.0: the notification settings of this app. */
    @PluginMethod
    public void notifySettings(PluginCall call) {
        Intent i = Build.VERSION.SDK_INT >= 26
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no settings page");
        }
    }

    /** A budget is near or at its limit and the app is not on the screen (0.20.0): the text comes ready from the app. */
    @PluginMethod
    public void budgetNote(PluginCall call) {
        Notes.show(getContext(), 8500, "budget", call.getString("channel", "Budget"), call.getString("title", ""), call.getString("text", ""), "budgets");
        notifyStatus(call);
    }

    /** Only the store's own addresses: the Myket app, or its website over https. */
    static boolean storeLink(Uri uri) {
        if ("myket".equals(uri.getScheme())) return true;
        String host = uri.getHost();
        return "https".equals(uri.getScheme()) && ("myket.ir".equals(host) || "www.myket.ir".equals(host));
    }

    /** 0.30.0 "Update": opens the first address that some app on the phone can open (Myket itself, else its web page). */
    @PluginMethod
    public void openLink(PluginCall call) {
        boolean opened = false;
        try {
            List<String> links = call.getArray("links", new JSArray()).toList();
            for (String link : links) {
                Uri uri = Uri.parse(link);
                if (!storeLink(uri)) continue;
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    opened = true;
                    break;
                } catch (ActivityNotFoundException e) {
                    // No app for this one: the next address.
                }
            }
        } catch (JSONException e) {
            // Not a list of addresses: nothing is opened.
        }
        JSObject r = new JSObject();
        r.put("opened", opened);
        call.resolve(r);
    }

    @PluginMethod
    public void askNotify(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == PermissionState.GRANTED) notifyStatus(call);
        else requestPermissionForAlias("notify", call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        notifyStatus(call);
    }
}
