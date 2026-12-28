/**
 * AboutTeams — Fellowship Operational Teams
 *
 * Live Sanity-driven: every published `teamUnit` document is rendered in the
 * order configured in Studio. Nothing is hardcoded; adding, renaming,
 * reordering or removing a team in Studio updates this section automatically.
 */

'use client'

import { useState, useMemo } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { Users, Search, ArrowUpRight } from 'lucide-react'

export type TeamCategory = 'spiritual' | 'music_arts' | 'logistics' | 'media_academic'

export interface OperationalTeam {
  _id?: string
  name: string
  key?: string
  description: string
  imageUrl?: string
  meetingDay?: string
  meetingTime?: string
  meetingVenue?: string
  category: TeamCategory
}

interface AboutTeamsProps {
  teams?: {
    _id: string
    name: string
    key?: string
    description?: string | null
    imageUrl?: string
    meetingDay?: string | null
    meetingTime?: string | null
    meetingVenue?: string | null
    category?: string | null
  }[] | null
  headline?: string
  lead?: string
}

const TEAM_CATEGORIES: { id: 'all' | TeamCategory; label: string }[] = [
  { id: 'spiritual', label: 'Spiritual & Prayer' },
  { id: 'music_arts', label: 'Music & Creative Arts' },
  { id: 'logistics', label: 'Logistics & Care' },
  { id: 'media_academic', label: 'Media & Academics' },
]

const VALID_CATEGORIES = new Set<TeamCategory>(['spiritual', 'music_arts', 'logistics', 'media_academic'])

/**
 * Category is optional in Sanity; when an editor hasn't picked one, infer a
 * sensible bucket from the team name/key so the category filters stay useful.
 * Explicit choices made in Studio always win.
 */
function resolveCategory(team: { name: string; key?: string; category?: string | null }): TeamCategory {
  const explicit = team.category?.trim().toLowerCase() as TeamCategory | undefined
  if (explicit && VALID_CATEGORIES.has(explicit)) return explicit

  const haystack = `${team.name} ${team.key || ''}`.toLowerCase()
  if (/(drama|creative|choir|music|worship|decoration|art)/.test(haystack)) return 'music_arts'
  if (/(bible|sunday school|prayer|intercess|outreach|evangel|mission)/.test(haystack)) return 'spiritual'
  if (/(academic|colporteur|library|technical|tech|media|publicity|ict|sound)/.test(haystack)) {
    return 'media_academic'
  }
  return 'logistics'
}

export default function AboutTeams({ teams, headline, lead }: AboutTeamsProps) {
  const [activeCategory, setActiveCategory] = useState<'all' | TeamCategory>('all')
  const [searchQuery, setSearchQuery] = useState<string>('')

  const allTeams: OperationalTeam[] = useMemo(
    () =>
      (teams || [])
        .filter((team) => Boolean(team.name?.trim()))
        .map((team) => ({
          _id: team._id,
          name: team.name,
          key: team.key,
          description: team.description?.trim() || '',
          imageUrl: team.imageUrl || undefined,
          meetingDay: team.meetingDay || undefined,
          meetingTime: team.meetingTime || undefined,
          meetingVenue: team.meetingVenue || undefined,
          category: resolveCategory(team),
        })),
    [teams]
  )

  const filteredTeams = useMemo(() => {
    return allTeams.filter((team) => {
      const matchesCategory = activeCategory === 'all' || team.category === activeCategory
      const matchesSearch =
        searchQuery.trim() === '' ||
        team.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        team.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        team.category.replace('_', ' ').toLowerCase().includes(searchQuery.toLowerCase())

      return matchesCategory && matchesSearch
    })
  }, [allTeams, activeCategory, searchQuery])

  const teamCount = allTeams.length
  const categoryFilters = [
    { id: 'all' as const, label: `All Units (${teamCount})` },
    ...TEAM_CATEGORIES,
  ]

  return (
    <section id="teams" className="py-16 sm:py-24 bg-transparent relative overflow-hidden border-b border-stone-200">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 md:px-12 lg:px-16 xl:px-20">

        {/* Section Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.5 }}
          className="text-left md:text-center max-w-3xl md:mx-auto mb-10 sm:mb-16"
        >
          <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold tracking-widest text-[#0077cc] uppercase font-mono mb-3">
            <Users className="h-4 w-4 shrink-0" />
            OPERATIONAL UNITS &amp; WORKFORCE
          </span>
          <h2 className="font-serif font-black text-3xl sm:text-4xl lg:text-5xl text-slate-950 tracking-tight leading-tight">
            {headline || 'Find Your Place to Serve & Lead.'}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-slate-700 leading-relaxed font-normal">
            {lead ||
              (teamCount > 0
                ? `Every university student has a God-given gift. Discover where your passion intersects with kingdom impact across our ${teamCount} operational teams.`
                : 'Every university student has a God-given gift. Discover where your passion intersects with kingdom impact across our operational teams.')}
          </p>
        </motion.div>

        {teamCount === 0 ? (
          <div className="rounded-[24px] border border-stone-200 bg-white px-6 py-14 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#e8f3fd] text-[#0077cc]">
              <Users className="h-7 w-7 shrink-0" aria-hidden="true" />
            </div>
            <h3 className="font-serif text-2xl text-slate-950">No operational teams published yet</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
              Teams added in Sanity Studio will appear here automatically.
            </p>
          </div>
        ) : (
          <>
            {/* TPUSA-Style Filter & Search Bar */}
            <div className="mb-10 sm:mb-12 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">

              {/* Category Pills — Wrap cleanly, zero scrollbars on mobile and desktop */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {categoryFilters.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs font-semibold tracking-wide transition-all ${
                      activeCategory === cat.id
                        ? 'bg-slate-950 text-white shadow-sm font-bold'
                        : 'bg-white border border-stone-200 text-slate-600 hover:text-slate-900 hover:bg-stone-50'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Search Input */}
              <div className="relative min-w-[260px] md:max-w-xs">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search team or keyword..."
                  className="w-full pl-9 pr-4 py-2 rounded-full bg-white border border-stone-200 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0077cc]/20 focus:border-[#0077cc]"
                />
              </div>
            </div>

            {/* 3-Column Team Cards Grid */}
            <AnimatePresence mode="popLayout">
              <motion.div
                layout
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8"
              >
                {filteredTeams.map((team, idx) => (
                  <motion.div
                    layout
                    key={team._id || team.name}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.35, delay: idx * 0.03 }}
                    whileHover={{ y: -6, transition: { duration: 0.2 } }}
                    className="group flex flex-col justify-between overflow-hidden rounded-[24px] bg-white border border-stone-200 shadow-sm hover:shadow-xl transition-all"
                  >
                    <div>
                      {/* Photo with Overlay */}
                      <div className="relative h-56 sm:h-60 w-full overflow-hidden bg-slate-900 flex items-center justify-center">
                        {team.imageUrl ? (
                          <Image
                            src={team.imageUrl}
                            alt={team.name}
                            fill
                            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                            className="object-cover group-hover:scale-105 transition-transform duration-700"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2 text-slate-400">
                            <Users className="h-12 w-12 shrink-0 text-slate-300" />
                            <span className="text-sm font-semibold">{team.name}</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent pointer-events-none" />

                        {/* Bottom overlay title: Team Name only */}
                        <div className="absolute bottom-4 left-5 right-5 text-white">
                          <h3 className="font-serif font-bold text-xl sm:text-2xl text-white leading-tight">
                            {team.name}
                          </h3>
                        </div>
                      </div>

                      {/* Body & Description */}
                      <div className="p-6">
                        <p className="text-sm text-slate-700 leading-relaxed font-normal">
                          {team.description}
                        </p>
                        {(team.meetingDay || team.meetingTime || team.meetingVenue) && (
                          <div className="mt-3 pt-3 border-t border-stone-100 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                            {(team.meetingDay || team.meetingTime) && (
                              <span className="inline-flex items-center gap-1 bg-stone-100/80 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-600">
                                🕒 {[team.meetingDay, team.meetingTime].filter(Boolean).join(' at ')}
                              </span>
                            )}
                            {team.meetingVenue && (
                              <span className="inline-flex items-center gap-1 bg-stone-100/80 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-600">
                                📍 {team.meetingVenue}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Action Footer */}
                    <div className="px-6 pb-6 pt-3 flex items-center justify-end border-t border-stone-100">
                      <Link
                        href="/connect"
                        className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold uppercase tracking-wider text-[#0077cc] group-hover:text-sky-800 transition-colors"
                      >
                        <span>Get Involved</span>
                        <ArrowUpRight className="h-4 w-4 shrink-0" />
                      </Link>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            </AnimatePresence>

            {filteredTeams.length === 0 && (
              <p className="mt-8 text-center text-sm text-slate-600">
                No teams match your search or filter.
              </p>
            )}
          </>
        )}

      </div>
    </section>
  )
}
