import { describe, expect, it } from "vitest";
import { get_tools_for_mode } from "../settings_tools.js";

describe("get_tools_for_mode('simple')", () => {
  it("返回 AU 全部工具 + show_chapter + show_setting", () => {
    const tools = get_tools_for_mode("simple");
    const names = tools.map((t) => (t.function as { name: string }).name);
    expect(names).toContain("show_chapter");
    expect(names).toContain("show_setting");
    // AU 模式必有的 3 个抽样
    expect(names).toContain("create_character_file");
    expect(names).toContain("modify_worldbuilding_file");
    expect(names).toContain("add_pinned_context");
  });

  it("show_chapter 参数 schema 包含 chapter_num integer", () => {
    const tools = get_tools_for_mode("simple");
    const showCh = tools.find((t) => (t.function as { name: string }).name === "show_chapter");
    expect(showCh).toBeDefined();
    const params = (showCh!.function as { parameters: { properties: Record<string, { type: string }>; required: string[] } }).parameters;
    expect(params.properties.chapter_num.type).toBe("integer");
    expect(params.required).toContain("chapter_num");
  });

  it("show_setting 参数 schema 包含 file_path string", () => {
    const tools = get_tools_for_mode("simple");
    const showSt = tools.find((t) => (t.function as { name: string }).name === "show_setting");
    expect(showSt).toBeDefined();
    const params = (showSt!.function as { parameters: { properties: Record<string, { type: string }>; required: string[] } }).parameters;
    expect(params.properties.file_path.type).toBe("string");
    expect(params.required).toContain("file_path");
  });

  it("simple mode 工具数 = AU mode + 2", () => {
    const auTools = get_tools_for_mode("au");
    const simpleTools = get_tools_for_mode("simple");
    expect(simpleTools.length).toBe(auTools.length + 2);
  });

  it("au / fandom mode 不含 show_*", () => {
    const auNames = get_tools_for_mode("au").map((t) => (t.function as { name: string }).name);
    const fNames = get_tools_for_mode("fandom").map((t) => (t.function as { name: string }).name);
    expect(auNames).not.toContain("show_chapter");
    expect(auNames).not.toContain("show_setting");
    expect(fNames).not.toContain("show_chapter");
  });
});
