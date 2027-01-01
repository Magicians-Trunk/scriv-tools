import { describe, expect, it } from 'vite-plus/test';
import { readDocumentText } from '../document/document.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { styleRoles } from './style-mapping.ts';

const style = (name: string, lists?: string[], sample = ''): ProjectStyle => ({
  name,
  id: name,
  type: 'Para',
  format: readDocumentText(sample),
  ...(lists ? { lists } : {}),
});

const project = {
  styles: [
    style('Heading 1'),
    style('Chapter', undefined, String.raw`{\rtf1 <$Scr_H::2>Attributes<!$Scr_H::2>}`),
    style('Marked'),
    style('Other'),
    style('Bullet List', ['{disc}']),
    style('Numbered List', ['{decimal}.']),
  ],
};

describe('styleRoles', () => {
  it("reads the stylesheet: a sample's heading level, then Scrivener's names, and its lists", () => {
    expect(styleRoles(project)).toEqual({
      headings: {
        1: 'Heading 1',
        2: 'Chapter',
        3: 'Heading 3',
        4: 'Heading 4',
        5: 'Heading 5',
        6: 'Heading 6',
      },
      quote: 'Block Quote',
      code: 'Code Block',
      languages: {},
      codeSpan: 'Code Span',
      bullet: 'Bullet List',
      numbered: 'Numbered List',
    });
  });

  it('has no list style for a list it cannot write', () => {
    const lettered = { styles: [style('Lettered', ['{mystery}.'])] };
    expect(styleRoles(lettered).bullet).toBeUndefined();
    expect(styleRoles(lettered).numbered).toBeUndefined();
  });

  it('takes what a caller chooses for a role', () => {
    expect(styleRoles(project, { quote: 'Other', codeSpan: 'Marked' })).toMatchObject({
      quote: 'Other',
      codeSpan: 'Marked',
      code: 'Code Block',
    });
  });

  it('takes the later of two list styles of one kind', () => {
    const two = { styles: [style('One', ['{disc}']), style('Two', ['{disc}'])] };
    expect(styleRoles(two).bullet).toBe('Two');
  });

  it('takes the first of two styles whose samples carry one heading level', () => {
    const tagged = String.raw`{\rtf1 <$Scr_H::2>Attributes<!$Scr_H::2>}`;
    const two = {
      styles: [style('Heading 2', undefined, tagged), style('Heading 2 (2)', undefined, tagged)],
    };
    expect(styleRoles(two).headings[2]).toBe('Heading 2');
  });
});
