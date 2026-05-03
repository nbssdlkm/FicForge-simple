// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/engine-client", async () => {
  const actual = await vi.importActual<typeof import("../../../api/engine-client")>(
    "../../../api/engine-client",
  );
  return {
    ...actual,
    generateChapter: vi.fn(),
  };
});

import * as engineClient from "../../../api/engine-client";
import { useSimpleStreaming } from "../useSimpleStreaming";

const mockedGenerateChapter = vi.mocked(engineClient.generateChapter);

type Event = { event: string; data: unknown };

function makeFiniteGenerator(events: Event[]) {
  return vi.fn(async function* (
    _params: unknown,
    _options?: { signal?: AbortSignal },
  ): AsyncGenerator<Event> {
    for (const ev of events) yield ev;
  });
}

function makePendingGenerator(calls: { signal?: AbortSignal }[]) {
  return vi.fn((_params: unknown, options?: { signal?: AbortSignal }) =>
    (async function* () {
      calls.push({ signal: options?.signal });
      await new Promise<never>((_resolve, reject) => {
        if (!options?.signal) return;
        const onAbort = () => {
          options.signal?.removeEventListener("abort", onAbort);
          reject(new DOMException("Aborted", "AbortError"));
        };
        options.signal.addEventListener("abort", onAbort, { once: true });
      });
      yield { event: "done", data: {} };
    })(),
  );
}

describe("useSimpleStreaming", () => {
  beforeEach(() => {
    mockedGenerateChapter.mockReset();
  });

  it("调度 token / context_summary / done 三类回调", async () => {
    mockedGenerateChapter.mockImplementation(makeFiniteGenerator([
      { event: "context_summary", data: { pinned_count: 1 } },
      { event: "token", data: { text: "Hi " } },
      { event: "token", data: { text: "world" } },
      { event: "done", data: { draft_label: "A", full_text: "Hi world", chapter_num: 1 } },
    ]));

    const { result } = renderHook(() => useSimpleStreaming("au_t"));
    const tokens: string[] = [];
    const contextSummaries: unknown[] = [];
    let doneData: unknown = null;

    await act(async () => {
      await result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "写" },
        {
          onToken: (chunk) => tokens.push(chunk),
          onDone: (data) => { doneData = data; },
          onError: () => {},
          onContextSummary: (s) => contextSummaries.push(s),
        },
      );
    });

    expect(tokens).toEqual(["Hi ", "world"]);
    expect(contextSummaries).toEqual([{ pinned_count: 1 }]);
    expect(doneData).toMatchObject({ draft_label: "A", full_text: "Hi world" });
    await waitFor(() => expect(result.current.isStreaming).toBe(false));
  });

  it("error 事件触发 onError 而不是 onDone", async () => {
    mockedGenerateChapter.mockImplementation(makeFiniteGenerator([
      { event: "error", data: { error_code: "UNSUPPORTED_MODE", message: "local 暂未实现" } },
    ]));

    const { result } = renderHook(() => useSimpleStreaming("au_t"));
    let errorData: { error_code?: string; message?: string } | null = null;
    let doneCalled = false;

    await act(async () => {
      await result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "写" },
        {
          onToken: () => {},
          onDone: () => { doneCalled = true; },
          onError: (data) => { errorData = data; },
        },
      );
    });

    expect(errorData).toMatchObject({ error_code: "UNSUPPORTED_MODE" });
    expect(doneCalled).toBe(false);
  });

  it("cancelStreaming 触发 onCancelled，不触发 onError", async () => {
    const calls: { signal?: AbortSignal }[] = [];
    mockedGenerateChapter.mockImplementation(makePendingGenerator(calls));

    const { result } = renderHook(() => useSimpleStreaming("au_t"));
    let cancelled = false;
    let errorCalled = false;

    act(() => {
      void result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "继续" },
        {
          onToken: () => {},
          onDone: () => {},
          onError: () => { errorCalled = true; },
          onCancelled: () => { cancelled = true; },
        },
      );
    });

    await waitFor(() => expect(calls.length).toBe(1));

    act(() => {
      result.current.cancelStreaming();
    });

    await waitFor(() => expect(cancelled).toBe(true));
    expect(errorCalled).toBe(false);
    expect(result.current.isStreaming).toBe(false);
  });

  it("AU 切换时 cleanup 自动 abort 在跑流", async () => {
    const calls: { signal?: AbortSignal }[] = [];
    mockedGenerateChapter.mockImplementation(makePendingGenerator(calls));

    const { result, rerender } = renderHook(
      ({ au }) => useSimpleStreaming(au),
      { initialProps: { au: "au_a" } },
    );

    act(() => {
      void result.current.startStreaming(
        { auPath: "au_a", chapterNum: 1, userInput: "写" },
        { onToken: () => {}, onDone: () => {}, onError: () => {} },
      );
    });

    await waitFor(() => expect(calls.length).toBe(1));
    const firstSignal = calls[0].signal!;

    rerender({ au: "au_b" });

    await waitFor(() => expect(firstSignal.aborted).toBe(true));
  });

  it("startStreaming 调用时如果已在跑会先 abort 旧请求", async () => {
    const calls: { signal?: AbortSignal }[] = [];
    mockedGenerateChapter.mockImplementation(makePendingGenerator(calls));

    const { result } = renderHook(() => useSimpleStreaming("au_t"));

    act(() => {
      void result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "first" },
        { onToken: () => {}, onDone: () => {}, onError: () => {} },
      );
    });
    await waitFor(() => expect(calls.length).toBe(1));
    const firstSignal = calls[0].signal!;

    act(() => {
      void result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "second" },
        { onToken: () => {}, onDone: () => {}, onError: () => {} },
      );
    });

    await waitFor(() => expect(calls.length).toBe(2));
    expect(firstSignal.aborted).toBe(true);
  });

  it("非 abort 抛错走 onError 的 STREAM_FAILURE", async () => {
    mockedGenerateChapter.mockImplementation(
      vi.fn(async function* () {
        throw new Error("network fault");
      }) as never,
    );

    const { result } = renderHook(() => useSimpleStreaming("au_t"));
    let errorData: { error_code?: string; message?: string } | null = null;

    await act(async () => {
      await result.current.startStreaming(
        { auPath: "au_t", chapterNum: 1, userInput: "x" },
        {
          onToken: () => {},
          onDone: () => {},
          onError: (data) => { errorData = data; },
        },
      );
    });

    expect(errorData).toMatchObject({
      error_code: "STREAM_FAILURE",
      message: "network fault",
    });
  });
});
