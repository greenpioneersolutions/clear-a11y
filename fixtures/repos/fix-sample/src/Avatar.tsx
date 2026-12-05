// Seeded barrier: profile photo without alt text. Fix: alt with the person's name.
export function Avatar({ name, photo }: { name: string; photo: string }) {
  return <img className="avatar" src={photo} data-name={name} width={48} height={48} />;
}
