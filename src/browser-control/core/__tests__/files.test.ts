import { describe, expect, it } from 'vitest';
import { fileName, isFileResponse } from '../files';

describe('files a page receives', () => {
  it('tells a file from a page by its headers', () => {
    expect(isFileResponse('application/pdf', null)).toBe(true);
    expect(isFileResponse('text/html', 'attachment; filename="zmluva.pdf"')).toBe(true);
    expect(isFileResponse('text/html; charset=utf-8', null)).toBe(false);
    expect(isFileResponse('application/xhtml+xml', null)).toBe(false);
    expect(isFileResponse('application/json', null)).toBe(false);
  });

  it('names the file as the server does, else by its address, with the type’s extension', () => {
    expect(
      fileName("attachment; filename*=UTF-8''Zmluva%20o%20ubytovan%C3%AD.pdf", 'https://x/r', 'application/pdf'),
    ).toBe('Zmluva o ubytovaní.pdf');
    expect(fileName('inline; filename="report8204.PDF"', 'https://x/r', 'application/pdf')).toBe('report8204.PDF');
    expect(fileName(null, 'https://student.tuke.sk/student/report.htm', 'application/pdf')).toBe('report.pdf');
    expect(fileName(null, 'https://x/a/..%2F..%2Fevil', null)).not.toMatch(/[\\/]/);
    expect(fileName(null, 'https://x/', null)).toBe('file');
  });
});
