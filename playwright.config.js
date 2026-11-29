// Playwright（ブラウザを自動で動かす道具）の設定ファイル。
// `npm test` を実行すると、この設定を読んで tests/ の中のテストを動かす。
const { defineConfig } = require('@playwright/test');

const PORT = 4173; // テスト用サーバーの番号（tests/server.js と同じ）

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30 * 1000,         // 1つのテストにかけてよい時間（30秒）。AIのテストだけは中で長くしている
  retries: 0,                 // 失敗しても自動でやり直さない（ぶれて失敗したら、そのまま知らせる）
  reporter: [['list']],       // 結果を1行ずつ表示する
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  // テストの前に、小さな Web サーバー（tests/server.js）を自動で起動する
  webServer: {
    command: 'node tests/server.js',
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false, // ほかのサーバーがこの番号を使っていたら、まちがえて使わずにエラーで知らせる
  },
  // 同じテストを「パソコンの大きさ」と「スマホの大きさ」の2回動かす
  projects: [
    {
      name: 'pc',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'smartphone',
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 667 },
        hasTouch: true,        // タッチ操作ができる画面
        isMobile: true,        // スマホのように <meta name="viewport"> を使う
        deviceScaleFactor: 2,
      },
    },
  ],
});
