// Counts the words of the text it is started with, off the app's event loop. It is bundled whole and has no module
// bridge, so it imports nothing the host shares with packs.
import { parentPort, workerData } from 'node:worker_threads';

parentPort!.postMessage((workerData as string).split(/\s+/).filter(Boolean).length);
