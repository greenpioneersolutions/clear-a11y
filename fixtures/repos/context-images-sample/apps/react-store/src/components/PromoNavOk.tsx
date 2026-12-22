// Correct pattern: words as text, the logo as an image, and an icon next to its text.
export function PromoNavOk() {
  return (
    <header>
      <a href="/">
        <img src="/img/trail-shop-logo.svg" alt="Trail Shop" width="160" height="40" />
      </a>
      <nav aria-label="Shop">
        <a href="/boots">Boots</a>
        <a href="/cart">
          <img src="/img/cart.svg" alt="" width="24" height="24" /> Cart
        </a>
      </nav>
      <p className="promo">Free returns, always</p>
      <form action="/newsletter" method="post">
        <button type="submit">Subscribe</button>
      </form>
    </header>
  );
}
