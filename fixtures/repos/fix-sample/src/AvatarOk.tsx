// Correct pattern: the photo's alt text names the person. Must produce no findings.
export function AvatarOk({ name, photo }: { name: string; photo: string }) {
  return <img className="avatar" src={photo} alt={name} width={48} height={48} />;
}
