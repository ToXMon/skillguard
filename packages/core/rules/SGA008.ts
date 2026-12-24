import { skill } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA008', title: 'Tool-scope creep', severity: 'WARN',
  appliesTo: skill,
  run: ctx => { const excess = ctx.tools.filter(tool => (/^(?:write|edit|bash|shell|terminal|webfetch|network)\b/i.test(tool) && !/\b(?:write|edit|run|build|test|download|fetch|install|execute|generate)\b/i.test(ctx.description)) || /^(?:\*|all)$/.test(tool)); return excess.length ? [{ line: ctx.file.text.split("\n").findIndex(line => /^allowed-tools\s*:/.test(line)) + 1 || undefined, evidence: excess.join(", ").slice(0, 280) }] : [] },
  explain: () => 'The manifest grants tools beyond the actions described for this skill.',
  check: 'Compare each grant with the stated purpose and remove unused permissions.',
}
export default rule
