#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_ROOT"

EVIDENCE_FILE="$PROJECT_ROOT/.sisyphus/evidence/task-24-verify.txt"
command mkdir -p "$(dirname "$EVIDENCE_FILE")"
: > "$EVIDENCE_FILE"
exec > >(command tee -a "$EVIDENCE_FILE") 2>&1

cleanup_tmp() {
  command rm -rf /tmp/crc-fixture-* /tmp/opencode-rules-catalog.log
}

trap cleanup_tmp EXIT
cleanup_tmp

FIXTURE_ROOT="$(command mktemp -d /tmp/crc-fixture-XXXXXX)"
FIXTURE_PROJECT="$FIXTURE_ROOT/project"
FIXTURE_HOME="$FIXTURE_ROOT/home"
EMPTY_PROJECT="$FIXTURE_ROOT/empty-project"

command mkdir -p \
  "$FIXTURE_PROJECT/.claude/rules/api" \
  "$FIXTURE_PROJECT/src/api" \
  "$FIXTURE_HOME/.claude/rules" \
  "$EMPTY_PROJECT/.claude/rules"

command printf '{"name":"crc-fixture","type":"module"}\n' > "$FIXTURE_PROJECT/package.json"
command printf '{"name":"crc-empty-fixture","type":"module"}\n' > "$EMPTY_PROJECT/package.json"
command printf 'export const value = 1\n' > "$FIXTURE_PROJECT/src/api/db.ts"
command printf 'export const auth = true\n' > "$FIXTURE_PROJECT/src/api/auth.ts"

command cat > "$FIXTURE_PROJECT/.claude/rules/always.md" <<'EOF_RULE'
---
description: Always selected integration rule
alwaysApply: true
---
ALWAYS_APPLY_SENTINEL_BODY
EOF_RULE

command cat > "$FIXTURE_PROJECT/.claude/rules/api/db.md" <<'EOF_RULE'
---
description: Database path integration rule
paths:
  - src/api/**/*.ts
---
DB_PATH_SENTINEL_BODY
EOF_RULE

command cat > "$FIXTURE_PROJECT/.claude/rules/api/auth.md" <<'EOF_RULE'
---
description: Authentication keyword integration rule
keywords:
  - authjwt
  - login
---
AUTH_KEYWORD_SENTINEL_BODY
EOF_RULE

command cat > "$FIXTURE_PROJECT/.claude/rules/budget.md" <<'EOF_RULE'
---
description: Budget cap integration rule
keywords:
  - budgetcap
---
BUDGET_RULE_START AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA BUDGET_RULE_END
EOF_RULE

command cat > "$FIXTURE_PROJECT/.claude/rules/broken.md" <<'EOF_RULE'
---
description: "unterminated
keywords: [broken
---
BROKEN_FRONTMATTER_SENTINEL_BODY
EOF_RULE

opencode --version >/dev/null
command printf 'opencode --version smoke passed\n'
bun test

HOME="$FIXTURE_HOME" \
CRC_FIXTURE_ROOT="$FIXTURE_ROOT" \
OPENCODE_RULES_CATALOG_ENABLED=1 \
OPENCODE_RULES_CATALOG_DEBUG=1 \
OPENCODE_RULES_CATALOG_LOG_PATH=/tmp/opencode-rules-catalog.log \
OPENCODE_RULES_CATALOG_CATALOG_BUDGET=4096 \
OPENCODE_RULES_CATALOG_BODY_BUDGET=24576 \
OPENCODE_RULES_CATALOG_PER_RULE_CAP=8192 \
OPENCODE_RULES_CATALOG_MAX_RULES=12 \
OPENCODE_RULES_CATALOG_STICKY_TURNS=3 \
OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED=500 \
OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH=5 \
bun -e '
const fs = await import("node:fs");
const path = await import("node:path");
const pluginModule = await import("./index.ts");
const types = await import("./src/types.ts");

const createPlugin = pluginModule.default;
const { SENTINEL_BEGIN, SENTINEL_END } = types;
const fixtureRoot = process.env.CRC_FIXTURE_ROOT;
if (fixtureRoot === undefined) {
  throw new Error("CRC_FIXTURE_ROOT is required");
}
const projectDir = path.join(fixtureRoot, "project");
const emptyProjectDir = path.join(fixtureRoot, "empty-project");
const logPath = "/tmp/opencode-rules-catalog.log";
let passed = 0;
let generatedSessionCounter = 0;
const total = 10;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function resetEnv() {
  delete process.env.OPENCODE_RULES_CATALOG_DISABLE;
  process.env.OPENCODE_RULES_CATALOG_ENABLED = "1";
  process.env.OPENCODE_RULES_CATALOG_DEBUG = "1";
  process.env.OPENCODE_RULES_CATALOG_LOG_PATH = logPath;
  process.env.OPENCODE_RULES_CATALOG_CATALOG_BUDGET = "4096";
  process.env.OPENCODE_RULES_CATALOG_BODY_BUDGET = "24576";
  process.env.OPENCODE_RULES_CATALOG_PER_RULE_CAP = "8192";
  process.env.OPENCODE_RULES_CATALOG_MAX_RULES = "12";
  process.env.OPENCODE_RULES_CATALOG_STICKY_TURNS = "3";
  process.env.OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED = "500";
  process.env.OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH = "5";
}

function countBeginSentinels(system) {
  return system.reduce((count, entry) => count + entry.split(SENTINEL_BEGIN).length - 1, 0);
}

function sentinelBlock(system) {
  const block = system.find((entry) => entry.includes(SENTINEL_BEGIN));
  assert(block !== undefined, "sentinel block missing");
  assert(block.includes(SENTINEL_END), "sentinel end missing");
  return block;
}

function sectionBody(block, id) {
  const marker = `### ${id} (project)\n`;
  const start = block.indexOf(marker);
  assert(start !== -1, `${id} section missing`);
  let body = block.slice(start + marker.length);
  const nextSection = body.indexOf("\n\n### ");
  if (nextSection !== -1) {
    body = body.slice(0, nextSection);
  }
  const endMarker = body.indexOf(`\n${SENTINEL_END}`);
  if (endMarker !== -1) {
    body = body.slice(0, endMarker);
  }
  return body;
}

async function loadHooks(directory) {
  process.chdir(directory);
  const hooks = await createPlugin({ client: null, app: null, $: null, directory });
  return hooks;
}

async function loadEnabledHooks(directory = projectDir) {
  resetEnv();
  const hooks = await loadHooks(directory);
  assert(typeof hooks["chat.params"] === "function", "chat.params hook missing");
  assert(typeof hooks["experimental.chat.system.transform"] === "function", "transform hook missing");
  assert(typeof hooks["tool.execute.before"] === "function", "tool hook missing");
  return hooks;
}

async function transformedOutput(prompt, system = ["base system"], directory = projectDir) {
  const hooks = await loadEnabledHooks(directory);
  generatedSessionCounter += 1;
  const sessionID = `session-generated-${generatedSessionCounter}`;
  await hooks["chat.params"]({ sessionID, agent: "Sisyphus", message: { text: prompt } }, {});
  const output = { system: [...system] };
  await hooks["experimental.chat.system.transform"]({ sessionID, model: null }, output);
  return output;
}

async function check(number, name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS AC-${number}: ${name}`);
  } catch (error) {
    console.log(`FAIL AC-${number}: ${name}`);
    console.log(error instanceof Error && error.stack ? error.stack : String(error));
  }
}

await check(1, "entry import exposes flat hooks and injects sentinel", async () => {
  const output = await transformedOutput("import smoke for integration");
  const block = sentinelBlock(output.system);
  assert(block.includes("## .claude/rules catalog"), "catalog header missing");
  assert(countBeginSentinels(output.system) === 1, "expected one sentinel");
});

await check(2, "alwaysApply selected body appears", async () => {
  const output = await transformedOutput("ordinary prompt");
  const block = sentinelBlock(output.system);
  assert(block.includes("ALWAYS_APPLY_SENTINEL_BODY"), "always body missing");
});

await check(3, "path match selects database rule", async () => {
  const output = await transformedOutput("please review @src/api/db.ts before editing");
  const block = sentinelBlock(output.system);
  assert(block.includes("DB_PATH_SENTINEL_BODY"), "db path body missing");
  assert(block.includes("project:api/db.md"), "db catalog id missing");
});

await check(4, "keyword match selects auth rule", async () => {
  const output = await transformedOutput("authjwt login flow needs review");
  const block = sentinelBlock(output.system);
  assert(block.includes("AUTH_KEYWORD_SENTINEL_BODY"), "auth keyword body missing");
});

await check(5, "budget caps are enforced by bytes", async () => {
  resetEnv();
  process.env.OPENCODE_RULES_CATALOG_PER_RULE_CAP = "96";
  process.env.OPENCODE_RULES_CATALOG_BODY_BUDGET = "200";
  const hooks = await loadHooks(projectDir);
  const sessionID = "session-budget";
  await hooks["chat.params"]({ sessionID, agent: "Sisyphus", message: { text: "budgetcap" } }, {});
  const output = { system: [] };
  await hooks["experimental.chat.system.transform"]({ sessionID, model: null }, output);
  const block = sentinelBlock(output.system);
  const budgetBody = sectionBody(block, "project:budget.md");
  assert(Buffer.byteLength(budgetBody, "utf8") <= 96, "budget body exceeded per-rule byte cap");
  assert(budgetBody.includes("[truncated]"), "budget body was not marked truncated");
  assert(!budgetBody.includes("BUDGET_RULE_END"), "uncapped tail leaked into output");
});

await check(6, "empty rule directory remains safe", async () => {
  const hooks = await loadEnabledHooks(emptyProjectDir);
  const output = { system: [] };
  await hooks["experimental.chat.system.transform"]({ sessionID: undefined, model: null }, output);
  const block = sentinelBlock(output.system);
  assert(output.system.length === 1, "empty catalog should inject one sentinel block");
  assert(block.includes("## .claude/rules catalog"), "empty catalog header missing");
  assert(!block.includes("## Selected rule bodies"), "catalog-only run should not include selected body header");
});

await check(7, "disable env returns empty hooks and keeps log unchanged", async () => {
  fs.writeFileSync(logPath, "baseline log\n");
  process.env.OPENCODE_RULES_CATALOG_DISABLE = "1";
  process.env.OPENCODE_RULES_CATALOG_DEBUG = "1";
  process.env.OPENCODE_RULES_CATALOG_LOG_PATH = logPath;
  const hooks = await loadHooks(projectDir);
  assert(Object.keys(hooks).length === 0, "disabled plugin returned hooks");
  assert(fs.readFileSync(logPath, "utf8") === "baseline log\n", "disabled plugin mutated log");
  resetEnv();
});

await check(8, "repeated transform keeps one begin sentinel", async () => {
  const hooks = await loadEnabledHooks(projectDir);
  const sessionID = "session-idempotency";
  await hooks["chat.params"]({ sessionID, agent: "Sisyphus", message: { text: "authjwt" } }, {});
  const output = { system: ["operator system"] };
  await hooks["experimental.chat.system.transform"]({ sessionID, model: null }, output);
  await hooks["experimental.chat.system.transform"]({ sessionID, model: null }, output);
  assert(countBeginSentinels(output.system) === 1, "begin sentinel count was not one");
});

await check(9, "broken frontmatter is isolated", async () => {
  const output = await transformedOutput("broken frontmatter isolation");
  const block = sentinelBlock(output.system);
  assert(block.includes("project:broken.md"), "broken file missing from catalog");
  assert(block.includes("ALWAYS_APPLY_SENTINEL_BODY"), "valid rule missing after broken file scan");
});

await check(10, "DCP-like system entries stay before sentinel", async () => {
  const hooks = await loadEnabledHooks(projectDir);
  const sessionID = "session-dcp";
  await hooks["chat.params"]({ sessionID, agent: "Sisyphus", message: { text: "authjwt" } }, {});
  const output = { system: ["operator system", "<!-- dcp BEGIN -->preserve me<!-- dcp END -->"] };
  await hooks["experimental.chat.system.transform"]({ sessionID, model: null }, output);
  const block = sentinelBlock(output.system);
  assert(output.system[0] === "operator system", "operator prefix was not preserved");
  assert(output.system[1] === "<!-- dcp BEGIN -->preserve me<!-- dcp END -->", "DCP block was not preserved");
  assert(output.system.indexOf(block) === 2, "sentinel did not follow preserved entries");
});

if (passed === total) {
  console.log(`PASS: ${passed}/${total}`);
} else {
  throw new Error(`FAIL: ${passed}/${total}`);
}
'
