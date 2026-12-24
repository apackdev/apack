/**
 * What a script's code can name, for the editor it is written in: the globals beside `params`, which the editor declares
 * itself from what the script takes.
 */
import type { ScriptScope } from '@apackdev/sdk/define';
import type { PackServices } from '../scripts/services.ts';

declare const scope: ScriptScope;

// The pack's are named beside the app's: the declarations made of this file have no package in them to add to
export const services: ScriptScope['services'] & PackServices = scope.services;
export const signal = scope.signal;
export const progress = scope.progress;
export const log = scope.log;
