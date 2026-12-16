'use client'

import { useMemo, useState } from 'react'
import {
  BookOpen,
  Building2,
  FolderTree,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
} from 'lucide-react'
import { DataToolbar } from '@/components/dashboard/ui/data-toolbar'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/dashboard/ui/table'
import { StatusBadge } from '@/components/dashboard/ui/status-badge'
import { RecordSheet } from '@/components/dashboard/ui/record-sheet'
import { Button } from '@/components/dashboard/ui/button'
import { Input } from '@/components/dashboard/ui/input'
import { Label } from '@/components/dashboard/ui/label'
import { Checkbox } from '@/components/dashboard/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/dashboard/ui/card'
import { toastFromResult } from '@/lib/dashboard/toast'
import { formatCount } from '@/lib/dashboard/format'
import { createCourse, updateCourse } from '@/app/actions/resource-actions'
import type {
  DashboardCourseRecord,
  DashboardTaxonomyOptions,
} from '@/lib/resources/dashboard'
import type { DashboardResourceRecord } from '@/lib/resources/types'
import { ACADEMIC_LEVELS } from '@/lib/department-constants'

const fieldClass =
  'flex h-11 w-full rounded-[var(--radius-control)] border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'

export interface TaxonomyTabProps {
  taxonomy: DashboardTaxonomyOptions
  resources: DashboardResourceRecord[]
  onRefresh: () => void
}

type CourseSheetMode =
  | { type: 'create'; defaultDepartmentId?: string }
  | { type: 'edit'; course: DashboardCourseRecord }

export default function TaxonomyTab({
  taxonomy,
  resources,
  onRefresh,
}: TaxonomyTabProps) {
  const [q, setQ] = useState('')
  const [facultyFilter, setFacultyFilter] = useState('')
  const [onlyOrphans, setOnlyOrphans] = useState(false)
  const [sheet, setSheet] = useState<CourseSheetMode | null>(null)

  const resourceCountByCourse = useMemo(() => {
    const counts = new Map<string, number>()
    for (const resource of resources) {
      if (resource.status === 'archived') continue
      counts.set(resource.courseId, (counts.get(resource.courseId) || 0) + 1)
    }
    return counts
  }, [resources])

  const departmentSlugById = useMemo(() => {
    const map = new Map<string, string>()
    for (const department of taxonomy.departments) {
      map.set(department._id, department.slug)
    }
    return map
  }, [taxonomy.departments])

  const publicationBySlug = useMemo(() => {
    const counts = new Map<string, { published: number; papers: number }>()
    for (const resource of resources) {
      if (resource.status !== 'published') continue
      const current = counts.get(resource.departmentSlug) || { published: 0, papers: 0 }
      current.published += 1
      current.papers += resource.papers.length
      counts.set(resource.departmentSlug, current)
    }
    return counts
  }, [resources])

  const departmentStats = useMemo(() => {
    const courseCount = new Map<string, number>()
    for (const course of taxonomy.courses) {
      courseCount.set(course.departmentId, (courseCount.get(course.departmentId) || 0) + 1)
    }
    const byFaculty = new Map<string, number>()
    for (const department of taxonomy.departments) {
      byFaculty.set(
        department.facultySlug,
        (byFaculty.get(department.facultySlug) || 0) + 1
      )
    }
    return { courseCount, byFaculty }
  }, [taxonomy.courses, taxonomy.departments])

  const courseStats = useMemo(() => {
    let orphanCount = 0
    for (const course of taxonomy.courses) {
      if (!resourceCountByCourse.get(course._id)) orphanCount += 1
    }
    return { orphanCount }
  }, [taxonomy.courses, resourceCountByCourse])

  const filteredCourses = useMemo(() => {
    const query = q.trim().toLowerCase()
    return taxonomy.courses.filter((course) => {
      if (
        facultyFilter &&
        departmentSlugById.get(course.departmentId) !== facultyFilter &&
        course.facultySlug !== facultyFilter
      ) {
        return false
      }
      if (onlyOrphans && resourceCountByCourse.get(course._id)) return false
      if (!query) return true
      const haystack = [
        course.code,
        course.title,
        course.departmentName || '',
        course.level,
      ]
        .join(' ')
        .toLowerCase()
      return query.split(/\s+/).every((token) => haystack.includes(token))
    })
  }, [
    taxonomy.courses,
    q,
    facultyFilter,
    onlyOrphans,
    resourceCountByCourse,
    departmentSlugById,
  ])

  const activeFilterCount = (facultyFilter ? 1 : 0) + (onlyOrphans ? 1 : 0)

  function resetFilters() {
    setFacultyFilter('')
    setOnlyOrphans(false)
  }

  return (
    <div className="space-y-5">
      {/* Faculties */}
      <Card className="border-0">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 font-sans text-base font-semibold text-foreground">
              <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Faculties
            </CardTitle>
            <CardDescription>
              Departments and faculties are created and renamed in Sanity Studio. Courses
              below can be added and edited here.
            </CardDescription>
          </div>
          <Button
            type="button"
            className="min-h-11"
            onClick={() => setSheet({ type: 'create' })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add course
          </Button>
        </CardHeader>
        <CardContent>
          {taxonomy.faculties.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              No faculties have been created yet. Add faculties in Sanity Studio to group
              departments.
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {taxonomy.faculties.map((faculty) => {
                const deptCount = departmentStats.byFaculty.get(faculty.slug) || 0
                const facultyDepts = taxonomy.departments.filter(
                  (d) => d.facultySlug === faculty.slug
                )
                let published = 0
                let papers = 0
                for (const dept of facultyDepts) {
                  const stats = publicationBySlug.get(dept.slug)
                  if (stats) {
                    published += stats.published
                    papers += stats.papers
                  }
                }
                const active = facultyFilter === faculty.slug
                return (
                  <li key={faculty._id}>
                    <button
                      type="button"
                      onClick={() =>
                        setFacultyFilter((current) =>
                          current === faculty.slug ? '' : faculty.slug
                        )
                      }
                      aria-pressed={active}
                      className={`w-full rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                        active
                          ? 'border-primary bg-primary/5'
                          : 'border-border/60 bg-muted/10 hover:bg-muted/30'
                      }`}
                    >
                      <p className="text-sm font-semibold leading-snug text-foreground">
                        {faculty.name}
                      </p>
                      {faculty.shortName && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {faculty.shortName}
                        </p>
                      )}
                      <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <div className="inline-flex items-center gap-1.5">
                          <dt className="sr-only">Departments</dt>
                          <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
                          <dd>
                            {deptCount} {deptCount === 1 ? 'department' : 'departments'}
                          </dd>
                        </div>
                        <div className="inline-flex items-center gap-1.5">
                          <dt className="sr-only">Published papers</dt>
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <dd>
                            {formatCount(papers)} {papers === 1 ? 'paper' : 'papers'} ·{' '}
                            {formatCount(published)}{' '}
                            {published === 1 ? 'resource' : 'resources'}
                          </dd>
                        </div>
                      </dl>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Courses */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <GraduationCap className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Courses
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {taxonomy.courses.length}{' '}
              {taxonomy.courses.length === 1 ? 'course' : 'courses'}
              {courseStats.orphanCount > 0
                ? ` · ${courseStats.orphanCount} with no papers yet`
                : ''}
            </p>
          </div>
        </div>

        <DataToolbar
          searchValue={q}
          onSearchChange={setQ}
          searchLabel="Search courses"
          searchPlaceholder="Search by course code, title, level or department…"
          filters={
            <>
              <label htmlFor="taxonomy-filter-faculty" className="sr-only">
                Filter by faculty
              </label>
              <select
                id="taxonomy-filter-faculty"
                value={facultyFilter}
                onChange={(event) => setFacultyFilter(event.target.value)}
                className="h-10 max-w-[240px] rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All faculties</option>
                {taxonomy.faculties.map((faculty) => (
                  <option key={faculty._id} value={faculty.slug}>
                    {faculty.shortName || faculty.name}
                  </option>
                ))}
              </select>
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm shadow-sm">
                <Checkbox
                  checked={onlyOrphans}
                  onCheckedChange={(checked) => setOnlyOrphans(checked === true)}
                />
                No papers yet
              </label>
            </>
          }
          activeFilterCount={activeFilterCount}
          onResetFilters={resetFilters}
          meta={
            <p className="text-sm text-muted-foreground">
              Showing {filteredCourses.length} of {taxonomy.courses.length}{' '}
              {taxonomy.courses.length === 1 ? 'course' : 'courses'}
            </p>
          }
        />

        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
          {filteredCourses.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <BookOpen
                className="mx-auto h-6 w-6 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-foreground">
                {taxonomy.courses.length === 0
                  ? 'No courses have been created yet.'
                  : 'No courses match these filters.'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {taxonomy.courses.length === 0
                  ? 'Add a course to start filing past questions against it.'
                  : 'Try clearing the search or filters.'}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="border-b border-border/60 hover:bg-transparent">
                  <TableHead>Code</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Level</TableHead>
                  <TableHead>Units</TableHead>
                  <TableHead>Resources</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Edit</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCourses.map((course) => {
                  const count = resourceCountByCourse.get(course._id) || 0
                  return (
                    <TableRow
                      key={course._id}
                      className="border-b border-border/40 last:border-0"
                    >
                      <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                        {course.code}
                      </TableCell>
                      <TableCell className="max-w-[280px]">
                        <button
                          type="button"
                          onClick={() => setSheet({ type: 'edit', course })}
                          className="rounded-sm text-left text-sm text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                          {course.title}
                        </button>
                      </TableCell>
                      <TableCell className="max-w-[220px] text-sm text-muted-foreground">
                        <span className="block truncate">
                          {course.departmentName || '—'}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {course.level}L
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {course.units ?? '—'}
                      </TableCell>
                      <TableCell>
                        {count > 0 ? (
                          <span className="text-sm text-foreground">{count}</span>
                        ) : (
                          <StatusBadge variant="warning" dot>
                            No papers
                          </StatusBadge>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge variant={course.isActive ? 'success' : 'neutral'} dot>
                          {course.isActive ? 'Active' : 'Inactive'}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${course.code} ${course.title}`}
                          onClick={() => setSheet({ type: 'edit', course })}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      {sheet && (
        <CourseEditorSheet
          key={sheet.type === 'edit' ? sheet.course._id : 'create'}
          mode={sheet}
          taxonomy={taxonomy}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null)
            onRefresh()
          }}
        />
      )}
    </div>
  )
}

function CourseEditorSheet({
  mode,
  taxonomy,
  onClose,
  onSaved,
}: {
  mode: CourseSheetMode
  taxonomy: DashboardTaxonomyOptions
  onClose: () => void
  onSaved: () => void
}) {
  const editing = mode.type === 'edit' ? mode.course : null
  const [code, setCode] = useState(editing?.code || '')
  const [title, setTitle] = useState(editing?.title || '')
  const [departmentId, setDepartmentId] = useState(
    editing?.departmentId ||
      (mode.type === 'create' ? mode.defaultDepartmentId || '' : '')
  )
  const [level, setLevel] = useState(editing?.level || '100')
  const [units, setUnits] = useState(
    typeof editing?.units === 'number' ? String(editing.units) : ''
  )
  const [isActive, setIsActive] = useState(editing?.isActive ?? true)
  const [busy, setBusy] = useState(false)

  const parsedUnits = () => {
    const value = Number(units)
    return units.trim() !== '' && Number.isFinite(value) ? value : undefined
  }

  async function handleSubmit() {
    if (busy) return
    setBusy(true)

    if (editing) {
      const result = await updateCourse(editing._id, {
        code,
        title,
        level,
        units: parsedUnits(),
        isActive,
      })
      setBusy(false)
      if (toastFromResult(result, { success: `${code.trim().toUpperCase()} updated.` })) {
        onSaved()
      }
      return
    }

    const result = await createCourse({
      code,
      title,
      departmentId,
      level,
      units: parsedUnits(),
    })
    setBusy(false)
    if (
      toastFromResult(result, {
        success: (data) => `${code.trim().toUpperCase()} created.`,
      })
    ) {
      void result
      onSaved()
    }
  }

  return (
    <RecordSheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
      title={editing ? `Edit ${editing.code}` : 'Add course'}
      description={
        editing
          ? 'Update this course. Renaming the code keeps every linked paper sorted correctly.'
          : 'Create a course so past questions and materials can be filed against it.'
      }
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            className="min-h-11"
            disabled={busy}
            onClick={() => void handleSubmit()}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editing ? 'Save changes' : 'Create course'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      }
    >
      <div className="space-y-5 px-5 py-5 sm:px-6">
        <div className="space-y-1.5">
          <Label htmlFor="course-code">Course code</Label>
          <Input
            id="course-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="CSC 301"
            disabled={busy}
            maxLength={20}
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Saved in upper case, e.g. CSC 301.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="course-title">Title</Label>
          <Input
            id="course-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Data Structures and Algorithms"
            disabled={busy}
            maxLength={160}
          />
        </div>

        {editing ? (
          <div className="space-y-1.5">
            <Label>Department</Label>
            <p className="rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-2.5 text-sm text-foreground">
              {editing.departmentName || '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              A course cannot move between departments after creation. Create a new course if
              this one was filed under the wrong department.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="course-department">Department</Label>
            <select
              id="course-department"
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
              disabled={busy}
              className={fieldClass}
            >
              <option value="">Select department…</option>
              {taxonomy.departments.map((department) => (
                <option key={department._id} value={department._id}>
                  {department.name}
                  {department.code ? ` (${department.code})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="course-level">Level</Label>
            <select
              id="course-level"
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              disabled={busy}
              className={fieldClass}
            >
              {ACADEMIC_LEVELS.map((option) => (
                <option key={option} value={option}>
                  {option} Level
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="course-units">Units (optional)</Label>
            <Input
              id="course-units"
              type="number"
              inputMode="numeric"
              min={1}
              max={12}
              step={1}
              value={units}
              onChange={(event) => setUnits(event.target.value)}
              placeholder="3"
              disabled={busy}
            />
          </div>
        </div>

        {editing && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-3">
            <Checkbox
              checked={isActive}
              onCheckedChange={(checked) => setIsActive(checked === true)}
              disabled={busy}
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-medium text-foreground">
                Active course
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Inactive courses stay linked to existing papers but are hidden from new
                upload options.
              </span>
            </span>
          </label>
        )}

        <div className="rounded-xl border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
          <p className="flex items-center gap-1.5">
            <FolderTree className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Faculties and departments are managed in Sanity Studio. Ask a CSGB or Chaplain
            overseer to add or rename one.
          </p>
        </div>
      </div>
    </RecordSheet>
  )
}
