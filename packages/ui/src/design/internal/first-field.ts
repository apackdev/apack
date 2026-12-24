const FIELDS = 'input:not([type="hidden"], :disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable="true"]';

/**
 * Where the focus goes in what has just opened: to the field that asks for it with `autofocus`, else to its first, which
 * is what it was opened to fill in. With no field it goes to the button that asks for it, which Enter then presses, and
 * with none to the first thing that takes it, as reka-ui does.
 */
export function focusFirstField(event: Event): void {
  const container = event.target as HTMLElement;
  const find = (selector: string) => container.querySelector<HTMLElement>(selector);
  const field = find('[autofocus]:not(button)') ?? find(FIELDS) ?? find('button[autofocus]:not(:disabled)');
  if (!field) return;
  event.preventDefault();
  field.focus();
  if (field instanceof HTMLInputElement) field.select();
}
