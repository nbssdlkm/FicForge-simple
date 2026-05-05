// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/react";
import { AssistantMessage } from "../messages/AssistantMessage";

vi.mock("../../../i18n/useAppTranslation", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}));

describe("AssistantMessage memo", () => {
  test("same message ref → output stable across rerenders", () => {
    const message = {
      id: "m1",
      kind: "assistant" as const,
      timestamp: "2026-05-05T00:00:00Z",
      content: "hello",
    };
    const { rerender, container } = render(<AssistantMessage message={message} />);
    const html1 = container.innerHTML;
    rerender(<AssistantMessage message={message} />);
    expect(container.innerHTML).toBe(html1);
  });

  test("changed message content → re-renders new content", () => {
    const m1 = {
      id: "m1",
      kind: "assistant" as const,
      timestamp: "2026-05-05T00:00:00Z",
      content: "hello",
    };
    const { rerender, container } = render(<AssistantMessage message={m1} />);
    const m2 = { ...m1, content: "hello world" };
    rerender(<AssistantMessage message={m2} />);
    expect(container.textContent).toContain("hello world");
  });
});
