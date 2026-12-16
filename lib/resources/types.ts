/**
 * Shared Academic Resources Vault types — safe to import from client and
 * server code. No Sanity client, no Node APIs.
 */

export const RESOURCE_TYPES = [
  'Past Question',
  'Marking Scheme',
  'Course Outline',
  'Handout',
  'Textbook',
  'Other',
] as const
export type ResourceType = (typeof RESOURCE_TYPES)[number]

export const RESOURCE_SEMESTERS = ['First', 'Second', 'Both'] as const
export type ResourceSemester = (typeof RESOURCE_SEMESTERS)[number]

export const RESOURCE_STATUSES = ['draft', 'pending_review', 'published', 'archived'] as const
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number]

export const RESOURCE_TYPE_CODES: Record<ResourceType, string> = {
  'Past Question': 'PQ',
  'Marking Scheme': 'MS',
  'Course Outline': 'CO',
  Handout: 'HO',
  Textbook: 'TB',
  Other: 'OT',
}

export const SEMESTER_CODES: Record<ResourceSemester, 'F' | 'S' | 'B'> = {
  First: 'F',
  Second: 'S',
  Both: 'B',
}

/** One uploaded PDF inside an academicResource document. */
export interface CatalogPaper {
  id?: string
  label: string
  url: string
  bytes?: number | null
  pageCount?: number | null
}

/** A published academicResource as consumed by the public vault. */
export interface CatalogResource {
  _id: string
  _updatedAt?: string
  title: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType
  level: string
  courseSlug: string
  code: string
  courseTitle: string
  departmentSlug: string
  departmentName: string
  facultySlug: string
  facultyName: string
  papers: CatalogPaper[]
}

export interface FacultyDoc {
  _id: string
  name: string
  slug: string
  shortName?: string
  description?: string
  order?: number
}

export interface DepartmentDoc {
  _id: string
  name: string
  slug: string
  code?: string
  order?: number
  facultyRefId?: string
  faculty?: string
}

export interface CourseDoc {
  _id: string
  code: string
  title: string
  slug: string
  level: string
  units?: number
  departmentId: string
}

// ---------------------------------------------------------------------------
// Vault tree (public site navigation + course pages)
// ---------------------------------------------------------------------------

export interface VaultCourse {
  slug: string
  code: string
  title: string
  level: string
  units?: number
  departmentSlug: string
  departmentName: string
  facultySlug: string
  facultyName: string
  /** Published resources, newest session first. */
  resources: CatalogResource[]
  paperCount: number
  sessions: string[]
}

export interface VaultDepartment {
  slug: string
  name: string
  code?: string
  order: number
  facultySlug: string
  facultyName: string
  courses: VaultCourse[]
  resourceCount: number
  paperCount: number
  sessions: string[]
  levelCounts: Record<string, number>
}

export interface VaultFaculty {
  slug: string
  name: string
  shortName?: string
  description?: string
  order: number
  departments: VaultDepartment[]
  resourceCount: number
  paperCount: number
  sessions: string[]
}

export interface VaultTree {
  generatedAt: string
  faculties: VaultFaculty[]
  totalResources: number
  totalPapers: number
  sessions: string[]
  levels: string[]
}

// ---------------------------------------------------------------------------
// Search index (served from /api/resources/index)
// ---------------------------------------------------------------------------

export interface VaultIndexEntry {
  /** resource id */
  i: string
  /** course slug */
  k: string
  /** normalised course code without spaces, e.g. "CSC301" */
  c: string
  /** course title */
  t: string
  /** department slug */
  d: string
  /** faculty slug */
  f: string
  /** level */
  l: string
  /** session "2023/2024" */
  s: string
  /** semester initial F | S | B */
  m: 'F' | 'S' | 'B'
  /** resource type code, e.g. PQ */
  y: string
  /** paper count */
  p: number
  /** total bytes in KB */
  b: number
  /** pre-normalised search haystack */
  h: string
}

export interface VaultIndexManifest {
  generatedAt: string
  total: number
  faculties: Array<{ slug: string; name: string; shortName?: string; count: number }>
  departments: Array<{ slug: string; name: string; faculty: string; count: number }>
  sessions: string[]
  levels: string[]
  types: Array<{ code: string; label: string }>
  shards: string[]
}

export interface VaultIndexShard {
  faculty: string
  generatedAt: string
  entries: VaultIndexEntry[]
}

// ---------------------------------------------------------------------------
// Dashboard records
// ---------------------------------------------------------------------------

export interface DashboardPaper {
  _key: string
  label: string
  url: string
  bytes?: number | null
  pageCount?: number | null
  sha256?: string
  storageProvider?: string
  storageKey?: string
}

export interface DashboardResourceRecord {
  _id: string
  _createdAt?: string
  _updatedAt?: string
  title: string
  courseId: string
  code: string
  courseTitle: string
  courseSlug: string
  departmentId: string
  departmentName: string
  departmentSlug: string
  facultyId: string
  facultyName: string
  facultySlug: string
  level: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType
  description?: string
  tags?: string[]
  status: ResourceStatus
  publishedAt?: string
  uploadedById?: string
  uploadedByName?: string
  reviewedByName?: string
  reviewedAt?: string
  reviewNotes?: string
  downloadCount?: number
  papers: DashboardPaper[]
}

/** Paper payload submitted after the file has been uploaded to Sanity. */
export interface UploadedPaperInput {
  label: string
  assetId: string
  url?: string
  bytes?: number
  sha256?: string
  pageCount?: number
}

export interface ResourceDraftInput {
  courseId: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType
  level?: string
  title?: string
  description?: string
  tags?: string[]
  papers: UploadedPaperInput[]
}
