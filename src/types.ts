export type TaskCategory = 
  | 'account_management'
  | 'seo'
  | 'media_buying'
  | 'social_media';

export type CompanyType = 'رمّاح - Ramah' | 'AL - Ahly' | 'SYT' | 'Herak' | string;

export type CaseStatus = 'نشط' | 'hold' | 'مكتمل' | 'جديد' | 'قيد المراجعة' | 'مؤجل';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type Role =
  | 'admin'
  | 'account_manager'
  | 'department_head'
  | 'employee'
  | 'client_portal'
  | 'pending';

export type CredentialDepartment =
  | 'أكونت مانجمنت'
  | 'سيو'
  | 'ميديا باينج'
  | 'سوشيال ميديا'
  | 'عام';

export type DepartmentType = 
  | 'قسم الأكونت مانجمنت'
  | 'قسم السيو'
  | 'قسم الميديا باينج'
  | 'قسم السوشيال ميديا';

/**
 * Canonical department identifier for Phase 8 department-scoped access.
 * Maps cleanly to existing TaskCategory ('social_media' | 'seo' | 'media_buying'),
 * CredentialDepartment ('سوشيال ميديا' | 'سيو' | 'ميديا باينج'),
 * and DepartmentType ('قسم السوشيال ميديا' | 'قسم السيو' | 'قسم الميديا باينج').
 */
export type DepartmentId = 'social_media' | 'seo' | 'media_buying';

/**
 * Allowed department / role targets when transferring client responsibility.
 * Strictly maps to the existing Roles + Departments model.
 */
export type ClientTransferDepartmentRole =
  | 'admin'
  | 'account_manager'
  | 'social_media'
  | 'seo'
  | 'media_buying'
  | 'employee';

/**
 * Canonical per-client department assignment keys (4 departments).
 * Maps to TaskCategory:
 * - 'account_manager' -> 'account_management'
 * - 'social_media'    -> 'social_media'
 * - 'seo'             -> 'seo'
 * - 'media_buying'    -> 'media_buying'
 */
export type ClientDepartmentKey =
  | 'account_manager'
  | 'social_media'
  | 'seo'
  | 'media_buying';

export type ClientDepartmentAssignments = Partial<Record<ClientDepartmentKey, string>>;

export type DepartmentAssignmentStatus = 'pending' | 'approved';

export interface DepartmentAssignment {
  department: DepartmentId;
  clientIds: string[];
  status: DepartmentAssignmentStatus;
  assignedBy?: string;
  assignedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export interface ScopedUserProfile {
  id?: string;
  uid?: string;
  email?: string;
  name?: string;
  role?: Role | string;
  claimRole?: string | null;
  departments?: string[];
  departmentAssignment?: DepartmentAssignment | null;
  isSuspended?: boolean;
  disabled?: boolean;
  isActive?: boolean;
  active?: boolean;
  status?: string;
  userStatus?: string;
  accountStatus?: string;
  /** True only for in-memory fictional preview test users (never persisted to Firestore/Auth). */
  isFictionalPreviewUser?: boolean;
}

export type SocialPlatform = 
  | 'سناب شات' 
  | 'انستجرام' 
  | 'تيك توك' 
  | 'تويتر / X' 
  | 'فيسبوك' 
  | 'لينكدإن' 
  | 'يوتيوب' 
  | 'موقع إلكتروني / SEO'
  | 'أخرى';

export type ActivationType = 
  | 'ستوري (Story)' 
  | 'بوست (Post)' 
  | 'فيديو / ريلز (Reel)' 
  | 'حملة إعلانية' 
  | 'تغطية ميدانية' 
  | 'تحسين SEO / مقال'
  | 'تقرير يومي' 
  | 'أخرى';

export type ActivationStatus = 
  | 'تم النشر' 
  | 'قيد التنفيذ' 
  | 'بانتظار الاعتماد' 
  | 'مؤجل';

export interface DailyActivation {
  id: string;
  date: string; // YYYY-MM-DD (Defaults automatically to today)
  department: DepartmentType;
  platform?: SocialPlatform;
  activityType?: ActivationType;
  title: string;
  status?: ActivationStatus;
  notes?: string;

  link?: string;
  createdBy?: string;
  createdAt: string;
}

export interface TaskComment {
  id: string;
  text: string;
  createdBy: string;
  createdAt: string;
}

export type TaskPriority = 'high' | 'medium' | 'low';

export interface HoldRequest {
  reason: string;
  requestedAt: string;
  requestedBy: string;
  requestedByUid: string;
  expectedResumeDate?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface EscalationHistoryEntry {
  id: string;
  level: 1 | 2 | 3;
  at: string;
  action: 'escalated' | 'acknowledged' | 'notified';
  by?: string;
  note?: string;
}

export interface TaskItem {
  id: string;
  taskNumber: string;
  title: string;
  category: TaskCategory;
  startDate: string; // YYYY-MM-DD
  dueDate: string;   // YYYY-MM-DD
  completed: boolean;
  completedAt?: string;
  notes?: string;
  priority?: TaskPriority;

  link?: string;
  createdBy?: string;
  assignedTo?: string;
  comments?: TaskComment[];
  order?: number;
  monthIndex?: number;

  /** Formal Hold / Waiting status (pauses SLA & escalation clock). */
  isOnHold?: boolean;
  holdReason?: string;
  holdStartDate?: string;
  holdExpectedResumeDate?: string | null;
  holdBy?: string;
  holdByUid?: string;
  holdRequest?: HoldRequest | null;

  /** Escalation audit trail attached to the task (optional, read-only history). */
  escalationHistory?: EscalationHistoryEntry[];
}

export interface ClientActivity {
  id: string;
  action: string;
  details?: string;
  createdAt: string;
  performedBy?: string;
}

export interface CredentialLifecycleMeta {
  /** ISO timestamp of when the password was last changed or saved (null when unknown). */
  lastChangedAt?: string | null;
  /** Optional ISO date/timestamp when the password expires (unset by default). */
  expiresAt?: string | null;
  /** ISO timestamp when a legacy plaintext password was migrated to AES-GCM ciphertext. */
  migratedAt?: string;
  /** Soft-delete tombstone fields (Admin-only delete). */
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export interface SocialAccountCredential extends CredentialLifecycleMeta {
  id: string;
  platform: string; // e.g. 'إنستجرام' | 'سناب شات' | 'تيك توك' | 'فيسبوك' | 'تويتر / X' | 'لينكدإن' | 'يوتيوب' | 'أخرى'
  username: string;
  password?: string;
  department?: CredentialDepartment;
  url?: string;
  notes?: string;
}

export interface AdAccessAccount extends CredentialLifecycleMeta {
  id: string;
  platform: string; // e.g. 'Meta Ads (فيسبوك/إنستجرام)' | 'Snapchat Ads' | 'TikTok Ads' | 'Google Ads' | 'تويتر / X Ads' | 'أخرى'
  email: string;
  password?: string;
  department?: CredentialDepartment;
  roleOrAccessLevel?: string; // 'مسؤول كامل (Admin)' | 'معلن (Advertiser)' | 'محلل (Analyst)' | 'أخرى'
  accountId?: string;
  notes?: string;
}

export type SallaAccessDepartment = 'أكونت مانجمنت' | 'سيو' | 'ميديا باينج' | 'سوشيال ميديا' | 'عام';

export interface SallaAccessEmail extends CredentialLifecycleMeta {
  id: string;
  email: string;
  password?: string;
  department: SallaAccessDepartment;
  assignedPerson?: string;
  notes?: string;
}

export type SallaAuthMethod = 'password' | 'api_token';

export interface SallaStoreAccount extends CredentialLifecycleMeta {
  id: string;
  storeName: string;
  storeUrl?: string;
  /** Authentication method for the Salla store: password (default) or encrypted API token. */
  authMethod?: SallaAuthMethod;
  mainEmailOrPhone?: string;
  mainPassword?: string;
  /** Salla API token (stored strictly as `enc:v1:...` AES-256-GCM ciphertext). */
  apiToken?: string;
  /** Lifecycle timestamps for the API token (kept separate from mainPassword lifecycle). */
  apiTokenLastChangedAt?: string | null;
  apiTokenExpiresAt?: string | null;
  apiTokenMigratedAt?: string;
  department?: CredentialDepartment;
  accessEmails?: SallaAccessEmail[];
  notes?: string;
}

export interface WordPressSiteCredential extends CredentialLifecycleMeta {
  id: string;
  siteUrl: string;
  adminUrl?: string; // usually siteUrl + /wp-admin
  username: string;
  password?: string;
  department?: CredentialDepartment;
  notes?: string;
}

export interface ClientCredentials {
  gmailEmail?: string;
  gmailPassword?: string;
  gmailRecovery?: string;
  gmailDepartment?: CredentialDepartment;
  gmailLastChangedAt?: string | null;
  gmailExpiresAt?: string | null;
  gmailMigratedAt?: string;
  gmailIsDeleted?: boolean;
  gmailDeletedAt?: string;
  gmailDeletedBy?: string;
  socialAccounts?: SocialAccountCredential[];
  adAccessAccounts?: AdAccessAccount[];
  sallaAccounts?: SallaStoreAccount[];
  wordpressSites?: WordPressSiteCredential[];
  notes?: string;
}

export type AuditAction =
  | 'credential_view'
  | 'credential_copy'
  | 'credential_edit'
  | 'credential_reveal'
  | 'credential_delete'
  | 'client_delete'
  | 'client_restore'
  | 'escalation_acknowledge'
  | 'hold_start'
  | 'hold_resume'
  | 'hold_request'
  | 'hold_approve'
  | 'hold_reject'
  | 'export'
  | 'client_update_draft'
  | 'client_transfer'
  | 'client_contract_update'
  | 'client_department_assignment'
  | 'backfill_assigned_users';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: Role | string;
  action: AuditAction;
  clientId: string;
  clientName: string;
  field?: string;
  department?: string;
  at: any; // Firestore Timestamp or ISO string
}

export interface Client {
  id: string;
  code: string;
  clientName: string;
  clientNumber: string;
  groupName: string;
  contract: string;
  contractDate?: string;
  companyName?: CompanyType | string;
  influencer?: string;
  startDate: string;       // YYYY-MM-DD
  durationMonths: number;  // Duration in months
  endDate: string;         // YYYY-MM-DD
  /** Explicit recorded contract period fields (optional; never fabricated when absent). */
  contractStartDate?: string;
  contractEndDate?: string;
  contractDurationDays?: number;
  /** Read-only normalization flag: true only if raw Firestore doc stored a positive durationMonths. */
  hasRecordedDurationMonths?: boolean;
  /** Optional recorded department/role of the responsible assignee (set on Admin client transfer). */
  assignedDepartment?: ClientTransferDepartmentRole | string;
  /** Optional per-department responsible user IDs for this client (never fabricated when unset). */
  departmentAssignments?: ClientDepartmentAssignments;
  /** Denormalized unique UIDs (all departmentAssignments + createdBy) enforced by Firestore rules. */
  assignedUserIds?: string[];
  caseStatus: CaseStatus;
  briefLink?: string;
  whatsappGroupLink?: string;
  /** Client-specific Google Drive folder link (Admin & Account Manager editable; empty when unset). */
  driveUrl?: string;
  /** Legacy shared Drive folder link kept for backward compatibility. */
  driveFolderUrl?: string;
  planLinks?: { title: string; url: string }[];
  notes?: string;
  miniBrief?: string;
  isBriefLocked?: boolean;
  lastUpdated?: string;

  themeColor?: string;
  /** The client's logo: a small image saved with the client (data URL, see utils/logoImage.ts). */
  logoUrl?: string;
  tasks: TaskItem[];
  /** true once the full task list lives in the `clients/{id}/tasks` subcollection (see utils/taskStore.ts). */
  tasksMaterialized?: boolean;
  dailyActivations?: DailyActivation[];
  activities?: ClientActivity[];
  economyFullPackageMonths?: number;
  economyMediaMonths?: number;
  isLost?: boolean;
  isArchived?: boolean;
  isVip?: boolean;
  renewalCount?: number;
  holdStartDate?: string;
  /** Formal Hold metadata for clients (pauses SLA & escalation clock). */
  isOnHold?: boolean;
  holdReason?: string;
  holdExpectedResumeDate?: string | null;
  holdBy?: string;
  holdByUid?: string;
  holdRequest?: HoldRequest | null;
  /** Calendar days the client was on hold (they extend the contract end date). */
  accumulatedHoldDays?: number;
  /** Working days lost while on hold (open matrix tasks are moved by this much, also on re-sync). */
  accumulatedHoldBusinessDays?: number;
  /** Random id of this client's public portal page (portals/{portalToken}); staff only. */
  portalToken?: string;
  /** Every portal link of this client (all are kept up to date and removed with the client). */
  portalTokens?: string[];
  /** Soft-delete metadata (Admin-only delete; excluded from active views by default). */
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deleteReason?: string | null;
  createdAt: string;
  createdBy?: string;
  assignedTo?: string;
  assignedToName?: string;
  ownerName?: string;
  accountManager?: string;
  credentials?: ClientCredentials;
  gmailEmail?: string;
}

export interface TaskAlert {
  id: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  taskId: string;
  taskTitle: string;
  category: TaskCategory;
  dueDate: string;
  daysDiff: number; // Negative = overdue, 0 = due today, positive = days remaining
  severity: AlertSeverity;
  alertType: 'overdue' | 'due_today' | 'due_soon';
}

export interface FilterState {
  search: string;
  company: string;
  contract: string;
  contractDate?: string;
  status: string;
  delayFilter: 'all' | 'delayed_only' | 'upcoming_only' | 'completed_only';
  assignedEmployee?: string;
}

export type ConnectionStatus = 'online' | 'syncing' | 'offline';

export type EscalationLevel = 0 | 1 | 2 | 3;

export type EscalationLevelKey =
  | 'on_track'
  | 'warning'
  | 'escalated_to_department_head'
  | 'escalated_to_ahmed';

export interface EscalatedTask {
  id: string;
  taskId: string;
  taskTitle: string;
  taskCategory: TaskCategory;
  dueDate: string;
  daysOverdue: number;
  daysToDue?: number;
  assignedTo?: string;
  clientId: string;
  clientName: string;
  companyName?: string;
  escalationLevel: 1 | 2 | 3; // 1: Warning (<=3d to due), 2: Dept Head (overdue 1-6d), 3: Ahmed/Admin (>=7d overdue)
  levelKey?: EscalationLevelKey;
  levelLabel: string;
  escalatedToRole: string;
  notifyRoles?: Role[];
  escalationHistory?: EscalationHistoryEntry[];
}

export interface EvaluatedTaskEscalation {
  id: string;
  task: TaskItem;
  client: Client;
  taskId: string;
  taskTitle: string;
  clientId: string;
  clientName: string;
  companyName?: string;
  department: TaskCategory;
  assignee: string;
  dueDate: string;
  /** Positive integer when overdue, 0 when due today or upcoming. */
  daysOverdue: number;
  /** Positive when upcoming, 0 when due today, negative when overdue. */
  daysToDue: number;
  level: EscalationLevel;
  levelKey: EscalationLevelKey;
  levelLabel: string;
  escalatedToRole: string;
  notifyRoles: Role[];
  escalationHistory: EscalationHistoryEntry[];
}

export interface EscalationDryRunNotification {
  taskId: string;
  taskTitle: string;
  clientId: string;
  clientName: string;
  department: TaskCategory;
  level: 1 | 2 | 3;
  levelLabel: string;
  recipientIds: string[];
  recipientNames: string[];
  targetRoles: Role[];
  title: string;
  message: string;
}

export interface EscalationEvaluationSummary {
  evaluatedAt: string;
  totalOpenEvaluated: number;
  onTrackCount: number;
  heldExcludedCount: number;
  deletedClientsExcludedCount: number;
  level1Count: number;
  level2Count: number;
  level3Count: number;
  /** All overdue open non-held tasks (level2Count + level3Count). */
  totalOverdueCount: number;
  /** All items needing attention/escalation (level1Count + level2Count + level3Count). */
  totalEscalatedCount: number;
}

export interface EscalationEvaluationResult {
  all: EvaluatedTaskEscalation[];
  escalated: EvaluatedTaskEscalation[];
  level1: EvaluatedTaskEscalation[];
  level2: EvaluatedTaskEscalation[];
  level3: EvaluatedTaskEscalation[];
  onTrack: EvaluatedTaskEscalation[];
  summary: EscalationEvaluationSummary;
  dryRunNotifications: EscalationDryRunNotification[];
}

export interface DashboardConfig {
  showStatsCards: boolean;
  showFilterBar: boolean;
  enableDragAndDrop: boolean;
  viewMode?: 'grid' | 'table';
  enableTaskAlerts?: boolean;
}

export interface CategoryInfo {
  id: TaskCategory;
  nameAr: string;
  iconName: string;
  description: string;
  color: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  type: 'transfer' | 'system';
  linkToClientId?: string;
}
