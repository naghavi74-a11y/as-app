package ir.asapp.money;

import android.os.Bundle;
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
        super.onCreate(savedInstanceState);
    }
}
