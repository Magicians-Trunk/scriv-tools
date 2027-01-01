import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { bytesIn, heldCalls } from '../../test/held-calls.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { writtenOn } from '../../test/written-on.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { latin1Bytes, textBytes, utf8Text } from './files.ts';
import { openProject } from './open-project.ts';
import { openInMemory } from './project.ts';
import { nameNoMachine } from './published-device.ts';
import { scrivxFile } from './scrivx.ts';

const { dir, held } = heldFixture('basic.scriv');
const PROJECT_FILE = path.join(dir, 'basic.scrivx');
const MACHINE = "Ada Lovelace's MacBook Pro";

/** A file system in memory with the fixture on it, its project file as Scrivener wrote it on `device`. */
async function savedOn(device: string) {
  const files = held();
  const text = writtenOn(await openInMemory(dir, files), device);
  await files.writeAll([[PROJECT_FILE, textBytes(text)]]);
  return { calls: await heldCalls(files.all()), text };
}

/** A project file's text, as the model reads it. */
const read = (text: string) => scrivxFile.read(parseXml(text, scrivxFile.name)!, newUnread());

/** The text of the project file on a file system. */
const projectText = async (calls: Awaited<ReturnType<typeof heldCalls>>) =>
  utf8Text(await bytesIn(calls, PROJECT_FILE)).text;

describe('nameNoMachine', () => {
  it('has a project file saved on a machine say Mac, changing nothing else in it', async () => {
    const { calls, text } = await savedOn(MACHINE);
    expect(await nameNoMachine(dir, calls)).toBe(PROJECT_FILE);
    const named = read(await projectText(calls));
    expect(named.device).toBe('Mac');
    // The typed model, Device set aside, is the same, its modified date and ModID among it.
    expect({ ...named, device: MACHINE }).toEqual(read(text));
    // Byte for byte, the file is the one it was but for the Device attribute.
    expect(writtenOn(named, MACHINE)).toBe(text);
  });

  it('takes the project file or the .scriv folder around it', async () => {
    const { calls } = await savedOn(MACHINE);
    expect(await nameNoMachine(PROJECT_FILE, calls)).toBe(PROJECT_FILE);
    expect((await openProject(dir, calls)).device).toBe('Mac');
  });

  it('writes nothing when the project file already says Mac', async () => {
    const { calls, text } = await savedOn('Mac');
    expect(await nameNoMachine(dir, calls)).toBeUndefined();
    expect(await projectText(calls)).toBe(text);
  });

  it('refuses a project file it cannot write back as it was, writing nothing', async () => {
    const files = held();
    // Scrivener writes UTF-8: a name in Latin-1 is a byte that is not.
    const bytes = latin1Bytes(writtenOn(await openInMemory(dir, files), 'Adéle-Mac'));
    await files.writeAll([[PROJECT_FILE, bytes]]);
    const calls = await heldCalls(files.all());
    await expect(nameNoMachine(dir, calls)).rejects.toThrow('bytes that are not UTF-8');
    expect(await bytesIn(calls, PROJECT_FILE)).toEqual(bytes);
  });
});
