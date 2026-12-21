import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import LoadingImage from "../../../packages/ui/src/LoadingImage";

const completeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "complete");
const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalWidth");

function stubImage(complete: boolean, naturalWidth: number) {
  Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => complete });
  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => naturalWidth });
}

afterEach(() => {
  if (completeDescriptor) Object.defineProperty(HTMLImageElement.prototype, "complete", completeDescriptor);
  if (widthDescriptor) Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", widthDescriptor);
});

describe("LoadingImage", () => {
  it("shows an image that is already cached (load fired before React attached handlers)", () => {
    stubImage(true, 640);
    render(<LoadingImage src="/menu/1-pc-chickenjoy.png" alt="Chickenjoy" />);
    expect(screen.getByAltText("Chickenjoy").className).toContain("opacity-100");
  });

  it("stays hidden until the image loads, then fades in", () => {
    stubImage(false, 0);
    render(<LoadingImage src="/menu/a.png" alt="A" />);
    const img = screen.getByAltText("A");
    expect(img.className).toContain("opacity-0");
    fireEvent.load(img);
    expect(img.className).toContain("opacity-100");
  });

  it("falls back when the image fails", () => {
    stubImage(false, 0);
    render(<LoadingImage src="/menu/missing.png" alt="Missing" fallback={<span>fallback</span>} />);
    fireEvent.error(screen.getByAltText("Missing"));
    expect(screen.getByText("fallback")).toBeTruthy();
  });

  it("resets when the src changes", () => {
    stubImage(false, 0);
    const { rerender } = render(<LoadingImage src="/menu/a.png" alt="A" />);
    fireEvent.load(screen.getByAltText("A"));
    rerender(<LoadingImage src="/menu/b.png" alt="B" />);
    expect(screen.getByAltText("B").className).toContain("opacity-0");
  });
});
