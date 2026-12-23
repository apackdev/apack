<template>
  <div class="max-w-4xl">
    <!-- Header Section -->
    <div class="mb-8">
      <h2 class="text-xl font-semibold text-white mb-2">Personal Information</h2>
      <p class="text-sm text-neutral-500">
        Manage your personal details and contact information. This information is only stored locally on your device, to be used in AI
        workflows.
      </p>
    </div>

    <!-- Personal Details Card -->
    <div class="bg-neutral-900/50 border border-neutral-800 rounded-xl p-6 mb-6">
      <div class="flex items-center gap-2 mb-6">
        <User class="w-4 h-4 text-neutral-400" />
        <h3 class="text-sm font-medium text-neutral-300 uppercase tracking-wider">Personal Details</h3>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <!-- Name Field -->
        <div class="group">
          <label for="name" class="block text-xs font-medium text-neutral-400 mb-2.5"> Full Name </label>
          <div class="relative">
            <input
              id="name"
              v-model="formData.name"
              type="text"
              placeholder="John Doe"
              @input="handleNameInput"
              class="w-full px-4 py-2.5 bg-neutral-800/50 border border-neutral-700/50 rounded-lg text-white placeholder-neutral-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500/50 hover:border-neutral-600 transition-all"
            />
          </div>
          <p class="mt-1.5 text-xs text-neutral-600"> How you'd like to be addressed </p>
        </div>

        <!-- Phone Field -->
        <div class="group">
          <label for="phone" class="block text-xs font-medium text-neutral-400 mb-2.5"> Phone Number </label>
          <div class="relative">
            <input
              id="phone"
              v-model="formData.phoneNumber"
              type="tel"
              placeholder="(555) 123-4567"
              @input="handlePhoneInput"
              maxlength="14"
              class="w-full px-4 py-2.5 bg-neutral-800/50 border border-neutral-700/50 rounded-lg text-white placeholder-neutral-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500/50 hover:border-neutral-600 transition-all"
            />
          </div>
          <p class="mt-1.5 text-xs text-neutral-600"> For important notifications </p>
        </div>
      </div>
    </div>

    <!-- Address Card -->
    <div class="bg-neutral-900/50 border border-neutral-800 rounded-xl p-6">
      <div class="flex items-center gap-2 mb-6">
        <MapPin class="w-4 h-4 text-neutral-400" />
        <h3 class="text-sm font-medium text-neutral-300 uppercase tracking-wider">Address Information</h3>
      </div>

      <AddressInput v-model="formData.address" @update:modelValue="edited" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { isEqual } from '@apackdev/host/fe';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import { User, MapPin } from 'lucide-vue-next';
import AddressInput from './AddressInput.vue';
import type { AppPersonalInfo, SettingsWriteResult } from '@apackdev/sdk/types';
import type { SettingUpdate } from '@apackdev/sdk/fe';

interface Props {
  settings?: AppPersonalInfo;
  saveSetting: (update: SettingUpdate) => Promise<SettingsWriteResult>;
}

const props = defineProps<Props>();
const snapshot = useWindowSettingsSnapshot();

const readForm = () =>
  JSON.parse(
    JSON.stringify({
      ...props.settings,
      name: props.settings?.name || '',
      phoneNumber: props.settings?.phoneNumber || '',
      address: props.settings?.address || {
        street: '',
        street2: '',
        city: '',
        state: '',
        postalCode: '',
        country: 'US',
      },
    }),
  ) as Required<AppPersonalInfo>;
const readStored = () => JSON.parse(JSON.stringify(props.settings ?? {})) as AppPersonalInfo;
let persisted = readForm();
/** What the settings hold, as far as this form knows: what they last said, or what it has saved since */
let stored = readStored();
const formData = ref(readForm());
let version = 0;
type PersonalSave = { value: AppPersonalInfo; version: number; supersededAt?: number };
let submitted: PersonalSave | undefined;
function edited() {
  version++;
  debouncedSave();
}

// Format phone number as user types
const formatPhoneNumber = (value: string) => {
  // Remove all non-digits
  const cleaned = value.replace(/\D/g, '');

  // Format as (XXX) XXX-XXXX
  const match = cleaned.match(/^(\d{0,3})(\d{0,3})(\d{0,4})$/);
  if (!match) return value;

  if (match[1] && !match[2]) {
    return match[1];
  } else if (match[2] && !match[3]) {
    return `(${match[1]}) ${match[2]}`;
  } else if (match[3]) {
    return `(${match[1]}) ${match[2]}-${match[3]}`;
  }
  return value;
};

// Handle phone input with formatting
const handlePhoneInput = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const formatted = formatPhoneNumber(input.value);
  formData.value.phoneNumber = formatted;
  input.value = formatted;
  edited();
};

// Handle name input
const handleNameInput = () => {
  edited();
};

// One in-flight save lets an echo acknowledge its own draft without discarding later typing. What is typed meanwhile
// is saved after it, once the form is closed too, when the settings no longer reach it: it follows what that save stored.
const { debounced: debouncedSave, cancel } = useDebouncedSave(async () => {
  if (submitted) return;
  const pending: PersonalSave = { value: JSON.parse(JSON.stringify(formData.value)) as AppPersonalInfo, version };
  submitted = pending;
  try {
    const { status } = await props.saveSetting({
      path: [],
      value: pending.value,
      condition: snapshot.value ? { runId: snapshot.value.runId, expected: { exists: true, value: stored } } : undefined,
    });
    if (status === 'saved' && pending.supersededAt === undefined) stored = pending.value;
  } finally {
    submitted = undefined;
    if (version > (pending.supersededAt ?? pending.version)) debouncedSave();
  }
});
watch(
  () => props.settings,
  () => {
    stored = readStored();
    const next = readForm();
    if (isEqual(next, persisted)) return;
    persisted = next;
    if (submitted && isEqual(next, submitted.value)) return;
    cancel();
    if (submitted) submitted.supersededAt = ++version;
    formData.value = next;
  },
  { deep: true },
);
</script>
