// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — estimate_simple_context_tokens
 *
 * 给 C5 顶栏 token 计数提供轻量入口：内部完整跑一次 assemble_context_simple
 * 但 user_input 用空串占位，返回 budget_report 的 token 计数 + context_window。
 * 防抖在调用方（UI hook）做。
 */

import type { Project } from "../domain/project.js";
import type { State } from "../domain/state.js";
import type { ChapterRepository } from "../repositories/interfaces/chapter.js";
import type { PlatformAdapter } from "../platform/adapter.js";
import { assemble_context_simple } from "./context_assembler.js";
import { joinPath } from "../repositories/implementations/file_utils.js";

async function loadMdDir(
  adapter: PlatformAdapter,
  dirPath: string,
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  let exists = false;
  try {
    exists = await adapter.exists(dirPath);
  } catch {
    return result;
  }
  if (!exists) return result;

  let files: string[] = [];
  try {
    files = await adapter.listDir(dirPath);
  } catch {
    return result;
  }
  for (const f of files.sort()) {
    if (!f.endsWith(".md")) continue;
    try {
      const content = await adapter.readFile(joinPath(dirPath, f));
      result[f.replace(/\.md$/, "")] = content;
    } catch {
      continue;
    }
  }
  return result;
}

export interface SimpleContextTokenEstimate {
  inputTokens: number;
  contextWindow: number;
  maxOutput: number;
  /** inputTokens / contextWindow（0 表示 contextWindow 不可用）。 */
  ratio: number;
  /** UI 颜色档：normal < 0.8 / warn ≥ 0.8 / over ≥ 1.0。 */
  level: "normal" | "warn" | "over";
}

export interface EstimateSimpleContextParams {
  au_id: string;
  project: Project;
  state: State;
  chapter_repo: ChapterRepository;
  adapter: PlatformAdapter;
  language?: "zh" | "en";
}

export async function estimate_simple_context_tokens(
  params: EstimateSimpleContextParams,
): Promise<SimpleContextTokenEstimate> {
  const { au_id, project, state, chapter_repo, adapter, language = "zh" } = params;

  const [characterFiles, worldbuildingFiles] = await Promise.all([
    loadMdDir(adapter, joinPath(au_id, "characters")),
    loadMdDir(adapter, joinPath(au_id, "worldbuilding")),
  ]);

  const result = await assemble_context_simple(
    project, state, "",
    chapter_repo, au_id,
    characterFiles, worldbuildingFiles, language,
  );

  const inputTokens = result.budget_report.total_input_tokens;
  const contextWindow = result.budget_report.context_window || 0;
  const maxOutput = result.budget_report.max_output_tokens;
  const ratio = contextWindow > 0 ? inputTokens / contextWindow : 0;
  let level: SimpleContextTokenEstimate["level"] = "normal";
  if (ratio >= 1.0) level = "over";
  else if (ratio >= 0.8) level = "warn";

  return { inputTokens, contextWindow, maxOutput, ratio, level };
}
