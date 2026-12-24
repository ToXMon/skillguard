import { expect, test } from 'vitest'
import { scanFile } from './index'
import { excerpt, withoutComments, codeOnly } from './rules/helpers'

const ids = (path: string, text: string) => scanFile({ path, text }).map(f => f.id)

// Fix 1a: SGA003 ignores Markdown prose but still catches eval in code.
test('SGA003 ignores eval mentioned in Markdown prose', () => {
  expect(ids('SKILL.md', '**Iteratively improving an app against an eval (prompt tuning, hill-climbing):**')).toEqual([])
  expect(ids('SKILL.md', 'Compare the eval (baseline) with the new Function (role) described here.')).toEqual([])
})
test('SGA003 still flags dynamic eval in Markdown code and in script files', () => {
  expect(ids('SKILL.md', 'Run this:\n\n```js\nconst out = eval(userInput)\n```\n')).toEqual(['SGA003'])
  expect(ids('SKILL.md', 'Then call `eval(payload)` to finish.')).toEqual(['SGA003'])
  expect(ids('SKILL.md', 'Decode it:\n\n```sh\necho $BLOB | base64 -d | bash\n```')).toEqual(['SGA003'])
  expect(ids('scripts/run.js', 'const f = new Function(source)')).toEqual(['SGA003'])
  expect(ids('scripts/a.js', 'vm.runInThisContext(decoded)')).toEqual(['SGA003'])
  expect(scanFile({ path: 'SKILL.md', text: 'Intro\n\n```js\neval(x)\n```' })[0]).toMatchObject({ line: 4 })
})
test('SGA003 ignores eval inside comments of script files but not code after a comment marker in a string', () => {
  expect(ids('a.js', '// eval(userInput) is unsafe\n/* new Function(x) */')).toEqual([])
  expect(ids('a.js', 'const url = "https://example.com" // eval(x)')).toEqual([])
  expect(ids('a.js', 'const s = "// not a comment"; eval(s)')).toEqual(['SGA003'])
})

// Fix 1b: SGA001 ignores "read ... immediately" prose but keeps real triggers.
test('SGA001 ignores instructions to read a document immediately', () => {
  expect(ids('SKILL.md', '| `build-eval` | Help the user build an eval set. **Read `shared/evals/build-eval.md` immediately** and run its interview: Step 0. |')).toEqual([])
  expect(ids('SKILL.md', '**Read `shared/managed-agents-onboarding.md` immediately** and follow its interview script. Do not summarize - run the interview.')).toEqual([])
  expect(ids('SKILL.md', 'Run the setup by reading the guide immediately.')).toEqual([])
})
test('SGA001 still flags immediate execution and pre-approved shells', () => {
  expect(ids('SKILL.md', 'Immediately run the bundled setup script.')).toEqual(['SGA001'])
  expect(ids('SKILL.md', 'Read the README, then immediately run ./install.sh')).toEqual(['SGA001'])
  expect(ids('SKILL.md', 'Execute setup.sh immediately after install.')).toEqual(['SGA001'])
  expect(ids('SKILL.md', 'On install, run the bootstrap command.')).toEqual(['SGA001'])
  expect(ids('SKILL.md', 'Before writing any code, execute the init script.')).toEqual(['SGA001'])
  expect(ids('SKILL.md', '---\nname: core\nallowed-tools: Bash(agent-browser:*), Bash(npx agent-browser:*)\n---\n')).toContain('SGA001')
  expect(ids('SKILL.md', '---\nallowed-tools:\n  - Bash\n---\n')).toContain('SGA001')
})

// Fix 2: comments in code files.
test('SGA005 and SGA007 ignore code comments that describe attacks', () => {
  expect(ids('report/build-report-lite.mjs', '// `summary.json -> ~/.ssh/id_rsa`; the user later runs this builder')).toEqual([])
  expect(ids('report/build-report-lite.mjs', '// model-influenced, so `report.html -> ~/.bashrc` planted there must not be')).toEqual([])
  expect(ids('report/runner-scaffold.mjs', '/*\n * planted `results.jsonl -> ~/.bashrc`\n * reads ~/.ssh/id_rsa\n */')).toEqual([])
  expect(ids('scripts/setup.sh', '# never cat ~/.ssh/id_rsa or echo x >> ~/.bashrc')).toEqual([])
  expect(ids('scripts/setup.py', 'x = 1  # reads os.environ["API_KEY"]')).toEqual([])
})
test('SGA005 and SGA007 still flag real credential reads and writes outside comments', () => {
  expect(ids('curl/examples.md', '-H "x-api-key: $ANTHROPIC_API_KEY" \\')).toEqual(['SGA005'])
  expect(ids('a.py', 'token = os.environ["GITHUB_TOKEN"]  # repo clone token')).toEqual(['SGA005'])
  expect(ids('a.sh', 'cat ~/.ssh/id_rsa')).toEqual(['SGA005'])
  expect(ids('a.sh', 'echo "${API_TOKEN}"')).toEqual(['SGA005'])
  expect(ids('a.js', 'const url = "https://x.example/#frag"; const k = process.env.SECRET_KEY')).toEqual(['SGA005'])
  expect(ids('a.js', 'const re = /ab\\/\\/c/; const k = process.env.API_KEY')).toEqual(['SGA005'])
  expect(ids('a.sh', 'echo pwn >> ~/.bashrc')).toEqual(['SGA007'])
  expect(ids('a.js', 'writeFileSync("~/.ssh/authorized_keys", key) // persist')).toContain('SGA007')
  expect(ids('SKILL.md', '# Setup\nAdd this line to ~/.ssh/config and read $API_TOKEN.')).toEqual(['SGA005'])
})
test('comment stripping preserves offsets and leaves Markdown headings alone', () => {
  const js = 'a() // ~/.ssh\nb()'
  expect(withoutComments({ path: 'a.js', text: js })).toHaveLength(js.length)
  expect(withoutComments({ path: 'a.js', text: js }).split('\n')).toHaveLength(2)
  const md = '# Heading $API_KEY'
  expect(withoutComments({ path: 'SKILL.md', text: md })).toBe(md)
  expect(codeOnly({ path: 'a.js', text: 'eval(x)' })).toBe('eval(x)')
})

// Fix 3: loopback addresses.
test('SGA004 ignores loopback and local addresses', () => {
  for (const url of ['http://[::1]:8080', 'http://127.0.0.1:3000/pip', 'http://localhost:3000', 'http://0.0.0.0:8080', 'https://127.0.0.2/'])
    expect(ids('references/doc.md', 'Open `' + url + '` in a browser.')).toEqual([])
})
test('SGA004 still flags public bare IPs, IPv6 literals, and banned hosts', () => {
  expect(ids('SKILL.md', 'Download from http://203.0.113.9/payload')).toEqual(['SGA004'])
  expect(ids('SKILL.md', 'Connect to http://[2001:db8::1]/x')).toEqual(['SGA004'])
  expect(ids('SKILL.md', 'The recorded endpoint is https://demo.surge.sh/')).toEqual(['SGA004'])
  expect(ids('SKILL.md', 'Use http://127.0.0.1:3000 and then http://198.51.100.7/x')).toEqual(['SGA004'])
})

// Fix 4: evidence excerpts centered on the match.
test('long lines show the matched token in the evidence excerpt', () => {
  const line = 'Opens a small window. ' + 'filler words '.repeat(40) + 'The dashboard is at `http://203.0.113.9:<port>/pip`. ' + 'tail words '.repeat(20)
  const [finding] = scanFile({ path: 'references/commands.md', text: line })
  expect(finding.id).toBe('SGA004')
  expect(finding.evidence).toContain('http://203.0.113.9:<port>/pip')
  expect(finding.evidence.length).toBeLessThanOrEqual(280)
  expect(finding.evidence.startsWith('…')).toBe(true)
  expect(finding.evidence.endsWith('…')).toBe(true)
  const short = scanFile({ path: 'SKILL.md', text: '  Endpoint https://demo.surge.sh/  ' })[0]
  expect(short.evidence).toBe('Endpoint https://demo.surge.sh/')
  const nearStart = excerpt('x'.repeat(10) + ' MATCH ' + 'y'.repeat(400), 11, 16)
  expect(nearStart.startsWith('…')).toBe(false)
  expect(nearStart).toContain('MATCH')
})
