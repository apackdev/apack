<script setup lang="ts">
import { useState } from '#generated/fe.ts';

const { state: pages } = useState('pages');
</script>

<template>
  <div class="p-4">
    <h1 data-testid="fixture-pages-title">{{ pages.data.label }}</h1>
  </div>
</template>
