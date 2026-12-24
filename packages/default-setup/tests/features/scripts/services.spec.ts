// What a script can call as its author sees it is what the features give: a service left out of either is an error here.
import type { ScriptServices, ServicesOf } from '@apackdev/sdk/define';
import { scriptServices } from '@apackdev/sdk/services';
import { expect, expectTypeOf, it } from 'vitest';
import type { PackFeatures } from '#generated/ref.ts';
import type { PackServices } from '../../../src/scripts/services.ts';

type AllOf<Union> = (Union extends unknown ? (each: Union) => void : never) extends (all: infer All) => void ? All : never;
type Given = AllOf<{ [Id in keyof PackFeatures]: ServicesOf<PackFeatures[Id]> }[keyof PackFeatures]>;

it('is every service the features give, beside the app’s own', () => {
  expectTypeOf<keyof PackServices>().toEqualTypeOf<keyof Given>();
  expectTypeOf<Given>().toExtend<PackServices>();
  expectTypeOf<ScriptServices>().toExtend<PackServices>();

  const services = scriptServices({ from: 'default-setup', via: 'action:Any' });
  for (const name of ['flows', 'data', 'chat', 'inference']) expect(services[name], name).toBeDefined();
});
