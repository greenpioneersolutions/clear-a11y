<!-- Seeded barriers: a product card the Svelte compiler warns about. -->
<script lang="ts">
  interface Product {
    name: string;
    image: string;
  }
  let { product, onOpen, onAdd }: { product: Product; onOpen: () => void; onAdd: () => void } =
    $props();
  let quantity: number = $state(1);
</script>

<article class="card">
  <img src={product.image}>
  <h2>{product.name}</h2>
  <div class="details" onclick={onOpen}>View details</div>
  <!-- svelte-ignore a11y_autofocus -->
  <input type="number" aria-label="Quantity" bind:value={quantity} autofocus>
  <a href="#">Add to wishlist</a>
  <button type="button" onclick={onAdd}><svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 3h18v18H3z"></path></svg></button>
  <div role="buton">Compare</div>
  <p aria-labeledby="price-help">From $49</p>
</article>

<style lang="scss">
  $gap: 1rem;
  .card {
    display: grid;
    gap: $gap;
  }
</style>
