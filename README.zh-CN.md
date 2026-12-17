# Pireel：视频编辑器的开源代码包

Pireel 视频编辑器的代码包：composition 引擎，带画布、时间线、文字稿、字幕和各个面板的编辑器界面，有类型的动效图形组件，以及界面组件库。Mac 和 Windows 上的 [Pireel 桌面版](https://pireel.com/zh/download)就建在它们之上。

[English](README.md) · 简体中文

https://github.com/user-attachments/assets/df0d4182-4d29-4eee-9722-d89280f3b622

## 代码包

| 代码包 | 是什么 | 许可证 |
| --- | --- | --- |
| `@pireel/studio-engine` | composition 数据模型、时间线计算、字幕、Agent 工具定义，以及导出到 Premiere Pro、DaVinci Resolve、Final Cut Pro | AGPL-3.0-only |
| `@pireel/studio-ui` | 编辑器：画布、时间线、文字稿、字幕、素材、特效和导出面板 | AGPL-3.0-only |
| `@pireel/studio-kit` | 有类型的动效图形组件：JSON 进，动画 HTML 出 | AGPL-3.0-only |
| `@pireel/ui` | 界面组件和主题 | MIT |

## 怎么运行

编辑器在 Pireel 桌面版里运行。它通过 `@pireel/studio-engine/providers` 里的 `StudioProviders` 使用应用提供的服务（项目文件夹、媒体、原生导出、本机模型、转写和生成），缺了必需的服务就直接报错。这个仓库里没有可单独运行的示例应用，也没有浏览器外壳；编辑器本身不带对话，桌面版里的 Agent 通过 `@pireel/studio-engine` 里的工具定义来剪。

开发这些代码包：

```bash
git clone https://github.com/pireel/pireel.git
cd pireel
corepack enable
pnpm install
pnpm test
```

## 字体、音效和模型

这些代码包不会从 Pireel 的服务器加载任何文件。由使用方自己托管，并设置地址：

| 文件 | 地址 | 设置方法 | 没有时 |
| --- | --- | --- | --- |
| 中文花字字体，以及创作者自己的字体 | `<base>/<id>/result.css`、`<base>/user/<id>/result.css` | `@pireel/studio-engine/font-library` 的 `setWebFontBase(base)` | Google Fonts 上有的七款从那里加载；其余的不提供，已经用了的文字显示为系统字体 |
| 音效包 | `<base>/<id>-<sha256 前 12 位>.wav` | `@pireel/studio-engine/sfx-library` 的 `setSfxPackBase(base)` | 不提供音效包 |
| ONNX Runtime 和模型 | `<base>/ort/*`、`<base>/models/*` | 放在同一个域名下，或用 `@pireel/studio-ui/matte-assets` 的 `setMatteAssetBase(base)` 和 `setModelAssetBase(base)` | 强力降噪和画面搜索需要使用方自己的模型 |

## Pireel 应用

[Pireel](https://pireel.com) 是建在这些代码包上的产品：一个桌面应用，你可以告诉 Agent（Claude Code、Codex 或 Pireel 自带的）怎么剪，也可以自己在时间线上剪。在 [pireel.com/zh/download](https://pireel.com/zh/download) 下载。

## 许可证

[AGPL-3.0-only](LICENSE)，`@pireel/ui` 除外，它使用 MIT。
