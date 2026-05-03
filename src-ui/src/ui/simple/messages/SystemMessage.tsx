// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import type { SimpleSystemMessage } from "../types";

interface SystemMessageProps {
  message: SimpleSystemMessage;
}

const TONE_CLASSES: Record<SimpleSystemMessage["tone"], string> = {
  info: "border-info/40 bg-info/10 text-info",
  warning: "border-warning/40 bg-warning/10 text-warning",
  error: "border-error/40 bg-error/10 text-error",
};

export function SystemMessage({ message }: SystemMessageProps) {
  return (
    <div className="flex justify-center">
      <div
        className={`rounded-md border px-3 py-2 text-xs ${TONE_CLASSES[message.tone]}`}
      >
        {message.content}
      </div>
    </div>
  );
}
