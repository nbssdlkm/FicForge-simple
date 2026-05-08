// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Plus } from "lucide-react";
import { AiFab } from "../AiFab";

describe("AiFab — Ex Libris drawer + gold ring 圆形", () => {
  test("默认渲染 Sparkles icon + drawer 背景 + 圆形 56x56", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI assistant" />);
    const button = container.querySelector("button");
    expect(button).not.toBeNull();
    expect(button?.className).toContain("h-14");
    expect(button?.className).toContain("w-14");
    expect(button?.className).toContain("rounded-full");
    expect(button?.className).toContain("bg-drawer");
    // 默认 Sparkles svg 渲染
    expect(button?.querySelector("svg")).not.toBeNull();
  });

  test("inset gold ring + 外阴影通过 inline boxShadow 实现 (token 化)", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" />);
    const button = container.querySelector("button") as HTMLButtonElement;
    expect(button.style.boxShadow).toContain("inset");
    expect(button.style.boxShadow).toContain("--color-gold-bright");
    // shadow color 用 --color-text-rgb token, dark/light theme 自动跟随 text 色
    expect(button.style.boxShadow).toContain("--color-text-rgb");
  });

  test("点击触发 onClick", () => {
    const onClick = vi.fn();
    render(<AiFab onClick={onClick} ariaLabel="AI test" />);
    fireEvent.click(screen.getByLabelText("AI test"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("ariaLabel 透传到 button", () => {
    render(<AiFab onClick={() => {}} ariaLabel="设定模式入口" />);
    const button = screen.getByLabelText("设定模式入口");
    expect(button.tagName).toBe("BUTTON");
  });

  test("hint 渲染在 button 上方 + mono uppercase", () => {
    render(<AiFab onClick={() => {}} ariaLabel="AI" hint="AI 助手" />);
    const hintEl = screen.getByText("AI 助手");
    expect(hintEl.className).toContain("font-mono");
    expect(hintEl.className).toContain("uppercase");
  });

  test("hint 缺省时不渲染 label 元素", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" />);
    const spans = container.querySelectorAll("span");
    // hint 是唯一的 span (除 svg 内子元素外)
    const monoSpan = Array.from(spans).find((s) => s.className.includes("uppercase"));
    expect(monoSpan).toBeUndefined();
  });

  test("自定义 icon prop 替代默认 Sparkles", () => {
    const { container } = render(
      <AiFab onClick={() => {}} ariaLabel="Add" icon={<Plus size={22} data-testid="custom-plus" />} />,
    );
    expect(screen.getByTestId("custom-plus")).not.toBeNull();
    // svg 数量应为 1 (没有同时渲染 Sparkles)
    expect(container.querySelectorAll("svg").length).toBe(1);
  });

  test("bottomOffset 默认 24px, 容器 inline style 反映", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.bottom).toBe("24px");
  });

  test("bottomOffset 自定义 96 (MobileSettingsView 场景)", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" bottomOffset={96} />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.bottom).toBe("96px");
  });

  test("容器 pointer-events-none + button pointer-events-auto (避免遮挡)", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" />);
    const wrapper = container.firstElementChild as HTMLElement;
    const button = container.querySelector("button");
    expect(wrapper.className).toContain("pointer-events-none");
    expect(button?.className).toContain("pointer-events-auto");
  });

  test("md:hidden 限制只在 mobile 显示", () => {
    const { container } = render(<AiFab onClick={() => {}} ariaLabel="AI" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("md:hidden");
  });
});
