// テストのときだけ使う、小さな Web サーバー（ファイルを配るだけ）。
// Node.js にはじめから入っている道具だけで作っているので、追加のインストールはいらない。
// file:// で開くより本物のサイトに近い形（http://）でゲームを開くために使う。
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'); // リポジトリのいちばん上のフォルダ
const PORT = 4173; // playwright.config.js と同じ番号にしておく

// ファイルの種類（拡張子）ごとに、ブラウザに伝える「中身の種類」
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

http.createServer((req, res) => {
  // URL の「?test=1」などをのぞいて、ファイルの場所だけにする
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    // 「%」のあとが正しくないなど、読めない URL のときはサーバーを止めずに断る
    res.writeHead(400);
    res.end('bad request');
    return;
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const filePath = path.join(ROOT, urlPath);

  // リポジトリの外のファイルは配らない
  if (!filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log(`テスト用サーバー: http://localhost:${PORT}/`);
});
