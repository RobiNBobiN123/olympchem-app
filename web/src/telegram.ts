export interface TelegramUserInfo {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
}

interface TelegramSafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TelegramBackButton {
  isVisible?: boolean;
  show: () => void;
  hide: () => void;
  onClick: (cb: () => void) => void;
  offClick: (cb: () => void) => void;
}

interface TelegramHapticFeedback {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
}

interface TelegramCloudStorage {
  setItem: (
    key: string,
    value: string,
    callback?: (error: string | null, stored?: boolean) => void
  ) => void;
  getItem: (
    key: string,
    callback: (error: string | null, value?: string) => void
  ) => void;
  removeItem: (
    key: string,
    callback?: (error: string | null, removed?: boolean) => void
  ) => void;
}

export interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };
  version?: string;
  platform?: string;
  viewportHeight?: number;
  viewportStableHeight?: number;
  isExpanded?: boolean;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  BackButton?: TelegramBackButton;
  HapticFeedback?: TelegramHapticFeedback;
  CloudStorage?: TelegramCloudStorage;
  ready?: () => void;
  expand?: () => void;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  onEvent?: (eventType: string, eventHandler: () => void) => void;
  offEvent?: (eventType: string, eventHandler: () => void) => void;
  isVersionAtLeast?: (version: string) => boolean;
}

interface CachedTelegramContext {
  platform: string | null;
  user: TelegramUserInfo | null;
  hasInitData: boolean;
}

const TG_CTX_STORAGE_KEY = "olympchem_tg_ctx_v1";

function getGlobalWebApp(): TelegramWebApp | null {
  if (typeof window === "undefined") return null;
  const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
  return tg && typeof tg === "object" ? tg : null;
}

export function parseTelegramLaunchParams(
  hashStr: string,
  searchStr = ""
): CachedTelegramContext | null {
  const sources = [
    hashStr.startsWith("#") ? hashStr.slice(1) : hashStr,
    searchStr.startsWith("?") ? searchStr.slice(1) : searchStr,
  ].filter(Boolean);

  let platform: string | null = null;
  let user: TelegramUserInfo | null = null;
  let hasInitData = false;

  for (const raw of sources) {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(raw);
    } catch {
      continue;
    }

    const p = params.get("tgWebAppPlatform");
    if (p && p.trim() && p.trim().toLowerCase() !== "unknown") {
      platform = p.trim();
    }

    const rawData = params.get("tgWebAppData");
    if (rawData && rawData.trim()) {
      hasInitData = true;
      try {
        const inner = new URLSearchParams(rawData);
        const userJson = inner.get("user");
        if (userJson) {
          const parsedUser = JSON.parse(userJson) as {
            id?: unknown;
            first_name?: unknown;
            last_name?: unknown;
            username?: unknown;
          };
          const numericId = Number(parsedUser.id);
          if (Number.isFinite(numericId) && numericId > 0) {
            user = {
              id: numericId,
              firstName: typeof parsedUser.first_name === "string" ? parsedUser.first_name : "",
              lastName:
                typeof parsedUser.last_name === "string" ? parsedUser.last_name : undefined,
              username: typeof parsedUser.username === "string" ? parsedUser.username : undefined,
            };
          }
        }
      } catch {
        // ignore malformed tgWebAppData
      }
    }
  }

  if (!platform && !hasInitData) {
    return null;
  }
  return { platform, user, hasInitData };
}

function readCachedContext(): CachedTelegramContext | null {
  if (typeof window === "undefined") return null;

  const fromUrl = parseTelegramLaunchParams(
    window.location.hash || "",
    window.location.search || ""
  );
  if (fromUrl) {
    try {
      sessionStorage.setItem(TG_CTX_STORAGE_KEY, JSON.stringify(fromUrl));
    } catch {
      // ignore storage errors
    }
    return fromUrl;
  }

  try {
    const raw = sessionStorage.getItem(TG_CTX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedTelegramContext>;
    const platform =
      typeof parsed.platform === "string" && parsed.platform.toLowerCase() !== "unknown"
        ? parsed.platform
        : null;
    const hasInitData = Boolean(parsed.hasInitData);
    const user =
      parsed.user && typeof parsed.user.id === "number" && parsed.user.id > 0
        ? {
            id: parsed.user.id,
            firstName: typeof parsed.user.firstName === "string" ? parsed.user.firstName : "",
            lastName: typeof parsed.user.lastName === "string" ? parsed.user.lastName : undefined,
            username: typeof parsed.user.username === "string" ? parsed.user.username : undefined,
          }
        : null;
    if (!platform && !hasInitData) return null;
    return { platform, user, hasInitData };
  } catch {
    return null;
  }
}

export function isTelegramMiniApp(): boolean {
  const tg = getGlobalWebApp();
  if (tg) {
    if (typeof tg.initData === "string" && tg.initData.length > 0) {
      return true;
    }
    if (
      typeof tg.platform === "string" &&
      tg.platform.trim() !== "" &&
      tg.platform.trim().toLowerCase() !== "unknown"
    ) {
      return true;
    }
  }

  const cached = readCachedContext();
  return Boolean(cached && (cached.hasInitData || cached.platform));
}

export function getTelegramPlatform(): string | null {
  if (!isTelegramMiniApp()) return null;
  const tg = getGlobalWebApp();
  if (
    tg &&
    typeof tg.platform === "string" &&
    tg.platform.trim() !== "" &&
    tg.platform.trim().toLowerCase() !== "unknown"
  ) {
    return tg.platform.trim();
  }
  return readCachedContext()?.platform ?? null;
}

export function getTelegramUser(): TelegramUserInfo | null {
  if (!isTelegramMiniApp()) return null;
  const tg = getGlobalWebApp();
  const sdkUser = tg?.initDataUnsafe?.user;
  if (sdkUser && typeof sdkUser.id === "number" && sdkUser.id > 0) {
    return {
      id: sdkUser.id,
      firstName: typeof sdkUser.first_name === "string" ? sdkUser.first_name : "",
      lastName: typeof sdkUser.last_name === "string" ? sdkUser.last_name : undefined,
      username: typeof sdkUser.username === "string" ? sdkUser.username : undefined,
    };
  }
  return readCachedContext()?.user ?? null;
}

export function getTelegramDisplayName(): string {
  const u = getTelegramUser();
  if (!u) return "";
  const fullName = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
  const raw =
    fullName && u.username
      ? `${fullName} (@${u.username})`
      : fullName || (u.username ? `@${u.username}` : "");
  return raw.slice(0, 60);
}

function formatPlatformLabel(platform: string | null): string {
  switch ((platform || "").toLowerCase()) {
    case "ios":
      return "Telegram iOS";
    case "android":
      return "Telegram Android";
    case "macos":
      return "Telegram macOS";
    case "tdesktop":
      return "Telegram Desktop";
    case "web":
    case "weba":
    case "webk":
      return "Telegram Web";
    default:
      return platform ? `Telegram (${platform})` : "Telegram";
  }
}

export function getTelegramDeviceLabel(): string | null {
  if (!isTelegramMiniApp()) return null;
  const base = formatPlatformLabel(getTelegramPlatform());
  const u = getTelegramUser();
  if (u?.username) {
    return `${base} (@${u.username})`.slice(0, 60);
  }
  return base;
}

export function getTelegramDeterministicDeviceId(): string | null {
  if (!isTelegramMiniApp()) return null;
  const u = getTelegramUser();
  if (!u || !u.id) return null;
  const rawPlat = (getTelegramPlatform() || "tg").toLowerCase().replace(/[^a-z0-9]/g, "");
  const cleanPlat = rawPlat || "tg";
  return `tg-${cleanPlat}-${u.id}`.slice(0, 60);
}

function applyTelegramCssVars(tg: TelegramWebApp): void {
  if (typeof document === "undefined") return;
  const rootStyle = document.documentElement.style;

  const stableH = Number(tg.viewportStableHeight);
  if (Number.isFinite(stableH) && stableH > 0) {
    rootStyle.setProperty("--tg-viewport-stable-height", `${Math.round(stableH)}px`);
  }

  const safeTop = Math.max(0, Number(tg.safeAreaInset?.top) || 0);
  const contentTop = Math.max(0, Number(tg.contentSafeAreaInset?.top) || 0);
  const topTotal = safeTop + contentTop;
  if (topTotal > 0) {
    rootStyle.setProperty("--app-safe-top", `${Math.round(topTotal)}px`);
  } else {
    rootStyle.setProperty("--app-safe-top", "env(safe-area-inset-top, 0px)");
  }

  const safeBottom = Math.max(0, Number(tg.safeAreaInset?.bottom) || 0);
  if (safeBottom > 0) {
    rootStyle.setProperty(
      "--app-safe-bottom",
      `max(${Math.round(safeBottom)}px, env(safe-area-inset-bottom, 0px))`
    );
  } else {
    rootStyle.setProperty("--app-safe-bottom", "env(safe-area-inset-bottom, 0px)");
  }
}

export function initTelegramMiniApp(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  let disposed = false;
  let boundTg: TelegramWebApp | null = null;
  let sdkListenerAttached = false;

  const syncClass = () => {
    if (isTelegramMiniApp()) {
      document.documentElement.classList.add("is-tg-mini-app");
    }
  };

  const handleViewportOrSafeArea = () => {
    if (disposed || !boundTg) return;
    applyTelegramCssVars(boundTg);
  };

  const setupWithSdk = () => {
    if (disposed) return;
    syncClass();
    if (!isTelegramMiniApp()) return;

    const tg = getGlobalWebApp();
    if (!tg || boundTg === tg) return;
    boundTg = tg;

    try {
      tg.ready?.();
    } catch {
      // ignore
    }
    try {
      tg.expand?.();
    } catch {
      // ignore
    }
    try {
      tg.disableVerticalSwipes?.();
    } catch {
      // ignore
    }
    try {
      tg.setHeaderColor?.("#FFFFFF");
    } catch {
      // ignore
    }
    try {
      tg.setBackgroundColor?.("#FFFFFF");
    } catch {
      // ignore
    }

    applyTelegramCssVars(tg);

    try {
      tg.onEvent?.("viewportChanged", handleViewportOrSafeArea);
      tg.onEvent?.("safeAreaChanged", handleViewportOrSafeArea);
      tg.onEvent?.("contentSafeAreaChanged", handleViewportOrSafeArea);
    } catch {
      // ignore
    }
  };

  setupWithSdk();

  const sdkScript = document.getElementById("tg-webapp-sdk") as HTMLScriptElement | null;
  const onSdkLoad = () => {
    setupWithSdk();
  };
  if (sdkScript && !boundTg) {
    sdkScript.addEventListener("load", onSdkLoad);
    sdkListenerAttached = true;
  }

  return () => {
    disposed = true;
    if (sdkScript && sdkListenerAttached) {
      sdkScript.removeEventListener("load", onSdkLoad);
    }
    if (boundTg) {
      try {
        boundTg.offEvent?.("viewportChanged", handleViewportOrSafeArea);
        boundTg.offEvent?.("safeAreaChanged", handleViewportOrSafeArea);
        boundTg.offEvent?.("contentSafeAreaChanged", handleViewportOrSafeArea);
      } catch {
        // ignore
      }
    }
  };
}

export function setTelegramHeaderColor(hex: string): void {
  if (!isTelegramMiniApp()) return;
  const tg = getGlobalWebApp();
  if (!tg) return;
  try {
    tg.setHeaderColor?.(hex);
  } catch {
    // ignore
  }
}

export function setTelegramClosingConfirmation(enabled: boolean): void {
  if (!isTelegramMiniApp()) return;
  const tg = getGlobalWebApp();
  if (!tg) return;
  try {
    if (enabled) {
      tg.enableClosingConfirmation?.();
    } else {
      tg.disableClosingConfirmation?.();
    }
  } catch {
    // ignore
  }
}

export function syncTelegramBackButton(visible: boolean, onBack: () => void): () => void {
  if (!isTelegramMiniApp()) return () => {};
  const tg = getGlobalWebApp();
  const bb = tg?.BackButton;
  if (!bb) return () => {};

  if (!visible) {
    try {
      bb.hide();
    } catch {
      // ignore
    }
    return () => {};
  }

  try {
    bb.onClick(onBack);
    bb.show();
  } catch {
    // ignore
  }

  return () => {
    try {
      bb.offClick(onBack);
      bb.hide();
    } catch {
      // ignore
    }
  };
}

export function tgHapticImpact(style: "light" | "medium" | "heavy" | "rigid" | "soft" = "light"): void {
  if (!isTelegramMiniApp()) return;
  const tg = getGlobalWebApp();
  try {
    tg?.HapticFeedback?.impactOccurred?.(style);
  } catch {
    // ignore
  }
}

export function tgHapticNotification(type: "success" | "error" | "warning"): void {
  if (!isTelegramMiniApp()) return;
  const tg = getGlobalWebApp();
  try {
    tg?.HapticFeedback?.notificationOccurred?.(type);
  } catch {
    // ignore
  }
}

function getSupportedCloudStorage(): TelegramCloudStorage | null {
  if (!isTelegramMiniApp()) return null;
  const tg = getGlobalWebApp();
  if (!tg || !tg.CloudStorage) return null;
  if (typeof tg.isVersionAtLeast === "function" && !tg.isVersionAtLeast("6.9")) {
    return null;
  }
  return tg.CloudStorage;
}

export function tgCloudGet(key: string): Promise<string | null> {
  const cs = getSupportedCloudStorage();
  if (!cs) return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 2500);

    try {
      cs.getItem(key, (err, value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (err || typeof value !== "string" || !value) {
          resolve(null);
        } else {
          resolve(value);
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

export function tgCloudSet(key: string, value: string): void {
  const cs = getSupportedCloudStorage();
  if (!cs) return;
  try {
    cs.setItem(key, value);
  } catch {
    // ignore
  }
}

export function tgCloudRemove(key: string): void {
  const cs = getSupportedCloudStorage();
  if (!cs) return;
  try {
    cs.removeItem(key);
  } catch {
    // ignore
  }
}
