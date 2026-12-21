<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t, locale } = useI18n();
</script>

<template>
  <main>
    <h1>{{ t('greeting') }}</h1>
    <button type="button" @click="locale = locale === 'en' ? 'es' : 'en'">English / Español</button>
  </main>
</template>
