/** Normalize a public GitHub repository URL without retaining credentials. */
export function githubRepository(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const match = value.trim().match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)\/?$/);
  if (!match) return;
  const repository = match[2]!.replace(/\.git$/, '');
  if (!repository || ['.', '..'].includes(repository) || ['.', '..'].includes(match[1]!)) return;
  return `https://github.com/${match[1]}/${repository}`;
}
