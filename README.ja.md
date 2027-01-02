<p align="center">
  <img src="docs/wallpaperdive-logo.svg" alt="Wallpaperdive ロゴ" width="120" height="120" />
</p>
<h1 align="center">Wallpaperdive</h1>
<p align="center">
  <strong>Bring your illustrations to life.</strong><br/>
  1枚のイラストから始める、AIインタラクティブ壁紙制作スタジオ
</p>

<p align="center">
  <a href="README.md">한국어</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <strong>日本語</strong>
</p>

<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe"><img alt="Windows 用インストーラーをダウンロード" src="https://img.shields.io/badge/Download-Windows%20Setup-087CD1?style=for-the-badge&logo=windows&logoColor=white"/></a>
  <a href="docs/how-to.ja.md"><img alt="使い方" src="https://img.shields.io/badge/%E4%BD%BF%E3%81%84%E6%96%B9-Guide-43C6AC?style=for-the-badge"/></a>
</p>
<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases"><img alt="GitHub リリース" src="https://img.shields.io/github/v/release/enversel/Wallpaperdive?label=Release&color=43C6AC"/></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4"/>
  <a href="LICENSE"><img alt="MIT ライセンス" src="https://img.shields.io/badge/License-MIT-7ECF88"/></a>
  <img alt="UI 言語：10 言語（ソースプレビュー）" src="https://img.shields.io/badge/UI-10%20languages-5B6270"/>
</p>

<p align="center">
  <a href="docs/how-to.ja.md">📖 使い方</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/releases">📦 リリースとインストーラー</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/issues">💬 不具合報告・機能提案</a>
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" alt="Wallpaperdive で制作したインタラクティブなキャラクター壁紙の例" width="900"/>
</p>

## Wallpaperdive とは？

Windows でイラストを編集し、キャラクターのリギングやアニメーション、さまざまなインタラクションを追加して、**Wallpaper Engine 用の Web 壁紙**を制作できる無料のオープンソースツールです。

ローカルで動作するエディターに必要に応じて AI を連携させ、画像や動きを確認しながら手動で調整できます。完成した壁紙は独立した HTML ベースのプロジェクトとして書き出せるため、再生時に Node.js、AI アカウント、インターネット接続は不要です。

> **多言語 UI（ソースプレビュー）：** 最新のソースでは 10 言語の UI を選択できます。Windows の表示言語を自動検出し、画面上部の地球アイコンから変更できます。ランチャーとエディターは言語設定を共有します。公開済み v0.1.0 のインストーラーやガイド画像は以前の韓国語版の場合があり、一部の高度な診断や動的なヘルプは英語・韓国語原文のまま表示されます。

## 主な機能

|  | 機能 | 説明 |
| :---: | :--- | :--- |
| 🧩 | **STR 自動パーツ分割・復元** | See-through V3 でキャラクターのパーツを分割し、隠れた部分まで復元。元画像の座標を維持した編集、レイヤー順序・なげなわ選択・隠れ領域マスクの調整、WPDL および PSD 形式での保存 |
| 🦴 | **OpenBone 自動リギング** | 2D ボーン・メッシュ・IK、待機（Idle）・クリック・ホバー時のアニメーション。自然言語による提案は承認後に適用 |
| 💬 | **DIVE チャット** | 自然言語で動き・表情・アセットの制作を依頼し、生成結果を確認して適用。利用者が選んだ AI プロバイダーと連携 |
| 🔍 | **テクスチャのアップスケーリング** | Real-CUGAN 2× / Real-ESRGAN Anime 6B に対応。適用前後の比較と元画像の座標維持 |
| ✨ | **インタラクティブ壁紙** | ポインターへの反応、ハートのように上昇する任意の画像、雨・雪・星・時計・パララックス効果 |
| 📦 | **保存・書き出し** | プロジェクトのバックアップ、OpenBone アセットパック、Wallpaper Engine 用の独立した Web プロジェクトとしての出力 |

手動での画像編集、キーフレーム、エフェクト、書き出しには AI アカウントは不要です。

<details>
<summary>エディターのスクリーンショット</summary>

![Wallpaperdive で夕暮れの海岸を編集している画面](docs/studio.png)

</details>

## はじめに

### 1. インストール

[**Wallpaperdive-Setup.exe をダウンロード**](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe)

- Windows 10/11 x64（最新版の Edge または Chrome を推奨）
- インストーラーに Node.js/npm の実行環境が含まれているため、エディターの実行に Node.js または Git を別途インストールする必要はありません。
- 初回起動時にはパッケージのインストール・ビルドのため、インターネット接続が必要です。
- 自動パーツ分割やアップスケーリングに必要なモデルは、ランチャーで保存先を指定して個別にダウンロードできます。

インストーラーは既定で `%LOCALAPPDATA%\Programs\Wallpaperdive` フォルダーを作成します。別の新規フォルダーを指定することもできます。インストール後、**WallpaperdiveLauncher.exe** を起動してください。インストーラー版のアップデートは [リリースページ](https://github.com/enversel/Wallpaperdive/releases) から入手できます。

### AI なしですぐに体験する

AI アカウント、CLI のインストール、モデルのダウンロードなしで同梱サンプルを試せます。初回起動時のパッケージのインストールとビルドにはインターネット接続が必要です。

1. ランチャーで **実行（실행）** をクリックします。保存済みのプロジェクトがない初回起動時は **夕暮れの海岸線（노을빛 해안선）** サンプルが自動で開きます。すでにプロジェクトがある場合は、上部のプロジェクト名をクリックし、**サンプルを作成（샘플 생성）** を選択してください。
2. **プレビュー（미리보기）** を開いて動く雲や太陽、星のエフェクトを確認します。手前の線路と電柱を左クリックすると、光のパーティクルが飛び散ります。
3. `Esc` でプレビューを閉じ、**書き出し（내보내기）→ 専用フォルダーに書き出し（전용 폴더에 내보내기）** を選択して生成されたフォルダーを開きます。
4. Wallpaper Engine の **Wallpaper Editor → Create Wallpaper** に、その専用フォルダー内の `index.html` をドラッグ＆ドロップします。ファイル一覧を確認して **OK** をクリックし、**File → Save**、**File → Apply Wallpaper** の順に適用します。書き出されたファイル一式は同じフォルダーに保存してください。

### 2. AI とモデルの設定（任意）

- キャラクターの自動パーツ分割には See-through V3 の NF4 または BF16 モデルが必要です。PC のスペックとストレージの空き容量に合わせて選択してください。
- **CLI 接続（CLI 연결）→ CLI 検出（CLI 탐지）** から、ログイン済みの AI を検出して選択します。CLI を別途インストールする場合は [使い方](docs/how-to.ja.md) に従ってください。npm を使って CLI をインストールするには、通常の Windows コマンドプロンプトから Node.js/npm を利用できる環境が必要です。
- Codex CLI は実際の利用で動作を確認済みです。Claude Code や Antigravity など、ほかのプロバイダーについては実際のアカウントを使用した連携の検証が今後必要です。外部 AI の利用量や料金は、各プロバイダーのアカウントと利用規約に従います。
- RTX 3060 12GB では、まず BF16 + group offload、解像度 1024px で試すことを推奨します。実際の処理時間や VRAM/RAM の必要量は、画像や実行環境によって異なります。

### 3. 最初の壁紙を制作する

```text
イラストを登録
  → See-through によるパーツ分割・復元
  → 元画像の座標を維持したレイヤー編集
  → パーツの確認・選択したパーツの復元
  → アップスケーリング（任意）
  → OpenBone によるリギング・アニメーション
  → 背景・エフェクト・インタラクションの設定
  → Wallpaper Engine 用に書き出し
```

スクリーンショット付きの詳しい制作手順は **[使い方（How to）](docs/how-to.ja.md)** をご覧ください。

## ドキュメント

| ドキュメント | 内容 |
| :--- | :--- |
| [使い方](docs/how-to.ja.md) | インストールから完成・書き出しまでのスクリーンショット付きガイド |
| [STR 制作ガイド](docs/STR.md) | パーツ分割・復元・マスク・WPDL/PSD |
| [AI プロバイダーの設定](docs/PROVIDERS.md) | CLI 認証・画像生成・データ送信・料金 |
| [書き出しガイド](docs/EXPORT.md) | Wallpaper Engine 用 Web プロジェクト / OpenBone |
| [テスト記録](docs/TESTING.md) | 検証済みの範囲と既知の制限事項 |
| [ローカライズ計画（韓国語）](docs/LOCALIZATION.md) | UI・AI 指示・書き出しの10言語対応と検証範囲 |

詳細な技術ドキュメントは現在、主に韓国語で提供しています。

<details>
<summary>開発者向け：ソースコードから実行する</summary>

Git でソースコードを取得してビルドする場合、Git for Windows と Node.js 22.17 以上/npm を別途インストールする必要があります。

```cmd
git clone https://github.com/enversel/Wallpaperdive.git
cd Wallpaperdive
npm ci
npm run build
npm start
```

ブラウザーで [http://127.0.0.1:4731](http://127.0.0.1:4731) を開いてください。

</details>

## 初回リリースについて

**v0.1.0 は初期公開版です。** AI によるリギング・復元の品質は、元のイラストや使用するモデルによって異なります。さまざまな Windows 環境や外部サービスとの互換性については、引き続き検証を行っています。重要なプロジェクトは別途バックアップし、AI に送信する内容と承認内容を確認してから進めてください。

## ライセンス・謝辞

Wallpaperdive のソースコードは [MIT License](LICENSE) で配布されています。

- [OpenBone のライセンス](docs/OPENBONE-LICENSE.txt)
- [See-through エンジンとモデルについて](docs/SEE-THROUGH.md)
- 外部モデル、AI サービス、元画像・素材には、それぞれの権利者が定める別途のライセンスおよび利用規約が適用されます。モデルの重みはこのリポジトリに含まれていません。

Wallpaperdive は Wallpaper Engine および各 AI プロバイダーとは独立したプロジェクトであり、公式提携製品ではありません。

<p align="center">
  イラストに命を吹き込むことが好きなすべての方へ。<br/>
  <a href="https://github.com/enversel/Wallpaperdive/issues">ぜひフィードバックをお寄せください！</a>
</p>
