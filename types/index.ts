/**
 * Shared TypeScript types — eccf-frontend
 *
 * These types mirror the Sanity schemas defined in eccf-backend.
 * Keep in sync with eccf-backend/schemaTypes/ whenever a schema changes.
 * Source of truth for field shape is ALWAYS eccf-backend — never modify
 * field names or types here without a corresponding schema change there.
 *
 *  RBAC/Privacy rule: Worker.phoneNumber and Worker.roomNumber must be
 * stripped from any payload before it reaches the browser. These fields
 * are marked optional here to reflect that they are withheld from
 * client-facing responses.
 *
 *  Naming: The worker's operational group is `team`, never `unit`.
 */

// ---------------------------------------------------------------------------
// Worker (CRM)
// ---------------------------------------------------------------------------

/** Valid RBAC roles. Must stay in sync with eccf-backend worker schema. */
export type WorkerRole = 'admin' | 'team_lead' | 'finance' | 'hall_rep'

export type ExcoPosition =
  | 'President'
  | "Vice President - Admin / Brothers' Coordinator"
  | "Vice President - Evangelism / Sisters' Coordinator"
  | 'General Secretary'
  | 'Financial Secretary'
  | 'Academic Coordinator'
  | 'Choir Director'
  | 'Music Director / Head of Instrumentalists'
  | 'Decoration Director'
  | 'Drama Director'
  | 'Colporteur'
  | 'Librarian'
  | 'Media Coordinator'
  | 'Assist. Media Coordinator'
  | 'Welfare & Medical Coordinator'
  | 'Outreach Coordinator'
  | 'Prayer Coordinator'
  | 'Head of Protocol Team'
  | 'Editorial Publication Head'
  | 'Publicity / Social Media Head'
  | 'Technical Coordinator'
  | 'Assist. Technical Coordinator'
  | 'Head Usher'

/** Valid fellowship teams. Must stay in sync with eccf-backend worker schema. */
export type FellowshipTeam =
  | string
  | { _ref: string; _type: 'reference' }
  | { _id: string; name: string }

export interface WorkerPosition {
  _key?: string
  kind: 'team' | 'hall' | 'csgb'
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  csgbRoleId?: string
  csgbRoleKey?: string
  canApproveExecutives?: boolean
  hall?: string
  office?: string
  systemRole?: 'chaplain' | string
  rank?: 'lead' | 'assistant'
  status: 'pending' | 'approved' | 'rejected'
  submittedAt?: string
  /** Full name of the leader who approved/declined this position. */
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
}

export interface WorkerMembership {
  _key?: string
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  status: 'pending' | 'verified' | 'rejected'
  /** Full name of the leader who verified/declined this membership. */
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
}

export interface ExecutivePositionDetail {
  key: string
  kind: 'csgb' | 'hall' | 'team'
  office?: string
  systemRole?: 'chaplain' | string
  csgbRoleTitle?: string
  csgbRoleRef?: string
  hall?: string
  hallName?: string
  teamName?: string
  teamTitle?: string
  rank?: 'lead' | 'assistant'
  status: 'pending' | 'approved' | 'rejected'
  /** Full name of the leader who approved/declined the appointment. */
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
  submittedAt?: string
  /** True when the role comes from a reserved appointment, not a worker doc. */
  fromAppointment?: boolean
}

/** A pending executive application awaiting a decision in the Executives console. */
export interface PendingExecutiveApplication {
  workerId: string
  fullName: string
  email: string
  hall: string
  profileImageUrl?: string
  createdAt?: string
  position: ExecutivePositionDetail
}

export interface ExecutiveRow {
  _id: string
  fullName: string
  firstName?: string
  lastName?: string
  email?: string
  hall?: string
  roomNumber?: string
  profileImageUrl?: string
  positions: ExecutivePositionDetail[]
  /**
   * `unregistered` rows are reserved appointments imported from the leadership
   * spreadsheet. They are not workers yet and gain dashboard access the moment
   * they register on /register.
   */
  registrationStatus: 'registered' | 'unregistered'
  isRegistered: boolean
  /** Import date for reserved appointments. */
  importedAt?: string
}

export interface Worker {
  _id: string
  _type: 'worker'
  fullName: string
  firstName?: string
  middleName?: string
  lastName?: string
  email?: string
  /** Operational group — NEVER use `unit`, always `team` */
  team: FellowshipTeam
  /** Multiple operational teams if worker is assigned to multiple */
  teams?: FellowshipTeam[]
  hall: string
  /** Reference ID of the worker's academic department (Sanity `department` document). */
  department?: string
  /** Resolved / fallback department name. */
  departmentName?: string
  /** Academic level, e.g. "100", "200", … "600". */
  level?: string
  /**
   * ENCRYPTED — stripped before any client-facing response.
   * Present only in server-side contexts after decryption.
   */
  roomNumber?: string
  /**
   * ENCRYPTED — stripped before any client-facing response.
   * This is the unique identifier used for upsert deduplication.
   */
  phoneNumber?: string
  /** One-way HMAC-SHA256 blind index for deterministic lookups */
  phoneBlindIndex?: string
  birthDate?: string // ISO date string YYYY-MM-DD
  /** One-way HMAC-SHA256 blind index for birthday matching/tracking */
  birthdayBlindIndex?: string
  birthMonth?: number
  birthDay?: number
  role?: WorkerRole
  excoPosition?: ExcoPosition
  isExcoApproved?: boolean
  /** Lifecycle status — archived records lose dashboard access and stay out of rosters. */
  status?: 'active' | 'archived'
  archivedAt?: string
  archivedBy?: string
  archiveReason?: string
  requestedRole?: WorkerRole
  /** Workforce verification by Team Leader: 'pending' | 'verified' | 'rejected' */
  verificationStatus?: 'pending' | 'verified' | 'rejected'
  verifiedAt?: string
  verifiedBy?: string
  welcomeEmailSent?: boolean
  /** Operational team this worker leads/heads (if Team Lead or Assistant) */
  leadingTeam?: FellowshipTeam
  positions?: WorkerPosition[]
  memberships?: WorkerMembership[]
  /** Never sent to client — server-side auth verification only */
  passwordHash?: string
  profileImageUrl?: string
  createdAt?: string
  updatedAt?: string
  /** Human-readable audit trail, e.g. "Changed Team from Choir to Media on 2026-05-10" */
  updateLog?: string[]
}

/** Safe worker type — phoneNumber, roomNumber, passwordHash, phoneBlindIndex, and birthdayBlindIndex guaranteed stripped for browser */
export type SafeWorker = Omit<Worker, 'phoneNumber' | 'roomNumber' | 'passwordHash' | 'phoneBlindIndex' | 'birthdayBlindIndex'>

// ---------------------------------------------------------------------------
// Dashboard session shape (Clerk-backed)
// ---------------------------------------------------------------------------

/** Dashboard session shape — exactly {id, role, team} plus resolved access fields. Do not extend without updating CLAUDE.md */
export interface ECCFSession {
  id: string
  name?: string
  role: WorkerRole
  /**
   * Operational team name of the authenticated worker, resolved to a plain
   * string (teamUnit name) at sign-in — always `team`, never `unit`.
   */
  team: string
  /** All operational teams this worker belongs to */
  teams?: string[]
  leadingTeam?: string
  excoPosition?: string
  hall?: string
  email?: string
  profileImageUrl?: string
}

// ---------------------------------------------------------------------------
// Attendance Ledger
// ---------------------------------------------------------------------------

export interface AttendanceLedger {
  _id: string
  _type: 'attendanceLedger'
  date: string // ISO date YYYY-MM-DD
  serviceType:
    | 'Worship Service'
    | 'Word Service'
    | 'Wonder Service'
    | 'Academic Challenge'
    | 'Sunday Service'
    | 'Wednesday Bible Study'
    | 'Academic Service'
    | 'Team Meeting'
    | 'Exco Meeting'
    | 'Special Programme'
  meetingTitle?: string
  team?: FellowshipTeam
  totalCount: number
  menCount?: number
  womenCount?: number
  staffCount?: number
  staffMenCount?: number
  staffWomenCount?: number
  childrenCount?: number
  firstTimersCount?: number
  notes?: string
  attendees?: Pick<Worker, '_id' | 'fullName' | 'team'>[]
  loggedBy: Pick<Worker, '_id' | 'fullName'>
  loggedByName?: string
}

export interface AttendanceWorkerItem {
  _id: string
  fullName: string
  team: string
  teams?: string[]
  hall: string
}

// ---------------------------------------------------------------------------
// Finance Ledger
// ---------------------------------------------------------------------------

export type FinanceType = 'Income' | 'Expense'

export type FinanceCategory =
  | 'Tithe'
  | 'Offering'
  | 'Project Levy'
  | 'Online Giving'
  | 'Welfare Disbursement'
  | 'Utility Expense'
  | 'Event Expense'
  | 'Miscellaneous'

export interface FinanceLedger {
  _id: string
  _type: 'financeLedger'
  transactionDate: string // ISO date YYYY-MM-DD
  type: FinanceType
  amount: number // NGN
  category: FinanceCategory
  description?: string
  /** Present only for online giving entries — written after server-side Flutterwave verification */
  flutterwaveRef?: string
}

// ---------------------------------------------------------------------------
// Welfare Ledger (Welfare Purse Tracking)
// ---------------------------------------------------------------------------

export type WelfareLedgerType = 'Credit' | 'Debit'

export type WelfareLedgerCategory =
  | 'Central Finance Allocation'
  | 'Purse Donation / Voluntary Gift'
  | 'Food & Nutrition Support'
  | 'Medical / Healthcare Aid'
  | 'Academic / Textbook Support'
  | 'Emergency Transport Aid'
  | 'Hostel & Living Essentials'
  | 'Bank Charges / Stamp Duty'
  | 'Miscellaneous Care'

export interface WelfareLedger {
  _id: string
  _type: 'welfareLedger'
  date: string // ISO date YYYY-MM-DD
  description: string
  type: WelfareLedgerType
  amount: number // NGN
  bankCharge?: number // NGN
  balance?: number // NGN
  category?: WelfareLedgerCategory | string
  recipient?: string
  reference?: string
  loggedBy?: {
    _id?: string
    fullName?: string
  }
  loggedByName?: string
  createdAt?: string
}

// ---------------------------------------------------------------------------
// Sermon Vault
// ---------------------------------------------------------------------------

export interface SermonThemeWeight {
  _key?: string
  theme: string
  weight: number
}

export type SermonTranscriptStatus = 'ready' | 'waiting' | 'unavailable'
export type SermonTranscriptSource = 'youtube_captions' | 'uploaded_vtt' | 'manual' | 'audio_transcription'

export interface SermonVault {
  _id: string
  _type: 'sermonVault'
  title: string
  slug?: string
  preacher: string
  series?: string
  topics?: string[]
  datePreached: string // ISO date YYYY-MM-DD
  scriptureReference: string
  duration?: string
  durationSeconds?: number
  isPublished?: boolean
  spotifyUrl?: string
  youtubeUrl?: string
  youtubeMusicUrl?: string
  spotifyEmbedId?: string
  youtubeVideoId?: string
  thumbnailUrl?: string
  isAutoSynced?: boolean
  notes?: string
  transcriptStatus?: SermonTranscriptStatus
  transcriptSource?: SermonTranscriptSource
  transcriptWordCount?: number
  transcriptUpdatedAt?: string
  /** Chunk cursor for an interrupted audio transcription. */
  transcriptChunkCursor?: number
  /** Number of audio chunks in the current transcription (for progress UI). */
  transcriptChunkTotal?: number
  /** Podcast MP3 used for audio transcription. */
  transcriptAudioUrl?: string
  /** Last time the pipeline attempted to build a transcript. */
  transcriptLastAttemptAt?: string
  aiThemes?: SermonThemeWeight[]
}

export interface SermonSegment {
  _id: string
  _type?: 'sermonSegment'
  sermonId: string
  sermonTitle: string
  preacher?: string
  series?: string
  datePreached?: string
  durationSeconds?: number
  isPublished?: boolean
  segmentIndex: number
  startSeconds: number
  endSeconds?: number
  timestampLabel: string
  text: string
}

export type AiProviderPreference = 'auto' | 'gemini' | 'openai'

export interface AiSearchConfig {
  _id?: string
  enabled: boolean
  showFloatingButton: boolean
  buttonLabel: string
  heading: string
  subtitle: string
  placeholder: string
  greeting: string
  excerptWords: number
  maxSuggestions: number
  suggestions: string[]
  dailyLimit: number
  hourlySearchLimit: number
  hourlyChatLimit: number
  hiddenYears: number[]
  providerPreference: AiProviderPreference
  dailyUsageDate?: string
  dailyUsageCount?: number
  lastContentUpdatedAt?: string
  contentChangesSinceOldestCache?: number
}

export interface AiSearchSecretStatus {
  hasEnvGemini: boolean
  hasEnvOpenAI: boolean
  hasDashboardOverride: boolean
  overrideProvider?: 'gemini' | 'openai'
  maskedOverrideTail?: string
  overrideUpdatedAt?: string
  activeProvider: 'gemini' | 'openai' | 'none'
  activeSource: 'env' | 'dashboard_override' | 'none'
}

export interface AiSearchCacheStats {
  totalEntries: number
  totalReuses: number
  oldestSavedAt?: string
  staleChangeCount: number
}

export interface AiSearchSermonResult {
  id: string
  slug: string
  title: string
  preacher: string
  series?: string
  datePreached?: string
  scriptureReference?: string
  url: string
  thumb: string | null
  moment: string
  startSeconds: number
  length?: string
  durationSeconds?: number
  excerpt?: string
  youtubeVideoId?: string | null
  hasAudio: boolean
}

export interface AiSearchFinderRequest {
  query: string
  mode?: 'page' | 'modal'
  preacher?: string
  maxDurationSeconds?: number
  excludeIds?: string[]
  limit?: number
}

export type AiSearchResultKind =
  | 'results'
  | 'empty'
  | 'off_topic'
  | 'crisis'
  | 'disabled'
  | 'rate_limited'

export interface AiSearchFinderResponse {
  kind: AiSearchResultKind
  cached?: boolean
  sermons: AiSearchSermonResult[]
  preachers: string[]
  message?: string
  contact?: {
    phone?: string
    email?: string
    emergencyNumber: string
  }
  suggestions?: string[]
  fallbackToKeyword?: boolean
}

// ---------------------------------------------------------------------------
// Announcement (Sunday Announcements Engine)
// ---------------------------------------------------------------------------

/** Portable Text block — rendered by @portabletext/react */
export type PortableTextBlock = {
  _type: 'block'
  _key: string
  style?: string
  children: {_type: 'span'; _key: string; text: string; marks?: string[]}[]
  markDefs?: {_type: string; _key: string; [key: string]: unknown}[]
}

export interface Announcement {
  _id: string
  _type: 'announcement'
  title: string
  category?: 'WEEKLY SERVICES' | 'ACADEMIC & EXAMS' | 'BIBLE STUDY' | 'EXCO UPDATES' | 'GENERAL' | string
  isPinned?: boolean
  time?: string
  location?: string
  eventDate?: string // ISO date YYYY-MM-DD
  publishDate: string // ISO date YYYY-MM-DD
  content: string | PortableTextBlock[]
  /** Controls visibility — false = draft, even if publishDate has passed */
  isPublished: boolean
  sendBroadcastOnPublish?: boolean
  sentToSubscribers?: boolean
  sentAt?: string
  _createdAt?: string
  _updatedAt?: string
}

// ---------------------------------------------------------------------------
// Data Intake (First-Timers, Welfare, Prayer Requests)
// ---------------------------------------------------------------------------

export interface FirstTimer {
  _id: string
  _type: 'firstTimer'
  fullName: string
  firstName?: string
  lastName?: string
  /**
   * ENCRYPTED — stripped before any client-facing response.
   */
  phoneNumber: string
  /** One-way HMAC-SHA256 blind index for deterministic lookups */
  phoneBlindIndex?: string
  hall?: string
  /**
   * ENCRYPTED — stripped before any client-facing response.
   */
  roomNumber?: string
  department?: string
  level?: string
  dateVisited: string // ISO date YYYY-MM-DD
  followedUp?: boolean
  followedUpAt?: string
  followedUpBy?: string
  followUpNotes?: string
  createdAt?: string
}

export interface WelfareRequest {
  _id: string
  _type: 'welfareRequest'
  name: string
  /**
   * ENCRYPTED — stripped before any client-facing response.
   */
  phoneNumber: string
  /** One-way HMAC-SHA256 blind index for deterministic lookups */
  phoneBlindIndex?: string
  requestDetails: string
  status: 'Pending' | 'Resolved'
  dateSubmitted: string // ISO date string
}

export interface PrayerRequest {
  _id: string
  _type: 'prayerRequest'
  name?: string
  request: string
  dateSubmitted: string // ISO date string
}

export interface Subscriber {
  _id: string
  _type: 'subscriber'
  email: string
  name?: string
  subscribedAt: string // ISO datetime
  isActive: boolean
}

/** Browser-safe intake types — phoneNumber, roomNumber, and phoneBlindIndex guaranteed stripped */
export type SafeFirstTimer = Omit<FirstTimer, 'phoneNumber' | 'roomNumber' | 'phoneBlindIndex'>
export type SafeWelfareRequest = Omit<WelfareRequest, 'phoneNumber' | 'phoneBlindIndex'>

/**
 * Welfare request as returned by the dashboard data layer.
 *
 * The requester's phone is included only when the signed-in role is authorized
 * to contact them (CSGB or the Welfare & Medical team). `canViewContact` is
 * always present so the UI can distinguish "not allowed" from "no number on
 * file / unreadable ciphertext".
 */
export type WelfareRequestRow = SafeWelfareRequest & {
  canViewContact?: boolean
  /** Decrypted contact phone; only present when `canViewContact` is true. */
  phoneNumber?: string
}

// ---------------------------------------------------------------------------
// Exco Dashboard view models (browser-safe — never carry phoneNumber/roomNumber)
// ---------------------------------------------------------------------------

/** Worker CRM row: SafeWorker with `team` resolved to a display name. */
export type WorkerRow = Omit<SafeWorker, 'team' | 'teams' | 'leadingTeam' | '_type'> & {
  /** Resolved teamUnit name (or legacy string value) — never `unit` */
  team: string
  /** All resolved teams if worker belongs to multiple teams */
  teams?: string[]
  /** Resolved operational team this worker heads/leads (if applicable) */
  leadingTeam?: string
}

export interface AttendanceAttendee {
  _id: string
  fullName: string
  team?: string
  teams?: string[]
}

/** Attendance ledger row: attendee references collapsed to a count, with optional attendee details. */
export type AttendanceRow = Omit<AttendanceLedger, '_type' | 'attendees' | 'team'> & {
  attendeeCount: number
  teamName?: string
  attendees?: AttendanceAttendee[]
}

/** Finance ledger row as listed in the dashboard. */
export type FinanceRow = Omit<FinanceLedger, '_type'>

/** Welfare purse ledger row as listed in the dashboard cockpit. */
export type WelfareLedgerRow = Omit<WelfareLedger, '_type'> & {
  runningBalance: number
}

/** First-timer intake row as listed in the dashboard for follow-up coordination. */
export interface FirstTimerRow {
  _id: string
  _type?: 'firstTimer'
  fullName: string
  firstName?: string
  lastName?: string
  phoneNumber?: string
  hall?: string
  roomNumber?: string
  department?: string
  level?: string
  dateVisited: string
  followedUp?: boolean
  followedUpAt?: string
  followedUpBy?: string
  followUpNotes?: string
  createdAt?: string
}


// ---------------------------------------------------------------------------
// Meeting Minutes (CSGB Secretariat & EXCO Archive)
// ---------------------------------------------------------------------------

export type MeetingMinuteType =
  | 'CSGB'
  | 'General EXCO'
  | 'Emergency'
  | 'Retreat & Planning'
  | 'Committee'

export interface MeetingMinuteActionItem {
  _key?: string
  task: string
  owner?: string
  dueDate?: string // ISO date YYYY-MM-DD
  status: 'open' | 'done'
}

export interface MeetingMinute {
  _id: string
  _type?: 'meetingMinute'
  title: string
  meetingDate: string // ISO date YYYY-MM-DD
  meetingType: MeetingMinuteType | string
  folder?: string
  venue?: string
  startTime?: string
  endTime?: string
  chairperson?: string
  recorderName?: string
  attendees?: string[]
  absentees?: string[]
  agenda?: string[]
  summary?: string
  body?: string
  decisions?: string[]
  actionItems?: MeetingMinuteActionItem[]
  tags?: string[]
  isPinned?: boolean
  /** Controls visibility — false = CSGB-only draft; true = read-only visible to all EXCOs */
  isPostedToExcos: boolean
  postedAt?: string
  postedBy?: string
  archived?: boolean
  createdById?: string
  createdByName?: string
  createdAt?: string
  updatedByName?: string
  updatedAt?: string
  _createdAt?: string
  _updatedAt?: string
}
