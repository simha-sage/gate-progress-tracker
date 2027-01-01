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
    public void questionIsDrawnFromTheBook() throws Exception {
        // Stands in for a real volume: 403 pages would be slow, so draw on the page the question uses.
        File book = store.books.file("3");
        android.graphics.pdf.PdfDocument pdf = new android.graphics.pdf.PdfDocument();
        for (int i = 0; i < 30; i++) {
            android.graphics.pdf.PdfDocument.Page page = pdf.startPage(
                    new android.graphics.pdf.PdfDocument.PageInfo.Builder(595, 842, i + 1).create());
            android.graphics.Paint red = new android.graphics.Paint();
            red.setColor(android.graphics.Color.RED);
            page.getCanvas().drawRect(50, 100, 557, 200, red);
            pdf.finishPage(page);
        }
        try (java.io.FileOutputStream out = new java.io.FileOutputStream(book)) {
            pdf.writeTo(out);
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, READY);
            js(app, "window.size = ''; const im = new Image(); im.onload = () => { size = im.naturalWidth + 'x' + im.naturalHeight; };"
                    + "im.onerror = () => { size = 'error'; }; im.src = 'https://book.invalid/3/20/90/60'");
            waitFor(app, "size !== ''");
            assertEquals("\"2040x240\"", js(app, "size"));
            android.graphics.Bitmap b = android.graphics.BitmapFactory.decodeStream(store.books.draw("/3/20/90/60"));
            assertEquals(android.graphics.Color.WHITE, b.getPixel(1000, 20));
            assertEquals(android.graphics.Color.RED, b.getPixel(1000, 100));
            // Opening a topic shows a question.
            js(app, "startQuiz('coa.isa', 'ISA', 'all')");
            waitFor(app, "!!document.querySelector('.paper i')");
        } finally {
            book.delete();
        }
    }

    /** Uses the real volume 3, which the build pushes to the emulator. */
    @Test
    public void realBookIsRecognisedAndItsQuestionsDraw() throws Exception {
        File dir = new File(context.getFilesDir(), "pdfs/test-source");
        dir.mkdirs();
        File copy = new File(dir, "filter1_volume3.pdf");
        try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().getUiAutomation()
                        .executeShellCommand("cat /data/local/tmp/v3.pdf"))) {
            Files.copy(in, copy.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
        org.junit.Assume.assumeTrue("No book pushed", copy.length() > 1000000);
        try {
            assertTrue(store.importPdf(FileProvider.getUriForFile(context, context.getPackageName() + ".files", copy)));
            assertEquals("3", store.books.present());
            assertEquals("[]", store.listPdfs());
            try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
                waitFor(app, READY);
                js(app, "startQuiz('coa.cache', 'Cache', 'all')");
                waitFor(app, "!!document.querySelector('.paper i')");
                // Every word must have ink under it: proof that the index fits the book as Android draws it.
                js(app, "window.ink = ''; (async () => { let bad = 0, n = 0; for (const q of inTopic('coa.cache').slice(0, 5))"
                        + " for (const [p, rows] of Quiz.LAYOUTS[3][q.id]) { const top = Math.floor(Math.min(...rows.map(r => r[0])) / 10);"
                        + " const high = Math.ceil(Math.max(...rows.map(r => r[0] + r[1])) / 10) - top; const im = new Image(); im.crossOrigin = 'anonymous';"
                        + " im.src = `https://book.invalid/3/${p}/${top}/${high}`; await im.decode(); const c = document.createElement('canvas');"
                        + " c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);"
                        + " for (const r of rows) if (r.length > 4) { let at = r[3]; for (let i = 0; i < r[5].length; i += 2) { at += r[5][i]; const w = r[5][i + 1];"
                        + " const d = x.getImageData((at - 500) * .4, (r[0] - top * 10) * .4, Math.max(1, w * .4), r[1] * .4).data; n++;"
                        + " if (!d.some((v, k) => k % 4 < 3 && v < 160)) bad++; at += w; } } } ink = bad + ' of ' + n; })().catch(e => { ink = 'error ' + e; })");
                waitFor(app, "ink !== ''");
                String ink = js(app, "ink");
                assertTrue(ink, ink.matches("\"[0-3] of \\d{3,}\""));
            }
        } finally {
            store.books.file("3").delete();
            copy.delete();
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
