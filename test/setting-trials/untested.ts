/** Each setting with no effect that no trial tests, as its entry names no path, and why it names none. */
export const UNTESTED: ReadonlyMap<string, string> = new Map([
  [
    'file-types/scripts',
    'No Markdown format has these types. The trial of plain text shows the stop on such a type.',
  ],
  [
    'file-types/other-types',
    'No Markdown format has these types. The trial of plain text shows the stop on such a type.',
  ],
  [
    'general-options/embed-linked-images',
    'No sample shows where a file holds it, so its entry names no path.',
  ],
  [
    'general-options/optimize-for-kindle',
    'No sample shows where a file holds it, so its entry names no path.',
  ],
  [
    'processing/save-panel',
    'The Save panel asks for it at each compile, and no project file has it.',
  ],
  ['section-types/preview-font', 'It is a font of the compile window, not of the compile.'],
  ['section-types/unused-types', 'It is a view of the compile window, not of the compile.'],
  [
    'section-types/type-order',
    'It is the order of a list in the project file, which holds no value of its own.',
  ],
]);
