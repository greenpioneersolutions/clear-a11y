import { useEffect, useState } from 'preact/hooks';
import type { PanelRequest } from '../shared/messages.js';
import type { PanelState } from './store.js';

export function connectionText(state: PanelState): string {
  switch (state.connection) {
    case 'ready':
      return `Local engine connected${state.bridgeVersion ? `, version ${state.bridgeVersion}` : ''}`;
    case 'pair-required':
      return 'Local engine needs pairing';
    case 'connecting':
      return `Connecting to the local engine on port ${state.port}`;
    case 'error':
      return (
        state.connectionMessage ??
        `Could not reach the local engine on port ${state.port}. Start it with \`clear-a11y connect\` (from a clone: \`node apps/cli/dist/main.js connect\`).`
      );
    case 'off':
      return 'Solo: checks run in this extension';
  }
}

export function ConnectionBar({
  state,
  send,
}: {
  state: PanelState;
  send: (r: PanelRequest) => void;
}) {
  const [port, setPort] = useState(String(state.port));
  useEffect(() => {
    setPort(String(state.port));
  }, [state.port]);

  const portNumber = Number(port);
  const valid = Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65535;
  const connected = state.connection !== 'off' && state.connection !== 'error';

  return (
    <div>
      <p>{connectionText(state)}</p>
      {state.aiProvider && state.aiProvider !== 'none' ? (
        <p class="muted">AI provider: {state.aiProvider}</p>
      ) : null}
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) send({ type: 'connect', port: portNumber });
        }}
      >
        <label for="port">Port</label>
        <input
          id="port"
          type="number"
          min="1"
          max="65535"
          value={port}
          aria-describedby={valid ? undefined : 'port-error'}
          aria-invalid={valid ? undefined : 'true'}
          onInput={(e) => setPort(e.currentTarget.value)}
        />
        <button type="submit" disabled={!valid}>
          Connect
        </button>
        <button type="button" disabled={!connected} onClick={() => send({ type: 'disconnect' })}>
          Disconnect
        </button>
      </form>
      {/* Always rendered, so screen readers announce the error when it appears (WCAG 4.1.3). */}
      <p id="port-error" class="error" aria-live="polite">
        {valid ? '' : 'Enter a port between 1 and 65535.'}
      </p>
    </div>
  );
}
