// When a scheduled flow runs: a cron expression, which a person sees and sets as what it means.
import { Cron } from 'croner';
import { validateCronExpression } from '@apackdev/sdk/cron';

/** What a person picks. `custom` is an expression that none of the others say */
export type Schedule =
  | { every: 'seconds'; count: number }
  | { every: 'minutes'; count: number }
  | { every: 'hour'; minute: number }
  /** On all days, or only on `days`: 0 for Sunday to 6 for Saturday */
  | { every: 'day'; hour: number; minute: number; days: number[] }
  | { every: 'month'; day: number; hour: number; minute: number }
  | { every: 'custom'; cron: string };

/** The days as a week shows them, by the number an expression has for each */
export const WEEK = [
  { day: 1, name: 'Monday' },
  { day: 2, name: 'Tuesday' },
  { day: 3, name: 'Wednesday' },
  { day: 4, name: 'Thursday' },
  { day: 5, name: 'Friday' },
  { day: 6, name: 'Saturday' },
  { day: 0, name: 'Sunday' },
] as const;

export function cronOf(schedule: Schedule): string {
  switch (schedule.every) {
    case 'seconds':
      return `${every(schedule.count)} * * * * *`;
    case 'minutes':
      return `${every(schedule.count)} * * * *`;
    case 'hour':
      return `${schedule.minute} * * * *`;
    case 'day':
      return `${schedule.minute} ${schedule.hour} * * ${listed(schedule.days)}`;
    case 'month':
      return `${schedule.minute} ${schedule.hour} ${schedule.day} * *`;
    case 'custom':
      return schedule.cron;
  }
}

const every = (count: number): string => (count === 1 ? '*' : `*/${count}`);
const listed = (days: readonly number[]): string =>
  days.length === 0 || days.length === WEEK.length ? '*' : days.toSorted((a, b) => a - b).join(',');

/** What an expression means, or `custom` where it is more than the choices can say */
export function scheduleOf(cron: string): Schedule {
  const custom: Schedule = { every: 'custom', cron };
  const parts = cron.trim().split(/\s+/);
  if (parts.length === 6) {
    const count = stepOf(parts[0]!);
    if (count !== undefined && parts.slice(1).every((part) => part === '*')) return { every: 'seconds', count };
    if (parts.shift() !== '0') return custom;
  }
  if (parts.length !== 5) return custom;
  const [minutes, hours, monthDay, month, weekDays] = parts as [string, string, string, string, string];
  if (month !== '*') return custom;

  const isAnyDay = monthDay === '*' && weekDays === '*';
  const count = stepOf(minutes);
  if (count !== undefined) return hours === '*' && isAnyDay ? { every: 'minutes', count } : custom;
  const minute = numberOf(minutes, 59);
  if (minute === undefined) return custom;
  if (hours === '*') return isAnyDay ? { every: 'hour', minute } : custom;
  const hour = numberOf(hours, 23);
  if (hour === undefined) return custom;
  if (monthDay === '*') {
    const days = weekDays === '*' ? [] : daysOf(weekDays);
    return days ? { every: 'day', hour, minute, days } : custom;
  }
  const day = numberOf(monthDay, 31);
  return day !== undefined && weekDays === '*' ? { every: 'month', day, hour, minute } : custom;
}

/** What `*` or `*` with a step is every how many of. One that starts elsewhere, or is a list, is none */
function stepOf(part: string): number | undefined {
  if (part === '*') return 1;
  const [, step] = /^\*\/(\d+)$/.exec(part) ?? [];
  const count = Number(step);
  return step !== undefined && count >= 1 && count <= 59 ? count : undefined;
}

const numberOf = (part: string, max: number): number | undefined => (/^\d+$/.test(part) && Number(part) <= max ? Number(part) : undefined);

/** The days of `1-5` or `1,3,7`, or nothing for names and steps, which are a custom schedule's */
function daysOf(part: string): number[] | undefined {
  const days = part.split(',').flatMap((item) => {
    const [from, to = from] = item.split('-').map((end) => numberOf(end, 7));
    if (from === undefined || to === undefined || to < from) return [Number.NaN];
    return Array.from({ length: to - from + 1 }, (_, offset) => (from + offset) % 7);
  });
  return days.includes(Number.NaN) ? undefined : [...new Set(days)];
}

/** An expression as a person says it: `Every weekday at 09:00 AM` */
export function scheduleInWords(cron: string): string {
  const schedule = scheduleOf(cron);
  switch (schedule.every) {
    case 'seconds':
      return schedule.count === 1 ? 'Every second' : `Every ${schedule.count} seconds`;
    case 'minutes':
      return schedule.count === 1 ? 'Every minute' : `Every ${schedule.count} minutes`;
    case 'hour':
      return `Every hour at :${twoDigits(schedule.minute)}`;
    case 'day':
      return `${daysInWords(schedule.days)} at ${clockTime(schedule)}`;
    case 'month':
      return `On day ${schedule.day} of every month at ${clockTime(schedule)}`;
    case 'custom':
      return problemWithCron(cron) === undefined ? `On ${cron}` : 'On a schedule';
  }
}

const twoDigits = (number: number): string => String(number).padStart(2, '0');

/** Writes the time of day as the kit's `formatTime` does, which the backend can't import */
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const clockTime = ({ hour, minute }: { hour: number; minute: number }): string => clock.format(new Date(2000, 0, 1, hour, minute));

function daysInWords(days: readonly number[]): string {
  const key = listed(days);
  if (key === '*') return 'Every day';
  if (key === '1,2,3,4,5') return 'Every weekday';
  if (key === '0,6') return 'Every weekend';
  const names = WEEK.filter(({ day }) => days.includes(day)).map(({ name }) => name);
  return `Every ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`;
}

/** Why an expression says no schedule, or nothing when it does */
export function problemWithCron(cron: string): string | undefined {
  const problem = validateCronExpression(cron);
  if (problem !== null) return problem;
  return nextRun(cron, Date.now()) === undefined ? 'It never comes' : undefined;
}

/** When a schedule next comes after a moment, in the computer's own time zone, if it ever does */
export function nextRun(cron: string, after: number): number | undefined {
  try {
    return new Cron(cron, { paused: true }).nextRun(new Date(after))?.getTime();
  } catch {
    return undefined;
  }
}

/** What a flow that a schedule starts reads as `$.event`: the time it came, for a text or for code */
export interface ScheduledEvent {
  /** Milliseconds since 1970 */
  at: number;
  /** `2026-12-23`, and `09:00`, on this computer's clock and written the same in every language */
  date: string;
  time: string;
}

export function scheduledEvent(at: number): ScheduledEvent {
  const now = new Date(at);
  return {
    at,
    date: `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`,
    time: `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`,
  };
}
