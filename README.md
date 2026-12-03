# Space Micro:Shooter

用 **micro:bit 藍牙體感** 駕駛的瀏覽器像素射擊遊戲 — 一個可以直接拿去上課的 Web Bluetooth 教學範例。

單一靜態網站、零外部依賴、零 build step：`index.html` 打開就玩。支援 micro:bit 傾斜控制，也支援鍵盤與觸控，方便未派機的同學。

<img src="docs/screenshot-gameplay.png" width="330" alt="Space Micro:Shooter 遊戲畫面">

> 課程重點不是「寫完一個遊戲」，而是讓學生親手看到 **輸入延遲、封包大小、更新頻率、插值** 如何影響手感。

**已實測：** micro:bit V2 + Chrome（macOS） — 藍牙 UART、A/B 按鈕、校正、商店流程全部正常。

| 標題畫面 | 補給站 |
|---|---|
| <img src="docs/screenshot-title.png" width="260" alt="標題畫面"> | <img src="docs/screenshot-shop.png" width="420" alt="補給站商店"> |

---

## 目錄

- [快速開始](#快速開始)
- [micro:bit 設定](#microbit-設定)
- [操作](#操作)
- [通訊協定](#通訊協定)
- [四個延遲／流暢度優化](#四個延遲流暢度優化)
- [商店與升級](#商店與升級)
- [破關](#破關)
- [專案結構](#專案結構)
- [測試](#測試)
- [課堂活動建議](#課堂活動建議)
- [已知限制](#已知限制)

---

## 快速開始

**網頁**（Chrome / Edge，桌面或 Android）：

```
https://harryw00.github.io/microbit-space-shooter/
```

本機測試（Web Bluetooth 允許 `localhost`）：

```bash
python3 -m http.server 8000
# 開 http://localhost:8000
```

沒有 micro:bit 也可以玩：用 `WASD`／方向鍵移動、`Space` 射擊，或在畫面上拖動（按住會自動開火）。

---

## micro:bit 設定

1. 開 [makecode.microbit.org](https://makecode.microbit.org)，新增專案。
2. 按 **Extensions** → 搜尋 **Bluetooth** → 加入（如果工具箱已有 `藍牙` 分類可跳過）。
3. 切到 **JavaScript**，把 [`microbit/main.ts`](microbit/main.ts) 全部貼上（覆蓋預設內容）。
4. 按「下載」取得 `.hex`，把檔案拖到 `MICROBIT` USB 磁碟。

**唔想編譯？** 直接下載 repo 內的 [`microbit/space-micro-shooter.hex`](microbit/space-micro-shooter.hex)，拖到 `MICROBIT` 即可。

> 程式會先亮一個心形，然後 **關閉 5×5 LED**（`led.enable(false)`）以節省 CPU；板子之後看起來是黑的，這是正常的。

**校正**：把 micro:bit 放在你覺得「置中」的姿勢，按板上的 **B**（或網頁的「校正目前姿勢」）。
**射擊**：按 **A**。

---

## 課堂連線四步

![課堂連線四步：燒錄、藍牙連線、校正、起飛](docs/connection-steps.png)

1. **燒錄** — 把 [`space-micro-shooter.hex`](microbit/space-micro-shooter.hex) 拖入 `MICROBIT` 磁碟。
2. **連線** — 網頁按「連接 micro:bit」，在 Chrome 彈出選單選 `BBC micro:bit [xxxxx]`。
3. **校正** — 把板放在順手的角度，按 **B**，目前姿勢就會變成「中心」。
4. **起飛** — 按 **A** 射擊；傾斜板子移動戰機。

> 連接失敗時：先確認是用 Chrome / Edge、網址是 HTTPS 或 localhost，然後在系統藍牙設定「忘記裝置」再試。

---

## 操作

| 輸入 | 動作 |
|---|---|
| 傾斜 micro:bit | 移動戰機（X 軸左右，Y 軸前後） |
| micro:bit 按鈕 A | 射擊 |
| micro:bit 按鈕 B | 校正目前姿勢為中心 |
| `WASD` / 方向鍵 | 移動 |
| `Space`（按住） | 連續射擊 |
| 畫面上拖動 | 移動 + 自動開火 |
| `P` / `Esc` 或畫面右下角 ❚❚ | 暫停／繼續 |
| `F` | 除錯資訊（FPS、實體數、目前傾斜） |
| `1`–`6`（商店） | 快速購買對應裝備 |
| `Enter`（商店） | 繼續下一波 |

**手機／平板**：Android 的 Chrome 可以同時用藍牙與觸控；iOS 的 Safari / Chrome 沒有 Web Bluetooth，只能觸控遊玩（想用 micro:bit 可試 Bluefy 或 iOSWebBLE 擴充）。觸控時在畫面上拖動即可移動，按住會自動開火；戰機會停在手指上方約 60px，避免遮擋。

**暫停／放棄**：暫停後可以繼續，或按「放棄任務」（需再按一次確定）返回標題。放棄不會保存今次分數，但已寫入的最佳紀錄不受影響。

---

## 通訊協定

每個指令一行，以 `\n` 結尾（MakeCode 的 `uartWriteLine` 會送 `\r\n`，解析器會處理）。

| 方向 | 封包 | 長度 | 意思 |
|---|---|---|---|
| 板 → 網頁 | `3,-4\n` | 6 bytes | 傾斜值，X,Y ∈ −10…10 |
| 板 → 網頁 | `s\n` | 2 bytes | 按鈕 A：射擊 |
| 板 → 網頁 | `c\n` | 2 bytes | 按鈕 B：校正 |
| 板 → 網頁 | `p\n` | 2 bytes | ping（保留） |

**為何要短？** BLE 每個封包的有效負載很小，傳得越長越密就越容易排隊。舊版 `"1024,-1024\n"` 是 11 bytes，新版 `"5,-3\n"` 只有 5 bytes，而且數值已經是人類可讀的 −10…10，網頁不用再做除法。

**向後兼容**：`protocol.js` 仍接受舊版 ±1023 原始值（自動 ÷102.4），也接受 `(x),(y)` 格式。若數值超過 ±10，會當作原始加速度處理。

**更新頻率**：micro:bit 每 **40 ms** 送一次（25 Hz）。這個頻率足夠讓畫面順滑，又不會塞爆 BLE；網頁端再用插值補到 60/120 FPS。

---

## 四個延遲／流暢度優化

### 1. 縮短封包 + 限制發送頻率

- `microbit/main.ts`：加速度 ÷100、夾在 ±10、`uartWriteLine("x,y")`、`basic.pause(40)`。
- `js/protocol.js`：累積 buffer，遇 `\n` 才解析，處理「半包」與「黏包」。

```ts
bluetooth.uartWriteLine("" + x + "," + y)
basic.pause(40)          // 25 Hz，唔好無間斷狂射
```

### 2. 移動插值（Lerp）

藍牙 25 Hz，螢幕 60/120 Hz。收到座標時**不直接改位置**，只更新目標速度：

```js
// game.js — updatePlayerInput()
tiltTargetX = smoothX * MAX_SPEED * sensitivity;
p.tx = tiltTargetX + keyboard + pointer;

// game.js — updatePlayer()
p.vx = approach(p.vx, p.tx, 0.085, dt);   // 指數平滑，幀率無關
p.x += p.vx * dt;
```

`approach()` 用 `1 - Math.exp(-dt/tau)`，所以 60 Hz 與 120 Hz 的手感一致。

### 3. 只保留最新座標；Canvas + 預烘焙

- `ble.js`：一批資料如果有多筆座標（藍牙塞車後湧入），只取最後一筆，前面丟棄，並在面板顯示「捨棄舊樣本」次數。
- `sprites.js`：每個精靈只畫一次到 off-screen canvas，之後每幀 `drawImage`，不再逐格 `fillRect`。
- `game.js`：靜態背景（星雲、星系、行星）預先烘焙；每幀只畫 84 顆星 + 動態物件。
- 遙測面板 **每 125 ms 才更新一次 DOM**，不是每個 BLE 封包都改 DOM。

### 4. micro:bit 端

- `led.enable(false)`：不再掃描 5×5 LED。
- 按鈕 A/B 用 `input.onButtonPressed` 事件，不放在 `forever` 輪詢。
- `forever` 只做「讀加速度 → 壓縮 → 送出 → pause」，不 `showNumber`、不 `plot`。

### 額外做過的事

- **固定時間步**：遊戲邏輯固定 1/60 秒，用 accumulator 追時間；120 Hz 螢幕不會令遊戲快一倍。
- **渲染插值**：玩家與子彈用 `alpha` 在上一格與今格之間插值。
- **粒子上限 280**、敵方子彈上限 90：避免爆機時 GC 卡頓。
- **物件重用**：精靈 canvas 快取，避免每幀重新 allocate。

---

## 商店與升級

每清一波會開補給站（首領波之後也會）。金幣來自：射爆金幣、擊落敵機、清波獎勵。

| 裝備 | 等級 | 價格（金幣） | 效果 |
|---|---|---|---|
| 主炮火力 | 1 → 4 | 30 / 70 / 140 | 單發 → 2 / 3 / 5 連發，射速提升 |
| 機體護盾 | 0 → 3 | 35 / 75 / 120 | 每級 +30 最大 HP，即時修復 30 |
| 裝甲鍍層 | 0 → 2 | 45 / 100 | 傷害 −18% / −33% |
| 金幣磁石 | 0 → 2 | 25 / 60 | 吸取範圍 24 → 54 → 84 px |
| 尋金程式 | 0 → 2 | 30 / 70 | 32% / 64% 機會金幣 ×2 |
| 緊急維修 | — | 20 | 即時回復 30 HP，可重複買 |

- 每 **5 波** 一次首領：扇形彈幕 + 瞄準彈，血條在 HUD 下方。
- 擊落敵機有 7% 掉落道具：`R` 連射 9 秒、`S` 護盾 7 秒、`+` 回復 28 HP。
- 連擊（Combo）最高 ×3，中彈歸零。
- 最佳分數與最高波次存在 `localStorage`，可從面板重設。

> 升級只在今次任務有效；任務結束後重置。這個設計讓學生每一局都要重新做資源分配決策。

---

## 破關

<img src="docs/screenshot-win.png" width="300" alt="任務完成結算畫面">

兩種情況會進入「任務完成」結算：

1. 完成第 **25 波**（第 25 波是首領戰）；或
2. 在補給站把五條升級線全部升到滿級，按「完成任務」；或清波時已經全滿。

結算會顯示得分、波次、擊落數、戰鬥用時，並按剩餘 HP 評級：**S ≥ 80%、A ≥ 55%、B ≥ 30%、其餘 C**。第一次破關後，標題畫面會出現 `CLEARED` 徽章。

- 想改長度：`js/game.js` 頂部的 `WIN_WAVE`。
- 想快速測試：console 執行 `MB.debug.victory()`；或先 `MB.debug.maxUpgrades()` 再清一波，測試「全裝備滿級」結局。

---

## 專案結構

```
index.html            版面：機台、控制台、商店 modal
styles.css            視覺系統、container query 響應式排版
js/protocol.js        短封包協定 + 半包／黏包解析（可獨立測試）
js/ble.js             Web Bluetooth UART 連線、統計、座標去重
js/sprites.js         像素圖資料 + off-screen 預烘焙
js/sfx.js             WebAudio 8-bit 音效（無音檔）
js/shop.js            商店目錄、卡片渲染、購買
js/game.js            遊戲核心：固定步進、插值、碰撞、關卡、首領
js/main.js            介面接線、主迴圈、遙測、鍵盤／觸控
microbit/main.ts      MakeCode 手掣程式（貼上即用）
microbit/pxt.json     pxt / MakeCode 專案描述
tests/                Node 單元測試（protocol、sprite 尺寸）
docs/                 課堂教案
```

---

## 測試

```bash
node tests/protocol.test.js
node tests/sprites.test.js
```

瀏覽器手動檢查清單：

- [ ] 開頁無 console error
- [ ] 開始任務 → 有金幣、敵機、可射擊
- [ ] 拖動畫面可移動、按住可連射
- [ ] 右下角暫停掣／`P` 可暫停，繼續與放棄（兩次確認）正常
- [ ] 清波 → 商店打開，買得起／買不起狀態正確
- [ ] 第 5 波首領出現，血條正常
- [ ] 第 25 波（或全裝備滿級）顯示「任務完成」，評價與用時正常
- [ ] 破關後標題出現 `CLEARED`，重設紀錄後消失
- [ ] 中彈扣血、HP 歸零顯示結算，重新載入仍見最佳紀錄
- [ ] 視窗縮到 390 px 寬，標題、商店、按鈕仍可讀

---

## 課堂活動建議

詳細教案見 [`docs/LESSON-PLAN.md`](docs/LESSON-PLAN.md)。

1. **量度延遲**：把 `pause(40)` 改成 `pause(200)`，觀察角色跟手程度；再改回 40，比較分別。
2. **封包瘦身**：把 `"x,y"` 改成 `"xxxyyy"` 或加長前綴，用面板的「封包頻率／間隔」觀察變化。
3. **調手感**：改 `MAX_SPEED`、`approach()` 的 `tau`、死區，討論「靈敏」與「穩定」的取捨。
4. **加一件裝備**：在 `shop.js` 的 `CATALOG` 加新項目，在 `game.js` 實作效果（例如「僚機 +1」）。
5. **改經濟**：調整價格與清波獎勵，試玩兩局，看玩家是否總能買到關鍵升級。
6. **改結局**：把 `WIN_WAVE` 改成 3，試玩到破關，再討論 25 波是否太長／太短。

---

## 已知限制

- **Web Bluetooth 只支援 Chromium**：Chrome / Edge（桌面、Android）。iOS 的 Safari / Chrome 全部不支援，iPad 課堂請用預先配對的 Android 平板或桌面電腦。
- 必須 **HTTPS 或 localhost**。GitHub Pages 預設 HTTPS，所以可以直接用。
- micro:bit 需先燒錄本專案的 UART 程式；原廠出廠韌體沒有這個服務。
- **micro:bit V2 已實測**；V1 使用同一個 UART 服務，理論上兼容，但未經實測。
- 首次連接由瀏覽器選單配對；如果之前配對過其他服務，可能要在系統藍牙設定中「忘記裝置」再試。
- 遊戲使用 360×640 邏輯解像度，桌面會放大顯示（`image-rendering: pixelated`）。

---

## License

MIT © 2026 Harry Wan
