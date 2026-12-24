<template>
  <Example of="Select" stacked>
    <Select v-model="model" label="Model" :options="MODELS" searchable />
    <div class="flex gap-2">
      <Select v-model="none" size="sm" label="Small" :options="ORDERS" />
      <Select v-model="order" label="Wrong" :options="ORDERS" error="Not for this list" />
      <Select v-model="order" label="Disabled" :options="ORDERS" disabled />
    </div>
  </Example>
  <Example of="Segmented" stacked>
    <Segmented v-model="order" label="Order" :options="ORDERS" />
    <Segmented v-model="side" size="sm" label="Panel" hint="Where the list is." :options="SIDES" />
    <Segmented v-model="side" label="Disabled" :options="SIDES" disabled />
  </Example>
  <Example of="Switch" stacked>
    <Switch v-model="isOn" label="Restore the terminals" hint="Those that were open when the app was closed." />
    <Switch v-model="isOff" label="Ring the bell" />
    <Switch v-model="isOn" label="Disabled" disabled />
  </Example>
  <Example of="Checkbox" stacked>
    <Checkbox v-model="isOn" label="Notes" hint="42 of them." />
    <Checkbox v-model="isOff" label="Some of the prompts" indeterminate />
    <Checkbox v-model="isOff" label="Actions" error="One of them is open" />
    <Checkbox v-model="isOn" label="Disabled" disabled />
  </Example>
  <Example of="Slider" stacked>
    <Slider v-model="share" label="Opacity" :min="0" :max="100" unit="%" />
    <Slider v-model="minute" label="Reminder" :min="0" :max="1439" :format="timeOf" />
    <Slider v-model="share" label="Disabled" :min="0" :max="100" disabled />
  </Example>
  <Example of="ColorPicker">
    <ColorPicker v-model="color" label="Color of Urgent" allow-clear />
    <ColorPicker v-model="color" label="Color of Urgent" size="sm" />
    <ColorPicker :model-value="null" label="Color of Later" />
    <ColorPicker v-model="color" label="Color of Urgent" disabled />
  </Example>
  <Example of="EmojiPicker"><EmojiPicker v-model="emoji" label="Icon of Groceries" /></Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { PanelLeft, PanelRight } from 'lucide-vue-next';
import Checkbox from '@apackdev/ui/design/Checkbox';
import ColorPicker from '@apackdev/ui/design/ColorPicker';
import EmojiPicker from '@apackdev/ui/design/EmojiPicker';
import Segmented from '@apackdev/ui/design/Segmented';
import Select from '@apackdev/ui/design/Select';
import Slider from '@apackdev/ui/design/Slider';
import Switch from '@apackdev/ui/design/Switch';
import { formatTime } from '@apackdev/ui/format';
import Example from './Example.vue';

const MODELS = [
  { heading: 'Anthropic' },
  { value: 'opus', label: 'Opus', description: 'For long work with many steps' },
  { value: 'haiku', label: 'Haiku', description: 'For short answers at once' },
  { heading: 'On this machine' },
  { value: 'local', label: 'Local', disabled: true },
];
const ORDERS = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'name', label: 'Name' },
];
const SIDES = [
  { value: 'left', label: 'Left', icon: PanelLeft },
  { value: 'right', label: 'Right', icon: PanelRight },
];

const model = ref<string | undefined>('opus');
const none = ref<string>();
const order = ref<string | undefined>('newest');
const side = ref<string | undefined>('left');
const isOn = ref(true);
const isOff = ref(false);
const share = ref(60);
const minute = ref(8 * 60 + 30);
const timeOf = (minuteOfDay: number) => formatTime(new Date(2026, 0, 1, 0, minuteOfDay));
const color = ref<string | null>('#f87171');
const emoji = ref<string | null>('🥕');
</script>
