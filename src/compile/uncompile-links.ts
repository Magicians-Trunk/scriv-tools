/** What the uncompile keeps of links: the pages that they can go to, and the links of new files. */
import type { Nodes } from 'mdast';
import { blockLinks } from '../markdown/block-links.ts';
import type { FileLink } from '../markdown/block-links.ts';
import { rawStyleOf } from '../markdown/classify-constructs.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { markdownBlocks } from '../markdown/read-markdown.ts';
import { indexBinder } from '../project/project.ts';
import type { ChangeSet, NewFile } from './change-set.ts';
import type { MarkedFile } from './compile-files.ts';
import { compiledChanges } from './compiled-changes.ts';
import { markdownHeadings } from './heading-anchors.ts';
import type { NoMapBack } from './no-map-back.ts';
import { addressIn, pageOf, sameLink } from './page-links.ts';
import { newFilePage } from './new-item-links.ts';
import type { FileLinks, Page, PageMap, UnsureLink } from './page-links.ts';
import { plainFile } from './plain-file.ts';
import type { Committed } from './recompile.ts';
import type { StylesBack } from './styles-back.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** The anchor of each item's heading that changed in a file, by the item. */
function changedAnchors(
  { marked }: MarkedFile,
  markdown: string,
  styles: StylesBack,
): Map<string, string> {
  const headings = markdownHeadings(markdown, true);
  return new Map(
    compiledChanges(marked, markdown, {}, styles).flatMap(({ part, now }) => {
      const heading = headings.find(({ start }) => start === now?.start);
      return part.kind === 'title' && heading !== undefined ? [[part.item, heading.anchor]] : [];
    }),
  );
}

/** The link that a reason names whose item can't be told, if it names one. */
export function unsureIn(why: NoMapBack): UnsureLink[] {
  if (why.reason !== 'unsure-link') {
    return [];
  }
  const { reason: _reason, ...link } = why;
  return [link];
}

/** Puts each link whose item can't be told into the change set, once. */
export function unsureInto(set: ChangeSet, links: readonly UnsureLink[]): void {
  for (const link of links) {
    if (!set.unsureLinks.some((other) => sameLink(other, link))) {
      set.unsureLinks.push(link);
    }
  }
}

/** The links of some Markdown that have a title, which no link of a project holds, each with why. */
export function titledLinks(node: Nodes): NoMapBack[] {
  if (node.type === 'link' && node.title) {
    return [{ reason: 'link-title', text: textIn(node), title: node.title }];
  }
  return 'children' in node ? node.children.flatMap(titledLinks) : [];
}

/** The text in a node of a Markdown tree, with its line breaks, and the alt text of its images. */
export function textIn(node: Nodes): string {
  if (node.type === 'break') {
    return '\n';
  }
  if (node.type === 'image') {
    return node.alt!;
  }
  if ('value' in node) {
    return node.value;
  }
  return 'children' in node ? node.children.map(textIn).join('') : '';
}

/**
 * A new file with its links that go to items of the project, and those whose item can't be told.
 * Text in the raw markup style, `raw`, comes in as it stands.
 */
function withFileLinks(
  file: NewFile,
  text: string,
  links: FileLinks | undefined,
  raw: string | undefined,
): NewFile {
  const kept = file.classified.constructs.filter(
    ({ style }) => raw !== undefined && 'style' in style && style.style === raw,
  );
  const isKept = ({ position }: Nodes) =>
    kept.some(
      ({ place }) => place.start <= position!.start.offset! && position!.end.offset! <= place.end,
    );
  const titled = markdownTree(text)
    .children.filter((node) => !isKept(node))
    .flatMap(titledLinks);
  if (titled.length > 0) {
    return { ...file, noMapBack: [...(file.noMapBack ?? []), ...titled] };
  }
  if (links === undefined) {
    return file;
  }
  const found: FileLink[] = [];
  const unsure: UnsureLink[] = [];
  for (const { link, text: words } of blockLinks(markdownBlocks(text).blocks)) {
    const target = links.find(link, words);
    if ('items' in target) {
      unsure.push(target);
    } else if (target.kind === 'document') {
      found.push({ link, text: words, item: target.id });
    }
  }
  return {
    ...file,
    ...(found.length === 0 ? {} : { links: found }),
    ...(unsure.length === 0 ? {} : { unsureLinks: unsure }),
  };
}

/**
 * Maps the links of each new file of the change set, where the compile writes links. A file that
 * holds a link with a title stays out.
 */
export async function newFileLinks(
  set: ChangeSet,
  { project, read }: Pick<UncompileInput, 'project' | 'read'>,
  linksOf: (name: string, now: string) => FileLinks | undefined,
): Promise<void> {
  const raw = rawStyleOf(project);
  for (const [at, file] of set.newFiles.entries()) {
    const text = await read(file.file);
    if (text !== undefined) {
      const links = linksOf(file.file, file.file);
      const linked = withFileLinks(file, plainFile(text), links, raw);
      set.newFiles[at] = linked;
      unsureInto(set, linked.unsureLinks ?? []);
    }
  }
}

/** The pages that links can go to: each file of the compile at the last commit, as it is now. */
export async function pageMap(
  { model, output, styles }: Committed,
  { project, read, keepsAddresses }: Pick<UncompileInput, 'project' | 'read' | 'keepsAddresses'>,
  files: readonly MarkedFile[],
  now: {
    movedTo: ReadonlyMap<string, string>;
    came: readonly NewFile[];
    /** The new files that can come in. */
    newFiles: readonly NewFile[];
    /** The text of each file that is there, by its path at the last commit. */
    texts: ReadonlyMap<string, string>;
  },
): Promise<PageMap> {
  const came = new Set(now.came.map(({ file }) => file));
  const taken = new Set(now.movedTo.values());
  for (const from of now.movedTo.keys()) {
    // Another file can stand at the path that a file moved from.
    if (!taken.has(from) && (await read(from)) !== undefined) {
      came.add(from);
    }
  }
  const anchored = model.format.usePandocSyntax;
  const { byId } = indexBinder(project.project.binder);
  const kept = (id: string) => byId.has(id);
  const page = (file: MarkedFile) => {
    // Each link looks its anchor up here, and the compare of a long file is slow, so it runs once.
    let changed: ReadonlyMap<string, string> | undefined;
    const text = now.texts.get(file.name) ?? file.marked.text;
    return pageOf(
      file,
      now.movedTo.get(file.name) ?? file.name,
      anchored,
      kept,
      () => (changed ??= changedAnchors(file, text, styles)),
    );
  };
  const titles = new Map([...byId].map(([id, { title }]) => [id, title || id]));
  const fresh: Page[] = [];
  for (const file of now.newFiles) {
    fresh.push(newFilePage(file, plainFile((await read(file.file)) ?? ''), titles));
  }
  return {
    pages: files.map(page),
    came,
    anchored,
    addressOf: addressIn(output, model.heldAddress),
    keepsAddresses: keepsAddresses === true,
    titles,
    fresh,
    asked: [],
    cameLinks: [],
  };
}
