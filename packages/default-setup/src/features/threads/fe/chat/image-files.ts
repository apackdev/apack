// The images a message can show, by the endings of their files.
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** What kind of image a file is, by its name; nothing for one that is none */
export const imageTypeOf = (name: string): string | undefined => IMAGE_TYPES[name.split('.').pop()!.toLowerCase()];
