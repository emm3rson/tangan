import { describe, expect, it } from "vitest";
import {
  clamp,
  hexToRgb,
  hslString,
  hslToRgb,
  rgbString,
  rgbToHex,
  rgbToHsl,
} from "./colors";
import {
  clientToNormalized,
  computeContentRect,
  sampleNeighborhood,
  type ImageBuffer,
} from "./sampling";

describe("palette color math", () => {
  it("clamps values to bounds", () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(5, 0, 10)).toBe(5);
  });

  it("converts between RGB and HEX", () => {
    expect(rgbToHex({ r: 255, g: 128, b: 0 })).toBe("#FF8000");
    expect(hexToRgb("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
    expect(hexToRgb("00ff00")).toEqual({ r: 0, g: 255, b: 0 });
    expect(hexToRgb("not-a-hex")).toBeNull();
  });

  it("converts between RGB and HSL", () => {
    expect(rgbToHsl({ r: 0, g: 255, b: 0 })).toEqual({ h: 120, s: 100, l: 50 });
    expect(hslToRgb({ h: 240, s: 100, l: 50 })).toEqual({ r: 0, g: 0, b: 255 });
    expect(hslToRgb({ h: 0, s: 0, l: 50 })).toEqual({ r: 128, g: 128, b: 128 });
    expect(rgbString({ r: 10.4, g: 20.6, b: 30 })).toBe("rgb(10, 21, 30)");
    expect(hslString({ r: 255, g: 0, b: 0 })).toBe("hsl(0, 100%, 50%)");
  });
});

describe("palette sampling", () => {
  it("computes letterboxed content rects", () => {
    expect(computeContentRect(400, 200, 100, 100)).toEqual({
      left: 100,
      top: 0,
      width: 200,
      height: 200,
    });
    expect(computeContentRect(200, 400, 100, 100)).toEqual({
      left: 0,
      top: 100,
      width: 200,
      height: 200,
    });
  });

  it("clamps client coordinates and guards against zero-sized content rects", () => {
    const content = { left: 10, top: 20, width: 100, height: 200 };
    expect(clientToNormalized(0, 0, content, 60, 120)).toEqual({
      nx: 0.5,
      ny: 0.5,
    });
    expect(clientToNormalized(0, 0, content, -50, 999)).toEqual({
      nx: 0,
      ny: 1,
    });
    expect(
      clientToNormalized(
        0,
        0,
        { left: 0, top: 0, width: 0, height: 0 },
        50,
        50,
      ),
    ).toEqual({
      nx: 0,
      ny: 0,
    });
  });

  it("samples visible pixels and returns null when fully transparent", () => {
    const opaque: ImageBuffer = {
      width: 2,
      height: 2,
      data: new Uint8ClampedArray([
        200, 100, 50, 255, 200, 100, 50, 255, 200, 100, 50, 255, 200, 100, 50,
        255,
      ]),
    };
    expect(sampleNeighborhood(opaque, 0.5, 0.5)).toEqual({
      r: 200,
      g: 100,
      b: 50,
    });

    const transparent: ImageBuffer = {
      width: 2,
      height: 2,
      data: new Uint8ClampedArray(16),
    };
    expect(sampleNeighborhood(transparent, 0.5, 0.5)).toBeNull();
  });
});
