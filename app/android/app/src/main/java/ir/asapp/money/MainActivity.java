package ir.asapp.money;

import android.os.Bundle;
import android.view.View;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own native part: catching and reading bank SMS (Part 4).
        registerPlugin(SmsReaderPlugin.class);
        // Part 5: fingerprint lock and Google Drive backup.
        registerPlugin(BiometricPlugin.class);
        registerPlugin(GoogleDrivePlugin.class);
        // 0.14.0: menu on a long press of the icon, evening reminder.
        registerPlugin(PhonePlugin.class);
        // 0.34.0: the login code from its SMS, after the user allows it.
        registerPlugin(OtpPlugin.class);
        super.onCreate(savedInstanceState);
        // The start-up motion is on the logo's own dark; PhonePlugin.introDone() gives the bars the app's graphite back.
        bars(0xFF071A2B);
        keyboardFirst();
    }

    /** The colour of Android's own bars above and below the app. */
    void bars(int color) {
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
    }

    /**
     * 0.18.0 (Shahab): Back while the keyboard is open only closes the keyboard. Added after Capacitor's own callback, so
     * it is asked first; with no keyboard on the screen it steps aside. The app checks once more (lib/keyboard.ts), for
     * phones that send Back after the keyboard is already gone.
     */
    private void keyboardFirst() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                View root = getWindow().getDecorView();
                WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(root);
                if (insets != null && insets.isVisible(WindowInsetsCompat.Type.ime())) {
                    WindowCompat.getInsetsController(getWindow(), root).hide(WindowInsetsCompat.Type.ime());
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
