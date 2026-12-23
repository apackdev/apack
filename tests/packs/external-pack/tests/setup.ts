// Unit tests run the pack's content, repositories and systems against an in-memory EARS (@apackdev/testing/harness)
import { setupPackTests } from '@apackdev/testing/harness';
import pack from '../pack.ts';

await setupPackTests({ pack });
