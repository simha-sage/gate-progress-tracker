package com.simhasage.gatetracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows the screens in assets/ and gives them storage, the file picker and the PDF viewer. */
public class MainActivity extends Activity {
    private static final int PICK = 1;
    private static final ExecutorService COPIER = Executors.newSingleThreadExecutor();
    private static boolean cleaned;

    private Store store;
    private FrameLayout root;
    WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        store = new Store(this);
        if (!cleaned) {
            cleaned = true;
            COPIER.execute(store::clearIncoming);
        }
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true); // only ever loads our own files
        web.getSettings().setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
        web.addJavascriptInterface(new Bridge(), "Native");
        // Question images come from the PDF books on the phone. Nothing is ever fetched.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"book.invalid".equals(url.getHost()) || url.getPath() == null) return null;
                try {
                    return new WebResourceResponse("image/png", null, 200, "OK",
                            Map.of("Access-Control-Allow-Origin", "*"), store.books.draw(url.getPath()));
                } catch (IOException | RuntimeException e) {
                    return new WebResourceResponse("text/plain", null, 404, "Not found", null, null);
                }
            }
        });
        root = new FrameLayout(this);
        root.addView(web);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        // Last theme, so that the app does not flash another colour while it loads.
        SharedPreferences theme = getPreferences(MODE_PRIVATE);
        if (theme.contains("bg")) {
            showBars(theme.getInt("bg", 0), theme.getBoolean("dark", false));
        } else {
            web.setBackgroundColor(getColor(R.color.bg));
        }
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        js("window.onShown && onShown()");
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        web = null;
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("onBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    private void showBars(int colour, boolean dark) {
        root.setBackgroundColor(colour);
        web.setBackgroundColor(colour);
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
    }

    private void js(String code) {
        if (web != null) web.evaluateJavascript(code, null);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK || result != RESULT_OK || data == null) return;
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        js("window.onImporting && onImporting()");
        COPIER.execute(() -> {
            int failed = 0;
            int books = 0;
            for (Uri uri : uris) {
                try {
                    if (store.importPdf(uri)) books++;
                } catch (IOException e) {
                    failed++;
                }
            }
            String done = "window.onImported && onImported(" + failed + "," + books + ")";
            runOnUiThread(() -> js(done));
        });
    }

    private final class Bridge {
        @JavascriptInterface
        public String load() {
            return store.load();
        }

        @JavascriptInterface
        public boolean save(String json) {
            return store.save(json);
        }

        @JavascriptInterface
        public void keepBroken() {
            store.keepBroken();
        }

        @JavascriptInterface
        public String listPdfs() {
            return store.listPdfs();
        }

        @JavascriptInterface
        public boolean deletePdf(String id) {
            return store.deletePdf(id);
        }

        @JavascriptInterface
        public void setBars(String colour, boolean dark) {
            int parsed = Color.parseColor(colour);
            getPreferences(MODE_PRIVATE).edit().putInt("bg", parsed).putBoolean("dark", dark).apply();
            runOnUiThread(() -> {
                if (web != null) showBars(parsed, dark);
            });
        }

        @JavascriptInterface
        public void pickPdfs() {
            runOnUiThread(() -> {
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/pdf")
                            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), PICK);
                } catch (ActivityNotFoundException e) {
                    js("toast('This phone has no file picker.')");
                }
            });
        }

        /** The question books on the phone, such as "13". */
        @JavascriptInterface
        public String books() {
            return store.books.present();
        }

        /** Hands a link to the browser. Only the two sites the app refers to. */
        @JavascriptInterface
        public String openUrl(String url) {
            if (!url.startsWith("https://gateoverflow.in/")
                    && !url.startsWith("https://github.com/GATEOverflow/GO-PDFs/")) return "Unknown link.";
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                return "";
            } catch (ActivityNotFoundException e) {
                return "No browser found.";
            }
        }

        /** Returns a message for the user, or "" if the PDF opened. */
        @JavascriptInterface
        public String openPdf(String id) {
            File file = store.pdf(id);
            if (file == null) return "This PDF is missing.";
            Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", file);
            try {
                startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                return "";
            } catch (ActivityNotFoundException e) {
                return "No PDF viewer found. Install one, such as Google Drive.";
            }
        }
    }
}
