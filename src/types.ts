export interface RuleMetadata {
  description?: string;
  paths?: string[];
  alwaysApply?: boolean;
  keywords?: string[];
}

export interface RuleEntry {
  scope: 'project' | 'user';
  filePath: string;
  realPath: string;
  relPath: string;
  namespace: string;
  id: string;
  metadata: RuleMetadata;
  body: string;
  bodyBytes: number;
  contentHash: string;
  mtimeMs: number;
}

export interface Catalog {
  entries: RuleEntry[];
}

export interface Config {
  enabled: boolean;
  catalogByteBudget: number;
  bodyByteBudget: number;
  perRuleByteCap: number;
  maxSelectedRules: number;
  stickyTurns: number;
  maxFilesScanned: number;
  maxScanDepth: number;
  planAgents: string[];
  debug: boolean;
  logPath: string;
}

export interface SessionState {
  sessionID: string;
  agent?: string;
  stickyRuleIds: Map<string, number>;
  lastTurn: number;
  lastInjectedSentinel?: string;
}

export const SENTINEL_BEGIN = '<!-- opencode-rules-catalog v1 BEGIN -->';
export const SENTINEL_END = '<!-- opencode-rules-catalog v1 END -->';
