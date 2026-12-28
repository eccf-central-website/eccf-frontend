/**
 * About Us Page — /about
 *
 * Turning Point USA (tpusa.com)-inspired comprehensive About Page.
 * Server component fetching live Sanity data (aboutPage, siteSettings, teamUnits, public leaders)
 * with robust canonical fallbacks.
 *
 * Features:
 * - High-energy Mission & Impact Hero
 * - Fellowship History & Chronological Milestones
 * - Core Values & Three Pillars
 * - Christian Student Governing Board (CSGB) & Ministry Directors ("Our Team")
 * - Fellowship Operational Units driven live from Sanity `teamUnit` documents
 * - High-impact Get-Involved CTA
 */

import { Metadata } from 'next'
import { draftMode } from 'next/headers'
import { getSanityClient, urlForImage } from '@/lib/sanity'
import PreviewBanner from '@/components/common/PreviewBanner'
import {
  ABOUT_PAGE_QUERY,
  SITE_SETTINGS_QUERY,
  TEAMS_QUERY,
  EXCOS_QUERY,
} from '@/lib/queries'
import { SiteSettingsData } from '@/components/home/HeroSection'
import AboutHero from '@/components/about/AboutHero'
import AboutHistory from '@/components/about/AboutHistory'
import AboutPillars from '@/components/about/AboutPillars'
import AboutLeadership, { ExcoMember } from '@/components/about/AboutLeadership'
import AboutTeams from '@/components/about/AboutTeams'
import AboutCTA from '@/components/about/AboutCTA'
import AboutScrollThemeWrapper from '@/components/about/AboutScrollThemeWrapper'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata: Metadata = {
  title: 'About Us | ESUI Christian Campus Fellowship: Raising Spiritual Dynamites and Academic Giants',
  description:
    'Discover the history, spiritual vision, executive leadership (CSGB), and operational teams of Edo State University Christian Campus Fellowship (ECCF).',
}

interface RawSanityTeam {
  _id: string
  name: string
  key?: string
  category?: string | null
  description: string
  meetingDay?: string
  meetingTime?: string
  meetingVenue?: string
  order?: number
  image?: unknown
  imageUrl?: string
}

interface RawSanityExco {
  _id: string
  fullName: string
  excoPosition?: string
  role?: string
  teamName?: string
  profileImage?: unknown
  profileImageUrl?: string
  bio?: string
  badgeLabel?: string
}

interface RawSanityAboutPage {
  _id?: string
  heroBadge?: string
  heroSubheading?: string
  heroHeadline?: string
  heroSubtitle?: string
  missionCreed?: string
  heroPhoto?: unknown
  heroPhotoUrl?: string
  metricOperationalTeams?: string
  metricResidenceHalls?: string
  metricWeeklyEncounters?: string
  metricStudentImpact?: string
  storyHeadline?: string
  storyLead?: string
  storyParagraphs?: string[]
  storyQuote?: string
  storyPhoto1?: unknown
  storyPhoto1Url?: string
  storyPhoto2?: unknown
  storyPhoto2Url?: string
  milestones?: {
    _key?: string
    year: string
    badge: string
    title: string
    desc: string
  }[]
  pillarsHeadline?: string
  pillarsLead?: string
  pillar1Title?: string
  pillar1Subtitle?: string
  pillar1Scripture?: string
  pillar1Desc?: string
  pillar1Points?: string[]
  pillar2Title?: string
  pillar2Subtitle?: string
  pillar2Scripture?: string
  pillar2Desc?: string
  pillar2Points?: string[]
  pillar3Title?: string
  pillar3Subtitle?: string
  pillar3Scripture?: string
  pillar3Desc?: string
  pillar3Points?: string[]
  leadershipHeadline?: string
  leadershipLead?: string
  teamsHeadline?: string
  teamsLead?: string
  ctaTag?: string
  ctaHeadline?: string
  ctaSubtitle?: string
  showHero?: boolean
  showHistory?: boolean
  showPillars?: boolean
  showLeadership?: boolean
  showTeams?: boolean
  showCta?: boolean
}

export default async function AboutPage({
  searchParams,
}: {
  searchParams?: { preview?: string }
}) {
  const isPreview = draftMode().isEnabled || searchParams?.preview === 'true'
  const client = getSanityClient(isPreview)

  // Concurrently fetch aboutPage, settings, teams, and excos from Sanity
  const [aboutData, settings, rawTeams, rawExcos] = await Promise.all([
    client.fetch<RawSanityAboutPage>(ABOUT_PAGE_QUERY).catch((err) => {
      console.error('[AboutPage] Failed to fetch aboutPage:', err)
      return null
    }),
    client.fetch<SiteSettingsData>(SITE_SETTINGS_QUERY).catch((err) => {
      console.error('[AboutPage] Failed to fetch siteSettings:', err)
      return null
    }),
    client.fetch<RawSanityTeam[]>(TEAMS_QUERY).catch((err) => {
      console.error('[AboutPage] Failed to fetch teams:', err)
      return []
    }),
    client.fetch<RawSanityExco[]>(EXCOS_QUERY).catch((err) => {
      console.error('[AboutPage] Failed to fetch excos:', err)
      return []
    }),
  ])

  // Map Sanity teams — the published teamUnit roster is the single source of truth
  const teams = (rawTeams || [])
    .filter((t) => Boolean(t?.name?.trim()))
    .map((t) => ({
      _id: t._id,
      name: t.name,
      key: t.key,
      category: t.category || null,
      description: t.description,
      imageUrl: urlForImage(t.image) || t.imageUrl,
      meetingDay: t.meetingDay,
      meetingTime: t.meetingTime,
      meetingVenue: t.meetingVenue,
    }))

  // Map Sanity excos
  const excos: ExcoMember[] = (rawExcos || []).map((e) => ({
    _id: e._id,
    fullName: e.fullName,
    excoPosition: e.excoPosition,
    role: e.role,
    teamName: e.teamName || 'Executive Council',
    profileImageUrl:
      urlForImage(e.profileImage) ||
      e.profileImageUrl,
    bio: e.bio,
    badgeLabel: e.badgeLabel,
  }))

  const heroImage =
    urlForImage(aboutData?.heroPhoto) ||
    aboutData?.heroPhotoUrl ||
    '/gallery/gallery-1.jpg'

  const storyPhoto1 =
    urlForImage(aboutData?.storyPhoto1) ||
    aboutData?.storyPhoto1Url ||
    '/gallery/gallery-2.jpg'

  const storyPhoto2 =
    urlForImage(aboutData?.storyPhoto2) ||
    aboutData?.storyPhoto2Url ||
    '/gallery/gallery-3.jpg'

  // Section visibility — unset means visible, so existing documents keep
  // rendering exactly as before until an editor explicitly unticks a section.
  const showHero = aboutData?.showHero !== false
  const showHistory = aboutData?.showHistory !== false
  const showPillars = aboutData?.showPillars !== false
  const showLeadership = aboutData?.showLeadership !== false
  const showTeams = aboutData?.showTeams !== false
  const showCta = aboutData?.showCta !== false

  return (
    <div className="relative min-h-screen w-full max-w-full bg-[#fafaf9] text-slate-900 font-sans selection:bg-[#0077cc] selection:text-white overflow-x-clip pt-16 sm:pt-20">
      {/* 1. Hero & Mission Manifesto */}
      {showHero && (
        <AboutHero
          badge={aboutData?.heroBadge}
          subheading={aboutData?.heroSubheading}
          headline={aboutData?.heroHeadline}
          subtitle={aboutData?.heroSubtitle}
          missionCreed={aboutData?.missionCreed}
          heroImage={heroImage}
          stats={{
            operationalTeams:
              aboutData?.metricOperationalTeams ||
              (teams.length > 0 ? String(teams.length) : '14'),
            residenceHalls: aboutData?.metricResidenceHalls || '8',
            weeklyEncounters:
              aboutData?.metricWeeklyEncounters ||
              settings?.statsWeeklyServices ||
              '3',
            studentImpact: aboutData?.metricStudentImpact || '100%',
            activeMembers: settings?.statsActiveMembers,
            weeklyServices: settings?.statsWeeklyServices,
            campusLegacy: settings?.statsCampusLegacy,
          }}
          visibleSections={{
            history: showHistory,
            pillars: showPillars,
            leadership: showLeadership,
            teams: showTeams,
            cta: showCta,
          }}
        />
      )}

      {/* 2. Our Story & Chronological Milestones */}
      {showHistory && (
        <AboutHistory
          headline={aboutData?.storyHeadline}
          lead={aboutData?.storyLead}
          paragraphs={aboutData?.storyParagraphs}
          quote={aboutData?.storyQuote}
          photo1={storyPhoto1}
          photo2={storyPhoto2}
          milestones={aboutData?.milestones}
        />
      )}

      {/* 3, 4, 5. Dynamic Scroll-Driven Theme Transition: Pillars -> Leadership -> Teams */}
      {(showPillars || showLeadership || showTeams) && (
        <AboutScrollThemeWrapper
          pillars={
            showPillars ? (
              <AboutPillars
                headline={aboutData?.pillarsHeadline}
                lead={aboutData?.pillarsLead}
                pillar1={{
                  title: aboutData?.pillar1Title,
                  subtitle: aboutData?.pillar1Subtitle,
                  scripture: aboutData?.pillar1Scripture,
                  desc: aboutData?.pillar1Desc,
                  points: aboutData?.pillar1Points,
                }}
                pillar2={{
                  title: aboutData?.pillar2Title,
                  subtitle: aboutData?.pillar2Subtitle,
                  scripture: aboutData?.pillar2Scripture,
                  desc: aboutData?.pillar2Desc,
                  points: aboutData?.pillar2Points,
                }}
                pillar3={{
                  title: aboutData?.pillar3Title,
                  subtitle: aboutData?.pillar3Subtitle,
                  scripture: aboutData?.pillar3Scripture,
                  desc: aboutData?.pillar3Desc,
                  points: aboutData?.pillar3Points,
                }}
              />
            ) : null
          }
          leadership={
            showLeadership ? (
              <AboutLeadership
                headline={aboutData?.leadershipHeadline}
                lead={aboutData?.leadershipLead}
                excos={excos}
              />
            ) : null
          }
          teams={
            showTeams ? (
              <AboutTeams
                headline={aboutData?.teamsHeadline}
                lead={aboutData?.teamsLead}
                teams={teams}
              />
            ) : null
          }
        />
      )}

      {/* 6. High-Impact Action CTA */}
      {showCta && (
        <AboutCTA
          tag={aboutData?.ctaTag}
          headline={aboutData?.ctaHeadline}
          subtitle={aboutData?.ctaSubtitle}
        />
      )}

      {isPreview && <PreviewBanner exitUrl="/api/exit-preview?slug=/about" />}
    </div>
  )
}
