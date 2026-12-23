// What `check:advisories` reads out of npm's report, and that no answer is never taken for a clean one.
import { describe, expect, it } from 'vitest';
import { judgeAdvisories, NoAuditAnswer, readAdvisories, type Advisory } from '../../../scripts/lib/advisories.ts';

const advisory = (id: string, name: string, range = '<2.0.0') => ({
  url: `https://github.com/advisories/${id}`,
  name,
  severity: 'high',
  title: `${name} is unsafe`,
  range,
});
const report = (vulnerabilities: object, total = 900) =>
  JSON.stringify({ auditReportVersion: 2, vulnerabilities, metadata: { dependencies: { total } } });

describe('readAdvisories', () => {
  it('names each advisory once, with the copies it is about, and not the packages that bring them', () => {
    const found = readAdvisories(
      report({
        tar: { nodes: ['node_modules/tar'], via: [advisory('GHSA-aaaa', 'tar'), advisory('GHSA-bbbb', 'tar')] },
        // Affected only through tar, so its `via` is a name
        'node-gyp': { nodes: ['node_modules/node-gyp'], via: ['tar'] },
      }),
    );

    expect(found.map(({ id, package: name, copies }) => ({ id, name, copies }))).toEqual([
      { id: 'GHSA-aaaa', name: 'tar', copies: ['node_modules/tar'] },
      { id: 'GHSA-bbbb', name: 'tar', copies: ['node_modules/tar'] },
    ]);
  });

  it('finds none in a report that found none', () => {
    expect(readAdvisories(report({}))).toEqual([]);
  });

  it.each([
    ['nothing', ''],
    ["npm's own error", JSON.stringify({ message: 'request to https://registry.npmjs.org failed', error: { code: 'ENOTFOUND' } })],
    ['a report over no packages', report({}, 0)],
  ])('refuses %s rather than calling it clean', (_what, text) => {
    expect(() => readAdvisories(text)).toThrow(NoAuditAnswer);
  });
});

describe('judgeAdvisories', () => {
  const found: Advisory[] = [{ id: 'GHSA-aaaa', package: 'tar', severity: 'high', title: 't', range: '<2', copies: [] }];

  it('leaves open what nobody accepted', () => {
    expect(judgeAdvisories(found, []).open).toEqual(found);
    // Accepting an advisory for one package says nothing about another it also names
    expect(judgeAdvisories(found, [{ id: 'GHSA-aaaa', package: 'other', why: 'w' }]).open).toEqual(found);
  });

  it('reports an acceptance whose advisory is gone', () => {
    const accepted = { id: 'GHSA-aaaa', package: 'tar', why: 'w' };
    expect(judgeAdvisories(found, [accepted])).toEqual({ open: [], stale: [] });
    expect(judgeAdvisories([], [accepted])).toEqual({ open: [], stale: [accepted] });
  });
});
