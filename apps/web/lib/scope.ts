type TreeEntry = { path: string }

/**
 * Files that belong to one skill: inside the skill's folder, excluding nested skills
 * that are reported separately. Used so skipped-file counts describe this skill only.
 */
export function inSkillScope(file: TreeEntry, scope: string, manifests: TreeEntry[]): boolean {
  const folder = scope.slice(0, scope.lastIndexOf('/') + 1)
  return (!scope || file.path.startsWith(folder)) &&
    !manifests.some(other => other.path !== scope && other.path.startsWith(folder) &&
      file.path.startsWith(other.path.slice(0, other.path.lastIndexOf('/') + 1)))
}
