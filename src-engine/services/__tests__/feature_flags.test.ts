// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite feature flags — 默认值锁定 + 副作用守卫整合测试。
 *
 * 不 mock simple_features 模块，让产品默认值生效（simple fork: 全 true）。
 */

import { describe, expect, it, beforeEach, vi } from "vitest";
import { SIMPLE_FEATURES } from "../../config/simple_features.js";
import { generate_chapter } from "../generation.js";
import type { GenerationEvent } from "../generation.js";
import { createProject, createLLMConfig } from "../../domain/project.js";
import { createState } from "../../domain/state.js";
import { createSettings } from "../../domain/settings.js";
import { LLMMode, IndexStatus } from "../../domain/enums.js";
import { FileChapterRepository } from "../../repositories/implementations/file_chapter.js";
import { FileDraftRepository } from "../../repositories/implementations/file_draft.js";
import { MockAdapter } from "../../repositories/__tests__/mock_adapter.js";
import type { EmbeddingProvider } from "../../llm/embedding_provider.js";
import type { LLMProvider, LLMResponse, LLMChunk } from "../../llm/provider.js";
import type { VectorRepository } from "../../repositories/interfaces/vector.js";

describe("SIMPLE_FEATURES default values（粮坊·简 fork 锁定）", () => {
  it("simpleAssembler 默认 true", () => {
    expect(SIMPLE_FEATURES.simpleAssembler).toBe(true);
  });
  it("disableRAG 默认 true", () => {
    expect(SIMPLE_FEATURES.disableRAG).toBe(true);
  });
  it("disableFactsExtraction 默认 true", () => {
    expect(SIMPLE_FEATURES.disableFactsExtraction).toBe(true);
  });
  it("disableChapterSummary 默认 true（M8 占位 flag）", () => {
    expect(SIMPLE_FEATURES.disableChapterSummary).toBe(true);
  });
});

function createMockProvider(tokens: string[] = ["Hi"]): LLMProvider {
  return {
    async generate(): Promise<LLMResponse> {
      return { content: tokens.join(""), model: "mock", input_tokens: 10, output_tokens: tokens.length, finish_reason: "stop" };
    },
    async *generateStream(): AsyncIterable<LLMChunk> {
      for (let i = 0; i < tokens.length; i++) {
        yield {
          delta: tokens[i],
          is_final: i === tokens.length - 1,
          input_tokens: i === tokens.length - 1 ? 100 : null,
          output_tokens: i === tokens.length - 1 ? tokens.length : null,
          finish_reason: i === tokens.length - 1 ? "stop" : null,
        };
      }
    },
  };
}

async function collectEvents(gen: AsyncGenerator<GenerationEvent>): Promise<GenerationEvent[]> {
  const events: GenerationEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

describe("generate_chapter under SIMPLE_FEATURES.disableRAG=true", () => {
  let adapter: MockAdapter;

  beforeEach(() => {
    adapter = new MockAdapter();
  });

  it("STALE 索引也不应触发 RAG search（disableRAG 早返回）", async () => {
    const searchSpy = vi.fn(async () => []);
    const vectorRepo: VectorRepository = {
      async index_chunks() {},
      search: searchSpy,
      async delete_by_chapter() {},
      async delete_by_source() {},
      async rebuild_index() {},
      async get_index_status() { return IndexStatus.READY; },
    };
    const embeddingProvider: EmbeddingProvider = {
      async embed(texts: string[]) { return texts.map(() => [0.1, 0.2, 0.3]); },
      get_dimension() { return 3; },
      get_model_name() { return "mock"; },
    };

    await collectEvents(generate_chapter({
      au_id: "au_simple_rag",
      chapter_num: 1,
      user_input: "继续写",
      session_llm: null,
      session_params: null,
      project: createProject({
        project_id: "p1", au_id: "au_simple_rag",
        llm: createLLMConfig({ mode: LLMMode.API, model: "test", api_base: "x", api_key: "k" }),
      }),
      state: createState({
        au_id: "au_simple_rag", current_chapter: 2,
        index_status: IndexStatus.STALE,
      }),
      settings: createSettings(),
      facts: [],
      chapter_repo: new FileChapterRepository(adapter),
      draft_repo: new FileDraftRepository(adapter),
      vector_repo: vectorRepo,
      embedding_provider: embeddingProvider,
      _provider_override: createMockProvider(["简版无 RAG"]),
    }));

    expect(searchSpy).not.toHaveBeenCalled();
  });
});
