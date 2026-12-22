// Sets document.title from the deepest matched route's handle.title.
import { useEffect } from 'react';
import { Outlet, useMatches } from 'react-router-dom';

export function RootLayout() {
  const matches = useMatches();
  const handle = matches[matches.length - 1]?.handle as { title?: string } | undefined;
  useEffect(() => {
    if (handle?.title) document.title = handle.title;
  }, [handle]);
  return <Outlet />;
}
