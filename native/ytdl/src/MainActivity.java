package org.rootenterprise.ytdl;

import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.*;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;

public final class MainActivity extends Activity {
    private static final int INK = 0xff101d20, PANEL = 0xff223538, LIGHT = 0xfff1f6ec,
            MUTED = 0xffbacbc7, MINT = 0xffa8e9c6, BORDER = 0xff43595a;
    private final Button[] modes = new Button[3];
    private Options.Mode mode;
    private EditText link, title, prefix;
    private CheckBox clean;
    private TextView description, preview, status;
    private Button action;
    private ProgressBar progress;
    private LinearLayout result;
    private Uri saved;
    private SharedPreferences prefs;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        prefs = getSharedPreferences("options", MODE_PRIVATE);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(22), dp(24), dp(22), dp(28));
        body.setFocusableInTouchMode(true);
        scroll.addView(body);
        if (Build.VERSION.SDK_INT >= 35) {
            scroll.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return insets;
            });
        }
        setContentView(scroll);

        LinearLayout brand = row(body, 0);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.icon);
        brand.addView(icon, dp(42), dp(42));
        TextView wordmark = text(brand, "  YTDL", 29, LIGHT, 0);
        wordmark.setTypeface(Typeface.DEFAULT_BOLD);
        text(body, "Share a video to YTDL or paste its link.", 15, MUTED, 12);

        LinearLayout url = row(body, 18);
        link = field(url, "Video link", 0, 1);
        link.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        Button paste = button(url, "Paste", 0, 0);
        paste.setOnClickListener(v -> {
            ClipData clip = getSystemService(android.content.ClipboardManager.class).getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0 || clip.getItemAt(0).getText() == null)
                toast("Copy a video link first.");
            else receive(clip.getItemAt(0).getText());
        });

        label(body, "Save as");
        LinearLayout choices = row(body, 8);
        String[] labels = {"Video", "MP3", "Best video"};
        for (int index = 0; index < modes.length; index++) {
            Options.Mode choice = Options.Mode.values()[index];
            modes[index] = button(choices, labels[index], 0, 1);
            modes[index].setOnClickListener(v -> select(choice));
        }
        description = text(body, "", 14, MUTED, 8);

        label(body, "File name");
        title = field(body, "Use the video title", 8, 0);
        prefix = field(body, "Optional prefix", 8, 0);
        clean = new CheckBox(this);
        clean.setText("Lowercase with hyphens");
        clean.setTextSize(15);
        clean.setTextColor(LIGHT);
        clean.setChecked(prefs.getBoolean("clean", true));
        clean.setMinHeight(dp(48));
        add(body, clean, 3, 0);
        preview = text(body, "", 14, MINT, 0);
        preview.setMaxLines(2);
        preview.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        TextWatcher watcher = new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) { updatePreview(); }
        };
        title.addTextChangedListener(watcher);
        prefix.addTextChangedListener(watcher);
        clean.setOnCheckedChangeListener((v, checked) -> updatePreview());
        select(Options.Mode.valueOf(prefs.getString("mode", "VIDEO")));

        action = button(body, "", 20, 0);
        action.setMinHeight(dp(56));
        action.setTextSize(17);
        action.setOnClickListener(v -> submit());
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        add(body, progress, 10, 0);
        status = text(body, "", 15, LIGHT, 12);
        status.setMaxLines(4);
        status.setEllipsize(TextUtils.TruncateAt.END);
        result = row(body, 10);
        button(result, "Open", 0, 1).setOnClickListener(v -> viewFile(false));
        button(result, "Share", 0, 1).setOnClickListener(v -> viewFile(true));
        TextView folder = text(body, "Downloads/YTDL", 14, MUTED, 16);
        folder.setGravity(Gravity.CENTER);
        folder.setMinHeight(dp(48));
        folder.setOnClickListener(v -> {
            try { startActivity(new Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)); }
            catch (ActivityNotFoundException e) { toast("Open Downloads in your Files app."); }
        });

        if (savedState != null) {
            link.setText(savedState.getString("link"));
            title.setText(savedState.getString("title"));
            prefix.setText(savedState.getString("prefix"));
            clean.setChecked(savedState.getBoolean("clean"));
            select(Options.Mode.valueOf(savedState.getString("mode")));
        } else receive(getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT));
    }

    @Override public void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("link", link.getText().toString());
        out.putString("title", title.getText().toString());
        out.putString("prefix", prefix.getText().toString());
        out.putBoolean("clean", clean.isChecked());
        out.putString("mode", mode.name());
    }

    @Override public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receive(intent.getCharSequenceExtra(Intent.EXTRA_TEXT));
    }

    private void receive(CharSequence text) {
        if (text == null) return;
        String url = Options.firstLink(text.toString());
        if (url.isEmpty()) {
            toast("Share or paste an HTTPS video link.");
            return;
        }
        if (!url.equals(link.getText().toString())) title.setText("");
        link.setText(url);
        link.setError(null);
    }

    @Override public void onStart() {
        super.onStart();
        DownloadService.observer = this::refresh;
        refresh();
    }

    @Override public void onStop() {
        DownloadService.observer = null;
        super.onStop();
    }

    private void select(Options.Mode choice) {
        mode = choice;
        for (int i = 0; i < modes.length; i++) {
            boolean active = choice.ordinal() == i;
            style(modes[i], active);
            modes[i].setSelected(active);
        }
        switch (mode) {
            case MP3: description.setText("yy   ·   Audio only, converted to MP3"); break;
            case BEST: description.setText("Y   ·   Best video and audio, merged when needed"); break;
            default: description.setText("y   ·   Full video with sound, automatic quality");
        }
        updatePreview();
        if (action != null) refresh();
    }

    private Options options() {
        return new Options(link.getText().toString(), mode, prefix.getText().toString(),
                title.getText().toString(), clean.isChecked());
    }

    private void updatePreview() {
        String example = options().fileName("Video Title", mode == Options.Mode.MP3 ? "mp3" : "");
        preview.setText(mode == Options.Mode.MP3 ? example : example + "  ·  original extension");
    }

    private void refresh() {
        DownloadService.State s = DownloadService.state;
        action.setEnabled(true);
        action.setText(s.busy ? "Cancel download" : mode == Options.Mode.MP3 ? "Download MP3" : "Download video");
        style(action, !s.busy);
        progress.setVisibility(s.busy ? View.VISIBLE : View.GONE);
        progress.setIndeterminate(s.percent < 0);
        if (s.percent >= 0) progress.setProgress(s.percent);
        saved = s.saved;
        String message = s.message;
        if (message.isEmpty()) {
            SharedPreferences recent = getSharedPreferences("recent", MODE_PRIVATE);
            if (recent.contains("uri")) {
                saved = Uri.parse(recent.getString("uri", ""));
                message = recent.getString("name", "");
            }
        }
        result.setVisibility(saved == null ? View.GONE : View.VISIBLE);
        status.setVisibility(message.isEmpty() ? View.GONE : View.VISIBLE);
        status.setText(saved == null ? message : "Saved  ·  " + message);
    }

    private void submit() {
        Intent intent = new Intent(this, DownloadService.class);
        if (DownloadService.state.busy) {
            startService(intent.setAction(DownloadService.CANCEL));
            return;
        }
        Options opts = options();
        if (opts.url.isEmpty()) {
            link.setError("Enter an HTTPS video link.");
            link.requestFocus();
            return;
        }
        prefs.edit().putBoolean("clean", opts.clean).putString("mode", mode.name()).apply();
        getSystemService(InputMethodManager.class)
                .hideSoftInputFromWindow(action.getWindowToken(), 0);
        action.setEnabled(false);
        startForegroundService(intent.putExtra("link", opts.url).putExtra("mode", mode.name())
                .putExtra("title", opts.title).putExtra("prefix", opts.prefix).putExtra("clean", opts.clean));
        if (Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("asked", false)
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            prefs.edit().putBoolean("asked", true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    private void viewFile(boolean share) {
        try {
            String type = getContentResolver().getType(saved);
            if (type == null) { toast("The file may have moved. Check Downloads."); return; }
            Intent intent = new Intent(share ? Intent.ACTION_SEND : Intent.ACTION_VIEW);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (share) {
                intent.setType(type).putExtra(Intent.EXTRA_STREAM, saved);
                intent.setClipData(ClipData.newRawUri("YTDL", saved));
            } else intent.setDataAndType(saved, type);
            startActivity(share ? Intent.createChooser(intent, "Share download") : intent);
        } catch (ActivityNotFoundException | SecurityException e) {
            toast("Open the file from Downloads.");
        }
    }

    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void add(LinearLayout parent, View view, int top, int weight) {
        boolean row = parent.getOrientation() == LinearLayout.HORIZONTAL;
        int width = row ? (weight == 0 ? -2 : 0) : -1;
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(width, -2, weight);
        params.topMargin = dp(top);
        if (row && parent.getChildCount() > 0) params.setMarginStart(dp(7));
        parent.addView(view, params);
    }

    private LinearLayout row(LinearLayout parent, int top) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        add(parent, row, top, 0);
        return row;
    }

    private void label(LinearLayout parent, String content) {
        text(parent, content, 17, LIGHT, 21).setTypeface(Typeface.DEFAULT_BOLD);
    }

    private TextView text(LinearLayout parent, String content, int size, int color, int top) {
        TextView v = new TextView(this);
        v.setText(content);
        v.setTextSize(size);
        v.setTextColor(color);
        add(parent, v, top, 0);
        return v;
    }

    private GradientDrawable box(int color, int border) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), border);
        return bg;
    }

    private EditText field(LinearLayout parent, String hint, int top, int weight) {
        EditText v = new EditText(this);
        v.setHint(hint);
        v.setContentDescription(hint);
        v.setTextSize(16);
        v.setHintTextColor(MUTED);
        v.setTextColor(LIGHT);
        v.setSingleLine();
        v.setFilters(new InputFilter[]{new InputFilter.LengthFilter(weight > 0 ? 8192 : 180)});
        v.setMinHeight(dp(52));
        v.setBackground(box(INK, BORDER));
        v.setPadding(dp(14), dp(10), dp(14), dp(10));
        v.setOnFocusChangeListener((field, focused) -> field.setBackground(box(INK, focused ? MINT : BORDER)));
        add(parent, v, top, weight);
        return v;
    }

    private void style(Button v, boolean selected) {
        v.setTextColor(selected ? INK : LIGHT);
        v.setBackground(box(selected ? MINT : PANEL, selected ? MINT : BORDER));
    }

    private Button button(LinearLayout parent, String label, int top, int weight) {
        Button v = new Button(this);
        v.setAllCaps(false);
        v.setText(label);
        v.setTextSize(14);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setMinHeight(dp(50));
        v.setPadding(dp(6), dp(10), dp(6), dp(10));
        style(v, false);
        add(parent, v, top, weight);
        return v;
    }
}
