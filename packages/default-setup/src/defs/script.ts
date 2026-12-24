/**
 * What a script's code can name, for the editor it is written in: the globals beside `params`, which the editor declares
 * itself from what the script takes.
 */
import type { ScriptScope } from '@apackdev/sdk/define';

declare const scope: ScriptScope;

export const services = scope.services;
export const signal = scope.signal;
export const progress = scope.progress;
export const log = scope.log;
