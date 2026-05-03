// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — useSimpleStreaming
 *
 * 持有"当前正在流式生成"的 state + AbortController。SimpleChatPanel 调用
 * `startStreaming` 启动；hook 内部消费 generateChapter() 的 AsyncGenerator，
 * 把每个 chunk 通过回调透出去（不直接改 chat state，调用方决定怎么落地）。
 *
 * AU 切换时强制 cancel：旧请求被 abort，新 AU 不会被旧流污染（参照主 app T7-3 4 层
 * AbortSignal 贯通方案的最外层）。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { generateChapter } from "../../api/engine-client";

export interface SimpleStreamCallbacks {
  /** 每个 token chunk 触发；data 是字符串。 */
  onToken: (chunk: string) => void;
  /** done 事件，包含 draft_label / full_text / generated_with 等。 */
  onDone: (data: {
    draft_label: string;
    full_text: string;
    chapter_num: number;
    generated_with?: Record<string, unknown>;
  }) => void;
  /** error 事件，data 含 error_code / message / actions。 */
  onError: (data: { error_code?: string; message?: string }) => void;
  /** 调用 generateChapter 拿到的 context_summary（首个事件，前端用作 token 计数 / RAG 提示）。 */
  onContextSummary?: (summary: Record<string, unknown>) => void;
  /** 用户主动 cancel 或 AU 切换被中断时触发；不要展示 error toast，仅清状态。 */
  onCancelled?: () => void;
}

export interface StartStreamingParams {
  auPath: string;
  chapterNum: number;
  userInput: string;
  /** session-level LLM override（来自 sessionParams），可选。 */
  sessionLlm?: Record<string, string> | null;
  sessionParams?: Record<string, number> | null;
}

export interface UseSimpleStreamingResult {
  isStreaming: boolean;
  /** 启动一次流式生成。已在跑则先 cancel。 */
  startStreaming: (params: StartStreamingParams, callbacks: SimpleStreamCallbacks) => Promise<void>;
  /** 用户主动 cancel；触发 onCancelled。 */
  cancelStreaming: () => void;
}

export function useSimpleStreaming(auPath: string): UseSimpleStreamingResult {
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const cancelCallbackRef = useRef<(() => void) | null>(null);

  // AU 切换时清掉在跑的流（铁律 2：state + reset 同文件）。
  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      cancelCallbackRef.current?.();
      cancelCallbackRef.current = null;
    };
  }, [auPath]);

  const cancelStreaming = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    cancelCallbackRef.current?.();
    cancelCallbackRef.current = null;
    setIsStreaming(false);
  }, []);

  const startStreaming = useCallback(
    async (params: StartStreamingParams, callbacks: SimpleStreamCallbacks) => {
      // 已在跑则先 cancel（避免双流）。
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
        cancelCallbackRef.current?.();
        cancelCallbackRef.current = null;
      }

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      cancelCallbackRef.current = callbacks.onCancelled ?? null;
      setIsStreaming(true);

      try {
        for await (const event of generateChapter(
          {
            au_path: params.auPath,
            chapter_num: params.chapterNum,
            user_input: params.userInput,
            session_llm: params.sessionLlm ?? null,
            session_params: params.sessionParams ?? null,
          },
          { signal: ctrl.signal },
        )) {
          if (ctrl.signal.aborted) break;
          if (event.event === "token") {
            const text = (event.data as { text?: string }).text ?? "";
            callbacks.onToken(text);
          } else if (event.event === "done") {
            callbacks.onDone(event.data as Parameters<SimpleStreamCallbacks["onDone"]>[0]);
          } else if (event.event === "error") {
            callbacks.onError(event.data as Parameters<SimpleStreamCallbacks["onError"]>[0]);
          } else if (event.event === "context_summary" && callbacks.onContextSummary) {
            callbacks.onContextSummary(event.data as Record<string, unknown>);
          }
        }
      } catch (err) {
        if (ctrl.signal.aborted) {
          // cancelled — onCancelled 已在 cancelStreaming 里触发，此处不重复
          return;
        }
        callbacks.onError({
          error_code: "STREAM_FAILURE",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (abortRef.current === ctrl) {
          abortRef.current = null;
          cancelCallbackRef.current = null;
        }
        if (!ctrl.signal.aborted) {
          setIsStreaming(false);
        }
      }
    },
    [],
  );

  return { isStreaming, startStreaming, cancelStreaming };
}
