import { describe, expect, it } from 'vite-plus/test';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { LEAVES_OUT, stepRunsBack, styleMarks } from './runs-back.ts';
import { STEP_CATALOG } from './step-catalog.ts';

/** A style's compile settings that write nothing around its text. */
const PLAIN = {
  prefix: '',
  suffix: '',
  paraPrefix: '',
  deleteText: false,
  paragraphOnly: false,
  rawMarkup: false,
};

/** How a section type's layout step runs back with this layout. */
const layoutOf = (layout?: string, ownText?: boolean) =>
  stepRunsBack({
    bypassed: false,
    type: 'layout',
    settings: { sectionType: 'S', layout, ownText },
  });

/** How the punctuation step runs back, with its setting on or off. */
const punctuationOf = (removeSmartPunctuation: boolean) =>
  stepRunsBack({ bypassed: false, type: 'punctuation', settings: { removeSmartPunctuation } });

describe('stepRunsBack', () => {
  it('runs replacements back both ways when each row that runs is plain text with its capitals', () => {
    const rows = [
      { replace: 'a', with: 'b', caseSensitive: true },
      { replace: 'x', with: 'y', regex: true, ignore: true },
      { replace: '', with: '' },
    ];

    expect(
      stepRunsBack({ bypassed: false, type: 'project-replacements', settings: { rows } }),
    ).toEqual({
      runsBack: 'both',
      noWayBack: [],
    });
  });

  it('names each replacement row that cannot run back, by its place', () => {
    const rows = [
      { replace: 'a+', with: 'b', regex: true },
      { replace: '[$@]', with: '$@' },
      { replace: 'draft', with: '' },
      { replace: 'colour', with: 'color' },
      { replace: 'one', with: 'two', caseSensitive: true },
      { replace: 'page', with: '<$n>', caseSensitive: true },
      { replace: 'A', with: 'B', caseSensitive: true },
      { replace: 'B', with: 'C', caseSensitive: true },
      { replace: '--', with: '—' },
    ];

    expect(
      stepRunsBack({ bypassed: false, type: 'format-replacements', settings: { rows } }),
    ).toEqual({
      runsBack: 'part',
      noWayBack: [
        { reason: 'regular-expression', list: 'format', row: 0 },
        { reason: 'any-text', list: 'format', row: 1 },
        { reason: 'removes-text', list: 'format', row: 2 },
        { reason: 'any-case', list: 'format', row: 3 },
        { reason: 'writes-placeholder', list: 'format', row: 5 },
        { reason: 'feeds-later', list: 'format', row: 6, later: [7] },
      ],
    });
  });

  it("names the project's list of replacements for a row of the project's", () => {
    const rows = [
      { replace: 'a+', with: 'b', regex: true },
      { replace: 'A', with: 'B', caseSensitive: true },
      { replace: 'B', with: 'C', caseSensitive: true },
    ];

    expect(
      stepRunsBack({ bypassed: false, type: 'project-replacements', settings: { rows } }).noWayBack,
    ).toEqual([
      { reason: 'regular-expression', list: 'project', row: 0 },
      { reason: 'feeds-later', list: 'project', row: 1, later: [2] },
    ]);
  });

  it('names each later row that changes the text that a row writes', () => {
    const rows = [
      { replace: 'A', with: 'Bc', caseSensitive: true },
      { replace: 'x', with: 'y', caseSensitive: true },
      { replace: 'B', with: 'C', caseSensitive: true },
      { replace: 'z', with: 'w', caseSensitive: true },
      { replace: 'c', with: 'd', caseSensitive: true },
    ];

    expect(
      stepRunsBack({ bypassed: false, type: 'project-replacements', settings: { rows } }).noWayBack,
    ).toEqual([{ reason: 'feeds-later', list: 'project', row: 0, later: [2, 4] }]);
  });

  it('runs replacements one way when no row can run back whole', () => {
    const rows = [{ replace: '\\d+', with: '#', regex: true }];

    expect(
      stepRunsBack({ bypassed: false, type: 'project-replacements', settings: { rows } }).runsBack,
    ).toBe('one-way');
  });

  it('names the styles left out, those with no mark, and those that open alike', () => {
    const styles = {
      Gone: { ...PLAIN, deleteText: true },
      Plain: PLAIN,
      Quote: PLAIN,
      Note: { ...PLAIN, prefix: '> ' },
      Aside: { ...PLAIN, prefix: '> ' },
      Term: { ...PLAIN, suffix: ':' },
      Code: { ...PLAIN, characterOnly: true as const },
    };

    expect(
      stepRunsBack({
        bypassed: false,
        type: 'styles',
        settings: { styles, blockQuoteStyle: 'Quote', codeSpanStyle: 'Code' },
      }),
    ).toEqual({
      runsBack: 'part',
      noWayBack: [
        { reason: 'style-left-out', style: 'Gone' },
        { reason: 'style-unmarked', style: 'Plain' },
        { reason: 'style-unmarked', style: 'Term' },
        { reason: 'styles-alike', styles: ['Quote', 'Note', 'Aside'], opening: '> ' },
      ],
    });
  });

  it('names a character style that writes no text after its own, and marks each style by its kind', () => {
    const styles = {
      Key: { ...PLAIN, prefix: '<kbd>', suffix: '</kbd>', characterOnly: true as const },
      Open: { ...PLAIN, prefix: '<', characterOnly: true as const },
      Span: { ...PLAIN, prefix: '<', characterOnly: true as const },
      Quote: { ...PLAIN, prefix: '::: ', paraPrefix: '| ' },
    };
    const settings = { styles, codeSpanStyle: 'Span', blockQuoteStyle: 'Quote' };

    expect(stepRunsBack({ bypassed: false, type: 'styles', settings }).noWayBack).toEqual([
      { reason: 'style-unclosed', style: 'Open' },
    ]);
    expect(Object.fromEntries(styleMarks(settings))).toEqual({
      Key: { opening: '<kbd>', closing: '</kbd>', line: '', lineEnd: '', character: true },
      Open: { opening: '<', closing: '', line: '', lineEnd: '', character: true },
      Span: { opening: '`<', closing: '`', line: '', lineEnd: '', character: true },
      Quote: { opening: '> ::: | ', closing: '', line: '> | ', lineEnd: '', character: false },
    });
  });

  it('looks for no backticks around a paragraph style that the format uses for code spans', () => {
    const marksOf = (style: typeof PLAIN) =>
      styleMarks({ styles: { Span: style }, codeSpanStyle: 'Span' }).get('Span');

    expect(marksOf(PLAIN)).toMatchObject({ opening: '', closing: '', character: false });
    expect(marksOf({ ...PLAIN, prefix: '| ' })).toMatchObject({ opening: '| ', closing: '' });
  });

  it('runs styles back both ways when each one leaves its own mark', () => {
    const styles = {
      Note: { ...PLAIN, prefix: '> ' },
      Term: { ...PLAIN, prefix: '_', suffix: ':' },
    };

    expect(stepRunsBack({ bypassed: false, type: 'styles', settings: { styles } }).runsBack).toBe(
      'both',
    );
  });

  it('names each text option that leaves text out', () => {
    const off = {
      convertLists: true,
      convertLinks: true,
      removeAnnotations: false,
      removeComments: false,
      removeFootnotes: false,
      deleteStruckThrough: false,
    };

    expect(stepRunsBack({ bypassed: false, type: 'options', settings: off }).runsBack).toBe('both');
    expect(
      stepRunsBack({
        bypassed: false,
        type: 'options',
        settings: { ...off, removeComments: true },
      }),
    ).toEqual({ runsBack: 'part', noWayBack: [{ reason: 'left-out', option: 'removeComments' }] });
    expect(LEAVES_OUT).toContain('removeComments');
  });

  it('runs a section type with no layout, or As-Is, back both ways, and a layout in part', () => {
    expect(layoutOf().runsBack).toBe('both');
    expect(layoutOf(AS_IS_LAYOUT).runsBack).toBe('both');
    expect(layoutOf('L', false).runsBack).toBe('both');
    expect(layoutOf('L')).toEqual({ runsBack: 'part', noWayBack: [{ reason: 'layout-text' }] });
    expect(layoutOf('L', true).runsBack).toBe('part');
  });

  it('runs punctuation and metadata back both ways when they change nothing', () => {
    const metadata = {
      projectTitle: '',
      abbreviatedTitle: '',
      author: '',
      forename: '',
      surname: '',
      usePandocSyntax: false,
    };

    expect(punctuationOf(false).runsBack).toBe('both');
    expect(punctuationOf(true)).toEqual({
      runsBack: 'one-way',
      noWayBack: [{ reason: 'smart-punctuation' }],
    });
    expect(
      stepRunsBack({
        bypassed: false,
        type: 'metadata',
        settings: { ...metadata, metadata: [], block: false },
      }).runsBack,
    ).toBe('both');
    expect(
      stepRunsBack({
        bypassed: false,
        type: 'metadata',
        settings: { ...metadata, metadata: [{ key: 'Title', value: [] }] },
      }),
    ).toEqual({ runsBack: 'part', noWayBack: [{ reason: 'metadata-block' }] });
    expect(
      stepRunsBack({
        bypassed: false,
        type: 'metadata',
        settings: { ...metadata, metadata: [], block: true },
      }).runsBack,
    ).toBe('part');
    expect(
      stepRunsBack({
        bypassed: false,
        type: 'metadata',
        settings: { ...metadata, metadata: [{ key: 'Title', value: [] }], block: false },
      }).runsBack,
    ).toBe('both');
  });

  it('runs a step that is off back both ways, since it changes nothing', () => {
    expect(stepRunsBack({ bypassed: true, type: 'placeholders' })).toEqual({
      runsBack: 'both',
      noWayBack: [],
    });
  });

  it('runs a step as its type does, when it is given no settings', () => {
    expect(stepRunsBack({ bypassed: false, type: 'source' })).toEqual({
      runsBack: 'both',
      noWayBack: [],
    });
    expect(stepRunsBack({ bypassed: false, type: 'contents' })).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'items-left-out' }],
    });
    expect(stepRunsBack({ bypassed: false, type: 'layout' }).noWayBack).toEqual([
      { reason: 'layout-text' },
    ]);
    expect(stepRunsBack({ bypassed: false, type: 'late-placeholders' })).toEqual({
      runsBack: STEP_CATALOG['late-placeholders'].runsBack,
      noWayBack: [{ reason: 'placeholders' }],
    });
  });
});
