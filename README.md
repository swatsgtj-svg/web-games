# web-games

## 自動テストの動かし方

ゲームが企画書の「完成の基準」どおりに動くかを、Playwright（ブラウザを自動で動かす道具）で確かめます。
Playwright はテストのためだけに使い、ゲームのファイルからは読みこみません。

```bash
npm install
```

```bash
npx playwright install chromium
```

（上の2つは最初の1回だけ。2つめはテスト用のブラウザをダウンロードします）

```bash
npm test
```

パソコンの大きさと、スマホの大きさ（幅375px）の両方でテストが動きます。
