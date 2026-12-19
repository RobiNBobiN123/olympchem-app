import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Calendar,
  Check,
  Copy,
  DatabaseZap,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Shield,
  Trash2,
  User,
} from "lucide-react";
import {
  ALL_GRADES,
  ALL_TRACK_OPTIONS,
  clonePresetConfig,
  detectMatchingPreset,
  formatAccessSummary,
  FULL_ACCESS_CONFIG,
  isAccessExpired,
  SUBSCRIPTION_PRESETS,
} from "../access";
import {
  createAccessKeys,
  decodeWatermark,
  deleteAccessKey,
  listAccessKeys,
  reloadServerContent,
  resetKeyDevices,
  ROOT_ADMIN_KEY,
  updateAccessKey,
} from "../api";
import {
  AccessKeyRecord,
  AllowedGrade,
  KeyAccessConfig,
  SubscriptionPresetId,
} from "../types";

interface KeyManagerProps {
  accessKey: string;
  onInspectKey?: (code: string) => void;
}

const PRESET_ORDER: Exclude<SubscriptionPresetId, "custom">[] = [
  "zero_munic",
  "munic_re",
  "re_ze",
  "munic_ze",
  "zero_vseros",
];

function addDaysIso(days: number): string {
  const d = new Date(Date.now() + days * 86400 * 1000);
  d.setHours(23, 59, 59, 0);
  return d.toISOString();
}

function isoToDateInput(iso: string | null): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toISOString().slice(0, 10);
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "не заходил(а)";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "недавно";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "только что";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин назад`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч назад`;
  return new Date(ts).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface AccessConfigEditorProps {
  value: KeyAccessConfig;
  onChange: (next: KeyAccessConfig) => void;
  testIdPrefix?: string;
}

function AccessConfigEditor({
  value,
  onChange,
  testIdPrefix = "km",
}: AccessConfigEditorProps) {
  const updateAccess = (patch: Partial<KeyAccessConfig>) => {
    const merged: KeyAccessConfig = {
      ...value,
      ...patch,
    };
    merged.presetId = detectMatchingPreset(merged);
    onChange(merged);
  };

  const toggleTrack = (trackId: string) => {
    const has = value.allowedTracks.includes(trackId);
    const nextTracks = has
      ? value.allowedTracks.filter((t) => t !== trackId)
      : [...value.allowedTracks, trackId];
    if (nextTracks.length === 0) return;
    updateAccess({ allowedTracks: nextTracks });
  };

  const toggleGrade = (g: AllowedGrade) => {
    const has = value.allowedGrades.includes(g);
    const nextGrades = has
      ? value.allowedGrades.filter((x) => x !== g)
      : [...value.allowedGrades, g].sort((a, b) => Number(a) - Number(b));
    if (nextGrades.length === 0) return;
    updateAccess({ allowedGrades: nextGrades });
  };

  return (
    <div className="km-access-box" data-testid={`${testIdPrefix}-access-editor`}>
      <div className="km-access-section">
        <div className="km-access-label">Быстрый тариф:</div>
        <div className="km-presets-row">
          {PRESET_ORDER.map((pid) => (
            <button
              key={pid}
              type="button"
              data-testid={`${testIdPrefix}-preset-${pid}`}
              className={`mini-chip-btn ${value.presetId === pid ? "is-selected" : ""}`}
              onClick={() =>
                onChange({
                  ...clonePresetConfig(pid),
                  expiresAt: value.expiresAt,
                })
              }
            >
              {SUBSCRIPTION_PRESETS[pid].label}
            </button>
          ))}
          {value.presetId === "custom" && (
            <span className="km-custom-pill">Свой набор</span>
          )}
        </div>
      </div>

      <div className="km-access-section">
        <div className="km-access-label">Открытые треки курса:</div>
        <div className="km-check-grid">
          {ALL_TRACK_OPTIONS.map((tr) => {
            const on = value.allowedTracks.includes(tr.id);
            return (
              <button
                key={tr.id}
                type="button"
                data-testid={`${testIdPrefix}-track-${tr.id}`}
                className={`mini-chip-btn ${on ? "is-selected" : ""}`}
                onClick={() => toggleTrack(tr.id)}
              >
                {on ? <Check size={12} /> : <Lock size={12} />}
                <span>{tr.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="km-access-section">
        <div className="km-access-label">Доступ к классам:</div>
        <div className="km-check-grid">
          <button
            type="button"
            data-testid={`${testIdPrefix}-grade-all`}
            className={`mini-chip-btn ${
              value.allowedGrades.length >= ALL_GRADES.length ? "is-selected" : ""
            }`}
            onClick={() => updateAccess({ allowedGrades: [...ALL_GRADES] })}
          >
            Все классы
          </button>
          {ALL_GRADES.map((gr) => {
            const on = value.allowedGrades.includes(gr);
            return (
              <button
                key={gr}
                type="button"
                data-testid={`${testIdPrefix}-grade-${gr}`}
                className={`mini-chip-btn ${on ? "is-selected" : ""}`}
                onClick={() => toggleGrade(gr)}
              >
                {on && <Check size={12} />}
                <span>{gr} кл</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="km-access-section">
        <div className="km-access-label">Банк задач и ловушки:</div>
        <div className="km-check-grid">
          <button
            type="button"
            data-testid={`${testIdPrefix}-bank-quick`}
            className={`mini-chip-btn ${value.bankQuick ? "is-selected" : ""}`}
            onClick={() => updateAccess({ bankQuick: !value.bankQuick })}
          >
            {value.bankQuick && <Check size={12} />}
            <span>Быстрые задачи</span>
          </button>

          <button
            type="button"
            data-testid={`${testIdPrefix}-bank-real`}
            className={`mini-chip-btn ${value.bankReal ? "is-selected" : ""}`}
            onClick={() =>
              updateAccess({
                bankReal: !value.bankReal,
                bankRealAll: !value.bankReal ? value.bankRealAll : false,
              })
            }
          >
            {value.bankReal && <Check size={12} />}
            <span>Реальные олимпиады</span>
          </button>

          {value.bankReal && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-bank-real-all`}
              className={`mini-chip-btn ${value.bankRealAll ? "is-selected" : ""}`}
              onClick={() => updateAccess({ bankRealAll: !value.bankRealAll })}
            >
              {value.bankRealAll && <Check size={12} />}
              <span>Все 773 (вне треков)</span>
            </button>
          )}

          <button
            type="button"
            data-testid={`${testIdPrefix}-traps`}
            className={`mini-chip-btn ${value.trapsAccess ? "is-selected" : ""}`}
            onClick={() => updateAccess({ trapsAccess: !value.trapsAccess })}
          >
            {value.trapsAccess && <Check size={12} />}
            <span>Колода ловушек</span>
          </button>
        </div>
      </div>

      <div className="km-access-section">
        <div className="km-access-label">
          <Calendar size={13} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
          Срок действия:
        </div>
        <div className="km-expiry-row">
          <button
            type="button"
            className={`mini-chip-btn ${value.expiresAt === null ? "is-selected" : ""}`}
            onClick={() => onChange({ ...value, expiresAt: null })}
          >
            Бессрочно
          </button>
          {[30, 90, 180].map((days) => (
            <button
              key={days}
              type="button"
              className="mini-chip-btn"
              onClick={() => onChange({ ...value, expiresAt: addDaysIso(days) })}
            >
              +{days} дн.
            </button>
          ))}
          <input
            type="date"
            className="ed-input km-date-input"
            value={isoToDateInput(value.expiresAt)}
            onChange={(e) => {
              const v = e.target.value;
              onChange({
                ...value,
                expiresAt: v ? new Date(`${v}T23:59:59`).toISOString() : null,
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function KeyManager({ accessKey, onInspectKey }: KeyManagerProps) {
  const [keys, setKeys] = useState<AccessKeyRecord[]>([]);
  const [expandedDevices, setExpandedDevices] = useState<Record<string, boolean>>({});
  const [onlineCount, setOnlineCount] = useState(0);
  const [curriculumVersion, setCurriculumVersion] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterRole, setFilterRole] = useState<"all" | "online" | "admin" | "user">("all");

  // Generator form state
  const [newRole, setNewRole] = useState<"user" | "admin">("user");
  const [newLabel, setNewLabel] = useState("");
  const [maxUsesOpt, setMaxUsesOpt] = useState<"1" | "5" | "30" | "unlimited">("1");
  const [count, setCount] = useState<number>(1);
  const [newAccess, setNewAccess] = useState<KeyAccessConfig>(() =>
    clonePresetConfig("munic_re")
  );
  const [creating, setCreating] = useState(false);
  const [justCreated, setJustCreated] = useState<AccessKeyRecord[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Edit existing key drawer state
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editMaxUses, setEditMaxUses] = useState<string>("1");
  const [editAccess, setEditAccess] = useState<KeyAccessConfig>(() =>
    clonePresetConfig("zero_vseros")
  );
  const [savingEdit, setSavingEdit] = useState(false);

  // Server tools & watermark check
  const [reloadingContent, setReloadingContent] = useState(false);
  const [reloadMsg, setReloadMsg] = useState<string | null>(null);
  const [wmOpen, setWmOpen] = useState(false);
  const [wmText, setWmText] = useState("");
  const [wmLoading, setWmLoading] = useState(false);
  const [wmResult, setWmResult] = useState<{ found: boolean; code?: string; label?: string; role?: string } | null>(null);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await listAccessKeys(accessKey);
      setKeys(res.keys);
      setOnlineCount(res.onlineCount);
      if (res.curriculumVersion) setCurriculumVersion(res.curriculumVersion);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить ключи");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [accessKey]);

  const copyText = (value: string, tag: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => undefined);
    }
    setCopiedCode(tag);
    window.setTimeout(() => setCopiedCode((curr) => (curr === tag ? null : curr)), 1800);
  };

  const handleGenerate = async () => {
    setCreating(true);
    setError(null);
    try {
      const maxUses = maxUsesOpt === "unlimited" ? null : Number(maxUsesOpt);
      const presetBadge =
        newAccess.presetId !== "custom"
          ? SUBSCRIPTION_PRESETS[newAccess.presetId].label
          : "Свой доступ";
      const label =
        newLabel.trim() ||
        (newRole === "admin" ? "Администратор" : `Ученик (${presetBadge})`);
      const created = await createAccessKeys(accessKey, {
        role: newRole,
        label,
        maxUses,
        count,
        access: newRole === "admin" ? FULL_ACCESS_CONFIG : newAccess,
      });
      setJustCreated(created);
      setNewLabel("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка создания ключей");
    } finally {
      setCreating(false);
    }
  };

  const openEditKey = (rec: AccessKeyRecord) => {
    if (editingCode === rec.code) {
      setEditingCode(null);
      return;
    }
    setEditingCode(rec.code);
    setEditLabel(rec.label);
    setEditMaxUses(rec.maxUses === null ? "" : String(rec.maxUses));
    setEditAccess(rec.access ? { ...rec.access } : { ...FULL_ACCESS_CONFIG });
  };

  const handleSaveEdit = async (rec: AccessKeyRecord) => {
    setSavingEdit(true);
    setError(null);
    try {
      const trimmedMax = editMaxUses.trim();
      const parsedMax = trimmedMax === "" ? null : Math.max(1, Math.floor(Number(trimmedMax) || 1));
      await updateAccessKey(accessKey, rec.code, {
        label: editLabel.trim() || rec.label,
        maxUses: parsedMax,
        access: rec.role === "user" ? editAccess : FULL_ACCESS_CONFIG,
      });
      setEditingCode(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка обновления ключа");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleRevoked = async (rec: AccessKeyRecord) => {
    try {
      await updateAccessKey(accessKey, rec.code, { revoked: !rec.revoked });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка изменения статуса");
    }
  };

  const handleDelete = async (code: string) => {
    try {
      await deleteAccessKey(accessKey, code);
      setJustCreated((prev) => prev.filter((k) => k.code !== code));
      if (editingCode === code) setEditingCode(null);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка удаления ключа");
    }
  };

  const handleResetDevices = async (code: string) => {
    try {
      await resetKeyDevices(accessKey, code);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сбросить устройства");
    }
  };

  const handleReloadServerContent = async () => {
    setReloadingContent(true);
    setReloadMsg(null);
    setError(null);
    try {
      const info = await reloadServerContent(accessKey);
      setCurriculumVersion(info.curriculumVersion);
      setReloadMsg(
        `Обновлено: ${info.lessonsCount} модулей, ${info.quickCount} быстрых, ${info.realCount} реальных (v:${info.curriculumVersion})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка перезагрузки контента");
    } finally {
      setReloadingContent(false);
    }
  };

  const handleDecodeWatermark = async () => {
    if (!wmText.trim()) return;
    setWmLoading(true);
    setWmResult(null);
    try {
      const match = await decodeWatermark(accessKey, wmText);
      setWmResult(match);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка проверки водяного знака");
    } finally {
      setWmLoading(false);
    }
  };

  const filtered = keys.filter((k) => {
    if (filterRole === "online") return Boolean(k.presence?.isOnline);
    if (filterRole === "admin") return k.role === "root_admin" || k.role === "admin";
    if (filterRole === "user") return k.role === "user";
    return true;
  });

  return (
    <div className="key-manager">
      <div className="ed-card">
        <div className="ed-subhead">
          <h2 className="ed-card-title">
            <KeyRound size={17} />
            <span>Конструктор ключей доступа</span>
          </h2>
          <button type="button" className="mini-chip-btn" onClick={() => void loadAll()}>
            <RefreshCw size={13} />
            <span>Обновить</span>
          </button>
        </div>

        <div className="km-role-switch">
          <button
            type="button"
            className={`km-role-btn ${newRole === "user" ? "is-active" : ""}`}
            data-testid="key-role-user"
            onClick={() => setNewRole("user")}
          >
            <User size={16} />
            <span>Ключ ученика</span>
          </button>
          <button
            type="button"
            className={`km-role-btn is-admin ${newRole === "admin" ? "is-active" : ""}`}
            data-testid="key-role-admin"
            onClick={() => setNewRole("admin")}
          >
            <Shield size={16} />
            <span>Ключ администратора</span>
          </button>
        </div>

        {newRole === "user" && (
          <AccessConfigEditor
            value={newAccess}
            onChange={setNewAccess}
            testIdPrefix="km-new"
          />
        )}

        <div className="ed-row-3">
          <label className="ed-field">
            <span>Кому / комментарий</span>
            <input
              type="text"
              className="ed-input"
              placeholder={newRole === "admin" ? "Напр., Методист органики" : "Напр., 9 кл Муник→Рег"}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
            />
          </label>

          <label className="ed-field">
            <span>Лимит активаций</span>
            <select
              className="ed-select"
              value={maxUsesOpt}
              onChange={(e) =>
                setMaxUsesOpt(e.target.value as "1" | "5" | "30" | "unlimited")
              }
            >
              <option value="1">Одноразовый (1 чел.)</option>
              <option value="5">Мини-группа (5 чел.)</option>
              <option value="30">Класс / группа (30 чел.)</option>
              <option value="unlimited">Безлимитный</option>
            </select>
          </label>

          <label className="ed-field">
            <span>Сколько сгенерировать</span>
            <select
              className="ed-select"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              <option value={1}>1 ключ</option>
              <option value={3}>3 ключа</option>
              <option value={5}>5 ключей</option>
              <option value={10}>10 ключей</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          className="btn-3d"
          data-testid="generate-key-btn"
          disabled={creating}
          onClick={() => void handleGenerate()}
        >
          <Plus size={18} />
          <span>
            {creating
              ? "Генерация…"
              : `Сгенерировать ${count === 1 ? "ключ" : `ключи (${count})`} (${
                  newRole === "admin" ? "Админ" : "Ученик"
                })`}
          </span>
        </button>

        {justCreated.length > 0 && (
          <div className="km-fresh-box" data-testid="fresh-keys-box">
            <div className="ed-subhead">
              <strong>Новые ключи готовы — скопируй и передай:</strong>
              {justCreated.length > 1 && (
                <button
                  type="button"
                  className="mini-chip-btn"
                  onClick={() =>
                    copyText(justCreated.map((k) => k.code).join("\n"), "__all__")
                  }
                >
                  {copiedCode === "__all__" ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedCode === "__all__" ? "Скопировано!" : "Скопировать все"}</span>
                </button>
              )}
            </div>
            <div className="km-fresh-list">
              {justCreated.map((k) => (
                <div key={k.code} className="km-fresh-item">
                  <div>
                    <code className="km-code">{k.code}</code>
                    {k.role === "user" && k.access && (
                      <div className="km-fresh-sub">{formatAccessSummary(k.access)}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() => copyText(k.code, `fresh-${k.code}`)}
                  >
                    {copiedCode === `fresh-${k.code}` ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedCode === `fresh-${k.code}` ? "Скопирован" : "Копировать"}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {error && <div className="auth-error">{error}</div>}

      <div className="ed-card">
        <div className="km-online-bar" data-testid="km-online-bar">
          <div className="km-online-left">
            <span className={`km-online-dot ${onlineCount > 0 ? "is-live" : ""}`} />
            <span>
              Онлайн сейчас: <strong>{onlineCount}</strong>
            </span>
            {curriculumVersion && (
              <span className="km-ver-pill">v:{curriculumVersion}</span>
            )}
          </div>
          <button
            type="button"
            className="mini-chip-btn"
            onClick={() => void loadAll(false)}
          >
            <RefreshCw size={13} />
            <span>Обновить</span>
          </button>
        </div>

        <div className="ed-subhead">
          <h2 className="ed-card-title">Все ключи ({filtered.length})</h2>
          <div className="km-filter-row">
            <button
              type="button"
              className={`mini-chip-btn ${filterRole === "all" ? "is-selected" : ""}`}
              onClick={() => setFilterRole("all")}
            >
              Все
            </button>
            <button
              type="button"
              data-testid="km-filter-online"
              className={`mini-chip-btn ${filterRole === "online" ? "is-selected" : ""}`}
              onClick={() => setFilterRole("online")}
            >
              Онлайн ({onlineCount})
            </button>
            <button
              type="button"
              className={`mini-chip-btn ${filterRole === "admin" ? "is-selected" : ""}`}
              onClick={() => setFilterRole("admin")}
            >
              Админы
            </button>
            <button
              type="button"
              className={`mini-chip-btn ${filterRole === "user" ? "is-selected" : ""}`}
              onClick={() => setFilterRole("user")}
            >
              Ученики
            </button>
          </div>
        </div>

        {loading ? (
          <div className="editor-empty">Загрузка списка ключей…</div>
        ) : filtered.length === 0 ? (
          <div className="editor-empty">
            {filterRole === "online"
              ? "Сейчас никто не активен (пинг обновляется каждые ~35 сек)."
              : "Ключи в этой категории пока не созданы."}
          </div>
        ) : (
          <div className="km-list">
            {filtered.map((rec) => {
              const isRoot = rec.code === ROOT_ADMIN_KEY || rec.role === "root_admin";
              const expired = rec.role === "user" && isAccessExpired(rec.access?.expiresAt);
              const isEditing = editingCode === rec.code;
              const pres = rec.presence;
              const devices = pres?.devices ?? [];
              const roleBadge = isRoot
                ? "Первоадмин"
                : rec.role === "admin"
                ? "Админ"
                : "Ученик";
              return (
                <div
                  key={rec.code}
                  className={`km-item ${rec.revoked || expired ? "is-revoked" : ""}`}
                  data-testid={`km-item-${rec.code}`}
                >
                  <div className="km-item-top">
                    <div className="km-code-row">
                      <code className="km-code">{rec.code}</code>
                      <button
                        type="button"
                        className="icon-sq-btn"
                        onClick={() => copyText(rec.code, rec.code)}
                        title="Скопировать ключ"
                      >
                        {copiedCode === rec.code ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                    <div className="km-badges">
                      {pres?.isOnline ? (
                        <span className="km-badge is-online" data-testid={`km-online-${rec.code}`}>
                          <span className="km-online-dot is-live" />
                          <span>Онлайн</span>
                        </span>
                      ) : (
                        <span className="km-badge is-offline">
                          {pres?.lastSeenAt ? formatRelativeTime(pres.lastSeenAt) : "Не входил"}
                        </span>
                      )}
                      <span className={`km-badge is-${rec.role}`}>{roleBadge}</span>
                      <span
                        className={`km-badge ${
                          rec.revoked || expired ? "is-err" : "is-ok"
                        }`}
                      >
                        {rec.revoked ? "Отозван" : expired ? "Истёк" : "Активен"}
                      </span>
                    </div>
                  </div>

                  <div className="km-meta">
                    <span>{rec.label}</span>
                    <span>
                      Активаций: <strong>{rec.usedCount}</strong>
                      {rec.maxUses !== null ? ` / ${rec.maxUses}` : " / ∞"}
                    </span>
                  </div>

                  {rec.role === "user" && (
                    <div className="km-access-summary">
                      <span>{formatAccessSummary(rec.access)}</span>
                      {rec.access?.expiresAt && (
                        <span>
                          {" · "}до{" "}
                          {new Date(rec.access.expiresAt).toLocaleDateString("ru-RU")}
                        </span>
                      )}
                    </div>
                  )}

                  {pres && (pres.lastSeenAt || pres.todayFetches > 0 || pres.flaggedSuspicious) && (
                    <div className="km-presence-box" data-testid={`km-presence-${rec.code}`}>
                      {pres.currentActivity && (
                        <div className="km-presence-line">
                          <Activity size={13} />
                          <span>
                            {pres.isOnline ? "Сейчас: " : "Последнее: "}
                            <strong>{pres.currentActivity}</strong>
                          </span>
                        </div>
                      )}

                      {pres.progressSummary && (
                        <div className="km-presence-stats">
                          Прогресс: шагов <strong>{pres.progressSummary.completedSteps}</strong> ·
                          быстрых <strong>{pres.progressSummary.solvedQuick}</strong> ·
                          реальных <strong>{pres.progressSummary.solvedReal}</strong>
                        </div>
                      )}

                      {rec.role === "user" && (
                        <div className="km-presence-stats">
                          <span>
                            Запросов сегодня: <strong>{pres.todayFetches}</strong>
                            {pres.hourFetches > 0 ? ` (за час: ${pres.hourFetches})` : ""}
                          </span>
                          {pres.flaggedSuspicious && (
                            <span className="km-alert-badge">
                              <AlertTriangle size={12} />
                              <span>Лимит / подозрение на парсинг</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {devices.length > 0 ? (
                    <div className="km-device-list">
                      {(expandedDevices[rec.code] ? devices : devices.slice(0, 5)).map((dev) => (
                        <div key={dev.deviceId} className="km-device-row">
                          <span className={`km-online-dot ${dev.isOnline ? "is-live" : ""}`} />
                          <span className="km-device-name">{dev.displayName}</span>
                          {dev.deviceLabel && (
                            <span className="km-device-chip">{dev.deviceLabel}</span>
                          )}
                          {dev.ip && <span className="km-device-chip">{dev.ip}</span>}
                          <span className="km-device-time">{formatRelativeTime(dev.lastSeenAt)}</span>
                          {expandedDevices[rec.code] && (dev.progressSummary || dev.currentActivity) && (
                            <div className="km-device-sub">
                              {dev.currentActivity && <span>{dev.currentActivity}</span>}
                              {dev.progressSummary && (
                                <span>
                                  {dev.currentActivity ? " · " : ""}
                                  ш:{dev.progressSummary.completedSteps} · б:{dev.progressSummary.solvedQuick} · р:{dev.progressSummary.solvedReal}
                                  {(dev.todayActions ?? 0) > 0 ? ` · сегодня:${dev.todayActions}` : ""}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {devices.length > 5 && (
                        <button
                          type="button"
                          className="km-device-more-btn"
                          onClick={() =>
                            setExpandedDevices((prev) => ({
                              ...prev,
                              [rec.code]: !prev[rec.code],
                            }))
                          }
                        >
                          {expandedDevices[rec.code]
                            ? "Свернуть список"
                            : `Показать всех (${devices.length})`}
                        </button>
                      )}
                    </div>
                  ) : (
                    rec.activations.length > 0 && (
                      <div className="km-activations">
                        Пользователи:{" "}
                        {rec.activations
                          .slice(-4)
                          .map((a) => a.displayName)
                          .join(", ")}
                      </div>
                    )
                  )}

                  <div className="km-item-actions">
                    {onInspectKey && (
                      <button
                        type="button"
                        className="mini-chip-btn is-primary"
                        onClick={() => onInspectKey(rec.code)}
                      >
                        <span>Наблюдение</span>
                      </button>
                    )}
                    {isRoot ? (
                      <span className="km-protected">Защищённый ключ первоадмина</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={`mini-chip-btn ${isEditing ? "is-selected" : "is-primary"}`}
                          data-testid={`edit-key-${rec.code}`}
                          onClick={() => openEditKey(rec)}
                        >
                          <Settings2 size={13} />
                          <span>{isEditing ? "Скрыть" : "Настроить доступ"}</span>
                        </button>
                        {(rec.activations.length > 0 || devices.length > 0) && (
                          <button
                            type="button"
                            className="mini-chip-btn"
                            data-testid={`reset-devices-${rec.code}`}
                            onClick={() => void handleResetDevices(rec.code)}
                          >
                            <LogOut size={13} />
                            <span>Сбросить устройства</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="mini-chip-btn"
                          onClick={() => void handleToggleRevoked(rec)}
                        >
                          {rec.revoked ? <RotateCcw size={13} /> : <Ban size={13} />}
                          <span>{rec.revoked ? "Восстановить" : "Отозвать"}</span>
                        </button>
                        <button
                          type="button"
                          className="mini-chip-btn is-danger"
                          onClick={() => void handleDelete(rec.code)}
                        >
                          <Trash2 size={13} />
                          <span>Удалить</span>
                        </button>
                      </>
                    )}
                  </div>

                  {isEditing && !isRoot && (
                    <div className="km-edit-drawer" data-testid={`edit-drawer-${rec.code}`}>
                      <div className="ed-row-2">
                        <label className="ed-field">
                          <span>Комментарий к ключу</span>
                          <input
                            type="text"
                            className="ed-input"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                          />
                        </label>
                        <label className="ed-field">
                          <span>Лимит активаций (пусто = безлимит)</span>
                          <input
                            type="number"
                            min="1"
                            className="ed-input"
                            placeholder="Безлимит"
                            value={editMaxUses}
                            onChange={(e) => setEditMaxUses(e.target.value)}
                          />
                        </label>
                      </div>

                      {rec.role === "user" && (
                        <AccessConfigEditor
                          value={editAccess}
                          onChange={setEditAccess}
                          testIdPrefix="km-edit"
                        />
                      )}

                      <div className="km-item-actions">
                        <button
                          type="button"
                          className="mini-chip-btn is-save-hot"
                          data-testid="save-key-edit-btn"
                          disabled={savingEdit}
                          onClick={() => void handleSaveEdit(rec)}
                        >
                          <Check size={13} />
                          <span>{savingEdit ? "Сохранение…" : "Сохранить доступ"}</span>
                        </button>
                        <button
                          type="button"
                          className="mini-chip-btn"
                          onClick={() => setEditingCode(null)}
                        >
                          Отмена
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="ed-card">
        <div className="ed-subhead">
          <h2 className="ed-card-title">
            <DatabaseZap size={17} />
            <span>Сервер контента и анти-слив</span>
          </h2>
          {curriculumVersion && <span className="km-ver-pill">v:{curriculumVersion}</span>}
        </div>

        <div className="km-item-actions">
          <button
            type="button"
            className="mini-chip-btn is-primary"
            disabled={reloadingContent}
            onClick={() => void handleReloadServerContent()}
          >
            <RefreshCw size={13} />
            <span>{reloadingContent ? "Обновление…" : "Перечитать файлы с диска"}</span>
          </button>

          <button
            type="button"
            className={`mini-chip-btn ${wmOpen ? "is-selected" : ""}`}
            onClick={() => setWmOpen((v) => !v)}
          >
            <Fingerprint size={13} />
            <span>Проверить водяной знак</span>
          </button>
        </div>

        {reloadMsg && <div className="ed-status-pill is-saved">{reloadMsg}</div>}

        {wmOpen && (
          <div className="km-wm-box">
            <textarea
              className="ed-input"
              rows={3}
              placeholder="Вставьте скопированный у слитого источника фрагмент условия задачи или теории..."
              value={wmText}
              onChange={(e) => setWmText(e.target.value)}
            />
            <div className="km-item-actions">
              <button
                type="button"
                className="mini-chip-btn is-save-hot"
                disabled={wmLoading || !wmText.trim()}
                onClick={() => void handleDecodeWatermark()}
              >
                <Fingerprint size={13} />
                <span>{wmLoading ? "Проверка…" : "Найти ключ"}</span>
              </button>
              {wmResult && (
                <span className="km-wm-result">
                  {wmResult.found ? (
                    <>
                      Найдена метка: <strong>{wmResult.code}</strong> ({wmResult.label})
                    </>
                  ) : (
                    "Невидимый водяной знак не обнаружен"
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
