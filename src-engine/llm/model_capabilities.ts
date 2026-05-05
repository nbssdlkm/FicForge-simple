// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * 模型能力静态表 —— FicForge agent harness Layer 4。
 *
 * 解决 BUG: 之前 hardcode tool_choice="auto"（commit 7dc151b 真机修复），未来加
 * 新模型若要启用 forced tool_choice 路径，必须先在这查能力。
 *
 * 静态表为主；运行时探测留扩展点（dispatch catch forced_tool_choice_unsupported
 * 错误码后可写入 cache，下次同模型直接用 auto fallback —— 留待后续 PR 实现）。
 */

export interface ModelCapabilities {
  supportsToolCalling: boolean;
  supportsForcedToolChoice: boolean;
  supportsReasoningContent: boolean;
}

const KNOWN_MODELS: Record<string, ModelCapabilities> = {
  "deepseek-chat": {
    supportsToolCalling: true,
    supportsForcedToolChoice: true,
    supportsReasoningContent: false,
  },
  "deepseek-reasoner": {
    // commit 7dc151b 真机确证：reasoner API 拒收非 "auto" 的 tool_choice
    supportsToolCalling: true,
    supportsForcedToolChoice: false,
    supportsReasoningContent: true,
  },
  "deepseek-v4-pro": {
    // TODO 真机确认；保守默认 forced=false
    supportsToolCalling: true,
    supportsForcedToolChoice: false,
    supportsReasoningContent: true,
  },
  "deepseek-v4-flash": {
    // TODO 真机确认；保守默认
    supportsToolCalling: true,
    supportsForcedToolChoice: false,
    supportsReasoningContent: false,
  },
};

const DEFAULT_CAPABILITIES: ModelCapabilities = {
  supportsToolCalling: true,
  supportsForcedToolChoice: false,
  supportsReasoningContent: false,
};

/**
 * 查模型能力。modelName 形如 "deepseek-chat" 或 "openai/deepseek-chat"（一些
 * 中转站会带 provider 前缀），用 endsWith 兼容前缀。未知模型返保守默认。
 */
export function getCapabilities(modelName: string): ModelCapabilities {
  const lower = modelName.toLowerCase().trim();
  // 完整匹配优先
  if (KNOWN_MODELS[lower]) return KNOWN_MODELS[lower];
  // 后缀匹配（处理 "openai/deepseek-chat" / "siliconflow/deepseek-chat" 等中转）
  for (const [name, caps] of Object.entries(KNOWN_MODELS)) {
    if (lower.endsWith("/" + name) || lower.endsWith(":" + name)) return caps;
  }
  return DEFAULT_CAPABILITIES;
}
