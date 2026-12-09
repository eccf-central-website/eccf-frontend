/**
 * Academic departments / programmes offered at Edo State University, Uzairue.
 *
 * The live list is read from Sanity `department` documents via
 * `getDepartmentOptions()` (lib/departments.ts). This static list is used only
 * when Sanity is unreachable and for seeding the initial dataset. The IDs match
 * the seeded Sanity document IDs (`department-<slug>`), so a selection made
 * from the fallback list still resolves to a valid reference.
 */

export interface DepartmentOption {
  id: string
  name: string
  code?: string
  faculty?: string
  order?: number
}

export function departmentSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

type DepartmentSeed = {
  name: string
  code: string
  faculty: string
}

const DEPARTMENT_SEEDS: DepartmentSeed[] = [
  // Clinical & Basic Medical Sciences
  { name: 'Medicine and Surgery', code: 'MBBS', faculty: 'Faculty of Clinical Sciences' },
  { name: 'Nursing Science', code: 'NUR', faculty: 'Faculty of Clinical Sciences' },
  { name: 'Medical Laboratory Science', code: 'MLS', faculty: 'Faculty of Clinical Sciences' },
  { name: 'Human Anatomy', code: 'ANA', faculty: 'Faculty of Basic Medical Sciences' },
  { name: 'Physiology', code: 'PHS', faculty: 'Faculty of Basic Medical Sciences' },
  { name: 'Biochemistry', code: 'BCH', faculty: 'Faculty of Basic Medical Sciences' },

  // Applied Sciences
  { name: 'Computer Science', code: 'CSC', faculty: 'Faculty of Applied Sciences' },
  { name: 'Software Engineering', code: 'SWE', faculty: 'Faculty of Applied Sciences' },
  { name: 'Industrial Chemistry', code: 'ICH', faculty: 'Faculty of Applied Sciences' },
  { name: 'Microbiology', code: 'MCB', faculty: 'Faculty of Applied Sciences' },
  { name: 'Physics with Electronics', code: 'PHE', faculty: 'Faculty of Applied Sciences' },
  { name: 'Plant Biology and Biotechnology', code: 'PBB', faculty: 'Faculty of Applied Sciences' },
  { name: 'Animal and Environmental Biology', code: 'AEB', faculty: 'Faculty of Applied Sciences' },

  // Engineering
  { name: 'Chemical Engineering', code: 'CHE', faculty: 'Faculty of Engineering' },
  { name: 'Civil Engineering', code: 'CVE', faculty: 'Faculty of Engineering' },
  { name: 'Computer Engineering', code: 'CPE', faculty: 'Faculty of Engineering' },
  { name: 'Electrical/Electronic Engineering', code: 'EEE', faculty: 'Faculty of Engineering' },
  { name: 'Mechanical Engineering', code: 'MEE', faculty: 'Faculty of Engineering' },
  { name: 'Mechatronics Engineering', code: 'MCE', faculty: 'Faculty of Engineering' },
  { name: 'Mining Engineering', code: 'MNE', faculty: 'Faculty of Engineering' },
  { name: 'Production Engineering', code: 'PRE', faculty: 'Faculty of Engineering' },

  // Arts, Management & Social Sciences
  { name: 'Accounting', code: 'ACC', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Banking and Finance', code: 'BNF', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Business Administration', code: 'BUA', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Entrepreneurship', code: 'ENT', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Economics', code: 'ECO', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'English Language', code: 'ENG', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'History and International Studies', code: 'HIS', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Peace and Conflict Studies', code: 'PCS', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Political Science', code: 'POL', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Public Administration', code: 'PAD', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Sociology', code: 'SOC', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Mass Communication', code: 'MAC', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Journalism and Media Studies', code: 'JMS', faculty: 'Faculty of Arts, Management and Social Sciences' },
  { name: 'Broadcasting', code: 'BRD', faculty: 'Faculty of Arts, Management and Social Sciences' },

  // Law
  { name: 'Law', code: 'LLB', faculty: 'Faculty of Law' },
]

export const FALLBACK_DEPARTMENT_OPTIONS: DepartmentOption[] = DEPARTMENT_SEEDS.map(
  (seed, index) => ({
    id: `department-${departmentSlug(seed.name)}`,
    name: seed.name,
    code: seed.code,
    faculty: seed.faculty,
    order: index + 1,
  })
)

/** Ordered academic levels offered by the university. */
export const ACADEMIC_LEVELS = ['100', '200', '300', '400', '500', '600'] as const

export type AcademicLevel = (typeof ACADEMIC_LEVELS)[number]

export function formatAcademicLevel(level?: string | null): string {
  if (!level) return ''
  return ACADEMIC_LEVELS.includes(level as AcademicLevel) ? `${level} Level` : level
}
