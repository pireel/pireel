# Pireel: open-source AI video editor

An open-source AI video editor you can run on its own or embed in your app: the full Pireel workbench with canvas, timeline, transcript, captions, assets, AI chat and editing tools. Export an MP4, or a timeline for Premiere Pro and DaVinci Resolve.

English · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

https://github.com/user-attachments/assets/33e01643-d849-41a1-a6e0-d28180bf1d30

## Run the example

```bash
git clone https://github.com/pireel/pireel.git
cd pireel
corepack enable
pnpm install
pnpm dev
```

Local import, editing, preview and export run independently. AI remains part of the component; the embedding host supplies model, transcription, generation and persistence services.

## Embed

```tsx
import { PireelEditor } from '@pireel/studio-ui/editor';
import { unavailableProviders } from '@pireel/studio-engine/providers';

const providers = {
  ...unavailableProviders(),
  chatEndpoint: '/api/editor/chat',
  request: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
};
export function EditorPage() {
  return <PireelEditor projectId="local" locale="en" providers={providers} className="h-screen w-full" />;
}
```

Implement the chat service and other capabilities using `StudioProviders`. Runtime service configuration is shared per page; use one provider configuration on a page. The editor includes no platform credentials.

The optional `extensions` prop supplies host UI and catalogs. `StudioShell.WorkflowEntry` mounts a product-owned workflow surface. Complete scene pages and recipes (dubbing, B-roll, erasure and other production flows), official playbooks, billing and platform services remain in the hosted product.

Load Tailwind v4, `@pireel/ui/theme.css` and `@pireel/studio-ui/studio.css` in the host; the example app contains the complete stylesheet entry. External Agent connections use the optional `bridgeUrl` port.

## Fonts, sounds and models

Nothing loads from Pireel's servers. Serve these files yourself to get the full set:

| Files | Address | Set it with | Without them |
| --- | --- | --- | --- |
| Chinese display fonts | `<base>/<id>/result.css` | `setWebFontBase(base)` from `@pireel/studio-engine/font-library` | The seven faces on Google Fonts load from there; the others are not offered, and text already set in one shows in a system font |
| Sound effects pack | `<base>/<id>-<first 12 of sha256>.wav` | `setSfxPackBase(base)` from `@pireel/studio-engine/sfx-library` | The pack is not offered |
| ONNX Runtime, RVM and DeepFilterNet3 models | `<base>/ort/*`, `<base>/models/rvm/*`, `<base>/models/dfn3/*` | Same origin, or `setMatteAssetBase(base)` from `@pireel/studio-ui/matte-assets` | Background removal and strong noise reduction do not run |

The exact file names are in those three modules.

## Hosted product

[Pireel](https://pireel.com) offers the complete connected production workflows. The [public Agent connector](https://github.com/pireel/pireel-agent) connects to that service.

## License

[AGPL-3.0-only](LICENSE). The separate Agent connector is Apache-2.0.
