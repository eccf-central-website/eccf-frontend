/**
 * Dashboard navigation config — one entry per RBAC section, grouped semantically.
 *
 * Pure data, imported by the client shell components for labels and icons.
 * The server layout filters by role with canAccessSection() and passes only
 * section keys across the RSC boundary (icon components aren't serialisable).
 * hrefs come from SECTION_PATHS so they always match the page guards and the
 * intake actions' revalidatePath() calls.
 */

import {
  CalendarCheck,
  HeartHandshake,
  LayoutDashboard,
  LibraryBig,
  Mail,
  Megaphone,
  NotebookPen,
  Radio,
  Settings,
  UserPlus,
  Users,
  Shield,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { PrayingHands } from '@/components/dashboard/icons/PrayingHands'
import { SECTION_PATHS, type DashboardSection } from '@/lib/dashboard/rbac'

export interface NavItem {
  section: DashboardSection
  label: string
  href: string
  icon: LucideIcon | React.ComponentType<{ className?: string; size?: number | string }>
}

export type NavGroupId = 'today' | 'people' | 'care' | 'academic' | 'stewardship'

export interface NavGroup {
  id: NavGroupId
  label: string
  sections: readonly DashboardSection[]
}

export interface GroupedNavItems {
  id: NavGroupId
  label: string
  items: NavItem[]
}

export const NAV_ITEMS: readonly NavItem[] = [
  { section: 'overview', label: 'Overview', href: SECTION_PATHS.overview, icon: LayoutDashboard },
  { section: 'executives', label: 'Executives', href: SECTION_PATHS.executives, icon: Shield },
  { section: 'workers', label: 'Workers', href: SECTION_PATHS.workers, icon: Users },
  { section: 'firstTimers', label: 'First-Timers', href: SECTION_PATHS.firstTimers, icon: UserPlus },
  { section: 'attendance', label: 'Attendance', href: SECTION_PATHS.attendance, icon: CalendarCheck },
  { section: 'welfare', label: 'Welfare', href: SECTION_PATHS.welfare, icon: HeartHandshake },
  {
    section: 'prayerRequests',
    label: 'Prayer Requests',
    href: SECTION_PATHS.prayerRequests,
    icon: PrayingHands as unknown as LucideIcon,
  },
  { section: 'finance', label: 'Finance', href: SECTION_PATHS.finance, icon: Wallet },
  {
    section: 'announcements',
    label: 'Announcements',
    href: SECTION_PATHS.announcements,
    icon: Megaphone,
  },
  {
    section: 'meetingMinutes',
    label: 'Meeting Minutes',
    href: SECTION_PATHS.meetingMinutes,
    icon: NotebookPen,
  },
  {
    section: 'sermons',
    label: 'Sermons',
    href: SECTION_PATHS.sermons,
    icon: Radio,
  },
  {
    section: 'resources',
    label: 'Academic Vault',
    href: SECTION_PATHS.resources,
    icon: LibraryBig,
  },
  {
    section: 'emails',
    label: 'Automated Emails',
    href: SECTION_PATHS.emails,
    icon: Mail,
  },
  // Settings is a real RBAC section but is rendered as the pinned sidebar
  // footer item and the pinned All-sheet entry, never in the flat list.
  { section: 'settings', label: 'Settings', href: SECTION_PATHS.settings, icon: Settings },
]

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'today', label: 'Today', sections: ['overview'] },
  { id: 'people', label: 'People', sections: ['executives', 'workers', 'firstTimers'] },
  { id: 'care', label: 'Care & services', sections: ['attendance', 'welfare', 'prayerRequests'] },
  { id: 'academic', label: 'Academics', sections: ['resources'] },
  {
    id: 'stewardship',
    label: 'Stewardship',
    sections: ['finance', 'announcements', 'meetingMinutes', 'sermons', 'emails'],
  },
]

export function getGroupedNavItems(sections: readonly DashboardSection[]): GroupedNavItems[] {
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.sections
      .filter((section) => sections.includes(section))
      .map((section) => navItemForSection(section)),
  })).filter((group) => group.items.length > 0)
}

export function navItemForSection(section: DashboardSection): NavItem {
  return NAV_ITEMS.find((item) => item.section === section) ?? NAV_ITEMS[0]
}
