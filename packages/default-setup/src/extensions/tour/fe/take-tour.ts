// Takes a person on the tour, wherever they asked for it
import { notify } from '@apackdev/sdk/fe';

/** Settles once the tour is on the screen, or the person has been told that it isn't, with whether it is */
export async function takeTour(): Promise<boolean> {
  try {
    await window.electronAPI!.tour.open();
    return true;
  } catch {
    notify({ kind: 'error', title: "Couldn't open the tour", text: 'It closed before you could see it. Try again.' });
    return false;
  }
}
