// What the user reads before agreeing to a pack a link asked for. The link's own text is all the app knows about the
// pack at this point, so every part that says whose it is has to be on screen.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import type { PackInstallRequest } from '@apackdev/host/fe';
import InstallReview from '@/views/packs/InstallReview.vue';

let app: App | undefined;
const confirm = vi.fn();
const decline = vi.fn();
async function render(request: PackInstallRequest): Promise<HTMLElement> {
  app = createApp(InstallReview, { request, onConfirm: confirm, onDecline: decline });
  const el = document.body.appendChild(document.createElement('div'));
  app.mount(el);
  await nextTick();
  // The dialog is drawn in the body, outside where the component is mounted
  return document.querySelector<HTMLElement>('[role="dialog"]')!;
}
afterEach(() => {
  app?.unmount();
  document.body.replaceChildren();
  confirm.mockClear();
  decline.mockClear();
});

const press = (dialog: HTMLElement, label: string) =>
  [...dialog.querySelectorAll('button')].find((button) => button.textContent?.trim() === label)!.click();

describe('the question a link raises', () => {
  it('names the publisher, the repository and the version of a GitHub pack', async () => {
    const dialog = await render({ packSlug: 'acme/memos@v1.2.0', sourceKind: 'github' });

    expect(dialog.textContent).toContain('Install memos?');
    for (const fact of ['acme', 'github.com/acme/memos', 'v1.2.0']) expect(dialog.textContent).toContain(fact);
  });

  it('shows the whole address and checksum of an archive', async () => {
    const dialog = await render({ packSlug: 'https://example.com/packs/memos-1.0.0.tgz', sourceKind: 'url', sha256: 'a'.repeat(64) });

    for (const fact of ['example.com', 'https://example.com/packs/memos-1.0.0.tgz', 'a'.repeat(64)])
      expect(dialog.textContent).toContain(fact);
  });

  it('answers yes and no apart', async () => {
    const dialog = await render({ packSlug: 'acme/memos', sourceKind: 'github' });
    press(dialog, 'Cancel');
    expect(decline).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();

    press(dialog, 'Install');
    expect(confirm).toHaveBeenCalledOnce();
  });
});
