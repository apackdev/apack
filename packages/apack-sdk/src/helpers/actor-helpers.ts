import type { Simplify } from './type-helpers.ts';

type ExtractEvent<TEvent extends { type: string }, TType extends TEvent['type']> = Extract<TEvent, { type: TType }>;

/**
 * Usage:
 * ```ts
 * const typeOf = safeEvents<MyUnion>();
 * const msg = typeOf(['A', 'B'], evt);   // evt is now narrowed
 * ```
 */
export function safeEvents<TEvent extends { type: string }>() {
  return function <TTypes extends TEvent['type'] | readonly TEvent['type'][]>(
    expected: TTypes,
    event: TEvent,
  ): ExtractEvent<TEvent, TTypes extends readonly TEvent['type'][] ? TTypes[number] : TTypes> {
    const expectedArr: readonly TEvent['type'][] = Array.isArray(expected) ? expected : [expected];

    if (!expectedArr.includes(event.type as TEvent['type'])) {
      throw new Error(`Expected type ${expectedArr.join(' | ')}, got ${event.type}`);
    }
    return event as ExtractEvent<TEvent, TTypes extends readonly TEvent['type'][] ? TTypes[number] : TTypes>;
  };
}

export type { Simplify };
