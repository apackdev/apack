export interface BlockFEFacet {
  component?: unknown;
}

export interface BlockBEFacet {
  generateAsideText?(block: { type: string; props: Record<string, unknown> }, response: unknown, context: string): string | null;
}

export interface BlockDefinition {
  type: string;
  kind?: 'display' | 'input';
  fe?: BlockFEFacet;
  be?: BlockBEFacet;
}
