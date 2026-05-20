import type { RuleMetadata } from './types.ts';

type ParsedKeyValue = {
  key: string;
  value: string;
};

type ParsedStringList = {
  values: string[];
  nextIndex: number;
};

const UTF8_BOM = 0xfeff;

export function parseFrontmatter(content: string): { metadata: RuleMetadata; body: string } {
  try {
    const normalizedContent = normalizeContent(content);

    if (!normalizedContent.startsWith('---\n')) {
      return { metadata: {}, body: content };
    }

    const lines = normalizedContent.split('\n');
    const closingIndex = findClosingFrontmatterIndex(lines);

    if (closingIndex === -1) {
      return { metadata: {}, body: content };
    }

    const metadata = parseMetadata(lines.slice(1, closingIndex));

    if (metadata === undefined) {
      return { metadata: {}, body: content };
    }

    return {
      metadata,
      body: lines.slice(closingIndex + 1).join('\n'),
    };
  } catch {
    return { metadata: {}, body: content };
  }
}

function normalizeContent(content: string): string {
  const contentWithoutBom = content.charCodeAt(0) === UTF8_BOM ? content.slice(1) : content;

  return contentWithoutBom.split('\r\n').join('\n');
}

function findClosingFrontmatterIndex(lines: string[]): number {
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === '---') {
      return index;
    }
  }

  return -1;
}

function parseMetadata(lines: string[]): RuleMetadata | undefined {
  const metadata: RuleMetadata = {};

  for (let index = 0; index < lines.length; index += 1) {
    const keyValue = parseKeyValue(lines[index]);

    if (keyValue === undefined) {
      continue;
    }

    if (keyValue.key === 'description') {
      const description = parseScalar(keyValue.value);

      if (description === null) {
        return undefined;
      }

      if (description !== undefined) {
        metadata.description = description;
      }

      continue;
    }

    if (keyValue.key === 'alwaysApply') {
      if (keyValue.value === 'true') {
        metadata.alwaysApply = true;
      } else if (keyValue.value === 'false') {
        metadata.alwaysApply = false;
      }

      continue;
    }

    if (isPathKey(keyValue.key)) {
      const parsedList = parseStringListField(keyValue.value, lines, index);

      if (parsedList === null) {
        return undefined;
      }

      if (parsedList !== undefined) {
        appendValues(metadata, 'paths', parsedList.values);
        index = parsedList.nextIndex;
      }

      continue;
    }

    if (keyValue.key === 'keywords') {
      const parsedList = parseStringListField(keyValue.value, lines, index);

      if (parsedList === null) {
        return undefined;
      }

      if (parsedList !== undefined) {
        appendValues(metadata, 'keywords', parsedList.values);
        index = parsedList.nextIndex;
      }
    }
  }

  return metadata;
}

function parseKeyValue(line: string | undefined): ParsedKeyValue | undefined {
  if (line === undefined || line.trim() === '' || isIndented(line)) {
    return undefined;
  }

  const colonIndex = line.indexOf(':');

  if (colonIndex === -1) {
    return undefined;
  }

  return {
    key: line.slice(0, colonIndex).trim(),
    value: line.slice(colonIndex + 1).trim(),
  };
}

function isPathKey(key: string): boolean {
  return key === 'paths' || key === 'globs' || key === 'applyTo';
}

function parseStringListField(
  value: string,
  lines: string[],
  currentIndex: number,
): ParsedStringList | null | undefined {
  if (value === '') {
    return parseMultilineList(lines, currentIndex);
  }

  if (value.startsWith('[') || value.endsWith(']')) {
    const inlineValues = parseInlineArray(value);

    if (inlineValues === null) {
      return null;
    }

    return inlineValues === undefined ? undefined : { values: inlineValues, nextIndex: currentIndex };
  }

  const scalarValue = parseScalar(value);

  if (scalarValue === null) {
    return null;
  }

  return scalarValue === undefined ? undefined : { values: [scalarValue], nextIndex: currentIndex };
}

function parseMultilineList(lines: string[], currentIndex: number): ParsedStringList | null | undefined {
  const values: string[] = [];
  let nextIndex = currentIndex + 1;

  while (nextIndex < lines.length) {
    const line = lines[nextIndex];

    if (line === undefined || line.trim() === '' || !isIndented(line)) {
      break;
    }

    const trimmedLine = line.trimStart();

    if (!trimmedLine.startsWith('- ')) {
      return values.length === 0 ? undefined : null;
    }

    const itemValue = parseScalar(trimmedLine.slice(2).trim());

    if (itemValue === null) {
      return null;
    }

    if (itemValue !== undefined) {
      values.push(itemValue);
    }

    nextIndex += 1;
  }

  return values.length === 0 ? undefined : { values, nextIndex: nextIndex - 1 };
}

function parseInlineArray(value: string): string[] | null | undefined {
  if (!value.startsWith('[') || !value.endsWith(']')) {
    return null;
  }

  const innerValue = value.slice(1, -1).trim();

  if (innerValue === '') {
    return [];
  }

  const parts = splitInlineArray(innerValue);

  if (parts === null) {
    return null;
  }

  const values: string[] = [];

  for (const part of parts) {
    const scalarValue = parseScalar(part.trim());

    if (scalarValue === null) {
      return null;
    }

    if (scalarValue !== undefined) {
      values.push(scalarValue);
    }
  }

  return values;
}

function splitInlineArray(value: string): string[] | null {
  const parts: string[] = [];
  let currentPart = '';
  let quote: string | undefined;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (character === undefined) {
      continue;
    }

    currentPart += character;

    if (quote !== undefined) {
      if (quote === '"' && character === '\\') {
        index += 1;
        currentPart += value[index] ?? '';
        continue;
      }

      if (quote === "'" && character === "'" && value[index + 1] === "'") {
        index += 1;
        currentPart += value[index] ?? '';
        continue;
      }

      if (character === quote) {
        quote = undefined;
      }

      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }

    if (character === ',') {
      parts.push(currentPart.slice(0, -1));
      currentPart = '';
    }
  }

  if (quote !== undefined) {
    return null;
  }

  parts.push(currentPart);

  return parts;
}

function parseScalar(value: string): string | null | undefined {
  if (value === '') {
    return '';
  }

  if (isUnsupportedYamlToken(value)) {
    return undefined;
  }

  const firstCharacter = value[0];

  if (firstCharacter !== '"' && firstCharacter !== "'") {
    return value;
  }

  if (value.length < 2 || value[value.length - 1] !== firstCharacter) {
    return null;
  }

  const innerValue = value.slice(1, -1);

  return firstCharacter === '"' ? unescapeDoubleQuotedScalar(innerValue) : innerValue.split("''").join("'");
}

function unescapeDoubleQuotedScalar(value: string): string | null {
  let unescapedValue = '';

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (character !== '\\') {
      unescapedValue += character ?? '';
      continue;
    }

    const escapedCharacter = value[index + 1];

    if (escapedCharacter === undefined) {
      return null;
    }

    if (escapedCharacter === 'n') {
      unescapedValue += '\n';
    } else if (escapedCharacter === 'r') {
      unescapedValue += '\r';
    } else if (escapedCharacter === 't') {
      unescapedValue += '\t';
    } else {
      unescapedValue += escapedCharacter;
    }

    index += 1;
  }

  return unescapedValue;
}

function isUnsupportedYamlToken(value: string): boolean {
  return value.startsWith('&') || value.startsWith('*') || value.startsWith('!');
}

function isIndented(line: string): boolean {
  return line.startsWith(' ') || line.startsWith('\t');
}

function appendValues(metadata: RuleMetadata, key: 'paths' | 'keywords', values: string[]): void {
  if (values.length === 0) {
    return;
  }

  metadata[key] = metadata[key] === undefined ? values : [...metadata[key], ...values];
}
