export interface NavItem {
  id: string;
  label: string;
  href: string;
}

export function SideNav({ items, current }: { items: readonly NavItem[]; current: string }) {
  return (
    <nav class="ca-side" aria-label="Report sections">
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={item.href} aria-current={item.id === current ? 'page' : undefined}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
