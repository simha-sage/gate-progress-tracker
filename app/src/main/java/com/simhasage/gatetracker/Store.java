package com.simhasage.gatetracker;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

/** Everything the app keeps: one progress file, and one folder per PDF (pdfs/id/name.pdf). */
final class Store {
    private final ContentResolver resolver;
    private final File stateFile;
    private final File pdfs;
    private final File incoming;
    final Books books;

    Store(Context context) {
        resolver = context.getContentResolver();
        stateFile = new File(context.getFilesDir(), "state.json");
        pdfs = new File(context.getFilesDir(), "pdfs");
        incoming = new File(context.getFilesDir(), "incoming");
        books = new Books(context.getFilesDir());
        pdfs.mkdirs();
        incoming.mkdirs();
    }

    synchronized String load() {
        try {
            return new String(new AtomicFile(stateFile).readFully(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    /** The old file survives if the phone dies or fills up halfway. */
    synchronized boolean save(String json) {
        AtomicFile file = new AtomicFile(stateFile);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(json.getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
            return true;
        } catch (IOException e) {
            if (out != null) file.failWrite(out);
            return false;
        }
    }

    synchronized void keepBroken() {
        stateFile.renameTo(new File(stateFile.getParentFile(), "state-broken-" + System.currentTimeMillis() + ".json"));
    }

    /** Copies a PDF in. It becomes visible only once the copy is complete. Returns true for a question book. */
    boolean importPdf(Uri uri) throws IOException {
        String id = UUID.randomUUID().toString();
        File dir = new File(incoming, id);
        if (!dir.mkdirs()) throw new IOException("No space");
        try {
            File file = new File(dir, safeName(displayName(uri)));
            String volume;
            try (InputStream raw = resolver.openInputStream(uri)) {
                if (raw == null) throw new IOException("Cannot open");
                BufferedInputStream in = new BufferedInputStream(raw, 65536);
                in.mark(1024);
                byte[] head = in.readNBytes(1024);
                if (!new String(head, StandardCharsets.ISO_8859_1).contains("%PDF-")) throw new IOException("Not a PDF");
                in.reset();
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                try (OutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) > 0; ) {
                        out.write(buffer, 0, n);
                        sha.update(buffer, 0, n);
                    }
                }
                volume = Books.volume(String.format("%064x", new BigInteger(1, sha.digest())));
            }
            if (volume != null) {
                if (!file.renameTo(books.file(volume))) throw new IOException("Cannot keep book");
                deleteDir(dir);
                return true;
            }
            if (!dir.renameTo(new File(pdfs, id))) throw new IOException("Cannot keep file");
            return false;
        } catch (IOException | RuntimeException | NoSuchAlgorithmException e) {
            deleteDir(dir);
            throw new IOException(e);
        }
    }

    /** Removes what an interrupted copy left behind. */
    void clearIncoming() {
        File[] dirs = incoming.listFiles();
        if (dirs != null) for (File dir : dirs) deleteDir(dir);
    }

    String listPdfs() {
        JSONArray list = new JSONArray();
        String[] ids = pdfs.list();
        if (ids != null) {
            for (String id : ids) {
                File file = pdf(id);
                if (file == null) continue;
                String name = file.getName();
                try {
                    list.put(new JSONObject().put("id", id)
                            .put("name", name.substring(0, name.length() - 4)).put("size", file.length()));
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
            }
        }
        return list.toString();
    }

    File pdf(String id) {
        if (!id.matches("[0-9a-f-]{36}")) return null;
        File[] files = new File(pdfs, id).listFiles();
        return files == null || files.length == 0 ? null : files[0];
    }

    boolean deletePdf(String id) {
        return pdf(id) == null || deleteDir(new File(pdfs, id));
    }

    private static boolean deleteDir(File dir) {
        File[] files = dir.listFiles();
        if (files != null) for (File file : files) file.delete();
        return dir.delete();
    }

    private String displayName(Uri uri) {
        try (Cursor c = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException e) {
            // Some file apps do not give a name; the fallback below is used.
        }
        return "PDF";
    }

    static String safeName(String name) {
        name = name.replaceAll("(?i)\\.pdf$", "").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        // File names are limited to 255 bytes, and Indian scripts use 3 bytes a letter.
        if (name.length() > 80) name = name.substring(0, name.offsetByCodePoints(0, Math.min(60, name.codePointCount(0, name.length()))));
        if (name.isEmpty() || name.startsWith(".")) name = "PDF" + name;
        return name + ".pdf";
    }
}
