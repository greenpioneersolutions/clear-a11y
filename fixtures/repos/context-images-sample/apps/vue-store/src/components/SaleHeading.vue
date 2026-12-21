<!-- Barriers (1.4.5): a heading and a banner drawn as pictures of words. -->
<template>
  <section>
    <h2><img src="@/assets/heading-new-arrivals.png" alt="New arrivals"></h2>
    <img :src="saleBanner" alt="">
  </section>
</template>

<script setup>
import saleBanner from '../assets/sale-banner.svg';
</script>
