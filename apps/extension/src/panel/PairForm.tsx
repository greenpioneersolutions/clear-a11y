import { useState } from 'preact/hooks';
import type { PanelRequest } from '../shared/messages.js';
import type { PanelState } from './store.js';

export function PairForm({ state, send }: { state: PanelState; send: (r: PanelRequest) => void }) {
  const [code, setCode] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = code.trim();
        if (trimmed) send({ type: 'pair', code: trimmed });
      }}
    >
      <p>
        <label for="pair-code">Pairing code from your terminal</label>
      </p>
      <div class="row">
        <input
          id="pair-code"
          type="text"
          autocomplete="one-time-code"
          autocapitalize="characters"
          spellcheck={false}
          value={code}
          aria-describedby={state.pairMessage ? 'pair-error' : undefined}
          aria-invalid={state.pairMessage ? 'true' : undefined}
          onInput={(e) => setCode(e.currentTarget.value)}
        />
        <button type="submit" class="primary">
          Pair
        </button>
      </div>
      {state.pairMessage ? (
        <p id="pair-error" class="error" role="alert">
          {state.pairMessage}
        </p>
      ) : null}
    </form>
  );
}
