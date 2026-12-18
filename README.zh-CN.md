# Pireel：开源 AI 视频剪辑器

开源的 AI 视频剪辑器，可以单独运行，也能嵌入你自己的应用。画布、时间线、字幕稿、字幕、素材管理和 AI 对话／编辑工具都在里面。可以导出 MP4，也能导出时间线到 Premiere Pro 和 DaVinci Resolve 继续剪。

[English](README.md) · 简体中文 · [日本語](README.ja.md)

https://github.com/user-attachments/assets/df0d4182-4d29-4eee-9722-d89280f3b622

## 运行示例应用

```bash
git clone https://github.com/pireel/pireel.git
cd pireel
corepack enable
pnpm install
pnpm dev
```

示例入口加载原编辑器，没有另一套简化界面。本地导入、编辑、预览和导出可以独立使用；AI 的模型、转写、生成和存储服务由宿主配置。

## 嵌入

```tsx
import { PireelEditor } from '@pireel/studio-ui/editor';
import { unavailableProviders } from '@pireel/studio-engine/providers';

const providers = {
  ...unavailableProviders(),
  chatEndpoint: '/api/editor/chat',
  request: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
};

export function EditorPage() {
  return <PireelEditor projectId="local" locale="zh" providers={providers} className="h-screen w-full" />;
}
```

`chatEndpoint` 对接宿主实现的 AI 聊天服务；`StudioProviders` 同时定义转写、图形生成、存储等接口。配置模型服务不等于移除 AI 界面。当前运行时按页面共享服务配置，一个页面使用一套 Provider。

`extensions` 可提供素材目录和 `WorkflowEntry` 场景入口。具体字幕、B-roll、译制、擦除等场景页面与完整编排，以及官方制作方法、计费和平台服务不属于编辑器组件，位于托管产品侧。

宿主还需加载 Tailwind v4、`@pireel/ui/theme.css` 与 `@pireel/studio-ui/studio.css`，示例应用提供完整样式入口。外部 Agent 连接通过可选 `bridgeUrl` 配置。

## 字体、音效和模型

不会从 Pireel 的服务器加载任何文件。想要完整的一套，请自己托管这些文件：

| 文件 | 地址 | 设置方法 | 没有时 |
| --- | --- | --- | --- |
| 中文花字字体 | `<base>/<id>/result.css` | `@pireel/studio-engine/font-library` 的 `setWebFontBase(base)` | Google Fonts 上有的七款从那里加载；其余的不提供，已经用了的文字显示为系统字体 |
| 音效包 | `<base>/<id>-<sha256 前 12 位>.wav` | `@pireel/studio-engine/sfx-library` 的 `setSfxPackBase(base)` | 不提供音效包 |
| ONNX Runtime、RVM 和 DeepFilterNet3 模型 | `<base>/ort/*`、`<base>/models/rvm/*`、`<base>/models/dfn3/*` | 放在同一个域名下，或用 `@pireel/studio-ui/matte-assets` 的 `setMatteAssetBase(base)` | 抠像和强力降噪不能用 |

具体文件名见这三个模块。

## 完整产品

[Pireel](https://pireel.com) 提供已连接服务的完整创作场景。[公开 Agent 连接器](https://github.com/pireel/pireel-agent) 用于连接托管服务。

## 许可证

[AGPL-3.0-only](LICENSE)。独立 Agent 连接器使用 Apache-2.0。
