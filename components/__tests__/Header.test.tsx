/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Header } from "../Header";
import { ThemeProvider } from "../providers/ThemeProvider";

vi.mock("next/image", () => ({
  default: (props: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={props.alt} src={props.src} data-testid="armstrong-logo" />
  ),
}));

function renderHeader() {
  return render(
    <ThemeProvider>
      <Header />
    </ThemeProvider>,
  );
}

describe("Header", () => {
  it("renders the Armstrong Invest logo in light and dark versions", () => {
    renderHeader();
    const logo = screen.getByRole("img", { name: "Armstrong Invest" });
    const srcs = Array.from(logo.querySelectorAll("img")).map((img) => img.getAttribute("src"));
    expect(srcs).toEqual(["/armstrong-invest-logo.svg", "/armstrong-invest-logo-dark.svg"]);
  });

  it("renders theme toggle", () => {
    renderHeader();
    expect(screen.getByRole("button", { name: /toggle theme|switch to/i })).toBeTruthy();
  });
});
