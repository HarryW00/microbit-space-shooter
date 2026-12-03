/**
 * Space Micro:Shooter — micro:bit 手掣（MakeCode / JavaScript）
 *
 * 用法：https://makecode.microbit.org → 新專案 → JavaScript → 貼上本檔 → 下載 .hex
 *
 * 設計重點（同網頁端配合）：
 *   1. 每 40ms 送一次（25Hz）——夠順滑，又唔會塞爆 BLE
 *   2. 封包只有 3–6 bytes：「3,-4\n」而唔係「1024,-1024\n」
 *   3. 數值壓縮成 -10…10 整數，解析快、傳輸快
 *   4. 按鈕 A / B 用事件，唔擺入 forever 輪詢（射擊零延遲）
 *   5. 關閉 5×5 LED 矩陣，慳 CPU 同電
 */

// 1g 量程：最大傾斜大約 ±1024 mg，除以 100 剛好變成 ±10
input.setAccelerometerRange(AcceleratorRange.OneG)

const SEND_INTERVAL_MS = 40   // 25 Hz；想更順可改 30（33Hz），想慳電改 50
const MG_PER_UNIT = 100       // 100 mg = 1 個單位

// 啟動 BLE UART 服務（Web Bluetooth 靠這個服務收發）
bluetooth.startUartService()

// 開機拍一拍：亮個心形話你知通電了，然後關屏慳電
basic.showIcon(IconNames.SmallHeart)
basic.pause(300)
led.enable(false)              // 關閉 LED 矩陣：不再掃描 5×5 燈，減少 CPU 負擔

/**
 * 主迴圈：只做「讀加速度 → 壓縮 → 送出 → 等 40ms」
 * 唔好加 showNumber / plot，嗰啲會拖慢發送節奏。
 */
basic.forever(function () {
    let ax = input.acceleration(Dimension.X)
    let ay = input.acceleration(Dimension.Y)

    let x = Math.constrain(Math.round(ax / MG_PER_UNIT), -10, 10)
    let y = Math.constrain(Math.round(ay / MG_PER_UNIT), -10, 10)

    // 最短格式：x,y（唔加空格、唔加括號）
    bluetooth.uartWriteLine("" + x + "," + y)
    basic.pause(SEND_INTERVAL_MS)
})

// 按鈕 A：射擊（事件觸發，唔使等 forever 下一圈）
input.onButtonPressed(Button.A, function () {
    bluetooth.uartWriteLine("s")
})

// 按鈕 B：把目前姿勢設為「置中」（校正）
input.onButtonPressed(Button.B, function () {
    bluetooth.uartWriteLine("c")
})
