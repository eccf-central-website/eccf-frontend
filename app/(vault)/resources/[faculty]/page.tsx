/**
 * /resources/[faculty] — faculty page (SDD §8.2): departments grouped with
 * counts and session coverage.
 */

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, FileText } from 'lucide-react'
import { getVaultTree, findFaculty } from '@/lib/resources/catalog'
import { departmentPath, facultyPath } from '@/lib/resources/taxonomy'
import { sessionRange } from '@/lib/resources/slug'
import { Breadcrumbs } from '@/components/resources/Breadcrumbs'

export const revalidate = 3600

interface FacultyPageProps {
  params: { faculty: string }
}

export async function generateStaticParams() {
  const tree = await getVaultTree()
  return tree.faculties.map((faculty) => ({ faculty: faculty.slug }))
}

export async function generateMetadata({ params }: FacultyPageProps): Promise<Metadata> {
  const tree = await getVaultTree()
  const faculty = findFaculty(tree, params.faculty)
  if (!faculty) return { title: 'Faculty not found' }
  const range = sessionRange(faculty.sessions)
  return {
    title: `${faculty.name} Past Questions`,
    description: `Past questions and course materials for departments in the ${faculty.name} at Edo State University, Uzairue${
      range ? `, covering ${range}` : ''
    }. Free downloads from ECCF.`,
    alternates: { canonical: facultyPath(faculty.slug) },
  }
}

export default async function FacultyPage({ params }: FacultyPageProps) {
  const tree = await getVaultTree()
  const faculty = findFaculty(tree, params.faculty)
  if (!faculty) notFound()

  const range = sessionRange(faculty.sessions)
  const departments = faculty.departments

  return (
    <div className="bg-[#fafaf9]">
      <div className="mx-auto max-w-7xl px-6 py-10 sm:px-10 sm:py-14 lg:px-16 xl:px-20 pt-20 sm:pt-24 lg:pt-28">
        <Breadcrumbs items={[{ label: faculty.shortName || faculty.name }]} />

        <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
          Faculty
        </p>
        <h1 className="mt-2 max-w-3xl font-serif text-3xl leading-tight tracking-tight text-stone-950 sm:text-4xl lg:text-5xl">
          {faculty.name}
        </h1>
        {faculty.description && (
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-stone-600">
            {faculty.description}
          </p>
        )}
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-600">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="h-4 w-4 text-stone-400" aria-hidden="true" />
            {faculty.paperCount} {faculty.paperCount === 1 ? 'paper' : 'papers'} across{' '}
            {faculty.resourceCount} {faculty.resourceCount === 1 ? 'resource' : 'resources'}
          </span>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            {range ? `Sessions: ${range}` : 'No sessions uploaded yet'}
          </span>
        </p>

        <section aria-labelledby="departments-heading" className="mt-10">
          <h2
            id="departments-heading"
            className="font-serif text-2xl tracking-tight text-stone-950 sm:text-3xl"
          >
            Departments
          </h2>

          {departments.length === 0 ? (
            <div className="mt-6 rounded-3xl border border-stone-200/70 bg-white p-8 text-center shadow-sm">
              <p className="font-serif text-xl text-stone-900">
                No departments are listed for this faculty yet.
              </p>
              <Link
                href="/resources"
                className="mt-5 inline-flex min-h-11 items-center justify-center rounded-2xl bg-[#0077cc] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
              >
                Back to search
              </Link>
            </div>
          ) : (
            <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {departments.map((department) => {
                const deptRange = sessionRange(department.sessions)
                return (
                  <li key={department.slug} className="h-full">
                    <Link
                      href={departmentPath(faculty.slug, department.slug)}
                      className="group flex h-full flex-col rounded-3xl border border-stone-200/70 bg-white p-6 shadow-sm transition-colors hover:border-[#0077cc]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-serif text-xl leading-snug text-stone-950">
                          {department.name}
                        </h3>
                        <ArrowRight
                          className="mt-1 h-5 w-5 shrink-0 text-stone-400 transition-colors group-hover:text-[#0077cc]"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="mt-2 text-sm text-stone-600">
                        {department.courses.length}{' '}
                        {department.courses.length === 1 ? 'course' : 'courses'} ·{' '}
                        {department.paperCount}{' '}
                        {department.paperCount === 1 ? 'paper' : 'papers'}
                      </p>
                      <p className="mt-auto pt-5 font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                        {deptRange ? `Sessions: ${deptRange}` : 'Awaiting first uploads'}
                      </p>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
