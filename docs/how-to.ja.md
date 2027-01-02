# Wallpaperdive の使い方

<p align="center">
  <a href="../How%20to.md">한국어</a> ·
  <a href="how-to.en.md">English</a> ·
  <a href="how-to.zh-CN.md">简体中文</a> ·
  <strong>日本語</strong>
</p>

[← README（日本語）に戻る](../README.ja.md)

> スクリーンショットは以前の韓国語版です。最新ソースは Windows の表示言語を検出し、ランチャーとエディター上部の地球アイコンで言語を選べます。公開済み v0.1.0 は以前のビルドです。

> **v0.1.0 インストーラー版：** [Wallpaperdive-Setup.exe](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe) でインストールしてからランチャーを開きます。初回起動にはインターネット接続が必要です。下のスクリーンショットは旧開発版ランチャーです。インストーラー版の更新確認は公式リリースページを開きます。CLI は別途インストールと認証が必要です。Gemini や Antigravity などの専用認証プロファイルは [AI プロバイダーの設定（韓国語）](PROVIDERS.md) を参照してください。

## 0. AI なしですぐに体験する

AI アカウント、CLI のインストール、モデルのダウンロードなしで同梱サンプルを試せます。初回起動時のパッケージのインストールとビルドにはインターネット接続が必要です。

1. ランチャーで **実行（실행）** をクリックします。保存済みのプロジェクトがない初回起動時は **夕暮れの海岸線（노을빛 해안선）** サンプルが自動で開きます。すでにプロジェクトがある場合は、上部のプロジェクト名をクリックし、**サンプルを作成（샘플 생성）** を選択してください。
2. **プレビュー（미리보기）** を開いて動く雲や太陽、星のエフェクトを確認します。手前の線路と電柱を左クリックすると、光のパーティクルが飛び散ります。
3. `Esc` でプレビューを閉じ、**書き出し（내보내기）→ 専用フォルダーに書き出し（전용 폴더에 내보내기）** を選択して生成されたフォルダーを開きます。
4. Wallpaper Engine の **Wallpaper Editor → Create Wallpaper** に、その専用フォルダー内の `index.html` をドラッグ＆ドロップします。ファイル一覧を確認して **OK** をクリックし、**File → Save**、**File → Apply Wallpaper** の順に適用します。書き出されたファイル一式は同じフォルダーに保存してください。

AI を使ったキャラクターの自動パーツ分割・リギングを行う場合は、以下の手順に進んでください。

## 1. ランチャー

パーツ分割エンジンとアップスケーリング用モデルをダウンロードします。キャラクターの自動パーツ分割には See-through V3 が必須です。PC のスペックに合わせて NF4 または BF16 を選択してください。その他のモデルは任意です。

<img width="1321" height="579" alt="ランチャーの分割エンジン・アップスケーラー選択画面" src="https://github.com/user-attachments/assets/cb17c916-892c-4ff4-86c3-0d9667986865" />

その後、アップデートの確認（`업데이트 확인`）を行い、実行（`실행`）をクリックします。

---

## 2. CLI 接続画面

必要な CLI をインストールして認証します。npm を使用する場合は、通常の Windows コマンドプロンプトで Node.js/npm が利用できる環境が必要です。

1. Codex CLI

   ```cmd
   npm install -g @openai/codex@latest
   codex login
   codex login status
   ```

2. Google Antigravity CLI（個人ユーザー向け）

   ```cmd
   curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
   ```

   インストール後、新しいコマンドプロンプト（CMD）を開きます。

   ```cmd
   agy --version
   agy
   ```

3. Anthropic Claude Code

   ```cmd
   npm install -g @anthropic-ai/claude-code@latest
   claude auth login
   claude auth status
   ```

現在、Codex の動作は確認済みです。その他のサービスについては、実際のアカウントでの動作確認が今後必要です。

---

## 3. キャラクターを追加して自動パーツ分割

<img width="671" height="922" alt="キャラクターの追加画面" src="https://github.com/user-attachments/assets/66bc8dd5-9aa4-447d-8d55-e58e25bde7f0" />

<img width="1081" height="726" alt="キャラクターの制作画面" src="https://github.com/user-attachments/assets/cd1ef492-afb9-4b10-a8f9-80aa57e0946f" />

<img width="1115" height="787" alt="自動リギング制作の開始画面" src="https://github.com/user-attachments/assets/3b76ed8d-785c-4dc7-967d-8716ca7e237e" />

1. 開く（`열기`）をクリックすると、作業途中で保存したデータや PSD ファイルを読み込んで、編集を再開できます。

2. 作成（`만들기`）をクリックすると、自動パーツ分割画面に進みます。

<img width="1119" height="788" alt="See-through のモデル・解像度・オプション設定画面" src="https://github.com/user-attachments/assets/780806c6-12a0-4301-b2a5-b72f0cbbb34a" />

パーツ分割エンジンを選択し、GPU の性能に合わせてオプションと解像度を設定します。

特別な指示がある場合は入力欄に記入してください。この指示はパーツ分割エンジンには送信されず、推論を担当する AI に送信されます。

See-through を開始（`See-through 시작`）します。

RAM 16GB / RTX 3060 12GB の環境で、解像度 1024px の処理には約12分かかりました。画像のサイズや複雑さによって処理時間は異なります。

---

## 4. エディター画面

<img width="1499" height="906" alt="レイヤーとパーツの範囲を編集する画面" src="https://github.com/user-attachments/assets/2a10a044-2954-4191-b5d8-19e9e738db2f" />

1. レイヤー一覧（順序の変更や新規レイヤーの作成が可能）。
2. なげなわ選択の編集。
   - 左クリック：ノードを追加。
   - ノードをドラッグ：ノードを移動。
   - 線をドラッグ：線の途中に新しいノードを挿入。
   - ノードを右クリック：そのノードを削除。
3. 関節の内側や、スカート・髪など手前にあるレイヤーによって隠された領域を指定します。多くの場合、上位レイヤーとの重なりから自動的に指定されます。
4. 両腕、目、脚などを個別のレイヤーに分けたい場合は、マウスで切り分ける範囲を選択します。
5. エディターの作業データを保存します。
6. 復元確認画面へ進みます。

<img width="923" height="838" alt="レイヤーを分割してノードを調整する画面" src="https://github.com/user-attachments/assets/fce87cee-f3b4-4f25-b7af-1f89b4f5e9dc" />

*レイヤーを分割してノードを移動し、独立した脚のレイヤーを作成する例。*

---

## 5. 復元結果の確認

<img width="1106" height="782" alt="元画像と復元されたパーツの比較画面" src="https://github.com/user-attachments/assets/81bb3cf9-23d2-44c6-acfb-678b340f5fa8" />

左側が元画像、右側が復元されたパーツ、またはそれらを合成した画像です。下部のパーツ一覧から個々の結果を詳しく確認できます。

結果に満足できない場合は、該当するパーツだけを追加で復元できます（画像生成用 CLI との連携が必要です）。

---

## 6. その後の制作と書き出し

アップスケーリングの結果を確認し、適用するかどうかを決めます。

<img width="1098" height="744" alt="アップスケーリング適用前後の比較画面" src="https://github.com/user-attachments/assets/827ac5c1-ae06-4d9e-b540-50247f81c065" />

その後、DIVE チャットで次のような依頼ができます（推論モデルとの連携が必要です）。

- 「目を閉じた表情を作ってリグに組み込んで」
- 「こういう待機（Idle）アニメーションを作って」
- 「顔をクリックすると目を閉じる head_react アニメーションを作って」

<img width="1611" height="931" alt="DIVE チャットによるアニメーション制作画面" src="https://github.com/user-attachments/assets/a8d06225-f69a-40e4-bc36-bf2d78737d70" />

https://github.com/user-attachments/assets/e4a14a6d-be0c-4e8b-8123-cfcac7684321

DIVE チャットや AI アシスタントに好みの背景画像を生成するよう依頼し、結果を確認して承認します。

<img width="1603" height="912" alt="AI に背景の生成を依頼し確認する画面" src="https://github.com/user-attachments/assets/a092f3ee-76b9-4249-8264-59f47918abdc" />

プレビューで仕上がりを確認してから書き出します。

<img width="1603" height="936" alt="完成したキャラクター壁紙のプレビュー" src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" />
