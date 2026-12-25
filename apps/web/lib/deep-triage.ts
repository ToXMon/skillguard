import type { Finding, Report, SkillFile } from '@skillguard/core'

export type DeepTriageResult = {
  findings: Finding[]
  notes: string[]
  summary?: string
}

const skillPath = /(?:^|\/)SKILL\.md$/i

export async function runDeepTriage(
  files: SkillFile[],
  report: Report,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<DeepTriageResult> {
  const apiKey = process.env.SKILLGUARD_LLM_API_KEY?.trim()
  if (!apiKey) {
    return {
      findings: [],
      notes: ['Deep triage is not configured on this instance (SKILLGUARD_LLM_API_KEY unset). Deterministic findings were not changed.'],
    }
  }
  const baseUrl = (process.env.SKILLGUARD_LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')
  const model = process.env.SKILLGUARD_LLM_MODEL || 'gpt-4o-mini'
  const skill = files.find(file => skillPath.test(file.path))
  const flagged = report.findings.filter(f => !f.suppressed).slice(0, 8)
  const snippets = flagged.map(f => {
    const file = files.find(item => item.path === f.path)
    const line = f.line ?? 1
    const body = file?.text.split(/\r?\n/).slice(Math.max(0, line - 2), line + 2).join('\n') ?? f.evidence
    return f.id + ' @ ' + f.path + ':' + line + '\n' + body.slice(0, 500)
  }).join('\n---\n')
  const prompt = [
    'You are a fail-closed security analyst for AI agent skills.',
    'Deterministic scanner already produced the findings below. You may ONLY add advisory LLM findings for subtle social engineering or obfuscated intent.',
    'Never downgrade severity, never remove findings, never contradict AVOID/FAIL.',
    'Reply JSON: { "summary": string, "advisories": [ { "title": string, "why": string, "path"?: string } ] }',
    'SKILL.md:',
    (skill?.text || '').slice(0, 6000),
    'Existing findings/snippets:',
    snippets || '(none)',
  ].join('\n\n')

  const fetchImpl = options.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Return only valid JSON for SkillGuard deep triage.' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) {
      return { findings: [], notes: ['Deep triage LLM call failed (HTTP ' + response.status + '). Deterministic findings unchanged.'] }
    }
    const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    const content = body.choices?.[0]?.message?.content || '{}'
    const parsed = JSON.parse(content) as { summary?: string; advisories?: Array<{ title?: string; why?: string; path?: string }> }
    const findings: Finding[] = (parsed.advisories || []).slice(0, 5).map(item => ({
      id: 'LLM',
      title: item.title || 'Deep triage advisory',
      severity: 'WARN' as const,
      path: item.path || skill?.path || 'SKILL.md',
      evidence: 'LLM advisory',
      why: item.why || 'Semantic triage flagged potential social-engineering or obfuscated intent.',
      check: 'Treat as advisory only. Deterministic FAIL/AVOID findings still apply.',
    }))
    return {
      findings,
      notes: ['Deep triage (fail-closed) appended ' + findings.length + ' advisory finding(s). Deterministic findings were not downgraded.'],
      summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 1000) : undefined,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    return { findings: [], notes: ['Deep triage unavailable (' + message + '). Deterministic findings unchanged.'] }
  }
}

/** Hard invariant helper used by tests and API: deep triage never removes/downgrades deterministic findings. */
export function mergeFailClosed(report: Report, triage: DeepTriageResult): Report {
  const findings = [...report.findings, ...triage.findings]
  const notes = [...report.notes, ...triage.notes]
  if (triage.summary) notes.push('Deep triage summary: ' + triage.summary)
  // Preserve original verdict unless new FAIL arrived (LLM only emits WARN).
  return { ...report, findings, notes }
}
