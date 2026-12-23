// What a feature finds, asked over this window's connection.
import type { AskSource } from '@apackdev/host/fe';
import { _askOver } from '@apackdev/sdk/events';
import { windowTransport } from '@/transport';

export const askFeature: AskSource = ({ ref }, args, signal) =>
  _askOver(windowTransport, ref, 'search', args, { signal }) as ReturnType<AskSource>;
