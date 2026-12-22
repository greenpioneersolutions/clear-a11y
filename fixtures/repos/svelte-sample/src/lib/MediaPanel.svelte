<!-- Seeded barriers: a media panel in Svelte 4 syntax (export let, on:) the compiler warns about. -->
<script>
  export let src;
  export let sizes = [];
  let size = sizes[0];
  let preview = false;
</script>

<section class="media">
  <h2 aria-hidden="true">Watch the demo</h2>
  <video {src} autoplay></video>
  <figure>
    <img src="/trail-map.png" alt="Trail map of the Blue Ridge loop">
    <figcaption>The Blue Ridge loop, 12 km</figcaption>
    <p>Updated every spring.</p>
  </figure>
  <label>Size</label>
  <select bind:value={size}>{#each sizes as s}<option>{s}</option>{/each}</select>
  <span class="hint" on:mouseover={() => (preview = true)}>Size guide</span>
  <div tabindex="3" class="gallery">Gallery</div>
  <h3 class="divider"></h3>
</section>
