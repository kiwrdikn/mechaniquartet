# 作業メモ（AI向け）

- キャラクターデータの正はNotion DB「サイト用」。サイト側でデータを直接編集しない
- 取得は scripts/fetch-notion.mjs。NOTION_TOKEN は GitHub Secrets / ローカル .env
- スタイルは src/styles/style.scss。Tailwindは使わない
- リンクと画像パスは相対パスにする（リポジトリ名やドメイン変更に強くするため）
- 変更したら npm run build が通ることを確認してからpushする
- mainへのpushでGitHub Pagesへ自動デプロイ。毎日1回自動再デプロイも設定済み
