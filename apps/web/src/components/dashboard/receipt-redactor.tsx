"use client";

import { Eraser, Loader2, ShieldCheck, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { detectFields, type Detection, type DetectableField, type Rect, type TextItem } from "@/lib/receipts/detect";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { ReceiptDetectionPanel, type FormBinding } from "./receipt-detection-panel";
import { reportError } from "@/lib/monitoring/report-error";

/** A black box, as fractions (0 to 1) of the document width and height. */
export type Mask = { x: number; y: number; w: number; h: number };

const PAGE_WIDTH = 1400;
const MAX_PAGES = 8;
const MAX_HEIGHT = 18000;
const MIN_MASK = 0.006;

/** Thrown when the document is longer than what can be checked and published in full. */
class DocumentTooLongError extends Error {}

type RenderedDocument = { canvas: HTMLCanvasElement; /** Text layer of a PDF, empty for an image or a scan. */ items: TextItem[] };

/** Draws the file (every page of a PDF, stacked) on one canvas. Text hidden later is removed from the pixels, not only covered. */
async function renderDocument(file: File): Promise<RenderedDocument> {
  const pages: HTMLCanvasElement[] = [];
  // Text pieces in pixels of the stacked document, turned into fractions once its size is known.
  const rawItems: { text: string; page: number; x: number; y: number; w: number; h: number }[] = [];
  let top = 0;
  if (file.type === "application/pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    if (pdf.numPages > MAX_PAGES) throw new DocumentTooLongError();
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const scale = Math.min(PAGE_WIDTH / page.getViewport({ scale: 1 }).width, 3);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      pages.push(canvas);

      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const matrix = pdfjs.Util.transform(viewport.transform, item.transform);
        const height = Math.hypot(matrix[2], matrix[3]);
        rawItems.push({ text: item.str, page: number, x: matrix[4], y: top + matrix[5] - height, w: item.width * scale, h: height });
      }
      top += canvas.height;
    }
  } else {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(PAGE_WIDTH / bitmap.width, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    pages.push(canvas);
  }

  const width = Math.max(...pages.map((page) => page.width));
  const height = pages.reduce((sum, page) => sum + page.height, 0);
  if (height > MAX_HEIGHT) throw new DocumentTooLongError();
  const merged = document.createElement("canvas");
  merged.width = width;
  merged.height = height;
  const context = merged.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  let offset = 0;
  for (const page of pages) {
    context.drawImage(page, 0, offset);
    offset += page.height;
  }

  const items = rawItems
    .filter((item) => item.y < height)
    .map((item) => ({ text: item.text, page: item.page, rect: { x: item.x / width, y: item.y / height, w: item.w / width, h: item.h / height } }));
  return { canvas: merged, items };
}

/** Final public image: the document with every mask painted opaque black. */
function flatten(source: HTMLCanvasElement, masks: Mask[]): Promise<Blob | null> {
  const output = document.createElement("canvas");
  output.width = source.width;
  output.height = source.height;
  const context = output.getContext("2d");
  if (!context) return Promise.resolve(null);
  context.drawImage(source, 0, 0);
  context.fillStyle = "#000";
  for (const mask of masks) context.fillRect(mask.x * output.width, mask.y * output.height, mask.w * output.width, mask.h * output.height);
  return new Promise((resolve) => output.toBlob(resolve, "image/jpeg", 0.9));
}

type Props = {
  file: File | null;
  open: boolean;
  masks: Mask[];
  onMasksChange: (masks: Mask[]) => void;
  onOpenChange: (open: boolean) => void;
  /** Receives the flattened public image. */
  onApply: (image: Blob) => void;
  /** Result of the scan of this file, kept by the parent so reopening does not scan again. */
  detections: Detection[] | null;
  /** Called once with what the scan found, to fill the empty fields of the entry. */
  onScanned: (detections: Detection[]) => void;
  form: FormBinding;
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Lets the user black out the sensitive parts of a receipt, then builds the public copy from the result. */
export function ReceiptRedactor({ file, open, masks, onMasksChange, onOpenChange, onApply, detections, onScanned, form }: Props) {
  const t = useTranslations("dashboard.finance.redactor");
  const documentRef = useRef<HTMLCanvasElement | null>(null);
  const [active, setActive] = useState<DetectableField | null>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "tooLong">("loading");
  const [applying, setApplying] = useState(false);
  const [draft, setDraft] = useState<{ startX: number; startY: number; mask: Mask } | null>(null);

  const finishScan = useEffectEvent((found: Detection[]) => onScanned(found));
  const detectionList = useMemo(() => detections ?? [], [detections]);
  const detectedFields = useMemo(() => new Set(detectionList.map((entry) => entry.field)), [detectionList]);
  const labels = useTranslations("dashboard.finance.fields");

  useEffect(() => {
    if (!open || !file) return;
    let cancelled = false;
    setStatus("loading");
    renderDocument(file)
      .then(({ canvas, items }) => {
        if (cancelled) return;
        documentRef.current = canvas;
        // The scan runs before the editor shows, and only once per file.
        if (detections === null)
          finishScan(
            detectFields(
              items,
              form.parties.map(({ id, name }) => ({ id, name })),
            ),
          );
        setStatus("ready");
      })
      .catch((error) => {
        reportError("[receipt] could not render the file", error);
        if (!cancelled) setStatus(error instanceof DocumentTooLongError ? "tooLong" : "failed");
      });
    return () => {
      cancelled = true;
    };
    // The scan is decided by the file only, the detections are read once when it finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, file]);

  // The visible canvas is only a copy of the document, the masks live in the overlay above it.
  useEffect(() => {
    const source = documentRef.current;
    const view = viewRef.current;
    if (status !== "ready" || !source || !view) return;
    view.width = source.width;
    view.height = source.height;
    view.getContext("2d")?.drawImage(source, 0, 0);
  }, [status]);

  function point(event: React.PointerEvent) {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  }

  function start(event: React.PointerEvent) {
    const { x, y } = point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft({ startX: x, startY: y, mask: { x, y, w: 0, h: 0 } });
  }

  function move(event: React.PointerEvent) {
    if (!draft) return;
    const { x, y } = point(event);
    setDraft({
      ...draft,
      mask: { x: Math.min(x, draft.startX), y: Math.min(y, draft.startY), w: Math.abs(x - draft.startX), h: Math.abs(y - draft.startY) },
    });
  }

  function end() {
    if (draft && draft.mask.w > MIN_MASK && draft.mask.h > MIN_MASK) onMasksChange([...masks, draft.mask]);
    setDraft(null);
  }

  async function apply() {
    const source = documentRef.current;
    if (!source) return;
    setApplying(true);
    const image = await flatten(source, masks);
    setApplying(false);
    if (!image) {
      setStatus("failed");
      return;
    }
    onApply(image);
    onOpenChange(false);
  }

  const shown = draft ? [...masks, draft.mask] : masks;
  const boxStyle = (rect: Rect) => ({ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("lead")}</DialogDescription>
        </DialogHeader>

        {status === "loading" ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            {t("scanningFile")}
          </div>
        ) : null}
        {status === "failed" || status === "tooLong" ? (
          <p role="alert" className="py-10 text-center text-sm text-destructive">
            {t(status === "tooLong" ? "tooLong" : "failed")}
          </p>
        ) : null}

        {status === "ready" ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="max-h-[62vh] overflow-auto rounded-lg border border-border bg-muted">
              <div className="relative mx-auto w-full max-w-3xl touch-none select-none">
                <canvas ref={viewRef} className="block h-auto w-full" aria-hidden="true" />
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {detectionList.flatMap((entry) =>
                    entry.rects.map((rect, index) => (
                      <div
                        key={`${entry.field}-${index}`}
                        style={boxStyle(rect)}
                        className={cn(
                          "absolute rounded-sm border-2 border-primary bg-primary/15 transition-all",
                          active === entry.field && "z-10 bg-primary/30 ring-4 ring-primary/40",
                          active && active !== entry.field && "opacity-40",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute -top-5 rounded bg-primary px-1.5 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap text-primary-foreground",
                            rect.x > 0.55 ? "right-0" : "left-0",
                          )}
                        >
                          {labels(entry.field === "partyId" ? "party" : entry.field)}
                        </span>
                      </div>
                    )),
                  )}
                </div>
                <div
                  ref={overlayRef}
                  className="absolute inset-0 cursor-crosshair"
                  onPointerDown={start}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={() => setDraft(null)}
                >
                  {shown.map((mask, index) =>
                    index < masks.length ? (
                      <button
                        key={index}
                        type="button"
                        style={boxStyle(mask)}
                        aria-label={t("removeMask")}
                        title={t("removeMask")}
                        className="absolute cursor-pointer bg-black outline-offset-2 transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-ring"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={() => onMasksChange(masks.filter((_, position) => position !== index))}
                      />
                    ) : (
                      <div key="draft" style={boxStyle(mask)} className="absolute bg-black/60" />
                    ),
                  )}
                </div>
              </div>
            </div>
            <ReceiptDetectionPanel form={form} detected={detectedFields} scanning={false} onActiveChange={setActive} />
          </div>
        ) : null}

        <DialogFooter className="items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={masks.length === 0} onClick={() => onMasksChange(masks.slice(0, -1))}>
              <Undo2 aria-hidden="true" />
              {t("undo")}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={masks.length === 0} onClick={() => onMasksChange([])}>
              <Eraser aria-hidden="true" />
              {t("clear")}
            </Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {t("count", { count: masks.length })}
            </span>
          </div>
          <Button type="button" disabled={status !== "ready" || applying} onClick={apply}>
            {applying ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
            {applying ? t("applying") : t("apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
