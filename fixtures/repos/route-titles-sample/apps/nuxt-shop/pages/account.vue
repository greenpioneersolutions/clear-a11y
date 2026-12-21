<script setup lang="ts">
// Correct pattern: a parent page sets the title for its child pages.
useSeoMeta({ title: 'Your account | Trail Shop' });
</script>

<template>
  <main>
    <h1>Your account</h1>
    <NuxtPage />
  </main>
</template>
