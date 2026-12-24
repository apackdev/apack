// Unit tests run the pack's content, repositories and systems against an in-memory EARS (@apackdev/tools/testing/harness)
import { setupPackTests } from '@apackdev/tools/testing/harness';
import pack from '../pack.ts';

await setupPackTests({ pack });
