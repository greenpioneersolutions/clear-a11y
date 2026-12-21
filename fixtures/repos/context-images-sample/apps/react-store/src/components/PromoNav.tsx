// Barriers (1.4.5): navigation, a button and a promotion drawn as pictures of words.
export function PromoNav() {
  return (
    <nav aria-label="Shop">
      <a href="/boots">
        <img src="/img/nav_boots.gif" alt="Boots" />
      </a>
      <form action="/newsletter" method="post">
        <button type="submit">
          <img src="/img/btn-subscribe.png" alt="Subscribe" />
        </button>
      </form>
      <img src="/img/promo-free-returns.svg" alt="Free returns, always" />
    </nav>
  );
}
