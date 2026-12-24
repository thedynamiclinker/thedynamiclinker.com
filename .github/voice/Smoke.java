package org.weboard.smoke;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.RecognitionService;
import android.os.Handler;
import android.os.Looper;
import android.os.RemoteException;
import android.text.InputType;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.LinearLayout;

import java.util.ArrayList;

/** A separate, disposable package with a synthetic Android speech service. Exercises the installed release unchanged. */
public final class Smoke extends Instrumentation {
    private static final String BOARD = "org.weboard.ime.preview";
    private static final String PHRASE = "The blue kite landed near the fountain.";
    private static volatile int calls;
    private static volatile boolean delay;
    private static volatile boolean sent;
    private UiAutomation ui;
    private Host host;
    private String stage = "start";

    public static final class Host extends Activity {
        EditText message, other, password;

        @Override public void onCreate(Bundle state) {
            super.onCreate(state);
            LinearLayout fields = new LinearLayout(this);
            fields.setOrientation(LinearLayout.VERTICAL);
            fields.setPadding(20, 80, 20, 0);
            message = new EditText(this);
            message.setId(101);
            message.setHint("Message");
            message.setInputType(InputType.TYPE_CLASS_TEXT);
            message.setOnEditorActionListener((view, id, event) -> { sent = true; return true; });
            fields.addView(message);
            other = new EditText(this);
            // Same app, field ID and input type, but a different editor connection.
            other.setId(101);
            other.setHint("Other conversation");
            other.setInputType(InputType.TYPE_CLASS_TEXT);
            fields.addView(other);
            password = new EditText(this);
            password.setId(102);
            password.setHint("Password");
            password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            fields.addView(password);
            setContentView(fields);
            message.requestFocus();
        }

        void showKeyboard(EditText field) {
            field.requestFocus();
            field.post(() -> getSystemService(InputMethodManager.class).showSoftInput(field, 0));
        }
    }

    public static final class Speech extends RecognitionService {
        private Callback active;
        @Override protected void onStartListening(Intent input, Callback callback) {
            if (!RecognizerIntent.ACTION_RECOGNIZE_SPEECH.equals(input.getAction())
                    || !RecognizerIntent.LANGUAGE_MODEL_FREE_FORM.equals(input.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL))
                    || !input.getBooleanExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
                    || input.getIntExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 0) != 1
                    || input.getBooleanExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)) {
                try { callback.error(SpeechRecognizer.ERROR_CLIENT); } catch (RemoteException ignored) {}
                return;
            }
            active = callback;
            calls++;
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (active != callback) return;
                active = null;
                ArrayList<String> matches = new ArrayList<>();
                matches.add(PHRASE);
                Bundle result = new Bundle();
                result.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, matches);
                try { callback.results(result); } catch (RemoteException ignored) {}
            }, delay ? 2300 : 400);
        }
        @Override protected void onStopListening(Callback callback) {}
        @Override protected void onCancel(Callback callback) { active = null; }
    }

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        start();
    }

    private static void require(boolean pass) {
        if (!pass) throw new AssertionError();
    }

    private void step(String name) {
        stage = name;
        Bundle status = new Bundle();
        status.putString("step", name);
        sendStatus(1, status);
    }

    // getRootInActiveWindow alone cannot see the keyboard behind a focused editor.
    private AccessibilityNodeInfo find(String name) {
        for (AccessibilityWindowInfo window : ui.getWindows()) {
            AccessibilityNodeInfo root = window.getRoot();
            if (root == null) continue;
            for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByText(name)) {
                if (!BOARD.contentEquals(String.valueOf(node.getPackageName()))) continue;
                if (!name.equalsIgnoreCase(String.valueOf(node.getText()))
                        && !name.equalsIgnoreCase(String.valueOf(node.getContentDescription()))) continue;
                if (node.isVisibleToUser()) return node;
                node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.getId());
            }
        }
        return null;
    }

    private AccessibilityNodeInfo waitFor(String name, long timeout) {
        long until = SystemClock.uptimeMillis() + timeout;
        do {
            AccessibilityNodeInfo node = find(name);
            if (node != null) return node;
            SystemClock.sleep(150);
        } while (SystemClock.uptimeMillis() < until);
        return null;
    }

    private AccessibilityNodeInfo expect(String name) {
        AccessibilityNodeInfo node = waitFor(name, 15000);
        if (node == null) throw new AssertionError("Missing control");
        return node;
    }

    private void press(String name) {
        AccessibilityNodeInfo node = expect(name);
        require(node.isEnabled() && node.isClickable() && node.performAction(AccessibilityNodeInfo.ACTION_CLICK));
    }

    private String message() {
        String[] value = new String[1];
        runOnMainSync(() -> value[0] = host.message.getText().toString());
        return value[0];
    }

    private void waitForCall(int expected) {
        long deadline = SystemClock.uptimeMillis() + 10000;
        while (calls < expected && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(50);
        require(calls == expected);
    }

    private void checkFlow() {
        ui = getUiAutomation();
        AccessibilityServiceInfo info = ui.getServiceInfo();
        info.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
                | AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
        ui.setServiceInfo(info);
        step("normal-field");
        host = (Host) startActivitySync(new Intent(getTargetContext(), Host.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        runOnMainSync(() -> host.showKeyboard(host.message));
        step("one-tap-no-review");
        press("Voice typing");
        long deadline = SystemClock.uptimeMillis() + 15000;
        while (message().isEmpty() && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(100);
        require(calls == 1 && PHRASE.equals(message()) && !sent);
        require(find("Return to insert") == null && find("Insert dictation here?") == null);
        step("cancel-delayed-recognition");
        delay = true;
        press("Voice typing");
        waitForCall(2);
        press("Cancel voice typing");
        SystemClock.sleep(2700);
        require(PHRASE.equals(message()) && !sent);
        step("different-editor-with-same-id");
        press("Voice typing");
        waitForCall(3);
        runOnMainSync(() -> host.showKeyboard(host.other));
        SystemClock.sleep(2700);
        runOnMainSync(() -> require(host.other.getText().length() == 0));
        require(PHRASE.equals(message()) && !sent);
        step("password-no-mic");
        runOnMainSync(() -> host.showKeyboard(host.password));
        String privateLabel = "Dictionary disabled in this private field";
        expect(privateLabel);
        // Absence alone could mean a dismissed keyboard. Check the private strip on both sides.
        require(waitFor("Voice typing", 1100) == null && find(privateLabel) != null);
        require(PHRASE.equals(message()));
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            checkFlow();
            result.putString("dictation", "PASS");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable failure) {
            // Only release fixed stage names, never UI contents or a transcript.
            result.putString("dictation", "FAIL " + stage + " " + failure.getClass().getSimpleName());
            finish(Activity.RESULT_CANCELED, result);
        }
    }
}
