// Correct pattern (3.3.8): the password field accepts paste, and the split code boxes cancel the
// browser's paste only to spread the pasted code over the boxes. Must produce no findings.
import { useState, type ClipboardEvent, type FormEvent } from 'react';

const BOXES = [0, 1, 2, 3, 4, 5];

export function SignInFormOk({ onSubmit }: { onSubmit: (event: FormEvent) => void }) {
  const [digits, setDigits] = useState(['', '', '', '', '', '']);

  function fillBoxes(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, BOXES.length);
    setDigits(BOXES.map((i) => pasted.charAt(i)));
  }

  return (
    <form id="signin-ok" onSubmit={onSubmit}>
      <label htmlFor="signin-ok-email">Email address</label>
      <input id="signin-ok-email" type="email" name="email" autoComplete="email" />
      <label htmlFor="signin-ok-password">Password</label>
      <input
        id="signin-ok-password"
        type="password"
        name="password"
        autoComplete="current-password"
      />
      <fieldset>
        <legend>Verification code</legend>
        {BOXES.map((i) => (
          <input
            key={i}
            name="otp"
            aria-label={`Digit ${i + 1} of ${BOXES.length}`}
            inputMode="numeric"
            maxLength={1}
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            value={digits[i]}
            onChange={(e) => setDigits((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
            onPaste={fillBoxes}
          />
        ))}
      </fieldset>
      <button type="submit">Sign in</button>
    </form>
  );
}
