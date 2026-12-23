/** Shows a few words beside the pointer while something is dragged, in place of a picture of one of several things */
export function dragLabel(transfer: DataTransfer, text: string): void {
  const label = document.createElement('div');
  label.textContent = text;
  label.className = 'fixed rounded-md bg-accent px-2 py-1 text-xs text-fg-on-accent';
  // It has to be drawn to be pictured, out of sight of the person
  label.style.top = '-100px';
  document.body.append(label);
  transfer.setDragImage(label, -8, -8);
  setTimeout(() => label.remove());
}
