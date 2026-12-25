// @apackdev/tools/testing's mockService lasts for the test it's made in: made in a beforeEach it applies to each test,
// and made where no test runs (beforeAll, module scope) it fails instead of silently lapsing after the first test
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockService } from '@apackdev/tools/testing/harness';
import { services } from '@apackdev/sdk/services';

const scripted = { complete: vi.fn() };

describe('mockService in beforeEach', () => {
  beforeEach(() => {
    scripted.complete.mockClear();
    mockService('onboarding', scripted);
  });

  it('applies to the first test', () => {
    services.onboarding.complete();
    expect(scripted.complete).toHaveBeenCalledTimes(1);
  });

  it('applies to the next test', () => {
    services.onboarding.complete();
    expect(scripted.complete).toHaveBeenCalledTimes(1);
  });
});

describe('mockService outside a test', () => {
  let failure: unknown;
  beforeAll(() => {
    try {
      mockService('onboarding', scripted);
    } catch (error) {
      failure = error;
    }
  });

  it('fails naming where to make the mock', () => {
    expect(String(failure)).toContain("mockService('onboarding') ran outside a test");
    scripted.complete.mockClear();
    services.onboarding.complete();
    expect(scripted.complete).not.toHaveBeenCalled();
  });
});
