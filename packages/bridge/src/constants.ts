/** 2: reconnects use challenge-response instead of sending the session token (ADR 0027). */
export const PROTOCOL_VERSION = 2;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 7341;
export const EXTENSION_PATH = '/extension';
/** ID of the unpacked extension built from apps/extension (manifest "key", ADR 0027). Computed from the manifest key. */
export const PINNED_EXTENSION_ID = 'cbfmbgnafidlcfmidaicggbincmphfcb';
