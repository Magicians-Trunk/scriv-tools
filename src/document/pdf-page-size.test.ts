import { zlibSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import { pdfPageSize } from './pdf-page-size.ts';

const pdf = (...objects: string[]) =>
  new TextEncoder().encode(objects.map((object) => `1 0 obj\n<< ${object} >>\nendobj\n`).join(''));

/** A PDF whose objects are in a list, as PDF 1.5 can write them. */
function listed(objects: string[], filter: string): Uint8Array {
  const written = objects.map((object) => `<< ${object} >>`);
  const starts = written.map((_, at) => written.slice(0, at).join(' ').length + (at > 0 ? 1 : 0));
  const head = `${starts.map((start, at) => `${at + 1} ${start}`).join(' ')}\n`;
  const list = new TextEncoder().encode(`${head}${written.join(' ')}`);
  const data = filter === '' ? list : zlibSync(list);
  const dictionary = `/Type /ObjStm /N ${objects.length} /First ${head.length} ${filter}`;
  return Buffer.concat([
    Buffer.from(`%PDF-1.5\n9 0 obj\n<< ${dictionary} /Length ${data.length} >>\nstream\r\n`),
    data,
    Buffer.from('\nendstream\nendobj\n'),
  ]);
}

const PAGES = '/Type /Pages /MediaBox [0 0 612 792] /Count 1';

describe('the page size of a PDF', () => {
  it('is the box of its first page, not that of the list of its pages', () => {
    expect(pdfPageSize(pdf(PAGES, '/Type /Page /MediaBox [0 0 120 60]'))).toEqual({
      width: 120,
      height: 60,
    });
  });

  it('is the box of the list of its pages where the page has none', () => {
    expect(pdfPageSize(pdf('/Type /Page /Parent 2 0 R', PAGES))).toEqual({
      width: 612,
      height: 792,
    });
  });

  it('counts from the corner that the box starts at, in whole points', () => {
    expect(pdfPageSize(pdf('/Type/Page/MediaBox[-10 5 89.6 55]'))).toEqual({
      width: 100,
      height: 50,
    });
  });

  it('is the box of a page in a compressed list of objects', () => {
    for (const filter of ['/Filter /FlateDecode', '/Filter [/FlateDecode]', '']) {
      expect(pdfPageSize(listed([PAGES, '/Type /Page /MediaBox [0 0 120 60]'], filter))).toEqual({
        width: 120,
        height: 60,
      });
    }
  });

  it('is none where a list of objects does not read', () => {
    const list = '/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode';
    expect(pdfPageSize(pdf(`${list} >>\nstream\nno zlib\nendstream`))).toBeUndefined();
    expect(pdfPageSize(pdf(list))).toBeUndefined();
  });

  it('is none where no page gives a box', () => {
    expect(pdfPageSize(pdf('/Type /Page'))).toBeUndefined();
    expect(pdfPageSize(new Uint8Array())).toBeUndefined();
  });
});
