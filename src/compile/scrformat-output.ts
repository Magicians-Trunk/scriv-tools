/**
 * A compile format's settings for outputs other than MultiMarkdown, read from and written to its
 * `.scrformat` file: page layout, PDF, RTF, scripts, ebooks, statistics and footnote placement.
 * The library keeps them so it can write the format back. The MultiMarkdown compile reads none of
 * them.
 */
import { rtfText } from '../document/document.ts';
import { printSettings } from '../project/print-settings.ts';
import type {
  EbookSettings,
  FootnoteSettings,
  HeaderOrFooter,
  HeadersAndFooters,
  PageLayout,
  PageSettings,
  PrintPdf,
  RtfSettings,
  ScriptFormats,
  Statistics,
} from './output-settings.ts';
import { font } from './scrformat-layouts.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';
import {
  attribute,
  child,
  decimal,
  element,
  integer,
  mapField,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  string,
  text,
  textChild,
  yesNo,
} from '../xml/xml-codec.ts';
import { childUnless, color, yesOnlyChild } from '../xml/xml-values.ts';

/** A string held as CDATA. */
const cdata = (name: string) => textChild(name, string, true);

export const pageLayout = element<PageLayout>('Layout', {
  widowAndOrphanControl: optionalTextChild('WidowAndOrphanControl', yesNo),
  documentPrefix: optionalTextChild('DocumentPrefix', string, true),
  documentSuffix: optionalTextChild('DocumentSuffix', string, true),
  blankLineSeparator: optionalChild(
    element<Keeps & { state?: string; text: string }>('BlankLineSeparator', {
      state: optionalAttribute('State', string),
      text: text(string, true),
      kept: keptField({ text: true }),
    }),
  ),
  scriptwriting: optionalChild(
    element<NonNullable<PageLayout['scriptwriting']>>('Scriptwriting', {
      pfAsDualDialogue: optionalTextChild('PFAsDualDialogue', yesNo),
      moreAndContd: optionalChild(
        element<Keeps & { enabled: boolean; moreText: string; contdText: string }>('MoreAndContd', {
          enabled: attribute('Enabled', yesNo),
          moreText: cdata('MoreText'),
          contdText: cdata('ContdText'),
          kept: keptField(),
        }),
      ),
      elements: optionalChild(
        element<Keeps & { character?: string; dialogue?: string; parenthetical?: string }>(
          'Elements',
          {
            character: optionalTextChild('Character', string),
            dialogue: optionalTextChild('Dialogue', string),
            parenthetical: optionalTextChild('Parenthetical', string),
            kept: keptField(),
          },
        ),
      ),
      avoidSplitSentences: optionalTextChild('AvoidSplitSentences', yesNo),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});

export const statistics = element<Statistics>('Statistics', {
  excludeFrontMatter: yesOnlyChild('ExcludeFrontMatter'),
  excludeBackMatter: yesOnlyChild('ExcludeBackMatter'),
  countAllText: optionalTextChild('CountAllText', yesNo),
  countMainText: yesOnlyChild('CountMainText'),
  countNotes: optionalTextChild('CountNotes', yesNo),
  countSynopses: optionalTextChild('CountSynopses', yesNo),
  spacesExcludeWhitespace: optionalTextChild('SpacesExcludeWhitespace', yesNo),
  includeFootnotes: optionalTextChild('IncludeFootnotes', yesNo),
  includeAnnotations: optionalTextChild('IncludeAnnotations', yesNo),
  kept: keptField(),
});

/** A header or footer, empty when it has nothing on any side. */
const headerOrFooter = (name: string) =>
  child(
    element<HeaderOrFooter>(name, {
      center: optionalTextChild('Center', string, true),
      left: optionalTextChild('Left', string, true),
      right: optionalTextChild('Right', string, true),
      kept: keptField(),
    }),
  );

const headersAndFooters = element<HeadersAndFooters>('HeadersAndFooters', {
  footerDivider: optionalAttribute('FooterDivider', yesNo),
  headerFont: child(font('HeaderFont')),
  footerFont: child(font('FooterFont')),
  differentFirstPages: optionalTextChild('DifferentFirstPages', yesNo),
  countFirstScriptPage: optionalTextChild('CountFirstScriptPage', yesNo),
  differentAlternatingPages: optionalTextChild('DifferentAlternatingPages', yesNo),
  differentNewPages: optionalTextChild('DifferentNewPages', yesNo),
  firstRegularPage: textChild('FirstRegularPage', integer),
  omitFromSinglePages: optionalTextChild('OmitFromSinglePages', yesNo),
  omitFromBlankPages: optionalTextChild('OmitFromBlankPages', yesNo),
  standardHeader: headerOrFooter('StandardHeader'),
  standardFooter: headerOrFooter('StandardFooter'),
  firstPagesHeader: headerOrFooter('FirstPagesHeader'),
  firstPagesFooter: headerOrFooter('FirstPagesFooter'),
  rectoHeader: headerOrFooter('RectoHeader'),
  rectoFooter: headerOrFooter('RectoFooter'),
  newSectionHeader: headerOrFooter('NewSectionHeader'),
  newSectionFooter: headerOrFooter('NewSectionFooter'),
  backMatterHeader: headerOrFooter('BackMatterHeader'),
  backMatterFooter: headerOrFooter('BackMatterFooter'),
  kept: keptField(),
});

export const pageSettings = element<PageSettings>('PageSettings', {
  useProjectSettings: optionalAttribute('UseProjectSettings', yesNo),
  useDefaultPaperSize: optionalAttribute('UseDefaultPaperSize', yesNo),
  printSettings: optionalChild(printSettings),
  margins: child(
    element<PageSettings['margins']>('Margins', {
      units: attribute('Units', string),
      respectPrinterBounds: optionalAttribute('RespectPrinterBounds', yesNo),
      top: textChild('Top', decimal),
      bottom: textChild('Bottom', decimal),
      left: textChild('Left', decimal),
      right: textChild('Right', decimal),
      headerMargin: optionalTextChild('HeaderMargin', decimal),
      footerMargin: optionalTextChild('FooterMargin', decimal),
      kept: keptField(),
    }),
  ),
  headersAndFooters: child(headersAndFooters),
  kept: keptField(),
});

export const printPdf = element<PrintPdf>('PrintPDF', {
  colorHyperlinks: optionalTextChild('ColorHyperlinks', yesNo),
  optimizeForPrintOnDemand: optionalTextChild('OptimizeForPrintOnDemand', yesNo),
  generatePdfOutline: optionalTextChild('GeneratePDFOutline', yesNo),
  internalLinkColor: textChild('InternalLinkColor', color),
  convertPdfToPdfX3: optionalTextChild('ConvertPDFToPDFX3', yesNo),
  kept: keptField(),
});

export const rtfSettings = element<RtfSettings>('RTF', {
  includeStyles: yesOnlyChild('IncludeStyles'),
  columns: child(
    element<RtfSettings['columns']>('Columns', {
      location: optionalAttribute('Location', string),
      number: optionalAttribute('Number', integer),
      twipsBetween: optionalAttribute('TwipsBetween', integer),
      kept: keptField(),
    }),
  ),
  formatHyperlinks: optionalTextChild('FormatHyperlinks', yesNo),
  addScriptElementStyles: optionalTextChild('AddScriptElementStyles', yesNo),
  kept: keptField(),
});

export const scriptFormats = element<ScriptFormats>('ScriptFormats', {
  breakDialogueAndActionAtSentences: yesOnlyChild('BreakDialogueAndActionAtSentences'),
  includeRevisionColors: yesOnlyChild('IncludeRevisionColors'),
  summaryFont: child(font('SummaryFont')),
  scriptNoteFont: child(font('ScriptNoteFont')),
  kept: keptField(),
});

export const ebookSettings = element<EbookSettings>('EBookSettings', {
  baseFormat: textChild('BaseFormat', rtfText, true),
  css: optionalChild(
    element<Keeps & { source: string; text: string }>('CSS', {
      source: attribute('Source', string),
      text: text(string, true),
      kept: keptField({ text: true }),
    }),
  ),
  cssStylesFromDirectFormatting: optionalTextChild('CSSStylesFromDirectFormatting', yesNo),
  endnotesTitle: childUnless('EndnotesTitle', string, ''),
  equationsAsMathMl: yesOnlyChild('EquationsAsMathML'),
  headIndents: optionalChild(
    element<NonNullable<EbookSettings['headIndents']>>('HeadIndents', {
      flattenNew: optionalTextChild('FlattenNew', yesNo),
      flattenAfterHeadings: optionalTextChild('FlattenAfterHeadings', yesNo),
      flattenAfterSeparators: optionalTextChild('FlattenAfterSeparators', yesNo),
      flattenAfterBlankLines: optionalTextChild('FlattenAfterBlankLines', yesNo),
      kept: keptField(),
    }),
  ),
  tablesAndLists: child(
    element<EbookSettings['tablesAndLists']>('TablesAndLists', {
      tableStyle: textChild('TableStyle', string),
      epubListStyle: textChild('EpubListStyle', string),
      kindleListStyle: textChild('KindleListStyle', string),
      epubBulletStyle: textChild('EpubBulletStyle', string),
      kindleBulletStyle: textChild('KindleBulletStyle', string),
      kept: keptField(),
    }),
  ),
  scriptSettings: mapField(
    optionalChild(
      element<EbookSettings['scriptSettings']>('ScriptSettings', {
        hasScriptFormatting: attribute('HasScriptFormatting', yesNo),
        css: text(string, true),
        kept: keptField({ text: true }),
      }),
    ),
    (read) => read ?? { hasScriptFormatting: false, css: '' },
    (written) =>
      written.hasScriptFormatting || written.css !== '' || written.kept ? written : undefined,
  ),
  pandocSettings: child(
    element<Keeps & { version: number }>('PandocSettings', {
      version: textChild('Version', integer),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});

export const footnoteSettings = element<FootnoteSettings>('Footnotes', {
  font: child(font('Font')),
  indentMatchesText: optionalTextChild('IndentMatchesText', yesNo),
  footnotesUseSingleLineSpacing: optionalTextChild('FootnotesUseSingleLineSpacing', yesNo),
  endnotesUseSingleLineSpacing: optionalTextChild('EndnotesUseSingleLineSpacing', yesNo),
  dividerStyle: textChild('DividerStyle', string),
  footnoteStyle: textChild('FootnoteStyle', string),
  endnoteStyle: textChild('EndnoteStyle', string),
  usePeriodSpaceStyle: optionalTextChild('UsePeriodSpaceStyle', yesNo),
  reduceMarkerSize: optionalTextChild('ReduceMarkerSize', yesNo),
  numbering: optionalTextChild('Numbering', string),
  separator: yesOnlyChild('Separator'),
  endnotesArrangement: child(
    element<FootnoteSettings['endnotesArrangement']>('EndnotesArrangement', {
      placement: textChild('Placement', string),
      sectionGrouping: child(
        element<FootnoteSettings['endnotesArrangement']['sectionGrouping']>('SectionGrouping', {
          group: optionalAttribute('Group', yesNo),
          font: child(font('Font')),
          kept: keptField(),
        }),
      ),
      kept: keptField(),
    }),
  ),
  footnotesStyleId: optionalTextChild('FootnotesStyleID', string),
  avoidWidowsAndOrphans: optionalTextChild('AvoidWidowsAndOrphans', yesNo),
  canSplitAcrossPages: optionalTextChild('CanSplitAcrossPages', yesNo),
  keepAtBottomOfPage: optionalTextChild('KeepAtBottomOfPage', yesNo),
  centerSingleLineFootnotes: optionalTextChild('CenterSingleLineFootnotes', yesNo),
  inlinePlainText: child(
    element<FootnoteSettings['inlinePlainText']>('InlinePlainText', {
      footnotePrefix: childUnless('FootnotePrefix', string, '', true),
      footnoteSuffix: childUnless('FootnoteSuffix', string, '', true),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});
