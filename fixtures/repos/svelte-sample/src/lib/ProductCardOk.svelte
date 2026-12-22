<!-- Correct pattern: the same product card, with nothing for the Svelte compiler to warn about. -->
<script lang="ts">
  interface Product {
    name: string;
    image: string;
    imageAlt: string;
    url: string;
  }
  let { product, onAdd, onWish }: { product: Product; onAdd: () => void; onWish: () => void } =
    $props();
  let quantity: number = $state(1);
</script>

<article class="card">
  <img src={product.image} alt={product.imageAlt}>
  <h2>{product.name}</h2>
  <a href={product.url}>View details</a>
  <input type="number" aria-label="Quantity" bind:value={quantity}>
  <button type="button" onclick={onWish}>Add to wishlist</button>
  <button type="button" aria-label="Add to cart" onclick={onAdd}><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path d="M3 3h18v18H3z"></path></svg></button>
  <button type="button">Compare</button>
  <p aria-describedby="price-help">From $49</p>
  <p id="price-help">Prices include tax.</p>
</article>

<style lang="scss">
  $gap: 1rem;
  .card {
    display: grid;
    gap: $gap;
  }
</style>
