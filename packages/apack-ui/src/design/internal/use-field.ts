import { computed, useAttrs, useId, type Ref } from 'vue';

/** What every field takes beside its value */
export interface FieldProps {
  /** Its name, always given: drawn above it, or told to a screen reader alone with `hideLabel` */
  label: string;
  hideLabel?: boolean;
  /** A line under it that says what to write */
  hint?: string;
  /** What is wrong with what it holds, in place of the hint */
  error?: string;
  disabled?: boolean;
}

/**
 * Parts what is given to a field: `frame` is for `FieldFrame`, which draws the words around it and takes its class, and
 * `control` for the control inside, which takes every other attribute and listener, tied to those words.
 */
export function useField(props: FieldProps) {
  const attrs = useAttrs();
  const ownId = useId();
  const id = computed(() => (attrs.id as string | undefined) ?? ownId);

  const frame = computed(() => ({
    id: id.value,
    label: props.label,
    hideLabel: props.hideLabel,
    hint: props.hint,
    error: props.error,
    class: attrs.class,
    style: attrs.style as Record<string, string> | undefined,
  }));

  const control = computed(() => {
    const { class: _class, style: _style, ...rest } = attrs;
    const described = [attrs['aria-describedby'], (props.error || props.hint) && `${id.value}-note`].filter(Boolean).join(' ');
    return {
      ...rest,
      'id': id.value,
      'disabled': props.disabled,
      'aria-label': props.hideLabel ? props.label : undefined,
      'aria-invalid': props.error ? true : undefined,
      'aria-describedby': described || undefined,
    };
  });

  return { id, frame, control };
}

/** What a screen may do with a field that is written in */
export const fieldActions = (input: Readonly<Ref<HTMLInputElement | HTMLTextAreaElement | null>>) => ({
  focus: () => input.value?.focus(),
  /** Chooses all that is written, or what is between two places in it. The same place twice puts the cursor there */
  select(from?: number, to = from) {
    if (from === undefined) input.value?.select();
    else input.value?.setSelectionRange(from, to!);
  },
});

/** The box a field is written in. The focus is shown on the box, whose input has no outline of its own */
export const FIELD_BOX =
  'flex w-full min-w-0 items-center rounded-md border bg-raised text-fg transition-colors duration-fast focus-within:border-accent focus-within:ring-1 focus-within:ring-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50';

export const fieldBorder = (error: string | undefined): string => (error ? 'border-danger' : 'border-line-strong');

/** The input inside such a box, which says with "…" that what it shows goes on */
export const FIELD_INPUT =
  'w-full min-w-0 text-ellipsis bg-transparent text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed';

export type FieldSize = 'sm' | 'md';
export const FIELD_SIZES: Record<FieldSize, string> = { sm: 'h-6 text-xs', md: 'h-7 text-sm' };
