export type Source = { owner: string; repo: string; view?: 'tree' | 'blob' | 'raw'; parts: string[] }
const segment = /^[\w.-]+$/
export function sourceFrom(input: string): Source | undefined {
  const value = input.trim()
  const shorthand = /^([\w.-]+)\/([\w.-]+)$/.exec(value)
  try {
    const url = new URL(shorthand ? 'https://github.com/' + value : /^https:\/\//i.test(value) ? value : 'https://' + value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    const [owner, repoName, view, ...rest] = parts
    if (!owner || !repoName || !segment.test(owner) || !segment.test(repoName)) return
    if (parts.some(part => !part || part === '.' || part === '..' || part.includes('/') || /[\\\x00-\x1f]/.test(part))) return
    const repo = repoName.replace(/\.git$/, '')
    if (!repo) return
    if (url.hostname === 'raw.githubusercontent.com' && view && rest.length) {
      return { owner, repo, view: 'raw', parts: [view, ...rest] }
    }
    if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return
    if (!view) return { owner, repo, parts: [] }
    if ((view === 'tree' || view === 'blob') && rest.length) return { owner, repo, view, parts: rest }
    if (parts.length > 2 && !['issues', 'pull', 'actions', 'releases', 'settings'].includes(view)) {
      return { owner, repo, parts: [view, ...rest] }
    }
  } catch { return undefined }
}
