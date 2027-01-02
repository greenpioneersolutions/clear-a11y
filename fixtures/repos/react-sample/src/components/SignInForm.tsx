// Seeded barriers (3.3.8, failure F109): the password field and the sign-in code field cancel
// paste, so people can't paste from a password manager or copy the code from a text message.
import type { ClipboardEvent, FormEvent } from 'react';

function blockPaste(event: ClipboardEvent<HTMLInputElement>) {
  event.preventDefault();
}

export function SignInForm({ onSubmit }: { onSubmit: (event: FormEvent) => void }) {
  return (
    <form id="signin" onSubmit={onSubmit}>
      <label htmlFor="signin-email">Email address</label>
      <input id="signin-email" type="email" name="email" autoComplete="email" />
      <label htmlFor="signin-password">Password</label>
      <input
        id="signin-password"
        type="password"
        name="password"
        autoComplete="current-password"
        onPaste={(e) => e.preventDefault()}
      />
      <label htmlFor="signin-code">Verification code</label>
      <input
        id="signin-code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        onPaste={blockPaste}
      />
      <button type="submit">Sign in</button>
    </form>
  );
}
