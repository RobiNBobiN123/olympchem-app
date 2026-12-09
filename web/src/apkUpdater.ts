import { Capacitor, PluginListenerHandle, registerPlugin } from "@capacitor/core";
import { getApiBaseUrl } from "./api";

export interface ApkAppInfo {
  versionCode: number;
  versionName: string;
  packageName: string;
  canRequestPackageInstalls: boolean;
}

export interface ApkDownloadProgress {
  stage: "downloading" | "installing";
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface RemoteApkRelease {
  ok: boolean;
  available: boolean;
  versionCode?: number;
  versionName?: string;
  changelog?: string;
  mandatory?: boolean;
  sha256?: string;
  sizeBytes?: number;
  publishedAt?: string;
  downloadUrl?: string;
}

export interface ApkUpdateCheckResult {
  hasUpdate: boolean;
  local: ApkAppInfo;
  remote: RemoteApkRelease | null;
  downloadUrl: string;
}

export interface ApkUpdaterPluginInterface {
  getAppInfo(): Promise<ApkAppInfo>;
  downloadAndInstall(options: {
    url: string;
    sha256?: string;
  }): Promise<{ status: "installer_opened" | "permission_required" }>;
  installDownloaded(): Promise<{ status: "installer_opened" | "permission_required" }>;
  addListener(
    eventName: "downloadProgress",
    listenerFunc: (data: ApkDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

export const ApkUpdater = registerPlugin<ApkUpdaterPluginInterface>("ApkUpdater");

export function isAndroidNativeApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function checkForApkUpdate(): Promise<ApkUpdateCheckResult | null> {
  if (!isAndroidNativeApp()) return null;

  const local = await ApkUpdater.getAppInfo();
  const base = getApiBaseUrl();
  if (!base) {
    return { hasUpdate: false, local, remote: null, downloadUrl: "" };
  }

  const resp = await fetch(`${base}/api/app-update/version`, {
    method: "GET",
    cache: "no-store",
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const remote = (await resp.json()) as RemoteApkRelease;
  if (!remote?.ok || !remote.available || !remote.versionCode) {
    return { hasUpdate: false, local, remote, downloadUrl: "" };
  }

  const relUrl = remote.downloadUrl || "/api/app-update/download";
  const fullDownloadUrl = /^https?:\/\//i.test(relUrl)
    ? relUrl
    : `${base}${relUrl.startsWith("/") ? relUrl : `/${relUrl}`}`;

  const hasUpdate = Number(remote.versionCode) > Number(local.versionCode);
  return {
    hasUpdate,
    local,
    remote,
    downloadUrl: fullDownloadUrl,
  };
}
