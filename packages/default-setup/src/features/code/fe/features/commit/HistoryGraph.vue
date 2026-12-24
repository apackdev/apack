<template>
  <!-- One row of the drawn history: the lanes running through it, the commit's dot, and its lines to its parents -->
  <svg :width="LANE * width" :height="height" class="shrink-0" aria-hidden="true" data-testid="commit-lanes">
    <g stroke="currentColor" class="text-line-strong">
      <line v-for="at in row.through" :key="`t${at}`" :x1="x(at)" :y1="0" :x2="x(at)" :y2="height / 2" />
      <line
        v-for="at in row.below"
        :key="`b${at}`"
        :x1="x(at === row.lane || row.merges.includes(at) ? row.lane : at)"
        :y1="height / 2"
        :x2="x(at)"
        :y2="height"
      />
    </g>
    <circle :cx="x(row.lane)" :cy="height / 2" r="3" class="fill-accent" />
  </svg>
</template>

<script setup lang="ts">
import type { LaneRow } from '../../utils/history-lanes.ts';

/** `width` is in lanes, `height` that of the row it is drawn in, which its lines cross from edge to edge */
defineProps<{ row: LaneRow; width: number; height: number }>();

const LANE = 10;
const x = (lane: number) => LANE / 2 + lane * LANE;
</script>
