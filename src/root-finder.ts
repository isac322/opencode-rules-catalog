import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const MARKERS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', '.venv'] as const;
const cache = new Map<string, string>();

function hasMarker(directory: string): boolean {
  for (const marker of MARKERS) {
    if (fs.existsSync(path.join(directory, marker))) {
      return true;
    }
  }

  return false;
}

export function findProjectRoot(startDir: string): string {
  const cached = cache.get(startDir);
  if (cached !== undefined) {
    return cached;
  }

  const resolvedStartDir = path.resolve(startDir);

  const homeDir = path.resolve(os.homedir());
  let currentDir = resolvedStartDir;

  while (true) {
    if (hasMarker(currentDir)) {
      cache.set(startDir, currentDir);
      return currentDir;
    }

    if (currentDir === homeDir || currentDir === path.parse(currentDir).root) {
      cache.set(startDir, startDir);
      return startDir;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      cache.set(startDir, startDir);
      return startDir;
    }

    currentDir = parentDir;
  }
}
