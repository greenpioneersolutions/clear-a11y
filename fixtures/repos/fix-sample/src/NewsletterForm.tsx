// Seeded barrier: the "Email" label is not tied to its input. Fix: htmlFor on the label, id on the input.
export function NewsletterForm() {
  return (
    <form action="/subscribe" method="post">
      <label className="field-label">Email</label>
      <input type="email" name="email" autoComplete="email" />
      <button type="submit">Subscribe</button>
    </form>
  );
}
