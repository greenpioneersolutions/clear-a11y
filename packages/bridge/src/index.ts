// Node entry point. The extension imports only the browser-safe `@clear-a11y/bridge/protocol` subpath.
export * from './constants.js';
export * from './protocol.js';
export {
  startBridge,
  CLOSE_CODES,
  COMMAND_TIMEOUT_MS,
  HELLO_TIMEOUT_MS,
  UNPAIRED_TIMEOUT_MS,
  MAX_BAD_MESSAGES,
  MAX_MESSAGE_BYTES,
  PING_INTERVAL_MS,
  type Bridge,
  type BridgeOptions,
} from './server.js';
export {
  Pairing,
  CODE_ALPHABET,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  type PairResult,
  type PairingOptions,
} from './pairing.js';
export { assertBindable, isAllowedExtensionOrigin, isLoopbackHost } from './origin.js';
export {
  RelayCore,
  TAB_SESSION,
  FALLBACK_BROWSER_CONTEXT_ID,
  type CdpRequest,
  type ExtensionPort,
} from './relay-core.js';
export {
  runTabScan,
  liveToScanResult,
  type TabScanDeps,
  type TabScanOutput,
  type TabScanRequest,
} from './scan-tab.js';
export {
  sweepStaleStorageState,
  toStorageState,
  type CdpCookie,
  type StorageState,
  type SweepOptions,
} from './storage-state.js';
