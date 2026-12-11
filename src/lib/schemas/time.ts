import { z } from "zod";

/** Canonical rational frame rate matching Rust `domain::time::RationalFps`. */
export const RationalFpsSchema = z.object({
  num: z.number().int().positive(),
  den: z.number().int().positive(),
});

export type RationalFps = z.infer<typeof RationalFpsSchema>;

export function formatAspectLabel(width: number, height: number): string {
  if (width === height) return "1:1";
  if (width < height) return "9:16";
  return "16:9";
}

export function formatFpsLabel(fps: RationalFps): string {
  return fps.den === 1 ? `${fps.num} fps` : `${(fps.num / fps.den).toFixed(2)} fps`;
}
