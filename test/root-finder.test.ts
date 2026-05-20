import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProjectRoot } from '../src/root-finder.js';

const tempRoots = new Set<string>();

afterEach(() => {
  for (const directory of tempRoots) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  tempRoots.clear();
});

function makeTempRoot(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'root-finder-'));
  tempRoots.add(directory);
  return directory;
}

describe('findProjectRoot', () => {
  test('finds the nearest ancestor marker', () => {
    const root = makeTempRoot();
    const nested = path.join(root, 'a', 'b', 'c');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), '{}');

    expect(findProjectRoot(nested)).toBe(root);
  });

  test('returns the original start directory when no marker exists before home or root', () => {
    const root = makeTempRoot();
    const nested = path.join(root, 'deep', 'folder');
    fs.mkdirSync(nested, { recursive: true });

    expect(findProjectRoot(nested)).toBe(path.resolve(nested));
  });

  test('returns the original relative start directory when no marker exists', () => {
    const root = makeTempRoot();
    const originalCwd = process.cwd();
    process.chdir(root);

    try {
      const relativeStartDir = path.join('nested', 'folder');
      fs.mkdirSync(relativeStartDir, { recursive: true });

      expect(findProjectRoot(relativeStartDir)).toBe(relativeStartDir);
    } finally {
      process.chdir(originalCwd);
    }
  });

  test('stops at HOME when no marker exists', () => {
    const osWithHomedir = os as typeof os & { homedir: () => string };
    const originalHomedir = osWithHomedir.homedir;
    const homeDir = makeTempRoot();
    const child = path.join(homeDir, 'child');
    fs.mkdirSync(child, { recursive: true });
    osWithHomedir.homedir = () => homeDir;

    try {
      expect(findProjectRoot(child)).toBe(path.resolve(child));
    } finally {
      osWithHomedir.homedir = originalHomedir;
    }
  });

  test('returns cached result for repeated lookups by startDir', () => {
    const root = makeTempRoot();
    const nested = path.join(root, 'deep');
    fs.mkdirSync(nested, { recursive: true });

    expect(findProjectRoot(nested)).toBe(path.resolve(nested));

    fs.writeFileSync(path.join(root, 'package.json'), '{}');

    expect(findProjectRoot(nested)).toBe(path.resolve(nested));
  });

  test('uses .git as a marker', () => {
    const root = makeTempRoot();
    const nested = path.join(root, 'src');
    fs.mkdirSync(nested, { recursive: true });
    fs.mkdirSync(path.join(root, '.git'));

    expect(findProjectRoot(nested)).toBe(root);
  });
});
