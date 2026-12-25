import { benignMediaPath, dangerousBinaryPath } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA002', title: 'Bundled runtime', severity: 'FAIL',
  appliesTo: () => true,
  run: ({ file }) => {
    if (dangerousBinaryPath(file.path) || (file.binary && !benignMediaPath(file.path))) {
      return [{ evidence: file.path }]
    }
    return []
  },
  explain: () => 'This file is a bundled runtime, bytecode, archive, or compiled binary.',
  check: 'Look for readable source and reproducible build instructions.',
}
export default rule
