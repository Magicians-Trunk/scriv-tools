/**
 * The IDs that the recordings of the Scrivener sitting name. What Scrivener saved and compiled there
 * names the items, the section types and the layouts of the projects as they were built then. Each of
 * those IDs comes from the ID below, so a build of today makes the same one.
 */
import { BLANK_IDS } from '../src/project/blank/blank-template.ts';

/** What each recorded ID comes from, by what it is for in the blank project. */
const RECORDED = [
  ['item DraftFolder', '09607D9E-F692-4005-BA19-5CC532ADC35C'],
  ['item Text', 'EBF13512-A244-4B7D-B8C5-E9C062804CBD'],
  ['item ResearchFolder', 'E8993C82-1CBA-473D-9BFF-C000ED4FD4FD'],
  ['item TrashFolder', '7AEC45E3-711B-4427-9EE5-C7309DE0B995'],
  ['collection binder', 'D52A1CE4-E53A-4766-BCD4-9CCE080820A3'],
  ['collection search', 'FE68A91E-41CD-4017-AE2B-83BEE5ED187B'],
  ['section type Heading', 'D7F290BB-62B2-48A7-863B-30F53D5946E6'],
  ['section type Sub-Heading', '8567B0C7-5E8E-4738-81F0-7F090116C337'],
  ['section type Section', '90C6CB5D-90A0-49A2-8E6D-21685F4C2794'],
  ['MultiMarkdown format', 'F80D62B7-E75D-42B5-8CF4-51CAD518C0CA'],
  ['MultiMarkdown layout Heading', '3D56C1B8-541E-4A13-A25E-3581EEB8033C'],
  ['MultiMarkdown layout Text Section with Heading', '3896494C-1023-46A7-99F7-A0A80B1E4985'],
  ['MultiMarkdown layout Text Section', '1E55922C-EAE4-406B-9607-E9D7DD34C210'],
  ['MultiMarkdown layout Skill', '878A5C1A-BF4A-4B56-97FE-53322B848211'],
  ['MultiMarkdown layout Agent', 'F4EE327F-5451-4170-9C8F-9A0450103587'],
  ['MultiMarkdown layout Agent with Tools', 'A6EA1771-863F-49A9-BE5A-5821745559E3'],
  ['MultiMarkdown layout Title and Text', 'BE2FA506-EED4-44F8-8211-45F7E57C08EB'],
  ['MultiMarkdown layout Text Only', 'E296A25A-BD89-481A-9074-5AEF29E366DC'],
  ['MultiMarkdown style Addition', 'AAD7CB2E-0A3D-418D-AF67-181160BDB070'],
  ['MultiMarkdown style Deletion', 'C3CB232B-3BDD-44AF-AE22-10AE3586420B'],
  ['MultiMarkdown style Highlight', 'C0F8B08E-8ABC-4DE9-8AA6-F6671BFC2A4C'],
  ['MultiMarkdown style Block Quote', '39903BB7-6199-4C22-8D96-198FAB526A0E'],
  ['MultiMarkdown style Code Block', '3344325C-673E-4386-9107-D508BA374C6E'],
  ['MultiMarkdown style Caption', '508C29DA-6B16-43DC-A576-B15B235132CE'],
  ['MultiMarkdown style Code Span', '71709821-F390-4F64-9A1A-FB86E8FCA16B'],
  ['MultiMarkdown style Attribution', '9269FBBB-0182-4CF9-A791-30B7133AD345'],
  ['MultiMarkdown style Bullet List', 'F8D9ACC9-DEB0-42B0-893A-C550BCB40F82'],
  ['MultiMarkdown style Numbered List', 'BBE6F1B7-F1BD-4533-93D1-7245B8CA2826'],
  ['MultiMarkdown style Emphasis', '668DF7CD-FEA9-4876-B8A8-D2B05B449EDE'],
  ['MultiMarkdown style Heading 3', '0799BE2B-7F8B-4589-9E15-8A70C5185F93'],
  ['MultiMarkdown style Note', 'A2DE0170-064B-443A-A55D-37D508DBF3BA'],
  ['MultiMarkdown style Heading 4', '674FD1B9-0E02-4EAA-904C-030949FFAEC3'],
  ['MultiMarkdown style Heading 1', 'A1E27013-DD7E-41DD-921E-0F9A560799CC'],
  ['MultiMarkdown style Heading 2', '7BA22021-0E9D-4C39-91A8-17EA93C5CB45'],
] as const;

/** What each recorded ID comes from, by the blank project's own ID. */
const BY_BLANK_ID: ReadonlyMap<string, string> = new Map(
  RECORDED.map(([of, recorded]) => [BLANK_IDS(of), recorded]),
);

/**
 * What the ID of a thing in a project of the sitting comes from.
 *
 * @param of - What the ID is for, as the build gives it.
 */
export const recordedSource = (of: string): string => BY_BLANK_ID.get(of) ?? of;
