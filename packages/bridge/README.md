# @clear-a11y/bridge

The local engine behind the [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) Chrome extension. The bridge is a WebSocket server that binds to loopback only (`127.0.0.1:7341`). The extension connects to it, pairs with a one-time code printed in your terminal, and then asks it to scan the tab you are looking at. The full engine runs on your machine, so no page content leaves it unless you configured an AI provider. If the config sets `analytics.endpoint`, the bridge also sends one opt-in run event per scan (source `extension`, counts and finding ids only) to that server after answering the extension ([ADR 0031](../../docs/adr/0031-extension-and-mcp-run-events.md)).

## Install

```sh
npm install @clear-a11y/bridge
```

## Example

The message protocol is shared by the extension and the bridge. It is browser-safe and only needs `zod`, `@clear-a11y/core` and Web Crypto. The reconnect challenge-response helpers (`keyId`, `proof`, `verifyProof`, `randomNonce`) are exported from the same entry point, so both sides compute proofs with the same code. The session token is sent once, in `paired`; later hellos prove it instead (ADR 0027, rule 3). `RELAY_CDP_METHODS` is the relay's allow-list: the bridge forwards only these CDP methods to the user's tab, and the extension checks the same list.

```ts
import { PROTOCOL_VERSION } from '@clear-a11y/bridge';
import { parseServerMessage } from '@clear-a11y/bridge/protocol';

socket.send(
  JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, extensionVersion: '0.1.0' }),
);
socket.onmessage = (event) => {
  const message = parseServerMessage(String(event.data)); // undefined when invalid
  if (message?.type === 'pair-required') promptForCode();
};
```

See the [documentation](https://greenpioneersolutions.github.io/clear-a11y/).

The bridge is started with `clear-a11y connect` (from a built clone: `node apps/cli/dist/main.js connect`) or the container image, with Docker or Podman (see [Running in a container](../../docs/containers.md)). Setup, pairing, privacy and troubleshooting are in the [Chrome extension guide](../../docs/extension.md); the security model is in [ADR 0027](../../docs/adr/0027-chrome-extension.md).
