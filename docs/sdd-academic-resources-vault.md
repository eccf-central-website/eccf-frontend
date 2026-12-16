# SDD — Academic Resources Vault

**System:** ECCF Academic Resources Vault (past questions, course outlines, handouts)
**Status:** Design proposal for review · **Version:** 1.0 · **Date:** 9 December 2026
**Scope:** `eccf-frontend` (Next.js 14.2.35) · `eccf-backend` (Sanity Studio 6.20.0)
**Owner:** Academic Team Leader · **Maintainers:** Academic Team Leader, Academic Assistant
**Reviewers:** CSGB Executive (President / General Secretary), Fellowship Chaplain, Media Team Lead
**Classification:** Public content · no personal data processed

> This is a **Software Design Document**, not an implementation. No application code is changed by this document. Every file path below was read during the audit and is cited so the implementer can start without re-discovery.

---

## Contents

| § | Section | § | Section |
|---|---|---|---|
| 1 | [Executive summary](#1-executive-summary) | 10 | [Admin vault: roles, flows, bulk upload](#10-admin-vault-roles-flows-and-bulk-upload) |
| 2 | [Problem, goals, success measures](#2-problem-statement-goals-and-success-measures) | 11 | [Caching and the 5,000-concurrent budget](#11-caching-and-the-5000-concurrent-budget) |
| 3 | [As-is audit: what blocks this today](#3-as-is-audit-what-blocks-this-today) | 12 | [Security and abuse resistance](#12-security-and-abuse-resistance) |
| 4 | [Decisions (ADR-001 … ADR-009)](#4-architecture-decisions) | 13 | [Accessibility, SEO, analytics](#13-accessibility-seo-and-analytics) |
| 5 | [Target architecture](#5-target-architecture) | 14 | [Observability and operations](#14-observability-and-operations) |
| 6 | [Data model](#6-data-model) | 15 | [Test and acceptance strategy](#15-test-and-acceptance-strategy) |
| 7 | [Public information architecture](#7-public-information-architecture) | 16 | [Delivery plan](#16-delivery-plan) |
| 8 | [Public experience specification](#8-public-experience-specification) | 17 | [Risk register](#17-risk-register) |
| 9 | [Download and delivery path](#9-download-and-delivery-path) | 18 | [Open decisions](#18-open-decisions-for-sign-off) |

---

## 1. Executive summary

The fellowship needs a public library of university past questions, organised by **faculty → department → level → session (year) → course**, reachable from a `Resources` link at the bottom of the site, and fast enough to survive a whole campus arriving at once — 5,000 students during exam week.

The instinct that "Sanity storage might not be enough" turns out to be **wrong in a useful way**. Storage is not the constraint: the entire corpus (≈4,000 papers, ~10 GB) uses roughly a tenth of the 100 GB included on the non-profit Growth plan, and Sanity serves file assets from Google's global CDN with content-hashed, immutable URLs cached up to 5 TB per object. A 3 MB PDF pulled by 5,000 students simultaneously is *15 GB of bandwidth*, not a scalability event. It costs about **$4.50** in overage.

The real obstacles are three, and none of them is storage:

| # | Obstacle | Evidence | Consequence if ignored |
|---|---|---|---|
| **O1** | Every public page renders dynamically and queries Sanity on **every request** | `app/(public)/layout.tsx:25-26` sets `force-dynamic` + `revalidate = 0`; `lib/sanity.ts:31` sets `useCdn: false` | A catalogue page would issue 10,000–40,000 authenticated API calls per exam-week burst. The 250k/month uncached API quota dies in an afternoon, and the site blocks. |
| **O2** | There is **no file/PDF pipeline anywhere** — uploads are images only, capped at 2 MB | `app/api/upload-drive/route.ts:7-8`; zero `type: 'file'` fields across 26 schemas | "Just add a schema" does not work. The upload leg, the 4.5 MB Vercel body ceiling, PDF sanitisation and the download contract all have to be designed. |
| **O3** | No **Academic Team Leader** role or `resources` section exists in RBAC | `lib/dashboard/rbac.ts:18-30, 50-57` | The dashboard tab cannot be permissioned with the current matrix. Naively granting Studio access instead would expose private finance ledgers, welfare requests and worker PII to a non-CSGB officer. |

The design therefore does three things:

1. **Materialises the catalogue** — the browse experience is a statically generated, CDN-served surface plus a prebuilt JSON index. Visitors never touch the Sanity Content Lake. Sanity is queried only at build time and when an editor publishes.
2. **Delivers bytes from `cdn.sanity.io` directly to the browser** — links are minted at render time, Vercel functions never proxy a PDF, and immutable cache headers do the heavy lifting.
3. **Extends the existing dashboard** — a new `resources` section in the RBAC matrix, backed by academic-team predicates and a review queue, reusing the `minutes/` editor and `workers/` table patterns verbatim.

### The one-line architecture

> **Sanity is the filing cabinet and the CDN. Next.js is the catalogue card index. Neither is in the download path.**

### What this buys

| Metric | Target | How |
|---|---|---|
| Catalogue TTFB (p95, global) | ≤ 200 ms | Static/ISR HTML at Vercel's edge |
| Sanity API calls per student visit | **0** | Prebuilt index + ISR |
| PDF download path | Browser → `cdn.sanity.io` | Direct link; no function in the path |
| Recoverable capacity | 5,000+ concurrent downloads | Google CDN; bandwidth-metered, not concurrency-metered |
| Publishes reflected on site | ≤ 60 s | Sanity webhook → `revalidateTag('resources')` |
| Marginal cost at 60k downloads/mo | **$0** | Inside included 100 GB |

---

## 2. Problem statement, goals and success measures

### 2.1 Problem statement

Students currently obtain past questions through ad-hoc WhatsApp forwards, senior colleagues and physical photocopies. There is no canonical, searchable, permanently available source, and no accountable custodian. The Academic Team already promises "study materials" and "past question vaults" in public copy (`components/about/AboutPillars.tsx:61`, `components/about/AboutTeams.tsx:133-139`) without any system behind it.

### 2.2 Goals

| ID | Goal | Measure |
|---|---|---|
| **G1** | Any published paper is findable in ≤ 3 interactions from `/resources` | Usability test: 9/10 students locate a named course's paper unaided |
| **G2** | Browse survives 5,000 concurrent users with no degradation | Load test at 5× expected peak; p95 TTFB ≤ 300 ms; 0 × 5xx |
| **G3** | Zero Sanity reads attributable to anonymous visitors | Sanity usage dashboard shows API requests flat during a traffic spike |
| **G4** | The Academic Team can ingest a department's papers in one sitting | 50-file batch uploaded, tagged and submitted in ≤ 15 minutes |
| **G5** | Nothing reaches the public catalogue without human approval | Review queue gate; audit fields on every published document |
| **G6** | The vault is accessible and indexable | WCAG 2.2 AA; every faculty/department/course page in `sitemap.xml` |
| **G7** | Marginal cost stays inside the Growth plan for year one | ≤ 100 GB bandwidth/month, ≤ 25k documents |

### 2.3 Non-goals (explicitly out of scope)

- **Student accounts, personalisation, bookmarks, download history.** The vault is anonymous. Adding identity would require a new auth tier and privacy surface for zero retrieval benefit.
- **Full-text search inside PDFs (OCR).** Phase 3 candidate; needs a text-extraction pipeline and an external index.
- **Uploading by students or external contributors.** Two named custodians only, with CSGB oversight.
- **Replacing the Colporteur/Library Team's physical lending.** The vault complements it.
- **Timetables, results, GPA calculators, lecture notes per lecturer.** Different domains with different freshness and ownership.
- **A migration off Sanity.** Deliberately deferred; §4 ADR-002 documents the trigger that would force it.

### 2.4 Constraints inherited from the existing system

| Constraint | Source | Design response |
|---|---|---|
| Dataset `production` is **private**; all reads carry a robot token | `scripts/manage-dataset.mjs:13,27`; `lib/sanity.ts:26-35` | Catalogue is read only at build/revalidate, server-side. |
| `useCdn: false` on all four clients | `lib/sanity.ts:31,46,66,81` | New fifth client `sanityCatalogClient` with `useCdn: true` for published catalogue reads. |
| Public layout forces dynamic rendering | `app/(public)/layout.tsx:25-26` | Vault gets its own route group with its own layout (ADR-004). |
| Vercel function request body ≤ 4.5 MB | Vercel platform limit; Server Action default 1 MB | Upload contract caps at 4 MB + compression, with a Worker escape hatch (ADR-006). |
| `footerNavColumns` is capped at two columns | `components/layout/Footer.tsx:47-50,90`; `siteSettings` schema | Resources joins the **Explore** column as a fifth link, not a third column. |
| Roles are only `admin \| team_lead \| finance \| hall_rep` | `types/index.ts:22` | Add a section + predicates, **not** a new `WorkerRole` (ADR-005). |

---

## 3. As-is audit: what blocks this today

Ten findings from the codebase that the design must answer. Each is cited so it can be verified.

### F1 — Every public page is dynamic and token-queries Sanity per request

```ts
// app/(public)/layout.tsx:25-26
export const dynamic = 'force-dynamic'
export const revalidate = 0
```

Route-segment config cascades to every child segment. The layout itself runs two queries per request (`SITE_SETTINGS_QUERY`, `PUBLIC_AI_SEARCH_CONFIG_QUERY`, `app/(public)/layout.tsx:42-53`), and `/` adds six more (`app/(public)/page.tsx:54-76`). `useCdn: false` (`lib/sanity.ts:31`) means those hit `*.api.sanity.io` — the **250k/month uncached bucket**, not the 1M CDN bucket.

At 5,000 concurrent visitors this is 10,000–40,000 API requests in a burst. Sanity's own guidance names this exact anti-pattern as the most common cause of request spikes.

### F2 — No ISR, no data cache, no tag invalidation anywhere

Repo-wide: zero `revalidateTag`, zero `unstable_cache`, zero `fetch(..., { next: { tags } })`. The only non-zero `revalidate` is the web manifest (`app/manifest.webmanifest/route.ts:4`). There are 143 `revalidatePath` calls, but with `force-dynamic` there is no Full Route Cache to invalidate — they mostly clear the client router cache.

**Consequence:** the vault cannot simply inherit the public layout; it would inherit the same pathology.

### F3 — No file/PDF pipeline exists

- Zero `type: 'file'` fields across all 26 schemas in `eccf-backend/schemaTypes/`.
- `app/api/upload-drive/route.ts` accepts images only and rejects anything else.
- No route sets `Content-Disposition`, supports `Range`, or streams bytes.

### F4 — `cdn.sanity.io` file assets are public even on a private dataset

From Sanity's documentation, confirmed during this review:

> *"Assets stored in a dataset are public on the asset CDN, even when the dataset is private … Anyone who has the URL can still fetch the file."*
> *"Assets are cached indefinitely. The asset URL includes a SHA-1 hash of the asset contents … Responses for all other file types … can be cached up to 5 TB."*

This is decisive and **positive**: it means a PDF link works for an anonymous student, with no token, no proxy, and no signed URL. It also means the link is unrevocable and unauthenticated — acceptable for public past questions, unacceptable for anything confidential.

### F5 — No `resources` section, and "Academic Team Leader" is not a role

`DashboardSection` (`lib/dashboard/rbac.ts:18-30`) has 12 members; none is resources. `WorkerRole` (`types/index.ts:22`) has four members. The only academic hooks in the system are:

- the string `'Academic Team'` in a fallback list (`lib/dashboard/attendance-constants.ts:22`),
- `worker.positions[].rank: 'lead' | 'assistant'` (`schemaTypes/worker.ts:259-272`),
- marketing copy in `components/about/AboutTeams.tsx:133`.

The established pattern for team-scoped authority is a `teamKey` predicate, e.g. `isMediaLeader` (`lib/dashboard/rbac.ts:352-376`).

### F6 — Studio membership means full-dataset read

`sanity.config.ts:19-25` strips the publish action for `aiSearchSecret` only. There is no field-level or document-level ACL, and no roles plugin. Granting the Academic Team Leader a Studio seat would give them read access to `financeLedger`, `welfareRequest`, `prayerRequest`, `attendanceLedger` and worker PII (encrypted phone/room fields still render in Studio to someone with the encryption config).

**Therefore the management UI must be a dashboard section, not Studio.** The Studio remains for schema-level emergency edits by CSGB.

### F7 — Upload ceiling

Vercel Functions cap request bodies at **4.5 MB**; Next.js Server Actions default to **1 MB** (`experimental.serverActions.bodySizeLimit`). Your chosen corpus includes 5 MB files. A naive `formData()` upload will fail intermittently and silently for the largest, most valuable scans.

### F8 — Middleware does not exclude `.pdf`

```ts
// middleware.ts:96-107
'/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)'
```

Any same-origin `.pdf` would invoke Clerk middleware on every request. The vault avoids this by serving from `cdn.sanity.io`, but `pdf` should be added to the exclusion list anyway.

### F9 — The document taxonomy is incomplete

`department` has `faculty` as a **plain string**, not a reference (`schemaTypes/department.ts:41-47`). There is no `faculty` document, no `course` document, and `level` is a hard-coded string enum (`schemaTypes/worker.ts:405-420`). The seeded list has 36 programmes across 5 faculty strings (`scripts/seed-departments.mjs:43-89`).

A vault organised "by faculty" needs that string promoted to a document, or filters will drift the moment someone types "Faculty of Applied Science" instead of "Faculty of Applied Sciences".

### F10 — Preview has no secret (adjacent risk)

`app/api/preview/route.ts:13-21` enables Draft Mode with no token check, and `middleware.ts:68-75` sets a `preview` cookie from `?preview=true`. Because `(public)/layout.tsx:35-42` then selects the **drafts** client, any visitor can force the server to render unpublished content. The vault is public so this is not a vault leak, but the same code path would expose any future gated content. Recommended fix is in §12.3.

---

## 4. Architecture decisions

Nine decisions, in the ADR format used elsewhere in this repo. Each states the alternatives actually considered.

### ADR-001 — Public catalogue is statically generated, not server-rendered

- **Context:** O1. 5,000 concurrent users vs a 250k/month uncached API quota.
- **Options:**
  1. Keep dynamic rendering, raise Sanity quota — expensive, still slow, still coupled to Sanity uptime.
  2. ISR with tag invalidation — catalogue regenerates on publish, served from edge.
  3. Materialise to an external database (Postgres/Redis) — extra vendor, extra sync.
- **Decision:** **(2)**, plus a prebuilt JSON search index (§11).
- **Consequences:** freshness becomes eventual (≤ 60 s). Requires a webhook and a new route group. No new vendor. Zero anonymous Sanity reads.
- **Revisit if:** the catalogue exceeds ~50,000 items, at which point index sharding across `generateStaticParams` becomes unwieldy.

### ADR-002 — PDFs live in Sanity file assets; delivery is direct from `cdn.sanity.io`

- **Context:** The team is on the non-profit Growth plan and asked, reasonably, whether Sanity storage suffices.
- **What the numbers say:**

| Resource | Growth allowance | Corpus (design case) | Headroom |
|---|---:|---:|---|
| Asset storage | 100 GB | ~10 GB (4,000 × 2.5 MB) | 10× |
| Documents | 25,000 | ~7,000 (3,000 resources + 4,000 file assets) | ~3.5× |
| Bandwidth | 100 GB/mo | 50–140 GB/mo | 0.7×–1.4× |
| API CDN requests | 1M/mo | ~0 (catalogue is static) | ∞ |
| API requests | 250k/mo | ~0 (build + webhook only) | ∞ |

- **Options:**

  | Option | Build cost | Marginal cost | Verdict |
  |---|---|---|---|
  | **Sanity file assets, direct CDN link** | ~0.5 dev-day | $0 within 100 GB, then $0.30/GB | **Chosen** |
  | Cloudflare R2 + custom domain | ~2–3 dev-days + new account, new credentials, new upload path | ~$0.02/GB stored, $0 egress | Deferred |
  | Vercel Blob | ~1 dev-day | $0.15/GB transfer after 10 GB | Rejected — worse than Sanity at this volume |
  | Proxy through a Next.js route | ~1 dev-day | $0.15/GB Vercel bandwidth + function time | **Rejected outright** — 4.5 MB response cap and pure waste |

- **Decision:** **(1) Sanity file assets**, served by direct link. Because the asset CDN caches non-image files up to 5 TB and the URL contains a content hash, it is genuinely immutable and safe to cache in the browser for a year.
- **Hard rule that follows:** *no PDF byte ever passes through a Vercel function.* The download button is an `<a href>` to `cdn.sanity.io`. A redirect route is permitted only if a stable short URL is ever needed, and it must 302, never stream.
- **Cost model (2.5 MB average, incl. ~8 GB of image/API traffic):**

  | Downloads/month | PDF GB | Total GB | Overage | Bill |
  |---:|---:|---:|---:|---:|
  | 10,000 | 25 | 33 | 0 | **$0.00** |
  | 30,000 | 75 | 83 | 0 | **$0.00** |
  | 60,000 | 150 | 158 | 58 | **$17.40** |
  | 120,000 | 300 | 308 | 208 | **$62.40** |
  | 300,000 | 750 | 758 | 658 | **$197.40** |
  | 1,000,000 | 2,500 | 2,508 | 2,408 | **$722.40** |

- **Migration trigger — migrate to R2 when *any* of these fires:**
  1. Bandwidth overage exceeds **$60/month for three consecutive months** (≈120k downloads/mo). R2's zero egress then saves more than the migration costs, with ~4-month payback.
  2. Per-file access control is ever required (Sanity dataset assets cannot be made private; signed URLs are Media Library-only).
  3. Document count exceeds **20,000** (80% of quota).
  4. The corpus exceeds **80 GB**.

  The data model below stores `storageProvider` and `storageKey` on each file, so a migration is `UPDATE` + rebuild, not a redesign.

### ADR-003 — One document per paper set, not per file

- **Context:** 25k document quota; each `sanity.fileAsset` is itself a document.
- **Decision:** `academicResource` represents a **course + level + session + type** set (e.g. "CSC 301 · 300 Level · 2023/2024 · Past Questions") and holds a `papers[]` array of 1–n files (First semester, Second semester, resit, marking scheme).
- **Consequence:** 4,000 files collapse to roughly 2,500–3,000 documents, saving ~1,500 doc slots and producing a much better UI (one row per exam sitting, not per file).
- **Consequence:** download counts aggregate per set; per-file popularity needs a sub-counter.

### ADR-004 — The vault is its own route group, outside `(public)`

- **Context:** F1. Inheriting `force-dynamic` would reproduce the pathology.
- **Decision:** `app/(vault)/layout.tsx` with `export const revalidate = 3600` and **no** `force-dynamic`. It renders its own header/footer (reusing `components/layout/Navbar.tsx` and `Footer.tsx`) and **does not** mount `TheLauncher`, `AiSearchFloatingModal`, `NavigationProgressBar`, `ScrollToTop` or `InitialPageLoader`.
- **Consequence:** first-load JS drops from ~546 KB to an estimated ~300 KB by shedding framer-motion and the 400 ms splash — which matters most on the cheap Android devices and congested campus networks that will actually use this.
- **Consequence:** the maintenance switch is not inherited. See ADR-009.

### ADR-005 — Authorisation is a section + predicates, not a new role

- **Context:** F5. `WorkerRole` is referenced by `ROLES`, `ROLE_LABELS`, `SECTION_ACCESS`, every `PERMISSIONS` array and the Sanity `worker` schema. Adding a fifth role means touching four files' invariants plus data.
- **Decision:** add `'resources'` to `DashboardSection`, keep `SECTION_ACCESS.resources = ['admin']`, and add explicit branches in `canAccessSection` / `hasPermission` driven by two new predicates:

  ```ts
  isAcademicTeamMember(session)   // lead OR assistant, approved academic position
  isVaultOverseer(session)        // admin | chaplain
  ```

  This mirrors `isMediaLeader` (`lib/dashboard/rbac.ts:352-376`) exactly, which is the codebase's proven idiom.
- **Consequence:** no schema migration, no `WorkerRole` churn, no change to session derivation.
- **Acceptance detail:** an *assistant* must be able to log in at all. `lib/dashboard/auth.ts:228-230` hard-returns `null` when `!access.isExecutive`, and `deriveAccess` excludes assistants from `isCSGB`. **Verify with a fixture that an approved `rank: 'assistant'` academic position yields `isExecutive: true`.** If it does not, that is a pre-existing bug to fix before building, not something the vault should paper over.

### ADR-006 — Uploads cap at 4 MB; a Worker proxy is the documented escape hatch

- **Context:** F7. Vercel cannot accept a 5 MB body, and Sanity offers no presigned/browser upload flow.
- **Options:**

  | Option | Works? | Cost | Notes |
  |---|---|---|---|
  | Browser → Server Action (`formData`) | ≤ 4.5 MB only | 0 | Default 1 MB must be raised; hard platform ceiling |
  | Browser → route handler (streamed) | ≤ 4.5 MB only | 0 | Same ceiling |
  | Client-side chunking → route → temp store → concat | Yes | +1 vendor | Complex, two-phase, fragile |
  | **Cloudflare Worker upload proxy** holding the write token | Yes, ≤ 100 MB | ~1.5 dev-days, $0 tier | Isolates the token, streams to Sanity, sets the ceiling |
  | Sanity "upload from URL" (`/assets/files/.../from-url`, 50 MiB) | Yes | needs a temp public URL | Reintroduces a second storage vendor |

- **Decision:** **Phase 1 accepts ≤ 4 MB per file** and shows an explicit, actionable error above that ("This file is 5.2 MB. Compress it below 4 MB, or ask the Academic Lead to upload it from Studio."). A client-side Ghostscript-WASM compression attempt runs first and succeeds on most scanned papers.
- **Decision:** **Phase 2 (optional) adds the Worker proxy** if more than 5% of real uploads are rejected. The interface is designed for it now: `lib/resources/upload-client.ts` chooses a transport by `file.size`, so swapping the transport is a one-function change.
- **Rejected:** chunking. It needs durable intermediate storage, which means a new vendor anyway, with worse failure modes.

### ADR-007 — Downloads are permanent public links

- **Context:** F4 + the "freely retrieved" requirement.
- **Decision:** the download control is `<a href="https://cdn.sanity.io/files/{project}/{dataset}/{hash}.pdf" download>`. No auth, no expiry, no signed URL, no download route.
- **Consequences:** links are shareable in WhatsApp — desirable. Links are also unrevocable; removing a paper from the catalogue requires deleting the asset (Sanity blocks deletion while referenced, so unpublish first). Bookmarks keep working after unpublish until the CDN cache expires — acceptable and documented.
- **Mitigation:** `rel="noopener noreferrer"` and a `Referrer-Policy: strict-origin-when-cross-origin` on the vault layout limits referrer leakage. `?dl=<readable-filename>.pdf` is appended so the saved file is named `CSC301_2023-2024_First-Semester.pdf` instead of a hash.

### ADR-008 — Search is a prebuilt JSON index, not a live query

- **Context:** "Speedy retrieval", 5,000 concurrent, and the repo's only precedent is client-side filtering of a fully-fetched array (`components/sermons/SermonsFeed.tsx:247-262`).
- **Decision:** build a compact index at revalidation time and serve it as an immutable, edge-cached JSON endpoint, sharded per faculty.
- **Size math:** 3,000 resources × ~180 bytes = ~540 KB raw, ~85 KB gzipped total; per-faculty shard ~20–30 KB. A manifest (~2 KB) lists shards and counts.
- **Rejected:** Algolia/Typesense/Meilisearch — a new vendor, a sync pipeline and a monthly bill for a corpus that fits in a phone's L2 cache. Revisit above ~50,000 items or when PDF full-text search becomes a requirement.

### ADR-009 — The vault is always available, even during maintenance windows

- **Context:** `(public)/layout.tsx` evaluates a content-managed maintenance switch per request via the `x-pathname` header set in `middleware.ts:26`. That is incompatible with static rendering.
- **Decision:** `/resources` is **not** subject to the maintenance switch, and is excluded from `siteSettings.maintenancePages[]` by documentation and a Studio field description.
- **Rationale:** past questions are needed *during* exams; taking them down when a Sunday service page is being fixed is the wrong failure mode. The vault is read-only public content with no forms and no PII.
- **Fallback if the team disagrees:** store a `vaultMaintenance` boolean in `siteSettings` and revalidate a `/api/site-flags` JSON every 60 s; the vault layout reads it with `unstable_cache`. Cost: one extra indirection and up to 60 s of stale flag. Documented but not built in Phase 1.

---

## 5. Target architecture

### 5.1 Container view

```mermaid
flowchart LR
  subgraph Browser["Student browser"]
    B1["/resources page<br/>static HTML"]
    B2["Index JSON<br/>sharded by faculty"]
    B3["PDF download"]
  end

  subgraph Edge["Vercel edge network"]
    E1["ISR HTML<br/>s-maxage + SWR"]
    E2["/api/resources/index<br/>edge-cached JSON"]
  end

  subgraph App["Next.js server (eccf-frontend)"]
    A1["RSC build / revalidate<br/>GROQ catalog query"]
    A2["/api/webhooks/sanity<br/>revalidateTag"]
    A3["Dashboard: /dashboard/resources<br/>Server Actions"]
    A4["/api/resources/upload<br/>≤ 4MB → Sanity assets"]
  end

  subgraph Sanity["Sanity Content Lake + Asset CDN"]
    S1["academicResource<br/>faculty / course<br/>metadata docs"]
    S2["File assets<br/>cdn.sanity.io/files/..."]
  end

  subgraph Admin["Academic Lead / Assistant"]
    D1["Dashboard upload<br/>+ review queue"]
  end

  B1 --> E1
  B2 --> E2
  B3 -->|direct, no function| S2
  E1 -.->|cache fill on revalidate| A1
  E2 -.->|cache fill on revalidate| A1
  A1 -->|GROQ, useCdn:true| S1
  A2 -->|invalidate| E1
  A2 -->|invalidate| E2
  A1 -->|publish webhook| A2
  A4 -->|assets.upload file| S2
  A4 -->|create doc| S1
  D1 --> A3
  A3 --> A4
```

### 5.2 Request paths

| Path | Frequency | Sanity touched? | Vercel function? |
|---|---|---|---|
| Student opens `/resources` | Every visit | **No** — ISR HTML | No |
| Student types in search | Per keystroke | No — local index | No |
| Student downloads a paper | Per download | No — CDN only | No |
| Editor publishes a resource | Per publish | Yes — 1 write | Yes — webhook |
| Catalogue revalidation | ≤ 24×/day | Yes — 1 query | Yes |
| Assistant uploads 30 files | Per batch | 30 asset writes + 30 doc writes | Yes — 30 short requests |

This is the whole performance argument: **the number of Sanity-dependent requests now scales with the number of publishes, not the number of students.**

### 5.3 Deployment view

No new infrastructure in Phase 1. Everything runs on the existing Vercel project (`prj_u2HDt3C1T1IvuUaxVpNyQdygh2Ak`) against the existing Sanity project (`ynnot4j0`). Phase 2 optionally adds one Cloudflare Worker for large uploads and, only if ADR-002's trigger fires, an R2 bucket.

### 5.4 New and changed files

Legend: **N** new · **M** modified · **A** amended schema.

```
eccf-backend/
  schemaTypes/faculty.ts                       N   faculty document
  schemaTypes/course.ts                        N   course document
  schemaTypes/academicResource.ts              N   past-question set
  schemaTypes/resourceUploadBatch.ts           N   bulk-upload audit
  schemaTypes/department.ts                    M   add facultyRef
  schemaTypes/index.ts                         M   register 4 types
  structure.ts                                 M   add vault group + preview

eccf-frontend/
  app/(vault)/layout.tsx                       N   static shell, revalidate 3600
  app/(vault)/resources/page.tsx               N   hub + search
  app/(vault)/resources/[faculty]/page.tsx     N   faculty
  app/(vault)/resources/[faculty]/[department]/page.tsx    N   department
  app/(vault)/resources/[faculty]/[department]/[course]/page.tsx  N   course
  app/(vault)/resources/loading.tsx            N
  app/(vault)/resources/not-found.tsx          N
  app/api/resources/index/route.ts             N   prebuilt JSON index
  app/api/resources/upload/route.ts            N   ≤4MB upload leg
  app/api/resources/track/route.ts             N   optional download beacon
  app/api/webhooks/sanity/route.ts             N   revalidateTag
  app/api/webhooks/sanity/route.ts             M   (or extend existing webhook)
  app/(dashboard)/dashboard/resources/page.tsx N
  app/(dashboard)/dashboard/resources/loading.tsx N
  app/actions/resource-actions.ts              N   CRUD + review
  app/actions/resource-bulk-actions.ts         N   batch create
  lib/resources/queries.ts                     N   GROQ
  lib/resources/types.ts                       N   domain types
  lib/resources/index-builder.ts               N   index projection
  lib/resources/upload-client.ts               N   transport chooser
  lib/resources/slug.ts                        N   course/session normalisers
  lib/sanity.ts                                M   add sanityCatalogClient
  lib/dashboard/rbac.ts                        M   section + permissions + predicates
  lib/dashboard/queries.ts                     M   dashboard list queries
  components/dashboard/shell/nav-items.ts      M   nav entry + group
  components/layout/Navbar.tsx                 M   add Resources link
  components/layout/Footer.tsx                 M   add to Explore column
  components/layout/TheLauncher.tsx            M   add to both link lists
  components/resources/*                       N   feed, filters, cards, download
  components/dashboard/resources/*             N   table, wizard, review queue
  app/(public)/layout.tsx                      M   exclude vault paths (if shared)
  middleware.ts                                M   add pdf to exclusion
  next.config.mjs                              M   vault headers
  app/sitemap.ts                               N   sitemap
  vercel.json                                  M   optional cron for counters
```

---

## 6. Data model

### 6.1 Entity relationship

```mermaid
erDiagram
  FACULTY ||--o{ DEPARTMENT : "has"
  DEPARTMENT ||--o{ COURSE : "offers"
  COURSE ||--o{ ACADEMIC_RESOURCE : "has papers"
  ACADEMIC_RESOURCE ||--o{ FILE_ASSET : "papers[]"
  WORKER ||--o{ ACADEMIC_RESOURCE : "uploadedBy"

  FACULTY {
    string name
    slug slug
    number order
    string shortName
    boolean isActive
  }
  DEPARTMENT {
    string name
    slug slug
    string code
    reference facultyRef
    string faculty "legacy mirror"
    boolean isActive
  }
  COURSE {
    string code
    string title
    slug slug
    reference department
    string level
    boolean isActive
  }
  ACADEMIC_RESOURCE {
    string title
    reference course
    reference department
    reference faculty
    string level
    string session
    string semester
    string resourceType
    array papers
    string status
    number downloadCount
  }
```

### 6.2 `faculty` (new)

Promotes the string in `department.faculty` to a document so the public URL hierarchy is stable.

| Field | Type | Rules | Notes |
|---|---|---|---|
| `name` | string | required, 3–120 | "Faculty of Applied Sciences" |
| `slug` | slug | required, source `name`, ≤ 96 | `applied-sciences` → URL |
| `shortName` | string | optional | "Applied Sciences" |
| `order` | number | default 1 | matches `department.order` idiom |
| `description` | text | rows 3 | shown on the faculty page |
| `isActive` | boolean | default true | hides from public nav |

**Seed — 5 documents** matching the existing strings exactly (`scripts/seed-departments.mjs:43-89`):

| Slug | Name |
|---|---|
| `clinical-sciences` | Faculty of Clinical Sciences |
| `basic-medical-sciences` | Faculty of Basic Medical Sciences |
| `applied-sciences` | Faculty of Applied Sciences |
| `engineering` | Faculty of Engineering |
| `arts-management-social-sciences` | Faculty of Arts, Management and Social Sciences |
| `law` | Faculty of Law |

Document IDs: `faculty-<slug>`, following the `department-<slug>` convention already used by the seed script.

### 6.3 `department` (amended)

Existing fields (`schemaTypes/department.ts`) are untouched. One field is added:

| Field | Type | Rules | Notes |
|---|---|---|---|
| `facultyRef` | reference → `faculty` | optional in schema, **required by migration** | `faculty` string is retained as a fallback mirror (`coalesce(facultyRef->name, faculty)` idiom used throughout the repo) |

Migration script (one-off, `scripts/migrate-faculty.mjs`, run with the write token):

1. Create the six `faculty-<slug>` documents.
2. For each of the 36 departments, `setIfMissing` `facultyRef` by matching the existing `faculty` string.
3. Report any department whose string matches nothing — abort rather than guess.

### 6.4 `course` (new)

| Field | Type | Rules | Notes |
|---|---|---|---|
| `code` | string | required, uppercase, 3–12 | "CSC 301" — stored **with** the space, normalised on write |
| `title` | string | required, 3–160 | "Data Structures and Algorithms" |
| `slug` | slug | required | `csc-301` |
| `department` | reference → `department` | required | |
| `level` | string | required, list `100…600` | reuses `ACADEMIC_LEVELS` values |
| `units` | number | optional, 1–12 | nice for the card |
| `isActive` | boolean | default true | |

**Uniqueness by construction:** document ID is `course-<deptSlug>-<codeSlug>`. Sanity will reject a duplicate `_id` on `createOrReplace`, so two departments can both have "MTH 101" without colliding, and the same department cannot have two.

**Normalisation rule** (`lib/resources/slug.ts`): `"CSC301"`, `"csc 301"`, `"CSC-301"` all normalise to code `CSC 301` and slug `csc-301`. This is essential — students type all three.

### 6.5 `academicResource` (new) — the core document

| Field | Type | Rules | Notes |
|---|---|---|---|
| `title` | string | required, 3–200 | Auto-composed: `"CSC 301 Past Questions — 2023/2024"`, editable |
| `course` | reference → `course` | required | |
| `department` | reference → `department` | required | **denormalised** for single-query filtering |
| `faculty` | reference → `faculty` | required | **denormalised** |
| `level` | string | required, list `100…600` | denormalised from course, overridable |
| `session` | string | required, `/^\d{4}\/\d{4}$/` | `"2023/2024"` |
| `semester` | string | required, list `First` `Second` `Both` | |
| `resourceType` | string | required, list: `Past Question` `Marking Scheme` `Course Outline` `Handout` `Textbook` `Other` | |
| `papers` | array of object | required, min 1 | see below |
| `description` | text | rows 3, ≤ 600 | optional context |
| `tags` | array of string | ≤ 8 | free-form, e.g. `"GST"`, `"carry-over"` |
| `status` | string | required, list `draft` `pending_review` `published` `archived` | default `draft` |
| `publishedAt` | datetime | read-only (action-written) | |
| `uploadedBy` | reference → `worker` | optional | audit |
| `uploadedByName` | string | action-written | denormalised for display |
| `reviewedBy` / `reviewedByName` / `reviewedAt` | reference / string / datetime | action-written | approval trail |
| `reviewNotes` | text | ≤ 400 | rejection reason |
| `downloadCount` | number | default 0, **cron-written only** | see §11.6 |
| `lastDownloadedAt` | datetime | cron-written | |
| `sortKey` | string | computed | `"2023/2024|CSC 301"` for stable ordering |
| `isActive` | boolean | default true | soft delete |

**`papers[]` member:**

| Field | Type | Rules |
|---|---|---|
| `label` | string | required — "First Semester Exam", "Marking Scheme" |
| `file` | file, `accept: 'application/pdf'` | required |
| `pageCount` | number | optional, filled on upload |
| `bytes` | number | optional, from asset metadata |
| `sha256` | string | optional, for duplicate detection |
| `storageProvider` | string | `'sanity'` (default) — the R2 migration seam |
| `storageKey` | string | asset ID; for R2 this becomes the object key |

**Lifecycle:**

```
draft ──submit──► pending_review ──approve──► published ──unpublish──► draft
   ▲                    │                                            │
   └────reject──────────┘                                            │
                        └──────────────archive──────────────────────┘
```

Only `published` documents are ever visible to the public GROQ. `archived` is hidden but recoverable — the soft-delete convention already used by `meetingMinute.archived` and `worker.status: 'archived'`.

### 6.6 `resourceUploadBatch` (new)

Audit record for a bulk ingestion session. Mirrors the `workerOffboardingAudit` pattern (`app/actions/worker-actions.ts:757-829`).

| Field | Type | Notes |
|---|---|---|
| `label` | string | "CSC 300L — 2023/2024 intake" |
| `uploadedBy` / `uploadedByName` | reference / string | |
| `fileCount` / `successCount` / `failureCount` | number | |
| `department` / `level` / `session` | references + strings | batch defaults |
| `failures` | array `{ filename, reason }` | actionable review |
| `createdAt` | datetime | |

TTL: no automatic deletion (25k doc budget allows ~200 batches). Prune manually after two years.

### 6.7 Indexes and orderings

Sanity manages query indexes; these orderings are for Studio ergonomics only.

| Type | Ordering | Field / direction |
|---|---|---|
| `academicResource` | `newestFirst` | `session` desc, `course.code` asc |
| `academicResource` | `reviewQueue` | `status` asc, `_createdAt` asc |
| `course` | `byCode` | `code` asc |
| `faculty` | `byOrder` | `order` asc |

**Document budget projection:**

| Type | Count | Notes |
|---|---:|---|
| `faculty` | 6 | fixed |
| `department` | 36 | existing |
| `course` | ~800 | 36 depts × ~22 courses at 6 levels |
| `academicResource` | ~3,000 | design case |
| `sanity.fileAsset` | ~4,000 | one per PDF |
| `resourceUploadBatch` | ~150 | |
| **Vault subtotal** | **~8,000** | |
| Existing content (est.) | ~3,000–6,000 | must be confirmed in Manage → Usage |
| **Total** | **~11,000–14,000** | of 25,000 → **44–56% used** |

This is the single number to watch. If existing content is larger than estimated, the Increased-quota add-on ($299/mo) is the wrong answer; the right answer is to merge per-file documents (ADR-003 already does this) or to prune `aiSearchCache`.

---

## 7. Public information architecture

### 7.1 Site position

| Surface | Change | File |
|---|---|---|
| Footer, **Explore** column | Append `{ label: 'Resources', url: '/resources' }` after Sermons | `components/layout/Footer.tsx:51-70` |
| Footer, Sanity-managed | Note in `footerNavColumns` field description that a third column is not supported | `schemaTypes/siteSettings.ts` |
| Navbar | Append `{ label: 'Resources', href: '/resources' }` — one edit reaches desktop and mobile | `components/layout/Navbar.tsx:16-22` |
| Launcher (mobile quick links) | Add to **both** hard-coded arrays; extract a shared const while there | `components/layout/TheLauncher.tsx:244-277, 440-497` |
| About → Academic pillar CTA | Add "Browse past questions" secondary action | `components/about/AboutPillars.tsx:61` |

### 7.2 URL hierarchy

```
/resources                                              hub: search + faculty grid
/resources/applied-sciences                             faculty: departments + counts
/resources/applied-sciences/computer-science            department: level chips + courses
/resources/applied-sciences/computer-science/csc-301    course: all sessions, all papers
```

Principles:

- **Canonical and stable.** `faculty`/`department`/`course` slugs never change once published; a rename keeps the slug and updates the display name.
- **No level in the path.** A course code already implies its level (`CSC 301` → 300). Putting level in the URL would create `/…/computer-science/300/csc-301` and invite duplicate content. Level is a **filter**, not a segment.
- **Query state is never canonical.** `/resources?dept=computer-science` canonicalises to `/resources/applied-sciences/computer-science` via `<link rel="canonical">`.

### 7.3 Search state contract

All filters live in the query string so a link can be shared in a WhatsApp group — which is how this will actually spread.

| Param | Values | Default |
|---|---|---|
| `q` | free text, ≤ 64 chars | — |
| `faculty` | faculty slug | all |
| `dept` | department slug | all |
| `level` | `100`…`600` | all |
| `session` | `YYYY/YYYY` | all |
| `type` | resource type | all |

Rules: unknown values are ignored (never 400); state is written with `router.replace` (no history spam); the back button restores filters.

---

## 8. Public experience specification

### 8.1 `/resources` — hub

```
┌──────────────────────────────────────────────────────────────────────┐
│  nav                                                       [Sign in]  │
├──────────────────────────────────────────────────────────────────────┤
│  ACADEMIC RESOURCES                                                  │
│  Past Questions & Course Materials                                   │
│  Every faculty. Every level. Sorted by session.                      │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │  ⌕  Search by course code or title — e.g. "CSC 301"            │  │
│  └────────────────────────────────────────────────────────────────┘  │
│                                                                      │
│  [ All faculties ▾ ]  [ All levels ▾ ]  [ All sessions ▾ ]  [Type ▾] │
├──────────────────────────────────────────────────────────────────────┤
│  312 results                                        Sort: Newest ▾   │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ CSC 301 · Data Structures and Algorithms         300 Level      │  │
│  │ Computer Science · Applied Sciences                             │  │
│  │ ┌──────────────────────────┐ ┌──────────────────────────┐       │  │
│  │ │ ⬇ 2023/2024 · First     │ │ ⬇ 2023/2024 · Second     │       │  │
│  │ │   PDF · 1.2 MB          │ │   PDF · 1.4 MB           │       │  │
│  │ └──────────────────────────┘ └──────────────────────────┘       │  │
│  └────────────────────────────────────────────────────────────────┘  │
│  …                                                                   │
├──────────────────────────────────────────────────────────────────────┤
│  footer: About · Leadership · Sermons · Resources · Give · Updates   │
└──────────────────────────────────────────────────────────────────────┘
```

Behaviour:

- Search is **local** over the loaded index — filtering happens on the client with a pre-normalised haystack (`"csc301 csc 301 data structures algorithms 300 computer science"`). Debounce 120 ms. No network per keystroke.
- Results are grouped by **course**, not by file. A course card lists its paper chips, so "CSC 301 past questions" is one glance, not twelve rows.
- Faculty sharding means the first paint needs only the manifest; a faculty's shard loads on selection or on `q` (with a 300 ms "searching all faculties" state).
- Empty state deliberately offers recovery: *"No papers for CSC 305 yet. Request it →"* (a `mailto:` to the Academic Team, or a `/connect?tab=contact` deep link).

### 8.2 Faculty and department pages

Generated for all active faculties and departments (`generateStaticParams`, ~6 + 36 = 42 pages). Each shows:

- Breadcrumb: `Resources / Applied Sciences / Computer Science`.
- Level chips with counts: `100 (24) · 200 (31) · 300 (28) …`.
- Course cards, grouped by level.
- Session coverage indicator: `2019/2020 – 2024/2025` — makes gaps obvious.

These pages exist primarily for **search engines and shareable deep links**; the hub is where most traffic lands.

### 8.3 Course page

The richest page, and the one that will rank for `"<course> past questions ECCF"`.

- Heading: `CSC 301 — Data Structures and Algorithms`
- Meta: `300 Level · Computer Science · Applied Sciences`
- A **session × semester matrix**:

  | Session | First | Second | Marking scheme |
  |---|---|---|---|
  | 2024/2025 | ⬇ PDF 1.1 MB | ⬇ PDF 1.3 MB | — |
  | 2023/2024 | ⬇ PDF 1.2 MB | ⬇ PDF 1.4 MB | ⬇ PDF 0.4 MB |
  | 2022/2023 | ⬇ PDF 1.0 MB | ⬇ PDF 1.2 MB | — |

  An empty cell renders `Not available` in `text-stone-400`, never a broken link. This is the clearest possible answer to "sorted year by year".
- "Other courses in Computer Science" footer strip.

### 8.4 Visual language

Inherits the public site exactly, so it feels native rather than bolted on:

| Token | Value | Source |
|---|---|---|
| Page canvas | `bg-[#fafaf9]` | `app/(public)/page.tsx` |
| Container | `max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 xl:px-20` | public convention |
| Eyebrow | `font-mono text-xs font-bold uppercase tracking-widest text-[#0077cc]` | hero badge pattern |
| H1 | `font-serif` (Belleza) | `app/globals.css` |
| Body | Work Sans via `font-sans` | `app/layout.tsx` |
| Cards | `bg-white rounded-3xl border border-stone-200/70 shadow-sm` | matches `.glass-card` family |
| Inputs | `min-h-[48px] rounded-2xl border-stone-200 focus:ring-2 focus:ring-[#0077cc]/30` | `SermonsFeed.tsx:629-635` |
| Primary action | `bg-[#0077cc] text-white rounded-2xl min-h-11` | brand AA colour |

Deliberately **no** framer-motion on the vault. Motion would add ~127 KB to a page whose only job is to serve a file fast. A single CSS `transition-colors` on hover is the entire animation budget.

### 8.5 States

| State | Treatment |
|---|---|
| Loading (first paint) | Skeleton cards, 6 rows, `animate-pulse` |
| Loading (facet switch) | Existing results dim to 60% for 150 ms; no layout shift |
| Empty (no results) | Illustration-free copy + "Clear filters" + "Request this paper" |
| Empty (no papers at all) | "The vault is being populated. Check back soon." — never a blank page |
| Error (index fetch failed) | "Couldn't load the catalogue. Retry" with a real retry, not a reload |
| Offline | `navigator.onLine` banner: "You're offline. Downloaded files remain available." |
| File unavailable | Row still renders, button replaced by "Unavailable — report" |

---

## 9. Download and delivery path

### 9.1 Why not stream through Next.js

| Concern | Direct CDN link | Proxy route |
|---|---|---|
| Vercel response cap | n/a | 4.5 MB — **breaks immediately** |
| Vercel bandwidth | $0 | $0.15/GB |
| Function invocations | 0 | 1 per download |
| Cold start | none | 200–800 ms |
| Range requests / resume | Google CDN native | must be hand-implemented |
| Concurrency ceiling | CDN-scale | function concurrency |

The proxy is rejected on the first row alone.

### 9.2 URL construction

```ts
// lib/resources/assets.ts
export function paperDownloadUrl(asset: { url: string }, filename: string) {
  const u = new URL(asset.url)               // https://cdn.sanity.io/files/<proj>/<ds>/<hash>.pdf
  u.searchParams.set('dl', filename)          // Sanity: renames the saved file
  return u.toString()
}
```

The asset `url` arrives with the GROQ projection (`papers[]{ ..., "url": file.asset->url }`), so rendering a download button costs **zero extra requests**.

Filename convention: `CSC301_2023-2024_First-Semester_Past-Questions.pdf` — a student who downloads six papers gets six distinguishable files.

### 9.3 Cache headers

Sanity already serves these correctly (immutable, hash-addressed). The only header work needed is on the **catalogue HTML and index JSON**, in `next.config.mjs`:

```js
async headers() {
  return [
    {
      source: '/api/resources/index',
      headers: [
        { key: 'Cache-Control', value: 'public, s-maxage=3600, stale-while-revalidate=86400' },
      ],
    },
    {
      source: '/resources/:path*',
      headers: [
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    },
  ]
}
```

### 9.4 Download counting (optional, Phase 2)

Because the CDN owns delivery, there is no server-side hit to count. Naive counting would mean a Sanity write per download — 5,000 writes in a burst, which is exactly the write amplification the current `aiSearchCache.hitCount` pattern would produce.

**Design if required:**

1. `navigator.sendBeacon('/api/resources/track', { id, file })` on click — fire-and-forget, never blocks navigation.
2. The route increments a counter in **Upstash Redis** (`INCR`), not Sanity. Free tier covers 500k commands/month.
3. A Vercel cron (hourly) flushes deltas into `academicResource.downloadCount` in one batched mutation per run.

Cost at 60k downloads/month: 60k Redis commands (12% of free tier) and 720 Sanity writes. Acceptable.
Without a KV dependency the honest answer is **"we don't count downloads"** — and Phase 1 ships without them. Sanity's bandwidth chart gives a rough proxy if ever needed.

---

## 10. Admin vault: roles, flows and bulk upload

### 10.1 Who can do what

Base grant is `admin` only; everything else is a predicate.

| Capability | CSGB (`admin`) | Chaplain | Academic Lead | Academic Assistant |
|---|:--:|:--:|:--:|:--:|
| Open `/dashboard/resources` | ✓ | ✓ | ✓ | ✓ |
| See drafts and the review queue | ✓ | ✓ | ✓ | ✓ |
| Upload / edit metadata | ✓ | ✓ | ✓ | ✓ |
| Submit for review | ✓ | ✓ | ✓ | ✓ |
| **Approve & publish** | ✓ | ✓ | ✓ | — |
| Delete or archive | ✓ | ✓ | ✓ | — |
| Manage courses/faculty taxonomy | ✓ | — | ✓ | — |
| See audit log | ✓ | ✓ | ✓ | — |

Rationale: the Assistant does the labour (upload, tag, sort), the Lead accepts the risk (publish, delete). This is the two-key principle applied to a content pipeline, and it matches the existing `rank: 'assistant'` semantics in the worker schema.

### 10.2 RBAC code shape

```ts
// lib/dashboard/rbac.ts
export type DashboardSection = /* … */ | 'resources'
export type DashboardPermission =
  | /* … */
  | 'resources:upload'
  | 'resources:review'
  | 'resources:publish'
  | 'resources:delete'
  | 'resources:taxonomy'

SECTION_PATHS.resources = '/dashboard/resources'
// base grant stays admin-only; everyone else must pass a predicate
// SECTION_ACCESS.resources = ['admin']

export function isAcademicTeamMember(session?: DashboardSession | null): boolean {
  if (!session) return false
  const positions = session.access?.positions ?? []
  const onAcademicTeam = positions.some((p) => {
    if (p.status !== 'approved') return false
    const key = (p.team?.key || '').toLowerCase()
    const name = (p.team?.name || p.teamName || '').toLowerCase()
    return key === 'academic' || name.includes('academic')
  })
  if (onAcademicTeam) return true
  const leading = (session.leadingTeam || '').toLowerCase()
  return leading.includes('academic')
}

export function isVaultOverseer(session?: DashboardSession | null): boolean {
  return session?.role === 'admin' || Boolean(session?.access?.isChaplain)
}
```

Then, in `canAccessSection`:

```ts
if (section === 'resources') {
  return isVaultOverseer(session) || isAcademicTeamMember(session)
}
```

and in `hasPermission`, an equivalent branch for the five `resources:*` permissions, with `publish`/`delete`/`taxonomy` restricted to `isVaultOverseer(session) || isAcademicTeamLead(session)`.

`isAcademicTeamLead` is `isAcademicTeamMember` **plus** a check that the member is not *only* an assistant:

```ts
const isAssistantOnly =
  positions.length > 0 &&
  positions.every((p) => p.rank === 'assistant') &&
  !isVaultOverseer(session)
```

### 10.3 Dashboard navigation

`components/dashboard/shell/nav-items.ts`:

```ts
// add to DashboardSection union → NavItem
{ section: 'resources', label: 'Academic Vault', href: SECTION_PATHS.resources, icon: LibraryBig }

// new group, ordered between People and Stewardship
{ id: 'academic', label: 'Academics', sections: ['resources'] }
```

`NavGroupId` (line ~35) must gain `'academic'`. Because `getGroupedNavItems` filters by the server-computed permitted section list (`app/(dashboard)/dashboard/layout.tsx:46-48`), the tab simply does not exist for anyone unauthorised — no client-side hiding.

### 10.4 Page structure

```
/dashboard/resources?tab=overview|library|review|upload|taxonomy
```

| Tab | Contents |
|---|---|
| **Overview** | 4 KPIs: published papers · pending review · sessions covered / expected · storage used. Plus "Coverage gaps" card (departments with < 3 sessions) and "Recent uploads". |
| **Library** | `DataToolbar` + table: course, level, session, type, papers, status, uploaded by, updated. Row → `RecordSheet` editor. |
| **Review** | Queue of `pending_review`, oldest first. Diff-style preview: metadata + a PDF preview iframe + Approve / Request changes. |
| **Upload** | The bulk wizard (§10.5). |
| **Taxonomy** | Faculty list, course list, orphan detection ("course with no papers"), bulk rename. Lead only. |

Reuses verbatim: `PageContainer`, `PageHeader`, `KpiStrip`, `DataToolbar`, `Table`, `StatusBadge`, `RecordSheet`, `ConfirmDialog`, `toastFromResult` — all under `components/dashboard/ui/`.

### 10.5 Bulk upload wizard

The requirement is "a department's papers arrive as dozens of files at once". A one-at-a-time form would make the vault never launch.

**Step 1 — Drop**

```
┌──────────────────────────────────────────────────────────────┐
│  ⬆  Drag PDFs here, or browse                                │
│     200 files max · 4 MB per file · PDF only                 │
└──────────────────────────────────────────────────────────────┘
```

Accept `.pdf`. Reject with a per-file reason, never a global failure. Immediately compute SHA-256 in a Worker so duplicates can be flagged before upload (`crypto.subtle.digest`).

**Step 2 — Batch defaults**

`Faculty → Department → Level → Session → Semester → Type` set once, applied to every file. Because a batch is almost always one department and one session, this removes ~90% of the typing.

**Step 3 — Per-file table (the only real work)**

| File | Course code | Title | Session | Sem | Type | Size | Status |
|---|---|---|---|---|---|---|---|
| `csc301_2023_1.pdf` | `CSC 301` ▾ | Data Structures | `2023/2024` | First | Past Q | 1.2 MB | ✓ ready |
| `csc301_2023_2.pdf` | `CSC 301` ▾ | Data Structures | `2023/2024` | Second | Past Q | 1.4 MB | ✓ ready |
| `csc302_2023_1.pdf` | `CSC 302` ▾ | Operating Systems | `2023/2024` | First | Past Q | 1.1 MB | ⚠ duplicate |
| `scan_big.pdf` | — | — | — | — | — | 5.2 MB | ✕ too large |

Features that make it usable:

- **Course autocomplete** from the existing `course` docs, with "Create CSC 309" inline when unknown. Creating a course is a single extra document and keeps the taxonomy clean.
- **Filename inference.** `csc301_2023_s1.pdf` pre-fills course `CSC 301`, session `2023/2024`, semester `First`. The Academic Assistant corrects rather than types.
- **Duplicate detection** on (a) identical SHA-256 — Sanity would dedupe the asset anyway, so surface it — and (b) same course + session + semester + type already published. Offer "replace", "keep both", "skip".
- **Bulk session fill** — a "fill down" control on any column, the spreadsheet gesture everyone expects.
- **Per-row upload progress** with retry, and a batch-level progress bar. Uploads run with concurrency 3 to avoid saturating a campus connection.

**Step 4 — Result**

`38 uploaded · 2 duplicates skipped · 1 file too large` with a downloadable CSV of failures. Creates one `resourceUploadBatch` document. Everything lands in `pending_review`; nothing is public.

**Failure semantics:** a failed upload never leaves an orphan document. Order is always *asset first, then document*; if the document write fails, the asset is unreferenced garbage that Sanity's dedupe reuse will pick up on retry.

### 10.6 Server action contract

Follows the house pattern exactly (`lib/dashboard/action-result.ts`):

```ts
export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }
```

| Action | Guard | Revalidates |
|---|---|---|
| `createResourceDraft` | `authorize('resources:upload')` | `/dashboard/resources` |
| `updateResource` | `authorize('resources:upload')` + ownership or lead | `/dashboard/resources` |
| `submitForReview` | `authorize('resources:upload')` | `/dashboard/resources` |
| `approveResource` | `authorize('resources:publish')` | `/dashboard/resources`, tag `resources` |
| `requestChanges` | `authorize('resources:review')` | `/dashboard/resources` |
| `archiveResource` | `authorize('resources:delete')` | `/dashboard/resources`, tag `resources` |
| `createCourse` / `updateCourse` | `authorize('resources:taxonomy')` | tag `resources` |
| `bulkCreateResources` | `authorize('resources:upload')` | `/dashboard/resources` |

Every action re-derives the session server-side; none trusts a role from the client. This matches `app/actions/meeting-minutes-actions.ts:78-99`.

### 10.7 Audit trail

Reuse the two conventions already in the repo:

1. **Structured stamps on the document** — `uploadedBy`, `reviewedBy`, `publishedAt`, `reviewNotes`. This is the `decidedBy / decidedAt` pattern from `positions[]`.
2. **Batch records** — `resourceUploadBatch` mirrors `workerOffboardingAudit` (`app/actions/worker-actions.ts:757-829`), giving a durable history of who ingested what and what failed.

No generic `activityLog` type is introduced; the repo has deliberately avoided one.

---

## 11. Caching and the 5,000-concurrent budget

### 11.1 The three layers, and which one you are actually scaling

A common misreading of "no lag from Sanity Studio" is that the Studio is in the path. It is not — the Studio is a separate static SPA at `eccf-backend.sanity.studio`. The three layers that matter:

| Layer | In a student's request path today? | After this design |
|---|---|---|
| Sanity **Studio** | Never | Never |
| Sanity **Content Lake** (`api.sanity.io`, token, `useCdn:false`) | **Yes** — 2–7 queries per page view | **No** — build/revalidate only |
| Sanity **Asset CDN** (`cdn.sanity.io`) | Only for images | **Yes** — and that is correct and desirable |

So the work is not "get off Sanity"; it is "stop querying Sanity per visitor, and put the bytes on the CDN".

### 11.2 Read path

```mermaid
sequenceDiagram
  participant S as Student
  participant V as Vercel Edge
  participant N as Next.js (build/revalidate)
  participant C as Sanity Content Lake

  Note over V: HTML + index already cached
  S->>V: GET /resources
  V-->>S: 200 · 42 ms · static HTML
  S->>V: GET /api/resources/index (manifest)
  V-->>S: 200 · immutable, edge-cached
  S->>V: GET /api/resources/index?faculty=applied-sciences
  V-->>S: 200 · 24 KB gzip
  Note over S: filtering is local — no further requests
  S->>S: click Download
  S->>C: GET cdn.sanity.io/files/... (direct)
  C-->>S: PDF · cache HIT · immutable
  Note over N,C: only touched when an editor publishes
  N->>C: GROQ catalog (on revalidate)
```

### 11.3 Write path (publish → live)

```mermaid
sequenceDiagram
  participant L as Academic Lead
  participant D as Dashboard
  participant A as Server Action
  participant C as Sanity
  participant W as /api/webhooks/sanity
  participant V as Vercel Cache

  L->>D: Approve
  D->>A: approveResource(id)
  A->>C: patch status = published
  C-->>A: ok
  A->>A: revalidateTag('resources')
  C->>W: publish webhook (signed)
  W->>W: verify secret, constant-time
  W->>V: revalidateTag('resources') + revalidatePath('/resources','layout')
  V-->>L: next page view is fresh
```

Two invalidation paths exist deliberately: the action invalidates immediately for the editor's own navigation, and the webhook catches edits made directly in Studio.

### 11.4 Catalogue query (single, denormalised by design)

Because `faculty`, `department` and `level` are denormalised onto the resource, the index build is one query — no joins, no reference resolution, no N+1.

```groq
// lib/resources/queries.ts
export const VAULT_CATALOG_QUERY = /* groq */ `
  *[
    _type == "academicResource" &&
    status == "published" &&
    isActive == true
  ] | order(sortKey desc) {
    _id,
    _updatedAt,
    title,
    session,
    semester,
    resourceType,
    level,
    "slug": course->slug,
    "code": course->code,
    "courseTitle": course->title,
    "department": department->{ name, "slug": slug.current },
    "faculty": faculty->{ name, "slug": slug.current },
    "papers": papers[]{
      label,
      "url": file.asset->url,
      "bytes": file.asset->size,
      pageCount
    }
  }
`
```

Wrapped in `unstable_cache` with tags, using a **new** client:

```ts
// lib/sanity.ts — additive only
export const sanityCatalogClient = createClient({
  projectId,
  dataset,
  apiVersion: '2025-02-19',
  perspective: 'published',
  useCdn: true,          // ← the whole point: API CDN, 1M quota
  timeout: 5000,
  maxRetries: 1,
  token: process.env.SANITY_READ_TOKEN,
})
```

Private datasets are cacheable in the API CDN keyed by the access token (Sanity docs, confirmed), so `useCdn: true` is safe here. Existing clients are untouched — no behaviour change anywhere else.

### 11.5 Index projection

```ts
// lib/resources/index-builder.ts
export interface VaultIndexEntry {
  i: string      // resource id
  c: string      // course code, normalised: "CSC301"
  t: string      // course title
  d: string      // department slug
  f: string      // faculty slug
  l: string      // level
  s: string      // session "2023/2024"
  m: string      // semester initial F|S|B
  y: string      // resource type initial
  p: number      // paper count
  b: number      // total bytes (KB)
}
```

Short keys cut payload ~35%. A pre-computed `haystack` string per entry powers matching. Size at 3,000 entries: ~540 KB raw, **~85 KB gzipped** across all shards; a single faculty shard is ~20–30 KB.

Sharding: `manifest.json` (faculties, departments, sessions, counts, `generatedAt`) + `{faculty}.json`. Both are `unstable_cache`d with tag `resources` and served with `s-maxage=3600, stale-while-revalidate=86400`.

### 11.6 Concurrency budget

| Stage | 1,000 users | 5,000 users | 20,000 users | Bottleneck |
|---|---|---|---|---|
| HTML (`/resources`) | edge | edge | edge | none — static asset |
| Index JSON | edge | edge | edge | none — cached, immutable-ish |
| Search filtering | device | device | device | client CPU only |
| PDF download | Google CDN | Google CDN | Google CDN | **monthly GB**, not concurrency |
| Sanity API requests | 0 | 0 | 0 | n/a |
| Vercel invocations | 0 | 0 | 0 | n/a |

The design removes concurrency from the critical path entirely. The only variable cost is bytes, and ADR-002 prices it.

### 11.7 Client bundle budget

The vault layout deliberately omits `framer-motion` (127 KB), `TheLauncher`, `AiSearchFloatingModal`, `NavigationProgressBar`, `ScrollToTop` and `InitialPageLoader`'s 400 ms splash.

| Surface | Current (public group) | Vault target | Saved |
|---|---:|---:|---:|
| First-load JS, `/` | 546 KB | ~300 KB | 246 KB |
| framer-motion chunk | 127 KB | 0 | 127 KB |
| Splash delay | 400 ms | 0 | 400 ms |

On a 3G campus connection that is roughly a second off time-to-interactive — the difference between a student using the vault and asking a coursemate for a PDF.

### 11.8 Cold-start and failure behaviour

- If the index endpoint fails, the hub still renders every faculty card from cached HTML and the client retries the index once with backoff.
- If Sanity is down during revalidation, the previous static page continues serving (ISR's stale-but-served guarantee). **The vault cannot be taken down by a Sanity outage** — a property the current dynamic pages do not have.
- `sanityCatalogClient` timeout of 5 s and `maxRetries: 1` keep a revalidation from hanging a build.

---

## 12. Security and abuse resistance

### 12.1 Threat model (realistic, not theatrical)

| Threat | Likelihood | Impact | Control |
|---|---|---|---|
| Malicious PDF uploaded by a compromised staff account | Low | High (browser exploit, XSS via PDF JS) | Sanitise on ingest; magic-byte check; `nosniff`; review queue |
| Bulk scraping of the whole vault | Medium | Bandwidth cost only | Accept; add rate limits if bandwidth alerts fire |
| Hotlinking from another site | Medium | Bandwidth cost | Accept (public content); document the $/GB exposure |
| Copyright complaint over a paper | Medium | Legal | Takedown SOP in §14.5; `archived` state |
| Upload endpoint abused to fill storage | Low | 100 GB cap / $0.50/GB | Auth + per-user quota + size cap |
| Draft leakage via preview | Low for vault, medium generally | Unpublished content exposed | Fix F10 (§12.3) |
| Staff account takeover | Low | Full vault write | Clerk MFA + audit trail + two-key publish |

### 12.2 Upload hardening

Reuse the discipline already present in `app/api/upload-drive/route.ts`:

1. **Authorise** — Clerk session, then `hasPermission('resources:upload')`. Never trust a client-supplied role.
2. **Size** — reject `> 4 MB` before reading the body (`Content-Length` check first, then a post-read guard).
3. **Magic bytes** — the first bytes must be `%PDF-`. Extension and `Content-Type` are advisory only (the existing route already does exactly this for images).
4. **Sanitise** — a PDF can carry JavaScript, launch actions, embedded files and form submissions. Strip them on ingest:
   - Phase 1: reject PDFs containing `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile`, `/OpenAction` tokens (a cheap byte scan catches the overwhelming majority).
   - Phase 2: add `qpdf --qdf` or Ghostscript re-render for full normalisation, in the same request (files are ≤ 4 MB, so this is fast).
5. **Deduplicate** — SHA-256; identical content reuses the existing asset (Sanity dedupes by content hash anyway).
6. **Reference, don't copy** — the asset is uploaded first, then the document references it. A failed document write leaves an unreferenced asset, which is harmless and reusable.
7. **Rate limit** — 60 uploads/hour/worker. Because the existing limiter is per-instance (`lib/sermon-ai/rate-limit.ts`), for the admin path an in-memory limiter is acceptable; admin traffic is tiny and single-user.

### 12.3 Mandatory adjacent fix: preview secret

Not vault code, but the same class of bug would undermine any future gated content:

```ts
// app/api/preview/route.ts — proposed
const secret = process.env.SANITY_PREVIEW_SECRET
const provided = new URL(request.url).searchParams.get('secret')
if (!secret || !constantTimeStringEqual(provided ?? '', secret)) {
  return new Response('Invalid preview token', { status: 401 })
}
```

and stop treating a bare `?preview=true` cookie as authorisation in `middleware.ts:68-75` / `(public)/layout.tsx:35-42`. Low effort, removes a real exposure.

### 12.4 Middleware hygiene

Add `pdf` to the exclusion list so same-origin PDFs (should any ever exist, e.g. a signed policy document) never invoke Clerk:

```ts
'/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|pdf|webmanifest)).*)'
```

### 12.5 Content policy

- Only past questions, marking schemes, course outlines and handouts. **No** lecture slides containing a lecturer's personal contact details, no solution manuals for textbooks currently in use, no material explicitly marked confidential.
- Every published paper must be attributable to a course in the seeded department list.
- A one-paragraph takedown rule: any copyright holder may request removal via the contact form; the Academic Lead archives within 48 hours; the asset is deleted after the document is archived.

### 12.6 Privacy

The vault processes **no personal data**: no accounts, no names, no download history tied to a person. This keeps it outside the NDPR surface that governs the worker and welfare ledgers. The only retained personal data is the *uploader's* name and worker reference on the audit fields — legitimate-interest operational record, consistent with existing practice.

---

## 13. Accessibility, SEO and analytics

### 13.1 Accessibility (WCAG 2.2 AA)

| Requirement | Implementation |
|---|---|
| Contrast | `#0077cc` on `#fafaf9` ≥ 4.5:1 (already the site's documented AA choice, `app/globals.css:8-9`) |
| Touch targets | `min-h-11` (44 px) on every chip, filter, and download button |
| Keyboard | Filter chips are real `<button>`s in a roving-tabindex group; the results list is reachable and each row's links are in DOM order |
| Screen readers | `aria-live="polite"` announces "312 results" after filtering; download buttons carry `aria-label="Download CSC 301 2023/2024 First Semester past questions, PDF, 1.2 megabytes"` |
| Focus | Visible `focus-visible:ring-2` on all interactive elements, matching `Footer.tsx:104-107` |
| Motion | `prefers-reduced-motion` disables the skeleton pulse |
| Zoom | Layout holds at 200% and 320 px width; no horizontal scroll |
| Forms | Search input has a persistent `<label class="sr-only">`; errors are announced, not just coloured |

### 13.2 SEO

- **`app/sitemap.ts`** (new) enumerating `/resources`, 6 faculty pages, 36 department pages, ~800 course pages, plus existing routes.
- **Metadata per page**: `title: "CSC 301 Past Questions — ECCF Academic Vault"`, description built from course title, level, department and years available.
- **JSON-LD** on course pages: `LearningResource` with `learningResourceType: "Exam paper"`, `educationalLevel`, `about`, `isAccessibleForFree: true`, `provider`.
- **Canonical** on every filtered view → the clean path.
- **`robots`**: index the vault. It is public, useful, and the primary organic acquisition channel.
- **Open Graph** image per faculty (static, generated once) so WhatsApp previews look intentional — this is how links will actually spread.

### 13.3 Analytics

There is currently **no analytics at all** in this repo (no GA, no Vercel Analytics, no Sentry). Rather than bolt on a third-party tracker, add **Vercel Web Analytics + Speed Insights**:

- Privacy-friendly, cookieless, no consent banner needed.
- Gives page views, referrers, Core Web Vitals per route.
- Custom events: `resource_search`, `resource_filter`, `resource_download` (id only, no identity).

Success instrumentation:

| Question | Signal |
|---|---|
| Are students finding papers? | `resource_download` / `resource_search` ratio |
| Where do they give up? | Search-with-no-download events, by query |
| Which faculties are underserved? | Coverage-gap card vs download distribution |
| Is it fast? | Speed Insights p75 LCP < 2.0 s, INP < 200 ms |

---

## 14. Observability and operations

### 14.1 What to watch

| Signal | Source | Alert threshold |
|---|---|---|
| Sanity bandwidth | Manage → Usage | **80% of 100 GB** (Sanity emails automatically — confirm the recipient list includes the Academic Lead) |
| Sanity API requests | Manage → Usage | > 10k/day (should be ~0 from visitors; a spike means a caching regression) |
| Document count | Manage → Usage | > 20,000 |
| Vault 5xx rate | Vercel | > 0.1% over 5 min |
| Index freshness | `/api/resources/index` `generatedAt` | > 26 h old during a publish week |
| Upload failure rate | `resourceUploadBatch.failureCount` | > 15% of a batch |
| Webhook delivery | Sanity webhook log | Any non-2xx |

### 14.2 Runbook entries

| Situation | Action |
|---|---|
| Site shows a stale paper | Check webhook log; manually `POST /api/webhooks/sanity`; confirm `revalidateTag` fired |
| Bandwidth alert at 80% | Confirm no proxy was accidentally added; review top downloads; prepare ADR-002 migration decision |
| Malicious PDF reported | `archiveResource` → delete asset → confirm CDN URL 404s (allow up to 30 days for cache, per Sanity docs) |
| Publish the wrong session | Archive, re-upload, republish; do **not** edit a published doc's `session` in place (URLs and filenames embed it) |
| Sanity outage | Vault stays up on cached HTML. Do not "fix" it by making pages dynamic. |

### 14.3 Backup and recovery

- Sanity datasets are versioned server-side; `sanity dataset export production` before the taxonomy migration is mandatory.
- The migration script is idempotent (`setIfMissing`), so a partial run is safe to repeat.
- `docs/` holds the runbook; the vault has no local state to lose.

### 14.4 Cost governance

| Month | Expected bandwidth | Expected bill |
|---|---:|---:|
| Launch month | 20–40 GB | $0 |
| First exam period | 80–140 GB | $0–$12 |
| Steady state (year 1) | 30–60 GB | $0 |

If the bill exceeds $60/month for three consecutive months, ADR-002's migration trigger fires and the decision is revisited with real data rather than fear.

### 14.5 Takedown procedure

1. Receive request via `/connect?tab=contact` or the fellowship email.
2. Academic Lead verifies the claim (course, session, requesting party).
3. `archiveResource` (immediate removal from catalogue) within 48 h.
4. Delete the file asset after 7 days, once the catalogue has revalidated.
5. Record the action in the batch/audit trail with a one-line reason.

---

## 15. Test and acceptance strategy

The repo already has Playwright (`@playwright/test@1.64.1`) and `tests/e2e/`; this plan extends it rather than introducing a new harness.

### 15.1 Unit

| Target | Cases |
|---|---|
| `lib/resources/slug.ts` | `"CSC301"` / `"csc 301"` / `"CSC-301"` → `CSC 301` / `csc-301`; session `"2023/2024"` validation; rejects `"23/24"` |
| `index-builder` | 3,000 synthetic entries produce a manifest + shards; haystack contains code with and without space |
| `assets.paperDownloadUrl` | preserves the hash path; appends `dl`; handles a URL with existing query |
| PDF guard | accepts `%PDF-1.7`; rejects a renamed `.docx`; flags `/JavaScript` |
| RBAC | table-driven: 6 personas × 7 permissions = 42 assertions |

### 15.2 Integration

| Case | Assertion |
|---|---|
| `approveResource` as Assistant | `{ ok: false }`, no publish, clear message |
| `approveResource` as Lead | status `published`, `reviewedBy` set, tag invalidated |
| Double approve | idempotent, no duplicate webhook side-effects |
| Upload 4.1 MB | 413 with the actionable message, no partial document |
| Upload 3.9 MB valid PDF | asset created, doc created, both linked |
| Duplicate SHA-256 | second upload reuses the asset, warns the user |
| Archive then public GET | 404 from the catalogue, asset still resolvable until deleted |

### 15.3 End-to-end (Playwright)

| Spec | Flow |
|---|---|
| `vault-browse.spec.ts` | `/resources` → search `CSC 301` → open course → assert 4 download links with correct `dl` filenames |
| `vault-filters.spec.ts` | Set faculty + level + session → URL reflects state → reload restores → back button restores |
| `vault-deeplink.spec.ts` | Direct load of a department URL (cold, no client nav) renders server-side |
| `vault-a11y.spec.ts` | `@axe-core/playwright` on hub, department and course pages: zero critical/serious |
| `vault-admin.spec.ts` | Assist uploads 3 files → Lead approves → paper appears publicly after revalidation |
| `vault-denied.spec.ts` | Finance role hits `/dashboard/resources` → redirected to `/dashboard?denied=resources` |
| `vault-mobile.spec.ts` | 390×844: filters usable one-handed, download targets ≥ 44 px |

### 15.4 Load test (k6 or Artillery)

```
Stage 1:  0 → 1,000 VUs over 2 min
Stage 2:  hold 5,000 VUs for 10 min
Stage 3:  hold 10,000 VUs for 5 min
Scenarios: 80% GET /resources, 15% GET /api/resources/index, 5% download (3 MB)
```

Acceptance:

- p95 TTFB `/resources` ≤ 300 ms.
- p99 ≤ 800 ms.
- 0 × 5xx.
- Sanity API request count during the test: **0** (verified in Manage → Usage before/after).
- No Vercel function invocations attributable to the browse/download scenarios.

### 15.5 Definition of done

- [ ] All ADRs implemented or explicitly deferred with a recorded reason.
- [ ] 6 faculty + 36 department + ≥ 200 course pages generated at build.
- [ ] `sitemap.xml` includes every public vault route.
- [ ] axe: zero critical/serious on hub, department, course.
- [ ] Load test passes at 2× target concurrency.
- [ ] RBAC matrix verified for all six personas.
- [ ] Webhook revalidation proven end-to-end (publish in Studio → visible on site ≤ 60 s).
- [ ] Runbook and takedown SOP written.
- [ ] Bandwidth and document usage recorded as a baseline in `docs/`.

---

## 16. Delivery plan

Estimates assume one competent Next.js/Sanity developer working part-time alongside other duties. Convert at your own rate; the ordering matters more than the numbers.

### Phase 0 — Foundations (2.5 days)

| Task | Est. |
|---|---:|
| `sanity dataset export` backup | 0.25 d |
| Write and run `migrate-faculty.mjs` (6 faculties + 36 refs) | 0.75 d |
| Add `faculty`, `course`, `academicResource`, `resourceUploadBatch` schemas + register | 1.0 d |
| Deploy Studio, verify desk structure, seed 2 sample resources by hand | 0.5 d |

**Exit:** a hand-created resource is visible in Studio with correct references.

### Phase 1 — Public read surface (4 days)

| Task | Est. |
|---|---:|
| `app/(vault)/layout.tsx` + `/resources` hub | 1.0 d |
| Faculty / department / course pages + `generateStaticParams` | 1.0 d |
| `index-builder` + `/api/resources/index` + client filtering | 1.0 d |
| Download buttons, empty/error states, mobile pass | 0.75 d |
| Navbar / footer / launcher links | 0.25 d |

**Exit:** a real, fast, public vault with ~20 hand-entered papers.

### Phase 2 — Admin vault (5 days)

| Task | Est. |
|---|---:|
| RBAC section + predicates + permission branches | 0.75 d |
| Nav entry + page shell + 5 tab layout | 0.5 d |
| Library table + `RecordSheet` editor | 1.0 d |
| `/api/resources/upload` (validation, sanitise, dedupe) | 1.0 d |
| Bulk wizard (drop → defaults → table → progress → result) | 1.5 d |
| Review queue + approve/reject + audit fields | 0.75 d |

**Exit:** the Academic Team can ingest a department's papers without touching Studio.

### Phase 3 — Cache, invalidation, SEO (2.5 days)

| Task | Est. |
|---|---:|
| `unstable_cache` + tags on catalogue and index | 0.5 d |
| `/api/webhooks/sanity` + secret + constant-time compare | 0.5 d |
| `sitemap.ts`, metadata, JSON-LD, canonicals | 0.75 d |
| `next.config.mjs` headers + middleware `pdf` exclusion | 0.25 d |
| Fix preview secret (F10) | 0.5 d |

**Exit:** publish-to-live ≤ 60 s, everything indexed, no anonymous Sanity reads.

### Phase 4 — Hardening and launch (3 days)

| Task | Est. |
|---|---:|
| Playwright specs (7) | 1.25 d |
| k6 load test + tuning | 0.5 d |
| Analytics + alerts | 0.25 d |
| Bulk-load the real corpus with the Academic Team | 0.75 d |
| Runbook, takedown SOP, handover session | 0.25 d |

**Exit:** live, measured, documented.

### Total

**≈ 17 developer-days** (3.5 working weeks at 5 d/week) for Phases 0–4.

### Optional Phase 5 (only if triggered)

| Item | Trigger | Est. |
|---|---|---:|
| Cloudflare Worker upload proxy | > 5% uploads rejected for size | 1.5 d |
| R2 storage migration | ADR-002 trigger | 4 d |
| Download counters (Upstash) | Explicit product request | 1 d |
| PDF full-text search | Corpus > 20k or explicit request | 5 d |

### Dependency graph

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  axisFormat  %d %b
  section Foundations
  Backup + faculty migration   :a1, 2027-01-11, 2d
  Schemas + Studio deploy      :a2, after a1, 2d
  section Public
  Vault layout + hub           :b1, after a2, 2d
  Faculty/department/course    :b2, after b1, 2d
  Index + filtering            :b3, after b1, 2d
  section Admin
  RBAC + shell                 :c1, after b2, 1d
  Library + editor             :c2, after c1, 2d
  Upload route                 :c3, after c1, 1d
  Bulk wizard                  :c4, after c3, 2d
  Review queue                 :c5, after c2, 1d
  section Launch
  Cache + webhook + SEO        :d1, after c5, 3d
  Tests + load + bulk load     :d2, after d1, 3d
```

---

## 17. Risk register

| # | Risk | P | I | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | Bandwidth exceeds 100 GB during first exam period | Med | Low | $0.30/GB overage is cheap; alert at 80%; ADR-002 trigger documented | Lead |
| R2 | Document count approaches 25k | Low | Med | ADR-003 bundle model; monitor monthly; prune `aiSearchCache` | Dev |
| R3 | >4 MB scans rejected by upload cap | Med | Med | Compression guidance; Studio fallback; Phase 5 Worker | Dev |
| R4 | Assistant cannot sign in (`isExecutive` gate) | **Med** | **High** | **Verify with a fixture in Phase 0**, before building | Dev |
| R5 | Faculty/department taxonomy drift already in data | Med | Med | Migration aborts on unmatched strings rather than guessing; `facultyRef` required | Dev |
| R6 | Someone "fixes" the vault by adding `force-dynamic` | Med | High | Comment in the layout, a Playwright assertion on cache headers, and a line in the runbook | Dev |
| R7 | Copyright complaint | Med | Med | Takedown SOP (§14.5), `archived` state | Lead |
| R8 | Malicious PDF from a compromised account | Low | High | Magic bytes, token scan, review queue, `nosniff` | Dev |
| R9 | Poor metadata makes search useless | **High** | **High** | Filename inference, course autocomplete, review queue, coverage-gap KPI | Lead |
| R10 | Sanity schema drift (frontend types vs backend) | Med | Low | Types are hand-maintained (`types/index.ts` already warns); add the 4 new types to the sync comment | Dev |
| R11 | No CI — regressions ship | Med | Med | Add a GitHub Actions job running `next build` + Playwright; not strictly in scope but recommended | Dev |

**R9 is the risk that actually kills this project.** A fast vault full of badly named files is worthless. The bulk wizard's inference and the review queue exist primarily to defend metadata quality, not throughput.

---

## 18. Open decisions for sign-off

| # | Question | Options | Recommendation |
|---|---|---|---|
| O1 | Who approves a paper — Lead only, or Lead + one CSGB? | Single or dual key | **Lead only**, with CSGB able to archive. Faster, and CSGB reviews monthly. |
| O2 | Should students be able to *request* a missing paper? | `mailto:` / `/connect` form / no | **`/connect?tab=contact` deep link** — no new form, no new table. |
| O3 | Do we publish marking schemes alongside papers? | Yes / separate tab / no | **Yes**, as `resourceType: 'Marking Scheme'`, same course page. |
| O4 | Retention for `resourceUploadBatch` | Keep forever / prune at 2 y | **Prune at 2 years.** |
| O5 | Do we expose download counts publicly? | Yes / admin-only / never | **Never publicly.** Vanity metric that invites gaming. |
| O6 | Is `/resources` exempt from the maintenance switch? | Exempt / switchable | **Exempt** (ADR-009). |
| O7 | Confirm the 6 faculty names match current university structure | — | Needs the Academic Lead's confirmation before migration. |
| O8 | Do we seed historical sessions (pre-2019) or start from 2019/2020? | All / 2019+ | **2019/2020 onward.** Older papers are rarely digitised. |

---

## Appendix A — Environment variables

None of these are secrets in the client; all are server-only.

| Variable | New? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | — | existing |
| `NEXT_PUBLIC_SANITY_DATASET` | — | existing |
| `SANITY_READ_TOKEN` | — | existing; used by `sanityCatalogClient` |
| `SANITY_WRITE_TOKEN` | — | existing; used by upload + actions |
| `SANITY_RESOURCE_WEBHOOK_SECRET` | **new** | ≥ 32 bytes; signing key for the publish webhook |
| `SANITY_PREVIEW_SECRET` | **new** | fixes F10 |
| `RESOURCE_UPLOAD_MAX_BYTES` | **new, optional** | default `4194304`; lets ops tighten without a deploy |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | optional | only if download counters ship |

---

## Appendix B — GROQ reference

```groq
-- 1. Public catalogue (index build)
*[_type == "academicResource" && status == "published" && isActive == true]
  | order(sortKey desc) { ... }        -- see §11.4

-- 2. Faculty page
*[_type == "department" && facultyRef._ref == $facultyId && isActive == true]
  | order(order asc) { name, "slug": slug.current, "courseCount": count(*[_type=="course" && references(^._id)]) }

-- 3. Course page (all sessions for one course)
*[_type == "academicResource" && course._ref == $courseId && status == "published"]
  | order(session desc) { session, semester, resourceType, papers[]{ label, "url": file.asset->url } }

-- 4. Coverage gaps (dashboard)
*[_type == "department" && isActive == true] {
  name,
  "courses": count(*[_type=="course" && references(^._id)]),
  "published": count(*[_type=="academicResource" && references(^._id) && status=="published"]),
  "sessions": array::unique(*[_type=="academicResource" && references(^._id) && status=="published"].session)
} | order(published asc)

-- 5. Review queue
*[_type == "academicResource" && status == "pending_review"]
  | order(_createdAt asc) {
      _id, title, "code": course->code, session, semester,
      "uploader": uploadedByName, _createdAt,
      "papers": papers[]{ label, "bytes": file.asset->size }
    }
```

---

## Appendix C — Upload contract

**`POST /api/resources/upload`**

| Part | Value |
|---|---|
| Auth | Clerk session + `resources:upload` |
| Content-Type | `multipart/form-data` |
| Body | `file` (binary), `batchId` (string, optional) |
| Max size | 4,194,304 bytes |
| Runtime | Node (`export const runtime = 'nodejs'`, `maxDuration = 60`) |

**200**

```json
{
  "ok": true,
  "assetId": "file-<sha1>-pdf",
  "url": "https://cdn.sanity.io/files/ynnot4j0/production/<sha1>.pdf",
  "bytes": 1284096,
  "sha256": "…",
  "pageCount": 4,
  "duplicate": false
}
```

**Errors**

| Status | Code | Message shown |
|---|---|---|
| 401 | `unauthenticated` | "Please sign in again." |
| 403 | `forbidden` | "You don't have permission to upload resources." |
| 413 | `too_large` | "This file is 5.2 MB. Compress it below 4 MB, or ask the Academic Lead to upload it from Studio." |
| 415 | `not_pdf` | "Only PDF files can be added to the vault." |
| 422 | `unsafe_pdf` | "This PDF contains embedded scripts and was blocked." |
| 429 | `rate_limited` | "Too many uploads. Try again in a few minutes." |
| 502 | `upstream` | "Sanity didn't accept the file. Retry, and if it persists, report it." |

---

## Appendix D — File-change map

Consolidated from §5.4, ordered by dependency so the implementer can work top-down.

```
1. eccf-backend/schemaTypes/faculty.ts                    NEW
2. eccf-backend/schemaTypes/course.ts                     NEW
3. eccf-backend/schemaTypes/academicResource.ts           NEW
4. eccf-backend/schemaTypes/resourceUploadBatch.ts        NEW
5. eccf-backend/schemaTypes/department.ts                 EDIT  (+ facultyRef)
6. eccf-backend/schemaTypes/index.ts                      EDIT  (register 4)
7. eccf-backend/structure.ts                              EDIT  (vault group)
8. scripts/migrate-faculty.mjs                            NEW   (one-off)
9. lib/sanity.ts                                          EDIT  (+ sanityCatalogClient)
10. lib/resources/{types,queries,slug,index-builder,assets,upload-client}.ts   NEW
11. lib/dashboard/rbac.ts                                 EDIT  (section, perms, predicates)
12. lib/dashboard/queries.ts                              EDIT  (dashboard reads)
13. app/api/resources/{upload,index,track}/route.ts       NEW
14. app/api/webhooks/sanity/route.ts                      NEW
15. app/actions/{resource-actions,resource-bulk-actions}.ts NEW
16. app/(vault)/layout.tsx                                NEW
17. app/(vault)/resources/**                              NEW  (4 pages + states)
18. app/(dashboard)/dashboard/resources/**                NEW  (page + loading)
19. components/resources/**                               NEW
20. components/dashboard/resources/**                     NEW
21. components/dashboard/shell/nav-items.ts               EDIT
22. components/layout/{Navbar,Footer,TheLauncher}.tsx     EDIT
23. app/sitemap.ts                                        NEW
24. middleware.ts                                         EDIT  (pdf exclusion)
25. next.config.mjs                                       EDIT  (headers)
```

---

## Appendix E — Glossary

| Term | Meaning |
|---|---|
| **Session** | Academic year, written `2023/2024`. The "year by year" sort key. |
| **Paper** | One PDF — a single exam sitting or marking scheme. |
| **Resource** | A set of papers for one course + level + session + type. The unit users see as a row. |
| **Level** | `100`–`600`. Stored as a string, matching `worker.level`. |
| **ISR** | Incremental Static Regeneration — pages rebuilt in the background, served from cache. |
| **Tag revalidation** | `revalidateTag('resources')` invalidates every cache entry carrying that tag. |
| **Content Lake** | Sanity's queryable document store (`api.sanity.io`). The thing to keep out of the request path. |
| **Asset CDN** | `cdn.sanity.io`. Google-fronted, immutable, hash-addressed. The thing to put in the request path. |
| **Hotlink** | Another site embedding your PDF URL, consuming your bandwidth. Accepted here. |

---

**End of document.** Nothing in this SDD has been implemented. The next action is sign-off on §18 Open Decisions, followed by Phase 0's dataset export and faculty migration.
