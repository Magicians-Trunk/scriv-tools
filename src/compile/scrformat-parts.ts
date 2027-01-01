/**
 * The parts of a compile format that hold its settings for MultiMarkdown, comments, transformations
 * and post-processing.
 */
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';
import {
  attribute,
  closedWhenEmpty,
  element,
  list,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  string,
  text,
  yesNo,
} from '../xml/xml-codec.ts';
import { childUnless } from '../xml/xml-values.ts';

/** A MultiMarkdown metadata entry, or where the project's own metadata goes. */
export interface FormatMetadataValue extends Keeps {
  /** Whether this entry stands for the project's own metadata, written in its place. */
  isProjectMetadataPlaceholder?: boolean;
  /** The metadata key, such as `Title`. */
  key?: string;
  /** The metadata value, which may hold placeholders. */
  value: string;
}

/** The MultiMarkdown settings: metadata, the styles given MultiMarkdown meanings, LaTeX. */
export interface MmdSettings extends Keeps {
  /** The metadata written at the top of the file. */
  metadata: FormatMetadataValue[];
  /** The ID of the style written as a block quote. */
  blockQuoteStyleId?: string;
  /** The ID of the style written as a code block. */
  codeBlockStyleId?: string;
  /** The ID of the character style written as inline code. */
  codeSpanId?: string;
  /** The ID of the style written as an image's caption. */
  captionStyleId?: string;
  /** The ID of the style written as the page's title. */
  pageTitleStyleId?: string;
  /** Whether headings end with hashes as well as start with them. */
  addClosingHashesToTitles?: boolean;
  /** The LaTeX document class written into the metadata. */
  latexDocumentClass?: string;
  /** The LaTeX written before the document's text. */
  latexHeader?: string;
  /** Whether the Markdown follows Pandoc's dialect. */
  usePandocSyntax?: boolean;
  /** A command run over the compiled file. */
  commandLineCustom?: Keeps & {
    /** Whether the command runs. */
    postProcess?: boolean;
    /** Whether Scrivener deletes the compiled file after the command runs. */
    deleteFile?: boolean;
    /** Whether Scrivener deletes the images and other files written beside it too. */
    deleteSupportingFiles?: boolean;
    /** The full path to the command. */
    path?: string;
    /** The command's arguments, which may name `<$inputfile>` and `<$outputname>`. */
    args?: string;
  };
  /** The LaTeX that begins the document. */
  latexBeginDocument?: string;
  /** The LaTeX written after the document's text. */
  latexFooter?: string;
}

/** How the compile writes annotations and linked comments. */
export interface CommentSettings extends Keeps {
  /** How an RTF compile writes inline annotations, as Scrivener names the choice. */
  annotationsRtfType?: string;
  /** The text written before an inline annotation. */
  annotationPrefix: string;
  /** The text written after an inline annotation. */
  annotationSuffix: string;
  /** The template for a kept comment, `<$lnk>` its text and `<$cmt>` the comment, when used. */
  commentFormat?: Keeps & {
    /** Whether the compile writes comments with the template. */
    use: boolean;
    /** The template. */
    template: string;
  };
  /** Whether a MultiMarkdown or Pandoc compile writes annotations and comments in HTML. */
  convertToHtml?: boolean;
}

/** "Convert to plain text" set to "Paragraph spacing", as a format stores the choice. */
export const PARAGRAPH_SPACING = 'Para';

/** The changes made to the compiled text as a whole. */
export interface Transformations extends Keeps {
  /** Whether curly quotes, dashes and ellipses become their plain forms. */
  removeSmartPunctuation?: boolean;
  /** How a plain text compile turns spacing and indents into spaces and empty lines. */
  plainTextConversion?: Keeps & {
    /** Whether the conversion is on, as Scrivener writes it. */
    state: string;
    /** Which spacing the conversion keeps, as Scrivener names the choice. */
    conversion: string;
  };
  /** Whether the compile underlines links. */
  underlineHyperlinks?: boolean;
  /** Whether italics become underlines. */
  convertItalicsToUnderline?: boolean;
  /** The indent added for each level an item sits deeper in the outline. */
  outlineIndent?: Keeps & {
    /** Whether the compile adds the indent, as Scrivener writes it. */
    state: string;
    /** The indent for each level. */
    indent: string;
  };
  /** Whether the letters of 1st, 2nd and the like go up, in titles, synopses and metadata. */
  superscriptOrdinals?: boolean;
}

/** A script run over the compiled file, or a command. */
export interface PostProcessing extends Keeps {
  /** Whether it runs. */
  enabled: boolean;
  /** What runs: `Script`, the script held in the format, or `Path`, the command at `path`. */
  type?: string;
  /** Whether Scrivener deletes the compiled file after it runs. */
  deleteFile?: boolean;
  /** The shell the script runs in. */
  shell?: string;
  /** The script held in the format. */
  script?: string;
  /** The full path to the command. */
  path?: string;
  /** The command's arguments, which may name `<$inputfile>` and `<$outputname>`. */
  args?: string;
  /** The paths added to the `PATH` it runs with. */
  env?: string;
}

export const mmd = element<MmdSettings>('MMD', {
  metadata: list(
    'MetaData',
    element<FormatMetadataValue>('Value', {
      isProjectMetadataPlaceholder: optionalAttribute('IsProjectMetaDataPlaceholder', yesNo),
      key: optionalAttribute('Key', string),
      value: closedWhenEmpty(string, true),
      kept: keptField({ text: true }),
    }),
  ),
  blockQuoteStyleId: optionalTextChild('BlockQuoteStyleID', string),
  codeBlockStyleId: optionalTextChild('CodeBlockStyleID', string),
  codeSpanId: optionalTextChild('CodeSpanID', string),
  captionStyleId: optionalTextChild('CaptionStyleID', string),
  pageTitleStyleId: optionalTextChild('PageTitleStyleID', string),
  addClosingHashesToTitles: optionalTextChild('AddClosingHashesToTitles', yesNo),
  latexDocumentClass: optionalTextChild('LaTeXDocumentClass', string),
  latexHeader: optionalTextChild('LaTeXHeader', string, true),
  usePandocSyntax: optionalTextChild('UsePandocSyntax', yesNo),
  commandLineCustom: optionalChild(
    element<NonNullable<MmdSettings['commandLineCustom']>>('CommandLineCustom', {
      postProcess: optionalAttribute('PostProcess', yesNo),
      deleteFile: optionalAttribute('DeleteFile', yesNo),
      deleteSupportingFiles: optionalAttribute('DeleteSupportingFiles', yesNo),
      path: optionalTextChild('Path', string),
      args: optionalTextChild('Args', string),
      kept: keptField(),
    }),
  ),
  latexBeginDocument: optionalTextChild('LaTeXBeginDocument', string, true),
  latexFooter: optionalTextChild('LaTeXFooter', string, true),
  kept: keptField(),
});

export const comments = element<CommentSettings>('Comments', {
  annotationsRtfType: optionalTextChild('AnnotationsRTFType', string),
  convertToHtml: optionalTextChild('ConvertMMDAnnotationsToHTML', yesNo),
  annotationPrefix: childUnless('AnnotationPrefix', string, '', true),
  annotationSuffix: childUnless('AnnotationSuffix', string, '', true),
  commentFormat: optionalChild(
    element<Keeps & { use: boolean; template: string }>('CommentFormatString', {
      use: attribute('Use', yesNo),
      template: text(string),
      kept: keptField({ text: true }),
    }),
  ),
  kept: keptField(),
});

export const transformations = element<Transformations>('Transformations', {
  removeSmartPunctuation: optionalTextChild('RemoveSmartPunctuation', yesNo),
  plainTextConversion: optionalChild(
    element<Keeps & { state: string; conversion: string }>('PlainTextConversion', {
      state: attribute('State', string),
      conversion: closedWhenEmpty(string),
      kept: keptField({ text: true }),
    }),
  ),
  underlineHyperlinks: optionalTextChild('UnderlineHyperlinks', yesNo),
  convertItalicsToUnderline: optionalTextChild('ConvertItalicsToUnderline', yesNo),
  superscriptOrdinals: optionalTextChild('SuperscriptPlainOrdinals', yesNo),
  outlineIndent: optionalChild(
    element<Keeps & { state: string; indent: string }>('OutlineIndent', {
      state: attribute('State', string),
      indent: text(string),
      kept: keptField({ text: true }),
    }),
  ),
  kept: keptField(),
});

export const postProcessing = element<PostProcessing>('PostProcessing', {
  enabled: attribute('Enabled', yesNo),
  type: optionalAttribute('Type', string),
  deleteFile: optionalAttribute('DeleteFile', yesNo),
  shell: optionalTextChild('Shell', string),
  script: optionalTextChild('Script', string, true),
  path: optionalTextChild('Path', string),
  args: optionalTextChild('Args', string),
  env: optionalTextChild('Env', string),
  kept: keptField(),
});
