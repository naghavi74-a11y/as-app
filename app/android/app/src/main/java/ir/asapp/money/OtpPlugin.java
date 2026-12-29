package ir.asapp.money;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.phone.SmsRetriever;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Status;

/**
 * The login code from its SMS (0.34.0, Shahab; web part: src/lib/otp.ts): Google's "SMS User Consent". While the app waits for a code,
 * Google Play services shows the one SMS that has a code in it and asks the user; the app gets that SMS only after "Allow". It uses none
 * of the app's SMS permissions and nothing is kept here. On a phone without Google Play services nothing comes, and the code is typed.
 */
@CapacitorPlugin(name = "Otp")
public class OtpPlugin extends Plugin {
    private BroadcastReceiver receiver;
    private PluginCall waiting;

    /** Listens for up to five minutes (Google's limit) and answers with the text of the SMS, or with nothing. */
    @PluginMethod
    public synchronized void waitForSms(PluginCall call) {
        finish(null);
        waiting = call;
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                arrived(intent);
            }
        };
        // SEND_PERMISSION: only Google Play services can send this, no other app on the phone.
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION), SmsRetriever.SEND_PERMISSION, null, ContextCompat.RECEIVER_EXPORTED);
        SmsRetriever.getClient(getContext()).startSmsUserConsent(null).addOnFailureListener(e -> {
            if (waiting == call) finish(null);
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        finish(null);
        call.resolve();
    }

    private synchronized void arrived(Intent intent) {
        Bundle extras = intent.getExtras();
        Status status = extras == null ? null : (Status) extras.get(SmsRetriever.EXTRA_STATUS);
        Intent question = status != null && status.getStatusCode() == CommonStatusCodes.SUCCESS ? extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT) : null;
        if (question == null || waiting == null) {
            finish(null);
            return;
        }
        unlisten();
        try {
            startActivityForResult(waiting, question, "answered");
        } catch (ActivityNotFoundException e) {
            finish(null);
        }
    }

    @ActivityCallback
    private void answered(PluginCall call, ActivityResult result) {
        if (call == null || call != waiting) return;
        Intent data = result.getResultCode() == Activity.RESULT_OK ? result.getData() : null;
        finish(data == null ? null : data.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE));
    }

    private synchronized void finish(String text) {
        unlisten();
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return;
        JSObject r = new JSObject();
        if (text != null) r.put("text", text);
        call.resolve(r);
    }

    private void unlisten() {
        if (receiver == null) return;
        try {
            getContext().unregisterReceiver(receiver);
        } catch (IllegalArgumentException e) {
            // Already gone.
        }
        receiver = null;
    }

    @Override
    protected void handleOnDestroy() {
        finish(null);
        super.handleOnDestroy();
    }
}
