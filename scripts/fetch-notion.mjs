// Notion DB「サイト用」からデータを取得し、src/data/characters.json と
// public/images/*.webp を生成する。
//
// 通常経路: NOTION_TOKEN（友人ワークスペースのインテグレーション）で公式APIを叩く。
//   インテグレーションにDBページを共有しておくこと。
// フォールバック: トークンが無く source/raw.json がある場合（Muse環境）はそちらを使う。
//   raw.json は scripts/fetch_raw.py で生成する。
import { Client } from '@notionhq/client';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'src/data');
const IMAGE_DIR = path.join(ROOT, 'public/images');
const DATA_SOURCE_ID = '80eb1440-ba36-8323-aeed-87437e88290f';

await fs.mkdir(DATA_DIR, { recursive: true });
await fs.mkdir(IMAGE_DIR, { recursive: true });

// ---------- 画像: ダウンロードして webp 化 ----------
const imageJobs = new Map(); // 保存名 -> {source, width}
function registerImage(name, source, width = 1200) {
  if (!source) return null;
  if (!imageJobs.has(name)) imageJobs.set(name, { source, width });
  return `images/${name}.webp`;
}
async function buildImages() {
  let done = 0;
  const entries = [...imageJobs.entries()];
  let i = 0;
  async function worker() {
    while (i < entries.length) {
      const [name, { source, width }] = entries[i++];
      const dest = path.join(IMAGE_DIR, `${name}.webp`);
      try { await fs.access(dest); done++; continue; } catch { /* 生成する */ }
      try {
        const res = await fetch(source);
        if (!res.ok) { console.warn(`image fetch failed: ${name} ${res.status}`); continue; }
        const input = Buffer.from(await res.arrayBuffer());
        await sharp(input).resize({ width, withoutEnlargement: true })
          .webp({ quality: 82 }).toFile(dest);
        done++;
      } catch (e) {
        console.warn(`image failed: ${name} ${e.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`images: ${done}/${imageJobs.size}`);
}

// ---------- ブロック正規化 ----------
// Notion内部リンク（ページメンション）は該当キャラへの相対パスに変換する。
// 外部サイト優先のキャラは個別ページが無いため元URLへ飛ばす。
let pageLinks = new Map(); // pageId -> href
function rich(arr = []) {
  return arr.map((r) => {
    let href = r.href ?? null;
    if (r.type === 'mention' && r.mention?.type === 'page') {
      href = pageLinks.get(r.mention.page.id) ?? null;
    }
    return {
      text: r.plain_text ?? '',
      bold: !!r.annotations?.bold,
      italic: !!r.annotations?.italic,
      href,
      internal: !!href && !/^https?:/.test(href),
    };
  }).filter((r) => r.text);
}
function normalizeBlocks(blocks, pageKey) {
  const out = [];
  let list = null;
  let imgN = 0;
  const flush = () => { if (list) { out.push(list); list = null; } };
  for (const b of blocks ?? []) {
    const v = b[b.type] ?? {};
    switch (b.type) {
      case 'paragraph': {
        flush();
        const r = rich(v.rich_text);
        if (r.length) out.push({ type: 'paragraph', rich: r });
        break;
      }
      case 'heading_1': case 'heading_2': case 'heading_3': {
        flush();
        out.push({ type: 'heading', level: Number(b.type.slice(-1)) + 1, rich: rich(v.rich_text) });
        break;
      }
      case 'bulleted_list_item': case 'numbered_list_item': {
        if (!list) list = { type: 'list', items: [] };
        list.items.push(rich(v.rich_text));
        break;
      }
      case 'quote': case 'callout': {
        flush();
        out.push({ type: 'quote', rich: rich(v.rich_text) });
        break;
      }
      case 'divider':
        flush();
        out.push({ type: 'divider' });
        break;
      case 'image': {
        flush();
        const url = v.external?.url ?? v.file?.url;
        // GoogleサイトのスプライトURLは外部参照不可（403）なので落とす
        if (url && !url.includes('sitesv-images')) {
          const src = registerImage(`${pageKey}-${++imgN}`, url);
          if (src) out.push({ type: 'image', src });
        }
        break;
      }
      case 'toggle': {
        flush();
        out.push({
          type: 'toggle',
          summary: rich(v.rich_text).map((r) => r.text).join('') || '詳細',
          children: normalizeBlocks(b._children ?? [], pageKey),
        });
        break;
      }
      case 'column_list': {
        flush();
        const cols = (b._children ?? []).map((c) => ({
          ratio: 1,
          children: normalizeBlocks(c._children ?? [], pageKey),
        }));
        if (cols.length) out.push({ type: 'columns', columns: cols });
        break;
      }
      default:
        flush();
    }
  }
  flush();
  return out;
}

// ---------- 行の正規化 ----------
const text = (p) => (p?.rich_text ?? []).map((r) => r.plain_text).join('');
function normalizeRow(row, blocksById) {
  const p = row.properties;
  const name = (p['名前']?.title ?? []).map((r) => r.plain_text).join('');
  const key = row.id.replaceAll('-', '').slice(-8);
  const coverUrl = row.cover?.external?.url ?? row.cover?.file?.url;
  const external = !!p['外部サイト優先']?.checkbox;
  return {
    id: row.id,
    key,
    name,
    yomi: text(p['読み仮名']),
    species: text(p['種族']),
    gender: p['性別']?.select?.name ?? '',
    shiny: !!p['色違い']?.checkbox,
    categories: (p['カテゴリ']?.multi_select ?? []).map((o) => o.name),
    ageHeight: text(p['年齢・身長']),
    published: !!p['公開']?.checkbox,
    external,
    url: p['元URL']?.url ?? '',
    cover: coverUrl && !coverUrl.includes('sitesv-images')
      ? registerImage(`cover-${key}`, coverUrl, 480) : null,
    blocks: external ? [] : normalizeBlocks(blocksById[row.id] ?? [], key),
  };
}

// ---------- 取得 ----------
async function fetchViaApi(token) {
  const notion = new Client({ auth: token });
  const rows = [];
  let cursor;
  do {
    const res = await notion.dataSources.query({
      data_source_id: DATA_SOURCE_ID, page_size: 100, start_cursor: cursor,
    });
    rows.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);

  async function children(id) {
    const out = [];
    let c;
    do {
      const res = await notion.blocks.children.list({
        block_id: id, page_size: 100, start_cursor: c,
      });
      out.push(...res.results);
      c = res.has_more ? res.next_cursor : undefined;
    } while (c);
    for (const b of out) {
      if (b.has_children && ['toggle', 'column_list', 'column'].includes(b.type)) {
        b._children = await children(b.id);
      }
    }
    return out;
  }

  const ds = await notion.dataSources.retrieve({ data_source_id: DATA_SOURCE_ID });
  const iconUrl = ds.icon?.external?.url ?? ds.icon?.file?.url ?? null;

  const blocks = {};
  for (const r of rows) {
    const p = r.properties;
    if (p['公開']?.checkbox && !p['外部サイト優先']?.checkbox) {
      blocks[r.id] = await children(r.id);
    }
  }
  return { rows, blocks, iconUrl };
}

let raw;
if (process.env.NOTION_TOKEN) {
  raw = await fetchViaApi(process.env.NOTION_TOKEN);
} else {
  raw = JSON.parse(await fs.readFile(path.join(ROOT, 'source/raw.json'), 'utf-8'));
  console.log('NOTION_TOKEN が無いため source/raw.json を使用');
}

pageLinks = new Map(raw.rows.map((r) => {
  const key = r.id.replaceAll('-', '').slice(-8);
  const external = !!r.properties['外部サイト優先']?.checkbox;
  const url = r.properties['元URL']?.url ?? '';
  return [r.id, external ? url : `../${key}/`];
}));
const characters = raw.rows
  .map((r) => normalizeRow(r, raw.blocks))
  .filter((c) => c.published);

await buildImages();
if (raw.iconUrl) {
  const res = await fetch(raw.iconUrl);
  if (res.ok) {
    const input = Buffer.from(await res.arrayBuffer());
    await sharp(input).resize(128, 128, { fit: 'cover' })
      .png().toFile(path.join(ROOT, 'public/favicon.png'));
    console.log('favicon: public/favicon.png');
  }
}
await fs.writeFile(
  path.join(DATA_DIR, 'characters.json'),
  JSON.stringify(characters, null, 1),
);
console.log(`characters: ${characters.length} (external ${characters.filter((c) => c.external).length})`);
