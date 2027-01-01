/** The images in a document's markup, each written as a reference to its file, or as missing. */
import * as path from 'pathe';
import { NO_WAY_PAST } from '../project/unsupported.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import { binderImageFile, isImage } from './binder-images.ts';
import {
  foundAt,
  imageAddress,
  MISSING_IMAGE,
  PDF,
  pictureImage,
  UNNAMED_IMAGE,
} from './compiled-images.ts';
import type { CompiledImage } from './compiled-images.ts';
import { ownSize } from './image-own-size.ts';
import { imageSourceOf } from './image-source.ts';
import { imageBytes } from '../compile/image-names.ts';
import type { MarkupInput, ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';

/** What an image reads: the project, its binder, and the source of its images. */
type ImageInput = Omit<MarkupInput, 'format' | 'settings'>;

/** A linked image's size, in its link. */
const IMAGE_SIZE = /\[w:(?<width>[\d.]+);h:(?<height>[\d.]+)\]/;

/** The reference to an image, as the text writes it. */
const imageReference = (image: CompiledImage): ResolvedNode => ({
  kind: 'text',
  text: `![][${image.name}]`,
  written: true,
  image,
});

/** The name of an image's file, as the text writes it. */
const imageFileName = (image: CompiledImage): ResolvedNode => ({
  kind: 'text',
  text: image.file,
  written: true,
  imageFile: image,
});

/** The address of an image's file, as the text writes it. */
const imageFileAddress = (image: CompiledImage): ResolvedNode => ({
  kind: 'text',
  text: imageAddress(image),
  written: true,
  imageAddress: image,
});

/** Text that the compile writes. */
const written = (text: string): ResolvedNode => ({ kind: 'text', text, written: true });

/** An image in its place, with the name of its file as its text. */
const inPlace = (image: CompiledImage): ResolvedNode[] => [
  written('!['),
  imageFileName(image),
  written(']('),
  imageFileAddress(image),
  written(')'),
];

/** How many nodes an image in its place has. */
const IN_PLACE_NODES = 5;

/** What stops the compile at an embedded picture. */
const pictureStop = (found: string) =>
  settingStop('text-to-markdown/embedded-image', found, NO_WAY_PAST);

/**
 * An embedded picture. One that shows at its own size is an image in place, with the name of its
 * file as its text, until `picturesAlone` finds it alone in its paragraph. One in another size is a reference, whose definition gives the size. A PDF is a
 * reference with the size of its page.
 */
export function pictureNodes({
  picture,
}: Extract<MarkupNode, { kind: 'picture' }>): ResolvedNode[] {
  if (picture.extension === undefined) {
    throw pictureStop('an embedded picture that is no PNG, no JPEG and no PDF');
  }
  const image: CompiledImage = {
    ...pictureImage(picture.name ?? UNNAMED_IMAGE, picture),
    ...(picture.name === undefined ? { unnamed: true } : {}),
  };
  if (picture.extension === PDF && !image.size) {
    throw pictureStop(
      `the embedded PDF "${image.file}", whose file gives no page size that can be read`,
    );
  }
  return image.size ? [imageReference(image)] : inPlace(image);
}

/** A paragraph's nodes, where an embedded picture that is all of it is a reference. */
function withReference(paragraph: ResolvedParagraph): ResolvedParagraph {
  const [, picture] = paragraph.nodes;
  return paragraph.nodes.length === IN_PLACE_NODES && picture?.kind === 'text' && picture.imageFile
    ? { ...paragraph, nodes: [imageReference(picture.imageFile)] }
    : paragraph;
}

/**
 * A document's paragraphs as the compile writes them. Scrivener 3.5.2 writes an embedded picture that
 * is all of a paragraph as a reference.
 *
 * @param paragraphs - The paragraphs.
 * @param textFollows - Whether the layout puts text after the last one, on its line.
 */
export const picturesAlone = (
  paragraphs: readonly ResolvedParagraph[],
  textFollows: boolean | undefined,
): ResolvedParagraph[] =>
  paragraphs.map((paragraph, at) =>
    textFollows && at === paragraphs.length - 1 ? paragraph : withReference(paragraph),
  );

/** The path of a link to an image of the binder: `$PROJECT://`, its ID and its extension. */
const BINDER_IMAGE = /^\$PROJECT:\/\/(?<id>[^/]+)\.[^./]+$/;

/** The image that a link names, by its ID in the binder or by its path. None for one not there. */
async function linkedImage(
  { path: linked }: Extract<MarkupNode, { kind: 'image' }>,
  from: string,
  input: ImageInput,
): Promise<CompiledImage | undefined> {
  const item = input.index?.byId.get(BINDER_IMAGE.exec(linked)?.groups!.id ?? '');
  if (item && isImage(item)) {
    return binderImageFile(input.project, item);
  }
  if ((await foundAt(imageSourceOf(input).reads, from)) === undefined) {
    return undefined;
  }
  const file = path.basename(linked);
  return { name: path.basename(file, path.extname(file)), file, from };
}

/** The size that a link gives its image, where that is not the image's own. */
async function linkedSize(
  source: string,
  image: CompiledImage,
  input: ImageInput,
): Promise<Pick<CompiledImage, 'size'>> {
  const given = IMAGE_SIZE.exec(source)?.groups;
  // A file that the list names may not be here to read, so the list compares no size.
  if (!given || imageSourceOf(input).isList) {
    return {};
  }
  const { width, height } = given;
  const own = ownSize(await imageBytes(input, image));
  return own && own.width === Number(width) && own.height === Number(height)
    ? {}
    : { size: { width: width!, height: height! } };
}

/**
 * A linked image, written as a reference to its file, or as missing when the file is not there. Its
 * definition gives the size of the link, where the image shows at another size than its own.
 *
 * @throws Error When the look for the file or the read of it fails, as the files give it.
 */
export async function imageNodes(
  node: Extract<MarkupNode, { kind: 'image' }>,
  input: ImageInput,
): Promise<ResolvedNode[]> {
  const { missingImages, included } = input;
  const from = path.resolve(imageSourceOf(input).folder, node.path);
  const image = await linkedImage(node, from, input);
  if (!image) {
    missingImages?.push({ path: node.path, file: from, included });
    return [written(`${MISSING_IMAGE}${node.path}`)];
  }
  return [imageReference({ ...image, ...(await linkedSize(node.source, image, input)) })];
}

/** The start of an image in Markdown, up to the place of its file: `![alt](` or `[name]: `. */
const IMAGE_SYNTAX_START = /(!\[[^\]]*\]\(|^\[[^\]]+\]:\s*)$/;

/**
 * A document link to an image of the binder, where typed Markdown gives the file of an image. The
 * address of the image's file takes the place of all of the link's text, and the compile exports the
 * image.
 *
 * @param target - What the link goes to.
 * @param before - The markup before the link in its paragraph.
 * @param input - What the compile reads.
 * @returns The address. None for any other link.
 */
export function linkedImageName(
  target: LinkTarget,
  before: MarkupNode[],
  { index, project }: MarkupInput,
): ResolvedNode[] | undefined {
  const linked = target.kind === 'document' ? index?.byId.get(target.id) : undefined;
  if (!linked || !isImage(linked) || !IMAGE_SYNTAX_START.test(markupText(before))) {
    return undefined;
  }
  return [imageFileAddress(binderImageFile(project, linked))];
}
