// Pure rule engine (HANDOFF section 3). Reference titles kept verbatim; agents are fictitious.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { titleToTags, projectFromTitle, agentFromName } from '../lib/rules.js'

test('reference example 1: whole bracket prefix + agent after the last dot', () => {
  assert.deepEqual(titleToTags('[TSS-BACKEND] Add MCP endpoint to checkin a guest', 'acme-backend.coder'), [
    { kind: 'project', name: 'TSS-BACKEND' },
    { kind: 'agent', name: 'Coder' },
  ])
})

test('reference example 2: the whole prefix, not its first part', () => {
  assert.deepEqual(titleToTags('[TSS-WEBSITE] website booking form final check', 'acme-website.reviewer'), [
    { kind: 'project', name: 'TSS-WEBSITE' },
    { kind: 'agent', name: 'Reviewer' },
  ])
})

test('no [prefix] in the title: no project tag, no error', () => {
  assert.deepEqual(titleToTags('Fix the login page', 'acme.coder'), [{ kind: 'agent', name: 'Coder' }])
  assert.deepEqual(titleToTags(null, 'acme.coder'), [{ kind: 'agent', name: 'Coder' }])
  assert.deepEqual(titleToTags(undefined, undefined), [])
})

test('project prefix: capitals, leading spaces, only at the start, sane length', () => {
  assert.equal(projectFromTitle('[acme-web] form'), 'ACME-WEB')
  assert.equal(projectFromTitle('   [Acme  Web]  form'), 'ACME WEB')
  assert.equal(projectFromTitle('form [ACME]'), null)
  assert.equal(projectFromTitle('[] empty'), null)
  assert.equal(projectFromTitle('[   ] blank'), null)
  assert.equal(projectFromTitle('[unclosed title'), null)
  assert.equal(projectFromTitle(`[${'X'.repeat(49)}] too long`), null)
  assert.equal(projectFromTitle(`[${'X'.repeat(48)}] fits`), 'X'.repeat(48))
  assert.equal(projectFromTitle(42), null)
})

test('agent name: part after the last dot, CamelCase', () => {
  assert.equal(agentFromName('acme-web.coder'), 'Coder')
  assert.equal(agentFromName('acme.code-reviewer'), 'CodeReviewer')
  assert.equal(agentFromName('acme.team.code_reviewer'), 'CodeReviewer')
  assert.equal(agentFromName('coder'), 'Coder')
  assert.equal(agentFromName('acme.'), null)
  assert.equal(agentFromName(''), null)
  assert.equal(agentFromName(null), null)
})
