/** Stands for the lines between two hunks, which a patch says nothing of */
const GAP = '⋯';

/** What a file held before and after a patch, as far as its hunks show it: what two sides of a diff are drawn from */
export function patchVersions(patch: string): { original: string; modified: string } {
  const original: string[] = [];
  const modified: string[] = [];
  const lines = patch.replace(/\n$/, '').split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@'));
  if (start === -1) return { original: '', modified: '' };
  for (const line of lines.slice(start + 1)) {
    const text = line.slice(1);
    if (line.startsWith('@@')) {
      original.push(GAP);
      modified.push(GAP);
    } else if (line.startsWith('+')) modified.push(text);
    else if (line.startsWith('-')) original.push(text);
    // `\ No newline at end of file` is about the line before it
    else if (!line.startsWith('\\')) {
      original.push(text);
      modified.push(text);
    }
  }
  return { original: original.join('\n'), modified: modified.join('\n') };
}
