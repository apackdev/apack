import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Trash2 } from 'lucide-vue-next';
import type { LibraryShape } from './state.ts';

const libraryChrome: SurfaceChrome<Value<LibraryShape>> = {
  default: { label: 'Library', target: 'browser' },
  states: {
    browser: {
      breadcrumb: { label: 'Library', target: 'browser' },
    },
    create: {
      breadcrumb: { label: 'New Document', target: 'create' },
    },
    edit: {
      breadcrumb: ({ data }) => ({
        label: `${data.editingDocument?.name || 'Document'}`,
        target: 'edit',
      }),
      menu: ({ data }) => {
        if (!data.editingDocument) return [];
        return [
          {
            label: 'Delete Document',
            icon: Trash2,
            event: { type: 'DELETE_DOCUMENT' as const, documentId: data.editingDocument.id },
            iconColor: 'text-red-400',
            confirm: `Are you sure you want to delete "${data.editingDocument.name || 'this document'}"?`,
          },
        ];
      },
    },
  },
};

export default libraryChrome;
