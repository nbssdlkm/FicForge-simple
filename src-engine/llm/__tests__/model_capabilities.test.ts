// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { describe, expect, it } from "vitest";
import { getCapabilities } from "../model_capabilities.js";

describe("getCapabilities (Layer 4 模型能力静态表)", () => {
  it("deepseek-chat → forced=true / reasoning=false", () => {
    const caps = getCapabilities("deepseek-chat");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(true);
    expect(caps.supportsReasoningContent).toBe(false);
  });

  it("deepseek-reasoner → forced=false / reasoning=true", () => {
    const caps = getCapabilities("deepseek-reasoner");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(false);
    expect(caps.supportsReasoningContent).toBe(true);
  });

  it("deepseek-v4-pro → forced=false（保守默认）", () => {
    const caps = getCapabilities("deepseek-v4-pro");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(false);
    expect(caps.supportsReasoningContent).toBe(true);
  });

  it('openai/deepseek-chat → 命中 deepseek-chat（前缀剥离）', () => {
    const caps = getCapabilities("openai/deepseek-chat");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(true);
    expect(caps.supportsReasoningContent).toBe(false);
  });

  it("siliconflow:deepseek-chat → 命中 deepseek-chat", () => {
    const caps = getCapabilities("siliconflow:deepseek-chat");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(true);
    expect(caps.supportsReasoningContent).toBe(false);
  });

  it("gpt-5-totally-unknown → 返默认（toolCalling=true / forced=false / reasoning=false）", () => {
    const caps = getCapabilities("gpt-5-totally-unknown");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(false);
    expect(caps.supportsReasoningContent).toBe(false);
  });

  it('大小写不敏感：" Deepseek-Chat " → 命中', () => {
    const caps = getCapabilities(" Deepseek-Chat ");
    expect(caps.supportsToolCalling).toBe(true);
    expect(caps.supportsForcedToolChoice).toBe(true);
    expect(caps.supportsReasoningContent).toBe(false);
  });
});
