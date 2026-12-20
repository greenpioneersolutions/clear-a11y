// Correct pattern: the label names its input with htmlFor. Must produce no findings.
export function NewsletterFormOk() {
  return (
    <form action="/subscribe" method="post">
      <label className="field-label" htmlFor="newsletter-email">
        Email
      </label>
      <input id="newsletter-email" type="email" name="email" autoComplete="email" />
      <button type="submit">Subscribe</button>
    </form>
  );
}
