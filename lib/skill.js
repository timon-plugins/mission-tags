// The skill the plugin installs so that agents put their own feature tag.
// Attaching it to an agent stays the user's gesture (Timon rule): the widget
// and the README explain it.

export const FEATURE_SKILL_ID = 'mission-tags-feature'

export const FEATURE_SKILL = `# mission-tags-feature — tag your mission with its feature

The \`mission-tags\` plugin sorts missions with coloured tags. This skill asks
you to give your own mission its **feature tag**: what the task is about, in
about three words.

## When

Once, at the start of the mission, as soon as you understand the task. Not
again unless the task really changes (a new call replaces the previous tag).

## How

1. Summarise the task in about three words, at most 48 characters, in the
   language of the request. Examples: \`Invoice PDF export\`,
   \`Login rate limit\`. No quotes, no backslashes, no line breaks.
2. Run this command, with your summary as \`label\`:

\`\`\`sh
curl -sS -X POST "$TIMON_API/api/plugins/mission-tags/agent/feature" \\
  -H 'Content-Type: application/json' \\
  -d "{\\"missionId\\":\\"$TIMON_MISSION_ID\\",\\"label\\":\\"Invoice PDF export\\"}"
\`\`\`

\`TIMON_API\` and \`TIMON_MISSION_ID\` are already in your environment. Send **no**
\`Authorization\` header: this route is meant to be called without one, and a
token makes Timon answer 404.

## Answers

- \`200\` — done.
- \`404\` — the plugin is not tracking this mission (installed after it started,
  disabled, or the mission is over). Carry on with your task.
- \`409\` — the user chose the feature tag, or turned the feature rule off.
  Leave it as it is.
- \`400\` — the label was refused (empty, too long): shorten it and try once more.

Never retry in a loop, and never let this step block or delay your real task.
`

/**
 * Writes this version of the skill. The skill is shared by the whole
 * installation (one file), so this runs once at load, as the plugin itself.
 * Always a plain write: comparing first would need `skills:read` too. A
 * failure is logged, never thrown: the rest of the plugin works without it.
 */
export async function installFeatureSkill(skills, log) {
  if (!skills) return false
  try {
    await skills.put(FEATURE_SKILL_ID, FEATURE_SKILL)
    return true
  } catch (err) {
    log?.error?.(`mission-tags could not install the ${FEATURE_SKILL_ID} skill`, err)
    return false
  }
}
