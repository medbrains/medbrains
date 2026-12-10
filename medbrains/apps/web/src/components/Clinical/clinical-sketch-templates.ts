/**
 * Clinical 2D stylus sketch canvas templates & stroke renderer (`MB-284`).
 * Resolves all colors from `--mb-*` / Mantine CSS tokens at draw time (zero raw hex literals).
 */

export type SketchTemplateId = "eye_fundus" | "derm_body" | "ortho_spine" | "ent" | "blank";

export type SketchPenTone = "ink" | "primary" | "danger" | "success" | "warning";

export interface SketchPoint {
  x: number;
  y: number;
  pressure: number;
}

export interface SketchStroke {
  tone: SketchPenTone;
  baseWidth: number;
  points: SketchPoint[];
}

export const SKETCH_TEMPLATES: Array<{ value: SketchTemplateId; label: string }> = [
  { value: "eye_fundus", label: "Eye Fundus / Anterior (OD & OS)" },
  { value: "derm_body", label: "Dermatology Body Map" },
  { value: "ortho_spine", label: "Ortho Spine & Major Joints" },
  { value: "ent", label: "ENT Tympanic Membrane & Pharynx" },
  { value: "blank", label: "Blank Clinical Canvas" },
];

const TONE_CSS_VAR: Record<SketchPenTone, string> = {
  ink: "--mb-ink",
  primary: "--mb-primary",
  danger: "--mb-danger",
  success: "--mb-success",
  warning: "--mb-warning",
};

/** Resolves a CSS custom property from `:root` with a safe computed fallback. */
export function resolveTokenColor(varName: string): string {
  if (typeof window === "undefined") return "currentColor";
  const style = window.getComputedStyle(document.documentElement);
  const direct = style.getPropertyValue(varName).trim();
  if (direct) return direct;
  return style.getPropertyValue("--mantine-color-text").trim() || "CanvasText";
}

/** Draws a clinical anatomical template guide onto a 2D canvas context. */
export function drawClinicalTemplate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  template: SketchTemplateId,
): void {
  const guide = resolveTokenColor("--mb-muted");
  ctx.save();
  ctx.strokeStyle = guide;
  ctx.fillStyle = guide;
  ctx.lineWidth = 1.5;
  ctx.font = "12px sans-serif";

  if (template === "eye_fundus") {
    for (const [cx, label] of [
      [w * 0.28, "OD (Right Eye)"],
      [w * 0.72, "OS (Left Eye)"],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, Math.min(w * 0.17, h * 0.34), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(label, cx - 44, 24);
    }
  } else if (template === "derm_body") {
    for (const [cx, label] of [
      [w * 0.28, "Anterior"],
      [w * 0.72, "Posterior"],
    ] as const) {
      ctx.fillText(label, cx - 24, 24);
      ctx.beginPath();
      ctx.arc(cx, 62, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeRect(cx - 26, 84, 52, 96);
      ctx.strokeRect(cx - 46, 86, 18, 80);
      ctx.strokeRect(cx + 28, 86, 18, 80);
      ctx.strokeRect(cx - 24, 184, 20, 108);
      ctx.strokeRect(cx + 4, 184, 20, 108);
    }
  } else if (template === "ortho_spine") {
    ctx.fillText("Spine (C / T / L)", w * 0.14, 24);
    for (let i = 0; i < 10; i++) {
      ctx.strokeRect(w * 0.2 - 14, 42 + i * 26, 28, 20);
    }
    ctx.fillText("Right / Left Joint", w * 0.58, 24);
    ctx.beginPath();
    ctx.arc(w * 0.62, h * 0.45, 36, 0, Math.PI * 2);
    ctx.moveTo(w * 0.86, h * 0.45);
    ctx.arc(w * 0.82, h * 0.45, 36, 0, Math.PI * 2);
    ctx.stroke();
  } else if (template === "ent") {
    ctx.fillText("Right TM", w * 0.22, 24);
    ctx.fillText("Left TM", w * 0.7, 24);
    for (const cx of [w * 0.26, w * 0.74]) {
      ctx.beginPath();
      ctx.arc(cx, h * 0.5, 58, 0, Math.PI * 2);
      ctx.moveTo(cx, h * 0.5 - 40);
      ctx.lineTo(cx, h * 0.5 + 10);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Clears the canvas, paints the background & clinical template, and replays all stylus strokes. */
export function redrawSketchCanvas(
  canvas: HTMLCanvasElement,
  template: SketchTemplateId,
  strokes: SketchStroke[],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = resolveTokenColor("--mb-paper");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawClinicalTemplate(ctx, canvas.width, canvas.height, template);

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = resolveTokenColor(TONE_CSS_VAR[stroke.tone]);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 1; i < stroke.points.length; i++) {
      const prev = stroke.points[i - 1];
      const curr = stroke.points[i];
      if (!prev || !curr) continue;
      ctx.lineWidth = Math.max(1, stroke.baseWidth * (0.5 + curr.pressure));
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}
