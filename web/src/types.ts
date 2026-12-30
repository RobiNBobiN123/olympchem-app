export type SectionId =
  | "general"
  | "inorganic"
  | "physical"
  | "organic"
  | "analytical"
  | "biochem_polymers";

export type TabId = "path" | "bank" | "traps" | "progress" | "admin";

export type GradeLevel = "all" | "8" | "9" | "10" | "11";

export type AllowedGrade = "8" | "9" | "10" | "11";

export type SubscriptionPresetId =
  | "zero_munic"
  | "munic_re"
  | "re_ze"
  | "munic_ze"
  | "zero_vseros"
  | "custom";

export interface KeyAccessConfig {
  presetId: SubscriptionPresetId;
  allowedTracks: string[];
  allowedGrades: AllowedGrade[];
  bankQuick: boolean;
  bankReal: boolean;
  bankRealAll: boolean;
  trapsAccess: boolean;
  expiresAt: string | null;
}

export type InorganicGroup =
  | "s_elements"
  | "p_group_3_4"
  | "pnictogens"
  | "chalcogens"
  | "halogens"
  | "d_3d_metals"
  | "d_heavy_metals"
  | "complexes_solid";

export type UserRole = "root_admin" | "admin" | "user";

export interface KeyActivation {
  deviceId: string;
  displayName: string;
  deviceLabel?: string;
  ip?: string;
  at: string;
}

export interface KeyPresenceDevice {
  deviceId: string;
  displayName: string;
  deviceLabel?: string;
  ip?: string;
  lastSeenAt: string | null;
  currentActivity?: string;
  isOnline: boolean;
  progressSummary?: KeyProgressSummary | null;
  todayActions?: number;
}

export interface KeyProgressSummary {
  completedLessons: number;
  completedSteps: number;
  solvedQuick: number;
  solvedReal: number;
  masteredTraps: number;
}

export interface KeyPresenceInfo {
  isOnline: boolean;
  lastSeenAt: string | null;
  currentActivity: string;
  onlineDevices: number;
  todayFetches: number;
  hourFetches: number;
  flaggedSuspicious: boolean;
  lastFlaggedAt: string | null;
  progressSummary: KeyProgressSummary | null;
  devices: KeyPresenceDevice[];
}

export interface AccessKeyRecord {
  code: string;
  role: UserRole;
  label: string;
  maxUses: number | null;
  usedCount: number;
  activations: KeyActivation[];
  createdAt: string;
  createdBy: string;
  revoked: boolean;
  devicesResetAt?: string;
  access?: KeyAccessConfig;
  presence?: KeyPresenceInfo;
}

export interface AuthSession {
  code: string;
  role: UserRole;
  label: string;
  displayName: string;
  access?: KeyAccessConfig;
  permissions?: AdminPermissions;
  adminScope?: AdminScope;
}

export interface AdminPermissions {
  viewMonitoring: boolean;
  support: boolean;
  publishCalendar: boolean;
  manageOps: boolean;
  manageAccess: boolean;
}

export interface AdminScope {
  schoolId: string;
  allSchool?: boolean;
  allowedGrades: string[];
  allowedTracks: string[];
}

export interface MoleculeSpec {
  name: string;
  formula?: string;
  smiles: string;
}

export interface SchemeParticipant {
  smiles?: string;
  label: string;
}

export interface TheoryBlock {
  type: "paragraph" | "formula" | "table" | "callout" | "molecules" | "reaction_scheme";
  text?: string;
  latex?: string;
  headers?: string[];
  rows?: string[][];
  variant?: "remember" | "algorithm" | "trap";
  title?: string;
  items?: MoleculeSpec[];
  reactants?: SchemeParticipant[];
  arrowText?: string;
  conditions?: string;
  products?: SchemeParticipant[];
}

export interface ChainOption {
  label: string;
  smiles?: string;
}

export interface ChainNode {
  id: string;
  label: string;
  role: "given" | "blank";
  smiles?: string;
  formulaText?: string;
  inputMode?: "choice_2d" | "formula_input";
  options?: ChainOption[];
  correctIndex?: number;
  acceptedAnswers?: string[];
  displayAnswer?: string;
  explanation?: string;
}

export interface ChainArrow {
  id: string;
  role?: "given" | "blank";
  reagent?: string;
  conditions?: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
}

export interface ChainSpec {
  kind: "organic" | "inorganic";
  nodes: ChainNode[];
  arrows: ChainArrow[];
}

export interface MultiPartItem {
  id: string;
  label: string;
  kind: "choice" | "numeric" | "short_text";
  options?: string[];
  optionSmiles?: string[];
  correctIndex?: number;
  numericAnswer?: number;
  tolerance?: number;
  unit?: string;
  textAnswer?: string;
  acceptedAnswers?: string[];
  explanation?: string;
}

export interface LessonStep {
  stepType: "theory" | "warmup" | "practice" | "boss";
  icon: "theory" | "check" | "practice" | "boss";
  title: string;
  blocks?: TheoryBlock[];
  sourceNote?: string;
  subquestions?: string[];
  exerciseKind?:
    | "choice"
    | "numeric"
    | "short_text"
    | "organic_chain"
    | "inorganic_chain"
    | "multi_part";
  prompt?: string;
  options?: string[];
  optionSmiles?: string[];
  correctIndex?: number;
  numericAnswer?: number;
  tolerance?: number;
  unit?: string;
  textAnswer?: string;
  chain?: ChainSpec;
  multiParts?: MultiPartItem[];
  hint?: string;
  explanation?: string;
  solutionBlocks?: TheoryBlock[];
}

export interface Lesson {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  gradeLevel?: GradeLevel;
  inorganicGroup?: InorganicGroup;
  problemCount: number;
  frequencyPct: number;
  avgDifficulty: number;
  stepCount?: number;
  steps: LessonStep[];
}

export interface SectionData {
  id: SectionId;
  shortName: string;
  fullName: string;
  headerTitle: string;
  problemCount: number;
  frequencyPct: number;
  avgDifficulty: number;
  lessons: Lesson[];
}

export interface TrackData {
  id: string;
  shortSuffix: string;
  title: string;
  subtitle: string;
  totalProblems: number;
  sections: SectionData[];
}

export interface TrapCard {
  id: string;
  problemId: number;
  section: SectionId;
  sourceLabel: string;
  difficulty: number;
  lessonTitle: string;
  summary: string;
  trap: string;
  substances: string[];
}

export interface BankProblem {
  id: string;
  trackId?: string;
  section: SectionId;
  inorganicGroup?: InorganicGroup;
  gradeLevel?: GradeLevel;
  difficulty: number;
  title: string;
  tags?: string[];
  stageCount?: number;
  namedReactions?: string[];
  exerciseKind?: LessonStep["exerciseKind"];
  step?: LessonStep;
}

export type RealOlympiadKey = "vsosh_re" | "vsosh_ze" | "vsesib_ze" | "mosh_ze";

export interface RealProblem {
  id: number;
  olympiad: string;
  stage: string;
  olympiadKey: RealOlympiadKey;
  year: number;
  grade: number;
  tour: string;
  problemNum: string;
  title: string;
  lessonTitle: string;
  section: SectionId;
  inorganicGroup?: InorganicGroup;
  difficulty: number;
  summaryRu: string;
  keyConcepts: string[];
  namedReactions: string[];
  keySubstances: string[];
  calcMethods: string[];
  commonTraps: string;
  statementBlocks: TheoryBlock[];
  subquestions: string[];
  footnotes: string[];
  solutionAuthor?: string;
  solutionBlocks: TheoryBlock[];
  hasVisualScheme?: boolean;
  visualKind?: "organic_scheme" | "inorganic_scheme" | "table" | "figure";
  statementImages?: string[];
  solutionImages?: string[];
  statementText?: string;
  solutionText?: string;
  hasSolution: boolean;
  statementLen: number;
}

export interface RealProblemsDataset {
  generatedAt: string;
  total: number;
  problems: RealProblem[];
}

export interface RealProblemCatalogItem {
  id: number;
  olympiad: string;
  stage: string;
  olympiadKey: RealOlympiadKey;
  year: number;
  grade: number;
  tour: string;
  problemNum: string;
  title: string;
  lessonTitle: string;
  section: SectionId;
  inorganicGroup?: InorganicGroup;
  difficulty: number;
  summaryRu: string;
  keyConcepts: string[];
  namedReactions: string[];
  keySubstances: string[];
  hasVisualScheme?: boolean;
  visualKind?: "organic_scheme" | "inorganic_scheme" | "table" | "figure";
  hasSolution: boolean;
  statementLen: number;
  statementImageCount: number;
  solutionImageCount: number;
}

export interface RealProblemsCatalogDataset {
  generatedAt: string;
  version: string;
  total: number;
  problems: RealProblemCatalogItem[];
}

export interface CatalogDataset {
  generatedAt: string;
  version: string;
  totalValidProblems: number;
  tracks: TrackData[];
  problemBank: BankProblem[];
  trapsCount: number;
  realProblemsCount: number;
}

export interface CurriculumDataset {
  generatedAt: string;
  totalValidProblems: number;
  tracks: TrackData[];
  trapsDeck: TrapCard[];
  problemBank?: BankProblem[];
}

export interface UserProgressState {
  activeTrackId: string;
  activeSectionId: SectionId;
  completedSteps: Record<string, number[]>;
  masteredTraps: string[];
  solvedBankIds?: string[];
  solvedRealIds?: number[];
}

export interface ChatMessage {
  id: string;
  sender: "user" | "admin" | "ai";
  senderName: string;
  text: string;
  scopeKey?: string;
  aiProvider?: "primary" | "fallback";
  aiModel?: string;
  context?: string;
  at: string;
}

export interface SupportChatThread {
  code: string;
  displayName: string;
  label: string;
  updatedAt: string;
  unreadByAdmin: number;
  unreadByUser: number;
  messages: ChatMessage[];
}

export interface AdminChatsPayload {
  ok: boolean;
  mode: "human" | "deepseek";
  totalUnread: number;
  threads: SupportChatThread[];
}

export interface ChatContextMeta {
  kind: "lesson" | "quick_problem" | "real_problem" | "other";
  lessonId?: string;
  stepIndex?: number;
  totalSteps?: number;
  stepTitle?: string;
  testOutMode?: boolean;
  problemId?: string;
  realProblemId?: number;
}

export interface ChatQuotaInfo {
  enabled: boolean;
  usedWeighted: number;
  limitWeighted: number;
  remainingPct: number;
  maxMessageChars: number;
  todayRequests: number;
}

export interface AdminAiConfigView {
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  baseUrl: string;
  model: string;
  primaryEnabled: boolean;
  hasPrimaryApiKey: boolean;
  primaryApiKeyMasked: string;
  primaryBaseUrl: string;
  primaryModel: string;
  dailyWeightedTokenLimit: number;
  maxMessageChars: number;
  maxOutputTokens: number;
  historyMessages: number;
  includeLessonContext: boolean;
  systemPrompt: string;
}

export interface AdminAiUsageSummary {
  todayDate: string;
  todayRequests: number;
  todayPrimaryRequests?: number;
  todayFallbackRequests?: number;
  todayWeightedTokens: number;
  todayCostCny: number;
  totalRequests: number;
  totalPrimaryRequests?: number;
  totalFallbackRequests?: number;
  totalWeightedTokens: number;
  totalCostCny: number;
  primaryStatus?: "off" | "ready" | "cooldown";
  primaryCooldownSec?: number;
  primaryLastError?: string;
}

export interface AdminAiConfigPayload {
  ok: boolean;
  config: AdminAiConfigView;
  usage: AdminAiUsageSummary;
  defaultPrompt: string;
}

export interface StudentProgressDetail {
  completedSteps: Record<string, number[]>;
  solvedBankIds: string[];
  solvedRealIds: number[];
}

export type ActivityEventType =
  | "login"
  | "nav"
  | "lesson_open"
  | "quick_open"
  | "real_open"
  | "step_done"
  | "lesson_done"
  | "quick_solved"
  | "real_solved"
  | "answer_wrong"
  | "answer_revealed"
  | "hint_used"
  | "chat_msg";

export interface ActivityEventRecord {
  id: string;
  at: string;
  code?: string;
  keyLabel?: string;
  deviceId?: string;
  displayName?: string;
  deviceLabel?: string;
  ip?: string;
  type: ActivityEventType | string;
  title: string;
  detail?: string;
  lessonId?: string;
  stepIndex?: number;
  problemId?: string;
  realProblemId?: number;
}

export interface MonitoringModuleProgress {
  lessonId: string;
  title: string;
  trackId: string;
  trackTitle: string;
  sectionId: string;
  sectionName: string;
  doneSteps: number;
  totalSteps: number;
  pct: number;
  isCompleted: boolean;
}

export interface MonitoringQuickItem {
  id: string;
  title: string;
  section: string;
  difficulty: number;
}

export interface MonitoringRealItem {
  id: number;
  title: string;
  olympiad: string;
  year: number;
  grade: number;
}

export interface MonitoringStudentRecord {
  code: string;
  keyLabel: string;
  role: UserRole;
  deviceId: string;
  displayName: string;
  deviceLabel: string;
  ip: string;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  isOnline: boolean;
  activeToday: boolean;
  todayActions: number;
  currentActivity: string;
  progressSummary: KeyProgressSummary;
  allowedTracks?: string[];
  modules: MonitoringModuleProgress[];
  solvedQuickList: MonitoringQuickItem[];
  solvedRealList: MonitoringRealItem[];
  recentEvents: ActivityEventRecord[];
}

export interface MonitoringKeyOption {
  code: string;
  label: string;
  role: UserRole;
  deviceCount: number;
  onlineCount: number;
}

export interface AdminMonitoringPayload {
  ok: boolean;
  serverTime: string;
  summary: {
    totalStudents: number;
    onlineStudents: number;
    activeToday: number;
    eventsToday: number;
  };
  keys: MonitoringKeyOption[];
  students: MonitoringStudentRecord[];
  liveFeed: ActivityEventRecord[];
}

// ==================== VALENT CONTROL TYPES ====================

export interface ControlProfile {
  displayName: string;
  grade: string;
  target: string;
  avatarElement: string | null;
  weeklyGoal: number;
  timezone: string;
  updatedAt: string | null;
}

export interface ControlAward {
  code: string;
  name: string;
  z: number;
  rule: string;
  target: number;
  available: boolean;
  tint: string;
  edge: string;
  txt: string;
  earned: boolean;
  earnedAt: string | null;
  newlyEarned?: boolean;
  progress: number;
  rawCount: number;
}

export interface ControlScheduleOlympiad {
  id: string;
  name: string;
  levelInSheet: string;
  grades: number[];
  website: string;
  source?: string;
  row?: number;
  watch?: string;
  totalEvents: number;
  upcomingEvents: number;
  awaitingDates: boolean;
}

export interface ControlScheduleMeta {
  season: string;
  subject: string;
  asOf: string;
  sheet: string;
  olympiads: ControlScheduleOlympiad[];
}

export interface ControlImportBatch {
  batchId: string;
  migrationKey: string;
  season: string;
  asOf: string;
  at: string;
  actor: string;
  summary: {
    total: number;
    insert: number;
    link: number;
    skip: number;
    update: number;
    conflict: number;
    ambiguous: number;
    archive: number;
    verified: number;
    listed: number;
    tentative: number;
    awaitingReview: number;
  };
  createdCount: number;
  linkedCount: number;
  updatedCount: number;
  rolledBackAt: string | null;
}

export interface ControlCalendarConflict {
  id: string;
  eventId: string;
  externalId: string;
  batchId: string;
  title: string;
  status: string;
  conflictingKeys: string[];
  currentValues: Record<string, unknown>;
  incomingValues: Record<string, unknown>;
  detectedAt: string;
}

export interface ControlCalendarEvent {
  id: string;
  scope: "school" | "private";
  type: number; // 0=Регистрация, 1=Сдать работу, 2=Очный тур, 3=Тренировка
  olympiad?: string;
  olympiadId?: string;
  olympiadLevel?: string;
  olympiadWebsite?: string;
  stage?: string;
  kind?: string;
  action?: string;
  title: string;
  note?: string;
  adminNote?: string;
  sheetCell?: string | null;
  sourceUrl?: string;
  sourceKind?: "pdf" | "web";
  sourceStatus?: "archive" | "listed" | "verified" | "tentative";
  forAdmittedOnly?: boolean;
  needsAdminReview?: boolean;
  grades?: number[];
  startDate?: string;
  endDateInclusive?: string;
  actionDate?: string;
  clockRole?: "start" | "deadline" | null;
  verifiedAt?: string | null;
  verifiedBy?: string;
  asOf?: string;
  sourceTimezone: string;
  allDay: boolean;
  localDate: string;
  timeStr: string;
  dueAtUtc: string;
  durationMinutes?: number;
  state: "draft" | "scheduled" | "published" | "cancelled" | "archived";
  revision: number;
  significantRevision?: number;
  updatedAt: string;
  done: boolean;
  previouslyMarked?: boolean;
  needsReconfirm?: boolean;
  alertMinutes?: number;
  publishAt?: string | null;
  audience?: { all: boolean; grades: string[]; tracks: string[] };
  revisions?: Array<{ revision: number; at: string; actor: string; action: string; summary: string }>;
  stats?: { recipients: number; sent: number; failed: number; read: number; marked: number };
}

export interface ControlNotification {
  id: string;
  eventId: string;
  title: string;
  type: number;
  localDate: string;
  timeStr: string;
  dueAtUtc: string;
  state: string;
  sentAt: string;
  readAt: string | null;
}

export interface ControlWeekBar {
  date: string;
  label?: string;
  solved: number;
  attempts: number;
  wrong?: number;
  activeMs?: number;
  activeUsers?: number;
}

export interface ControlReviewItem {
  source: "course" | "quick" | "real";
  item: string;
  title: string;
  section: string;
  lessonId?: string;
  stepIndex?: number;
  status: string;
}

export interface ControlCabinetPayload {
  ok: boolean;
  serverTime: string;
  analyticsEnabled?: boolean;
  calendarEnabled?: boolean;
  profile: ControlProfile;
  timezone: string;
  verificationNote: string;
  totals: {
    solved: number;
    solvedVerified: number;
    solvedMarkedReal: number;
    recovered: number;
    legacyCompletedLessons: number;
    legacyCompletedSteps: number;
    hasFactsHistory: boolean;
    observationsStartedAt: number | null;
  };
  streak: number;
  weekGoal: {
    target: number;
    done: number;
    days: Array<{ date: string; active: boolean }>;
  };
  period7: {
    newSolved: number;
    firstRate: number | null;
    firstCorrect: number;
    denominator: number;
    wrong: number;
    activeMs: number;
    bars: ControlWeekBar[];
  };
  period28: {
    newSolved: number;
    firstRate: number | null;
    firstCorrect: number;
    denominator: number;
    wrong: number;
    activeMs: number;
    sections: Array<{ section: string; ok: number; total: number; pct: number | null }>;
    heatmap: Array<{ date: string; active: boolean; solved: number; attempts: number }>;
  };
  reviewQueue: ControlReviewItem[];
  manualRealReview: Array<{ id: number; title: string; section: string; olympiad: string }>;
  awards: ControlAward[];
  calendar: {
    events: ControlCalendarEvent[];
    notifications: ControlNotification[];
    unreadNotifications: number;
    timezone: string;
    scheduleMeta?: ControlScheduleMeta | null;
  };
}

export interface ControlOverviewPayload {
  ok: boolean;
  serverTime: string;
  timezone: string;
  period: string;
  fromDate: string;
  toDate: string;
  scope: AdminScope;
  onlineNow: number;
  totalStudents: number;
  activeStudents: number;
  solvedTotal: number;
  activeMsTotal: number;
  firstRate: number | null;
  firstCorrect: number;
  firstDenominator: number;
  aiTodayRequests: number;
  aiTodayPrimary: number;
  aiTodayFallback: number;
  aiTodayCostCny: number;
  aiEnabled: boolean;
  waitingTickets: number;
  upcomingEvents: number;
  servicesHealthy: boolean;
  bars: ControlWeekBar[];
  struggling: Array<{
    code: string;
    displayName: string;
    grade: string;
    title: string;
    source: string;
    item: string;
    lessonId?: string;
    stepIndex?: number;
    wrongCount: number;
  }>;
  recentActions: Array<{
    id: string;
    at: string;
    code: string;
    displayName: string;
    kind: string;
    title: string;
    ok?: boolean;
  }>;
}

export interface ControlStudentRow {
  code: string;
  displayName: string;
  label: string;
  grade: string;
  target: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  currentActivity: string;
  todayWrong: number;
  todaySolved: number;
  completedSteps: number;
  allowedTracks: string[];
}

export interface ControlStudentsPayload {
  ok: boolean;
  total: number;
  page: number;
  pageSize: number;
  items: ControlStudentRow[];
}

export interface ControlStudentDetailPayload {
  ok: boolean;
  student: {
    code: string;
    label: string;
    isOnline: boolean;
    lastSeenAt: string | null;
    currentActivity: string;
    access: KeyAccessConfig;
    quota: ChatQuotaInfo;
    legacyDetail: StudentProgressDetail | null;
    timeline: Array<{
      id: string;
      seq: number;
      at: number;
      kind: string;
      source: string;
      item: string;
      title?: string;
      lessonId?: string;
      stepIndex?: number;
      ok?: boolean;
      on?: boolean;
    }>;
  } & Omit<ControlCabinetPayload, "calendar" | "ok" | "serverTime">;
}

export interface ControlTicket {
  code: string;
  displayName: string;
  label: string;
  status: "new" | "in_progress" | "closed";
  assigneeCode: string | null;
  assigneeName: string | null;
  escalatedAt: string;
  updatedAt: string;
  closedAt: string | null;
  context: string;
  contextMeta: ChatContextMeta | null;
  reason: string;
  waitMinutes: number;
  unreadByAdmin: number;
  messages: ChatMessage[];
}

export interface ControlSystemHealthPayload {
  ok: boolean;
  schemaVersion: number;
  serverTime: string;
  windowMinutes: number;
  lastSyncAt: string | null;
  curriculumVersion?: string;
  realVersion?: string;
  queues: {
    pendingDeliveries: number;
    failedDeliveries: number;
    oldestPendingAgeSec: number;
  };
  services: Array<{
    key: string;
    label: string;
    status: "ok" | "degraded" | "error" | "no_data";
    requests: number;
    errorRate: number | null;
    timeoutRate: number | null;
    p95Ms: number | null;
    lastError: { code: string; status: number; at: string; reqId?: string } | null;
    lastSuccessAt: string | null;
  }>;
  flags: {
    analyticsEnabled: boolean;
    calendarEnabled: boolean;
    deliveryEnabled: boolean;
  };
  audit: Array<{
    id: string;
    at: string;
    actorCode: string;
    actorRole: string;
    action: string;
    target: string;
    result: string;
  }>;
}
