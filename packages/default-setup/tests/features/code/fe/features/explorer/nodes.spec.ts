// The rows of the explorer's tree, by which it knows what to draw again.
import { expect, it } from 'vitest';
import type { FileInfo } from '#features/code/be/types.ts';
import { createNodes, type ReadTree } from '#features/code/fe/features/explorer/nodes.ts';

const file = (path: string): FileInfo => ({ path, name: path.split('/').at(-1)!, type: 'file' });
const folder = (path: string): FileInfo => ({ ...file(path), type: 'directory' });

it('are the ones they were, for as long as nothing of them or under them is another', () => {
  const nodesIn = createNodes();
  const listings: ReadTree['listings'] = {
    '/work': { files: [folder('/work/lib'), folder('/work/src'), file('/work/a.ts'), file('/work/b.ts')] },
    '/work/src': { files: [file('/work/src/c.ts')] },
  };
  const drawnAgain = (tree: ReadTree) => {
    const before = nodesIn('/work', { listings, inFront: undefined })!;
    return nodesIn('/work', tree)!.flatMap((node, i) => (node === before[i] ? [] : node.name));
  };

  expect(drawnAgain({ listings, inFront: undefined })).toEqual([]);
  expect(drawnAgain({ listings, inFront: '/work/a.ts' })).toEqual(['a.ts']);
  expect(drawnAgain({ listings, inFront: '/work/src/c.ts' }), 'a folder for what is in it').toEqual(['src']);
  expect(drawnAgain({ listings: { ...listings, '/work/lib': { problem: 'Permission denied' } }, inFront: undefined })).toEqual(['lib']);
});
