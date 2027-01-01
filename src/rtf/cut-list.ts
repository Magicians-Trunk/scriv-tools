import { readCutDocument } from './rich-text-reader.ts';
import type { CutDocument } from './rich-text-reader.ts';

/**
 * RTF texts read last, each with its cuts, by its text. None ever changes once read. What one
 * save writes is what it read to check that, and is the source of the save after it. So each
 * save of a text that changes reads its RTF once, and each save of one that does not reads it not
 * at all.
 */
export class CutList {
  private readonly texts = new Map<string, CutDocument | undefined>();
  private readonly kept: number;

  /** @param kept - How many texts it keeps: the first read of them goes when one more is. */
  constructor(kept: number) {
    this.kept = kept;
  }

  /** The text read with its cuts, if the rewrite keeps it. The rewrite never reads it. */
  held(source: string): CutDocument | undefined {
    return this.texts.get(source);
  }

  /** The text read with its cuts, as kept from the last read. */
  of(source: string): CutDocument | undefined {
    if (this.texts.has(source)) {
      return this.texts.get(source);
    }
    const cut = readCutDocument(source);
    this.texts.set(source, cut);
    if (this.texts.size > this.kept) {
      this.texts.delete(this.texts.keys().next().value!);
    }
    return cut;
  }
}
