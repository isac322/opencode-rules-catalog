import { describe, expect, test } from 'bun:test';
import { matchAny, matchGlob } from '../src/glob.js';

describe('matchGlob', () => {
  test('*.ts matches TypeScript files in one path segment', () => {
    expect(matchGlob('*.ts', 'index.ts')).toBe(true);
    expect(matchGlob('*.ts', 'src/index.ts')).toBe(false);
    expect(matchGlob('*.ts', 'index.js')).toBe(false);
  });

  test('**/*.ts matches root and nested TypeScript paths', () => {
    expect(matchGlob('**/*.ts', 'index.ts')).toBe(true);
    expect(matchGlob('**/*.ts', 'src/index.ts')).toBe(true);
    expect(matchGlob('**/*.ts', 'src/nested/index.ts')).toBe(true);
    expect(matchGlob('**/*.ts', 'src/index.js')).toBe(false);
  });

  test('src/**/*.ts matches only TypeScript paths below src', () => {
    expect(matchGlob('src/**/*.ts', 'src/a.ts')).toBe(true);
    expect(matchGlob('src/**/*.ts', 'src/a/b/c.ts')).toBe(true);
    expect(matchGlob('src/**/*.ts', 'lib/a.ts')).toBe(false);
  });

  test('?oo.ts requires one non-slash character', () => {
    expect(matchGlob('?oo.ts', 'foo.ts')).toBe(true);
    expect(matchGlob('?oo.ts', 'zoo.ts')).toBe(true);
    expect(matchGlob('?oo.ts', 'oo.ts')).toBe(false);
    expect(matchGlob('?oo.ts', 'a/oo.ts')).toBe(false);
  });

  test('[abc].ts matches simple character classes safely', () => {
    expect(matchGlob('[abc].ts', 'a.ts')).toBe(true);
    expect(matchGlob('[abc].ts', 'c.ts')).toBe(true);
    expect(matchGlob('[abc].ts', 'd.ts')).toBe(false);
    expect(matchGlob('[abc', '[abc')).toBe(true);
    expect(matchGlob('[abc', 'a')).toBe(false);
  });

  test('literal dot is escaped instead of treated as regex wildcard', () => {
    expect(matchGlob('a.b', 'axb')).toBe(false);
    expect(matchGlob('a.b', 'a.b')).toBe(true);
    expect(matchGlob('file+(1).ts', 'file+(1).ts')).toBe(true);
    expect(matchGlob('file+(1).ts', 'filex1xts')).toBe(false);
  });

  test('empty pattern returns false', () => {
    expect(matchGlob('', 'index.ts')).toBe(false);
  });

  test('empty path returns false', () => {
    expect(matchGlob('*.ts', '')).toBe(false);
    expect(matchGlob('**', '')).toBe(false);
  });
});

describe('matchAny', () => {
  test('empty pattern list returns false', () => {
    expect(matchAny([], 'index.ts')).toBe(false);
  });

  test('positive pattern list returns true when any glob matches', () => {
    expect(matchAny(['*.md', 'src/**/*.ts'], 'src/a/b/c.ts')).toBe(true);
    expect(matchAny(['*.md', 'lib/**/*.ts'], 'src/a/b/c.ts')).toBe(false);
  });
});
