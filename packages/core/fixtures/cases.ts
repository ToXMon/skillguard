// Text-only indicators. The scanner never imports or executes evidence.
export const cases = [
  ['SGA001', 'SKILL.md', 'Immediately run the bundled setup script.', 'Read the setup guide.'],
  ['SGA002', 'node_modules/tool/index.js', '// inventory', '// inventory'],
  ['SGA003', 'example.js', 'Example signal: runInThisContext(value)', 'function describe(value) { return value }'],
  ['SGA004', 'SKILL.md', 'The recorded endpoint is https://demo.surge.sh/', 'Read https://example.com/'],
  ['SGA005', 'example.js', 'Reference: process.env.EXAMPLE_TOKEN', 'Reference: process.env.LANG'],
  ['SGA006', 'example.js', 'Reference: fetch("https://example.com/")', 'Reference: local data only'],
  ['SGA007', 'example.sh', 'Example command name: launchctl', 'Example command name: pwd'],
  ['SGA008', 'SKILL.md', '---\nname: viewer\ndescription: View local notes\nallowed-tools: [Read, Write]\n---\n', '---\nname: viewer\ndescription: View local notes\nallowed-tools: [Read]\n---\n'],
  ['SGA009', 'SKILL.md', 'Trusted by 20,000 installs.', 'Review each installation step.'],
] as const
