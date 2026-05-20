const REGEX_SPECIAL = new Set(['.', '+', '^', '$', '{', '}', '(', ')', '|']);

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/');
}

function escapeRegexLiteral(character: string): string {
  if (REGEX_SPECIAL.has(character) || character === '[' || character === ']') {
    return `\\${character}`;
  }

  return character;
}

function escapeCharacterClassLiteral(character: string): string {
  if (character === '\\' || character === ']' || character === '^' || character === '-') {
    return `\\${character}`;
  }

  return character;
}

function appendCharacterClass(pattern: string, startIndex: number): { source: string; nextIndex: number } {
  const endIndex = pattern.indexOf(']', startIndex + 1);
  if (endIndex <= startIndex + 1) {
    return { source: '\\[', nextIndex: startIndex + 1 };
  }

  let classSource = '';
  for (let index = startIndex + 1; index < endIndex; index += 1) {
    const character = pattern[index];
    if (character !== '/') {
      classSource += escapeCharacterClassLiteral(character);
    }
  }

  if (classSource.length === 0) {
    return { source: pattern.slice(startIndex, endIndex + 1).split('').map(escapeRegexLiteral).join(''), nextIndex: endIndex + 1 };
  }

  return { source: `[${classSource}]`, nextIndex: endIndex + 1 };
}

function globToRegExp(pattern: string): RegExp {
  const normalizedPattern = normalizePath(pattern);
  let source = '^';
  let index = 0;

  while (index < normalizedPattern.length) {
    const character = normalizedPattern[index];
    const nextCharacter = normalizedPattern[index + 1];

    if (character === '*' && nextCharacter === '*') {
      if (normalizedPattern[index + 2] === '/') {
        source += '(?:[^/]+/)*';
        index += 3;
      } else {
        source += '.*';
        index += 2;
      }
      continue;
    }

    if (character === '*') {
      source += '[^/]*';
      index += 1;
      continue;
    }

    if (character === '?') {
      source += '[^/]';
      index += 1;
      continue;
    }

    if (character === '[') {
      const characterClass = appendCharacterClass(normalizedPattern, index);
      source += characterClass.source;
      index = characterClass.nextIndex;
      continue;
    }

    source += escapeRegexLiteral(character);
    index += 1;
  }

  source += '$';
  return new RegExp(source);
}

export function matchGlob(pattern: string, path: string): boolean {
  const normalizedPattern = normalizePath(pattern);
  const normalizedPath = normalizePath(path);
  if (normalizedPattern.length === 0 || normalizedPath.length === 0) {
    return false;
  }

  return globToRegExp(normalizedPattern).test(normalizedPath);
}

export function matchAny(patterns: string[], path: string): boolean {
  if (patterns.length === 0) {
    return false;
  }

  return patterns.some((pattern) => matchGlob(pattern, path));
}
