import { describe, expect, it } from 'vite-plus/test';
import { projectDocuments } from '../document/document.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { markupText } from '../rtf/markup.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { saveProject } from './save.ts';
import { createFromTemplate, readTemplate, writeTemplate } from './template.ts';
import type { FromTemplateOptions } from './template.ts';
import { fullNameOf } from './template-placeholders.ts';
import type { TemplateAuthor } from './template-placeholders.ts';
import { MACHINE } from '../../test/written-on.ts';

const NAME_AND_INITIAL = '<$template_fullName> (<$template_initial>)';

/** A template whose first document says `text`, and its files. */
async function template(text: string) {
  const files = memoryFiles();
  const project = await createProject('/work', 'Source', MACHINE, files);
  const first = project.binder[0]!.children[0]!;
  const model = await readForEditing(project);
  const { edits } = await (await typedForms(model, [first])).itemEdits(first.id, text);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, edits),
  });
  const info = { title: 'T', category: 'Tests', icon: { preset: 'TemplateBlank' } };
  await writeTemplate(
    project,
    '/t.scrivtemplate',
    { ...info, includeStyles: true },
    files.promises,
  );
  return { files, held: await readTemplate('/t.scrivtemplate', files.promises) };
}

/**
 * What a project made for `author`, from a template whose first document says `text`, says in its
 * first document. The text is the author's full name and initial by default.
 */
async function filledFor(
  author: TemplateAuthor,
  options: Partial<FromTemplateOptions> = {},
  text = NAME_AND_INITIAL,
) {
  const { files, held } = await template(text);
  const project = await createFromTemplate(
    '/new',
    'Mine',
    held,
    { device: MACHINE, ...options, author },
    files.promises,
  );
  const id = project.binder[0]!.children[0]!.id;
  return markupText(
    (await projectDocuments(project.dir, files).promises.text(id)).paragraphs[0]!.content,
  );
}

describe("a template's full name", () => {
  const author = { firstName: 'Taro', lastName: 'Yamada' };

  it('puts the given name first, unless told otherwise', async () => {
    expect(await filledFor(author)).toBe('Taro Yamada (T)');
    expect(await filledFor(author, { nameOrder: 'given-first' })).toBe('Taro Yamada (T)');
  });

  it('puts the family name first when told to, the initial still the first name’s', async () => {
    expect(await filledFor(author, { nameOrder: 'family-first' })).toBe('Yamada Taro (T)');
    expect(await filledFor({ lastName: 'Yamada' }, { nameOrder: 'family-first' })).toBe(
      'Yamada (<$template_initial>)',
    );
  });
});

describe("a template's initial", () => {
  it('is the first character as it is read, never half of one', async () => {
    expect(await filledFor({ firstName: '𝔄da' })).toBe('𝔄da (𝔄)');
    expect(await filledFor({ firstName: 'Émile' })).toBe('Émile (É)');
    expect(await filledFor({ firstName: '👩🏽‍💻 Ada' })).toBe('👩🏽‍💻 Ada (👩🏽‍💻)');
  });
});

describe("an author's empty detail", () => {
  const EMAIL = '<$template_email>';
  const ZIP = '<$template_ZIP>';

  it('takes its default phrase when left out or empty', async () => {
    expect(await filledFor({}, {}, EMAIL)).toBe('Your e-mail address');
    expect(await filledFor({ email: '' }, {}, EMAIL)).toBe('Your e-mail address');
    expect(await filledFor({ email: 'ada@example.com' }, {}, EMAIL)).toBe('ada@example.com');
  });

  it('leaves its placeholder as written when it has no default phrase', async () => {
    expect(await filledFor({}, {}, ZIP)).toBe(ZIP);
    expect(await filledFor({ ZIP: '' }, {}, ZIP)).toBe(ZIP);
  });

  it('stays as written when every placeholder is kept', async () => {
    expect(await filledFor({}, { keepPlaceholders: true }, EMAIL)).toBe(EMAIL);
  });
});

describe('a full name from the first and last names', () => {
  it('puts them in the order <$template_fullName> does', () => {
    const author = { firstName: 'Taro', lastName: 'Yamada' };
    expect(fullNameOf(author)).toBe('Taro Yamada');
    expect(fullNameOf(author, 'family-first')).toBe('Yamada Taro');
  });

  it('leaves out a name not given, and is empty with neither', () => {
    expect(fullNameOf({ lastName: 'Yamada' })).toBe('Yamada');
    expect(fullNameOf({})).toBe('');
  });

  it('leaves out an empty name as it does a missing one, in either order', () => {
    for (const order of ['given-first', 'family-first'] as const) {
      expect(fullNameOf({ firstName: '', lastName: 'Yamada' }, order)).toBe('Yamada');
      expect(fullNameOf({ firstName: 'Taro', lastName: '' }, order)).toBe('Taro');
      expect(fullNameOf({ firstName: '', lastName: '' }, order)).toBe('');
    }
  });
});
