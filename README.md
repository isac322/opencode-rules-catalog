# OpenCode Rules Catalog

OpenCode Rules Catalog는 프로젝트의 `.claude/rules`와 사용자 홈 디렉터리의 `~/.claude/rules`에 정의된 규칙들을 자동으로 스캔하여, OpenCode의 Plan Agent(Sisyphus, Hephaestus 등)가 작업을 수행할 때 시스템 프롬프트에 동적으로 주입해주는 플러그인입니다.

## 개요

이 플러그인은 대규모 프로젝트에서 모든 규칙을 한꺼번에 주입할 때 발생하는 컨텍스트 낭비를 줄이기 위해 설계되었습니다. 현재 작업 중인 파일 경로, 프롬프트 키워드, 그리고 이전 턴의 컨텍스트를 분석하여 가장 관련성 높은 규칙들만 선별하여 주입합니다.

## 설치

`~/.config/opencode/opencode.jsonc` 파일의 `plugin` 섹션에 아래 경로를 추가합니다.

```jsonc
{
  "plugin": [
    // ... 기존 플러그인
    "@tarquinen/opencode-dcp@3.1.12",
    "file:///home/bhyoo/projects/typescript/opencode-rules-catalog/index.ts"
  ]
}
```

**중요**: 이 플러그인은 반드시 `@tarquinen/opencode-dcp` (DCP) 뒤에 배치되어야 합니다. DCP가 먼저 실행되어 기본 시스템 프롬프트를 구성한 후, 이 플러그인이 규칙 카탈로그와 선택된 규칙 본문을 추가로 주입하는 순서로 동작해야 합니다.

## 동작 원리

1.  **규칙 스캔**: 프로젝트 루트의 `.claude/rules`와 사용자 홈의 `~/.claude/rules` 디렉터리를 스캔합니다. `.cursor/rules`나 `.opencode/rules`는 스캔 대상에서 제외됩니다.
2.  **에이전트 필터링**: `Sisyphus`, `Hephaestus`, `Prometheus`, `Metis`, `Momus`, `Sisyphus-Junior`와 같은 Plan Agent에 대해서만 규칙을 주입합니다. `explore`, `librarian`, `oracle`, `multimodal-looker` 등 보조 에이전트는 규칙 주입 대상에서 제외됩니다.
3.  **규칙 선택**:
    *   `alwaysApply: true` 설정이 된 규칙은 항상 포함됩니다.
    *   프롬프트에 언급된 파일 경로(`@path/to/file`)나 키워드가 규칙의 `paths` 또는 `keywords`와 일치하면 선택됩니다.
    *   최근 턴에서 사용된 도구(read, write, edit 등)의 대상 파일과 관련된 규칙은 `stickyTurns` 설정만큼 유지됩니다.
4.  **프롬프트 주입**: 선택된 규칙들은 `## .claude/rules catalog` 섹션과 `## Selected rule bodies` 섹션으로 나뉘어 시스템 프롬프트 끝에 추가됩니다.

## 설정

환경 변수 또는 플러그인 디렉터리의 `opencode-rules-catalog.json` 파일을 통해 설정을 변경할 수 있습니다.

| 설정 항목 | 환경 변수 | 기본값 | 설명 |
| :--- | :--- | :--- | :--- |
| 활성화 여부 | `OPENCODE_RULES_CATALOG_ENABLED` | `true` | 플러그인 활성화 상태를 제어합니다. |
| 킬 스위치 | `OPENCODE_RULES_CATALOG_DISABLE` | (없음) | `1`로 설정 시 플러그인이 즉시 완전히 비활성화됩니다. |
| 카탈로그 예산 | `OPENCODE_RULES_CATALOG_CATALOG_BUDGET` | `4096` | 규칙 목록(카탈로그)의 최대 바이트 크기입니다. |
| 본문 예산 | `OPENCODE_RULES_CATALOG_BODY_BUDGET` | `24576` | 선택된 규칙 본문들의 총합 최대 바이트 크기입니다. |
| 규칙당 제한 | `OPENCODE_RULES_CATALOG_PER_RULE_CAP` | `8192` | 개별 규칙 본문의 최대 바이트 크기입니다. 초과 시 절단됩니다. |
| 최대 규칙 수 | `OPENCODE_RULES_CATALOG_MAX_RULES` | `12` | 한 번에 주입될 최대 규칙 개수입니다. |
| 유지 턴 수 | `OPENCODE_RULES_CATALOG_STICKY_TURNS` | `3` | 한 번 선택된 규칙이 프롬프트에 유지되는 턴 수입니다. |
| 최대 스캔 파일 | `OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED` | `500` | 규칙 디렉터리에서 스캔할 최대 파일 개수입니다. |
| 최대 스캔 깊이 | `OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH` | `5` | 규칙 디렉터리의 최대 탐색 깊이입니다. |
| 대상 에이전트 | `OPENCODE_RULES_CATALOG_PLAN_AGENTS` | `Sisyphus,Hephaestus,Prometheus,Metis,Momus,Sisyphus-Junior` | 규칙을 주입할 에이전트 목록(쉼표 구분)입니다. |
| 디버그 모드 | `OPENCODE_RULES_CATALOG_DEBUG` | `false` | `true` 설정 시 상세 로그를 기록합니다. |
| 로그 경로 | `OPENCODE_RULES_CATALOG_LOG_PATH` | `/tmp/opencode-rules-catalog.log` | 로그 파일이 저장될 경로입니다. |

## 롤백

문제가 발생하여 플러그인을 제거하거나 이전 상태로 되돌리려면 다음 단계를 따르세요.

1.  **즉시 비활성화**: 환경 변수 `OPENCODE_RULES_CATALOG_DISABLE=1`을 설정하여 플러그인 동작을 즉시 중단합니다.
2.  **설정 제거**: `~/.config/opencode/opencode.jsonc` 파일에서 플러그인 등록 라인을 삭제합니다.
3.  **디렉터리 삭제**: 플러그인 등록을 해제한 후, 필요한 경우 프로젝트 디렉터리(`/home/bhyoo/projects/typescript/opencode-rules-catalog`)를 삭제합니다.

## 문제 해결

*   **규칙이 주입되지 않음**:
    *   현재 에이전트가 Plan Agent 목록에 포함되어 있는지 확인하세요.
    *   `OPENCODE_RULES_CATALOG_DEBUG=1`로 설정하고 로그 파일을 확인하여 스캔 결과나 필터링 이유를 점검하세요.
    *   DCP 플러그인보다 뒤에 등록되었는지 확인하세요.
*   **카탈로그가 너무 큼**: `OPENCODE_RULES_CATALOG_CATALOG_BUDGET` 값을 늘리거나 불필요한 규칙 파일을 정리하세요.
*   **특정 규칙이 선택되지 않음**: 규칙의 frontmatter에 정의된 `keywords`나 `paths`가 프롬프트 내용과 일치하는지 확인하세요.
*   **로그가 기록되지 않음**: `OPENCODE_RULES_CATALOG_DEBUG`가 `true`인지, 그리고 `OPENCODE_RULES_CATALOG_LOG_PATH`에 쓰기 권한이 있는지 확인하세요.

## 알려진 제약

*   `.cursor/rules` 및 `.opencode/rules` 디렉터리는 스캔하지 않습니다. 오직 `.claude/rules`만 지원합니다.
*   규칙 본문 선택은 텍스트 매칭과 파일 경로 분석에 기반하며, 시맨틱 검색(Embedding)은 지원하지 않습니다.
*   Plan Agent가 아닌 보조 에이전트(explore 등)에는 규칙이 주입되지 않아 해당 에이전트의 독립적인 작업 시 규칙이 무시될 수 있습니다.

## 검증

플러그인의 정상 동작 여부를 확인하려면 다음 명령어를 실행합니다.

```bash
# 단위 테스트 실행
bun test

# 통합 검증 스크립트 실행 (킬 스위치 및 동작 검증 포함)
bash verify.sh
```
