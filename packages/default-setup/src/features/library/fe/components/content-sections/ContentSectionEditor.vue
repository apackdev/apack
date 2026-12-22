<template>
  <div ref="sectionRef" class="space-y-4 p-4 px-6 border rounded-md border-neutral-700 bg-neutral-800/50">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2 ml-1">
        <button
          @click="isExpanded = !isExpanded"
          type="button"
          aria-label="Section content"
          :aria-expanded="isExpanded"
          class="p-1 text-neutral-400 hover:text-neutral-200 transition-all"
          :class="{ 'rotate-90': isExpanded }"
        >
          <ChevronRight class="w-4 h-4" />
        </button>
        <!-- Content type selector -->
        <select
          v-if="section"
          aria-label="Content type"
          :value="section.type"
          :disabled="hasContent"
          @change="handleTypeChange($event)"
          class="px-3 py-1.5 text-xs font-medium tracking-wider uppercase transition-colors border rounded-md bg-neutral-800 border-neutral-700 text-neutral-400 focus:outline-none focus:border-blue-500 disabled:opacity-60 disabled:cursor-default"
        >
          <option value="markdown">Markdown</option>
          <option value="text">Plain Text</option>
          <option v-if="isSymlink" value="code">Code</option>
          <option value="field">Fields</option>
          <option value="list">List</option>
        </select>
        <select
          v-else
          v-model="selectedType"
          aria-label="Content type"
          @change="initializeSection"
          class="px-3 py-1.5 text-sm transition-colors border rounded-md bg-neutral-800 border-neutral-700 text-neutral-100 focus:outline-none focus:border-blue-500"
        >
          <option value="" disabled>Select content type</option>
          <option value="markdown">Markdown</option>
          <option value="text">Plain Text</option>
          <option v-if="isSymlink" value="code">Code</option>
          <option value="field">Field (Key-Value)</option>
          <option value="list">List</option>
        </select>
      </div>
      <div class="flex items-center gap-1">
        <button
          v-if="showRemove"
          @click="$emit('remove')"
          type="button"
          class="p-1.5 text-neutral-400 hover:text-red-400 transition-colors"
          title="Remove section"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>

    <component
      v-if="section && isExpanded"
      :is="editorComponent"
      :class="{
        '-mx-4': isMarkdown,
        'mx-4': isPlainText
      }"
      :content="section"
      v-bind="{
        ...(section.type === 'code' && fileName ? { 'file-name': fileName } : {}),
        ...(section.type === 'markdown' && entityId ? { 'entity-id': entityId } : {}),
      }"
      @update="handleUpdate"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, type Component } from 'vue'
import { X, ChevronRight } from 'lucide-vue-next'
import FieldEditor from './FieldEditor.vue'
import ListEditor from './ListEditor.vue'
import MarkdownEditor from './MarkdownEditor.vue'
import TextEditor from './TextEditor.vue'
import CodeEditor from './CodeEditor.vue'
import type { CodeContent, ContentSection, ContentType } from '#features/library/be/types.ts'

const props = defineProps<{
  section?: ContentSection
  showRemove?: boolean
  fileName?: string
  isSymlink?: boolean
  entityId?: string
}>()

const emit = defineEmits<{
  update: [section: ContentSection]
  remove: []
  'type-changed': []
}>()

const selectedType = ref<ContentType | ''>('')
const sectionRef = ref<HTMLDivElement | null>(null)
const isExpanded = ref(true)

const isMarkdown = computed(() => props.section?.type === 'markdown')
const isPlainText = computed(() => props.section?.type === 'text')

const hasContent = computed(() => {
  if (!props.section) return false

  switch (props.section.type) {
    case 'markdown':
    case 'text':
    case 'code':
      return props.section.text.trim().length > 0
    case 'field':
      return props.section.fields.some(f => f.key.trim() || f.value.trim())
    case 'list':
      return props.section.items.some(item => item.trim())
    default:
      return false
  }
})

const EDITORS: Record<ContentType, Component> = {
  field: FieldEditor,
  list: ListEditor,
  markdown: MarkdownEditor,
  text: TextEditor,
  code: CodeEditor,
}

const editorComponent = computed(() => props.section ? EDITORS[props.section.type] : null)

const initializeSection = () => {
  if (!selectedType.value) return

  let newSection: ContentSection
  switch (selectedType.value) {
    case 'field':
      newSection = { type: 'field', fields: [{ key: '', value: '' }] }
      break
    case 'list':
      newSection = { type: 'list', items: [''] }
      break
    case 'markdown':
      newSection = { type: 'markdown', text: '' }
      break
    case 'text':
      newSection = { type: 'text', text: '' }
      break
    case 'code':
      newSection = { type: 'code', text: '', language: 'plaintext' }
      break
  }

  emit('update', newSection)
  selectedType.value = ''
}

const handleTypeChange = async (event: Event) => {
  const newType = (event.target as HTMLSelectElement).value as ContentType

  let newSection: ContentSection
  switch (newType) {
    case 'field':
      newSection = { type: 'field', fields: [{ key: '', value: '' }] }
      break
    case 'list':
      newSection = { type: 'list', items: [''] }
      break
    case 'markdown':
      newSection = { type: 'markdown', text: '' }
      break
    case 'text':
      newSection = { type: 'text', text: '' }
      break
    case 'code':
      newSection = { type: 'code', text: '', language: 'plaintext' }
      break
  }

  emit('update', newSection)
  await nextTick()
  emit('type-changed')
}

const handleUpdate = (data: any) => {
  if (!props.section) return

  let updatedSection: ContentSection
  switch (props.section.type) {
    case 'field':
      updatedSection = { type: 'field', fields: data }
      break
    case 'list':
      updatedSection = { type: 'list', items: data }
      break
    case 'markdown':
      updatedSection = { type: 'markdown', text: data }
      break
    case 'text':
      updatedSection = { type: 'text', text: data }
      break
    case 'code':
      updatedSection = { type: 'code', text: data, language: (props.section as CodeContent).language }
      break
  }

  emit('update', updatedSection)
}

const scrollIntoView = () => {
  sectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

defineExpose({
  scrollIntoView
})
</script>
