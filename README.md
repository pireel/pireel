# Pireel: the video editor's open-source packages

The packages of the Pireel video editor: the composition engine, the editor interface with its canvas, timeline, transcript, captions and panels, typed motion-graphics components and the UI kit. The [Pireel desktop app](https://pireel.com/download) for Mac and Windows is built on them.

English · [简体中文](README.zh-CN.md)

https://github.com/user-attachments/assets/33e01643-d849-41a1-a6e0-d28180bf1d30

## Packages

| Package | What it is | License |
| --- | --- | --- |
| `@pireel/studio-engine` | The composition model, timeline arithmetic, captions, the agent tool schemas and the export for Premiere Pro, DaVinci Resolve and Final Cut Pro | AGPL-3.0-only |
| `@pireel/studio-ui` | The editor: canvas, timeline, transcript, captions, media, effects and export panels | AGPL-3.0-only |
| `@pireel/studio-kit` | Typed motion-graphics components: JSON in, animated HTML out | AGPL-3.0-only |
| `@pireel/ui` | UI components and theme | MIT |

## Running it

The editor runs inside the Pireel desktop app. It expects the app's services (project folders, media, native export, on-device models, transcription and generation) through `StudioProviders` in `@pireel/studio-engine/providers`, and fails when a required one is missing. This repository has no standalone example app or browser shell, and the editor has no chat of its own: agents in the desktop app edit through the tool schemas in `@pireel/studio-engine`.

To work on the packages:

```bash
git clone https://github.com/pireel/pireel.git
cd pireel
corepack enable
pnpm install
pnpm test
```

## Fonts, sounds and models

The packages load nothing from Pireel's servers. A host serves these files and sets their address:

| Files | Address | Set it with | Without them |
| --- | --- | --- | --- |
| Chinese display fonts, and creators' own fonts | `<base>/<id>/result.css`, `<base>/user/<id>/result.css` | `setWebFontBase(base)` from `@pireel/studio-engine/font-library` | The seven faces on Google Fonts load from there; the others are not offered, and text already set in one shows in a system font |
| Sound effects pack | `<base>/<id>-<first 12 of sha256>.wav` | `setSfxPackBase(base)` from `@pireel/studio-engine/sfx-library` | The pack is not offered |
| ONNX Runtime and models | `<base>/ort/*`, `<base>/models/*` | Same origin, or `setMatteAssetBase(base)` and `setModelAssetBase(base)` from `@pireel/studio-ui/matte-assets` | Strong noise reduction and picture search need the host's own models |

## The Pireel app

[Pireel](https://pireel.com) is the product built on these packages: a desktop app where you edit by talking to an agent (Claude Code, Codex or Pireel's own) and on the timeline. Download it at [pireel.com/download](https://pireel.com/download).

## License

[AGPL-3.0-only](LICENSE), except `@pireel/ui`, which is MIT.
