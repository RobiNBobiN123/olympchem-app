package ru.olympchem.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private File getUpdateApkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, "olympchem-update.apk");
    }

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkgName = getContext().getPackageName();
            PackageInfo info = pm.getPackageInfo(pkgName, 0);
            JSObject ret = new JSObject();
            ret.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            ret.put("packageName", pkgName);
            ret.put("canRequestPackageInstalls", canInstallPackages());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Не удалось получить информацию о приложении: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Не указан URL для скачивания APK");
            return;
        }
        final String downloadUrl = rawUrl.trim();
        String rawSha = call.getString("sha256");
        final String expectedSha256 = rawSha != null ? rawSha.trim().toLowerCase(Locale.US) : "";

        executor.execute(() -> {
            File targetFile = getUpdateApkFile();
            File tmpFile = new File(targetFile.getParentFile(), "olympchem-update.apk.tmp");
            if (tmpFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
            }

            HttpURLConnection conn = null;
            try {
                URL currentUrl = new URL(downloadUrl);
                int statusCode = 0;
                for (int hop = 0; hop < 5; hop++) {
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setRequestMethod("GET");
                    statusCode = conn.getResponseCode();
                    if (statusCode == HttpURLConnection.HTTP_MOVED_PERM
                            || statusCode == HttpURLConnection.HTTP_MOVED_TEMP
                            || statusCode == HttpURLConnection.HTTP_SEE_OTHER
                            || statusCode == 307
                            || statusCode == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            break;
                        }
                        currentUrl = new URL(currentUrl, location);
                        continue;
                    }
                    break;
                }

                if (conn == null || statusCode != HttpURLConnection.HTTP_OK) {
                    call.reject("Сервер вернул ошибку загрузки APK (код " + statusCode + ")");
                    return;
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                        ? conn.getContentLengthLong()
                        : conn.getContentLength();

                MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
                byte[] buffer = new byte[16384];
                byte[] magic = new byte[4];
                int magicLen = 0;
                long downloadedBytes = 0;
                long lastEmitAt = 0;

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        sha256.update(buffer, 0, read);
                        if (magicLen < 4) {
                            int copy = Math.min(4 - magicLen, read);
                            System.arraycopy(buffer, 0, magic, magicLen, copy);
                            magicLen += copy;
                        }
                        downloadedBytes += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitAt >= 150) {
                            lastEmitAt = now;
                            emitProgress("downloading", downloadedBytes, totalBytes);
                        }
                    }
                    out.flush();
                }

                emitProgress("downloading", downloadedBytes, totalBytes);

                boolean validZipMagic = magicLen == 4
                        && magic[0] == 0x50
                        && magic[1] == 0x4B
                        && magic[2] == 0x03
                        && magic[3] == 0x04;
                if (downloadedBytes <= 1000 || !validZipMagic) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                    call.reject("Скачанный файл повреждён (не является APK)");
                    return;
                }

                if (expectedSha256.length() == 64) {
                    byte[] digest = sha256.digest();
                    StringBuilder hex = new StringBuilder(64);
                    for (byte b : digest) {
                        hex.append(String.format(Locale.US, "%02x", b & 0xff));
                    }
                    if (!hex.toString().equals(expectedSha256)) {
                        //noinspection ResultOfMethodCallIgnored
                        tmpFile.delete();
                        call.reject("Контрольная сумма APK не совпала");
                        return;
                    }
                }

                if (targetFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }
                if (!tmpFile.renameTo(targetFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                    call.reject("Не удалось сохранить файл обновления во временный кэш");
                    return;
                }

                emitProgress("installing", downloadedBytes, downloadedBytes);
                getActivity().runOnUiThread(() -> triggerInstallOrPermission(call, targetFile));
            } catch (Exception e) {
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }
                call.reject("Ошибка загрузки обновления: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        File apkFile = getUpdateApkFile();
        if (!apkFile.exists() || apkFile.length() <= 1000) {
            call.reject("Файл обновления не найден. Попробуйте скачать заново.");
            return;
        }
        getActivity().runOnUiThread(() -> triggerInstallOrPermission(call, apkFile));
    }

    private void emitProgress(String stage, long downloadedBytes, long totalBytes) {
        int percent = 0;
        if ("installing".equals(stage)) {
            percent = 100;
        } else if (totalBytes > 0) {
            percent = (int) Math.min(100, Math.round((downloadedBytes * 100.0) / totalBytes));
        }
        JSObject payload = new JSObject();
        payload.put("stage", stage);
        payload.put("downloadedBytes", downloadedBytes);
        payload.put("totalBytes", totalBytes);
        payload.put("percent", percent);
        notifyListeners("downloadProgress", payload);
    }

    private void triggerInstallOrPermission(PluginCall call, File apkFile) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackages()) {
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(permIntent);

                JSObject res = new JSObject();
                res.put("status", "permission_required");
                call.resolve(res);
                return;
            }

            Uri apkUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(installIntent);

            JSObject res = new JSObject();
            res.put("status", "installer_opened");
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Не удалось открыть установщик Android: " + e.getMessage());
        }
    }
}
