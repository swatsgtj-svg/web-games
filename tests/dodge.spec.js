// よけるゲームの自動テスト。
// docs/dodge/spec.md の「7. 完成の基準」の項目ごとに、テストを1つずつ書いている。
// playwright.config.js の設定で、どのテストも「パソコンの大きさ」と「スマホの大きさ（幅375px）」の2回動く。
//
// ゲームは ?test=1 を付けて開く。こうすると dodge/script.js の最後にある
// 「テスト用の入口」（window.dodgeTest）が使えるようになり、💩を決まった場所に落とせる。
const { test, expect } = require('@playwright/test');

const GAME_URL = '/dodge/index.html?test=1';

// ----- テストの中で何度も使う小さな関数 -----

// ゲームの今のようすを取り出す（dodge/script.js の dodgeTest.state()）
function gameState(page) {
  return page.evaluate(() => window.dodgeTest.state());
}

// AIの練習の記録を取り出す（dodge/script.js の dodgeTest.aiStats()）
function aiStats(page) {
  return page.evaluate(() => window.dodgeTest.aiStats());
}

// 💩も🍓も自動では出てこない状態で「自分で遊ぶ」を始める
async function startQuiet(page) {
  await page.evaluate(() => window.dodgeTest.startQuiet());
}

// ボタンや画面を押す。スマホの組では指でタップ、パソコンの組ではマウスでクリックする
async function press(page, locator, isMobile) {
  if (isMobile) await locator.tap();
  else await locator.click();
}

// 毎回、新しいページでゲームを開く（localStorage も空の状態から始まる）
test.beforeEach(async ({ page }) => {
  await page.goto(GAME_URL);
});

// ===== 基準1 =====
test('基準1：スマホ幅でも画面がはみ出さず、指で操作できる', async ({ page, isMobile }) => {
  // はみ出していないか：ページ全体の横幅が、画面の横幅より広くなっていない
  const sizes = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    screenWidth: window.innerWidth,
  }));
  expect(sizes.pageWidth).toBeLessThanOrEqual(sizes.screenWidth);

  // ゲーム画面（canvas）も画面の中に収まっている
  const box = await page.locator('#game').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(sizes.screenWidth);

  await startQuiet(page);
  const before = await gameState(page);
  // ゲーム画面の右はしの近くを押し続ける
  const touchX = box.x + box.width * 0.9;
  const touchY = box.y + box.height * 0.5;
  const target = touchX - box.x; // ゲーム画面の左はしから何pxの所か

  let cdp = null;
  if (isMobile) {
    // スマホ：指でさわった合図（タッチ）をブラウザに直接送る。離すまで「さわったまま」
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY }] });
  } else {
    // パソコン：マウスのボタンを押したままにする（ゲームは指とマウスを同じようにあつかう）
    await page.mouse.move(touchX, touchY);
    await page.mouse.down();
  }

  // 少しだけ待つと、右へ動き始めているが、まだ指の所には着いていない（瞬間移動しない）
  await page.waitForTimeout(80);
  const moving = await gameState(page);
  expect(moving.playerX).toBeGreaterThan(before.playerX);
  expect(moving.playerX).toBeLessThan(target - 5);

  // しばらく待つと、指の所（またはそれ以上行けない右はし）まで着く
  await expect.poll(async () => (await gameState(page)).playerX, { timeout: 3000 })
    .toBeGreaterThan(Math.min(target, before.width - before.playerSize / 2) - 2);

  if (isMobile) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.up();
  }
});

// ===== 基準2 =====
test('基準2：← → キー（A / D、Shift付きの大文字も）で操作でき、キーを押しても画面がスクロールしない', async ({ page }) => {
  await startQuiet(page);
  const scrollBefore = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));

  // スクロールは2つのしかけで止めている：
  //  ① CSS の overflow: hidden（ページをスクロールできなくする）
  //  ② 矢印キーの「本来の動き（スクロール）」を preventDefault で取り消す
  // ① があるとスクロール位置だけでは ② がこわれても気づけないので、② も直接確かめる。
  // 矢印キーが押されたとき、その「本来の動き」が取り消されていたかを記録しておく
  await page.evaluate(() => {
    window.arrowNotCanceled = [];
    window.addEventListener('keydown', (event) => {
      if (event.key.startsWith('Arrow') && !event.defaultPrevented) window.arrowNotCanceled.push(event.key);
    });
  });

  // キーを 0.2秒 押し続けて、プレイヤーがどちらへ動いたかを返す
  async function hold(keys) {
    const start = (await gameState(page)).playerX;
    for (const key of keys) await page.keyboard.down(key);
    await page.waitForTimeout(200);
    for (const key of [...keys].reverse()) await page.keyboard.up(key);
    const end = (await gameState(page)).playerX;
    return end - start;
  }

  expect(await hold(['ArrowRight'])).toBeGreaterThan(0); // → で右へ
  expect(await hold(['ArrowLeft'])).toBeLessThan(0);     // ← で左へ
  expect(await hold(['KeyD'])).toBeGreaterThan(0);       // D で右へ
  expect(await hold(['KeyA'])).toBeLessThan(0);          // A で左へ
  // Shift を押しながらだと、キーの名前が大文字の 'D' / 'A' になる。
  // 前に「大文字だと動かない」バグを直したので、それがもどっていないかを確かめる
  expect(await hold(['Shift', 'KeyD'])).toBeGreaterThan(0);
  expect(await hold(['Shift', 'KeyA'])).toBeLessThan(0);

  // スクロールの位置が変わっていない
  const scrollAfter = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  expect(scrollAfter).toEqual(scrollBefore);
  // 矢印キーの本来の動き（スクロール）が、毎回ちゃんと取り消されていた
  expect(await page.evaluate(() => window.arrowNotCanceled)).toEqual([]);
});

// ===== 基準3 =====
test('基準3：💩に当たると必ずゲームオーバー画面が出る', async ({ page }) => {
  // 真上・少し左・少し右の3か所で、それぞれ確かめる
  for (const shift of [0, -0.3, 0.3]) {
    await startQuiet(page);
    await expect(page.locator('#screen-over')).toBeHidden();
    await page.evaluate((shift) => {
      const s = window.dodgeTest.state();
      window.dodgeTest.dropRock(s.playerX + s.playerSize * shift);
    }, shift);
    await expect(page.locator('#screen-over')).toBeVisible({ timeout: 3000 });
    expect((await gameState(page)).playing).toBe(false);
  }
});

// ===== 基準4 =====
test('基準4：🍓を取ると +50 が表示され、スコアに足される', async ({ page }) => {
  await startQuiet(page);
  await page.evaluate(() => window.dodgeTest.dropBerry());

  // 🍓が取られるまで待つ
  await expect.poll(async () => (await gameState(page)).berries, { timeout: 3000 }).toBe(0);
  const s = await gameState(page);

  // 「+50」の文字が1つ表示されている（canvas の絵は読めないので、表示中の数で確かめる。0.8秒で消えるので、取った直後に見る）
  expect(s.popups).toBe(1);
  // スコア = 生き残った時間の点 + 50 になっている
  expect(s.score - Math.floor(s.elapsed * 10)).toBe(50);
  // 画面のスコア欄にも反映されている
  await expect.poll(async () => Number(await page.locator('#score').textContent())).toBeGreaterThanOrEqual(50);
});

// ===== 基準5 =====
test('基準5：ページを開き直してもハイスコアが残っている', async ({ page }) => {
  await startQuiet(page);
  await page.waitForTimeout(500); // 少し生き残って、0より大きいスコアにする
  await page.evaluate(() => window.dodgeTest.dropRock());
  await expect(page.locator('#screen-over')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('#new-record')).toBeVisible(); // 「ハイスコア更新！」

  const score = await page.locator('#final-score').textContent();
  expect(Number(score)).toBeGreaterThan(0);
  await expect(page.locator('#high-score')).toHaveText(score);

  // ページを開き直す
  await page.reload();
  await expect(page.locator('#high-score')).toHaveText(score);
});

// ===== 基準6 =====
// 本物のタブ切りかえは自動テストではできないので、
// 「タブがかくれた」「ほかのアプリをさわった」ときにブラウザが出す合図を、にせもので送って確かめる。
// 本物のタブ切りかえは、game-tester が手で確かめる。
test('基準6：タブを切りかえると一時停止し、再開すると続きから遊べる（にせの合図で確かめる）', async ({ page, isMobile }) => {
  const pauseScreen = page.locator('#screen-pause');

  // --- (1) タブがかくれた合図（visibilitychange）→ タップ／クリックで再開 ---
  await startQuiet(page);
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    // document.hidden（ページがかくれているか）を「かくれている」にしてから合図を送る
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(pauseScreen).toBeVisible();
  const atPause = await gameState(page);
  expect(atPause.paused).toBe(true);

  // 止まっている間は時間が進まない
  await page.waitForTimeout(500);
  expect((await gameState(page)).elapsed).toBe(atPause.elapsed);

  // タブにもどった（かくれていない）ことにして、一時停止画面を押して再開する
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await press(page, pauseScreen, isMobile);
  await expect(pauseScreen).toBeHidden();
  await page.waitForTimeout(300);
  const resumed = await gameState(page);
  expect(resumed.paused).toBe(false);
  expect(resumed.playing).toBe(true);
  // 0にもどらず、止めたときの続きから時間とスコアが増えている
  expect(resumed.elapsed).toBeGreaterThan(atPause.elapsed);
  expect(resumed.score).toBeGreaterThanOrEqual(atPause.score);

  // --- (2) ほかのアプリをさわった合図（blur）→ Enter キーで再開 ---
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(pauseScreen).toBeVisible();
  const atPause2 = await gameState(page);
  await page.keyboard.press('Enter');
  await expect(pauseScreen).toBeHidden();
  await page.waitForTimeout(300);
  expect((await gameState(page)).elapsed).toBeGreaterThan(atPause2.elapsed);
});

// ===== 基準7 =====
// AIの練習を「最速」で300回させるので、ほかのテストより時間がかかる（数秒〜30秒くらい）。
test('基準7：AIモードで練習を続けると、直近20回の平均が最初の20回の平均の1.5倍より上になる', async ({ page, isMobile }) => {
  test.setTimeout(120 * 1000); // このテストだけ、待ち時間の上限を2分にする

  await press(page, page.locator('#ai-button'), isMobile);
  await press(page, page.locator('[data-speed="max"]'), isMobile);

  const startTime = Date.now();
  await expect.poll(async () => (await aiStats(page)).episodes, { timeout: 110 * 1000, intervals: [500] })
    .toBeGreaterThanOrEqual(300);
  const seconds = ((Date.now() - startTime) / 1000).toFixed(1);

  const stats = await aiStats(page);
  // 練習が多すぎて記録がまとめられると「最初の20回」が分からなくなるので、そうなっていないことを先に確かめる
  expect(stats.firstAverage).not.toBeNull();
  // 結果を表示しておく（npm test の出力で、どれくらい上手くなったかが見える）
  console.log(`  AIの練習 ${stats.episodes}回（${seconds}秒）：最初の20回の平均 ${stats.firstAverage.toFixed(1)} → 直近20回の平均 ${stats.recentAverage.toFixed(1)}`);
  // 「少しでも上がればよい」だと、学習がこわれていても偶然合格することがあるので、
  // 最初の20回の平均の1.5倍より上になっていることを確かめる
  expect(stats.recentAverage).toBeGreaterThan(stats.firstAverage * 1.5);
});

// ===== 基準8 =====
test('基準8：AIの学習結果を保存し、ページを開き直しても続きから練習できる', async ({ page, isMobile }) => {
  await press(page, page.locator('#ai-button'), isMobile);
  await press(page, page.locator('[data-speed="max"]'), isMobile);
  await expect.poll(async () => (await aiStats(page)).episodes, { timeout: 20 * 1000 }).toBeGreaterThanOrEqual(30);

  // 早さを ×1 にもどす。最速のままだと、保存ボタンを押すまでのあいだに
  // 自動保存（50回ごと）が入って、保存ボタンがこわれていても気づけないことがあるため
  await press(page, page.locator('[data-speed="1"]'), isMobile);

  // 「保存」ボタンを押すと、ブラウザの保存場所（localStorage）に学習結果が入る。
  // 自動保存とまざらないように、先に保存場所を空にしておく
  await page.evaluate(() => localStorage.removeItem('dodge-ai-v2'));
  await press(page, page.locator('#ai-save-button'), isMobile);
  await expect(page.locator('#ai-message')).toHaveText('保存しました');
  const byButton = await page.evaluate(() => JSON.parse(localStorage.getItem('dodge-ai-v2')));
  expect(byButton.episodes).toBeGreaterThanOrEqual(30);

  // 「やめる」で練習を止める（止めるときにも保存される）。
  // 止めないと、開き直すまでのあいだにも練習が進んで回数がずれてしまう
  await press(page, page.locator('#ai-quit-button'), isMobile);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('dodge-ai-v2')));
  expect(saved.episodes).toBeGreaterThanOrEqual(byButton.episodes);

  // ページを開き直すと、スタート画面に「続きから」の案内が出る
  await page.reload();
  await expect(page.locator('#ai-note')).toHaveText(`前回の続きから練習するよ（これまで ${saved.episodes} 回練習）`);

  // AIモードを始めると、保存したときの回数と最高スコアから続く（早さは ×1 なので、すぐには増えない）
  await press(page, page.locator('#ai-button'), isMobile);
  await expect(page.locator('#ai-episodes')).toHaveText(String(saved.episodes));
  await expect(page.locator('#ai-best')).toHaveText(String(saved.best));
  // 冒険する確率（ε）も、保存したときと同じ値から続く（学習の進み具合がもどっている）
  expect((await aiStats(page)).epsilon).toBeCloseTo(saved.epsilon, 10);
});

// ===== おまけ：普通に遊ぶときは、テスト用の入口がない =====
test('おまけ：?test=1 を付けないと、テスト用の入口は使えない', async ({ page }) => {
  await page.goto('/dodge/index.html');
  expect(await page.evaluate(() => typeof window.dodgeTest)).toBe('undefined');
  // ふつうのスタート画面が出ている
  await expect(page.locator('#screen-start')).toBeVisible();
});
