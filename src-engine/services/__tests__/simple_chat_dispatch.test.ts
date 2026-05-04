// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * dispatch_simple_chat 测试 — 验证流式 + tools 分流。
 * Mock LLM provider 给两种 finish_reason，确认事件序列正确。
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("../../config/simple_features.js", () => ({
  SIMPLE_FEATURES: {
    simpleAssembler: true,
    disableRAG: true,
    disableFactsExtraction: true,
    disableChapterSummary: true,
  },
}));

import {
  dispatch_simple_chat,
  SIMPLE_TOOL_SHOW_CHAPTER,
  SIMPLE_TOOL_SHOW_SETTING,
  type SimpleChatEvent,
} from "../simple_chat_dispatch.js";
import { createProject, createLLMConfig } from "../../domain/project.js";
import { createState } from "../../domain/state.js";
import { createSettings } from "../../domain/settings.js";
import { LLMMode } from "../../domain/enums.js";
import { FileChapterRepository } from "../../repositories/implementations/file_chapter.js";
import { FileDraftRepository } from "../../repositories/implementations/file_draft.js";
import { MockAdapter } from "../../repositories/__tests__/mock_adapter.js";
import type { LLMProvider, LLMResponse, LLMChunk } from "../../llm/provider.js";

function makeStreamProvider(chunks: LLMChunk[]): LLMProvider {
  return {
    async generate(): Promise<LLMResponse> {
      return { content: "", model: "mock", input_tokens: 0, output_tokens: 0, finish_reason: "stop" };
    },
    async *generateStream(): AsyncIterable<LLMChunk> {
      for (const c of chunks) yield c;
    },
  };
}

function makeBaseParams(adapter: MockAdapter, providerOverride: LLMProvider, userInput: string) {
  return {
    au_id: "au_test",
    chapter_num: 1,
    user_input: userInput,
    session_llm: null,
    session_params: null,
    project: createProject({
      project_id: "p", au_id: "au_test",
      llm: createLLMConfig({ mode: LLMMode.API, model: "test", api_base: "x", api_key: "k" }),
    }),
    state: createState({ au_id: "au_test", current_chapter: 1 }),
    settings: createSettings(),
    chapter_repo: new FileChapterRepository(adapter),
    draft_repo: new FileDraftRepository(adapter),
    adapter,
    _provider_override: providerOverride,
  };
}

async function collect(gen: AsyncGenerator<SimpleChatEvent>): Promise<SimpleChatEvent[]> {
  const events: SimpleChatEvent[] = [];
  for await (const ev of gen) events.push(ev);
  return events;
}

describe("dispatch_simple_chat", () => {
  it("text 路径：finish='stop' → token chunks + done_text + draft 落盘", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      { delta: "Hello", is_final: false, input_tokens: 10, output_tokens: null, finish_reason: null },
      { delta: " world", is_final: false, input_tokens: null, output_tokens: null, finish_reason: null },
      { delta: "!", is_final: true, input_tokens: null, output_tokens: 3, finish_reason: "stop" },
    ]);

    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "写第一章")));

    const tokenEvents = events.filter((e) => e.type === "token");
    expect(tokenEvents.map((e) => e.data)).toEqual(["Hello", " world", "!"]);
    const done = events.find((e) => e.type === "done_text");
    expect(done).toBeDefined();
    if (done && done.type === "done_text") {
      expect(done.data.full_text).toBe("Hello world!");
      expect(done.data.draft_label).toBe("A");
      expect(done.data.chapter_num).toBe(1);
      expect(done.data.generated_with.output_tokens).toBe(3);
    }
    // draft 落盘
    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].variant).toBe("A");
    expect(drafts[0].content.trimEnd()).toBe("Hello world!");
  });

  it("tool 路径：finish='tool_calls' → tool_call events + done_tools，不写 draft", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      {
        delta: "",
        tool_call_deltas: [{
          index: 0, id: "call_1", type: "function",
          function: { name: SIMPLE_TOOL_SHOW_CHAPTER, arguments: "" },
        }],
        is_final: false, input_tokens: 50, output_tokens: null, finish_reason: null,
      },
      {
        delta: "",
        tool_call_deltas: [{ index: 0, function: { arguments: '{"chapter' } }],
        is_final: false, input_tokens: null, output_tokens: null, finish_reason: null,
      },
      {
        delta: "",
        tool_call_deltas: [{ index: 0, function: { arguments: '_num":3}' } }],
        is_final: false, input_tokens: null, output_tokens: null, finish_reason: null,
      },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 12, finish_reason: "tool_calls" },
    ]);

    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "看第 3 章")));

    expect(events.find((e) => e.type === "done_text")).toBeUndefined();
    const doneTools = events.find((e) => e.type === "done_tools");
    expect(doneTools).toBeDefined();
    if (doneTools && doneTools.type === "done_tools") {
      expect(doneTools.data.tool_calls).toHaveLength(1);
      expect(doneTools.data.tool_calls[0].function.name).toBe(SIMPLE_TOOL_SHOW_CHAPTER);
      expect(doneTools.data.tool_calls[0].function.arguments).toBe('{"chapter_num":3}');
    }

    const toolCallEvents = events.filter((e) => e.type === "tool_call");
    expect(toolCallEvents).toHaveLength(1);

    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(0);
  });

  it("多个 tool calls 按 index 拼装", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      {
        delta: "",
        tool_call_deltas: [
          { index: 0, id: "c0", type: "function", function: { name: SIMPLE_TOOL_SHOW_CHAPTER, arguments: '{"chapter_num":1}' } },
          { index: 1, id: "c1", type: "function", function: { name: SIMPLE_TOOL_SHOW_SETTING, arguments: '{"file_path":"characters/Alice.md"}' } },
        ],
        is_final: false, input_tokens: 0, output_tokens: null, finish_reason: null,
      },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 0, finish_reason: "tool_calls" },
    ]);

    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "看第 1 章 + 看 Alice")));
    const doneTools = events.find((e) => e.type === "done_tools");
    expect(doneTools).toBeDefined();
    if (doneTools && doneTools.type === "done_tools") {
      expect(doneTools.data.tool_calls).toHaveLength(2);
      expect(doneTools.data.tool_calls[0].function.name).toBe(SIMPLE_TOOL_SHOW_CHAPTER);
      expect(doneTools.data.tool_calls[1].function.name).toBe(SIMPLE_TOOL_SHOW_SETTING);
    }
  });

  it("provider 抛非 abort 错误 → DISPATCH_FAILURE", async () => {
    const adapter = new MockAdapter();
    const provider: LLMProvider = {
      async generate(): Promise<LLMResponse> { throw new Error("net"); },
      async *generateStream(): AsyncIterable<LLMChunk> {
        throw new Error("upstream broke");
      },
    };
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "写")));
    const err = events.find((e) => e.type === "error");
    expect(err).toBeDefined();
    if (err && err.type === "error") {
      expect(err.data.error_code).toBe("DISPATCH_FAILURE");
      expect(err.data.message).toBe("upstream broke");
    }
  });

  it("name 跨 chunk 重发不重复（applyToolDelta 用 = 而非 += 防御非标实现）", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      {
        delta: "",
        tool_call_deltas: [{ index: 0, id: "x", type: "function", function: { name: "show_chapter", arguments: "" } }],
        is_final: false, input_tokens: 0, output_tokens: null, finish_reason: null,
      },
      // 非标实现把 name 在第二片再发一次（不应该拼成 "show_chaptershow_chapter"）
      {
        delta: "",
        tool_call_deltas: [{ index: 0, function: { name: "show_chapter", arguments: '{"chapter_num":2}' } }],
        is_final: false, input_tokens: null, output_tokens: null, finish_reason: null,
      },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 0, finish_reason: "tool_calls" },
    ]);
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "看")));
    const doneTools = events.find((e) => e.type === "done_tools");
    expect(doneTools).toBeDefined();
    if (doneTools && doneTools.type === "done_tools") {
      expect(doneTools.data.tool_calls[0].function.name).toBe("show_chapter");
    }
  });

  it("partial rescue：mid-stream throw 时已累积的 fullText 真落盘为 partial draft（v4 盲审 2026-05-04 P0-2）", async () => {
    const adapter = new MockAdapter();
    // provider 先 yield 两段 text 然后抛错（典型网络中断 / 超时场景）
    const provider: LLMProvider = {
      async generate(): Promise<LLMResponse> {
        return { content: "", model: "mock", input_tokens: 0, output_tokens: 0, finish_reason: "stop" };
      },
      async *generateStream(): AsyncIterable<LLMChunk> {
        yield { delta: "夜色低垂，", is_final: false, input_tokens: 100, output_tokens: null, finish_reason: null };
        yield { delta: "酒馆里灯火通明", is_final: false, input_tokens: null, output_tokens: null, finish_reason: null };
        throw new Error("upstream connection closed");
      },
    };

    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "写第一章 主角进酒馆")));

    // partial_draft_label 必须在 error event 里非 null
    const err = events.find((e) => e.type === "error");
    expect(err).toBeDefined();
    if (err && err.type === "error") {
      expect(err.data.error_code).toBe("DISPATCH_FAILURE");
      expect(err.data.partial_draft_label).toBe("A");
    }

    // partial draft 必须真落盘（之前 label="" bug 时这条永远 0 个）
    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].variant).toBe("A");
    expect(drafts[0].content).toContain("夜色低垂");
    expect(drafts[0].content).toContain("酒馆里灯火通明");
  });

  it("双 emit：finish='stop' + fullText + tools 共存 → done_text 与 done_tools 都 emit（v4 盲审 P0-1）", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      { delta: "Hello", is_final: false, input_tokens: 0, output_tokens: null, finish_reason: null },
      {
        delta: "",
        tool_call_deltas: [{ index: 0, id: "x", type: "function", function: { name: "show_chapter", arguments: '{"chapter_num":1}' } }],
        is_final: false, input_tokens: null, output_tokens: null, finish_reason: null,
      },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 1, finish_reason: "stop" },
    ]);
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "x")));

    // 双路径都触发
    const doneText = events.find((e) => e.type === "done_text");
    const doneTools = events.find((e) => e.type === "done_tools");
    expect(doneText).toBeDefined();
    expect(doneTools).toBeDefined();

    if (doneText && doneText.type === "done_text") {
      expect(doneText.data.full_text).toBe("Hello");
      expect(doneText.data.draft_label).toBe("A");
    }
    if (doneTools && doneTools.type === "done_tools") {
      expect(doneTools.data.tool_calls).toHaveLength(1);
      expect(doneTools.data.tool_calls[0].function.name).toBe("show_chapter");
    }

    // 事件顺序：done_text 先于 tool_call / done_tools（dispatch 实现保证）
    const idxDoneText = events.findIndex((e) => e.type === "done_text");
    const idxDoneTools = events.findIndex((e) => e.type === "done_tools");
    expect(idxDoneText).toBeLessThan(idxDoneTools);

    // draft 真落盘
    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].content.trimEnd()).toBe("Hello");
  });

  it("协议异常 DECLARED_TOOLS_BUT_EMPTY：finish='tool_calls' 但 toolBuffers 空 → emit error，不落 draft（v4 二次盲审）", async () => {
    const adapter = new MockAdapter();
    // LLM 声明 tool_calls 但未产出任何 tool call delta（罕见 provider bug）
    const provider = makeStreamProvider([
      { delta: "", is_final: false, input_tokens: 50, output_tokens: null, finish_reason: null },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 0, finish_reason: "tool_calls" },
    ]);
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "x")));

    expect(events.find((e) => e.type === "done_text")).toBeUndefined();
    expect(events.find((e) => e.type === "done_tools")).toBeUndefined();
    const err = events.find((e) => e.type === "error");
    expect(err).toBeDefined();
    if (err && err.type === "error") {
      expect(err.data.error_code).toBe("DECLARED_TOOLS_BUT_EMPTY");
      expect(err.data.partial_draft_label).toBeNull();
    }

    // 不应落 draft（既无 fullText 也无 tool 输出，没东西可救）
    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(0);
  });

  it("协议异常 EMPTY_RESPONSE：chunk 全空（无 text 无 tool）→ emit error，不落空 draft（v4 二次盲审）", async () => {
    const adapter = new MockAdapter();
    // 模型啥都没输出（finish='stop' 但 fullText 和 tool 都空）
    const provider = makeStreamProvider([
      { delta: "", is_final: true, input_tokens: 100, output_tokens: 0, finish_reason: "stop" },
    ]);
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "x")));

    expect(events.find((e) => e.type === "done_text")).toBeUndefined();
    expect(events.find((e) => e.type === "done_tools")).toBeUndefined();
    const err = events.find((e) => e.type === "error");
    expect(err).toBeDefined();
    if (err && err.type === "error") {
      expect(err.data.error_code).toBe("EMPTY_RESPONSE");
      expect(err.data.partial_draft_label).toBeNull();
    }

    // 不应落空 draft（旧行为是落空 draft + done_text，新行为 yield error）
    const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
    expect(drafts).toHaveLength(0);
  });

  it("协议异常 EMPTY_RESPONSE：finish_reason=null + 全空（provider 没传 finish_reason）→ 仍 emit error", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      { delta: "", is_final: true, input_tokens: null, output_tokens: null, finish_reason: null },
    ]);
    const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "x")));

    const err = events.find((e) => e.type === "error");
    expect(err).toBeDefined();
    if (err && err.type === "error") {
      expect(err.data.error_code).toBe("EMPTY_RESPONSE");
    }
  });

  it("forceToolOnly：finish='tool_calls' + fullText 非空 → tool only + console.warn 丢 text（v4 盲审 P0-1）", async () => {
    const adapter = new MockAdapter();
    const provider = makeStreamProvider([
      { delta: "我先想想", is_final: false, input_tokens: 0, output_tokens: null, finish_reason: null },
      {
        delta: "",
        tool_call_deltas: [{ index: 0, id: "y", type: "function", function: { name: "show_chapter", arguments: '{"chapter_num":2}' } }],
        is_final: false, input_tokens: null, output_tokens: null, finish_reason: null,
      },
      { delta: "", is_final: true, input_tokens: null, output_tokens: 5, finish_reason: "tool_calls" },
    ]);

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const events = await collect(dispatch_simple_chat(makeBaseParams(adapter, provider, "看第二章")));

      // tool_calls finish_reason 强制 tool 路径，丢弃 fullText
      expect(events.find((e) => e.type === "done_text")).toBeUndefined();
      expect(events.find((e) => e.type === "done_tools")).toBeDefined();

      // warn 必须触发（提示用户 LLM 在 tool_calls 模式下还发了 text）
      expect(warnSpy).toHaveBeenCalled();
      const warnMsg = warnSpy.mock.calls[0]?.[0] ?? "";
      expect(String(warnMsg)).toContain("tool_calls");
      expect(String(warnMsg)).toContain("text 内容丢弃");

      // draft 不应落盘（forceToolOnly 不写 draft）
      const drafts = await new FileDraftRepository(adapter).list_by_chapter("au_test", 1);
      expect(drafts).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
