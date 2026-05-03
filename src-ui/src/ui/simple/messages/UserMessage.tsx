// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import type { SimpleUserMessage } from "../types";

interface UserMessageProps {
  message: SimpleUserMessage;
}

export function UserMessage({ message }: UserMessageProps) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-accent px-4 py-2 text-sm text-inv-text shadow-sm">
        <div className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</div>
      </div>
    </div>
  );
}
