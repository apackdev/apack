/** One region a page, found by this attribute, whichever copy of this package asks */
const REGION = 'data-announcements';

/** Where what is said goes: read out by a screen reader and seen by nobody else. It must be there before it says anything */
export function announcementRegion(): HTMLElement {
  const existing = document.querySelector<HTMLElement>(`[${REGION}]`);
  if (existing) return existing;
  const region = document.createElement('div');
  region.setAttribute(REGION, '');
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  return document.body.appendChild(region);
}

/** Says `text` to a screen reader, for what a key did that is only seen: where an item was moved to, what was selected */
export function announce(text: string): void {
  const region = announcementRegion();
  // Only a change is read out, so the same words again are made another text
  region.textContent = region.textContent === text ? `${text}\u00A0` : text;
}
