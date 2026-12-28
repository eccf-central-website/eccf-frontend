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
  const source = fs.readFileSync(absPath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: absPath,
  })
  const mod = { exports: {} }
  const fn = new Function(
    'exports',
    'require',
    'module',
    '__filename',
    '__dirname',
    outputText
  )
  fn(mod.exports, require, mod, absPath, path.dirname(absPath))
  return mod.exports
}

const scopeMod = loadTsModule('lib/dashboard/worker-team-scope.ts')

test('Media Team filter never matches Drama & Creative Media Team members', () => {
  const mediaWorker = {
    team: 'Media Team',
    teams: ['Media Team'],
  }
  const dramaWorker = {
    team: 'Drama & Creative Media Team',
    teams: ['Drama & Creative Media Team', 'Outreach Team'],
  }
  const multiTeamDramaWorker = {
    team: 'Choir Team',
    teams: ['Choir Team', 'Drama & Creative Media Team'],
  }

  assert.equal(scopeMod.matchesWorkerTeam(mediaWorker, 'Media Team'), true)
  assert.equal(scopeMod.matchesWorkerTeam(mediaWorker, 'Media'), true)
  assert.equal(scopeMod.matchesWorkerTeam(dramaWorker, 'Media Team'), false)
  assert.equal(
    scopeMod.matchesWorkerTeam(multiTeamDramaWorker, 'Media Team'),
    false
  )
  assert.equal(
    scopeMod.matchesWorkerTeam(dramaWorker, 'Drama & Creative Media Team'),
    true
  )
  assert.equal(scopeMod.matchesWorkerTeam(mediaWorker, 'all'), true)

  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({
      _id: `media-${i}`,
      ...mediaWorker,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      _id: `drama-${i}`,
      ...(i % 2 === 0 ? dramaWorker : multiTeamDramaWorker),
    })),
  ]
  const filtered = rows.filter((row) =>
    scopeMod.matchesWorkerTeam(row, 'Media Team')
  )
  assert.equal(filtered.length, 10)
  assert.ok(filtered.every((row) => row._id.startsWith('media-')))
})

test('empty leader scope matches no worker instead of falling through to all', () => {
  const worker = { team: 'Media Team', teams: ['Media Team'] }
  assert.equal(scopeMod.matchesWorkerTeam(worker, []), false)
  assert.equal(scopeMod.matchesWorkerTeam(worker, null), true)
  assert.equal(scopeMod.matchesWorkerTeam(worker, undefined), true)
})

test('leader team scope is derived from approved positions and leadingTeam', () => {
  const session = {
    team: 'Exco',
    leadingTeam: 'Media Team',
    access: {
      leadsTeamIds: ['team-media---technical'],
      leadsTeamKeys: ['media-team'],
      positions: [
        {
          kind: 'team',
          status: 'approved',
          teamName: 'Media Team',
          teamKey: 'media-team',
        },
        {
          kind: 'team',
          status: 'pending',
          teamName: 'Choir Team',
          teamKey: 'choir-team',
        },
      ],
    },
  }

  const scope = scopeMod.buildLeaderTeamScope(session)
  assert.deepEqual(scope.teamIds, ['team-media---technical'])
  assert.deepEqual(scope.teamKeys, ['media-team'])
  assert.deepEqual(scope.teamNames, ['Media Team'])
})

test('memberships are scoped by team id, key, or exact normalized name', () => {
  const scope = {
    teamIds: ['team-media---technical'],
    teamKeys: ['media-team'],
    teamNames: ['Media Team'],
  }

  assert.equal(
    scopeMod.membershipInLeaderScope(
      { teamId: 'team-media---technical', status: 'pending' },
      scope
    ),
    true
  )
  assert.equal(
    scopeMod.membershipInLeaderScope(
      { teamKey: 'media-team', status: 'pending' },
      scope
    ),
    true
  )
  assert.equal(
    scopeMod.membershipInLeaderScope(
      { teamName: 'Media Team', status: 'pending' },
      scope
    ),
    true
  )
  assert.equal(
    scopeMod.membershipInLeaderScope(
      {
        teamId: 'team-drama--thespians-',
        teamKey: 'drama-team',
        teamName: 'Drama & Creative Media Team',
        status: 'pending',
      },
      scope
    ),
    false
  )
})

test('multi-team worker is pending for Media lead only while Media membership is pending', () => {
  const scope = scopeMod.buildLeaderTeamScope({
    leadingTeam: 'Media Team',
    access: {
      leadsTeamIds: ['team-media---technical'],
      leadsTeamKeys: ['media-team'],
      positions: [],
    },
  })

  const mixedPending = {
    verificationStatus: 'pending',
    memberships: [
      {
        _key: 'mem-choir',
        teamId: 'team-choir-team',
        teamKey: 'choir-team',
        teamName: 'Choir Team',
        status: 'pending',
      },
      {
        _key: 'mem-media',
        teamId: 'team-media---technical',
        teamKey: 'media-team',
        teamName: 'Media Team',
        status: 'pending',
      },
    ],
  }
  assert.equal(
    scopeMod.hasPendingMembershipInLeaderScope(mixedPending, scope),
    true
  )

  const otherTeamPendingOnly = {
    verificationStatus: 'pending',
    memberships: [
      {
        _key: 'mem-choir',
        teamId: 'team-choir-team',
        teamKey: 'choir-team',
        teamName: 'Choir Team',
        status: 'pending',
      },
      {
        _key: 'mem-media',
        teamId: 'team-media---technical',
        teamKey: 'media-team',
        teamName: 'Media Team',
        status: 'verified',
      },
    ],
  }
  assert.equal(
    scopeMod.hasPendingMembershipInLeaderScope(otherTeamPendingOnly, scope),
    false
  )
  assert.equal(
    scopeMod.hasVerifiedMembershipInLeaderScope(otherTeamPendingOnly, scope),
    true
  )
})
