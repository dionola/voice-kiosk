import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button, QuantityStepper, formatMoney } from "@kiosk/ui";

describe("shared UI", () => {
  it("renders button variants and fires clicks", () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" size="lg" onClick={onClick}>
        Place order
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Place order" });
    expect(button).toHaveClass("bg-brand-red");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("steps quantities within bounds", () => {
    const onChange = vi.fn();
    render(<QuantityStepper value={1} onChange={onChange} min={1} max={2} />);
    expect(screen.getByRole("button", { name: /decrease/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /increase/i }));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("decreases above the minimum", () => {
    const onChange = vi.fn();
    render(<QuantityStepper value={2} onChange={onChange} min={1} max={5} />);
    fireEvent.click(screen.getByRole("button", { name: /decrease/i }));
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("renders the large and responsive sizes", () => {
    const { container, rerender } = render(<QuantityStepper value={2} onChange={vi.fn()} large />);
    expect(screen.getByRole("button", { name: /increase/i })).toHaveClass("h-20");
    rerender(<QuantityStepper value={2} onChange={vi.fn()} responsive label="Servings" />);
    expect(screen.getByRole("button", { name: "Increase servings" })).toHaveClass("md:h-20");
    expect(container.firstChild).toHaveClass("rounded-2xl");
  });

  it("formats peso values", () => {
    expect(formatMoney(112000)).toContain("1,120.00");
  });
});
