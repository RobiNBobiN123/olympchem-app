import {
  getTelegramDeterministicDeviceId,
  tgCloudGet,
  tgCloudRemove,
  tgCloudSet,
} from "./telegram";
import { AuthSession, SectionId, UserProgressState } from "./types";

const DEVICE_ID_KEY = "olympchem_device_id_v1";
const SESSION_KEY = "olympchem_session_v1";

function progressStorageKey(userKey?: string): string {
  return userKey ? `olympchem_progress_v3_${userKey}` : "olympchem_progress_v3_guest";
}

export function getOrCreateDeviceId(): string {
  const tgDevId = getTelegramDeterministicDeviceId();
  if (tgDevId) {
    try {
      localStorage.setItem(DEVICE_ID_KEY, tgDevId);
    } catch {
      // Ignore storage quota errors
    }
    return tgDevId;
  }
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const fresh =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `dev-${crypto.randomUUID()}`
        : `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return "dev-ephemeral";
  }
}

export function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed.code !== "string" || !parsed.role) return null;
    return {
      code: parsed.code,
      role: parsed.role,
      label: typeof parsed.label === "string" ? parsed.label : "",
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "Участник",
      access: parsed.access,
    };
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }

  if (!session) {
    tgCloudRemove(SESSION_KEY);
  } else {
    try {
      tgCloudSet(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore
    }
  }
}

export async function restoreSessionFromTelegramCloud(): Promise<AuthSession | null> {
  const raw = await tgCloudGet(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed.code !== "string" || !parsed.role) return null;
    const restored: AuthSession = {
      code: parsed.code,
      role: parsed.role,
      label: typeof parsed.label === "string" ? parsed.label : "",
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "Участник",
      access: parsed.access,
    };
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(restored));
    } catch {
      // Ignore storage quota errors
    }
    return restored;
  } catch {
    return null;
  }
}

export function createSeedState(): UserProgressState {
  return {
    activeTrackId: "vsosh_re",
    activeSectionId: "inorganic",
    completedSteps: {},
    masteredTraps: [],
    solvedBankIds: [],
    solvedRealIds: [],
  };
}

export function loadProgressState(userKey?: string): UserProgressState {
  const key = progressStorageKey(userKey);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      const seed = createSeedState();
      localStorage.setItem(key, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<UserProgressState>;
    const seed = createSeedState();
    return {
      activeTrackId:
        typeof parsed.activeTrackId === "string" ? parsed.activeTrackId : seed.activeTrackId,
      activeSectionId: (parsed.activeSectionId as SectionId) || seed.activeSectionId,
      completedSteps:
        parsed.completedSteps && typeof parsed.completedSteps === "object"
          ? parsed.completedSteps
          : seed.completedSteps,
      masteredTraps: Array.isArray(parsed.masteredTraps) ? parsed.masteredTraps : [],
      solvedBankIds: Array.isArray(parsed.solvedBankIds) ? parsed.solvedBankIds : [],
      solvedRealIds: Array.isArray(parsed.solvedRealIds) ? parsed.solvedRealIds : [],
    };
  } catch {
    return createSeedState();
  }
}

export function saveProgressState(state: UserProgressState, userKey?: string): void {
  try {
    localStorage.setItem(progressStorageKey(userKey), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetProgressState(userKey?: string): UserProgressState {
  const fresh = createSeedState();
  saveProgressState(fresh, userKey);
  return fresh;
}
