/**
 * ICU's `\X`, one grapheme cluster, as a pattern for JavaScript's `v` flag (ICU User Guide,
 * Regular Expressions, Regular Expression Metacharacters). Its rules are Unicode's extended
 * grapheme clusters (UAX #29, Grapheme Cluster Boundary Rules), in Unicode 17, as the ICU of
 * macOS has them. ICU ends the match at the first boundary after where it starts, so a rule that
 * joins two characters looks back past that start: a cluster that starts inside another matches
 * the rest of it.
 */
import { HEX_RADIX } from '../project/files.ts';
/** The characters UAX #29 calls Prepend, which join the character after them. */
const PREPEND = String.raw`\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u0D4E\u{110BD}\u{110CD}\u{111C2}\u{111C3}\u{113D1}\u{1193F}\u{11941}\u{11A84}-\u{11A89}\u{11D46}\u{11F02}`;

/** The characters that break before and after them: controls and separators, not CR LF. */
const CONTROL = String.raw`[[\p{Cc}\p{Zl}\p{Zp}\p{Cf}[\p{Cn}&&\p{Default_Ignorable_Code_Point}]]--[\p{Grapheme_Extend}\u200C\u200D${PREPEND}]]`;

/** The marks that UAX #29 counts as Spacing Marks though they are not Mc, and the Mc it does not. */
const NOT_SPACING = String.raw`\u102B\u102C\u1038\u1062-\u1064\u1067-\u106D\u1083\u1087-\u108C\u108F\u109A-\u109C\u1A61\u1A63\u1A64\uAA7B\uAA7D\u{11720}\u{11721}`;

/** What joins the character before it: Extend, ZWJ and Spacing Marks. */
const JOINS_BEFORE = String.raw`[[\p{Grapheme_Extend}\p{Emoji_Modifier}\p{Mc}\u200D\u0E33\u0EB3]--[${NOT_SPACING}]]`;

/** UAX #29's Extend, which an emoji sequence can hold before its ZWJ. */
const EXTEND = String.raw`[\p{Grapheme_Extend}\p{Emoji_Modifier}]`;

/** The viramas that join two consonants into one cluster (Indic_Conjunct_Break=Linker). */
const LINKER = String.raw`[\u094D\u09CD\u0ACD\u0B4D\u0C4D\u0D4D\u1039\u17D2\u1A60\u1B44\u1BAB\uA9C0\uAAF6\u{10A3F}\u{11133}\u{113D0}\u{1193E}\u{11A47}\u{11A99}\u{11F42}]`;

/** What may stand between a consonant and a virama, and the consonant after it. */
const LINKS = String.raw`[[\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D]--\u200C]`;

/** The consonants a virama joins (Indic_Conjunct_Break=Consonant). */
const CONSONANT = String.raw`[\u0915-\u0939\u0958-\u095F\u0978-\u097F\u0995-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09DC\u09DD\u09DF\u09F0\u09F1\u0A95-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0AF9\u0B15-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B5C\u0B5D\u0B5F\u0B71\u0C15-\u0C28\u0C2A-\u0C39\u0C58-\u0C5A\u0D15-\u0D3A\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u1780-\u17B3\u1A20-\u1A54\u1B0B\u1B0C\u1B13-\u1B33\u1B45-\u1B4C\u1B83-\u1BA0\u1BAE\u1BAF\u1BBB-\u1BBD\uA989-\uA98B\uA98F-\uA9B2\uA9E0-\uA9E4\uA9E7-\uA9EF\uA9FA-\uA9FE\uAA60-\uAA6F\uAA71-\uAA73\uAA7A\uAA7E\uAA7F\uAAE0-\uAAEA\uABC0-\uABDA\u{10A00}\u{10A10}-\u{10A13}\u{10A15}-\u{10A17}\u{10A19}-\u{10A35}\u{11103}-\u{11126}\u{11144}\u{11147}\u{11380}-\u{11389}\u{1138B}\u{1138E}\u{11390}-\u{113B5}\u{11900}-\u{11906}\u{11909}\u{1190C}-\u{11913}\u{11915}\u{11916}\u{11918}-\u{1192F}\u{11A00}\u{11A0B}-\u{11A32}\u{11A50}\u{11A5C}-\u{11A83}\u{11F04}-\u{11F10}\u{11F12}-\u{11F33}]`;

/** The first Hangul syllable, and how many syllables share each leading consonant and vowel. */
const FIRST_SYLLABLE = 0xac00;
const SYLLABLES = 11172;
const TRAILING_CONSONANTS = 28;

/** Hangul's leading consonants, vowels and trailing consonants, as jamo, and Kirat Rai's vowels. */
const L = String.raw`[\u1100-\u115F\uA960-\uA97C]`;
const V = String.raw`[\u1160-\u11A7\uD7B0-\uD7C6\u{16D63}\u{16D67}-\u{16D6A}]`;
const T = String.raw`[\u11A8-\u11FF\uD7CB-\uD7FB]`;
/** The syllables of a leading consonant and a vowel alone, which a vowel or a trailing consonant can follow. */
const LV = `[${Array.from(
  { length: SYLLABLES / TRAILING_CONSONANTS },
  (_, index) => `\\u{${(FIRST_SYLLABLE + index * TRAILING_CONSONANTS).toString(HEX_RADIX)}}`,
).join('')}]`;
/** The syllables that end in a trailing consonant, which only a trailing consonant can follow. */
const LVT = `[[\\u{ac00}-\\u{d7a3}]--${LV}]`;

const RI = String.raw`\p{Regional_Indicator}`;
const PICTOGRAPHIC = String.raw`\p{Extended_Pictographic}`;

/** A character that joins the cluster before it, by the rule that the text before it meets. */
const JOIN = [
  JOINS_BEFORE,
  `(?<=${L})[${L}${V}${LV}${LVT}]`,
  `(?<=[${V}${LV}])[${V}${T}]`,
  `(?<=[${T}${LVT}])${T}`,
  `(?<=(?<!${RI})(?:${RI}${RI})*${RI})${RI}`,
  `(?<=${PICTOGRAPHIC}${EXTEND}*\\u200D)${PICTOGRAPHIC}`,
  `(?<=${CONSONANT}${LINKS}*${LINKER}${LINKS}*)${CONSONANT}`,
].join('|');

/** One grapheme cluster: CR LF, a control alone, or what joins one other character. */
export const GRAPHEME_CLUSTER = `(?:\\r\\n|${CONTROL}|[${PREPEND}]*[^${CONTROL}](?:${JOIN})*)`;
