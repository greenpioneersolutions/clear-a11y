import { scanDocument } from '@clear-a11y/engine-static/in-page';
import type { SoloGlobal } from './api.js';

// Bundled as solo.js (iife) and injected with chrome.scripting into the ISOLATED world of the tab
// being checked. The service worker then calls `globalThis.__clearA11ySolo.scan(page)`.
// Typed through SoloGlobal instead of `any`: the global is declared in ./api.ts.
(globalThis as SoloGlobal).__clearA11ySolo = { scan: scanDocument };
