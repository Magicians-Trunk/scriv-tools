/** Print settings, as the project's `.scrivx` file and its compile formats hold them. */
import { attribute, decimal, element, integer, string, yesNo } from '../xml/xml-codec.ts';
import { listOf } from '../xml/xml-values.ts';

/** The paper and printer settings the project and its compile formats keep. */
export interface PrintSettings {
  /** Width and height, in points. */
  paperSize: number[];
  /** The left margin, in points. */
  leftMargin: number;
  /** The right margin, in points. */
  rightMargin: number;
  /** The top margin, in points. */
  topMargin: number;
  /** The bottom margin, in points. */
  bottomMargin: number;
  /** The paper's name, such as `na-letter` or `iso-a4`. */
  paperType: string;
  /** `Portrait` or `Landscape`. */
  orientation: string;
  /** How a page too wide for the paper prints, such as `Clip` or `Auto`. */
  horizontalPagination: string;
  /** How a page too tall for the paper prints, such as `Clip` or `Auto`. */
  verticalPagination: string;
  /** The scale the page prints at, 1 for full size. */
  scaleFactor: number;
  /** Whether the page is centred across the paper. */
  horizontallyCentered: boolean;
  /** Whether the page is centred down the paper. */
  verticallyCentered: boolean;
  /** Whether copies print whole, one after another. */
  collates: boolean;
  /** How many pages print across a sheet. */
  pagesAcross: number;
  /** How many pages print down a sheet. */
  pagesDown: number;
}

/** Reads and writes print settings. */
export const printSettings = element<PrintSettings>('PrintSettings', {
  paperSize: attribute('PaperSize', listOf(decimal, ',')),
  leftMargin: attribute('LeftMargin', decimal),
  rightMargin: attribute('RightMargin', decimal),
  topMargin: attribute('TopMargin', decimal),
  bottomMargin: attribute('BottomMargin', decimal),
  paperType: attribute('PaperType', string),
  orientation: attribute('Orientation', string),
  horizontalPagination: attribute('HorizontalPagination', string),
  verticalPagination: attribute('VerticalPagination', string),
  scaleFactor: attribute('ScaleFactor', decimal),
  horizontallyCentered: attribute('HorizontallyCentered', yesNo),
  verticallyCentered: attribute('VerticallyCentered', yesNo),
  collates: attribute('Collates', yesNo),
  pagesAcross: attribute('PagesAcross', integer),
  pagesDown: attribute('PagesDown', integer),
});
