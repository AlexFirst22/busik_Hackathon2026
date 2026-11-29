// A file a site gives is recognised as a file, by its type, headers or name, and the same file is one file whatever
// its token; the agent's notes say it is done.
import { describe, expect, it } from 'vitest';
import { fileByHeaders, fileByName, fileKey, savedNote, unsavedNote } from '../file-capture';

describe('a file a site gives', () => {
  it('is known by its name', () => {
    expect(fileByName('https://is.stuba.sk/auth/ubytovani/zmluva.pdf')).toBe(true);
    expect(fileByName('https://mais.example.sk/download?file=Zmluva_o_ubytovani.docx')).toBe(true);
    expect(fileByName('https://mais.example.sk/ubytovanie/zmluva?id=42')).toBe(false);
  });

  it('is known by its headers', () => {
    expect(fileByHeaders('application/pdf', null)).toBe(true);
    expect(fileByHeaders('text/html; charset=utf-8', 'attachment; filename="zmluva.pdf"')).toBe(true);
    expect(fileByHeaders('text/html; charset=utf-8', null)).toBe(false);
    expect(fileByHeaders('application/xhtml+xml', null)).toBe(false);
  });

  it('is one file whatever its token', () => {
    expect(fileKey('https://mais.example.sk/print/zmluva.pdf?token=1#p2')).toBe(
      fileKey('https://mais.example.sk/print/zmluva.pdf?token=2'),
    );
  });

  it('tells the agent the step is done, or why it is not', () => {
    expect(savedNote('Zmluva o ubytovaní.pdf')).toContain('«Zmluva o ubytovaní.pdf»');
    expect(savedNote('x')).toContain('Do not open or download it again');
    expect(unsavedNote(7)).toContain('tab 7');
  });
});
