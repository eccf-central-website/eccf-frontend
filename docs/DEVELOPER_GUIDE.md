# ECCF Frontend — Developer Code Guide

> **Audience:** developers joining or returning to this codebase. This is the technical companion to `docs/OPERATIONAL_MANUAL.md` (operations & user flows), `docs/TESTING_PLAN.md` (manual QA), `docs/operational-data-privacy.md`, and `docs/ENCRYPTION_KEY_UNIFICATION.md`.
>
> **Snapshot of record:** 21 December 2026 — Academic Resources Vault (public `/resources` + dashboard console), editable attendance and expanded service types, Settings reduced to personal preferences, Sermons desk access expanded, launch countdown gate (`eccf-frontend` `49d31dd`, `eccf-backend` `dafc23e`).

---

## 1. Monorepo Context

| Repo | Role | Where it runs |
| :--- | :--- | :--- |
| `eccf-frontend` | Next.js 14 (App Router) site, Exco dashboard, server actions, API routes | Vercel (Hobby tier) |
| `eccf-backend` | Sanity Studio v3 + schema definitions | Studio at `https://eccf-backend.sanity.studio` |

- Sanity project **`ynnot4j0`**, dataset **`production`**, access mode **private**. Anonymous API access is denied **even for published content**; every read authenticates with `SANITY_READ_TOKEN` (see `lib/sanity.ts` — `useCdn: false` everywhere, no public CDN).
- Content types (`eccf-backend/schemaTypes`): `siteSettings` (includes `sermonsPageBadge`, `sermonsPageHeadline`, `sermonsPageSubtitle`, `maintenancePages`), `serviceSchedule`, `aboutPage`, `sermonVault` (`transcriptStatus`, `transcriptSource`, `transcriptWordCount`, `transcriptUpdatedAt`, `aiThemes`), **`sermonSegment`** (2–4 min transcript chunks for Sanity Dataset Embeddings), **`aiSearchConfig`**, **`aiSearchSecret`** (draft-only AES-256-GCM encrypted key override), **`aiSearchCache`** (SHA-256 keyed anonymous response cache), `announcement`, **`meetingMinute`** (CSGB Read/Write + EXCO Read-Only when `isPostedToExcos == true`), `galleryItem`, `teamUnit`, `publicLeader`, `subscriber`, `qaChecklist`, **`department`** (University Departments / programmes — searchable picker source for registration), the operational set `worker` (now with `department`, `departmentName`, `level` fields), `attendanceLedger` (includes `staffCount`, `staffMenCount`, `staffWomenCount`), `financeLedger`, `welfareLedger`, `firstTimer`, `welfareRequest`, `prayerRequest`, the **`executiveAppointment`** reservation doc (`pending_claim` → `claimed`, `guidanceEmailSentAt` idempotency), plus **published reference tables** `hallResidence` (Halls of Residence) and `csgbRole` (CSGB offices) that intake forms and access checks read dynamically.
- Schema alignment across `dfff7fe` → `dafc23e`: `teamUnit` gained optional `meetingDay`/`meetingTime`/`meetingVenue`; `firstTimer` gained follow-up attribution (`followedUp`, `followedUpAt`, `followedBy`, `followUpNotes`); `worker` gained `welcomeEmailSent`, `profileImageUrl`, per-position `csgbRole`/`hallRef` references (`csgbTitle: csgbRole.title`, `hallName: hallRef.name`), `teamName` fallback, `submittedAt`, string audit fields (`decidedBy`, `decidedById`, `decidedByRole`), **`department`** (reference to `department` Sanity doc), **`departmentName`** (denormalised), and **`level`** (academic level 100–600); **`isExcoApproved` was added then removed from the backend schema** (the frontend still writes it on activation paths, but it is not a stored Sanity field); `attendanceLedger` entries carry a denormalised `loggedByName`; `csgbRole` documents carry `canApproveExecutives`/`isExecutiveShepherd`; `executiveAppointment` documents carry `registrationStatus`, `claimedBy`/`claimedAt`, `importedBy*`/`decidedBy*`/`decidedAt` audit strings, `invitationEmailSentAt`/`guidanceEmailSentAt` timestamps, and **`systemRole`** privilege tier (`chaplain`); `attendanceLedger` carries `staffCount`/`staffMenCount`/`staffWomenCount`; new **`department`** schema (`name`, `slug`, `code`, `faculty`, `description`, `isActive`, `order`) with seed script (`scripts/seed-departments.mjs`). Backend `ca3d8ee` restored legacy worker compatibility fields and exempted chaplains from the hall requirement.

---

## 2. Stack Snapshot (`package.json`)

| Concern | Choice |
| :--- | :--- |
| Framework | Next.js `14.2.35` (App Router), React 18, TypeScript 5, `server-only` |
| Sanity | `@sanity/client` 7 + `@sanity/image-url` (headless client only — no embed) |
| Auth | `@clerk/nextjs` 5 (Google OAuth + emailed codes; **no passwords anywhere**) |
| Email | `resend` 6, sender resolved by `lib/email/from.ts` |
| UI | Tailwind 3.4 + Radix primitives + `class-variance-authority` + `components.json` (shadcn-style kit in `components/ui`) |
| State/data viz | React Hook Form + Zod 4, TanStack Table 8, sonner (toasts), framer-motion 12 |
| Media | `sharp` (photo compression), `xlsx` (exports), `xlsx.d.ts` shim |
| Tests | Playwright `1.64` (6 specs in `tests/e2e/`) + runtime QA portal at `/qa` |

Three Tailwind configs exist: `tailwind.config.ts` (public site palette), `tailwind.dashboard.config.ts` (dashboard design tokens), `tailwind.postcss.cjs`. Know which one you're touching.

---

## 3. Directory Map

```
eccf-frontend/
├─ middleware.ts                     # Clerk guard, legacy-route redirects, x-pathname/x-preview-mode headers
├─ app/
│  ├─ (public)/                      # /, /about, /sermons, /sermons/[slug], /updates (308 redirect from /announcements),
│  │                                 # /connect, /give, /privacy, /terms, /register  (layout forces dynamic + maintenance)
│  ├─ (vault)/                       # /resources, /resources/[faculty], /[faculty]/[department], /[faculty]/[department]/[course]
│  │                                 # own layout with public chrome, ISR (revalidate 3600), no heavy overlays (ADR-004)
│  ├─ (dashboard)/
│  │  ├─ dashboard/…                 # Role-scoped Exco sections (see §7)
│  │  ├─ login/[[…rest]]/page.tsx    # Clerk <SignIn> + LoadingState gate + "Activate Login" — URL is /login
│  │  └─ sign-up/[[…rest]]/page.tsx  # Redirects to /login (public Exco sign-up disabled)
│  ├─ coming-soon/                   # pre-launch countdown screen (LAUNCH_AT gate rewrites public routes here)
│  ├─ qa/                            # /qa runtime QA portal (6 suites / 61 checks; PIN, not Clerk)
│  ├─ actions/                       # ALL server actions — the only mutation surface (§8)
│  └─ api/                           # auth, sermons/finder (AI search), resources/index + resources/upload (vault),
│                                     # preview, exit-preview, sync-sermons (cron), upload-drive (Drive bridge),
│                                     # webhooks/announcement, webhooks/sanity (vault publish)
├─ components/
│  ├─ dashboard/…                    # overview/, shell/, pwa/, states/, ui/, minutes/,
│  │                                 # executives/, workers/, attendance/, finance/, welfare/,
│  │                                 # first-timers/, prayer/, announcements/, sermons/, settings/, resources/
│  ├─ forms/                         # WorkerRegistrationForm, Welfare/FirstTimer/Prayer, TurnstileWidget
│  ├─ about/ home/ sermons/          # Sermons: SermonsFeed, AiSearchInlineCard, AiSearchFloatingModal
│  ├─ resources/                     # Public vault: Breadcrumbs, ResourceSearch, …
│  ├─ announcements/ connect/ layout/ common/ qa/
│  └─ ui/                            # shadcn-style primitives + tokens
├─ lib/
│  ├─ sanity.ts                      # the ONLY Sanity client configuration (4 clients, §6)
│  ├─ launch.ts                      # LAUNCH_AT pre-launch gate helpers (edge-safe)
│  ├─ queries.ts                     # central GROQ (SITE_SETTINGS_QUERY, SERMONS_PAGE_SETTINGS_QUERY, TEAMS_QUERY, …)
│  ├─ encryption.ts                  # AES-256-GCM fields + HMAC blind indexes (§10)
│  ├─ resources/                     # Vault: catalog.ts, queries.ts, taxonomy.ts, tree.ts, slug.ts, settings.ts,
│  │                                 # dashboard.ts, index-builder.ts, assets.ts, types.ts
│  ├─ csgb-roles.ts                  # dynamic CSGB offices from Sanity csgbRole + baseline fallback
│  ├─ halls.ts                       # dynamic Halls of Residence from Sanity hallResidence + Hall 1–8 fallback
│  ├─ departments.ts                 # dynamic University Departments from Sanity department documents + ESU Uzairue fallback
│  ├─ department-constants.ts        # static department seed list + ACADEMIC_LEVELS (100–600) + departmentSlug helper
│  ├─ executive-matching.ts          # honorific cleaning + Nigerian naming variants + tokenized name keys
│  ├─ executive-positions.ts         # signature-based position merge (no duplicate roles)
│  ├─ sermonUtils.ts                 # Spotify Open/Creators embed resolution, YouTube start+autoplay URLs, deduplicated topic filters
│  ├─ sermonSync.ts                  # Spotify/YouTube RSS ingestion + Innertube Android/iOS YouTube caption fetcher
│  ├─ sermon-ai/                     # finder.ts, provider.ts, vtt.ts, defaults.ts, rate-limit.ts, admin-data.ts
│  ├─ maintenance.ts, email/ (from.ts sender, layout.ts shared design system, executive-appointment.ts),
│  │  security/, teams.ts, image-compression.ts
│  └─ dashboard/                     # access, auth, rbac (matrix), action-result, queries, format,
│                                    # toast, dev-actions, shell.ts, attendance-constants + data/ and mock/
├─ scripts/                          # ops scripts — only tracked files; unchecked _*.mjs are gitignored
└─ tests/e2e/                        # 7 Playwright suites: attendance, dashboard-shell, executives, meeting-minutes,
                                     # mobile-smoke, sermon-ai-search, settings
└─ docs/                             # OPERATIONAL_MANUAL, this guide, TESTING_PLAN, privacy & crypto notes
```

Route-group subtlety: route groups don't affect URLs. `/login` is served by `app/(dashboard)/login/…` even though middleware **redirects `/dashboard/login` → `/login`** (and `/dashboard/sign-up` → `/sign-up`), each preserving query params; `app/not-found.tsx` soft-redirects unknown URLs to `/`.

---

## 4. Request Lifecycle

1. **`middleware.ts`** runs first for every request:
   - `clerkMiddleware` protects `/dashboard(.*)` (`auth().protect()`), skipped when `DASHBOARD_MOCK_AUTH=1` **and not production**.
   - **Pre-launch gate** (`lib/launch.ts`): while `LAUNCH_AT` is a future date, non-exempt public marketing routes are rewritten to `/coming-soon` (URL unchanged, noindex). Exempt: `/dashboard*`, `/login*`, `/sign-up*`, `/register*`, `/api/*`, `/trpc*`, `/robots.txt`, `/sitemap.xml`, and `/coming-soon` itself; Sanity preview/draft mode bypasses the gate.
   - Sets `x-pathname` on proxied headers so server components can evaluate **maintenance mode** without a client hop; sets `x-preview-mode` when `?preview=true` or preview cookies exist.
   - Legacy redirects: `/dashboard/login` → `/login` (preserving `callbackUrl`), `/sign-up` and `/dashboard/sign-up` → `/login`, `/announcements` → `/updates` (plus `/announcements/*` → `/updates/*`, permanent redirects in `next.config.mjs`).
2. **`app/(public)/layout.tsx`** (`force-dynamic`): picks `getSanityClient(preview)`; when preview/draft is active it renders the draft content with a preview banner; otherwise it checks `isUnderMaintenance(pathname, settings.maintenancePages)` (Sanity **Site Settings → Maintenance Mode**, nested routes included) and renders `PageMaintenance` (noindex) instead of the page. PWA prompts are suppressed on public pages — installs happen only inside the dashboard.
3. Pages are **server-rendered per request** (`useCdn: false`, dynamic rendering); Sanity Studio edits appear on next load without a deploy. Keep new pages consistent with this (no `force-static`). The **Academic Resources Vault is the deliberate exception**: `app/(vault)/` is its own route group (ADR-004) with `revalidate = 3600` and a cached vault tree so the public `/resources` pages are statically generated / ISR rather than force-dynamic.

---

## 5. Auth & Session Model

- **Clerk is the only identity provider.** Google OAuth and emailed verification codes; no passwords. `NEXTAUTH_*` env vars are obsolete.
- The Clerk user ↔ worker-profile bridge lives in `lib/dashboard/auth.ts` (`getDashboardSession`): resolves the worker by `clerkUserId`; falls back to matching a **Clerk-verified email** and auto-patches `clerkUserId` onto the profile. Unverified-email fallbacks are not trusted. A matching Google account works the same way, so approved executives can sign in with Google directly.
- **Only executives get a dashboard session** (Oct 26 tightening): after the bridge resolves a profile, `deriveAccess()` runs and gates on the `isExecutive` capability. A worker whose memberships are all `Pending` gets `null` from `getSession()`, and `requireSession()`/`requireSection()` redirect to `/login?denied=approval_pending` — the login page renders the "approval pending" notice. Executive feeds like the logged-in registration status still work without a dashboard session.
- **Reserved appointments claim at registration:** `commitExecutiveImport` writes unmatched leaders as `executiveAppointment` docs (`pending_claim`). On registration (`worker-registration.ts`), `claimPendingExecutiveAppointmentsForWorker()` matches by email/normalised name, appends positions via `mergeExecutivePositions`, sets `worker.isExcoApproved` (written by the frontend; not a stored Sanity field since backend `209f6b0`), and dispatches the one-time guidance email. `reconcileRegisteredExecutives()` (triggered from the import dialog) re-sweeps registered workers.
- "Activate Login" (`/login`, below the Clerk card) links an existing worker email to a fresh Clerk account.
- **Public Exco sign-up disabled:** `/sign-up` (and `/dashboard/sign-up`) permanently redirect to `/login`. Executives are onboarded directly from the backend worker/appointment pipeline — CSGB leadership records appointments in `/dashboard/executives` (manual entry or CSV import), and the worker is activated on their next sign-in.
- The session carries the derived `access` block (§6), the official working position (`excoPosition`), hall/team memberships, `department`/`departmentName`/`level` (academic details), and `profileImageUrl` for the shell avatar. The `systemRole` field on executive positions (`chaplain`) marks Chaplain privilege tier.
- **Local mock auth:** `DASHBOARD_MOCK_AUTH=1` (ignored in production) creates a mock session from the `eccf-dev-role` cookie; `DASHBOARD_DATA_SOURCE=mock|sanity` swaps data (fixtures in `lib/dashboard/mock`); `DASHBOARD_MOCK_STATE=empty|error|slow` exercises loading states — plus the `/dashboard/dev/ui-states` gallery and `DevSwitcher` in the shell.

---

## 6. RBAC (source of truth: `lib/dashboard/access.ts` + `rbac.ts`)

- Permissions derive from **approved Sanity positions/memberships — never form-typed titles**: `deriveAccess()` produces `role` (`admin | team_lead | finance | hall_rep`) + flags `isPresident`, `isVP`, `isChaplain`, `isPrayerCoordinator`, `isCSGB`, `isFinance`, `isWelfare`, `isMedia`, `isOutreachLeader`, `isUsheringTeam`, and `isExecutive` + memberships. Positions may carry **`csgbRole` references** (dynamic Sanity offices), **`hallRef` references** (Halls table), and **`systemRole`** privilege tier (e.g. `chaplain` for Presiding Pastor/Grand Patron/Patron) alongside legacy `hall`/`office` text.
- **Strict 5-member CSGB boundary:** Only the five board roles (**President**, **Vice President — Admin**, **Vice President — Evangelism**, **General Secretary**, **Prayer Coordinator**) satisfy `isCSGB`; assistant roles (`rank === 'assistant'` or office containing `Assistant`/`Asst`) are explicitly excluded from `isCSGB` and `isPrayerCoordinator` (an Assistant Prayer Coordinator is scoped to the **Prayer Team**, not board-wide CSGB privileges).
- `rbac.ts` (~530 lines) is the single matrix, and `canAccessSection()` is now **session-aware**: `workers`, `firstTimers`, `welfare`, `prayerRequests`, `sermons`, and `resources` honour the derived session, not just the role list. Notable helpers: `isPrayerTeamAdmin`, `isWelfareTeamMember` (Welfare team ⇒ CSGB ⇒ Chaplain), `canAccessSermons` (Media leaders + CSGB + Chaplain), `isVaultOverseer`/`canAccessVault` (admin/Chaplain + Academic team), `isOutreachLeader`, `isRegularTeamLeader`, `isHallScoped`, and `canDeleteWorkers`.
- Grants to know by heart:
  - `executives` — CSGB + the **Chaplain** (page guard accepts `admin`, `isPresident`, `isVP`, `isCSGB`, `isChaplain`, or `canApproveExecutives`; the mutation guard `canApproveExecutiveAppointments()` accepts `canApproveExecutives` (authoritative), `isVP`, or `isChaplain`, and the import pipeline re-verifies inside `executive-suggestion-actions.ts`).
  - `welfare` / requester-phone visibility — **Welfare & Medical team, CSGB, Chaplain** (identical set).
  - `prayerRequests` — `isPrayerTeamAdmin` only (hall reps and outreach leads are out).
  - `finance` — `admin`/`finance` **roles** plus legacy financial positions; a CSGB flag alone no longer grants it.
  - `settings` — **personal preferences for every signed-in dashboard user** (profile photo, identity details, Light/Dark theme). Privileged worker offboarding stays in the Workers directory and is gated by `canDeleteWorkers` → `canManageSettings`: `isPresident`, `isVPAdmin` (VP Admin / Brothers' Coordinator), or `canApproveExecutives` (explicit approver flag from a CSGB role; President is included through the capability fallback). General CSGB membership alone does **not** grant offboarding; the Chaplain reaches it only if they hold `canApproveExecutives`.
  - `sermons` — Media leaders, CSGB members, and the Fellowship Chaplain (`canAccessSermons()`), all with full sermon management and RSS sync; `announcements` — CSGB members; `meetingMinutes` — all EXCOs (`minutes:view`) for posted, non-archived records, with `minutes:manage` (write/drafts/organize/post/archive/delete) restricted exclusively to CSGB (`isCSGBMember`); `firstTimers` — admin/hall_rep, or outreach-leading team-lead.
  - `resources` (Academic Resources Vault console) — `canAccessVault()`: admin/CSGB and the Chaplain as overseers, plus every Academic team member; assistant rank holds the full vault permission set too (searchable by `resources:upload|review|publish|delete|taxonomy`).
- `PERMISSIONS` adds `minutes:view`, `minutes:manage`, and `workers:delete` (delegates to `canDeleteWorkers`) beside `attendance:create`, `finance:create`, `welfare:create`, `welfare:resolve`. `sermons:sync` and `sermons:manage` delegate to `canAccessSermons(session)` when a session is present (the `admin`/`team_lead` entries remain the role fallback). `requirePermission()` re-checks server-side on every action.
- `SECTION_PATHS` maps sections to routes; UI adds `ROLE_LABELS` (admin→"CSGB Executive", team_lead→"Team Leader", hall_rep→"Hall Pastor") and `getLeaderPostTitle()` resolves the office from the approved position — including `csgbRole.title` ("President", "Hall Pastor (Hall 3)", "CSGB Executive" fallback); the cockpit greeting consumes it.
- CSGB offices and Halls are **dynamic data**: `lib/csgb-roles.ts` + `lib/halls.ts` cache-read `csgbRole`/`hallResidence` documents with published fallbacks (baseline office list; Halls 1–8). Changing them in the Studio changes labels, dropdowns, filters, and capabilities without a code change.

---

## 7. Dashboard Sections (`app/(dashboard)/dashboard`)

`overview` (Executive Cockpit: date eyebrow + greeting, `AttentionQueue` fed live by `getLiveAttentionItems()` in `lib/dashboard/data/overview.ts`, 4-metric pulse strip, 4-row activity lists), `executives` (Executive Council & Leadership Roster: read, bulk CSV/XLSX import in a `RecordSheet` slide-over drawer with canonical position resolver, per-role `deleteExecutivePosition` transaction cleanup), `workers` (segmented `Directory`, `Approvals`, and `Email` tabs + `RecordSheet` profile drawer), `attendance` (headcount including Students M/F + University Staff M/F + optional First-Timers + team rosters + `RecordAttendanceSheet` reused for editing saved rows), `finance` (ledger + Month filter + `RecordSheet`), `first-timers` (status tabs + follow-up sheet/attribution), `welfare` (Welfare Hub: Purse Ledger + Care Requests `Open case` confirmation sheet), `prayer-requests` (2-signal strip + `Open` drawer), `announcements` (desktop table + broadcast confirmation), **`minutes`** (Meeting Minutes archive: folders, types, action items, CSGB drafts vs posted read-only EXCO view), `sermons` (Media leaders, CSGB members, and the Fellowship Chaplain: `Sermons`, `Transcripts`, and `AI Search` tabs with `CaptionsOff` disabled CC badge), `resources` (Academic Resources Vault console: Overview, Library, Review, Upload, and Taxonomy tabs — faculty cards, courses table with add/edit via RecordSheet, orphan detection; CSGB/Chaplain overseers + Academic team), `settings` (personal preferences: profile photo dialog, identity details, Light/Dark theme — shared `ProfilePhotoDialog` in `components/dashboard/profile/`), `dev/ui-states`.

Shell components in `components/dashboard/shell/`: `AppSidebar` (with scroll overflow fade + cue), `TopBar`, `MobileNav` (scroll overflow indicator + `ThemeToggle` + `InstallPwaButton`), `BottomNav` (4 role-prioritised tabs + `All` sheet), `UserMenu` (redesigned profile card + tactile menu items + `ThemeToggle` + `InstallPwaButton`), `DeniedToast`, and `InstallPwaButton` (`components/dashboard/pwa/`). Shared dashboard primitives live in `components/dashboard/ui/` (`PageHeader`, `KpiStrip`, `DataToolbar`, `StatusBadge`, `RecordSheet`, `ConfirmDialog`). Both `InitialPageLoader` and `LoadingState` read saved dashboard theme state cleanly (covering `/login` and `/sign-up` until Clerk mounts). PWA scope/start URL is `/dashboard`, manifest name "ECCF Exco Dashboard", with section shortcuts. Nav data lives in `shell/nav-items.ts` (sidebar order, filtered by `canAccessSection()` server-side). Public chrome uses `"Updates"` linking to `/announcements` in `Navbar.tsx` and default fallback `Footer.tsx`.

---

## 8. Server Actions (`app/actions/`)

This is the **only** mutation surface — no client-side Sanity calls exist. Every action re-resolves the session server-side before writing, validates input, and returns the `action-result.ts` contract (`lib/dashboard/action-result.ts`); caller revalidation uses `revalidatePath`.

| File | Purpose |
| :--- | :--- |
| `worker-registration.ts` | 8-step intake: `checkWorkerPhoneAndInitiateVerification` (OTP + magic-link), email-ownership OTP for first-timers, profile refresh, submission; `sendWorkerWelcomeEmail()` helper (sent once on first membership verification, gated by `worker.welcomeEmailSent`); collects **department** (Sanity `department` reference + denormalised name) and **level** (academic level 100–600) |
| `worker-actions.ts`, `worker-email-actions.ts` | Worker CRM — verification approvals, `toggleExcoApproval`, profile photo update (`updateDashboardProfilePhotoAction`), verified offboarding (`deleteApprovedWorkerAction` — **archive** rejects all positions/memberships and keeps the record; **permanent delete** requires an approved position or archived status, revokes the linked Clerk account, and writes a `workerOffboardingAudit` doc), CSV roster import (`importWorkerRosterCsvAction`) — plus workforce mail |
| `executive-suggestion-actions.ts` | Leadership spreadsheet import pipeline: `previewExecutiveSpreadsheet` (canonical `csgbRole`/`hallResidence`/`teamUnit` resolver + worker name matching) and `commitExecutiveImport` — batched writes with per-row retry, `claimed` appointments for matched workers, **reservations** (`pending_claim`) for unregistered leaders when "Include unregistered EXCOs" is on, **Chaplain direct provisioning** (verified worker + Clerk identity, immediate dashboard access, no `/register`), one-time guidance email per leader (`guidanceEmailSentAt` guard); also `claimPendingExecutiveAppointmentsForWorker` / `reconcileRegisteredExecutives`; **`createManualExecutiveAppointment`** (ad-hoc single EXCO/chaplain onboarding), **`exportExecutiveRoster`** (CSV/Excel download via a single consolidated **Export** dropdown), **`approveSuggestedExecutiveMatch`** (single-token name match review); auth = President/VP/Chaplain/admin |
| `executive-actions.ts` | `decideExecutivePosition` (approve/decline pending executive application; records approver name + `decidedByRole`), `deleteExecutivePosition` (removes a worker role + linked `executiveAppointment` placeholders in one Sanity transaction so deleted roles cannot auto-reclaim; wired into `ExecutivesClient`), `relieveExecutivePosition` (`@deprecated` wrapper delegating to `deleteExecutivePosition`), and `updateExecutiveRank` |
| `first-timer-actions.ts` | Follow-up toggle + remarks (`toggleFirstTimerFollowUpAction`), leader attribution & timestamps |
| `welfare-ledger-actions.ts` | Welfare Purse Ledger entries — record (`recordWelfareLedgerEntry`) / delete, with running balance |
| `finance-actions.ts`, `attendance-actions.ts` | Ledgers & rosters (operational drafts); attendance rows carry denormalised `loggedByName` and can be corrected through the matching update action |
| `announcement-actions.ts`, `announcement-broadcast-actions.ts` | Publishing + Resend broadcasts to subscribers |
| `meeting-minutes-actions.ts` | CSGB-only create, update, `toggleMeetingMinuteVisibility` (`isPostedToExcos`), pin, archive, action-item toggle, and delete |
| `resource-actions.ts`, `resource-bulk-actions.ts` | Academic Resources Vault: `createResourceDraft`, `updateResource`, `submitForReview`, `approveResource`, `requestChanges`, `archiveResource`, `restoreResource`, `createCourse`, `updateCourse`, `refreshVaultCache`, and `bulkCreateResources` — guarded by the `resources:*` permissions (`canAccessVault`) |
| `intake-actions.ts` | First-timer / welfare / prayer forms (Turnstile + NDPR consent) |
| `sermon-management-actions.ts`, `sermon-sync-actions.ts`, `sermon-ai-actions.ts` | Sermon CRUD (strict 22-char `open.spotify.com` episode ID parsing), RSS + YouTube Innertube caption ingestion, VTT/SRT upload, AI config, AES-256-GCM API key override (`drafts.aiSearchSecret`), and cache clear | |
| `subscriber-actions.ts`, `qa-actions.ts` | Newsletter subs; QA portal progress (PIN-hashed in `qaChecklist`) |

**Security stack on intake forms:** Cloudflare Turnstile (`lib/security/turnstile.ts` verifies tokens server-side, single-use, **fails closed in production when keys are missing**; returns true only outside production when unset) + `lib/encryption.ts` field encryption for phone/room + NDPR consent for worker intake. Worker registration presents Turnstile **once at step 1** (`components/forms/WorkerRegistrationForm.tsx`); the verified state persists across steps and the recovery path; Clerk-signed-in users skip it. First-time email verification OTP: 6 digits, 10-minute expiry, 60 s resend cooldown (≤5 attempts).

---

## 9. Email

`lib/email/from.ts` → `resolveResendFrom()`: `RESEND_FROM_EMAIL` → `EMAIL_FROM` → development fallback `onboarding@resend.dev`. A configured bare domain (`example.org`) is auto-corrected to `team@example.org` with a logged warning; the fallback only delivers to the Resend account owner, so production requires a verified Resend domain. In production, rejected sends surface the real error to the user instead of silently simulating.

All dashboard/worker mail renders through the shared design system **`lib/email/layout.ts`** (eyebrow + title + card body composition; hosted assets/links resolve `NEXT_PUBLIC_SITE_URL` → `NEXT_PUBLIC_APP_URL` → the production default). The official worker welcome email (`sendWorkerWelcomeEmail`, defined in `worker-registration.ts`) is dispatched by first membership verification in `worker-actions.ts` and is send-once via the `welcomeEmailSent` profile flag. The appointment-guidance email (`lib/email/executive-appointment.ts` → `sendExecutiveAppointmentEmail`) likewise fires once per leader — guarded by `executiveAppointment.guidanceEmailSentAt` so re-imports never duplicate it.

---

## 10. Data Layer Rules

1. **Four Sanity clients in `lib/sanity.ts` only:**
   - `sanityClient` — public pages, token-authenticated, `perspective: 'published'`.
   - `sanityPreviewClient` — draft mode/Studio preview, `perspective: 'drafts'`.
   - `sanityWriteClient` — mutations, **server actions only**.
   - `sanityPrivateClient` — dashboard/operational views with drafts visibility.
2. **Private-dataset mindset:** unauthenticated queries return nothing at all. "Publishing" still matters — public pages see only published docs, so operational records must never be published. Keep `worker`, `attendanceLedger`, `financeLedger`, `welfareLedger`, `firstTimer`, `welfareRequest`, `prayerRequest` as unpublished drafts (`createPrivateDocument`, `patchPrivateDocument`). The only deliberate exceptions are the published **reference tables** `hallResidence` and `csgbRole`, consumed by `lib/halls.ts` / `lib/csgb-roles.ts`.
3. **Encryption before storage** (`lib/encryption.ts`): `encrypt()`/`decrypt()` (AES-256-GCM, `enc:v1:` prefix) for phone & room; `createBlindIndex()`/`getCandidateBlindIndexes()` (`bidx:v1:`) for phone lookup/dedup; birthday blind indexes for the same. Verify health with `npm run check:encryption` after any key work. `ENCRYPTION_KEY`/`HMAC_PEPPER` must match local↔production; rotations go through `ENCRYPTION_LEGACY_KEYS`/`HMAC_LEGACY_PEPPERS` first.
4. **GROQ lives centrally** in `lib/queries.ts`. Notables: `SITE_SETTINGS_QUERY` carries `maintenancePages/…Eta` + `socialBanner*`; `GALLERY_QUERY` returns only `featured == true` items ordered by `displayOrder`; `TEAMS_QUERY`/`EXCOS_QUERY` omit lead fields (leaders come from `publicLeader`/positions).
5. **Photo pipeline:** client-side compression (`lib/image-compression.ts`) → Sanity upload (≤2 MB stored) → optional Drive backup via `/api/upload-drive` (HMAC-verified Apps Script bridge; files named `FullName_Teams`, `Workforce` fallback; sync failures are logged, not fatal).
6. Sermon sync: `lib/sermonSync.ts` + vercel cron `0 6 * * *` → `/api/sync-sermons` (`CRON_SECRET`), plus announcement webhook (`SANITY_WEBHOOK_SECRET`).

---

## 11. Conventions & Ground Rules

- `server-only` on every module holding tokens or secrets; **never** prefix a secret with `NEXT_PUBLIC_`.
- Mutations only in Server Actions/API routes with the write client. Components stay presentational/anemic; heavy logic lives in `lib/`.
- Design tokens over hardcoded colours (`bg-card`, `text-muted-foreground`, tone chips like `bg-success/10`). Two known hardcoded-hex offenders remain (see §13) — don't add more.
- Toasts via sonner (`lib/dashboard/toast.ts`); forbidden-section UX is the `DeniedToast` pattern, not silent hiding.
- No `TODO/FIXME` markers live in the sources (grep-verified); open work is tracked in docs (§13) — keep it that way.
- Commit style: conventional-ish prefixes, `feat|fix|docs(chore)(scope): short summary`, direct to `main`.
- **If code changes invalidate `docs/OPERATIONAL_MANUAL.md`, update the manual in the same change.**

---

## 12. Local Dev & Verification

```bash
npm install
cp .env.example .env.local      # fill tokens (see below); NEVER commit .env.local
npm run dev                     # http://localhost:3000, mock dashboard enabled by default

# Type & lint gates
npx tsc --noEmit                # full type-check (not an npm script)
npm run lint

# Ops scripts
npm run check:encryption        # zero unreadable encrypted fields required
node scripts/verify-unauthenticated.mjs   # must FAIL (private dataset rejects anon reads)
# …plus test-decryption.mjs, encrypt-existing-data.mjs,
#  migrate-operational-records-to-drafts.mjs, remove-legacy-worker-fields.mjs

# E2E
npx playwright install          # first run
npx playwright test             # tests/e2e/ → test-results/ (PLAYWRIGHT_PORT overrides the dev port)
```

Manual test suites: `/qa` (public, noindex — six suites / 61 checks, 4-digit PIN) and `docs/TESTING_PLAN.md` (updated for Clerk passwordless auth, `/login`, and AES-256-GCM + HMAC-SHA256 field encryption).

**Env essentials** (full table: `docs/OPERATIONAL_MANUAL.md` §12.1): `SANITY_READ_TOKEN` (**required for every read** — private dataset), `SANITY_WRITE_TOKEN`, `ENCRYPTION_KEY` + `HMAC_PEPPER`, Clerk keys (note `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/register`), `RESEND_API_KEY` + `RESEND_FROM_EMAIL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`, `CRON_SECRET`, `SANITY_WEBHOOK_SECRET`, `GOOGLE_APPS_SCRIPT_WEBHOOK_URL` + `…_SECRET`, sermon RSS URLs.
Secret-handling and operational data privacy guidance lives in `docs/operational-data-privacy.md` (referenced by `.env.example`).

---

## 13. Modernization Wave & Current Baseline

**Landed in the Oct 29 – Dec 21 waves (after `8cef8e9` → `49d31dd`, backend `8cd342f` → `dafc23e`):**

- **Academic Resources Vault (`d3e46c0` → `7538588`, `501d694`, `d4ac5e5`, `24b0c96`):** New public `/resources` vault (faculty → department → course) in its own `(vault)` route group with ISR (`revalidate = 3600`) and a cached vault tree; `/dashboard/resources` console with Overview, Library, Review, Upload, and Taxonomy tabs (faculty cards, courses table, add/edit course `RecordSheet`, orphan detection); `resource-actions.ts`/`resource-bulk-actions.ts`; `lib/resources/` catalog, queries, taxonomy, tree, settings, index-builder; faculty migration script (`scripts/migrate-faculty.mjs`); assistant Academic team members get full vault access (assistant rank is not a reduced tier); navbar/footer/Launcher/sitemap links.
- **Launch countdown gate (`49d31dd`):** `LAUNCH_AT` rewrites non-exempt public marketing routes to `/coming-soon` (live countdown, noindex); dashboard/auth/registration/API/metadata stay available and preview mode bypasses (`lib/launch.ts`, `components/common/ComingSoon.tsx`, `LaunchCountdown.tsx`).
- **Attendance expansion (`973cc03`, `8901956`, `5b2afc9`):** Recorded attendance is editable in place (`updateGeneralHeadcountAction`, `updateTeamAttendanceAction` reuse `RecordAttendanceSheet` pre-filled, preserving `loggedBy` and the same scoping); general service types renamed to **Worship Service**, **Word Service**, **Wonder Service**, **Academic Challenge**, **Special Programme**; the demographic breakdown starts expanded for a fresh recording; `attendance.spec.ts` covers both edit flows (`PLAYWRIGHT_PORT` supported).
- **Settings simplified & Sermons access expanded (`8a2fe37`):** Settings is now a personal-preferences page for every signed-in user (profile photo via the shared `ProfilePhotoDialog`, identity details, Light/Dark theme) — the worker CSV import, offboarding, and directory sync moved out (offboarding lives in the Workers directory). The Sermons desk opens to Media leaders, CSGB members, and the Fellowship Chaplain (`canAccessSermons`), with matching server-action guards and Sync gating.
- **Sermon transcription hardening (`32eb844`, `d3dd62f`, `d30a67c`, `27a15dc`, `f2d783b`, `0e40d7e`, `c434523`, `96796da`, `babeca8`):** Podcast audio transcription when YouTube captions fail (Gemini model support, bounded caption fetch with auto-continue), ADTS chunk extraction for M4A, smaller audio chunks with fed durations for faster progress, OAuth captions path + proxy-based fetch, and failed re-fetches keep existing transcripts.
- **Backend schema alignment (`8cd342f` → `dafc23e`):** Committed `executiveAppointment` schema fields (`registrationStatus`, `claimedBy`/`claimedAt`, `importedBy*`/`decidedBy*`/`decidedAt` string audit fields, `invitationEmailSentAt`, `guidanceEmailSentAt`), `worker` updates (position `submittedAt`/`teamName`, string `decidedBy*` audit fields; **`isExcoApproved` was added then removed — the frontend still writes it but it is not a stored Sanity field**), `meetingMinute`, `attendanceLedger` staff fields (`staffCount`, `staffMenCount`, `staffWomenCount`), `sermonVault` transcript/AI metadata + `sermonSegment` + `aiSearchConfig`/`aiSearchSecret`/`aiSearchCache`, and `siteSettings` **Sermons Page** hero copy (`sermonsPageBadge`, `sermonsPageHeadline`, `sermonsPageSubtitle`). Backend `209f6b0` removed deprecated `mediaUrl`, `heroPhoto`, and `isExcoApproved` fields. **Backend `804345a` added `systemRole` privilege tier field** (`chaplain`) to executive positions and appointments. **Backend `4083233` added the `department` schema** (`name`, `slug`, `code`, `faculty`, `description`, `isActive`, `order`) plus `department`/`departmentName`/`level` fields on `worker`, with seed script (`scripts/seed-departments.mjs`). Backend `ca3d8ee` restored legacy worker compatibility fields and exempted chaplains from the hall requirement; `dafc23e` moved the Studio preview base URL to `eccffamily.org`.
- **Department & Level registration fields (`cdcf5d5`, `6042eba`):** Worker registration now collects **Department / Programme** (searchable Sanity-backed combobox from `department` documents, ESU Uzairue fallback) and **Academic Level** (100–600). `lib/departments.ts` + `lib/department-constants.ts` (`getDepartmentOptions()`, `ACADEMIC_LEVELS`, `departmentSlug()`). Screen-reader label added to the department combobox.
- **Executive role deletion & matching (`8e5fd8a`, `fd3c561`, `d8461e3`, `7930af9`, `5e2ffd6`):** Replaced the old Relieve workflow with `deleteExecutivePosition` (`relieveExecutivePosition` kept as `@deprecated`), added Nigerian naming-order appointment matching + `RecordSheet` import drawer (`c95ea4c`), and enforced the strictly 5-member CSGB boundary (`Assistant Prayer Coordinator` routed to Prayer Team). `50f01db` preserves specific CSV/manual role titles under Chaplain system privilege; `approvedCsgbOffice` takes priority in the session greeting.
- **Chaplain direct provisioning & Hall Pastor RBAC (`ed8d09e`, `c5491bc`):** Chaplain rows in CSV import and manual entry are detected by name/office and provisioned directly as verified worker records with Clerk identity — immediate dashboard access, no `/register` registration. Manual entry adds a **"Chaplain (Direct Provision)"** role category with designation field (Patron, Grand Pastor, Presiding Pastor, etc.); rank is hidden for chaplains (always Lead). Hall Pastor positions (`kind: 'hall'`) are strictly isolated to hall-level dashboard access and do not confer CSGB authority.
- **Manual executive entry & roster export (`77764a8`, `d04a117`):** `createManualExecutiveAppointment` for ad-hoc single EXCO/chaplain onboarding; `exportExecutiveRoster` to download all leaders as CSV or Excel via a single consolidated **Export** dropdown; `approveSuggestedExecutiveMatch` for CSGB review of single-token name matches; exact/2+ token matches auto-claim, single tokens need CSGB confirmation.
- **Offboarding with archive/delete policies (`d19344d`):** `deleteApprovedWorkerAction` supports **archive** (rejects all positions/memberships, keeps the record) and **permanent delete** (requires approved position or archived status; revokes the linked Clerk account via `deleteClerkUser`; writes a `workerOffboardingAudit` Sanity doc). All offboarding revalidates dashboard, workers, executives, and settings surfaces.
- **Auth hardening (`eb9ae86`, `a097d3c`):** Public Exco sign-up disabled — `/sign-up` (and `/dashboard/sign-up`) permanently redirect to `/login`; executives are onboarded only via `/dashboard/executives`. Login/sign-up unified under a borderless `/register`-inspired Clerk design; Clerk clipping eliminated; `LoadingState` covers Clerk mount.
- **Dashboard UX, Staff Attendance & Loader Polish (`540cb18`, `22075d0`, `25e8d95`, `3a9de59`, `fae343a`):** Added University Staff & optional First-Timers breakdown to Attendance, redesigned `UserMenu`, added overflow scroll cues in `AppSidebar`/`MobileNav`, covered Clerk `/login`/`/sign-up` mounts with `LoadingState`, and supported dynamic dark-theme intro loading.
- **Sermon AI Message Search, Transcript Indexing & Media Playback (`cd9ebcb` → current):** Added semantic + keyword transcript search (`/api/sermons/finder`, `/sermons/[slug]?t=...&autoplay=1`), YouTube Innertube Android/iOS caption ingestion (`srv1`/`vtt`/`srv3`), disabled `CaptionsOff` CC icon badge for unavailable captions, Spotify for Creators embed resolution (`creators.spotify.com/pod/profile/<show>/embed/episodes/<slug>`), case-insensitive paginated sermon topic pills (max 5 tags + `All` per page), Studio-editable `/sermons` hero copy, moved public announcements to **`/updates`** (`/updates/preview`) with permanent `308` redirects from `/announcements`, and renamed homepage navigation links to **Updates**. Backend `f0045d8` migrated Studio announcement preview and maintenance paths to `/updates`.

**Low-priority compatibility exports retained:**
- `app/actions/executive-actions.ts` retains `relieveExecutivePosition` (`@deprecated` wrapper delegating to `deleteExecutivePosition`) and `updateExecutiveRank` for backward compatibility.

---

*Prepared against the code as committed; where this guide and the code disagree, the code wins — then update this file with the same change.*
