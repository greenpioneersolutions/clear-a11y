import { useLayoutEffect, useRef } from 'preact/hooks';

interface Borrowed {
  attach(): void;
  restore(): void;
}

const active = new Set<Borrowed>();

/** Before printing: put every borrowed node back so the plain report prints in full. */
export function detachAllForPrint(): void {
  active.forEach((b) => b.restore());
}

/** After printing: borrow them again. */
export function reattachAfterPrint(): void {
  active.forEach((b) => b.attach());
}

/**
 * Shows a server-rendered node (a finding article or a report section) inside the app by moving
 * it, not copying it: escaping, ids and the review form's event listeners stay exactly as the
 * writer made them. A comment marks its home, and the node goes back there on unmount.
 */
export function Mount({ node }: { node: Element }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const marker = document.createComment('ca-mount');
    node.parentNode?.insertBefore(marker, node);
    const borrowed: Borrowed = {
      attach: () => {
        el.appendChild(node);
      },
      restore: () => {
        marker.parentNode?.insertBefore(node, marker);
      },
    };
    borrowed.attach();
    active.add(borrowed);
    return () => {
      active.delete(borrowed);
      borrowed.restore();
      marker.remove();
    };
  }, [node]);
  return <div ref={host} class="ca-mount" />;
}
