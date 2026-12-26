import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders, resetMockTauri } from "@/test/setup";
import { toolById } from "../registry";
import { ImageConverter, imageConverterDefinition } from "./index";

beforeEach(() => {
  resetMockTauri();
  localStorage.clear();
});

describe("ImageConverter", () => {
  it("registers the convert tool definition", () => {
    expect(imageConverterDefinition.id).toBe("convert");
    expect(toolById("convert")).toBe(imageConverterDefinition);
  });

  it("renders the convert batch workspace drop zone", () => {
    renderWithProviders(<ImageConverter />);
    expect(screen.getByText("Drop images here")).toBeInTheDocument();
    expect(
      screen.getByText(/Supports PNG, JPG, WebP and SVG/i),
    ).toBeInTheDocument();
  });
});
