// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { useCallback, useRef } from "react";
import { Send } from "lucide-react";
import { Spinner } from "../Spinner";
import { Button } from "../Button";
import type { LargeTextIntent } from "./types";

interface SettingsChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onLargeTextAction: (intent: LargeTextIntent) => void;
  placeholder: string;
  sending: boolean;
  compact?: boolean;
  disableSend?: boolean;
  busyHint?: string | null;
  t: (key: string, options?: Record<string, unknown>) => string;
}

const LARGE_TEXT_THRESHOLD = 500;

// Settings-mode input — visual aligned with simple/SimpleChatInput: textarea
// + send button on the same row, Enter sends, Shift+Enter newline. Large-text
// detection (≥ 500 chars) surfaces an Ex Libris-styled choice card above the
// textarea (import as character / worldbuilding / instruction)。
// Removed: collapsable toolbar (SimpleChatInput 不折叠, settings 也不需要)。
export function SettingsChatInput({
  value,
  onChange,
  onSend,
  onLargeTextAction,
  placeholder,
  sending,
  compact = false,
  disableSend = false,
  busyHint = null,
  t,
}: SettingsChatInputProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const trimmed = value.trim();
  const showLargeTextPrompt = trimmed.length > LARGE_TEXT_THRESHOLD;
  const canSendNormally = !disableSend && !sending && trimmed.length > 0 && !showLargeTextPrompt;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (canSendNormally) onSend();
      }
    },
    [canSendNormally, onSend],
  );

  return (
    <div className="safe-area-bottom border-t border-rule bg-surface/50 px-4 py-3 backdrop-blur">
      {showLargeTextPrompt ? (
        <div className="mb-3 rounded-sm border border-warning/40 bg-warning/10 px-3 py-2.5">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-warning">
            {t("settingsMode.largeTextDetected")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button tone="neutral" fill="outline" size="sm" onClick={() => onLargeTextAction("character")} disabled={sending || disableSend}>
              {t("settingsMode.importAsCharacter")}
            </Button>
            <Button tone="neutral" fill="outline" size="sm" onClick={() => onLargeTextAction("worldbuilding")} disabled={sending || disableSend}>
              {t("settingsMode.importAsWorldbuilding")}
            </Button>
            <Button tone="neutral" fill="plain" size="sm" onClick={() => onLargeTextAction("instruction")} disabled={sending || disableSend}>
              {t("settingsMode.sendAsInstruction")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
        <textarea
          ref={inputRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={sending || disableSend}
          rows={compact ? 2 : 3}
          className="min-h-[3rem] flex-1 resize-none rounded-sm border border-rule bg-background px-3 py-2 font-serif text-[13px] leading-relaxed text-text placeholder:text-ink-faint outline-none transition-colors focus:border-gold-bright/60 focus:ring-1 focus:ring-gold-bright/40"
        />
        <Button
          tone="accent"
          fill="solid"
          size="sm"
          onClick={onSend}
          disabled={!canSendNormally}
          className="font-sans text-[11px] uppercase tracking-[0.08em]"
        >
          {sending ? (
            <Spinner size="sm" />
          ) : (
            <>
              <Send size={12} className="mr-1" />
              {t("settingsMode.send")}
            </>
          )}
        </Button>
      </div>

      {busyHint ? (
        <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-faint">{busyHint}</p>
      ) : null}
    </div>
  );
}
