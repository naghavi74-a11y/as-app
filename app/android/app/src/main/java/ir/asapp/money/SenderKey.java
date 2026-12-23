package ir.asapp.money;

/**
 * One key per SMS sender, however the phone writes it: the same rule as `senderKey()` and `personalNumber()` in
 * app/src/lib/sms.ts and sms-senders.ts (0.16.0). Change both together; app/tests/sms-senders.test.mts compares them.
 * Plain Java, no Android classes.
 */
final class SenderKey {
    private SenderKey() {}

    static String of(String from) {
        if (from == null) return "";
        StringBuilder b = new StringBuilder(from.length());
        for (char ch : from.toCharArray()) {
            if (ch >= '۰' && ch <= '۹') b.append((char) ('0' + (ch - '۰')));
            else if (ch >= '٠' && ch <= '٩') b.append((char) ('0' + (ch - '٠')));
            else if (ch == 'ي' || ch == 'ى') b.append('ی');
            else if (ch == 'ك') b.append('ک');
            else if (Character.isWhitespace(ch) || ch == '\u00a0' || ch == '-' || ch == '(' || ch == ')' || ch == '\u200e' || ch == '\u200f' || ch == '\u202a' || ch == '\u202c') continue;
            else b.append(ch);
        }
        String f = b.toString().toLowerCase(java.util.Locale.ROOT);
        String m = f.startsWith("+98") ? f.substring(3) : f.startsWith("0098") ? f.substring(4) : f;
        if (m.matches("9\\d{9}")) return "0" + m;
        if (f.matches("(98|0)9\\d{9}")) return "0" + f.substring(f.length() - 10);
        String n = f.startsWith("+") ? f.substring(1) : f;
        if (n.startsWith("00")) n = n.substring(2);
        return n.matches("98\\d{5,}") ? n.substring(2) : n;
    }

    /** A person's mobile number: never a bank. */
    static boolean personal(String key) {
        return key.matches("09\\d{9}") && !key.startsWith("099999");
    }
}
