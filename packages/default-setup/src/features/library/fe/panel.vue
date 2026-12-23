<template>
  <div class="p-6 space-y-6 bg-neutral-900 h-full">
    <div>
      <h3 class="mb-3 text-sm font-semibold text-neutral-100">Library Stats</h3>
      <div class="space-y-2 text-sm">
        <div class="flex items-center justify-between">
          <span class="text-neutral-400">Documents:</span>
          <span class="font-medium text-neutral-200">{{ index.documents.length }}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-neutral-400">Folders:</span>
          <span class="font-medium text-neutral-200">{{ totalCollections }}</span>
        </div>
      </div>
    </div>

    <!-- Selected Items Details -->
    <div class="pt-6 border-t border-neutral-800">
      <h3 class="mb-3 text-sm font-semibold text-neutral-100">
        {{ selectedItemsCount > 1 ? `Selected Items (${selectedItemsCount})` : selectedFolder ? 'Selected Folder' : 'Selected Document' }}
      </h3>

      <!-- Single Document Selected -->
      <div v-if="library.data.selectedDocument" class="space-y-3">
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs text-neutral-400">Name:</span>
            <span class="text-sm font-medium text-neutral-200">{{ library.data.selectedDocument.name }}</span>
          </div>
          <div v-if="selectedItemFullPath" class="flex items-start justify-between">
            <span class="text-xs text-neutral-400 flex-shrink-0">Path:</span>
            <span class="text-xs text-neutral-300 text-right break-all ml-2">{{ selectedItemFullPath }}</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-xs text-neutral-400">Code:</span>
            <button
              type="button"
              class="font-mono text-xs cursor-pointer transition-colors"
              :class="codeCopied ? 'text-green-400' : 'text-blue-400 hover:text-blue-300'"
              title="Click to copy"
              @click="copyShortCode"
              >{{ codeCopied ? 'Copied!' : (library.data.selectedDocument.shortCode ?? '') }}</button
            >
          </div>
        </div>

        <!-- Content Preview -->
        <div class="space-y-2">
          <h4 class="text-xs font-medium text-neutral-400">Content Preview:</h4>
          <div class="space-y-1.5">
            <div
              v-for="(section, index) in library.data.selectedDocument.content"
              :key="index"
              class="px-2 py-1.5 bg-neutral-800 rounded text-xs overflow-hidden line-clamp-2 break-all"
            >
              <template v-if="section.type === 'markdown'">
                <span class="text-neutral-300">{{ truncateText((section as MarkdownContent).text, 60) }}</span>
              </template>
              <template v-else-if="section.type === 'text'">
                <span class="text-neutral-300">{{ truncateText((section as TextContent).text, 60) }}</span>
              </template>
              <template v-else-if="section.type === 'field'">
                <span class="text-neutral-500">Fields ({{ countValidFields((section as FieldContent).fields) }}):</span>
                <span class="ml-1 text-neutral-300">{{ getFieldPreview((section as FieldContent).fields) }}</span>
              </template>
              <template v-else-if="section.type === 'list'">
                <span class="text-neutral-500">List ({{ countValidItems((section as ListContent).items) }} items)</span>
              </template>
            </div>
          </div>
        </div>

        <!-- Document Tags -->
        <div v-if="library.data.selectedDocument.tags.length > 0" class="space-y-2">
          <h4 class="text-xs font-medium text-neutral-400">Tags:</h4>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="tag in library.data.selectedDocument.tags"
              :key="tag"
              class="inline-flex items-center px-2 py-0.5 text-xs rounded-md bg-blue-500/20 text-blue-400 border border-blue-500/30"
            >
              {{ tag }}
            </span>
          </div>
        </div>

        <!-- Dates -->
        <div class="space-y-2">
          <div v-if="library.data.selectedDocument.createdAt" class="flex items-center justify-between">
            <span class="text-xs text-neutral-400">Created:</span>
            <span class="text-xs text-neutral-300">{{ formatDate(library.data.selectedDocument.createdAt) }}</span>
          </div>
          <div v-if="library.data.selectedDocument.updatedAt" class="flex items-center justify-between">
            <span class="text-xs text-neutral-400">Modified:</span>
            <span class="text-xs text-neutral-300">{{ formatDate(library.data.selectedDocument.updatedAt) }}</span>
          </div>
        </div>
      </div>

      <!-- Single Folder Selected -->
      <div v-else-if="selectedFolder" class="space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs text-neutral-400">Name:</span>
          <span class="text-sm font-medium text-neutral-200">{{ selectedFolder.name }}</span>
        </div>
        <div v-if="selectedItemFullPath" class="flex items-start justify-between">
          <span class="text-xs text-neutral-400 flex-shrink-0">Path:</span>
          <span class="text-xs text-neutral-300 text-right break-all ml-2">{{ selectedItemFullPath }}</span>
        </div>
      </div>

      <!-- Multiple Items Selected -->
      <div v-else-if="selectedItemsCount > 1" class="space-y-3">
        <div class="space-y-2 text-sm">
          <div class="flex items-center justify-between">
            <span class="text-neutral-400">Documents:</span>
            <span class="font-medium text-neutral-200">{{ selectedDocumentsCount }}</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-neutral-400">Folders:</span>
            <span class="font-medium text-neutral-200">{{ selectedFoldersCount }}</span>
          </div>
        </div>

        <!-- Combined Tags from Selected Documents -->
        <div v-if="selectedItemsTags.length > 0" class="space-y-2">
          <h4 class="text-xs font-medium text-neutral-400">Combined Tags:</h4>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="tag in selectedItemsTags"
              :key="tag"
              class="inline-flex items-center px-2 py-0.5 text-xs rounded-md bg-purple-500/20 text-purple-400 border border-purple-500/30"
            >
              {{ tag }}
            </span>
          </div>
        </div>

        <div class="pt-2 text-xs text-neutral-500"> Use bulk actions to manage multiple items at once </div>
      </div>

      <!-- Nothing Selected -->
      <div v-else class="text-sm text-neutral-500"> Select items to view details </div>
    </div>

    <div class="pt-6 border-t border-neutral-800">
      <h3 class="mb-3 text-sm font-semibold text-neutral-100">All Tags</h3>
      <div v-if="sortedTags.length > 0" class="flex flex-wrap gap-2">
        <span
          v-for="tag in sortedTags"
          :key="tag"
          :class="getTagClass(tagCounts[tag])"
          class="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md"
        >
          {{ tag }} ({{ tagCounts[tag] }})
        </span>
      </div>
      <div v-else class="text-sm text-neutral-500">No tags yet</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FieldContent, ListContent, MarkdownContent, TextContent } from '#features/library/be/types.ts';
import { pathOnDisk } from './utils/naming.ts';
import { useState } from '#generated/state-fe.ts';

const { state: library } = useState('library');

const index = computed(() => library.value.data.index);

const allVisibleItems = computed(() => {
  const all = [...library.value.data.items];
  for (const children of Object.values(library.value.data.expandedFolderChildren)) {
    all.push(...children);
  }
  return all;
});

const selectedFolder = computed(() => {
  if (library.value.data.selectedItems?.length !== 1) return null;
  const item = allVisibleItems.value.find((i) => i.id === library.value.data.selectedItems[0]);
  return item?.type === 'folder' ? item : null;
});

const selectedItemFullPath = computed(() => {
  const item = library.value.data.selectedDocument
    ? allVisibleItems.value.find((i) => i.id === library.value.data.selectedDocument!.id)
    : selectedFolder.value;
  return (item && pathOnDisk(item)) ?? null;
});

const totalCollections = computed(() => {
  // Count folders in the current view (items array)
  return library.value.data.items.filter((item) => item.type === 'folder').length;
});

const allTags = computed(() => {
  const tags = new Set<string>();
  index.value.documents.forEach((doc) => {
    doc.tags?.forEach((tag) => tags.add(tag));
  });
  return Array.from(tags).sort();
});

const tagCounts = computed(() => {
  const counts: Record<string, number> = {};
  index.value.documents.forEach((doc) => {
    doc.tags.forEach((tag) => {
      counts[tag] = (counts[tag] || 0) + 1;
    });
  });
  return counts;
});

const sortedTags = computed(() => {
  return [...allTags.value].sort((a, b) => {
    const countDiff = tagCounts.value[b] - tagCounts.value[a];
    return countDiff !== 0 ? countDiff : a.localeCompare(b);
  });
});

// Multi-selection computed properties
const selectedItemsCount = computed(() => library.value.data.selectedItems?.length || 0);

const selectedDocumentsCount = computed(() => {
  return allVisibleItems.value.filter((item) => library.value.data.selectedItems.includes(item.id) && item.type === 'document').length;
});

const selectedFoldersCount = computed(() => {
  return allVisibleItems.value.filter((item) => library.value.data.selectedItems.includes(item.id) && item.type === 'folder').length;
});

const selectedItemsTags = computed(() => {
  const selected = allVisibleItems.value.filter((item) => library.value.data.selectedItems.includes(item.id));
  return [...new Set(selected.flatMap((item) => (item.type === 'document' ? item.tags : [])))].sort();
});

function getTagClass(count: number): string {
  const counts = Object.values(tagCounts.value);
  if (counts.length === 0) {
    return 'bg-neutral-800 text-neutral-400 border border-neutral-700';
  }

  const maxCount = Math.max(...counts);
  if (maxCount === 0) {
    return 'bg-neutral-800 text-neutral-400 border border-neutral-700';
  }

  const percentage = (count / maxCount) * 100;

  if (percentage >= 75) {
    return 'bg-blue-500/20 text-blue-400 border border-blue-500/30';
  } else if (percentage >= 50) {
    return 'bg-neutral-700 text-neutral-300 border border-neutral-600';
  } else {
    return 'bg-neutral-800 text-neutral-400 border border-neutral-700';
  }
}

const codeCopied = ref(false);
const copyShortCode = () => {
  const code = library.value.data.selectedDocument?.shortCode;
  if (code) {
    navigator.clipboard.writeText(code);
    codeCopied.value = true;
    setTimeout(() => {
      codeCopied.value = false;
    }, 1200);
  }
};

const truncateText = (text: string, maxLength: number): string =>
  text?.length > maxLength ? `${text.substring(0, maxLength)}...` : text || '';

const countValidFields = (fields: Array<{ key: string; value: string }>): number =>
  fields.filter((f) => f.key.trim() || f.value.trim()).length;

const countValidItems = (items: string[]): number => items.filter((item) => item.trim()).length;

const getFieldPreview = (fields: Array<{ key: string; value: string }>): string => {
  const validFields = fields.filter((f) => f.key.trim());
  if (!validFields.length) return 'No fields';
  const preview = validFields
    .slice(0, 2)
    .map((f) => f.key)
    .join(', ');
  return validFields.length > 2 ? `${preview}, ...` : preview;
};

function formatDate(dateString: string) {
  const date = new Date(dateString);
  const now = new Date();
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return `Today, ${time}`;

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;

  return `${date.toLocaleDateString()}, ${time}`;
}
</script>
