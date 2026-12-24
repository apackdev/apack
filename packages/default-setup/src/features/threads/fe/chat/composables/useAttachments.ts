import { computed } from 'vue';
import { notify, useSurfaceDraft } from '@apackdev/sdk/fe';
import { ref as featureRef } from '#generated/ref.ts';
import type { FileReference, ImageReference, MessageReferences } from '../../../be/types.ts';
import { imageTypeOf, IMAGE_TYPES } from '../image-files.ts';

/** An image that is uploaded with the message */
export interface PendingImage {
  dataUrl: string;
  name: string;
}

/** What a message is sent with: images, and files on disk, of which it says where they are */
export interface Attachments {
  images: PendingImage[];
  files: FileReference[];
}

const LARGEST_IMAGE = 10 * 1024 * 1024;

const TYPE_LABELS: Record<string, string> = {
  jpg: 'JPEG',
  jpeg: 'JPEG',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WebP',
  pdf: 'PDF',
  md: 'Markdown file',
  txt: 'Text file',
  json: 'JSON file',
};

/** What is attached to the message that is being written */
export function useAttachments() {
  const images = useSurfaceDraft<PendingImage[]>(featureRef('threads'), 'message-images', []);
  const files = useSurfaceDraft<FileReference[]>(featureRef('threads'), 'message-files', []);

  async function addImage(image: Blob, name = `image.${image.type.split('/')[1]}`) {
    const problem = problemWith(image);
    if (problem) return void notify({ kind: 'warning', title: "Couldn't attach the image", text: problem });
    const dataUrl = await dataUrlOf(image);
    images.value = [...images.value, { dataUrl, name: numbered(name, images.value) }];
  }

  const addFiles = (paths: string[]) => {
    files.value = [...files.value, ...paths.map(fileAt)];
  };

  return {
    images,
    files,
    isAny: computed(() => images.value.length > 0 || files.value.length > 0),

    /** Attaches the images that are pasted. What else is pasted goes into the text */
    paste(event: ClipboardEvent) {
      const pasted = [...(event.clipboardData?.items ?? [])].filter(({ type }) => type.startsWith('image/'));
      if (pasted.length === 0) return;
      event.preventDefault();
      for (const item of pasted) {
        const file = item.getAsFile();
        if (file) void addImage(file, file.name || undefined);
      }
    },

    /** Attaches an image that what is pasted shows, by where it is */
    async addImageAt(url: string) {
      const image = await fetchImage(url);
      if (image) await addImage(image);
      else notify({ kind: 'warning', title: "Couldn't attach the image", text: "It couldn't be loaded from its address." });
    },

    drop({ dataTransfer }: DragEvent) {
      const getPath = window.electronAPI?.fileUtils?.getPathForFile;
      if (getPath) addFiles([...(dataTransfer?.files ?? [])].map((file) => getPath(file)).filter(Boolean));
    },

    async pickFiles() {
      const picked = await window.electronAPI?.fileUtils.selectPath({ type: 'file', allowMultiple: true });
      if (picked) addFiles([picked].flat());
    },

    remove(attachment: PendingImage | FileReference) {
      images.value = images.value.filter((image) => image !== attachment);
      files.value = files.value.filter((file) => file !== attachment);
    },

    /** Takes them, for the message that is sent */
    take(): Attachments {
      const taken = { images: images.value, files: files.value };
      images.value = [];
      files.value = [];
      return taken;
    },

    putBack(taken: Attachments) {
      images.value = [...taken.images, ...images.value];
      files.value = [...taken.files, ...files.value];
    },

    /** Attaches what a message was sent with. An image that is gone by now is left out */
    async restore({ images: sent = [], files: named = [] }: MessageReferences) {
      files.value = [...named, ...files.value];
      const found = await Promise.all(
        sent.map(async ({ url, name }) => {
          const image = await fetchImage(url);
          return image ? [{ dataUrl: await dataUrlOf(image), name }] : [];
        }),
      );
      images.value = [...found.flat(), ...images.value];
    },
  };
}

/** What a message says of its attachments, once its images are kept with those of `owner` */
export async function upload({ images, files }: Attachments, owner: string): Promise<MessageReferences> {
  const uploaded: ImageReference[] = [];
  for (const { dataUrl, name } of images) {
    const [head, base64] = dataUrl.split(',');
    const url = await window.electronAPI?.media.upload(owner, base64, head.slice('data:'.length, head.indexOf(';')));
    if (url) uploaded.push({ url, name });
  }
  return { ...(uploaded.length > 0 && { images: uploaded }), ...(files.length > 0 && { files }) };
}

/** The image there is at an address, or nothing where there is none */
async function fetchImage(url: string): Promise<Blob | undefined> {
  const response = await fetch(url).catch(() => undefined);
  if (!response?.ok) return undefined;
  const image = await response.blob();
  return image.type ? image : new Blob([image], { type: imageTypeOf(url.split(/[?#]/)[0]) });
}

function problemWith({ type, size }: Blob): string | undefined {
  if (!Object.values(IMAGE_TYPES).includes(type)) return 'Only PNG, JPEG, GIF and WebP images can be attached.';
  return size > LARGEST_IMAGE ? 'Images can be up to 10 MB.' : undefined;
}

/** A name with the first number that none of the others has */
function numbered(name: string, others: readonly PendingImage[]): string {
  const [, base, extension] = /^(.+?)(\.[^.]*)?$/.exec(name)!;
  for (let number = 1; ; number++) {
    const candidate = `${base} ${number}${extension ?? ''}`;
    if (!others.some((other) => other.name === candidate)) return candidate;
  }
}

function fileAt(path: string): FileReference {
  const name = path.split(/[\\/]/).pop() || path;
  const extension = name.includes('.') ? name.split('.').pop()! : '';
  const typeLabel = TYPE_LABELS[extension.toLowerCase()] ?? (extension ? `${extension.toUpperCase()} file` : 'File');
  return { name, path, typeLabel, isImage: imageTypeOf(name) !== undefined };
}

const dataUrlOf = (image: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(image);
  });
