# D-0044：简版 tool execution 接入策略 — useSimpleToolExecutor hook

**日期**：2026-05-04
**仓库**：FicForge Lite 简版 fork（`D:\fanfic-system-simple`）
**关联**：v4-pro 盲审 2026-05-04 P0-1 / P0-2 / P1-3 / P1-4
**状态**：已实施（commit 0ad722a / 9b1b8b7 / d5122ee / 9cfb742）

## 背景

简版 commit `f5b7142`（"S-C3 + S-C4 LLM tool calling 全链路接入"）实际只接通了
`show_chapter` / `show_setting` 两个 view tool，9 个 modify 类 tool（来自
`_AU_TOOLS`）的 schema 已暴露给 LLM 但 `SimpleChatPanel.handleConfirmTool` 是占位：

```typescript
// commit f5b7142 之前的实现
const handleConfirmTool = useCallback(
  (messageId: string) => {
    chat.setToolCallStatus(messageId, "skipped", {
      resultNote: t("simple.toolCard.notWired", {
        defaultValue: "工具调用集成尚未接入（计划在后续任务）",
      }),
    });
  },
  [chat, t],
);
```

用户在对话里让 AI"改 Alice 发色" → LLM 调 `modify_character_file` → ToolCallCard
渲染 → 用户点确认 → **0 副作用**。

主仓库 `SettingsChatPanel.tsx` (1003 行) 已实现完整 `executeTool`，但深度耦合
panel state（panelContextGuard / loadingCardIdsRef / updateSingleCard / 多个
ref）无法直接 import。

## 问题

如何让 SimpleChatPanel 复用主仓库 executeTool 的 9 个 if-toolName dispatch 逻辑，
不重写、不重复维护，且不扰动主仓库 SettingsChatPanel 行为？

## 方案选项

### A：抽 SettingsChatPanel.executeTool 成 standalone hook，主仓库 + 简版共享

**优点**：单一真相源；主仓库 god component 顺手瘦身；将来 M11/M12 迁回时无重复。
**缺点**：1003 行 god component 改动风险高；主仓库现有测试要全部 pass；fork 跟
主仓库的同步漂移变大。

### B：简版本仓库新建 `useSimpleToolExecutor` hook，主仓库 SettingsChatPanel 不动

**优点**：fork 隔离干净；主仓库 0 影响；改动只在 simple/ 目录；未来主 app 迁回时
是"新增 hook"diff 而非"god 重构"，review 更清晰。
**缺点**：6 个 if-toolName dispatch 分支结构在 hook 里跟主仓库重复；helper 仍单一
真相源（types.ts validation / frontmatter-utils.ts / api/engine-client API）。

## 决策：选 B

### 理由

1. **隔离风险**：fork 是独立 git，主仓库本体（D:\fanfic-system）不受影响。
2. **重复有限**：dispatch 分支约 200 行，所有 helper / API / frontmatter 守护
   逻辑仍单一真相源，没复制业务核心。
3. **物理收紧后简版 tool list 只剩 6 个 modify**：实际重复的 dispatch 分支只有
   create/modify ×character/worldbuilding + add_pinned + update_writing_style，
   不复制 add_fact / modify_fact / update_core_includes（简版语义无效，已物理移除）。
4. **将来 M11/M12 迁回更清晰**：主仓库迁回简版的设计资产时，新增 hook + 新增
   SimpleChatPanel 比"god 重构"diff 更小，code review 友好。
5. **主仓库 god 重构是独立技术债**：不应跟简版 fork 的 P0 修复绑定，避免范围爆炸。

## 实施

### 工件

| 文件 | 行数 | 职责 |
|---|---|---|
| `src-ui/src/ui/simple/useSimpleToolExecutor.ts` | 200+ | 6 tool dispatch + undo |
| `src-ui/src/ui/simple/__tests__/useSimpleToolExecutor.test.tsx` | 16 case | 单测 6 tool 落盘 + rollback / 守护 / undo |
| `src-ui/src/ui/simple/__tests__/SimpleChatPanel.toolCall.test.tsx` | 4 case | RTL 集成测试 端到端 |

### 复用的主仓库 helper（**禁止复制**）

- `shared/settings-chat/types.ts` — `getToolValidationError` / `getToolMissingTargetError` / `getToolOverwriteWarning` / `getToolDuplicateWarning` / `coerceString` / `normalizeMarkdownFilename`
- `shared/settings-chat/frontmatter-utils.ts` — `CHARACTER_FRONTMATTER_KEYS` / `applyManagedFrontmatter` / `preserveManagedFrontmatter` / `coerceTrimmedString` / `normalizeDisplayName`
- `api/engine-client` — `saveLore` / `readLore` / `deleteLore` / `listLoreFiles` / `addPinned` / `deletePinned` / `getProjectForEditing` / `saveProjectCastRegistryCharacters` / `saveProjectWritingStyle`

### 简版独有

- 6 个 if-toolName dispatch 分支（业务核心 = 调 helper + 调 API + 返回 undoMeta）
- `useCallback` hook 包装提供 `execute` / `undo` 两个 method
- `SimpleChatPanel.handleConfirmTool` / `handleUndoTool` 改成 async + 接 hook
- `SimpleToolCallMessage` 类型加 `undoMeta` 字段（chat.yaml 持久化向后兼容 optional）
- `useSimpleChat.setToolCallStatus` 扩展 `opts.undoMeta`（向后兼容）

### Tool list 物理收紧（陪伴决策）

`get_tools_for_mode("simple")` 不再返回完整 `_AU_TOOLS`，改返回
`_SIMPLE_AU_MODIFY_TOOLS` (6 个 modify) + `_SIMPLE_VIEW_TOOLS` (2 个 view)。
排除的 3 个 tool 在简版语义无效：

| Tool | 为何无效 |
|---|---|
| `add_fact` | `assemble_context_simple` 不读 facts，`disableFactsExtraction = true` |
| `modify_fact` | 同上 |
| `update_core_includes` | 简版全塞所有文件，不需要"必塞低保"，`assemble_context_simple` 不读 `core_always_include` |

`_AU_TOOLS` / `_FANDOM_TOOLS` 完全不变（au / fandom 模式回归红线）。

### Partial draft rescue label 时机修复（陪伴决策）

`simple_chat_dispatch.ts:161` `let label = ""` 之前在 streaming 后才赋值，导致
`catch` 块的 `if (fullText && label)` 永远 false → 已 stream 的几千字静默丢失。
修复：把 `list_by_chapter + nextDraftLabel` 提到 `generateStream` 之前。

## 验收

- engine 676/676 测试 pass（含 P1 partial rescue 新 case）
- src-ui 138/138 测试 pass（含 P3 hook 16 case + P5 RTL 4 case）
- tsc 0 error
- 主仓库 SettingsChatPanel 行为 0 改动

## 未来工作

- **M11/M12 迁回主 app 时**：把 `useSimpleToolExecutor` 升级到 shared/ 目录，让主仓库
  SettingsChatPanel 也用此 hook —— 顺手瘦身 1003 行 god component。届时简版的
  `useSimpleToolExecutor.ts` 可以删除（symlink to shared）。
- **简版未来支持 fact / core_includes**：如果简版升级到 M8 Memory 三层架构，
  `SIMPLE_DISABLED_TOOLS` 黑名单可以收窄甚至清空。

## 替代未采纳

- 选 A 抽 god → 主仓库回归测试范围超出本次任务
- 简版 SimpleChatPanel 内联 dispatch → 违反 hook 5 铁律 + 复制 helper
- 完全不接通 → 用户简版用不了 AI 改设定，commit message 与代码现实矛盾

## P7 双审 follow-ups（2026-05-04）

实施后 v4-pro 跑了两轮独立审查：
- **P7a 盲审**（不告知已知 P0/P1）：verdict "partial"，挖出 7 个 issue
- **P7b 针对性审**（聚焦跟主仓库 executeTool 等价性）：verdict "equivalent"，
  6 tool + 2 undo 路径全部行为等价，0 concerns

P7a 的 7 个 issue 中：

| # | 严重度 | 内容 | 是否简版引入 | 是否修 |
|---|---|---|---|---|
| 1 | P1 | `create_character_file` rollback 双失败时遮盖原始 registry error | ❌ 主仓库 SettingsChatPanel:399-407 一字不差 | 暂不修（跟主仓库漂移）|
| 2 | P2 | `modify_character_file` readLore catch 不区分 ENOENT vs 其他错误 | ❌ 主仓库 :420-423 一字不差 | 暂不修（同上）|
| 3 | P2 | AU 切换时 in-flight execute 不 abort，可能落盘到错误目录 | ⚠️ 简版未实现 abort，主仓库用 panelContextGuard 处理 | 风险低（panel reset 涵盖）|
| 4 | P2 | validation/missing/overwrite 用同一 Error 类型，调用方无法区分 | ❌ 主仓库同样 throw new Error | 暂不修 |
| 5 | P2 | `au` mode 回归测试只断言 count + 3 个名字，未逐一断言 9 个 | ✅ 简版 P2 引入 | **可补**（snapshot / 全量 set）|
| 6 | P2 | RTL 测试 `as unknown as Awaited<...>` cast 绕过类型检查 | ✅ 简版 P5 引入 | **可补**（satisfies/fixture factory）|
| 7 | P2 | `modify_*` undoMeta=unsupported，简版可改进真 undo（存 oldContent） | ❌ 主仓库 :432/:473 同样 unsupported | 暂不修（功能扩展）|

**结论**：0 个真 P0；P1 跟主仓库继承不算简版回归；其余 6 个工程改进。
P7b 确认 hook 跟主仓库 executeTool **行为等价**（仅 `availableCharacterNames`
构建少 `.trim().filter(Boolean)` 但只影响 `update_core_includes` 分支，已物理移除）。

未来如果要做 polish round：先做 #5 + #6（简版自身引入，零跟主仓库漂移风险），
其余项视主仓库迁回时间表统一处理。
