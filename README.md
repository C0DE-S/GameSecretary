# GameSecretary

ゲームの上に重ねて使う、メモ・電卓・ToDoのオーバーレイです（Windows、ベータ版）。

- **メモ**: 文字、手書き、スクリーンショットを1枚に置けます。日本語入力に対応しています。
- **ピン留め**: ゲームに戻っても、選んだメモやToDoを画面に残せます。クリックはゲームに届きます。
- **電卓 / ToDo**: 式の入力と履歴、並べ替えできるチェックリスト。
- **見た目**: 37種類のテーマ、色・角の丸み・フォント・大きさ・濃さの調整、設定ファイルの書き出しと読み込み。

## 使い方

ゲームの画面設定は「ボーダーレス」か「ウィンドウ」にしてください。ゲーム本体には一切手を加えないため、排他的フルスクリーンの上には表示できません。

| 操作 | 初期設定 |
| --- | --- |
| 開く・閉じる | Ctrl + Alt + G |
| 画面を切り取ってメモに貼る | Ctrl + Alt + S |
| 画面全体をすぐメモに貼る | Ctrl + Alt + D |
| 新しいメモを開く | Ctrl + Alt + N |
| ピン留めの表示を切り替える | Ctrl + Alt + H |

ホットキーは設定で変更できます。メモの中では V / T / P / M / E で道具を切り替え、Ctrl + ホイールで拡大縮小します。

データは `%APPDATA%\GameSecretary\data` に保存され、外部には送信されません。

## 開発

```sh
npm install
npm run dev        # 起動
npm run typecheck
npm test           # ロジックのテスト
npm run build && npm run test:e2e   # 画面を操作するテスト
npm run dist:win   # インストーラーとzipを dist/ に作成
```

| 場所 | 内容 |
| --- | --- |
| `src/main` | ウィンドウ、ホットキー、画面の撮影、保存 |
| `src/renderer` | 画面（React + Tailwind CSS + daisyUI） |
| `src/shared` | データの形と、電卓の計算 |

### テーマを追加する

`src/renderer/src/styles.css` に `@plugin 'daisyui/theme'` のブロックを足し、同じ名前を `src/renderer/src/theme.ts` の `THEMES` に加えます。
