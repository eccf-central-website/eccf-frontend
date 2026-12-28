import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..', '..')
const require = createRequire(path.join(repoRoot, 'package.json'))
const ts = require('typescript')

function loadTsModule(relPath) {
  const absPath = path.join(repoRoot, relPath)
  const source = fs
    .readFileSync(absPath, 'utf8')
    .replace(/^\s*import\s+['"]server-only['"]\s*;?\s*$/gm, '')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: absPath,
  })
  const mod = { exports: {} }
  const localRequire = (specifier) => {
    if (specifier === '@/lib/teams') return loadTsModule('lib/teams.ts')
    if (specifier === '@/lib/dashboard/attendance-constants') {
      return loadTsModule('lib/dashboard/attendance-constants.ts')
    }
    if (specifier === './rbac') return loadTsModule('lib/dashboard/rbac.ts')
    if (specifier === './access') return loadTsModule('lib/dashboard/access.ts')
    if (specifier === './worker-team-scope') {
      return loadTsModule('lib/dashboard/worker-team-scope.ts')
    }
    return require(specifier)
  }
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', outputText)
  fn(mod.exports, localRequire, mod, absPath, path.dirname(absPath))
  return mod.exports
}

const accessMod = loadTsModule('lib/dashboard/access.ts')
const rbac = loadTsModule('lib/dashboard/rbac.ts')
const queries = loadTsModule('lib/dashboard/queries.ts')

test('derives leadingTeam and team from approved team position when legacy fields are null', () => {
  const worker = {
    _id: 'worker-deco-lead',
    fullName: 'Decoration Lead',
    email: 'deco.lead@example.com',
    team: null,
    teams: null,
    leadingTeam: null,
    positions: [
      {
        _key: 'pos-deco',
        kind: 'team',
        team: { _id: 'team-decoration-team', name: 'Decoration Team', key: 'decoration' },
        teamName: 'Decoration Team',
        rank: 'lead',
        status: 'approved',
      },
    ],
    memberships: [
      {
        _key: 'mem-prayer',
        team: { _id: 'team-prayer-team', name: 'Prayer Team', key: 'prayer' },
        status: 'verified',
      },
      {
        _key: 'mem-media',
        team: { _id: 'team-media---technical', name: 'Media Team', key: 'media-team' },
        status: 'verified',
      },
      {
        _key: 'mem-deco',
        team: { _id: 'team-decoration-team', name: 'Decoration Team', key: 'decoration' },
        status: 'verified',
      },
    ],
  }

  const access = accessMod.deriveAccess(worker)
  const teamFields = accessMod.deriveSessionTeamFields(worker, access)
  const session = {
    id: worker._id,
    role: 'team_lead',
    team: teamFields.team,
    teams: teamFields.teams,
    leadingTeam: teamFields.leadingTeam,
    excoPosition: access.titles[0],
    access,
  }

  assert.equal(access.isExecutive, true)
  assert.deepEqual(access.leadsTeamIds, ['team-decoration-team'])
  assert.deepEqual(access.leadsTeamKeys, ['decoration'])
  assert.equal(teamFields.leadingTeam, 'Decoration Team')
  assert.equal(teamFields.team, 'Decoration Team')
  assert.deepEqual(teamFields.teams, [])
  assert.equal(rbac.isMediaTeam(session), false)
  assert.equal(rbac.isTeamScoped('team_lead', session), true)
})

test('prefers lead rank over assistant rank and ignores generic Exco team fallback', () => {
  const worker = {
    _id: 'worker-multi-pos',
    team: 'Exco',
    teams: [],
    leadingTeam: undefined,
    positions: [
      {
        _key: 'pos-asst',
        kind: 'team',
        teamName: 'Ushering Team',
        teamKey: 'ushering',
        rank: 'assistant',
        status: 'approved',
      },
      {
        _key: 'pos-lead',
        kind: 'team',
        teamName: 'Decoration Team',
        teamKey: 'decoration',
        rank: 'lead',
        status: 'approved',
      },
    ],
  }

  const access = accessMod.deriveAccess(worker)
  const teamFields = accessMod.deriveSessionTeamFields(worker, access)
  assert.equal(teamFields.leadingTeam, 'Decoration Team')
  assert.equal(teamFields.team, 'Decoration Team')
})

test('falls back to Exco with undefined leadingTeam when worker has no approved team position', () => {
  const worker = {
    _id: 'worker-hall-rep',
    team: null,
    teams: null,
    leadingTeam: null,
    positions: [{ _key: 'pos-hall', kind: 'hall', hall: 'Hall 2', rank: 'lead', status: 'approved' }],
  }

  const access = accessMod.deriveAccess(worker)
  const teamFields = accessMod.deriveSessionTeamFields(worker, access)
  assert.equal(teamFields.leadingTeam, undefined)
  assert.equal(teamFields.team, 'Exco')
  assert.deepEqual(teamFields.teams, [])
})

test('queries include memberships filtering and scoped pending attention checks', () => {
  assert.match(queries.PEOPLE_STATS_QUERY, /memberships\[/)
  assert.match(
    queries.DASHBOARD_WORKERS_QUERY,
    /select\(count\(memberships\) > 0 => memberships\[\]\{ "name": coalesce\(team->name, teamName\) \}\.name\)/
  )
  assert.match(queries.DASHBOARD_NAV_ATTENTION_QUERY, /\$team != null && \(/)
})

test('team queries use exact normalized matching, never GROQ match token search', () => {
  for (const [name, query] of [
    ['DASHBOARD_WORKERS_QUERY', queries.DASHBOARD_WORKERS_QUERY],
    ['DASHBOARD_ATTENDANCE_QUERY', queries.DASHBOARD_ATTENDANCE_QUERY],
    ['PEOPLE_STATS_QUERY', queries.PEOPLE_STATS_QUERY],
    ['DASHBOARD_NAV_ATTENTION_QUERY', queries.DASHBOARD_NAV_ATTENTION_QUERY],
  ]) {
    assert.doesNotMatch(query, /match \$team/, `${name} still uses match $team`)
    assert.doesNotMatch(query, /match \$cleanTeam/, `${name} still uses match $cleanTeam`)
    assert.doesNotMatch(query, /\$team in (memberships|teams)/, `${name} still uses substring-in check`)
  }
  assert.match(queries.DASHBOARD_WORKERS_QUERY, /lower\(coalesce\(team->name, teamName\)\) == lower\(\$team\)/)
  assert.match(queries.PEOPLE_STATS_QUERY, /lower\(coalesce\(team->name, team\)\) == lower\(\$team\)/)
  assert.match(queries.DASHBOARD_NAV_ATTENTION_QUERY, /count\(memberships\[status == "pending" && \(/)
})

test('Media Team role checks exclude Drama & Creative Media Team leads', () => {
  const dramaLead = {
    team: 'Drama & Creative Media Team',
    teams: ['Drama & Creative Media Team'],
    leadingTeam: 'Drama & Creative Media Team',
    excoPosition: 'Drama & Creative Media Team Lead',
  }
  const mediaLead = {
    team: 'Media Team',
    teams: [],
    leadingTeam: 'Media Team',
    excoPosition: 'Media Team Lead',
  }

  assert.equal(rbac.isMediaTeam(dramaLead), false)
  assert.equal(rbac.isMediaTeam(mediaLead), true)

  const dramaAccess = accessMod.deriveAccess({
    _id: 'worker-drama-lead',
    fullName: 'Drama Lead',
    email: 'drama.lead@example.com',
    leadingTeam: null,
    team: null,
    teams: null,
    positions: [
      {
        _key: 'pos-drama',
        kind: 'team',
        team: {
          _id: 'team-drama--thespians-',
          name: 'Drama & Creative Media Team',
          key: 'drama-team',
        },
        teamName: 'Drama & Creative Media Team',
        teamKey: 'drama-team',
        rank: 'lead',
        status: 'approved',
      },
    ],
  })
  assert.equal(dramaAccess.isMedia, false)

  const mediaAccess = accessMod.deriveAccess({
    _id: 'worker-media-lead',
    fullName: 'Media Lead',
    email: 'media.lead@example.com',
    leadingTeam: null,
    team: null,
    teams: null,
    positions: [
      {
        _key: 'pos-media',
        kind: 'team',
        team: {
          _id: 'team-media---technical',
          name: 'Media Team',
          key: 'media-team',
        },
        teamName: 'Media Team',
        rank: 'lead',
        status: 'approved',
      },
    ],
  })
  assert.equal(mediaAccess.isMedia, true)
})
