<!-- Correct pattern (3.3.8): the code field cancels the browser's paste only to put the pasted code in without its spaces and dashes. Must produce no findings. -->
<template>
  <form class="code-form" @submit.prevent="$emit('verify', code)">
    <label for="code-form-ok-code">Verification code</label>
    <input
      id="code-form-ok-code"
      v-model="code"
      name="code"
      inputmode="numeric"
      autocomplete="one-time-code"
      @paste.prevent="fillCode"
    >
    <button type="submit">Verify</button>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';

const code = ref('');
defineEmits<{ verify: [code: string] }>();

function fillCode(event: ClipboardEvent) {
  code.value = (event.clipboardData?.getData('text') ?? '').replace(/[\s-]/g, '');
}
</script>
