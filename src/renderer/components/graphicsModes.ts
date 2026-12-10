import type { OptimusMode } from "../types";

export const MODE_CARDS: {
  id: OptimusMode;
  title: string;
  blurb: string;
  detail: string;
}[] = [
  {
    id: "integrated",
    title: "Battery",
    blurb: "iGPU only",
    detail: "Best battery life. NVIDIA stays off.",
  },
  {
    id: "hybrid",
    title: "Hybrid",
    blurb: "iGPU + NVIDIA on demand",
    detail: "Desktop on iGPU. Games can use NVIDIA.",
  },
  {
    id: "nvidia",
    title: "Performance",
    blurb: "NVIDIA GPU",
    detail: "Full NVIDIA power. Uses more battery.",
  },
];

export function modeLabel(mode: OptimusMode | null | undefined): string {
  if (mode === "integrated") return "Battery (iGPU)";
  if (mode === "hybrid") return "Hybrid";
  if (mode === "nvidia") return "Performance (NVIDIA)";
  return "Unknown";
}
