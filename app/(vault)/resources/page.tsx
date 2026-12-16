/**
 * /resources — Academic Resources Vault hub (SDD §8.1).
 *
 * Statically generated / ISR page. Reads the cached vault tree (never Sanity
 * per request) and renders the client search island inside Suspense so
 * `useSearchParams` does not opt the route into dynamic rendering.
 */

import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ArrowRight, BookOpen, FileText, FolderOpen, GraduationCap } from 'lucide-react'
import { getVaultTree } from '@/lib/resources/catalog'
import { facultyPath } from '@/lib/resources/taxonomy'
import { sessionRange } from '@/lib/resources/slug'
import { ACADEMIC_LEVELS } from '@/lib/department-constants'
import ResourceSearch from '@/components/resources/ResourceSearch'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Past Questions & Course Materials',
  description:
    'Search past questions, marking schemes and course materials for every faculty, department and level at Edo State University, Uzairue. Free, public, sorted by session.',
  alternates: { canonical: '/resources' },
  openGraph: {
    title: 'Academic Resources Vault — ECCF',
    description:
      'Every faculty. Every level. Sorted by session. Free past questions and course materials from ECCF.',
    url: '/resources',
    type: 'website',
  },
}

function SearchFallback() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <div className="h-[52px] w-full animate-pulse rounded-2xl border border-stone-200 bg-white motion-reduce:animate-none" />
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-11 w-36 animate-pulse rounded-2xl border border-stone-200 bg-white motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  )
}

export default async function ResourcesHubPage() {
  const tree = await getVaultTree()
  const faculties = tree.faculties.filter((faculty) => faculty.departments.length > 0 || faculty.resourceCount > 0)
  const range = sessionRange(tree.sessions)
  const totalDepartments = faculties.reduce((sum, f) => sum + f.departments.length, 0)

  return (
    <div className="bg-[#fafaf9]">
      {/* Hero + search */}
      <section className="border-b border-stone-200/70 bg-gradient-to-b from-white to-[#fafaf9]">
        <div className="mx-auto max-w-7xl px-6 pb-10 pt-20 sm:px-10 sm:pb-12 sm:pt-24 lg:px-16 lg:pt-28 xl:px-20">
          <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
            Academic Resources
          </p>
          <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-[1.08] tracking-tight text-stone-950 sm:text-5xl lg:text-6xl">
            Past Questions &amp; Course Materials
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-stone-600 sm:text-lg">
            Every faculty. Every level. Sorted by session. Free to download, no sign-in needed.
          </p>

          <div className="mt-8 max-w-4xl">
            <Suspense fallback={<SearchFallback />}>
              <ResourceSearch />
            </Suspense>
          </div>

          {tree.totalPapers > 0 && (
            <dl className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <dt className="font-mono text-[11px] font-bold uppercase tracking-widest text-stone-500">
                  Papers
                </dt>
                <dd className="mt-1 font-serif text-2xl text-stone-950 sm:text-3xl">
                  {tree.totalPapers.toLocaleString('en-NG')}
                </dd>
              </div>
              <div className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <dt className="font-mono text-[11px] font-bold uppercase tracking-widest text-stone-500">
                  Faculties
                </dt>
                <dd className="mt-1 font-serif text-2xl text-stone-950 sm:text-3xl">
                  {faculties.length}
                </dd>
              </div>
              <div className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <dt className="font-mono text-[11px] font-bold uppercase tracking-widest text-stone-500">
                  Departments
                </dt>
                <dd className="mt-1 font-serif text-2xl text-stone-950 sm:text-3xl">
                  {totalDepartments}
                </dd>
              </div>
              <div className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <dt className="font-mono text-[11px] font-bold uppercase tracking-widest text-stone-500">
                  Sessions
                </dt>
                <dd className="mt-1 font-serif text-lg leading-snug text-stone-950 sm:text-xl">
                  {range || 'Coming soon'}
                </dd>
              </div>
            </dl>
          )}

          {/* Level filters */}
          <nav aria-label="Filter by level" className="mt-10 flex flex-wrap gap-2 sm:gap-3">
            <p className="font-mono text-xs font-bold uppercase tracking-widest text-stone-500 shrink-0">
              Filter by level
            </p>
            {ACADEMIC_LEVELS.map((level) => (
              <a
                key={level}
                href={`/resources?level=${level}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-800 shadow-sm transition-colors hover:border-[#0077cc]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
              >
                {level} Level
              </a>
            ))}
          </nav>
        </div>
      </section>

      {/* Faculty grid */}
      <section aria-labelledby="faculties-heading" className="mx-auto max-w-7xl px-6 py-12 sm:px-10 sm:py-16 lg:px-16 xl:px-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]">
              Browse by faculty
            </p>
            <h2
              id="faculties-heading"
              className="mt-2 font-serif text-2xl tracking-tight text-stone-950 sm:text-3xl"
            >
              Find your department
            </h2>
          </div>
          {tree.sessions.length > 0 && (
            <p className="text-sm text-stone-500">
              Coverage: {range}
            </p>
          )}
        </div>

        {tree.totalPapers === 0 && faculties.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-stone-200/70 bg-white p-8 text-center shadow-sm sm:p-12">
            <BookOpen className="mx-auto h-8 w-8 text-stone-400" aria-hidden="true" />
            <p className="mt-4 font-serif text-2xl text-stone-900">
              The vault is being populated. Check back soon.
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
              The Academic Team is uploading past questions and course materials for every
              department. If you need a specific paper now, let us know.
            </p>
            <Link
              href="/connect?tab=contact"
              className="mt-6 inline-flex min-h-11 items-center justify-center rounded-2xl bg-[#0077cc] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
            >
              Request a paper
            </Link>
          </div>
        ) : (
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {faculties.map((faculty) => {
              const facultyRange = sessionRange(faculty.sessions)
              return (
                <li key={faculty.slug} className="h-full">
                  <Link
                    href={facultyPath(faculty.slug)}
                    className="group flex h-full flex-col rounded-3xl border border-stone-200/70 bg-white p-6 shadow-sm transition-colors hover:border-[#0077cc]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2 sm:p-7"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#e8f3fd] text-[#0077cc]">
                        <GraduationCap className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <ArrowRight
                        className="h-5 w-5 shrink-0 text-stone-400 transition-colors group-hover:text-[#0077cc]"
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="mt-4 font-serif text-xl leading-snug text-stone-950 sm:text-2xl">
                      {faculty.name}
                    </h3>
                    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-600">
                      <span className="inline-flex items-center gap-1.5">
                        <FolderOpen className="h-4 w-4 text-stone-400" aria-hidden="true" />
                        {faculty.departments.length}{' '}
                        {faculty.departments.length === 1 ? 'department' : 'departments'}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="h-4 w-4 text-stone-400" aria-hidden="true" />
                        {faculty.paperCount} {faculty.paperCount === 1 ? 'paper' : 'papers'}
                      </span>
                    </p>
                    <p className="mt-auto pt-5 font-mono text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                      {facultyRange ? `Sessions: ${facultyRange}` : 'Awaiting first uploads'}
                    </p>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
