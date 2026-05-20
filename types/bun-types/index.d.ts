declare module 'bun:test' {
  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function expect<T>(value: T): {
    toBe(expected: T): void;
    toEqual(expected: unknown): void;
    toHaveLength(expected: number): void;
    toBeLessThanOrEqual(expected: number): void;
    toThrow(): void;
    resolves: {
      toBe(expected: T): void;
      toEqual(expected: unknown): void;
    };
    not: {
      toBe(expected: T): void;
      toEqual(expected: unknown): void;
      toThrow(): void;
    };
  };
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: 'utf8' | 'utf-8'): string;
  export function readFileSync(path: string): Buffer;
  export function writeFileSync(path: string, data: string): void;
  export function writeFileSync(path: string, data: Buffer): void;
  export function appendFileSync(path: string, data: string): void;
  export function unlinkSync(path: string): void;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
  export function statSync(path: string): { size: number };
  export function mkdtempSync(prefix: string): string;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
  export function symlinkSync(target: string, path: string): void;
  export function chmodSync(path: string, mode: number): void;
}

declare module 'node:fs/promises' {
  export interface Dirent {
    name: string;
    isDirectory(): boolean;
    isFile(): boolean;
    isSymbolicLink(): boolean;
  }

  export interface Stats {
    mtimeMs: number;
    isDirectory(): boolean;
    isFile(): boolean;
  }

  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>;
  export function realpath(path: string): Promise<string>;
  export function stat(path: string): Promise<Stats>;
  export function readFile(path: string): Promise<Buffer>;
  export function readFile(path: string, encoding: 'utf8' | 'utf-8'): Promise<string>;
}

declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string;
}

declare module 'node:os' {
  export function tmpdir(): string;
  export function homedir(): string;
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function relative(from: string, to: string): string;
  export function resolve(...parts: string[]): string;
  export function dirname(path: string): string;
  export function parse(path: string): { root: string; base: string };
}

declare module 'node:crypto' {
  export function createHash(algorithm: string): {
    update(data: string): {
      digest(encoding: 'hex'): string;
    };
  };
}

declare const process: {
  env: Record<string, string | undefined>;
  pid: number;
  cwd(): string;
  chdir(directory: string): void;
};

declare function setTimeout(handler: (...args: never[]) => void, timeout: number): number;
declare function clearTimeout(timeoutId: number): void;

interface Buffer extends Uint8Array {
  subarray(start?: number, end?: number): Buffer;
}

declare const Buffer: {
  byteLength(input: string, encoding?: string): number;
  from(input: string, encoding?: string): Buffer;
  from(input: ArrayLike<number>): Buffer;
};
