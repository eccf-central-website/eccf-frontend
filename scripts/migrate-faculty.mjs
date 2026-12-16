/**
 * One-off, idempotent migration for the Academic Resources Vault taxonomy:
 *
 *  1. Seeds the six `faculty` documents (`faculty-<slug>`) used by the public
 *     vault and the dashboard taxonomy tab.
 *  2. Links every `department` document to its faculty via `facultyRef`
 *     (falling back to the plain `faculty` name already on the document).
 *
 * Safe to re-run: existing faculties are left untouched (`createIfNotExists`)
 * and departments that already point at the right faculty are skipped.
 *
 * Usage:
 *   node scripts/migrate-faculty.mjs             # dry run (no writes)
 *   node scripts/migrate-faculty.mjs --execute   # apply changes
 *
 * Requires SANITY_WRITE_TOKEN in the environment for --execute.
 */

import { createClient } from '@sanity/client'

const FACULTIES = [
  {
    id: 'faculty-clinical-sciences',
    name: 'Faculty of Clinical Sciences',
    slug: 'clinical-sciences',
    shortName: 'Clinical Sciences',
    order: 1,
  },
  {
    id: 'faculty-basic-medical-sciences',
    name: 'Faculty of Basic Medical Sciences',
    slug: 'basic-medical-sciences',
    shortName: 'Basic Medical Sciences',
    order: 2,
  },
  {
    id: 'faculty-applied-sciences',
    name: 'Faculty of Applied Sciences',
    slug: 'applied-sciences',
    shortName: 'Applied Sciences',
    order: 3,
  },
  {
    id: 'faculty-engineering',
    name: 'Faculty of Engineering',
    slug: 'engineering',
    shortName: 'Engineering',
    order: 4,
  },
  {
    id: 'faculty-arts-management-social-sciences',
    name: 'Faculty of Arts, Management and Social Sciences',
    slug: 'arts-management-social-sciences',
    shortName: 'Arts, Management & Social Sciences',
    order: 5,
  },
  {
    id: 'faculty-law',
    name: 'Faculty of Law',
    slug: 'law',
    shortName: 'Law',
    order: 6,
  },
]

/** Department slug (name-derived) → faculty slug, mirroring DEPARTMENT_SEEDS. */
const DEPARTMENT_FACULTY_BY_SLUG = {
  'medicine-and-surgery': 'clinical-sciences',
  'nursing-science': 'clinical-sciences',
  'medical-laboratory-science': 'clinical-sciences',
  'human-anatomy': 'basic-medical-sciences',
  physiology: 'basic-medical-sciences',
  biochemistry: 'basic-medical-sciences',
  'computer-science': 'applied-sciences',
  'software-engineering': 'applied-sciences',
  'industrial-chemistry': 'applied-sciences',
  microbiology: 'applied-sciences',
  'physics-with-electronics': 'applied-sciences',
  'plant-biology-and-biotechnology': 'applied-sciences',
  'animal-and-environmental-biology': 'applied-sciences',
  'chemical-engineering': 'engineering',
  'civil-engineering': 'engineering',
  'computer-engineering': 'engineering',
  'electrical-electronic-engineering': 'engineering',
  'mechanical-engineering': 'engineering',
  'mechatronics-engineering': 'engineering',
  'mining-engineering': 'engineering',
  'production-engineering': 'engineering',
  accounting: 'arts-management-social-sciences',
  'banking-and-finance': 'arts-management-social-sciences',
  'business-administration': 'arts-management-social-sciences',
  entrepreneurship: 'arts-management-social-sciences',
  economics: 'arts-management-social-sciences',
  'english-language': 'arts-management-social-sciences',
  'history-and-international-studies': 'arts-management-social-sciences',
  'peace-and-conflict-studies': 'arts-management-social-sciences',
  'political-science': 'arts-management-social-sciences',
  'public-administration': 'arts-management-social-sciences',
  sociology: 'arts-management-social-sciences',
  'mass-communication': 'arts-management-social-sciences',
  'journalism-and-media-studies': 'arts-management-social-sciences',
  broadcasting: 'arts-management-social-sciences',
  law: 'law',
}

const execute = process.argv.includes('--execute')
const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || 'ynnot4j0'
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || 'production'
const token = process.env.SANITY_WRITE_TOKEN

if (execute && !token) {
  console.error('SANITY_WRITE_TOKEN is required with --execute.')
  process.exit(1)
}

const client = createClient({
  projectId,
  dataset,
  apiVersion: '2025-02-19',
  useCdn: false,
  token,
})

const rawClient = client.withConfig({ perspective: 'raw' })

const facilityByName = new Map()
for (const faculty of FACULTIES) {
  facilityByName.set(faculty.name.toLowerCase(), faculty)
  facilityByName.set(faculty.shortName.toLowerCase(), faculty)
  facilityByName.set(faculty.slug.toLowerCase(), faculty)
}

const slugify = (value) =>
  String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const [existingFaculties, departments] = await Promise.all([
  rawClient.fetch(
    `*[_type == "faculty" && _id in $ids]{ _id, name, "slug": slug.current }`,
    { ids: FACULTIES.map((f) => f.id) }
  ),
  rawClient.fetch(
    `*[_type == "department"]{ _id, name, "slug": slug.current, code, faculty, "facultyRefId": facultyRef._ref } | order(name asc)`
  ),
])

const existingIds = new Set(existingFaculties.map((faculty) => faculty._id))
const missingFaculties = FACULTIES.filter((faculty) => !existingIds.has(faculty.id))

const departmentPlan = []
const unmatched = []
const alreadyLinked = []

for (const dept of departments) {
  const slug = dept.slug || slugify(dept.name)
  const byName = facilityByName.get(String(dept.faculty || '').trim().toLowerCase())
  const targetSlug =
    byName?.slug ||
    DEPARTMENT_FACULTY_BY_SLUG[slug] ||
    (dept._id.startsWith('department-') ? DEPARTMENT_FACULTY_BY_SLUG[dept._id.slice(11)] : undefined)
  const target = FACULTIES.find((faculty) => faculty.slug === targetSlug)

  if (!target) {
    unmatched.push(dept)
    continue
  }
  if (dept.facultyRefId === target.id) {
    alreadyLinked.push(dept)
    continue
  }
  departmentPlan.push({ dept, target })
}

console.log(`Sanity target: ${projectId}/${dataset}`)
console.log(`Mode: ${execute ? 'EXECUTE' : 'DRY RUN (no changes)'}`)
console.log(`Faculties to create: ${missingFaculties.length}`)
for (const faculty of missingFaculties) {
  console.log(`  + ${faculty.id} — ${faculty.name} (slug: ${faculty.slug})`)
}
console.log(`Faculties already present: ${existingFaculties.length}`)
console.log(`Departments to link: ${departmentPlan.length}`)
for (const { dept, target } of departmentPlan) {
  console.log(`  ~ ${dept._id} (${dept.name}) → ${target.id}`)
}
console.log(`Departments already linked: ${alreadyLinked.length}`)
if (unmatched.length > 0) {
  console.log(`Departments with no matching faculty (${unmatched.length}) — fix manually or update the map:`)
  for (const dept of unmatched) {
    console.log(`  ? ${dept._id} (${dept.name}) faculty="${dept.faculty || ''}"`)
  }
}

if (!execute) {
  console.log('\nNo documents were changed. Review the plan, then rerun with --execute to apply it.')
  process.exit(0)
}

let created = 0
let linked = 0
let failures = 0

for (const faculty of missingFaculties) {
  try {
    await client.createIfNotExists({
      _id: faculty.id,
      _type: 'faculty',
      name: faculty.name,
      slug: { _type: 'slug', current: faculty.slug },
      shortName: faculty.shortName,
      order: faculty.order,
      isActive: true,
    })
    created += 1
  } catch (error) {
    console.error(`Failed to create ${faculty.id}:`, error?.message || error)
    failures += 1
  }
}

for (const { dept, target } of departmentPlan) {
  try {
    const patch = client
      .patch(dept._id)
      .setIfMissing({ faculty: target.name })
      .set({ facultyRef: { _type: 'reference', _ref: target.id } })
    await patch.commit({ visibility: 'sync' })
    linked += 1
  } catch (error) {
    console.error(`Failed to link ${dept._id}:`, error?.message || error)
    failures += 1
  }
}

console.log(`\nFaculties created: ${created}`)
console.log(`Departments linked: ${linked}`)
console.log(`Failures: ${failures}`)
if (failures > 0) process.exitCode = 1
