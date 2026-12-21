import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadingImage } from "@kiosk/ui";

describe("LoadingImage", () => {
  it("uses the fallback when src is missing", () => {
    render(<LoadingImage alt="No image" />);
    expect(screen.getByText("🍽️")).toBeInTheDocument();
  });

  it("fades the image in after load", () => {
    render(<LoadingImage src="/menu.png" alt="Chickenjoy" />);
    const image = screen.getByAltText("Chickenjoy");
    expect(image).toHaveClass("opacity-0");
    fireEvent.load(image);
    expect(image).toHaveClass("opacity-100");
  });

  it("falls back after a load error", () => {
    render(<LoadingImage src="/broken.png" alt="Broken" />);
    fireEvent.error(screen.getByAltText("Broken"));
    expect(screen.getByText("🍽️")).toBeInTheDocument();
    expect(screen.queryByAltText("Broken")).not.toBeInTheDocument();
  });

  it("accepts custom fallback content", () => {
    render(<LoadingImage alt="Empty" fallback={<span>None today</span>} />);
    expect(screen.getByText("None today")).toBeInTheDocument();
  });
});
