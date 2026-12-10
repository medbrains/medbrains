import { Box, Group, Stack, Text } from "@mantine/core";
import { IconArrowBackUp, IconDownload, IconTrash } from "@tabler/icons-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { Badge, Button, Modal, SegmentedControl, Select, toast } from "@/components/ui";
import {
  redrawSketchCanvas,
  SKETCH_TEMPLATES,
  type SketchPenTone,
  type SketchPoint,
  type SketchStroke,
  type SketchTemplateId,
} from "./clinical-sketch-templates";

const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 340;

/** Converts a DOM pointer event into scaled canvas coordinates + stylus pressure. */
function toCanvasPoint(
  canvas: HTMLCanvasElement | null,
  e: PointerEvent<HTMLCanvasElement>,
): SketchPoint {
  if (!canvas) return { x: 0, y: 0, pressure: 0.5 };
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top) * scaleY,
    pressure: e.pressure > 0 ? e.pressure : 0.5,
  };
}

/** Top toolbar with clinical template selector, semantic pen tone, and stroke width controls. */
function SketchToolbar({
  template,
  penTone,
  penWidth,
  onTemplate,
  onTone,
  onWidth,
}: {
  template: SketchTemplateId;
  penTone: SketchPenTone;
  penWidth: string;
  onTemplate: (t: SketchTemplateId) => void;
  onTone: (t: SketchPenTone) => void;
  onWidth: (w: string) => void;
}) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs">
      <Select
        aria-label="Clinical body map template"
        data={SKETCH_TEMPLATES}
        value={template}
        onChange={(v) => onTemplate((v as SketchTemplateId) ?? "blank")}
        style={{ minWidth: 240 }}
      />
      <SegmentedControl
        aria-label="Pen color"
        size="xs"
        value={penTone}
        onChange={(v) => onTone(v as SketchPenTone)}
        data={[
          { value: "danger", label: "Lesion" },
          { value: "primary", label: "Vessel" },
          { value: "ink", label: "Note" },
          { value: "success", label: "Margin" },
        ]}
      />
      <SegmentedControl
        aria-label="Stroke width"
        size="xs"
        value={penWidth}
        onChange={onWidth}
        data={[
          { value: "2", label: "Fine" },
          { value: "3", label: "Med" },
          { value: "6", label: "Bold" },
        ]}
      />
    </Group>
  );
}

/** Bottom action bar with stroke count, undo, clear, and PNG export buttons. */
function SketchFooter({
  strokeCount,
  onUndo,
  onClear,
  onExport,
}: {
  strokeCount: number;
  onUndo: () => void;
  onClear: () => void;
  onExport: () => void;
}) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs">
      <Group gap="xs">
        <Badge tone="neutral" size="xs">
          Apple Pencil / Stylus / Touch / Mouse
        </Badge>
        <Text size="xs" c="dimmed">
          Strokes: {strokeCount}
        </Text>
      </Group>
      <Group gap="xs">
        <Button
          size="xs"
          tone="secondary"
          leftSection={<IconArrowBackUp size={16} />}
          disabled={strokeCount === 0}
          onClick={onUndo}
        >
          Undo
        </Button>
        <Button
          size="xs"
          tone="secondary"
          leftSection={<IconTrash size={16} />}
          disabled={strokeCount === 0}
          onClick={onClear}
        >
          Clear
        </Button>
        <Button
          size="xs"
          tone="primary"
          leftSection={<IconDownload size={16} />}
          onClick={onExport}
        >
          Export PNG
        </Button>
      </Group>
    </Group>
  );
}

/** Exports the current canvas as a PNG download or passes the data URL to `onSavePng`. */
function exportSketchCanvas(
  canvas: HTMLCanvasElement | null,
  template: SketchTemplateId,
  onSavePng?: (dataUrl: string, template: SketchTemplateId) => void,
): void {
  if (!canvas) return;
  const dataUrl = canvas.toDataURL("image/png");
  if (onSavePng) {
    onSavePng(dataUrl, template);
  } else {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `clinical-sketch-${template}.png`;
    link.click();
  }
  toast.success("Clinical sketch exported as PNG.", { title: "Sketch saved" });
}

interface Props {
  opened: boolean;
  onClose: () => void;
  defaultTemplate?: SketchTemplateId;
  onSavePng?: (dataUrl: string, template: SketchTemplateId) => void;
}

/** Appends a pointer coordinate to the active sketch stroke. */
function appendSketchPoint(prev: SketchStroke[], pt: SketchPoint): SketchStroke[] {
  const last = prev.at(-1);
  if (!last) return prev;
  return [...prev.slice(0, -1), { ...last, points: [...last.points, pt] }];
}

/**
 * 2D Stylus / Apple Pencil Clinical Sketch Canvas modal (`MB-284`).
 * Uses HTML5 Pointer Events with pressure-sensitive stroke width, anatomical templates,
 * undo/clear stack, and PNG export.
 */
export function ClinicalSketchModal({
  opened,
  onClose,
  defaultTemplate = "eye_fundus",
  onSavePng,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [template, setTemplate] = useState<SketchTemplateId>(defaultTemplate);
  const [penTone, setPenTone] = useState<SketchPenTone>("danger");
  const [penWidth, setPenWidth] = useState<string>("3");
  const [strokes, setStrokes] = useState<SketchStroke[]>([]);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (opened && canvasRef.current) redrawSketchCanvas(canvasRef.current, template, strokes);
  }, [opened, template, strokes]);

  /** Begins a new pressure-sensitive stylus stroke on pointer down. */
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const pt = toCanvasPoint(canvasRef.current, e);
    setStrokes((prev) => [
      ...prev,
      { tone: penTone, baseWidth: Number(penWidth), points: [pt, { ...pt, x: pt.x + 0.1 }] },
    ]);
  };
  /** Appends points to the active stylus stroke while dragging. */
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drawingRef.current)
      setStrokes((prev) => appendSketchPoint(prev, toCanvasPoint(canvasRef.current, e)));
  };
  /** Ends the active stylus stroke when the pointer lifts or leaves. */
  const onStop = () => {
    drawingRef.current = false;
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Clinical 2D Stylus Sketch" size="xl">
      <Stack gap="sm">
        <SketchToolbar
          template={template}
          penTone={penTone}
          penWidth={penWidth}
          onTemplate={setTemplate}
          onTone={setPenTone}
          onWidth={setPenWidth}
        />
        <Box
          style={{
            border: "1px solid var(--mb-border)",
            borderRadius: "var(--mantine-radius-sm)",
            overflow: "hidden",
          }}
        >
          <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            aria-label="Clinical stylus sketch canvas"
            style={{
              width: "100%",
              height: "auto",
              display: "block",
              touchAction: "none",
              cursor: "crosshair",
            }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onStop}
            onPointerCancel={onStop}
          />
        </Box>
        <SketchFooter
          strokeCount={strokes.length}
          onUndo={() => setStrokes((prev) => prev.slice(0, -1))}
          onClear={() => setStrokes([])}
          onExport={() => exportSketchCanvas(canvasRef.current, template, onSavePng)}
        />
      </Stack>
    </Modal>
  );
}
