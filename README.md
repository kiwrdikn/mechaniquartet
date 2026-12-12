# Mechaniquartet（仮）

友人かろのポケモン擬人化キャラクター紹介サイト。Notion DB「サイト用」を
データ源にして Astro で静的生成する。PClog と同じ方式。

## 構成

- `scripts/fetch-notion.mjs` — Notion から取得して `src/data/characters.json` と
  `public/images/*.webp` を生成する
  - `NOTION_TOKEN` があれば公式APIで取得（インテグレーションにDBを共有しておく）
  - 無ければ `source/raw.json` を使うフォールバック（Muse環境用）
- `scripts/fetch_raw.py` — Muse環境でカスタムコネクタ経由で `source/raw.json` を作る
- `src/pages/index.astro` — カテゴリ別アイコン一覧（検索付き）
- `src/pages/characters/[id].astro` — 詳細ページ（ID末尾8文字）
- `src/components/` — Notionブロックのレンダラ
- `src/styles/style.scss` — スタイル（Tailwind不使用）

## 掲載ルール

- 「公開」チェックONの行だけ掲載する
- 「外部サイト優先」チェックONの行は詳細ページを作らず、元URLへ直リンクする
- カテゴリ順は index.astro の `CATEGORY_ORDER` で決まる。空欄は「その他」
- アイコンはNotionのカバー画像を使う

## 更新手順

1. Notion DB「サイト用」を編集する
2. 再デプロイする（GitHub Actions の手動実行、またはローカルで `npm run build`）
   - ローカル更新には `.env` に `NOTION_TOKEN=...` が必要（Node 22以上）
   - Muse環境では `python3 scripts/fetch_raw.py` で raw.json を取り直してから build

## ローカル確認

```sh
npm install
npm run dev     # 取得してから開発サーバ
npm run build   # dist/ に静的生成
```
