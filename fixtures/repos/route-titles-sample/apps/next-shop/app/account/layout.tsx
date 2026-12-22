// Correct pattern: the account section's layout gives its pages a title.
import type { ReactNode } from 'react';

export const metadata = {
  title: { default: 'Your account | Sample shop', template: '%s | Your account' },
};

export default function AccountLayout({ children }: { children: ReactNode }) {
  return <section>{children}</section>;
}
