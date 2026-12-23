// What `npm run check:advisories` makes of npm's answer: which known advisories the lockfile's packages have, less the
// ones someone read and accepted.

/** An advisory that stands in the lockfile on purpose */
export interface AcceptedAdvisory {
  /** Its GitHub id, `GHSA-…` */
  readonly id: string;
  /** The package it is about */
  readonly package: string;
  /** Why it can't reach us, or why the fixed version can't be taken. It has to say what would end the exception */
  readonly why: string;
}

/**
 * Advisories read and left standing. The fix for one is a newer version, by the manifest that names the package or by
 * the root's `overrides` where another package pins it; this list is for when no fixed version exists or can be taken.
 */
export const ACCEPTED_ADVISORIES: readonly AcceptedAdvisory[] = [];

/** One known advisory about an installed package */
export interface Advisory {
  readonly id: string;
  readonly package: string;
  readonly severity: string;
  readonly title: string;
  readonly range: string;
  /** Where the affected copies are, as the lockfile names them */
  readonly copies: readonly string[];
}

/** The part of `npm audit --json` (report version 2) read here. A `via` that is a string names a package this one brings */
interface AuditReport {
  auditReportVersion?: number;
  vulnerabilities?: Record<
    string,
    {
      nodes?: string[];
      via?: (string | { url: string; name: string; severity: string; title: string; range: string })[];
    }
  >;
  metadata?: { dependencies?: { total?: number } };
}

/** Why `text` isn't an answer to read: npm prints an error object where the registry couldn't be asked */
export class NoAuditAnswer extends Error {}

/** Every advisory in `npm audit --json`'s output, each once per package it is about */
export function readAdvisories(text: string): Advisory[] {
  let report: AuditReport;
  try {
    report = JSON.parse(text) as AuditReport;
  } catch {
    throw new NoAuditAnswer('npm audit printed no JSON');
  }
  if (report.auditReportVersion !== 2 || !report.vulnerabilities) {
    throw new NoAuditAnswer(
      `npm audit gave no report: ${JSON.stringify((report as { message?: string; error?: unknown }).message ?? (report as { error?: unknown }).error ?? report).slice(0, 300)}`,
    );
  }
  // An audit of nothing finds nothing, which reads as a clean one
  if (!report.metadata?.dependencies?.total) throw new NoAuditAnswer('npm audit looked at no packages');
  const found = new Map<string, Advisory>();
  for (const { via = [], nodes = [] } of Object.values(report.vulnerabilities)) {
    for (const advisory of via) {
      if (typeof advisory === 'string') continue;
      const id = advisory.url.split('/').pop()!;
      found.set(`${id} ${advisory.name} ${advisory.range}`, {
        id,
        package: advisory.name,
        severity: advisory.severity,
        title: advisory.title,
        range: advisory.range,
        copies: nodes,
      });
    }
  }
  return [...found.values()].sort((a, b) => a.package.localeCompare(b.package) || a.id.localeCompare(b.id));
}

export interface AdvisoryVerdict {
  /** Advisories nobody accepted */
  readonly open: readonly Advisory[];
  /** Accepted ones the lockfile no longer has, whose entry should go */
  readonly stale: readonly AcceptedAdvisory[];
}

export function judgeAdvisories(found: readonly Advisory[], accepted: readonly AcceptedAdvisory[]): AdvisoryVerdict {
  const covers = (entry: AcceptedAdvisory, advisory: Advisory) => entry.id === advisory.id && entry.package === advisory.package;
  return {
    open: found.filter((advisory) => !accepted.some((entry) => covers(entry, advisory))),
    stale: accepted.filter((entry) => !found.some((advisory) => covers(entry, advisory))),
  };
}
