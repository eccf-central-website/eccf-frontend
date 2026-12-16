'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertCircle, FileText, Loader2, Search, WifiOff, X } from 'lucide-react'
import type {
  VaultIndexEntry,
  VaultIndexManifest,
  VaultIndexShard,
} from '@/lib/resources/types'

const SEM_LABEL: Record<string, string> = { F: 'First', S: 'Second', B: 'Both' }

function formatCode(compact: string): string {
  const m = compact.match(/^([A-Z]+)(\d+)$/)
  return m ? `${m[1]} ${m[2]}` : compact
}

interface GroupedCourse {
  key: string
  code: string
  title: string
  faculty: string
  department: string
  level: string
  entries: VaultIndexEntry[]
  latestSession: string
}

const selectClass =
  'min-h-11 w-full rounded-2xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-800 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 sm:w-auto sm:min-w-[150px]'

export default function ResourceSearch() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [q, setQ] = useState(() => searchParams.get('q') || '')
  const [faculty, setFaculty] = useState(() => searchParams.get('faculty') || '')
  const [dept, setDept] = useState(() => searchParams.get('dept') || '')
  const [level, setLevel] = useState(() => searchParams.get('level') || '')
  const [session, setSession] = useState(() => searchParams.get('session') || '')
  const [type, setType] = useState(() => searchParams.get('type') || '')

  const [manifest, setManifest] = useState<VaultIndexManifest | null>(null)
  const [manifestError, setManifestError] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [version, setVersion] = useState(0)
  const [visibleGroups, setVisibleGroups] = useState(30)
  const [offline, setOffline] = useState(false)

  const manifestRef = useRef<VaultIndexManifest | null>(null)
  const shardsRef = useRef<Map<string, VaultIndexEntry[]>>(new Map())

  const trimmedQuery = q.trim()
  const active = Boolean(trimmedQuery || faculty || dept || level || session || type)

  // Offline awareness
  useEffect(() => {
    const update = () => setOffline(typeof navigator !== 'undefined' && !navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // Load the small manifest on mount so filter options are populated.
  useEffect(() => {
    let cancelled = false
    if (manifestRef.current) return
    fetch('/api/resources/index')
      .then(async (res) => {
        if (!res.ok) throw new Error('manifest failed')
        const data = (await res.json()) as VaultIndexManifest
        if (cancelled) return
        manifestRef.current = data
        setManifest(data)
        setManifestError(null)
      })
      .catch(() => {
        if (!cancelled) setManifestError("Couldn't load the filter options. Retry.")
      })
    return () => {
      cancelled = true
    }
  }, [retryKey])

  // Load the shard(s) needed for the current query/filters.
  useEffect(() => {
    if (!active) {
      setStatus('idle')
      setError(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(
      async () => {
        setStatus('loading')
        setError(null)
        try {
          let m = manifestRef.current
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              if (!m) {
                const res = await fetch('/api/resources/index')
                if (!res.ok) throw new Error('manifest failed')
                m = (await res.json()) as VaultIndexManifest
                manifestRef.current = m
                if (!cancelled) {
                  setManifest(m)
                  setManifestError(null)
                }
              }
              const deptFaculty = dept
                ? m.departments.find((d) => d.slug === dept)?.faculty
                : undefined
              const targetFaculty = faculty || deptFaculty
              const needAll =
                Boolean(trimmedQuery) ||
                !targetFaculty ||
                Boolean(level || session || type || (dept && !faculty))
              const slugs = needAll ? m.shards : [targetFaculty as string]
              const missing = slugs.filter((slug) => !shardsRef.current.has(slug))
              await Promise.all(
                missing.map(async (slug) => {
                  const res = await fetch(`/api/resources/index?faculty=${encodeURIComponent(slug)}`)
                  if (!res.ok) throw new Error('shard failed')
                  const shard = (await res.json()) as VaultIndexShard
                  shardsRef.current.set(slug, Array.isArray(shard.entries) ? shard.entries : [])
                })
              )
              if (!cancelled) {
                setVersion((v) => v + 1)
                setStatus('ready')
              }
              return
            } catch (loadError) {
              if (attempt === 1) throw loadError
              await new Promise((resolve) => setTimeout(resolve, 400))
            }
          }
        } catch {
          if (!cancelled) {
            setStatus('error')
            setError("Couldn't load the catalogue.")
          }
        }
      },
      trimmedQuery ? 120 : 0
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [active, trimmedQuery, faculty, dept, level, session, type, retryKey])

  // Keep dept consistent with the chosen faculty.
  useEffect(() => {
    if (!manifest || !faculty || !dept) return
    const found = manifest.departments.find((d) => d.slug === dept)
    if (found && found.faculty !== faculty) setDept('')
  }, [manifest, faculty, dept])

  // Mirror state into the query string (shareable links, back button restores).
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams()
      if (trimmedQuery) params.set('q', trimmedQuery.slice(0, 64))
      if (faculty) params.set('faculty', faculty)
      if (dept) params.set('dept', dept)
      if (level) params.set('level', level)
      if (session) params.set('session', session)
      if (type) params.set('type', type)
      const next = params.toString()
      const current = window.location.search.replace(/^\?/, '')
      if (next !== current) {
        router.replace(next ? `/resources?${next}` : '/resources', { scroll: false })
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [trimmedQuery, faculty, dept, level, session, type, router])

  useEffect(() => {
    const onPop = () => {
      const params = new URLSearchParams(window.location.search)
      setQ(params.get('q') || '')
      setFaculty(params.get('faculty') || '')
      setDept(params.get('dept') || '')
      setLevel(params.get('level') || '')
      setSession(params.get('session') || '')
      setType(params.get('type') || '')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    setVisibleGroups(30)
  }, [trimmedQuery, faculty, dept, level, session, type])

  const clearFilters = useCallback(() => {
    setQ('')
    setFaculty('')
    setDept('')
    setLevel('')
    setSession('')
    setType('')
  }, [])

  const grouped = useMemo(() => {
    // `version` intentionally re-runs this when a shard finishes loading.
    void version
    if (!active) return { groups: [] as GroupedCourse[], total: 0 }
    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean)
    const typeLabel = type
    const typeCode = manifestRef.current?.types.find((t) => t.label === typeLabel)?.code

    const entries: VaultIndexEntry[] = []
    for (const list of Array.from(shardsRef.current.values())) entries.push(...list)

    const deptFaculty = dept
      ? manifestRef.current?.departments.find((d) => d.slug === dept)?.faculty
      : undefined

    const groups = new Map<string, GroupedCourse>()
    let total = 0

    for (const entry of entries) {
      if (faculty && entry.f !== faculty) continue
      if (dept && entry.d !== dept) continue
      if (level && entry.l !== level) continue
      if (session && entry.s !== session) continue
      if (typeCode && entry.y !== typeCode) continue
      if (tokens.length > 0 && !tokens.every((token) => entry.h.includes(token))) continue
      // Guards against a shard loaded for a different faculty being reused in error.
      if (faculty && entry.f !== faculty) continue
      if (!faculty && dept && deptFaculty && entry.f !== deptFaculty) continue

      total += 1
      const key = `${entry.f}|${entry.d}|${entry.k}`
      let group = groups.get(key)
      if (!group) {
        group = {
          key,
          code: formatCode(entry.c),
          title: entry.t,
          faculty: entry.f,
          department: entry.d,
          level: entry.l,
          entries: [],
          latestSession: entry.s,
        }
        groups.set(key, group)
      }
      group.entries.push(entry)
      if (entry.s > group.latestSession) group.latestSession = entry.s
    }

    const list = Array.from(groups.values()).sort((a, b) => {
      if (a.latestSession !== b.latestSession) return a.latestSession < b.latestSession ? 1 : -1
      return a.code.localeCompare(b.code)
    })
    for (const group of list) {
      group.entries.sort((a, b) =>
        a.s === b.s ? a.m.localeCompare(b.m) : a.s < b.s ? 1 : -1
      )
    }
    return { groups: list, total }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, active, trimmedQuery, faculty, dept, level, session, type])

  const departments = useMemo(() => {
    if (!manifest) return []
    return faculty
      ? manifest.departments.filter((d) => d.faculty === faculty)
      : manifest.departments
  }, [manifest, faculty])

  const hasFilters = Boolean(q || faculty || dept || level || session || type)
  const showLoading = status === 'loading' && grouped.groups.length === 0

  return (
    <section aria-label="Search academic resources" className="w-full">
      {/* Search box */}
      <div className="relative">
        <label htmlFor="vault-search" className="sr-only">
          Search by course code or title
        </label>
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400"
          aria-hidden="true"
        />
        <input
          id="vault-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value.slice(0, 64))}
          placeholder='Search by course code or title — e.g. "CSC 301"'
          autoComplete="off"
          spellCheck={false}
          className="min-h-[52px] w-full rounded-2xl border border-stone-200 bg-white py-3 pl-12 pr-11 text-base text-stone-900 shadow-sm placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 sm:text-lg"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="sr-only" htmlFor="vault-filter-faculty">
          Filter by faculty
        </label>
        <select
          id="vault-filter-faculty"
          value={faculty}
          onChange={(e) => setFaculty(e.target.value)}
          className={selectClass}
        >
          <option value="">All faculties</option>
          {(manifest?.faculties || []).map((f) => (
            <option key={f.slug} value={f.slug}>
              {f.shortName || f.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="vault-filter-dept">
          Filter by department
        </label>
        <select
          id="vault-filter-dept"
          value={dept}
          onChange={(e) => setDept(e.target.value)}
          className={selectClass}
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={`${d.faculty}|${d.slug}`} value={d.slug}>
              {d.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="vault-filter-level">
          Filter by level
        </label>
        <select
          id="vault-filter-level"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className={selectClass}
        >
          <option value="">All levels</option>
          {(manifest?.levels || []).map((l) => (
            <option key={l} value={l}>
              {l} Level
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="vault-filter-session">
          Filter by session
        </label>
        <select
          id="vault-filter-session"
          value={session}
          onChange={(e) => setSession(e.target.value)}
          className={selectClass}
        >
          <option value="">All sessions</option>
          {(manifest?.sessions || []).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="vault-filter-type">
          Filter by resource type
        </label>
        <select
          id="vault-filter-type"
          value={type}
          onChange={(e) => setType(e.target.value)}
          className={selectClass}
        >
          <option value="">All types</option>
          {(manifest?.types || []).map((t) => (
            <option key={t.code} value={t.label}>
              {t.label}
            </option>
          ))}
        </select>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="min-h-11 rounded-2xl px-4 text-sm font-semibold text-[#0072c6] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
          >
            Clear filters
          </button>
        )}
      </div>

      {offline && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          You&apos;re offline. Downloaded files remain available.
        </div>
      )}

      <div className="mt-6" aria-live="polite" aria-atomic="true">
        {!active && (
          <p className="text-sm text-stone-500 sm:text-base">
            Search a course code or pick a filter to find past questions and course materials.
          </p>
        )}
        {active && status !== 'error' && (
          <div className="flex items-center gap-2 text-sm text-stone-600">
            {status === 'loading' && (
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            )}
            <span>
              {status === 'loading' && grouped.groups.length === 0
                ? 'Loading catalogue…'
                : `${grouped.total} ${grouped.total === 1 ? 'resource' : 'resources'} across ${
                    grouped.groups.length
                  } ${grouped.groups.length === 1 ? 'course' : 'courses'}`}
            </span>
          </div>
        )}
      </div>

      {(status === 'error' || manifestError) && (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {status === 'error' ? error : manifestError}
          </span>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setManifestError(null)
              setRetryKey((k) => k + 1)
            }}
            className="min-h-11 rounded-2xl bg-[#0077cc] px-4 text-sm font-semibold text-white hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      {showLoading && (
        <div className="mt-4 space-y-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="animate-pulse rounded-3xl border border-stone-200/70 bg-white p-5 motion-reduce:animate-none"
            >
              <div className="h-4 w-1/3 rounded bg-stone-200" />
              <div className="mt-2 h-3 w-1/2 rounded bg-stone-100" />
              <div className="mt-4 h-9 w-2/3 rounded-xl bg-stone-100" />
            </div>
          ))}
        </div>
      )}

      {active && status === 'ready' && grouped.groups.length === 0 && (
        <div className="mt-4 rounded-3xl border border-stone-200/70 bg-white p-6 text-center shadow-sm sm:p-8">
          <p className="font-serif text-xl text-stone-900">
            {trimmedQuery ? `No papers for “${trimmedQuery}” yet.` : 'No papers match these filters yet.'}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
            The vault is still being populated. You can clear your filters or ask the Academic Team
            to add it.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-11 rounded-2xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
            >
              Clear filters
            </button>
            <Link
              href="/connect?tab=contact"
              className="inline-flex min-h-11 items-center rounded-2xl bg-[#0077cc] px-5 text-sm font-semibold text-white hover:bg-[#0066b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40 focus-visible:ring-offset-2"
            >
              Request this paper
            </Link>
          </div>
        </div>
      )}

      {grouped.groups.length > 0 && (
        <ul
          className={`mt-4 space-y-4 transition-opacity ${
            status === 'loading' ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {grouped.groups.slice(0, visibleGroups).map((group) => (
            <li key={group.key}>
              <article className="rounded-3xl border border-stone-200/70 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <h3 className="font-serif text-xl leading-tight text-stone-950 sm:text-2xl">
                      <Link
                        href={`/resources/${group.faculty}/${group.department}/${group.key.split('|')[2]}`}
                        className="rounded hover:text-[#0072c6] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
                      >
                        {group.code}
                      </Link>{' '}
                      <span className="font-sans text-base font-semibold text-stone-700 sm:text-lg">
                        · {group.title}
                      </span>
                    </h3>
                    <p className="mt-1 text-[13px] text-stone-500 sm:text-sm">
                      {group.department.replace(/-/g, ' ')} · {group.faculty.replace(/-/g, ' ')}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center self-start rounded-full bg-stone-100 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-stone-700">
                    {group.level} Level
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {group.entries.map((entry) => (
                    <Link
                      key={entry.i}
                      href={`/resources/${entry.f}/${entry.d}/${entry.k}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-[13px] font-medium text-stone-800 transition-colors hover:border-[#0077cc]/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-[#0072c6]" aria-hidden="true" />
                      <span>
                        {entry.s} · {SEM_LABEL[entry.m] || entry.m} ·{' '}
                        {manifestRef.current?.types.find((t) => t.code === entry.y)?.label || entry.y}
                      </span>
                      <span className="text-stone-500">
                        · {entry.p} PDF{entry.p === 1 ? '' : 's'}
                      </span>
                    </Link>
                  ))}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      {grouped.groups.length > visibleGroups && (
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => setVisibleGroups((n) => n + 30)}
            className="min-h-11 rounded-2xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077cc]/40"
          >
            Show more courses
          </button>
        </div>
      )}
    </section>
  )
}
