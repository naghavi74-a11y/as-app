package ir.asapp.money;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.AccountPicker;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;
import java.util.Collections;

/**
 * Google sign-in (0.8.1) and backup to Google Drive (Part 5, 0.8.0): chooseAccount() shows Android's account chooser
 * (any Google account on the phone, or "add account"); authorize() asks Google for permission to use that account's
 * email and the app's hidden folder in its Drive, and returns a short-lived access token. The web part (src/lib/google-drive.ts)
 * does the uploads. Needs an "Android" OAuth client in Google Cloud for package ir.asapp.money + the signing key's
 * SHA-1 (see docs/GOOGLE-SETUP.md).
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private ActivityResultLauncher<Intent> picker;
    private PluginCall pending;
    private PluginCall picking;

    @Override
    public void load() {
        launcher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = pending;
            pending = null;
            if (call == null) return;
            if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                call.reject("cancelled");
                return;
            }
            try {
                done(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()));
            } catch (Exception e) {
                call.reject("failed: " + e.getMessage());
            }
        });
        picker = getActivity().registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
            PluginCall call = picking;
            picking = null;
            if (call == null) return;
            Intent data = result.getData();
            String name = data == null ? null : data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
            if (result.getResultCode() != Activity.RESULT_OK || name == null) {
                call.reject("cancelled");
                return;
            }
            JSObject o = new JSObject();
            o.put("email", name);
            call.resolve(o);
        });
    }

    @PluginMethod
    public void chooseAccount(PluginCall call) {
        picking = call;
        Intent i = AccountPicker.newChooseAccountIntent(
            new AccountPicker.AccountChooserOptions.Builder()
                .setAllowableAccountsTypes(Collections.singletonList("com.google"))
                .setAlwaysShowAccountPicker(true)
                .build()
        );
        picker.launch(i);
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        String email = call.getString("email");
        AuthorizationRequest.Builder b = AuthorizationRequest.builder()
            .setRequestedScopes(Arrays.asList(new Scope("https://www.googleapis.com/auth/drive.appdata"), new Scope("email")));
        if (email != null && !email.isEmpty()) b.setAccount(new Account(email, "com.google"));
        AuthorizationRequest req = b.build();
        Identity.getAuthorizationClient(getActivity()).authorize(req)
            .addOnSuccessListener(r -> {
                if (r.hasResolution()) {
                    if (!interactive || r.getPendingIntent() == null) {
                        call.reject("needs-consent");
                        return;
                    }
                    pending = call;
                    launcher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
                } else {
                    done(call, r);
                }
            })
            .addOnFailureListener(e -> call.reject("failed: " + e.getMessage()));
    }

    private void done(PluginCall call, AuthorizationResult r) {
        if (r.getAccessToken() == null) {
            call.reject("no-token");
            return;
        }
        JSObject o = new JSObject();
        o.put("accessToken", r.getAccessToken());
        call.resolve(o);
    }
}
