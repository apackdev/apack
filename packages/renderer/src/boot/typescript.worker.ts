// The worker behind every TypeScript and JavaScript text in the app
import { initialize } from 'monaco-editor/esm/vs/common/initialize.js';
import { AppTypeScriptWorker } from './typescript-scripts.ts';

type Data = ConstructorParameters<typeof AppTypeScriptWorker>[1];

self.onmessage = () => initialize<Data>((context, data) => new AppTypeScriptWorker(context, data));
