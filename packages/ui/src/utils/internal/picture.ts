// What a person takes with them of a picture the app shows: to the clipboard, or as a file

async function readPicture(src: string): Promise<Blob> {
  const answer = await fetch(src);
  if (!answer.ok) throw new Error(`The server answered with an error (${answer.status})`);
  return answer.blob();
}

/** The clipboard takes no other kind of picture, so one is drawn into a PNG */
async function asPng(picture: Blob): Promise<Blob> {
  if (picture.type === 'image/png') return picture;
  const image = new Image();
  image.src = URL.createObjectURL(picture);
  try {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("The image couldn't be converted to PNG"))));
    });
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export async function copyPicture(src: string): Promise<void> {
  const png = await asPng(await readPicture(src));
  await navigator.clipboard.write([new ClipboardItem({ [png.type]: png })]);
}

/** Its own name where its address ends in one, and else what it is: `image.jpeg` */
function fileNameOf(src: string, type: string): string {
  const { protocol, pathname } = new URL(src, location.href);
  const own = protocol === 'data:' ? '' : decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1));
  return own.includes('.') ? own : `image.${type.replace(/^image\/|\+.*$/g, '')}`;
}

export async function downloadPicture(src: string): Promise<void> {
  const picture = await readPicture(src);
  const link = document.createElement('a');
  // Of this page's own making: a link to another address leads there, whatever `download` says
  link.href = URL.createObjectURL(picture);
  link.download = fileNameOf(src, picture.type);
  link.click();
  URL.revokeObjectURL(link.href);
}
