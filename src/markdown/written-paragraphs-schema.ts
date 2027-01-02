/**
 * What each part of a paragraph of the structured form can hold. A key that an import does not know
 * stays, and the import passes over it.
 */
import { z } from 'zod';
import { itemPartSchema } from './item-part.ts';

/** What a link has to be, for a person who writes one by hand. */
const LINK_FORM =
  'a link is {"kind": "address", "address": "https://example.com"} or {"kind": "document", "id": "<binder ID>"}';

/** Where a link goes: an address, or a binder item or a comment by its ID. */
const linkSchema = z.discriminatedUnion(
  'kind',
  [
    z.looseObject({ kind: z.literal('address'), address: z.string() }),
    z.looseObject({ kind: z.literal('document'), id: z.string() }),
    z.looseObject({ kind: z.literal('comment'), id: z.string() }),
  ],
  { error: LINK_FORM },
);

/** A place or a count, such as a row of a table. */
const place = z.int().nonnegative();

/** A piece of a paragraph's text. */
const pieceSchema = z.looseObject({
  text: z.string(),
  style: z.string().optional(),
  link: linkSchema.optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  script: z.enum(['super', 'sub', 'none']).optional(),
  note: z.enum(['footnote', 'annotation', 'preserved', 'image', 'picture']).optional(),
  links: z.array(z.looseObject({ start: place, end: place, link: linkSchema })).optional(),
  placeholder: z.boolean().optional(),
  size: z.looseObject({ width: z.number(), height: z.number() }).optional(),
  data: z.string().optional(),
  key: z.string().optional(),
});

/** A border of a table's cell. */
const borderSchema = z.looseObject({
  style: z.string().optional(),
  width: z.number().optional(),
  color: z
    .looseObject({ red: z.number(), green: z.number(), blue: z.number() })
    .nullable()
    .optional(),
});

/** How a table's cell is laid out. */
const layoutSchema = z.looseObject({
  width: z.number(),
  borders: z.looseObject({
    top: borderSchema.optional(),
    left: borderSchema.optional(),
    bottom: borderSchema.optional(),
    right: borderSchema.optional(),
  }),
  merge: z.enum(['first', 'rest', 'top', 'below']).optional(),
  holdsTable: z.boolean().optional(),
});

/** A paragraph of the structured form, as a person can write it. */
export const writtenParagraphSchema = z.looseObject({
  text: z.array(pieceSchema),
  style: z.string().optional(),
  level: place.optional(),
  list: z.looseObject({ ordered: z.boolean(), level: place }).optional(),
  cell: z.looseObject({ table: place, row: place, column: place, part: place }).optional(),
  layout: layoutSchema.optional(),
  alignment: z.enum(['left', 'center', 'right', 'justified']).optional(),
  spaceBefore: z.number().nullable().optional(),
  spaceAfter: z.number().nullable().optional(),
  look: z.looseObject({ font: z.string(), size: z.number() }).nullable().optional(),
  keepWithNext: z.boolean().optional(),
});

/** What an item of the structured form has, for an import to find it and read its text. */
export const writtenItemsSchema = z.array(
  z.looseObject({
    item: z.string(),
    seal: z.string().optional(),
    paragraphs: z.array(writtenParagraphSchema),
    part: itemPartSchema.optional(),
    compiled: z.looseObject({ kind: z.string() }).optional(),
  }),
);
