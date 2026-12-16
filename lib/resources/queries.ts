/**
 * GROQ queries for the Academic Resources Vault and dashboard vault reads.
 * Server-only: imports must stay inside server components, route handlers,
 * Server Actions and lib/resources/catalog.ts.
 */

import 'server-only'

/**
 * Single denormalised catalogue query (SDD §11.4). Because faculty,
 * department and level are denormalised onto each resource, the whole
 * published catalogue is one query with no joins per entry.
 */
export const VAULT_CATALOG_QUERY = /* groq */ `
  *[
    _type == "academicResource" &&
    status == "published" &&
    coalesce(isActive, true) == true
  ] | order(coalesce(sortKey, session + "|" + coalesce(course->code, "")) desc) {
    _id,
    _updatedAt,
    title,
    session,
    semester,
    resourceType,
    level,
    "courseSlug": course->slug.current,
    "code": course->code,
    "courseTitle": course->title,
    "departmentSlug": department->slug.current,
    "departmentName": department->name,
    "facultySlug": faculty->slug.current,
    "facultyName": faculty->name,
    "papers": papers[]{
      "id": coalesce(_key, ""),
      label,
      "url": file.asset->url,
      "bytes": coalesce(file.asset->size, bytes),
      pageCount
    }
  }
`

export const VAULT_FACULTIES_QUERY = /* groq */ `
  *[_type == "faculty" && coalesce(isActive, true) == true]
    | order(coalesce(order, 999) asc, name asc) {
      _id,
      name,
      "slug": slug.current,
      shortName,
      description,
      order
    }
`

export const VAULT_DEPARTMENTS_QUERY = /* groq */ `
  *[_type == "department" && coalesce(isActive, true) == true]
    | order(coalesce(order, 999) asc, name asc) {
      _id,
      name,
      "slug": slug.current,
      code,
      order,
      "facultyRefId": facultyRef._ref,
      faculty
    }
`

export const VAULT_COURSES_QUERY = /* groq */ `
  *[_type == "course" && coalesce(isActive, true) == true]
    | order(code asc) {
      _id,
      code,
      title,
      "slug": slug.current,
      level,
      units,
      "departmentId": department._ref
    }
`

/**
 * Dashboard library query — every resource in every status, newest first.
 * Only read after `authorize('resources:upload')` (via the dashboard page's
 * `requireSection('resources')` guard).
 */
export const DASHBOARD_RESOURCES_QUERY = /* groq */ `
  *[_type == "academicResource"] | order(coalesce(sortKey, session) desc, _createdAt desc) {
    _id,
    _createdAt,
    _updatedAt,
    title,
    session,
    semester,
    resourceType,
    level,
    "courseId": course._ref,
    "code": course->code,
    "courseTitle": course->title,
    "courseSlug": course->slug.current,
    "departmentId": department._ref,
    "departmentName": department->name,
    "departmentSlug": department->slug.current,
    "facultyId": faculty._ref,
    "facultyName": faculty->name,
    "facultySlug": faculty->slug.current,
    "uploadedById": uploadedBy._ref,
    description,
    tags,
    status,
    publishedAt,
    uploadedByName,
    reviewedByName,
    reviewedAt,
    reviewNotes,
    downloadCount,
    "papers": papers[]{
      "_key": coalesce(_key, ""),
      "url": file.asset->url,
      "bytes": coalesce(file.asset->size, bytes),
      label,
      pageCount,
      sha256,
      storageProvider,
      storageKey
    }
  }
`

/** Taxonomy tab — every course (active or not) with its department. */
export const DASHBOARD_COURSES_QUERY = /* groq */ `
  *[_type == "course"] | order(code asc) {
    _id,
    code,
    title,
    "slug": slug.current,
    level,
    units,
    "isActive": coalesce(isActive, true),
    "departmentId": department._ref,
    "departmentName": department->name,
    "departmentSlug": department->slug.current,
    "facultySlug": department->facultyRef->slug.current
  }
`

/** One resource for the dashboard editor/preview. */
export const DASHBOARD_RESOURCE_QUERY = /* groq */ `
  *[_type == "academicResource" && _id == $id][0] {
    _id,
    title,
    "status": status,
    session,
    semester,
    resourceType,
    level,
    description,
    tags,
    uploadedByName,
    "papers": papers[]{
      "_key": coalesce(_key, ""),
      "url": file.asset->url,
      "bytes": coalesce(file.asset->size, bytes),
      label,
      pageCount
    }
  }
`

/** Recent upload batches for the overview tab. */
export const DASHBOARD_UPLOAD_BATCHES_QUERY = /* groq */ `
  *[_type == "resourceUploadBatch"] | order(coalesce(createdAt, _createdAt) desc)[0...10] {
    _id,
    label,
    uploadedByName,
    fileCount,
    successCount,
    failureCount,
    createdAt,
    _createdAt
  }
`
