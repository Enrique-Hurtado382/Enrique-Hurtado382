import com.enriquehurtado.lienzoia.engine.NativeListener;
import com.enriquehurtado.lienzoia.engine.SdNative;
import java.io.FileOutputStream;

public class JniDriver implements NativeListener {
    String lastStage = ""; int stageEvents, stepEvents, previews; long handle; int cancelAtStep = -1; boolean cancelUpscaleAtFirstTile;
    public void onStage(String s, long c, long t) {
        if (!s.equals(lastStage)) System.out.println("  STAGE " + s + " " + c + "/" + t);
        lastStage = s; stageEvents++;
        if (cancelAtStep >= 0 && s.equals("sampling") && c >= cancelAtStep) {
            cancelAtStep = -1;
            final long h = handle;
            new Thread(() -> SdNative.cancel(h)).start();  // cancelar desde otro hilo, como la interfaz
        }
    }
    public void onStep(int step, int steps, float sec) {
        stepEvents++;
        if (cancelUpscaleAtFirstTile && lastStage.equals("upscale") && step >= 1) { cancelUpscaleAtFirstTile = false; SdNative.cancelUpscale(); }
    }
    public void onPreview(byte[] rgb, int w, int h, int c) {
        if (previews++ == 0) System.out.println("  PREVIEW " + w + "x" + h + "x" + c + " bytes=" + rgb.length + " ok=" + (rgb.length == w * h * c));
    }
    static void ppm(String path, byte[] rgb, int w, int h) throws Exception {
        try (FileOutputStream f = new FileOutputStream(path)) { f.write(("P6\n" + w + " " + h + "\n255\n").getBytes()); f.write(rgb); }
    }
    static void check(boolean ok, String what) { System.out.println((ok ? "OK   " : "FALLO ") + what); if (!ok) System.exit(2); }

    public static void main(String[] a) throws Exception {
        String model = a[0], esrgan = a[1], out = a[2];
        String devices = SdNative.initBackends("", false, "");
        check(devices.startsWith("CPU"), "initBackends -> " + devices.trim());
        check(SdNative.currentCpuVariant().length() > 0, "currentCpuVariant -> " + SdNative.currentCpuVariant());
        check(SdNative.cpuVariants("/no/existe").isEmpty(), "cpuVariants sin directorio");
        check(!SdNative.switchCpuVariant("/no/existe", "libggml-cpu-x.so"), "switchCpuVariant rechaza variantes inexistentes: " + SdNative.lastError());
        long h = SdNative.createEngine(model, 4, "CPU", true, true, true);
        check(h != 0, "createEngine " + SdNative.lastError());

        JniDriver l = new JniDriver(); l.handle = h;
        int[] info = new int[4];
        long t0 = System.currentTimeMillis();
        byte[] rgb = SdNative.generate(h, "retrato de una niña con sombrero rojo 🎨, ñandú al fondo", "dedos deformes, borroso",
                256, 256, 3, 6f, 7L, "euler_a", "discrete", 0, false, 256, 0.25f, true, l, info);
        System.out.println("  generate " + (System.currentTimeMillis() - t0) / 1000 + "s info=" + info[0] + "," + info[1] + "," + info[2] + "," + info[3]);
        check(rgb != null && info[3] == 0 && rgb.length == 256 * 256 * 3 && info[2] == 3, "generate devuelve 256x256 RGB");
        check(l.stageEvents > 0 && l.stepEvents > 0 && l.previews > 0, "callbacks: etapas=" + l.stageEvents + " pasos=" + l.stepEvents + " previews=" + l.previews);
        ppm(out + "/jni_gen.ppm", rgb, 256, 256);

        // Cancelación desde otro hilo.
        JniDriver c = new JniDriver(); c.handle = h; c.cancelAtStep = 1;
        int[] info2 = new int[4];
        byte[] none = SdNative.generate(h, "a red car", "", 256, 256, 8, 6f, 1L, "euler_a", "discrete", 0, false, 256, 0.25f, false, c, info2);
        check(none == null && info2[3] == 10, "cancelar generación (estado " + info2[3] + ": " + SdNative.lastError() + ")");

        // Mejora x4 de un recorte de 64x64 (un solo mosaico).
        byte[] crop = new byte[64 * 64 * 3];
        for (int y = 0; y < 64; y++) System.arraycopy(rgb, ((y + 96) * 256 + 96) * 3, crop, y * 64 * 3, 64 * 3);
        JniDriver u = new JniDriver();
        int[] info3 = new int[4];
        byte[] up = SdNative.upscale(esrgan, 4, "CPU", crop, 64, 64, 128, 16, u, info3);
        check(up != null && info3[0] == 256 && info3[1] == 256 && info3[2] == 4 && up.length == 256 * 256 * 3, "upscale x4 -> " + info3[0] + "x" + info3[1]);
        ppm(out + "/jni_up.ppm", up, 256, 256);

        // Cancelar la mejora tras el primer mosaico (imagen 160x160 con mosaicos de 96 -> 4 mosaicos).
        byte[] big = new byte[160 * 160 * 3];
        for (int y = 0; y < 160; y++) System.arraycopy(rgb, ((y + 40) * 256 + 40) * 3, big, y * 160 * 3, 160 * 3);
        JniDriver uc = new JniDriver(); uc.cancelUpscaleAtFirstTile = true;
        int[] info4 = new int[4];
        byte[] upc = SdNative.upscale(esrgan, 4, "CPU", big, 160, 160, 96, 16, uc, info4);
        check(upc == null && info4[3] == 10, "cancelar mejora (estado " + info4[3] + ")");

        // Tamaño de imagen incorrecto -> error controlado, sin cierre.
        int[] info5 = new int[4];
        check(SdNative.upscale(esrgan, 4, "CPU", new byte[10], 64, 64, 128, 16, null, info5) == null && info5[3] != 0, "entrada inválida rechazada");

        SdNative.destroyEngine(h);
        check(SdNative.recentLog().length() > 0, "recentLog");
        System.out.println("TODO OK");
    }
}
