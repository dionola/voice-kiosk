import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { SurfacePage } from "@kiosk/ui";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

describe("SurfacePage", () => {
  it("renders the surface identity and a way home", () => {
    render(
      <SurfacePage kicker="Kiosk" title="Order here" description="Touch first.">
        <p>child content</p>
      </SurfacePage>,
    );

    expect(screen.getByRole("heading", { name: "Order here" })).toBeInTheDocument();
    expect(screen.getByText("Touch first.")).toBeInTheDocument();
    expect(screen.getByText("child content")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Kiosk v2" })).toHaveAttribute("href", "/");
  });

  it("shows the phase placeholder when there is no child", () => {
    render(<SurfacePage kicker="POS" title="Counter" description="Staff only." />);
    expect(screen.getByText(/Phase 0 shell/)).toBeInTheDocument();
  });
});
