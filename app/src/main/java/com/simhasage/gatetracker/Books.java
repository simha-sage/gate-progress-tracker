package com.simhasage.gatetracker;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The question books. The index in assets/ only fits these exact files, so they are known by checksum. */
final class Books {
    private static final Map<String, String> VOLUMES = Map.of(
            "e42a70646bdbc4f86edff44b97555a94c866deda508c761da40c20d95b493a2d", "1",
            "457f9e583b943b3c41e78d8431b09e322123b0d80765396af36ee2100196714f", "2",
            "5c552941136eb96612fabec8a5b2cb67fc07c17023ce15628408ca27d6640c24", "3");
    /** volume / page from 0 / top / height, in points; the width is always the text column. */
    private static final Pattern PATH = Pattern.compile("/([1-3])/(\\d{1,4})/(\\d{1,3})/(\\d{1,3})");
    private static final int LEFT = 50;
    private static final int WIDTH = 510;
    private static final int SCALE = 4;

    private final File dir;

    Books(File filesDir) {
        dir = new File(filesDir, "books");
        dir.mkdirs();
    }

    static String volume(String sha256) {
        return VOLUMES.get(sha256);
    }

    File file(String volume) {
        return new File(dir, "v" + volume + ".pdf");
    }

    /** The volumes that are here, such as "13". */
    String present() {
        StringBuilder out = new StringBuilder();
        for (String v : new String[]{"1", "2", "3"}) if (file(v).exists()) out.append(v);
        return out.toString();
    }

    /** Draws part of a page as a PNG. PdfRenderer allows one page at a time. */
    synchronized InputStream draw(String path) throws IOException {
        Matcher m = PATH.matcher(path);
        if (!m.matches()) throw new IOException("Bad path");
        int page = Integer.parseInt(m.group(2));
        int top = Integer.parseInt(m.group(3));
        int height = Integer.parseInt(m.group(4));
        if (height < 1 || height > 850) throw new IOException("Bad height");
        try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(file(m.group(1)), ParcelFileDescriptor.MODE_READ_ONLY);
             PdfRenderer pdf = new PdfRenderer(fd)) {
            if (page >= pdf.getPageCount()) throw new IOException("No such page");
            Bitmap bitmap = Bitmap.createBitmap(WIDTH * SCALE, height * SCALE, Bitmap.Config.ARGB_8888);
            try (PdfRenderer.Page p = pdf.openPage(page)) {
                bitmap.eraseColor(Color.WHITE);
                Matrix matrix = new Matrix();
                matrix.postTranslate(-LEFT, -top);
                matrix.postScale(SCALE, SCALE);
                p.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
            bitmap.recycle();
            return new ByteArrayInputStream(out.toByteArray());
        }
    }
}
