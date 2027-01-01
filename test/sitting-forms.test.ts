import { describe, expect, it } from 'vite-plus/test';
import { SCRIVENER_FORMS, SHOWN_ELSEWHERE, formsOf } from './scrivener-forms.ts';
import { committedFiles, SITTING_PROJECTS } from './sitting-projects.ts';
import { heldFixture } from './held-fixture.ts';
import { MADE_FIXTURES } from './made-fixtures.ts';

/** The forms of the files that Scrivener wrote, and those that its own files show. */
const shown = new Set([...SCRIVENER_FORMS, ...Object.keys(SHOWN_ELSEWHERE)]);

/** The forms of each committed project of the sitting, whose files are those that its build writes. */
const committed = new Map(
  SITTING_PROJECTS.map(({ name }) => [name, formsOf(committedFiles(name).held().all())] as const),
);

/** The page that a PDF is open at, which Scrivener's Tutorial shows, and no file of the originals. */
const PDF_PAGE = 'ScrivenerProject/Binder/BinderItem/MediaSettings/CurrentPDFPage';

describe.each([...MADE_FIXTURES.keys()])('%s', (name) => {
  it('holds only XML and RTF words in a form that Scrivener writes', () => {
    const forms = formsOf(heldFixture(name).held().all());
    expect([...forms].filter((form) => !shown.has(form) && !form.startsWith(PDF_PAGE))).toEqual([]);
  });
});

describe('the forms that no fixture shows', () => {
  it('are each in a project of the sitting', () => {
    const held = new Set([...committed.values()].flatMap((forms) => [...forms]));
    expect(Object.keys(SHOWN_ELSEWHERE).filter((form) => !held.has(form))).toEqual([]);
  });
});
