import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders, resetMockTauri } from "@/test/setup";
import { toolById } from "../registry";
import { ImageCompressor, imageCompressorDefinition } from "./index";

beforeEach(() => {
  resetMockTauri();
  localStorage.clear();
});

describe("ImageCompressor", () => {
  it("registers the compress tool definition", () => {
    expect(imageCompressorDefinition.id).toBe("compress");
    expect(toolById("compress")).toBe(imageCompressorDefinition);
  });

  it("renders the compress batch workspace drop zone", () => {
    renderWithProviders(<ImageCompressor />);
    expect(screen.getByText("Drop images here")).toBeInTheDocument();
    expect(screen.getByText(/keep their original format/i)).toBeInTheDocument();
  });
});
