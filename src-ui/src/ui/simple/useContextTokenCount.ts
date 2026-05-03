// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — useContextTokenCount
 *
 * 顶栏实时 token 估算 hook。采集时机：
 * - auPath 切换 → 重算
 * - 调用方传入 refreshKey（例如 messages.length 或 chapter accept counter）变化 → 重算
 *
 * 防抖 500ms 合并连续触发；hook 内 mountedRef + tokenRef 防止 stale 设置。
 */

import { useEffect, useRef, useState } from "react";
import {
  estimateSimpleContextTokens,
  type SimpleContextTokenEstimate,
} from "../../api/engine-client";

const DEBOUNCE_MS = 500;

export interface UseContextTokenCountResult {
  estimate: SimpleContextTokenEstimate | null;
  loading: boolean;
  error: string | null;
}

export function useContextTokenCount(auPath: string, refreshKey?: number | string): UseContextTokenCountResult {
  const [estimate, setEstimate] = useState<SimpleContextTokenEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const tokenRef = useRef(0);

  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!auPath) return;
    setLoading(true);
    setError(null);
    const myToken = ++tokenRef.current;

    const timer = setTimeout(() => {
      void estimateSimpleContextTokens(auPath)
        .then((data) => {
          if (!mountedRef.current) return;
          if (tokenRef.current !== myToken) return;
          setEstimate(data);
          setLoading(false);
        })
        .catch((err) => {
          if (!mountedRef.current) return;
          if (tokenRef.current !== myToken) return;
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [auPath, refreshKey]);

  return { estimate, loading, error };
}
