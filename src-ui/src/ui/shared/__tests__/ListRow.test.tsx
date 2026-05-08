// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Star } from "lucide-react";
import { ListRow } from "../ListRow";

describe("ListRow — default variant", () => {
  test("渲染 callNo + title + 默认 chevron-right", () => {
    const { container } = render(
      <ListRow callNo="№ 03" title="序章 · 雪山的黑影" onClick={() => {}} />,
    );
    expect(screen.getByText("№ 03")).toBeInTheDocument();
    expect(screen.getByText("序章 · 雪山的黑影")).toBeInTheDocument();
    // 默认 chevron svg 渲染
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
  });

  test("default 容器 — border-l-gold + bg-surface + hover:bg-rule-soft", () => {
    const { container } = render(<ListRow title="Foo" onClick={() => {}} />);
    const button = container.querySelector("button");
    expect(button?.className).toContain("border-l-gold");
    expect(button?.className).toContain("bg-surface");
    expect(button?.className).toContain("hover:bg-rule-soft");
  });

  test("default callNo 颜色 = text-gold", () => {
    render(<ListRow callNo="№ 01" title="Foo" />);
    expect(screen.getByText("№ 01").className).toContain("text-gold");
  });

  test("subtitle italic + serif font 渲染", () => {
    render(<ListRow title="Title" subtitle="“风车闲转, 凯亚踏雪归来…”" />);
    const sub = screen.getByText("“风车闲转, 凯亚踏雪归来…”");
    expect(sub.className).toContain("italic");
    expect(sub.className).toContain("font-serif");
  });

  test("无 callNo + 无 meta 时, callno-row 不渲染", () => {
    const { container } = render(<ListRow title="Just a title" />);
    // 内部只有 title div, 没有 mono uppercase tracking-[0.14em] 的 callno-row
    const monoRow = container.querySelector(".tracking-\\[0\\.14em\\]");
    expect(monoRow).toBeNull();
  });

  test("有 meta 没 callNo 时, callno-row 仍渲染 (用于显示纯 meta)", () => {
    render(<ListRow title="Foo" meta="2,400 字" />);
    expect(screen.getByText("2,400 字")).toBeInTheDocument();
  });
});

describe("ListRow — active variant", () => {
  test("active 容器 — border-l-gold-bright + bg-accent/10 + text-accent", () => {
    const { container } = render(<ListRow title="Active" variant="active" onClick={() => {}} />);
    const button = container.querySelector("button");
    expect(button?.className).toContain("border-l-gold-bright");
    expect(button?.className).toContain("bg-accent/10");
    expect(button?.className).toContain("text-accent");
  });

  test("active callNo 颜色 = text-gold-bright (亮金)", () => {
    render(<ListRow callNo="№ 01" title="Foo" variant="active" />);
    expect(screen.getByText("№ 01").className).toContain("text-gold-bright");
  });

  test("aria-current='page' 透传给 button (有 onClick)", () => {
    render(
      <ListRow title="Active" variant="active" ariaCurrent="page" onClick={() => {}} />,
    );
    expect(screen.getByRole("button")).toHaveAttribute("aria-current", "page");
  });
});

describe("ListRow — draft variant", () => {
  test("draft 容器 — border-l-gold/40 + bg-surface/50 + text-ink-muted", () => {
    const { container } = render(<ListRow title="Draft" variant="draft" onClick={() => {}} />);
    const button = container.querySelector("button");
    expect(button?.className).toContain("border-l-gold/40");
    expect(button?.className).toContain("bg-surface/50");
    expect(button?.className).toContain("text-ink-muted");
  });

  test("draft callNo 颜色 = text-warning (草稿黄)", () => {
    render(<ListRow callNo="№ 02" title="Draft" variant="draft" />);
    expect(screen.getByText("№ 02").className).toContain("text-warning");
  });
});

describe("ListRow — rightSlot 自定义", () => {
  test("rightSlot 替代默认 chevron", () => {
    const { container } = render(
      <ListRow
        title="Foo"
        rightSlot={<Star size={20} data-testid="star" />}
      />,
    );
    expect(screen.getByTestId("star")).toBeInTheDocument();
    // 不应该再有第二个 chevron(因为 rightSlot 被 override)
    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBe(1);
  });
});

describe("ListRow — interaction", () => {
  test("点击触发 onClick", () => {
    const onClick = vi.fn();
    render(<ListRow title="Click me" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("title 接受 ReactNode (input 用于 inline edit)", () => {
    render(
      <ListRow
        title={<input data-testid="inline-edit" defaultValue="editing" />}
        callNo="№ 01"
      />,
    );
    const input = screen.getByTestId("inline-edit");
    expect(input.tagName).toBe("INPUT");
  });

  test("ariaLabel 透传 button", () => {
    render(<ListRow title="X" ariaLabel="第一章" onClick={() => {}} />);
    expect(screen.getByLabelText("第一章")).toBeInTheDocument();
  });
});

describe("ListRow — element type conditional (a11y)", () => {
  test("有 onClick → 渲染 <button>", () => {
    const { container } = render(<ListRow title="X" onClick={() => {}} />);
    expect(container.querySelector("button")).not.toBeNull();
    expect(container.querySelector("[role='listitem']")).toBeNull();
  });

  test("无 onClick → 渲染 <div role='listitem'> (display-only, 不 announce 'button')", () => {
    const { container } = render(<ListRow title="X" />);
    expect(container.querySelector("button")).toBeNull();
    const div = container.querySelector("[role='listitem']");
    expect(div).not.toBeNull();
    expect(div?.tagName).toBe("DIV");
  });

  test("无 onClick 时仍正确渲染 callNo / meta / subtitle", () => {
    render(
      <ListRow
        title="Foo"
        callNo="№ 01"
        meta="2,400 字"
        subtitle="首句…"
      />,
    );
    expect(screen.getByText("№ 01")).toBeInTheDocument();
    expect(screen.getByText("2,400 字")).toBeInTheDocument();
    expect(screen.getByText("首句…")).toBeInTheDocument();
  });
});
