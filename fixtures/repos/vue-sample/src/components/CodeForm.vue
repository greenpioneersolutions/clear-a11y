<!-- Seeded barrier (3.3.8, failure F109): the sign-in code field cancels paste with .prevent, so people can't paste the code from a text message or an authenticator app. -->
<template>
  <form class="code-form" @submit.prevent="$emit('verify', code)">
    <label for="code-form-code">Verification code</label>
    <input
      id="code-form-code"
      v-model="code"
      name="code"
      inputmode="numeric"
      autocomplete="one-time-code"
      @paste.prevent
    >
    <button type="submit">Verify</button>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';

const code = ref('');
defineEmits<{ verify: [code: string] }>();
</script>
