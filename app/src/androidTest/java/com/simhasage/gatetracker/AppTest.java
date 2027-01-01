package com.simhasage.gatetracker;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;

import androidx.core.content.FileProvider;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.json.JSONArray;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@RunWith(AndroidJUnit4.class)
public class AppTest {
    private final Context context = ApplicationProvider.getApplicationContext();
    private Store store;

    @Before
    public void clean() throws Exception {
        new File(context.getFilesDir(), "state.json").delete();
        store = new Store(context);
        JSONArray old = new JSONArray(store.listPdfs());
        for (int i = 0; i < old.length(); i++) store.deletePdf(old.getJSONObject(i).getString("id"));
    }

    /** A content:// link with a display name, like the ones the file picker returns. */
    private Uri file(String name, String content) throws IOException {
        File dir = new File(context.getFilesDir(), "pdfs/test-source");
        dir.mkdirs();
        File file = new File(dir, name);
        Files.write(file.toPath(), content.getBytes());
        return FileProvider.getUriForFile(context, context.getPackageName() + ".files", file);
    }

    private static String js(ActivityScenario<MainActivity> app, String code) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        app.onActivity(a -> a.web.evaluateJavascript(code, value -> {
            result.set(value);
            latch.countDown();
        }));
        assertTrue("No answer to " + code, latch.await(20, TimeUnit.SECONDS));
        return result.get();
    }

    private static void waitFor(ActivityScenario<MainActivity> app, String condition) throws Exception {
        for (int i = 0; i < 100; i++) {
            if ("true".equals(js(app, condition))) return;
            Thread.sleep(200);
        }
        fail("Never true: " + condition);
    }

    private static final String READY = "!!document.querySelector('#today-list input')";

    @Test
    public void tickSurvivesRestart() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            js(app, "document.querySelector('#today-list input').click()");
            waitFor(app, "Object.keys(state.marks).length === 1");
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            assertEquals("1", js(app, "Object.keys(state.marks).length"));
            app.recreate();
            waitFor(app, READY);
            assertEquals("1", js(app, "Object.keys(state.marks).length"));
        }
    }

    @Test
    public void importedPdfIsListedReadableAndDeletable() throws Exception {
        store.importPdf(file("My notes.pdf", "%PDF-1.4 test"));
        String id = new JSONArray(store.listPdfs()).getJSONObject(0).getString("id");
        Uri shared = FileProvider.getUriForFile(context, context.getPackageName() + ".files", store.pdf(id));
        try (InputStream in = context.getContentResolver().openInputStream(shared)) {
            assertEquals("%PDF-1.4 test", new String(in.readAllBytes()));
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            assertEquals("\"My notes\"", js(app, "Object.values(state.pdfs)[0].name"));
            js(app, "deleteSheet('" + id + "'); document.querySelector('#panel .bad').click()");
            waitFor(app, "Object.keys(state.pdfs).length === 0");
        }
        assertEquals("[]", store.listPdfs());
    }

    @Test
    public void themeChangesSystemBarsAndSurvivesRestart() throws Exception {
        // Progress saved by version 1.0, which had no theme.
        store.save("{\"v\":1,\"marks\":{\"ds.c\":{\"s\":\"done\",\"d\":\"2027-01-01\"}}}");
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            assertEquals("\"done\"", js(app, "state.marks['ds.c'].s"));
            js(app, "themeSheet(); [...document.querySelectorAll('#panel button')].find(b => b.textContent === 'Black').click()");
            waitFor(app, "document.documentElement.dataset.mode === 'black'");
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            assertEquals("\"rgb(0, 0, 0)\"", js(app, "getComputedStyle(document.body).backgroundColor"));
            app.onActivity(a -> {
                android.view.View root = (android.view.View) a.web.getParent();
                assertEquals(android.graphics.Color.BLACK,
                        ((android.graphics.drawable.ColorDrawable) root.getBackground()).getColor());
                assertEquals(0, a.getWindow().getInsetsController().getSystemBarsAppearance()
                        & android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            });
        }
    }

    @Test
    public void nonPdfIsRefusedAndLeavesNothing() throws Exception {
        Uri uri = file("fake.pdf", "hello");
        assertThrows(IOException.class, () -> store.importPdf(uri));
        assertEquals("[]", store.listPdfs());
        assertEquals(0, new File(context.getFilesDir(), "incoming").list().length);
    }

    @Test
    public void brokenProgressFileIsKeptAside() throws Exception {
        store.save("{broken");
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
        }
        assertTrue(context.getFilesDir().list((d, n) -> n.startsWith("state-broken-")).length > 0);
    }

    @Test
    public void appCannotGoOnline() {
        assertEquals(PackageManager.PERMISSION_DENIED,
                context.checkSelfPermission(android.Manifest.permission.INTERNET));
    }
}
