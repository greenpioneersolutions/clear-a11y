// A lazily loaded route module that sets the title when it renders.
import { useEffect } from 'react';

export function Component() {
  useEffect(() => {
    document.title = 'Help | Sample shop';
  }, []);
  return (
    <main>
      <h1>Help</h1>
    </main>
  );
}
