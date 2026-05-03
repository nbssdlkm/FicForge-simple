// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — AU 默认 landing page 决策。
 *
 * Plan §三 / §六.D1 要求：进 AU 后默认显示对话面板（取代原 Writer 的"指令式生成"），
 * 不是"加 chat tab 但默认仍 writer"。所有 `onNavigate('writer', auPath)` 站点应
 * 改成 `onNavigate(getAuLandingPage(), auPath)`，让简版 fork 自动落到 'chat'。
 *
 * 主 app 完整模式（simpleAssembler=false）保持落到 'writer'，零 churn。
 */

import { SIMPLE_FEATURES } from "@ficforge/engine";

export type AuLandingPage = "chat" | "writer";

export function getAuLandingPage(): AuLandingPage {
  return SIMPLE_FEATURES.simpleAssembler ? "chat" : "writer";
}
