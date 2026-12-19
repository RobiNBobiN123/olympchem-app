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
