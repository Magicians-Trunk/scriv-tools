/** The images that a project's binder holds, each as the compile names and exports it. */
import * as path from 'pathe';
import { keepsText } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { itemFolder, mediaFile } from '../project/item-folders.ts';
import type { Project } from '../project/project.ts';
import type { CompiledImage } from './compiled-images.ts';

/** The file extensions, in lower case, that the compile takes as images. */
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'tif', 'tiff', 'bmp', 'pdf']);

/** Whether a file extension, in any case, is an image's. */
export const isImageExtension = (extension: string) =>
  IMAGE_EXTENSIONS.has(extension.toLowerCase());

/** A binder item that is an image file of its own, as an imported image is. */
export function isImage(item: BinderItem) {
  const extension = item.metadata?.fileExtension;
  return !keepsText(item.type) && extension !== undefined && isImageExtension(extension);
}

/** An image of the binder: its file's name is its title with its extension. */
export function binderImageFile(
  { dir }: Pick<Project, 'dir'>,
  { id, title: held, metadata }: BinderItem,
): CompiledImage {
  const extension = metadata!.fileExtension!;
  const name = held ?? '';
  return {
    name,
    file: `${name}.${extension}`,
    from: path.join(itemFolder(dir, id), mediaFile(extension)),
    inBinder: true,
  };
}
