/** What something thrown says went wrong, or `otherwise` when it says nothing */
export function messageOf(error: unknown, otherwise = 'Unknown error'): string {
  return (error as Error | undefined)?.message || otherwise;
}
