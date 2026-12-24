import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA002', title: 'Bundled runtime', severity: 'FAIL',
  appliesTo: () => true,
  run: ({file}) => file.binary || /(?:^|\/)(?:node_modules|\.venv)(?:\/|$)|\.(?:exe|dll|so|dylib|wasm|bin|class)$/i.test(file.path) ? [{evidence: file.path}] : [],
  explain: () => 'This file is a bundled runtime or compiled binary.',
  check: 'Look for readable source and reproducible build instructions.',
}
export default rule
