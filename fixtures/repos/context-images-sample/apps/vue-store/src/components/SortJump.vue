<!-- Barrier (3.2.2): choosing a category loads its page at once. -->
<template>
  <label for="category">Category</label>
  <select id="category" @change="openCategory">
    <option value="boots">Boots</option>
    <option value="jackets">Jackets</option>
  </select>
</template>

<script>
export default {
  methods: {
    openCategory(event) {
      this.$router.push(`/category/${event.target.value}`);
    },
  },
};
</script>
