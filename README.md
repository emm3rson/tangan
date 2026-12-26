# Tangan

Tangan is a local-first Windows desktop utility application built with Tauri 2, Rust, and React. It brings together essential media conversion, compression, and extraction utilities into one unified interface where files never leave your machine.

## Core Capabilities

Tangan includes eight focused utilities:

- **Image Converter**: Convert PNG, JPG, WebP, or SVG inputs to PNG, JPG, or WebP with aspect-preserving resizing and format-aware encoding.
- **Trace to SVG**: Vectorize PNG, JPG, and WebP artwork locally with VTracer, with comparison preview, color or black-and-white output, detail presets, and optional curve smoothing. Limited to 4 million pixels; best for logos, icons, and illustrations.
- **Image Compressor**: Format-aware reduction using lossless `oxipng` for PNG and calibrated quality encoding for JPG and WebP.
- **Web Logo Pack**: Generate multi-resolution `favicon.ico` (16, 32, 48 px), PNG favicons (16x16, 32x32, 192x192, 512x512), `apple-touch-icon.png` (180x180), and an HTML snippet from a square raster image (minimum 512x512 px) or SVG.
- **PDF to Markdown**: Offline PDF text and structure extraction via `pdf-inspector`, with explicit markers for pages requiring OCR.
- **Video Processor**: Batch transcode MP4, MOV, MKV, WebM, and AVI to MP4 (H.264 + AAC) or WebM (VP9 + Opus) via bundled FFmpeg, with resolution caps, quality presets, progress, and cancellation.
- **Color Palette Extractor**: Deterministic Lab-space k-means extraction (3 to 12 swatches) with interactive sample pins, hex editing, undo/redo, and sheet or token export (PNG, JPG, SVG, HEX, RGB, HSL, CSS, JSON).
- **PDF Optimizer**: Batch optimize PDFs via bundled qpdf with Lossless, Balanced, and Smaller File presets while preserving text, forms, links, and annotations.

## Principles

- **Local-First & Private**: Processing occurs entirely on your device. The app makes no network calls, contains no telemetry, and uses self-hosted typography.
- **Non-Destructive**: Output files never overwrite source originals. Collisions are automatically avoided through numbered filename suffixes.
- **Transactional & Safe**: Batch jobs isolate file failures. Video and PDF optimization jobs verify temporary outputs before committing them and remove partial artifacts on cancellation.

## Requirements

- **Operating System**: Windows 10/11 (x64)
- **Node.js**: 24.15+ on the 24.x line, or 26+ with npm
- **Rust**: 1.97+ (MSVC toolchain, `x86_64-pc-windows-msvc`)
- **PowerShell**: 7+ (`pwsh`) for binary staging and release scripts

## Setup

1. Clone the repository and install frontend dependencies:
   ```bash
   npm ci
   ```

2. Stage the bundled runtime binaries (FFmpeg and qpdf):
   ```bash
   npm run prepare:binaries
   ```
   These two PowerShell scripts (`prepare-ffmpeg.ps1` and `prepare-qpdf.ps1`) download and verify hash-pinned archives for FFmpeg and qpdf, extracting them to `src-tauri/resources/ffmpeg/` and `src-tauri/resources/qpdf/`.

## Commands

| Command | Purpose |
|---|---|
| `npm run tauri dev` | Launch the desktop application in development mode (Vite frontend + Tauri native runtime) |
| `npm run dev` | Run the frontend Vite dev server in isolation (browser UI only) |
| `npm run build` | Type-check TypeScript and build the production frontend bundle |
| `npm run test` | Run frontend unit and integration tests using Vitest |
| `npm run test:release` | Verify release versioning and installer selection in temporary copies |
| `npm run lint` | Run ESLint across `src` (`--max-warnings 0`) |
| `npm run typecheck` | Check TypeScript without building |
| `npm run format:check` | Check formatting across `src/**/*.{ts,tsx,css}` with Prettier |
| `npm run prepare:binaries` | Download and stage hash-pinned FFmpeg and qpdf runtime binaries |
| `npm run tauri -- build` | Build optimized release binaries and package the per-user NSIS installer |
| `cargo check --manifest-path src-tauri/Cargo.toml` | Check native Rust sources for compiler diagnostics |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Execute Rust unit and integration test suites |

## Architecture

- **Frontend**: React 19, TypeScript 6, Vite, and Tailwind CSS. The frontend manages user interaction, queue presentation, and tool configuration.
- **Native Core**: Tauri 2 with Rust. Handles file decoding, encoding, batch concurrency, and child process execution via typed IPC commands (`src-tauri/src/`).
- **Engines & Crates**: `oxipng` for PNG optimization, `image` and `resvg` for image and vector processing, `vtracer` for raster tracing, `pdf-inspector` for PDF text extraction, `kmeans_colors` for palette clustering, bundled `ffmpeg` for video transcoding, and bundled `qpdf` for PDF stream optimization.

## Build a release

Stage the bundled engines with `npm run prepare:binaries`, then run the
[build helper](scripts/README.md) to bump versions, run checks, and build the
per-user NSIS installer under `src-tauri/target/release/bundle/nsis/`:

```powershell
npm run build:install -- -Bump patch -NoInstall
```

To build without changing the version, use `npm run tauri -- build -- --locked`.
See `docs/RELEASE_RUNBOOK.md` (local, gitignored) for the full release
checklist, including bundled license/provenance review and installed-app smoke
testing. Record notable release outcomes in [CHANGELOG.md](CHANGELOG.md).

## License

This project is licensed under the [MIT License](LICENSE).
