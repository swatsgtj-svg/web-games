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

// ===== 「ナイス！」演出（docs/dodge/feature-nice.md の「6. 完成の基準」） =====
// すきまは、当たり判定（見た目の85%）どうしのすきまで測る。
// 「すきま ≤ プレイヤーの大きさ × 0.2」なら、ぎりぎり（dodge/script.js の NICE_GAP_RATIO）。
// テスト用の入口の dropRockBeside(すきまの倍率, 向き) で、プレイヤーの横にちょうどそのすきまで💩を落とす。

// 💩が全部なくなる（画面の下まで落ちきる）まで待つ
async function waitRocksGone(page) {
  await expect.poll(async () => (await gameState(page)).rocks, { timeout: 5000 }).toBe(0);
}

// ゲームの中の時間が seconds 秒すすむまで待つ（ページの中で待つので、待ち時間がずれにくい）
function waitGameTime(page, seconds) {
  return page.evaluate((seconds) => new Promise((resolve) => {
    const start = window.dodgeTest.state().elapsed;
    function check() {
      if (window.dodgeTest.state().elapsed - start >= seconds) resolve();
      else requestAnimationFrame(check);
    }
    check();
  }), seconds);
}

// スコアのうち「生き残った時間の点」以外のぶん（いちご・ナイスのボーナス）
function bonusOf(s) {
  return s.score - Math.floor(s.elapsed * 10);
}

test('ナイス1：ぎりぎりでよけたとき、「ナイス！」が表示され、スコアが +5点される', async ({ page }) => {
  // 右がわ・左がわ、すきまが小さいとき（見た目では重なっていそうなくらい）・0.2倍のすぐ内がわのとき
  // （ちょうど 0.2倍だと、小数の計算のごくわずかな誤差でどちらにも転ぶので、0.19倍で確かめる）
  for (const [gap, side] of [[0.1, 1], [0.1, -1], [0.01, 1], [0.19, -1]]) {
    await startQuiet(page);
    await page.evaluate(([gap, side]) => window.dodgeTest.dropRockBeside(gap, side), [gap, side]);
    await expect.poll(async () => (await gameState(page)).niceCount, { timeout: 3000 }).toBe(1);
    const s = await gameState(page);
    expect(s.playing).toBe(true);    // 当たっていない
    // 「ナイス！」の文字を1回出した（表示は0.8秒で消えるので、表示中の数ではなく「出した回数」で確かめる）
    expect(s.nicePopupCount).toBe(1);
    expect(bonusOf(s)).toBe(5);      // +5点
    await expect.poll(async () => Number(await page.locator('#score').textContent())).toBeGreaterThanOrEqual(5);
    await waitRocksGone(page);
  }
});

test('ナイス2：ぎりぎりではない（離れている）ときは表示されず、点数も増えない', async ({ page }) => {
  // 0.2倍のすぐ外がわ、大きく離れているとき
  for (const [gap, side] of [[0.21, 1], [0.21, -1], [1, 1]]) {
    await startQuiet(page);
    await page.evaluate(([gap, side]) => window.dodgeTest.dropRockBeside(gap, side), [gap, side]);
    await waitRocksGone(page);
    const s = await gameState(page);
    expect(s.playing).toBe(true);
    expect(s.niceCount).toBe(0);
    expect(s.nicePopupCount).toBe(0);
    expect(bonusOf(s)).toBe(0);
  }
});

test('ナイス3：当たったときは「ナイス！」が表示されない（ゲームオーバーになる）', async ({ page }) => {
  // 真上と、当たり判定がほんの少し重なるくらいの横（すきまがマイナス）
  for (const drop of ['center', 'edge']) {
    await startQuiet(page);
    await page.evaluate((drop) => {
      if (drop === 'center') window.dodgeTest.dropRock();
      else window.dodgeTest.dropRockBeside(-0.02, 1);
    }, drop);
    await expect(page.locator('#screen-over')).toBeVisible({ timeout: 3000 });
    const s = await gameState(page);
    expect(s.playing).toBe(false);
    expect(s.niceCount).toBe(0);
    expect(s.nicePopupCount).toBe(0);
  }
});

test('ナイス4：1つの💩では、「ナイス！」は1回しか起きない', async ({ page }) => {
  await startQuiet(page);
  await page.evaluate(() => window.dodgeTest.dropRockBeside(0.1, 1));
  // 💩が画面の下まで落ちきるまで見ていても、1回のまま
  await waitRocksGone(page);
  const s = await gameState(page);
  expect(s.niceCount).toBe(1);
  expect(s.nicePopupCount).toBe(1);
  expect(bonusOf(s)).toBe(5);
});

test('ナイス5：0.5秒以内に続けて起きたときは、表示は1つにまとまり、点数は起きた回数ぶん増える', async ({ page }) => {
  // (1) 左右に同時に2つ → 同時に起きる
  await startQuiet(page);
  await page.evaluate(() => {
    window.dodgeTest.dropRockBeside(0.1, 1);
    window.dodgeTest.dropRockBeside(0.1, -1);
  });
  await waitRocksGone(page);
  let s = await gameState(page);
  expect(s.niceCount).toBe(2);
  expect(s.nicePopupCount).toBe(1); // 表示は1つ
  expect(bonusOf(s)).toBe(10);      // 点数は 2回ぶん

  // (2) 0.2秒ずらして2つ → 0.5秒以内なので、まとまる
  await startQuiet(page);
  await page.evaluate(() => window.dodgeTest.dropRockBeside(0.1, 1));
  await waitGameTime(page, 0.2);
  await page.evaluate(() => window.dodgeTest.dropRockBeside(0.1, -1));
  await waitRocksGone(page);
  s = await gameState(page);
  expect(s.niceCount).toBe(2);
  expect(s.nicePopupCount).toBe(1);
  expect(bonusOf(s)).toBe(10);

  // (3) 0.7秒ずらして2つ → 0.5秒よりあとなので、表示は2回
  await startQuiet(page);
  await page.evaluate(() => window.dodgeTest.dropRockBeside(0.1, 1));
  await waitGameTime(page, 0.7);
  await page.evaluate(() => window.dodgeTest.dropRockBeside(0.1, -1));
  await waitRocksGone(page);
  s = await gameState(page);
  expect(s.niceCount).toBe(2);
  expect(s.nicePopupCount).toBe(2);
  expect(bonusOf(s)).toBe(10);
});

test('ナイス6：AIモードでは「ナイス！」が表示されず、AIのスコアもごほうびも変わらない', async ({ page, isMobile }) => {
  // AIのごほうびを記録する。ai.js の learn()（ごほうびで表を書きかえる関数）を、記録してから本物を呼ぶものに取りかえる
  await page.evaluate(() => {
    window.rewards = [];
    const realLearn = window.learn;
    window.learn = (brain, state, action, reward, nextState) => {
      window.rewards.push(reward);
      return realLearn(brain, state, action, reward, nextState);
    };
  });
  await press(page, page.locator('#ai-button'), isMobile);
  await press(page, page.locator('[data-speed="max"]'), isMobile);

  // しばらく練習させながら、ようすを何度も見る
  let nearMisses = 0;
  const badScores = [];
  const startTime = Date.now();
  while (Date.now() - startTime < 4000) {
    const s = await gameState(page);
    expect(s.mode).toBe('ai');
    expect(s.nicePopups).toBe(0); // 「ナイス！」は表示されない
    expect(s.niceCount).toBe(0);
    nearMisses = Math.max(nearMisses, s.nearMissCount);
    // AIのスコア = 生き残った時間の点 + 🍓50点 × 個数 のまま（+5点が入ると50で割り切れなくなる）
    if (bonusOf(s) % 50 !== 0) badScores.push(s);
    await page.waitForTimeout(50);
  }
  // AIも、ぎりぎりでよける場面はあった（それでも表示も点数も出ていない）
  expect(nearMisses).toBeGreaterThan(0);
  expect(badScores).toEqual([]);

  // ごほうびは今までどおり：生き残り +1（🍓をとったら +30 ずつ追加）か、当たったら -100 だけ
  const rewards = await page.evaluate(() => window.rewards);
  expect(rewards.length).toBeGreaterThan(100);
  const unknown = rewards.filter((r) => !(r === -100 || (r >= 1 && (r - 1) % 30 === 0)));
  expect(unknown).toEqual([]);
});

test('ナイス7：スマホ幅（375px）でも「ナイス！」の表示がはみ出さない', async ({ page }) => {
  // 画面の左はし・まん中・右はしで「ナイス！」を出して、文字がゲーム画面の中に収まっているかを調べる。
  // 遅いパソコンでも、調べる前に文字が消えてしまわないように、自動の画面更新を止めて
  // ゲームの時間を手で進め、「ナイス！」が出たらその場で（同じ呼び出しの中で）文字の位置を読む。
  // playing・stepWorld は dodge/script.js の中の名前で、テストからそのまま使っている
  for (const where of ['left', 'center', 'right']) {
    const result = await page.evaluate((where) => {
      window.dodgeTest.startQuiet();
      playing = false; // 自動の画面更新を止める
      const width = window.dodgeTest.state().width;
      window.dodgeTest.movePlayerTo(where === 'left' ? 0 : where === 'right' ? width : width / 2);
      // はしにいるときは、画面の内がわに💩を落とす
      window.dodgeTest.dropRockBeside(0.1, where === 'right' ? -1 : 1);
      for (let step = 0; step < 300 && window.dodgeTest.state().nicePopups === 0; step++) stepWorld(1 / 60);
      return { width: width, boxes: window.dodgeTest.niceTextBoxes() };
    }, where);
    expect(result.boxes.length, where).toBe(1);
    expect(result.boxes[0].left, where).toBeGreaterThanOrEqual(0);
    expect(result.boxes[0].right, where).toBeLessThanOrEqual(result.width);
    // ページ全体も横にはみ出していない
    const sizes = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      screenWidth: window.innerWidth,
    }));
    expect(sizes.pageWidth).toBeLessThanOrEqual(sizes.screenWidth);
  }
});

test('ナイス8：💩が速く、1コマが長い（1秒30コマ・20コマ）ときも、ぎりぎりの判定が飛ばされない', async ({ page }) => {
  // 自動で動く画面更新を止めて、ゲームの時間を決まったきざみ（dt）で手で進める。
  // 💩がいちばん速くなる経過40秒にして、💩の高さを少しずつずらしながら20回ずつ試す
  // （コマとコマのあいだに、ちょうど判定の場所を飛びこえてしまう高さがあっても見つけられるように）。
  // playing・elapsed・rocks・stepWorld は dodge/script.js の中の名前で、テストからそのまま使っている
  for (const fps of [30, 20]) {
    const results = await page.evaluate((fps) => {
      const dt = 1 / fps;
      const counts = [];
      for (let i = 0; i < 20; i++) {
        window.dodgeTest.startQuiet();
        playing = false; // 自動の画面更新を止める
        elapsed = 40;
        window.dodgeTest.dropRockBeside(0.1, i % 2 === 0 ? 1 : -1);
        const rock = rocks[rocks.length - 1];
        rock.y -= rock.speed * dt * (i / 20); // 高さを 1コマぶんの 0〜95% ずらす
        let hit = false;
        for (let step = 0; step < 200 && rocks.length > 0 && !hit; step++) hit = stepWorld(dt);
        counts.push(hit ? -1 : window.dodgeTest.state().niceCount);
      }
      return counts;
    }, fps);
    // 20回すべて、当たらずに「ナイス！」が1回ずつ起きている
    expect(results, `1秒${fps}コマ`).toEqual(new Array(20).fill(1));
  }
});
