<template>
  <SettingsPage v-bind="$props">
    <Tools />

    <Section
      title="Model providers"
      help="Add a key for each of your accounts, and choose the one that is used. Chatting takes one of OpenAI or Anthropic."
      frame="lined"
    >
      <p v-if="status" class="flex items-start gap-2 px-4 py-3 text-xs text-fg-muted" data-testid="secrets-protection">
        <ShieldCheck v-if="status.protection === 'os-keystore'" :size="14" class="mt-px shrink-0 text-success" aria-hidden="true" />
        <ShieldAlert v-else :size="14" class="mt-px shrink-0 text-warning" aria-hidden="true" />
        <span>{{ PROTECTION[status.protection](status.backend) }}</span>
        <Button v-if="status.protection === 'unavailable'" size="sm" class="ml-auto shrink-0" @click="allowUnprotected">
          Store keys unprotected
        </Button>
      </p>
      <div v-for="provider in PROVIDERS" :key="provider.id" class="px-4 py-3" :data-testid="`secrets-provider-${provider.id}`">
        <div class="flex items-center gap-2">
          <h4 class="text-sm font-medium text-fg">{{ provider.label }}</h4>
          <span class="truncate text-xs text-fg-subtle">{{ provider.models }}</span>
          <div class="ml-auto flex shrink-0 items-center gap-1">
            <IconButton
              :icon="ExternalLink"
              :label="`Open where ${provider.label} gives out keys`"
              @click="openLink(API_KEY_URLS[provider.id])"
            />
            <Button size="sm" :icon="Plus" :aria-label="`Add a key for ${provider.label}…`" @click="addKey(provider)">Add key…</Button>
          </div>
        </div>
        <KeyList :keys="keysFor(provider.id)" is-one-used @use="use" @rename="rename" @replace="replace" @delete="remove" />
        <p v-if="isNoneUsed(provider.id)" class="mt-1 text-xs text-warning">
          No key is chosen. Calls to {{ provider.label }} fail until one is.
        </p>
      </div>
    </Section>

    <Section title="Custom keys" help="Keys for other services, by the name that what uses them asks for.">
      <template #actions><Button size="sm" :icon="Plus" @click="addKey({ id: 'custom' })">Add custom key…</Button></template>
      <KeyList v-if="keysFor('custom').length" :keys="keysFor('custom')" @rename="rename" @replace="replace" @delete="remove" />
      <p v-else class="text-xs text-fg-subtle">None yet.</p>
    </Section>

    <KeyDialog v-if="asked" v-bind="asked" @close="asked = undefined" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { ExternalLink, Plus, ShieldAlert, ShieldCheck } from 'lucide-vue-next';
import { useHostState } from '@apackdev/host/fe';
import { ask, confirm, notify, openLink } from '@apackdev/sdk/fe';
import { providerLabels, type ProviderName } from '@apackdev/sdk/models';
import type { SecretMetadata, SecretProvider, SecretsProtection } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Section from '@apackdev/ui/design/Section';
import { changeSecrets } from '@/transport/secrets';
import { API_KEY_URLS } from '@/views/settings/constants';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import KeyDialog from './KeyDialog.vue';
import KeyList from './KeyList.vue';
import Tools from './Tools.vue';

defineProps<PageHeading>();

const MODELS: Record<ProviderName, string> = {
  anthropic: 'Claude',
  openai: 'GPT',
  google: 'Gemini',
  groq: 'Fast inference',
  mistral: 'Mistral models',
  cohere: 'Command, Embed, Rerank',
};
const PROVIDERS = (Object.keys(providerLabels) as ProviderName[]).map((id) => ({ id, label: providerLabels[id], models: MODELS[id] }));

const PROTECTION: Record<SecretsProtection, (backend: string) => string> = {
  'os-keystore': (backend) => `Keys are encrypted, with their key held by ${backend}.`,
  'unprotected': () => 'Keys are encrypted with a key kept in a file on this system, which anyone who can read your files can use.',
  'unavailable': (backend) => `${backend} isn’t available on this system, so keys can’t be stored securely.`,
};

const { state } = useHostState('settings');
const status = computed(() => state.value.data.secretsStatus);
const keysFor = (provider: SecretProvider) => (state.value.data.secrets ?? []).filter((key) => key.provider === provider);
const isNoneUsed = (provider: SecretProvider) => {
  const keys = keysFor(provider);
  return keys.length > 0 && !keys.some(({ selected }) => selected);
};

/** What the dialog asks for, while it is open */
const asked = shallowRef<{
  title: string;
  action: string;
  suggestedName?: string;
  nameHint?: string;
  store: (key: { value: string; name: string }) => Promise<unknown>;
}>();

function addKey({ id, label }: { id: SecretProvider; label?: string }) {
  asked.value = {
    title: label ? `Add a key for ${label}` : 'Add a custom key',
    action: 'Add',
    // The only one needs no other name than its provider's
    suggestedName: label && keysFor(id).length === 0 ? label : '',
    nameHint: label ? 'Tells it from other keys of this provider, such as “Work”.' : 'What the key is for.',
    store: ({ value, name }) => changeSecrets('add', { provider: id, label: name, value }),
  };
}

function replace(key: SecretMetadata) {
  asked.value = {
    title: `Replace the key “${key.label}”`,
    action: 'Replace',
    store: ({ value }) => changeSecrets('replaceValue', { id: key.id, value }),
  };
}

/** Makes a change to the keys, and says why when it can't be made. The list shows the keys as they are stored */
async function attempt(what: string, change: () => Promise<unknown>) {
  try {
    await change();
  } catch (error) {
    notify({ kind: 'error', title: `Couldn’t ${what}`, text: errorMessage(error) });
  }
}

const use = (key: SecretMetadata) => attempt(`use “${key.label}”`, () => changeSecrets('select', { id: key.id }));
const allowUnprotected = () => attempt('store keys unprotected', () => changeSecrets('allowUnprotected', {}));

async function rename(key: SecretMetadata) {
  const name = await ask({ title: `Rename the key “${key.label}”`, value: key.label, action: 'Rename' });
  if (name !== undefined && name !== key.label)
    await attempt(`rename “${key.label}”`, () => changeSecrets('rename', { id: key.id, label: name }));
}

async function remove(key: SecretMetadata) {
  const sure = await confirm({ title: `Delete the key “${key.label}”?`, action: 'Delete', danger: true });
  if (sure) await attempt(`delete “${key.label}”`, () => changeSecrets('delete', { id: key.id }));
}
</script>
