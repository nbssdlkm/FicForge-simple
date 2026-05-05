// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/** FicForge Lite simple agent 11 个 tool 的 Zod schema 镜像。**不影响 LLM 看到的 tool 列表**（那个是 settings_tools.ts 的 source of truth）；本模块仅供 tool_args_repair 在 engine 侧做 validate + repair。 */

import { z } from "zod";

export const SIMPLE_TOOL_SCHEMAS: Record<string, z.ZodType> = {
  // -- AU mutating (来自 _AU_TOOLS，过滤 SIMPLE_DISABLED_TOOLS) --

  create_character_file: z.object({
    name: z.string(),
    aliases: z.array(z.string()).optional(),
    importance: z.enum(["main", "supporting", "minor"]).optional(),
    origin_ref: z.string().optional(),
    content: z.string(),
  }),

  modify_character_file: z.object({
    filename: z.string(),
    new_content: z.string(),
    change_summary: z.string(),
  }),

  create_worldbuilding_file: z.object({
    name: z.string(),
    content: z.string(),
  }),

  modify_worldbuilding_file: z.object({
    filename: z.string(),
    new_content: z.string(),
    change_summary: z.string(),
  }),

  // -- AU mutating (P0 pinned / style) --

  add_pinned_context: z.object({
    content: z.string(),
  }),

  update_writing_style: z.object({
    field: z.enum(["perspective", "emotion_style", "custom_instructions"]),
    value: z.string(),
  }),

  // -- Fandom mutating (来自 _FANDOM_TOOLS，simple 跨 fandom 也用) --

  create_core_character_file: z.object({
    name: z.string(),
    content: z.string(),
  }),

  modify_core_character_file: z.object({
    filename: z.string(),
    new_content: z.string(),
    change_summary: z.string(),
  }),

  // -- Read-only / view (来自 _SIMPLE_VIEW_TOOLS) --

  show_chapter: z.object({
    chapter_num: z.number().int().min(1),
  }),

  show_setting: z.object({
    file_path: z.string(),
  }),

  // -- Chat reply (来自 _SIMPLE_REPLY_TOOL) --

  chat_reply: z.object({
    content: z.string(),
  }),
};

/**
 * 哪些 tool 的哪些字段需要 markdown 链接拆解 pre-pass（pathFields）。
 * 字段路径用 (string|number)[] 数组。
 */
export const SIMPLE_TOOL_PATH_FIELDS: Record<string, (string | number)[][]> = {
  modify_character_file: [["filename"]],
  modify_worldbuilding_file: [["filename"]],
  modify_core_character_file: [["filename"]],
  show_setting: [["file_path"]],
};
