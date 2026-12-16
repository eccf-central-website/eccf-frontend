/**
 * /resources/[faculty]/[department]/[course] — course page (SDD §8.3).
 *
 * The only public surface that renders PDF download links. Shows a session ×
 * semester matrix (newest session first) with marking schemes and other
 * materials, plus JSON-LD `LearningResource` for search engines.
 */

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Download, FileText, GraduationCap } from 'lucide-react'
import { getVaultTree, findCourse } from '@/lib/resources/catalog'
import { buildPaperDownloadHref, downloadAriaLabel } from '@/lib/resources/assets'
import { formatBytes, sessionRange } from '@/lib/resources/slug'
import { coursePath, departmentPath, facultyPath } from '@/lib/resources/taxonomy'
import type { CatalogResource, ResourceSemester } from '@/lib/resources/types'
import { Breadcrumbs } from '@/components/resources/Breadcrumbs'

export const revalidate = 3600

interface CoursePageProps {
  params: { faculty: string; department: string; course: string }
}

export async function generateStaticParams() {
  const tree = await getVaultTree()
  const params: Array<{ faculty: string; department: string; course: string }> = []
  for (const faculty of tree.faculties) {
    for (const department of faculty.departments) {
      for (const course of department.courses) {
        params.push({
          faculty: faculty.slug,
          department: department.slug,
          course: course.slug,
        })
      }
    }
  }
  return params
}

export async function generateMetadata({ params }: CoursePageProps): Promise<Metadata> {
  const tree = await getVaultTree()
  const course = findCourse(tree, params.faculty, params.department, params.course)
  if (!course) return { title: 'Course not found' }
  const range = sessionRange(course.sessions)
  const title = `${course.code} Past Questions — ${course.title}`
  const description = `Download ${course.code} ${course.title} past questions and materials for ${course.level} Level, ${course.departmentName}, ${course.facultyName}.${
    range ? ` Sessions ${range}.` : ''
  } Free PDF downloads from ECCF.`
  return {
    title,
    description,
    alternates: {
      canonical: coursePath(course.facultySlug, course.departmentSlug, course.slug),
    },
    openGraph: {
      title: `${course.code} Past Questions — ${course.title}`,
      description,
      type: 'website',
      url: coursePath(course.facultySlug, course.departmentSlug, course.slug),
    },
  }
}

const COLUMNS: Array<{
  key: string
  label: string
  match: (resource: CatalogResource) => boolean
}> = [
  {
    key: 'first',
    label: 'First Semester',
    match: (r) => r.resourceType === 'Past Question' && r.semester === 'First',
  },
  {
    key: 'second',
    label: 'Second Semester',
    match: (r) => r.resourceType === 'Past Question' && r.semester === 'Second',
  },
  {
    key: 'both',
    label: 'Both Semesters',
    match: (r) => r.resourceType === 'Past Question' && r.semester === 'Both',
  },
  {
    key: 'scheme',
    label: 'Marking Scheme',
    match: (r) => r.resourceType === 'Marking Scheme',
  },
  {
    key: 'other',
    label: 'Other Materials',
    match: (r) => r.resourceType !== 'Past Question' && r.resourceType !== 'Marking Scheme',
  },
]

function Cell({
  resources,
  code,
}: {
  resources: CatalogResource[]
  code: string
}) {
  if (resources.length === 0) {
    return <span className="text-sm text-stone-400">Not available</span>
  }

  return (
    <ul className="space-y-2">
      {resources.map((resource) => (
        <li key={resource._id}>
          {resource.resourceType !== 'Past Question' && (
            <p className="mb-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-stone-500">
              {resource.resourceType}
            </p>
          )}
          <ul className="space-y-1.5">
            {resource.papers.map((paper, index) => {
              const sizeLabel = formatBytes(paper.bytes)
              const semester: ResourceSemester = resource.semester
              if (!paper.url) {
                return (
                  <li key={`${resource._id}-${paper.id || index}`}>
                    <Link
                      href="/connect?tab=contact"
                      className="inline-flex min-h-11 items-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-medium text-stone-600 transition-colors hover:border-[#0077cc]/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
                    >
                      Unavailable — report
                    </Link>
                  </li>
                )
              }
              const href = buildPaperDownloadHref({
                url: paper.url,
                code,
                session: resource.session,
                semester,
                resourceType: resource.resourceType,
                label: paper.label,
                index,
              })
              const aria = downloadAriaLabel({
                code,
                session: resource.session,
                semester,
                label: paper.label,
                sizeLabel,
              })
              return (
                <li key={`${resource._id}-${paper.id || index}`}>
                  <a
                    href={href}
                    aria-label={aria}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold text-[#0077cc] shadow-sm transition-colors hover:border-[#0077cc]/50 hover:bg-[#f4f9ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="flex flex-col text-left leading-tight">
                      <span>
                        PDF · {sizeLabel}
                        {paper.pageCount ? ` · ${paper.pageCount} pp` : ''}
                      </span>
                      {resource.papers.length > 1 && (
                        <span className="text-[11px] font-normal text-stone-500">
                          {paper.label}
                        </span>
                      )}
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ul>
  )
}

export default async function CoursePage({ params }: CoursePageProps) {
  const tree = await getVaultTree()
  const course = findCourse(tree, params.faculty, params.department, params.course)
  if (!course) notFound()

  const sessions = course.sessions.length > 0 ? course.sessions : []
  const otherCourses = (
    tree.faculties
      .find((f) => f.slug === course.facultySlug)
      ?.departments.find((d) => d.slug === course.departmentSlug)
      ?.courses || []
  ).filter((c) => c.slug !== course.slug)

  const canonicalPath = coursePath(course.facultySlug, course.departmentSlug, course.slug)
  const range = sessionRange(sessions)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LearningResource',
    name: `${course.code} Past Questions — ${course.title}`,
    description: `Past questions and course materials for ${course.code} ${course.title}, ${course.level} Level, ${course.departmentName}, ${course.facultyName}.`,
    learningResourceType: 'Exam paper',
    educationalLevel: `${course.level} Level`,
    about: { '@type': 'Course', name: course.title, courseCode: course.code },
    isAccessibleForFree: true,
    inLanguage: 'en',
    url: canonicalPath,
    provider: {
      '@type': 'Organization',
      name: 'ECCF — ESUI Christian Campus Fellowship',
      url: '/',
    },
  }

  return (
    <div className="bg-[#fafaf9]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
        }}
      />

      <div className="mx-auto max-w-7xl px-6 py-10 sm:px-10 sm:py-14 lg:px-16 xl:px-20">
        <Breadcrumbs
          items={[
            { label: course.facultyName, href: facultyPath(course.facultySlug) },
            {
              label: course.departmentName,
              href: departmentPath(course.facultySlug, course.departmentSlug),
            },
            { label: course.code },
          ]}
        />

        <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
          {course.code}
        </p>
        <h1 className="mt-2 max-w-4xl font-serif text-3xl leading-tight tracking-tight text-stone-950 sm:text-4xl lg:text-5xl">
          {course.code} — {course.title}
        </h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600 sm:text-base">
          <span className="inline-flex items-center gap-1.5">
            <GraduationCap className="h-4 w-4 text-stone-400" aria-hidden="true" />
            {course.level} Level
          </span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span>{course.departmentName}</span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span>{course.facultyName}</span>
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-500">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="h-4 w-4 text-stone-400" aria-hidden="true" />
            {course.paperCount} {course.paperCount === 1 ? 'PDF' : 'PDFs'} across{' '}
            {course.resources.length}{' '}
            {course.resources.length === 1 ? 'resource' : 'resources'}
          </span>
          {range ? (
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Sessions: {range}
            </span>
          ) : (
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              No papers uploaded yet
            </span>
          )}
        </p>

        {sessions.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-stone-200/70 bg-white p-8 text-center shadow-sm">
            <p className="font-serif text-2xl text-stone-900">
              No papers for {course.code} yet.
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
              The Academic Team is still populating this course. Request a paper and we&apos;ll
              notify the team.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/connect?tab=contact"
                className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-[#0077cc] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
              >
                Request this paper
              </Link>
              <Link
                href={`/resources?faculty=${encodeURIComponent(course.facultySlug)}&dept=${encodeURIComponent(course.departmentSlug)}`}
                className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
              >
                Search this department
              </Link>
            </div>
          </div>
        ) : (
          <section aria-labelledby="papers-heading" className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
                  Session by session
                </p>
                <h2
                  id="papers-heading"
                  className="mt-1 font-serif text-2xl tracking-tight text-stone-950 sm:text-3xl"
                >
                  Papers &amp; downloads
                </h2>
              </div>
              <p className="text-sm text-stone-500">
                Newest session first. PDFs open directly from our CDN.
              </p>
            </div>

            <div className="mt-5 overflow-x-auto rounded-3xl border border-stone-200/70 bg-white shadow-sm">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <caption className="sr-only">
                  {course.code} {course.title} past questions and materials by session and
                  semester
                </caption>
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70">
                    <th
                      scope="col"
                      className="px-4 py-3 font-mono text-[11px] font-bold uppercase tracking-wider text-stone-600 sm:px-5"
                    >
                      Session
                    </th>
                    {COLUMNS.map((column) => (
                      <th
                        key={column.key}
                        scope="col"
                        className="px-4 py-3 font-mono text-[11px] font-bold uppercase tracking-wider text-stone-600 sm:px-5"
                      >
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => {
                    const sessionResources = course.resources.filter(
                      (resource) => resource.session === session
                    )
                    return (
                      <tr
                        key={session}
                        className="border-b border-stone-100 align-top last:border-b-0"
                      >
                        <th
                          scope="row"
                          className="whitespace-nowrap px-4 py-4 font-serif text-lg text-stone-950 sm:px-5"
                        >
                          {session}
                        </th>
                        {COLUMNS.map((column) => (
                          <td key={column.key} className="px-4 py-4 sm:px-5">
                            <Cell
                              resources={sessionResources.filter(column.match)}
                              code={course.code}
                            />
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-stone-500">
              Missing a year or a marking scheme?{' '}
              <Link
                href="/connect?tab=contact"
                className="font-semibold text-[#0072c6] underline-offset-2 hover:underline"
              >
                Tell the Academic Team
              </Link>
              .
            </p>
          </section>
        )}

        {otherCourses.length > 0 && (
          <section aria-labelledby="other-courses-heading" className="mt-14">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2
                id="other-courses-heading"
                className="font-serif text-2xl tracking-tight text-stone-950 sm:text-3xl"
              >
                Other courses in {course.departmentName}
              </h2>
              <Link
                href={departmentPath(course.facultySlug, course.departmentSlug)}
                className="text-sm font-semibold text-[#0072c6] underline-offset-2 hover:underline"
              >
                View all courses
              </Link>
            </div>
            <ul className="mt-5 flex flex-wrap gap-2">
              {otherCourses.map((other) => (
                <li key={other.slug}>
                  <Link
                    href={coursePath(course.facultySlug, course.departmentSlug, other.slug)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-800 shadow-sm transition-colors hover:border-[#0077cc]/40 hover:bg-[#f4f9ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
                  >
                    <span className="font-mono text-xs font-bold text-[#0077cc]">
                      {other.code}
                    </span>
                    <span className="max-w-[260px] truncate">{other.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-12">
          <Link
            href={departmentPath(course.facultySlug, course.departmentSlug)}
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to {course.departmentName}
          </Link>
        </div>
      </div>
    </div>
  )
}
