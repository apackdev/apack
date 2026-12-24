const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};
const DOW_NAMES: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const FIELD_RANGES: { min: number; max: number; names?: Record<string, number> }[] = [
  { min: 0, max: 59 }, // second
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // hour
  { min: 1, max: 31 }, // day of month
  { min: 1, max: 12, names: MONTH_NAMES }, // month
  { min: 0, max: 7, names: DOW_NAMES }, // day of week (0 and 7 both = Sunday)
];

const FIELD_LABELS = ['second', 'minute', 'hour', 'day of the month', 'month', 'day of the week'];

/** Why an expression isn't valid, in a sentence for the user, or null when it is */
export function validateCronExpression(expr: string): string | null {
  const raw = expr.trim().split(/\s+/);
  if (raw.length < 5 || raw.length > 6) return 'A cron expression has five or six parts';

  const fields = raw.length === 5 ? ['0', ...raw] : raw;

  for (let i = 0; i < 6; i++) {
    const field = fields[i];
    const { min, max, names } = FIELD_RANGES[i];
    const label = FIELD_LABELS[i];

    if (field === '*') continue;

    const elements = field.split(',');
    for (const el of elements) {
      if (el === '') return `The ${label} has an empty value`;

      const slashParts = el.split('/');
      if (slashParts.length > 2) return `"${el}" isn't valid for the ${label}`;

      const rangePart = slashParts[0];
      const stepPart = slashParts[1];

      if (stepPart !== undefined) {
        const step = Number(stepPart);
        if (!Number.isInteger(step) || step < 1) return `"${stepPart}" isn't a valid step for the ${label}`;
        if (step > max - min + 1) return `The step ${step} is too large for the ${label}`;
      }

      if (rangePart === '*') continue;

      const dashParts = rangePart.split('-');
      if (dashParts.length > 2) return `"${rangePart}" isn't a valid range for the ${label}`;

      for (const part of dashParts) {
        const resolved = names?.[part.toLowerCase()];
        const num = resolved !== undefined ? resolved : Number(part);
        if (!Number.isInteger(num)) return `"${part}" isn't valid for the ${label}`;
        if (num < min || num > max) return `The ${label} must be from ${min} to ${max}, not ${num}`;
      }

      if (dashParts.length === 2) {
        const lo = names?.[dashParts[0].toLowerCase()] ?? Number(dashParts[0]);
        const hi = names?.[dashParts[1].toLowerCase()] ?? Number(dashParts[1]);
        if (lo > hi) return `The range "${rangePart}" for the ${label} ends before it starts`;
      }
    }
  }

  return null;
}
