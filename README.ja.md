# Pireel: オープンソースの AI 動画エディター

単体で実行することも、自分のアプリに組み込むこともできるオープンソースの AI 動画エディターです。キャンバス、タイムライン、トランスクリプト、キャプション、アセット、AI チャット、編集ツールを備えた Pireel のワークベンチ一式を利用できます。MP4 として書き出すことも、Premiere Pro や DaVinci Resolve 向けのタイムラインとして書き出すこともできます。

[English](README.md) · [简体中文](README.zh-CN.md) · 日本語

https://github.com/user-attachments/assets/33e01643-d849-41a1-a6e0-d28180bf1d30

## サンプルを実行する

```bash
git clone https://github.com/pireel/pireel.git
cd pireel
corepack enable
pnpm install
pnpm dev
```

ローカルでのインポート、編集、プレビュー、書き出しは単独で動作します。AI はコンポーネントの一部として残り、モデル、文字起こし、生成、永続化のサービスは組み込み先のホストが提供します。

## 組み込み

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

チャットサービスやその他の機能は `StudioProviders` を使って実装します。ランタイムのサービス設定はページ単位で共有されるため、1 つのページでは 1 つのプロバイダー設定を使用してください。エディターにはプラットフォームの認証情報は含まれていません。

オプションの `extensions` prop で、ホスト側の UI とカタログを提供できます。`StudioShell.WorkflowEntry` は、プロダクト側が所有するワークフロー画面をマウントします。完全なシーンページやレシピ（吹き替え、B-roll、消去などの制作フロー）、公式プレイブック、課金、プラットフォームサービスは、ホスト型プロダクトに残ります。

ホスト側で Tailwind v4、`@pireel/ui/theme.css`、`@pireel/studio-ui/studio.css` を読み込んでください。サンプルアプリには完全なスタイルシートのエントリーが含まれています。外部の Agent との接続には、オプションの `bridgeUrl` ポートを使用します。

## ホスト型プロダクト

[Pireel](https://pireel.com) では、接続済みの制作ワークフロー一式を提供しています。[公開されている Agent コネクター](https://github.com/pireel/pireel-agent) は、このサービスに接続します。

## ライセンス

[AGPL-3.0-only](LICENSE)。別途提供されている Agent コネクターは Apache-2.0 です。
