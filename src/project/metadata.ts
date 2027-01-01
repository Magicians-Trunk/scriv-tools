import { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { CompileSettings } from '../compile/compile-settings.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import { partsText, readPlaceholders } from '../compile/placeholder-syntax.ts';
import type { PlaceholderPart } from '../compile/placeholder-syntax.ts';
import type { FormatMetadataValue } from '../compile/scrformat-parts.ts';

/** A key of the metadata block, and its value as text and placeholders. */
export interface MetadataEntry {
  /** The key, such as `Title`. */
  key: string;
  /** The value, such as `<$projecttitle>`, as parts. */
  value: PlaceholderPart[];
}

/**
 * A metadata value from a format or the project's compile settings, which hold it as text: the
 * compile reads it once into parts. A value with no key has an empty key.
 */
export const readMetadataEntry = ({
  key,
  value,
}: Pick<FormatMetadataValue, 'key' | 'value'>): MetadataEntry => ({
  key: key ?? '',
  value: readPlaceholders(value),
});

/** The titles of a metadata document, the old spellings included. */
const METADATA_TITLE = /^meta[- ]?data$/i;

/** Whether the compile's first item is a metadata document. */
export function isMetadataDocument(item: BinderItem | undefined): boolean {
  return METADATA_TITLE.test(item?.title ?? '');
}

/**
 * Whether the compile writes a metadata block: the format has keys of its own, or a place for the
 * project's metadata that the compile settings or a metadata document fill.
 *
 * @param format - The compile format, whose keys come first.
 * @param settings - The compile settings, with the project's metadata.
 * @param hasDocument - Whether the compile's first item is a metadata document.
 * @returns Whether the block holds any line.
 */
export function writesMetadataBlock(
  format: Pick<CompileFormat, 'metadata'>,
  settings: Pick<CompileSettings, 'metadata'>,
  hasDocument: () => boolean,
): boolean {
  return format.metadata.some(
    (entry) => entry !== undefined || settings.metadata.length > 0 || hasDocument(),
  );
}

/**
 * The metadata block: the format's keys, with the project's metadata where the format marks it,
 * followed there by a metadata document's text. Values go through replacements, then their
 * placeholders (but for `<$title>`, which comes first), as a layout's own text does. Every key's
 * line but the last ends in two spaces. The document's text goes in as it is, and the block loses
 * its trailing spaces. Pandoc syntax wraps it in `---` lines and lowercases its keys. The values
 * finish one after another, since the counters in them count on.
 */
export async function metadataBlock(
  format: CompileFormat,
  settings: CompileSettings,
  finish: (text: BoundText) => Promise<BoundText>,
  documentText?: BoundText,
): Promise<BoundText> {
  const keyed = async ({ key, value }: MetadataEntry) => {
    const name = format.usePandocSyntax ? key.toLowerCase() : key;
    // The replacements run over the value's text, its placeholders as written, and the last pass
    // evaluates the placeholders after them, as Scrivener's do.
    const finished = await finish(BoundText.deferred(partsText(value)));
    return { line: BoundText.join([`${name}: `, finished]) };
  };
  const document = documentText === undefined ? [] : [{ line: documentText, verbatim: true }];
  if (document.length > 0 && !format.metadata.includes(undefined)) {
    throw settingStop(
      'metadata/metadata-document',
      'a metadata document with a format that leaves out project metadata',
      'Give the format a place for project metadata, with `scriv-tools format set --project-metadata yes`',
    );
  }
  const lines: { line: BoundText; verbatim?: boolean }[] = [];
  for (const entry of format.metadata) {
    if (entry) {
      lines.push(await keyed(entry));
      continue;
    }
    for (const [row, value] of settings.metadata.entries()) {
      const { line } = await keyed(value);
      lines.push({ line: BoundText.marked(line, { kind: 'metadata-row', row }) });
    }
    lines.push(...document);
  }
  if (!writesMetadataBlock(format, settings, () => documentText !== undefined)) {
    return BoundText.of('');
  }
  const block = BoundText.trimmed(
    BoundText.join(
      lines.flatMap(({ line, ...rest }, index) => {
        if (index === lines.length - 1) {
          return [line];
        }
        return [line, 'verbatim' in rest ? '\n' : '  \n'];
      }),
    ),
    'end',
  );
  return format.usePandocSyntax
    ? BoundText.join([
        BoundText.marked(BoundText.join(['---\n', block, '\n---']), { kind: 'metadata' }),
        '\n\n',
      ])
    : BoundText.join([BoundText.marked(block, { kind: 'metadata' }), '\n\n']);
}
