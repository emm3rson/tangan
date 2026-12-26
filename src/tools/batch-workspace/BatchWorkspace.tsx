import { useRef, useState } from "react";
import {
  Button,
  ProgressBar,
  Segmented,
  Slider,
  StepSlider,
} from "@/components/ui";
import { FolderIcon, RotateCcwIcon } from "@/components/ui/icons";
import { Completion, BeforeAfter } from "@/components/processing/Completion";
import {
  DropZone,
  ExportLocation,
  FileListHeader,
  FileRow,
  ResizePanel,
} from "@/components/workspace";
import {
  desktop,
  type BatchResult,
  type ImageFormat,
  type InputFile,
  type PngOptimizationLevel,
  type ProgressHandler,
  type ResizeOptions,
} from "@/services/tauri";
import { useSettings } from "@/app/providers/SettingsProvider";
import { appendUniqueByPath, getErrorMessage } from "../shared/file-utils";

type Phase = "empty" | "editing" | "processing" | "done";

const PNG_LEVEL_OPTIONS: Array<{ value: PngOptimizationLevel; label: string }> =
  [
    { value: "fast", label: "Fast" },
    { value: "balanced", label: "Balanced" },
    { value: "max", label: "Max" },
  ];

export function BatchWorkspace({ mode }: { mode: "convert" | "compress" }) {
  const { exportPath, chooseExportPath, tool, setToolPrefs } = useSettings();
  const [phase, setPhase] = useState<Phase>("empty");
  const [files, setFiles] = useState<InputFile[]>([]);
  const [format, setFormat] = useState<ImageFormat>(
    tool.imageConverter?.lastFormat ?? "webp",
  );
  const [quality, setQuality] = useState(
    mode === "convert"
      ? (tool.imageConverter?.quality ?? 82)
      : (tool.imageCompressor?.quality ?? 78),
  );
  const [pngLevel, setPngLevel] = useState<PngOptimizationLevel>(
    mode === "convert"
      ? (tool.imageConverter?.pngLevel ?? "balanced")
      : (tool.imageCompressor?.pngLevel ?? "balanced"),
  );
  const [resize, setResize] = useState<ResizeOptions>({ mode: "original" });
  const [batchProgress, setBatchProgress] = useState({
    completed: 0,
    total: 0,
  });
  const [result, setResult] = useState<
    BatchResult & {
      destination: string;
      format: ImageFormat;
    }
  >();
  const [error, setError] = useState<string>();
  const intakeGenerationRef = useRef(0);
  const phaseRef = useRef<Phase>("empty");

  const updatePhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };
  const intakeIsActive = () =>
    phaseRef.current !== "processing" && phaseRef.current !== "done";

  const changeFormat = (next: ImageFormat) => {
    setFormat(next);
    setToolPrefs("imageConverter", { lastFormat: next });
  };

  const changeQuality = (next: number) => {
    setQuality(next);
    setToolPrefs(mode === "convert" ? "imageConverter" : "imageCompressor", {
      quality: next,
    });
  };

  const changePngLevel = (next: PngOptimizationLevel) => {
    setPngLevel(next);
    setToolPrefs(mode === "convert" ? "imageConverter" : "imageCompressor", {
      pngLevel: next,
    });
  };

  const addFiles = async (paths?: string[]) => {
    if (!intakeIsActive()) return;
    const intakeGeneration = intakeGenerationRef.current;
    try {
      const selected = paths ?? (await desktop.pickFiles(mode));
      if (
        selected.length === 0 ||
        intakeGeneration !== intakeGenerationRef.current ||
        !intakeIsActive()
      )
        return;
      const inspected = await desktop.inspectFiles(selected);
      if (intakeGeneration !== intakeGenerationRef.current || !intakeIsActive())
        return;
      if (inspected.length === 0) return;
      const processedInspected = inspected.map((file) => {
        if (mode === "compress" && file.extension.toLowerCase() === "svg") {
          return {
            ...file,
            status: "invalid" as const,
            error: "SVG is not supported in Compress Images",
          };
        }
        return file;
      });
      setFiles((prev) => appendUniqueByPath(prev, processedInspected));
      setError(undefined);
      updatePhase("editing");
    } catch (e) {
      if (
        intakeGeneration === intakeGenerationRef.current &&
        intakeIsActive()
      ) {
        setError(getErrorMessage(e));
      }
    }
  };

  const reset = () => {
    intakeGenerationRef.current += 1;
    setFiles([]);
    setBatchProgress({ completed: 0, total: 0 });
    setResult(undefined);
    setError(undefined);
    updatePhase("empty");
  };

  const removeFile = (path: string) => {
    const next = files.filter((item) => item.path !== path);
    setFiles(next);
    if (next.length === 0) {
      reset();
    }
  };

  const process = async () => {
    const paths = validFiles.map((file) => file.path);
    if (paths.length === 0) {
      setError("No supported images to process.");
      return;
    }
    const onProgress: ProgressHandler = ({ completed, total }) => {
      setBatchProgress((current) =>
        current.completed >= completed ? current : { completed, total },
      );
    };

    try {
      const destination = exportPath || (await chooseExportPath());
      if (!destination) return;
      setError(undefined);
      updatePhase("processing");
      setBatchProgress({ completed: 0, total: paths.length });
      const next =
        mode === "convert"
          ? await desktop.convertImages(
              {
                files: paths,
                outputDirectory: destination,
                outputFormat: format,
                quality: format === "png" ? undefined : quality,
                pngLevel: format === "png" ? pngLevel : undefined,
                resize,
              },
              onProgress,
            )
          : await desktop.compressImages(
              {
                files: paths,
                outputDirectory: destination,
                quality,
                pngLevel,
                resize,
              },
              onProgress,
            );
      setResult({ ...next, destination, format });
      updatePhase("done");
    } catch (e) {
      updatePhase("editing");
      setError(getErrorMessage(e));
    }
  };

  const validFiles = files.filter((file) => file.status === "ready");
  const targetFiles =
    validFiles.length > 0
      ? validFiles
      : files.filter((file) => file.extension.toLowerCase() !== "svg");
  const hasPng = targetFiles.some(
    (file) => file.extension.toLowerCase() === "png",
  );
  const hasLossy = targetFiles.some((file) => {
    const ext = file.extension.toLowerCase();
    return ext === "jpg" || ext === "jpeg" || ext === "webp";
  });
  const showCompressQuality = hasLossy || !hasPng;
  const showCompressPng = hasPng;

  if (phase === "empty") {
    return (
      <div className="mx-auto max-w-[560px] pt-6">
        {error && (
          <div
            role="alert"
            className="mb-3.5 rounded-[var(--radius)] border border-danger/25 bg-danger-surface/70 px-4 py-3 text-[13px] text-danger"
          >
            {error}
          </div>
        )}
        <DropZone
          onAdd={addFiles}
          hint={
            mode === "convert"
              ? "Supports PNG, JPG, WebP and SVG. Drop a folder to add every image directly inside it."
              : "PNG, JPG and WebP keep their original format. PNG is optimized losslessly, JPG and WebP use the quality slider. Everything runs on your machine."
          }
        />
      </div>
    );
  }

  if (phase === "done" && result) {
    const failures = result.items.filter((item) => !item.success);
    const isAllFailed = result.succeeded === 0;
    const isPartial = result.succeeded > 0 && failures.length > 0;
    const status = isAllFailed ? "error" : isPartial ? "warning" : "success";

    const before = result.items
      .filter((item) => item.success)
      .reduce((sum, item) => sum + item.originalSize, 0);
    const after = result.items.reduce(
      (sum, item) => sum + (item.outputSize ?? 0),
      0,
    );

    const headline = isAllFailed
      ? mode === "convert"
        ? "No files converted"
        : "No files compressed"
      : mode === "convert"
        ? `${result.succeeded} ${result.succeeded === 1 ? "file" : "files"} converted to ${result.format.toUpperCase()}`
        : `${result.succeeded} ${result.succeeded === 1 ? "file" : "files"} compressed`;

    return (
      <div className="mx-auto max-w-[760px]">
        <Completion
          status={status}
          headline={headline}
          metrics={
            isAllFailed ? null : mode === "compress" ? (
              <BeforeAfter before={before} after={after} />
            ) : (
              <p className="font-mono text-[13px] text-muted-foreground">
                Saved to{" "}
                <span className="text-foreground">{result.destination}</span>
              </p>
            )
          }
          failures={failures}
          actions={
            isAllFailed ? (
              <Button
                variant="primary"
                icon={<RotateCcwIcon size={15} />}
                onClick={reset}
              >
                Try again
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  icon={<FolderIcon size={15} />}
                  onClick={() => void desktop.openFolder(result.destination)}
                >
                  Open destination folder
                </Button>
                <Button
                  variant={isPartial ? "secondary" : "primary"}
                  icon={<RotateCcwIcon size={15} />}
                  onClick={reset}
                >
                  {isPartial ? "Done" : "Process more files"}
                </Button>
              </>
            )
          }
        />
      </div>
    );
  }

  const readyCount = validFiles.length;
  const { completed, total } = batchProgress;
  const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
  const skipped = files.length - readyCount;
  const firstSized =
    validFiles.find((file) => file.width > 0 && file.height > 0) ??
    files.find((file) => file.width > 0 && file.height > 0);
  const sourceSize = firstSized
    ? { width: firstSized.width, height: firstSized.height }
    : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <section>
        {phase !== "processing" ? (
          <FileListHeader
            count={files.length}
            onAddMore={addFiles}
            onClear={reset}
          />
        ) : (
          <div
            className="mb-3.5"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13.5px] font-medium">
                Processing {Math.min(completed + 1, total)} of {total}
              </span>
              <span className="font-mono text-[12px] text-muted-foreground">
                {progress}%
              </span>
            </div>
            <ProgressBar value={progress} />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-3.5 rounded-[var(--radius)] border border-danger/25 bg-danger-surface/70 px-4 py-3 text-[13px] text-danger"
          >
            {error}
          </div>
        )}

        {phase !== "processing" && skipped > 0 && (
          <p className="mb-3.5 text-[12.5px] text-muted-foreground">
            {skipped} unsupported {skipped === 1 ? "file" : "files"} excluded
            from export
          </p>
        )}

        <div className="rounded-[var(--radius)] border border-border bg-card p-1.5 space-y-0.5 max-h-[440px] overflow-y-auto">
          {files.map((file) => (
            <FileRow
              key={file.path}
              file={file}
              status={file.status === "invalid" ? "failed" : "idle"}
              error={file.status === "invalid" ? file.error : undefined}
              onRemove={
                phase === "processing" ? undefined : () => removeFile(file.path)
              }
            />
          ))}
        </div>
      </section>

      <aside className="lg:sticky lg:top-20 space-y-5">
        {mode === "convert" ? (
          <div className="rounded-[var(--radius-lg)] border border-border-strong bg-card p-4 space-y-4">
            <div>
              <span className="block text-[13px] font-medium mb-2.5">
                Output format
              </span>
              <Segmented
                value={format}
                onChange={changeFormat}
                options={[
                  { value: "png", label: "PNG" },
                  { value: "jpeg", label: "JPG" },
                  { value: "webp", label: "WebP" },
                ]}
              />
              <p className="mt-2.5 text-[12.5px] text-muted-foreground leading-relaxed">
                {format === "png"
                  ? "Lossless. Best for graphics and transparency."
                  : format === "jpeg"
                    ? "Lossy. Smallest for photos without transparency."
                    : "Lossy with alpha. Modern balance of size and quality."}
              </p>
            </div>

            {format === "png" ? (
              <div className="pt-3.5 border-t border-border">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-medium">
                    PNG Optimization
                  </span>
                  <span className="font-mono text-[14px] font-medium capitalize text-foreground">
                    {pngLevel === "max"
                      ? "Max"
                      : pngLevel === "balanced"
                        ? "Balanced"
                        : "Fast"}
                  </span>
                </div>
                <div className="mt-3">
                  <StepSlider
                    value={pngLevel}
                    onChange={changePngLevel}
                    options={PNG_LEVEL_OPTIONS}
                    ariaLabel="PNG Optimization Level"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10.5px] text-subtle-foreground">
                    <span>fast</span>
                    <span>deep</span>
                  </div>
                </div>
                <p className="mt-2.5 text-[12.5px] text-muted-foreground leading-relaxed">
                  {pngLevel === "fast"
                    ? "Quick single-pass optimization. Ideal for large batches."
                    : pngLevel === "max"
                      ? "Maximum lossless compression trials. Takes slightly longer."
                      : "Balanced lossless optimization. Recommended for most images."}
                </p>
              </div>
            ) : (
              <div className="pt-3.5 border-t border-border">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-medium">Quality</span>
                  <span className="font-mono text-[22px] font-medium">
                    {quality}
                  </span>
                </div>
                <div className="mt-3">
                  <Slider
                    value={quality}
                    onChange={changeQuality}
                    min={40}
                    ariaLabel="Quality"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10.5px] text-subtle-foreground">
                    <span>max compression</span>
                    <span>near-lossless</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-[var(--radius-lg)] border border-border-strong bg-card p-4 space-y-4">
            {showCompressQuality && (
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-medium">
                    {showCompressPng ? "JPG & WebP Quality" : "Quality"}
                  </span>
                  <span className="font-mono text-[22px] font-medium">
                    {quality}
                  </span>
                </div>
                <div className="mt-3.5">
                  <Slider
                    value={quality}
                    onChange={changeQuality}
                    min={30}
                    ariaLabel={
                      showCompressPng ? "JPG & WebP Quality" : "Quality"
                    }
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10.5px] text-subtle-foreground">
                    <span>max compression</span>
                    <span>near-lossless</span>
                  </div>
                </div>
                {!showCompressPng && (
                  <p className="mt-3 text-[12.5px] text-muted-foreground leading-relaxed">
                    Lossy compression for JPG and WebP files.
                  </p>
                )}
              </div>
            )}

            {showCompressQuality && showCompressPng && (
              <div className="border-t border-border" />
            )}

            {showCompressPng && (
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-medium">
                    {showCompressQuality
                      ? "PNG Optimization"
                      : "Optimization Level"}
                  </span>
                  <span className="font-mono text-[14px] font-medium capitalize text-foreground">
                    {pngLevel === "max"
                      ? "Max"
                      : pngLevel === "balanced"
                        ? "Balanced"
                        : "Fast"}
                  </span>
                </div>
                <div className="mt-3">
                  <StepSlider
                    value={pngLevel}
                    onChange={changePngLevel}
                    options={PNG_LEVEL_OPTIONS}
                    ariaLabel="PNG Optimization Level"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10.5px] text-subtle-foreground">
                    <span>fast</span>
                    <span>deep</span>
                  </div>
                </div>
                <p className="mt-2.5 text-[12.5px] text-muted-foreground leading-relaxed">
                  {pngLevel === "fast"
                    ? "Lossless quick pass. Ideal for large PNG batches."
                    : pngLevel === "max"
                      ? "Lossless maximum compression trials. Takes slightly longer."
                      : "Lossless balanced optimization. Recommended for most images."}
                </p>
              </div>
            )}
          </div>
        )}

        <ResizePanel
          value={resize}
          onChange={setResize}
          sourceSize={sourceSize}
        />

        <ExportLocation path={exportPath} onChange={chooseExportPath} />

        <Button
          variant="primary"
          className="w-full h-11"
          disabled={phase === "processing" || files.length === 0}
          onClick={process}
        >
          {phase === "processing"
            ? "Processing…"
            : `${mode === "convert" ? "Export" : "Compress"} ${files.length} ${files.length === 1 ? "file" : "files"}`}
        </Button>
      </aside>
    </div>
  );
}
