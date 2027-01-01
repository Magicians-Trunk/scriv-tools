/** A file that comes in with no classification, as the one item that its name or its path gives it. */
import { fileBlocks } from './file-blocks.ts';
import type { Intake } from './intake-files.ts';
import { orStop } from './markdown-tree.ts';
import type { TextBlock } from './markdown-tree.ts';
import { plainLosses } from './plain-losses.ts';
import { readMarkdown } from './read-markdown.ts';

/**
 * A file's text as the blocks of its item, with what the file loses.
 *
 * @param intake - What the files come in by.
 * @param item - The binder ID of the file's item.
 * @param relative - The file's path from the folder, which names it in each message.
 * @param text - The file's text.
 */
export async function plainItem(
  intake: Pick<Intake, 'alerts' | 'markdownStyle'>,
  item: string,
  relative: string,
  text: string,
) {
  const alerts = await intake.alerts.alertsOf(relative, text);
  const problems = [...alerts.problems];
  let blocks: TextBlock[] = [];
  orStop(
    () => {
      blocks = fileBlocks(readMarkdown(text, [], { tablesAsCompiled: true, given: alerts.blocks }));
    },
    (problem) => problems.push(`${relative}: ${problem}`),
  );
  return {
    groups: [{ item, blocks }],
    problems: [...new Set(problems)],
    left: plainLosses(text, alerts.blocks, intake.markdownStyle).map(
      (loss) => `${relative}: ${loss}`,
    ),
  };
}
