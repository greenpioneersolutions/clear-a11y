<!-- Correct pattern: the same media panel, with nothing for the Svelte compiler to warn about. -->
<script>
  export let src;
  export let captions;
  export let sizes = [];
  let size = sizes[0];
  let preview = false;
</script>

<section class="media">
  <h2>Watch the demo</h2>
  <video {src} controls>
    <track kind="captions" src={captions} srclang="en" label="English">
  </video>
  <figure>
    <img src="/trail-map.png" alt="Trail map of the Blue Ridge loop">
    <figcaption>The Blue Ridge loop, 12 km. Updated every spring.</figcaption>
  </figure>
  <label for="size">Size</label>
  <select id="size" bind:value={size}>{#each sizes as s}<option>{s}</option>{/each}</select>
  <button type="button" on:mouseover={() => (preview = true)} on:focus={() => (preview = true)} on:click={() => (preview = !preview)}>Size guide</button>
  <div class="gallery">Gallery</div>
</section>
