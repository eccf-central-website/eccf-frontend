/**
 * /resources/[faculty]/[department] — department page (SDD §8.2): level chips
 * with counts, courses grouped by level, and session coverage.
 */

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, FileText } from 'lucide-react'
import { getVaultTree, findDepartment } from '@/lib/resources/catalog'
import { coursePath, departmentPath, facultyPath } from '@/lib/resources/taxonomy'
import { sessionRange } from '@/lib/resources/slug'
import { Breadcrumbs } from '@/components/resources/Breadcrumbs'

export const revalidate = 3600

interface DepartmentPageProps {
  params: { faculty: string; department: string }
}

export async function generateStaticParams() {
  const tree = await getVaultTree()
  const params: Array<{ faculty: string; department: string }> = []
  for (const faculty of tree.faculties) {
    for (const department of faculty.departments) {
      params.push({ faculty: faculty.slug, department: department.slug })
    }
  }
  return params
}

export async function generateMetadata({ params }: DepartmentPageProps): Promise<Metadata> {
  const tree = await getVaultTree()
  const department = findDepartment(tree, params.faculty, params.department)
  if (!department) return { title: 'Department not found' }
  const range = sessionRange(department.sessions)
  return {
    title: `${department.name} Past Questions`,
    description: `Past questions and course materials for ${department.name}, ${department.facultyName}, at Edo State University, Uzairue${
      range ? ` — sessions ${range}` : ''
    }. Free downloads from ECCF.`,
    alternates: { canonical: departmentPath(department.facultySlug, department.slug) },
  }
}

export default async function DepartmentPage({ params }: DepartmentPageProps) {
  const tree = await getVaultTree()
  const department = findDepartment(tree, params.faculty, params.department)
  if (!department) notFound()

  const range = sessionRange(department.sessions)
  const levels = Object.keys(department.levelCounts).sort()
  const coursesByLevel = new Map<string, typeof department.courses>()
  for (const course of department.courses) {
    const list = coursesByLevel.get(course.level) || []
    list.push(course)
    coursesByLevel.set(course.level, list)
  }
  const groupedLevels = Array.from(coursesByLevel.keys()).sort()

  return (
    <div className="bg-[#fafaf9]">
      <div className="mx-auto max-w-7xl px-6 py-10 sm:px-10 sm:py-14 lg:px-16 xl:px-20 pt-20 sm:pt-24 lg:pt-28">
        <Breadcrumbs
          items={[
            {
              label: department.facultyName,
              href: facultyPath(department.facultySlug),
            },
            { label: department.name },
          ]}
        />

        <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
          Department
        </p>
        <h1 className="mt-2 max-w-3xl font-serif text-3xl leading-tight tracking-tight text-stone-950 sm:text-4xl lg:text-5xl">
          {department.name}
        </h1>
        <p className="mt-2 text-sm text-stone-500 sm:text-base">
          {department.facultyName}
          {department.code ? ` · ${department.code}` : ''}
        </p>
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-600">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="h-4 w-4 text-stone-400" aria-hidden="true" />
            {department.paperCount} {department.paperCount === 1 ? 'paper' : 'papers'} across{' '}
            {department.courses.length}{' '}
            {department.courses.length === 1 ? 'course' : 'courses'}
          </span>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            {range ? `Sessions: ${range}` : 'No sessions uploaded yet'}
          </span>
        </p>

        {levels.length > 0 && (
          <nav aria-label="Filter by level" className="mt-6 flex flex-wrap gap-2">
            {levels.map((level) => (
              <a
                key={level}
                href={`#level-${level}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-800 shadow-sm transition-colors hover:border-[#0077cc]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
              >
                {level} Level
                <span className="font-mono text-xs font-bold text-[#0077cc]">
                  ({department.levelCounts[level]})
                </span>
              </a>
            ))}
          </nav>
        )}

        {groupedLevels.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-stone-200/70 bg-white p-8 text-center shadow-sm">
            <p className="font-serif text-xl text-stone-900">
              No courses have been added to {department.name} yet.
            </p>
            <Link
              href={`/resources?faculty=${encodeURIComponent(department.facultySlug)}&dept=${encodeURIComponent(department.slug)}`}
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-2xl bg-[#0077cc] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
            >
              Search the vault
            </Link>
          </div>
        ) : (
          <div className="mt-8 space-y-10">
            {groupedLevels.map((level) => {
              const courses = coursesByLevel.get(level) || []
              return (
                <section key={level} id={`level-${level}`} aria-labelledby={`level-heading-${level}`}>
                  <h2
                    id={`level-heading-${level}`}
                    className="font-serif text-2xl tracking-tight text-stone-950"
                  >
                    {level} Level
                  </h2>
                  <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {courses.map((course) => {
                      const courseRange = sessionRange(course.sessions)
                      return (
                        <li key={course.slug} className="h-full">
                          <Link
                            href={coursePath(
                              department.facultySlug,
                              department.slug,
                              course.slug
                            )}
                            className="flex h-full flex-col rounded-3xl border border-stone-200/70 bg-white p-5 shadow-sm transition-colors hover:border-[#0077cc]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2 sm:p-6"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[#e8f3fd] px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0077cc]">
                                {course.code}
                              </span>
                              {course.units ? (
                                <span className="font-mono text-[11px] font-semibold text-stone-500">
                                  {course.units} units
                                </span>
                              ) : null}
                            </div>
                            <h3 className="mt-2 font-serif text-lg leading-snug text-stone-950">
                              {course.title}
                            </h3>
                            <p className="mt-2 text-sm text-stone-600">
                              {course.resources.length}{' '}
                              {course.resources.length === 1 ? 'resource' : 'resources'} ·{' '}
                              {course.paperCount} {course.paperCount === 1 ? 'PDF' : 'PDFs'}
                            </p>
                            <p className="mt-auto pt-4 font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                              {courseRange || 'No papers yet'}
                            </p>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </div>
        )}

        <div className="mt-12">
          <Link
            href={facultyPath(department.facultySlug)}
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to {department.facultyName}
          </Link>
        </div>
      </div>
    </div>
  )
}
