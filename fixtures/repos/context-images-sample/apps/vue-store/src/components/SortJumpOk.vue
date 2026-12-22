<!-- Correct pattern: the sort order changes the list on this page and only updates the query. -->
<template>
  <label for="sort">Sort by</label>
  <select id="sort" v-model="sort" @change="applySort">
    <option value="price">Price</option>
    <option value="name">Name</option>
  </select>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const sort = ref('price');

function applySort() {
  router.replace({ query: { sort: sort.value } });
}
</script>
