// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSimpleChat } from "../useSimpleChat";

describe("useSimpleChat", () => {
  it("appendUserMessage adds a user message and returns id", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let id = "";
    act(() => {
      id = result.current.appendUserMessage("写第一章");
    });
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({
      id,
      kind: "user",
      content: "写第一章",
    });
  });

  it("appendDraftMessage starts in 'streaming' status with empty content", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let id = "";
    act(() => {
      id = result.current.appendDraftMessage({ chapterNum: 3 });
    });
    const draft = result.current.messages.find((m) => m.id === id);
    expect(draft).toMatchObject({
      kind: "writing-draft",
      chapterNum: 3,
      draftLabel: "?",
      content: "",
      status: "streaming",
    });
  });

  it("appendDraftChunk concatenates content; setDraftStatus + markDraftAccepted finalize", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let id = "";
    act(() => {
      id = result.current.appendDraftMessage({ chapterNum: 1 });
    });
    act(() => {
      result.current.appendDraftChunk(id, "Hello ");
      result.current.appendDraftChunk(id, "world");
      result.current.setDraftStatus(id, "pending");
    });
    let draft = result.current.messages.find((m) => m.id === id);
    expect(draft?.kind === "writing-draft" && draft.content).toBe("Hello world");
    expect(draft?.kind === "writing-draft" && draft.status).toBe("pending");

    act(() => {
      result.current.markDraftAccepted(id, 2);
    });
    draft = result.current.messages.find((m) => m.id === id);
    expect(draft?.kind === "writing-draft" && draft.status).toBe("accepted");
    expect(draft?.kind === "writing-draft" && draft.acceptedRevision).toBe(2);
    expect(draft?.kind === "writing-draft" && draft.acceptedAt).toBeTruthy();
  });

  it("setDraftLabel updates only writing-draft messages", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let id = "";
    act(() => {
      id = result.current.appendDraftMessage({ chapterNum: 1 });
    });
    act(() => {
      result.current.setDraftLabel(id, "B");
    });
    const draft = result.current.messages.find((m) => m.id === id);
    expect(draft?.kind === "writing-draft" && draft.draftLabel).toBe("B");
  });

  it("AU 切换清空 messages", () => {
    const { result, rerender } = renderHook(({ au }) => useSimpleChat(au), {
      initialProps: { au: "au_a" },
    });
    act(() => {
      result.current.appendUserMessage("hi");
    });
    expect(result.current.messages).toHaveLength(1);

    rerender({ au: "au_b" });
    expect(result.current.messages).toHaveLength(0);
  });

  it("appendToolCallMessage + setToolCallStatus 状态迁移", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let id = "";
    act(() => {
      id = result.current.appendToolCallMessage({
        toolName: "modify_character_file",
        toolArgs: { filename: "Alice.md", new_content: "..." },
      });
    });
    expect(result.current.messages.find((m) => m.id === id)).toMatchObject({
      kind: "tool-call",
      status: "pending",
    });

    act(() => {
      result.current.setToolCallStatus(id, "confirmed", { resultNote: "wrote 300 chars" });
    });
    const card = result.current.messages.find((m) => m.id === id);
    expect(card?.kind === "tool-call" && card.status).toBe("confirmed");
    expect(card?.kind === "tool-call" && card.resultNote).toBe("wrote 300 chars");
  });

  it("togglePreviewExpanded 反转 chapter-preview / setting-preview 的 expanded", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    let chapterId = "";
    let settingId = "";
    act(() => {
      chapterId = result.current.appendChapterPreviewMessage(2);
      settingId = result.current.appendSettingPreviewMessage("characters/Alice.md");
    });
    const initialChapter = result.current.messages.find((m) => m.id === chapterId);
    expect(initialChapter?.kind === "chapter-preview" && initialChapter.expanded).toBe(false);

    act(() => {
      result.current.togglePreviewExpanded(chapterId);
      result.current.togglePreviewExpanded(settingId);
    });
    const flippedChapter = result.current.messages.find((m) => m.id === chapterId);
    const flippedSetting = result.current.messages.find((m) => m.id === settingId);
    expect(flippedChapter?.kind === "chapter-preview" && flippedChapter.expanded).toBe(true);
    expect(flippedSetting?.kind === "setting-preview" && flippedSetting.expanded).toBe(true);
  });

  it("appendSystemMessage with each tone", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    act(() => {
      result.current.appendSystemMessage("info", "Hi");
      result.current.appendSystemMessage("warning", "Watch");
      result.current.appendSystemMessage("error", "Bad");
    });
    expect(result.current.messages.map((m) => (m.kind === "system" ? m.tone : null)))
      .toEqual(["info", "warning", "error"]);
  });

  it("clearMessages 清空", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    act(() => {
      result.current.appendUserMessage("a");
      result.current.appendUserMessage("b");
    });
    expect(result.current.messages).toHaveLength(2);
    act(() => {
      result.current.clearMessages();
    });
    expect(result.current.messages).toHaveLength(0);
  });

  it("removeMessage: 删除指定 id 的 message", () => {
    const { result } = renderHook(() => useSimpleChat("au_a"));
    act(() => {
      result.current.appendUserMessage("a");
      result.current.appendUserMessage("b");
      result.current.appendUserMessage("c");
    });
    expect(result.current.messages).toHaveLength(3);
    const id = result.current.messages[1].id;
    act(() => {
      result.current.removeMessage(id);
    });
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages.map((m) => m.id)).not.toContain(id);
  });
});
