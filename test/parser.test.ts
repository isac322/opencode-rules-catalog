import { describe, expect, test } from 'bun:test';
import { parseFrontmatter } from '../src/parser.js';

describe('parseFrontmatter', () => {
  test('returns empty metadata and original body when no frontmatter exists', () => {
    const content = '# Rule\nBody';

    const result = parseFrontmatter(content);

    expect(result.metadata).toEqual({});
    expect(result.body).toBe(content);
  });

  test('parses quoted scalar paths into metadata.paths', () => {
    const result = parseFrontmatter('---\npaths: "*.ts"\n---\nBody');

    expect(result.metadata.paths).toEqual(['*.ts']);
    expect(result.body).toBe('Body');
  });

  test('parses inline array paths into metadata.paths', () => {
    const result = parseFrontmatter('---\npaths: ["a", "b"]\n---\nBody');

    expect(result.metadata.paths).toEqual(['a', 'b']);
  });

  test('parses multi-line list paths into metadata.paths', () => {
    const result = parseFrontmatter('---\npaths:\n  - a\n  - b\n---\nBody');

    expect(result.metadata.paths).toEqual(['a', 'b']);
  });

  test('strips BOM and normalizes CRLF before parsing frontmatter', () => {
    const result = parseFrontmatter('\ufeff---\r\npaths: ["x"]\r\n---\r\nBody');

    expect(result.metadata.paths).toEqual(['x']);
    expect(result.body).toBe('Body');
  });

  test('falls back to original content when closing frontmatter marker is missing', () => {
    const content = '---\npaths: bad\n(no closing)';

    const result = parseFrontmatter(content);

    expect(result.metadata).toEqual({});
    expect(result.body).toBe(content);
  });

  test('normalizes applyTo and globs aliases into metadata.paths', () => {
    const result = parseFrontmatter('---\napplyTo: src/**/*.ts\nglobs: ["test/**/*.ts"]\n---\nBody');

    expect(result.metadata.paths).toEqual(['src/**/*.ts', 'test/**/*.ts']);
  });

  test('parses alwaysApply false and silently ignores unknown fields', () => {
    const result = parseFrontmatter(
      '---\ndescription: "Parser rule"\nalwaysApply: false\nunknown: value\nkeywords: [parser, rules]\n---\nBody',
    );

    expect(result.metadata).toEqual({
      description: 'Parser rule',
      alwaysApply: false,
      keywords: ['parser', 'rules'],
    });
  });

  test('parses BOM CRLF inline paths with lowercase body', () => {
    const result = parseFrontmatter('\ufeff---\r\npaths: ["x"]\r\n---\r\nbody');

    expect(result.metadata.paths).toEqual(['x']);
    expect(result.body).toBe('body');
  });

  test('parses empty frontmatter as empty metadata with body', () => {
    const result = parseFrontmatter('---\n---\nbody');

    expect(result.metadata).toEqual({});
    expect(result.body).toBe('body');
  });

  test('keeps quoted frontmatter marker values inside metadata', () => {
    const result = parseFrontmatter('---\ndescription: "---"\npaths:\n  - a.md\n---\nbody');

    // Current parser only treats a line exactly equal to --- as the closing marker, so this quoted scalar parses normally.
    expect(result.metadata.description).toBe('---');
    expect(result.metadata.paths).toEqual(['a.md']);
    expect(result.body).toBe('body');
  });

  test('normalizes scalar keywords into a single-item array', () => {
    const result = parseFrontmatter('---\nkeywords: foo\n---\nbody');

    expect(result.metadata.keywords).toEqual(['foo']);
  });

  test('parses multi-line keyword arrays', () => {
    const result = parseFrontmatter('---\nkeywords:\n  - foo\n  - bar\n---\nbody');

    expect(result.metadata.keywords).toEqual(['foo', 'bar']);
  });

  test('normalizes applyTo inline array alias into metadata.paths only', () => {
    const result = parseFrontmatter('---\napplyTo: ["src/**/*.ts"]\n---\nbody');

    expect(result.metadata.paths).toEqual(['src/**/*.ts']);
    expect('applyTo' in result.metadata).toBe(false);
  });

  test('normalizes globs inline array alias into metadata.paths only', () => {
    const result = parseFrontmatter('---\nglobs: ["src/**/*.ts"]\n---\nbody');

    expect(result.metadata.paths).toEqual(['src/**/*.ts']);
    expect('globs' in result.metadata).toBe(false);
  });

  test('silently ignores unknown fields while keeping supported metadata', () => {
    const result = parseFrontmatter('---\nfoo: bar\ndescription: hi\n---\nbody');

    expect(result.metadata.description).toBe('hi');
    expect('foo' in result.metadata).toBe(false);
  });

  test('falls back to original content for broken inline array YAML', () => {
    const content = '---\npaths: [unclosed\n---\nbody';

    const result = parseFrontmatter(content);

    expect(result.metadata).toEqual({});
    expect(result.body).toBe(content);
  });

  test('parses valid frontmatter before a 50KB single-line body', () => {
    const body = 'x'.repeat(50_000);

    const result = parseFrontmatter(`---\ndescription: big\n---\n${body}`);

    expect(result.metadata.description).toBe('big');
    expect(result.body.length).toBe(50_000);
    expect(result.body).toBe(body);
  });

  test('returns empty metadata and body for an empty file', () => {
    const result = parseFrontmatter('');

    expect(result.metadata).toEqual({});
    expect(result.body).toBe('');
  });

  test('returns original markdown when no frontmatter is present', () => {
    const content = '# Heading\n\nparagraph';

    const result = parseFrontmatter(content);

    expect(result.metadata).toEqual({});
    expect(result.body).toBe(content);
  });

  test('parses frontmatter without trailing body as empty body', () => {
    const result = parseFrontmatter('---\ndescription: only\n---');

    expect(result.metadata.description).toBe('only');
    expect(result.body).toBe('');
  });

});
