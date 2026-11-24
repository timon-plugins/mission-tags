// Auto-tagging rules (HANDOFF section 3). Pure functions: no I/O, no Timon API.

import { NAME_MAX } from './validate.js'

/** A whole leading `[…]` prefix: `[ACME-BACKEND] Add…` → `ACME-BACKEND`. */
const PROJECT_RE = /^\s*\[([^[\]]+)\]/

/** A tag name the store accepts, or null (empty, too long, control characters). */
function cleanName(raw) {
  if (typeof raw !== 'string') return null
  const name = raw.replace(/\s+/g, ' ').trim()
  if (!name || [...name].length > NAME_MAX) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return null
  return name
}

/** Project tag of a title, in capitals, or null when the title has no `[…]` prefix. */
export function projectFromTitle(title) {
  if (typeof title !== 'string') return null
  const match = PROJECT_RE.exec(title)
  return match ? cleanName(match[1].toLocaleUpperCase('en')) : null
}

/**
 * Agent tag of an agent name: the part after the last dot, in CamelCase.
 * `acme-web.coder` → `Coder`, `acme.code-reviewer` → `CodeReviewer`.
 */
export function agentFromName(agentName) {
  if (typeof agentName !== 'string') return null
  const last = agentName.slice(agentName.lastIndexOf('.') + 1)
  const words = last.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.length === 0) return null
  return cleanName(words.map((w) => w.charAt(0).toLocaleUpperCase('en') + w.slice(1)).join(''))
}

/**
 * Rule tags of a mission or a task: `[{ kind: 'project' | 'agent', name }]`.
 * No prefix → no project tag; no agent → no agent tag. Never throws.
 */
export function titleToTags(title, agentName) {
  const out = []
  const project = projectFromTitle(title)
  if (project) out.push({ kind: 'project', name: project })
  const agent = agentFromName(agentName)
  if (agent) out.push({ kind: 'agent', name: agent })
  return out
}
