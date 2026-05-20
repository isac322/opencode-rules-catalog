import type { Catalog, RuleEntry } from './types.ts';

const SUFFIX = ' …[truncated]';
const SUFFIX_BYTES = Buffer.byteLength(SUFFIX, 'utf8');

export interface EnforceBodiesInput {
  selected: { entry: RuleEntry; reason: string; score: number }[];
  perRuleCap: number;
  totalBudget: number;
}

export interface EnforceBodiesResult {
  kept: { entry: RuleEntry; reason: string; score: number; body: string; truncated: boolean }[];
  dropped: { entry: RuleEntry; score: number; reason: string }[];
}

export function truncateBody(body: string, maxBytes: number): { body: string; truncated: boolean } {
  try {
    if (maxBytes <= 0) {
      return { body: '', truncated: body.length > 0 };
    }

    if (Buffer.byteLength(body, 'utf8') <= maxBytes) {
      return { body, truncated: false };
    }

    if (maxBytes < SUFFIX_BYTES) {
      return { body: truncateUtf8ByBytes(SUFFIX, maxBytes), truncated: true };
    }

    let kept = '';
    let keptBytes = 0;

    for (const ch of body) {
      const chBytes = Buffer.byteLength(ch, 'utf8');

      if (keptBytes + chBytes + SUFFIX_BYTES > maxBytes) {
        break;
      }

      kept += ch;
      keptBytes += chBytes;
    }

    return { body: `${kept}${SUFFIX}`, truncated: true };
  } catch {
    return { body: '', truncated: true };
  }
}

export function enforceBodies(input: EnforceBodiesInput): EnforceBodiesResult {
  try {
    const kept: EnforceBodiesResult['kept'] = [];
    const dropped: EnforceBodiesResult['dropped'] = [];
    const totalBudget = Math.max(0, input.totalBudget);
    const perRuleCap = input.perRuleCap;
    let usedBytes = 0;

    for (const selection of input.selected) {
      const cappedBody = truncateBody(selection.entry.body, perRuleCap);
      const cappedBodyBytes = Buffer.byteLength(cappedBody.body, 'utf8');

      if (usedBytes + cappedBodyBytes > totalBudget) {
        if (selection.entry.metadata.alwaysApply === true) {
          const remaining = totalBudget - usedBytes;
          const budgetedBody = remaining <= 0 ? { body: '', truncated: true } : truncateBody(cappedBody.body, remaining);

          kept.push({
            entry: selection.entry,
            reason: selection.reason,
            score: selection.score,
            body: budgetedBody.body,
            truncated: true,
          });
          usedBytes += Buffer.byteLength(budgetedBody.body, 'utf8');
          continue;
        }

        dropped.push({ entry: selection.entry, score: selection.score, reason: 'totalBudget' });
        continue;
      }

      kept.push({
        entry: selection.entry,
        reason: selection.reason,
        score: selection.score,
        body: cappedBody.body,
        truncated: cappedBody.truncated,
      });
      usedBytes += cappedBodyBytes;
    }

    return { kept, dropped };
  } catch {
    return { kept: [], dropped: [] };
  }
}

export function enforceCatalog(catalog: Catalog, maxBytes: number): { lines: string[]; truncated: boolean } {
  try {
    const lines: string[] = [];
    let usedBytes = 0;

    for (const entry of catalog.entries) {
      const line = `- ${entry.id} (${entry.scope}, ${entry.bodyBytes}B): ${entry.metadata.description ?? ''}`;
      const lineBytes = Buffer.byteLength(line, 'utf8');
      const lineWithSeparatorBytes = usedBytes === 0 ? lineBytes : lineBytes + 1;

      if (usedBytes + lineWithSeparatorBytes > maxBytes) {
        return { lines, truncated: true };
      }

      lines.push(line);
      usedBytes += lineWithSeparatorBytes;
    }

    return { lines, truncated: false };
  } catch {
    return { lines: [], truncated: false };
  }
}

function truncateUtf8ByBytes(value: string, maxBytes: number): string {
  if (maxBytes <= 0) {
    return '';
  }

  let kept = '';
  let usedBytes = 0;

  for (const ch of value) {
    const chBytes = Buffer.byteLength(ch, 'utf8');

    if (usedBytes + chBytes > maxBytes) {
      break;
    }

    kept += ch;
    usedBytes += chBytes;
  }

  return kept;
}
