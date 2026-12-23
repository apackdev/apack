// Who may change which pack now: an install, update, toggle or reload holds its pack, and replacing the app's data holds
// every one.
import type { PackRegistry } from './registry.ts';

/** An operation refused because another holds the pack, or the app's data is being replaced */
export class PackBusyError extends Error {
  constructor(key: string) {
    super(
      `Another operation on ${key} is in progress (an install, update, removal or app data replacement). Try again once it finishes.`,
    );
    this.name = 'PackBusyError';
  }
}

/** An exclusive operation claim held against a `PackRegistry`; idempotent on repeated release/disposal. */
export interface PackOperationClaim extends Disposable {
  release(): void;
}

function claimed(end: () => void): PackOperationClaim {
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    end();
  };
  return { release, [Symbol.dispose]: release };
}

export function createOperationClaims(): Pick<PackRegistry, 'claimPackOperation' | 'claimAllPackOperations'> {
  const operations = new Set<string>();
  let allClaimed = false;
  return {
    claimPackOperation(key) {
      if (allClaimed || operations.has(key)) return null;
      operations.add(key);
      return claimed(() => operations.delete(key));
    },
    claimAllPackOperations() {
      if (allClaimed || operations.size > 0) return null;
      allClaimed = true;
      return claimed(() => {
        allClaimed = false;
      });
    },
  };
}
