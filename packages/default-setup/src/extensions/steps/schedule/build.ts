import { EARS } from '@apackdev/sdk';
import { Cron } from 'croner';

export function compile(track: Record<string, unknown>, trackId: string, ts: number, trackKey: string): Record<string, unknown> {
  return {
    id: trackId,
    entityType: EARS.Entity.Node,
    createdAt: ts,
    nodeType: 'schedule',
    label: (track.label as string | undefined) || 'Schedule',
    description: track.description,
    trackKey,
    cronExpression: track.schedule,
  };
}

export function decompile(node: Record<string, unknown>): Record<string, unknown> {
  return { schedule: node.cronExpression };
}

function validateCron(cron: string | undefined, fieldName: string): string[] {
  const errors: string[] = [];
  if (!cron || cron.trim().length === 0) {
    errors.push(`Missing required field: ${fieldName}`);
  } else {
    const parts = cron.trim().split(/\s+/);
    if (parts.length < 5 || parts.length > 6) {
      errors.push('Invalid cron expression');
    } else {
      try {
        new Cron(cron);
      } catch {
        errors.push('Invalid cron expression');
      }
    }
  }
  return errors;
}

export function validateTrack(track: Record<string, unknown>): { valid: boolean; errors: string[] } {
  const errors = validateCron(track.schedule as string | undefined, 'schedule');
  return { valid: errors.length === 0, errors };
}

export function validate(node: Record<string, unknown>): { valid: boolean; errors: string[] } {
  const errors = validateCron(node.cronExpression as string | undefined, 'cronExpression');
  return { valid: errors.length === 0, errors };
}
