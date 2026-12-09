import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import {
  ApkDownloadProgress,
  ApkUpdateCheckResult,
  ApkUpdater,
  checkForApkUpdate,
  isAndroidNativeApp,
} from "../apkUpdater";

type UpdateUiPhase = "idle" | "downloading" | "permission_required" | "error";

const CHECK_COOLDOWN_MS = 15 * 60 * 1000;
let lastCheckedAt = 0;
let cachedUpdate: ApkUpdateCheckResult | null = null;
let dismissedVersionCode: number | null = null;

function formatSizeMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function AppUpdateBanner() {
  const isAndroid = isAndroidNativeApp();
  const [updateInfo, setUpdateInfo] = useState<ApkUpdateCheckResult | null>(() => cachedUpdate);
  const [phase, setPhase] = useState<UpdateUiPhase>("idle");
  const [progress, setProgress] = useState<ApkDownloadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    const code = cachedUpdate?.remote?.versionCode ?? null;
    return code !== null && dismissedVersionCode === code && !cachedUpdate?.remote?.mandatory;
  });

  const runCheck = useCallback(async (force = false) => {
    if (!isAndroid) return;
    const now = Date.now();
    if (!force && now - lastCheckedAt < CHECK_COOLDOWN_MS) return;
    lastCheckedAt = now;

    try {
      const res = await checkForApkUpdate();
      cachedUpdate = res && res.hasUpdate ? res : null;
      setUpdateInfo(cachedUpdate);
      if (cachedUpdate?.remote?.versionCode) {
        const isDismissed =
          dismissedVersionCode === cachedUpdate.remote.versionCode &&
          !cachedUpdate.remote.mandatory;
        setDismissed(isDismissed);
      } else {
        setDismissed(false);
      }
    } catch {
      // Non-fatal: silent on offline / transient server errors
    }
  }, [isAndroid]);

  useEffect(() => {
    if (!isAndroid) return;
    const timer = window.setTimeout(() => {
      void runCheck(false);
    }, 1500);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runCheck(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isAndroid, runCheck]);

  useEffect(() => {
    if (!isAndroid) return;
    let alive = true;
    const handlePromise = ApkUpdater.addListener("downloadProgress", (data) => {
      if (!alive) return;
      setProgress(data);
    });
    return () => {
      alive = false;
      void handlePromise.then((h) => h.remove()).catch(() => {});
    };
  }, [isAndroid]);

  if (!isAndroid || !updateInfo || !updateInfo.hasUpdate || !updateInfo.remote || dismissed) {
    return null;
  }

  const { local, remote, downloadUrl } = updateInfo;
  const sizeLabel = formatSizeMb(remote.sizeBytes);
  const isMandatory = Boolean(remote.mandatory);

  const handleStartUpdate = async () => {
    if (!downloadUrl || phase === "downloading") return;
    setPhase("downloading");
    setErrorMsg(null);
    setProgress({ stage: "downloading", downloadedBytes: 0, totalBytes: remote.sizeBytes || 0, percent: 0 });
    try {
      const res = await ApkUpdater.downloadAndInstall({
        url: downloadUrl,
        sha256: remote.sha256,
      });
      if (res.status === "permission_required") {
        setPhase("permission_required");
      } else {
        setPhase("idle");
      }
    } catch (err) {
      setPhase("error");
      setErrorMsg(err instanceof Error ? err.message : "Не удалось загрузить обновление");
    }
  };

  const handleInstallDownloaded = async () => {
    setErrorMsg(null);
    try {
      const res = await ApkUpdater.installDownloaded();
      if (res.status === "permission_required") {
        setPhase("permission_required");
      } else {
        setPhase("idle");
      }
    } catch (err) {
      setPhase("error");
      setErrorMsg(err instanceof Error ? err.message : "Не удалось открыть установщик");
    }
  };

  const handleDismiss = () => {
    if (isMandatory || phase === "downloading") return;
    dismissedVersionCode = remote.versionCode ?? null;
    setDismissed(true);
  };

  const percent = progress?.percent ?? 0;

  return (
    <div className="apk-update-backdrop" role="dialog" aria-modal="true" aria-label="Доступно обновление">
      <div className="apk-update-card">
        <div className="apk-update-head">
          <div className="apk-update-icon">
            {phase === "permission_required" ? (
              <ShieldAlert size={22} strokeWidth={2.4} />
            ) : (
              <Sparkles size={22} strokeWidth={2.4} />
            )}
          </div>
          <div className="apk-update-titles">
            <h2 className="apk-update-title">Вышла новая версия</h2>
            <div className="apk-update-badge-row">
              <span className="apk-update-ver-pill">
                v{local.versionName} → v{remote.versionName}
              </span>
              {sizeLabel && <span className="apk-update-size">{sizeLabel}</span>}
            </div>
          </div>
        </div>

        {remote.changelog && <p className="apk-update-changelog">{remote.changelog}</p>}

        {phase === "downloading" && (
          <div className="apk-update-progress-wrap">
            <div className="apk-update-progress-bar">
              <div
                className="apk-update-progress-fill"
                style={{ width: `${Math.max(4, percent)}%` }}
              />
            </div>
            <div className="apk-update-progress-txt">
              {progress?.stage === "installing"
                ? "Открытие установщика…"
                : `Скачивание обновления: ${percent}%`}
            </div>
          </div>
        )}

        {phase === "permission_required" && (
          <div className="apk-update-hint">
            В открывшихся настройках Android включите разрешение на установку для «ОлимпХимия»,
            вернитесь назад и нажмите «Установить обновление» — файл уже скачан.
          </div>
        )}

        {errorMsg && <div className="apk-update-error">{errorMsg}</div>}

        <div className="apk-update-actions">
          {phase === "permission_required" ? (
            <button type="button" className="btn-3d" onClick={() => void handleInstallDownloaded()}>
              <Download size={17} />
              <span>Установить обновление</span>
            </button>
          ) : phase === "error" ? (
            <button type="button" className="btn-3d" onClick={() => void handleStartUpdate()}>
              <RefreshCw size={17} />
              <span>Повторить загрузку</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-3d"
              disabled={phase === "downloading"}
              onClick={() => void handleStartUpdate()}
            >
              <Download size={17} />
              <span>{phase === "downloading" ? `Загрузка ${percent}%…` : "Обновить сейчас"}</span>
            </button>
          )}

          {!isMandatory && phase !== "downloading" && (
            <button type="button" className="btn-3d is-secondary" onClick={handleDismiss}>
              Позже
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
