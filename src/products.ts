import type { Product } from './catalog'
import imported from './products-imported.json'

const groups: Record<string, [string, number][]> = {
  カメラ: [
    ['ソニー α7 IV ILCE-7M4 ボディ', 270000], ['ソニー α6700 ILCE-6700 ボディ', 195000],
    ['キヤノン EOS R8 ボディ', 230000], ['キヤノン EOS R7 ボディ', 180000],
    ['ニコン Z5II ボディ', 240000], ['ニコン Z50II ダブルズームキット', 175000],
    ['富士フイルム X-T5 ボディ', 260000], ['富士フイルム X-S20 ボディ', 190000],
    ['パナソニック LUMIX S5II DC-S5M2 ボディ', 230000], ['リコー GR IIIx', 160000],
  ],
  パソコン・タブレット: [
    ['Apple MacBook Air 13インチ M4 256GB', 165000], ['Apple MacBook Air 15インチ M4 256GB', 200000],
    ['Apple MacBook Pro 14インチ M4 512GB', 250000], ['Apple iPad Pro 11インチ M4 256GB Wi-Fi', 170000],
    ['Apple iPad Pro 13インチ M4 256GB Wi-Fi', 220000], ['Apple iPad Air 13インチ M3 256GB Wi-Fi', 145000],
    ['Microsoft Surface Pro 11 Snapdragon X Plus 256GB', 185000], ['Microsoft Surface Laptop 7 13.8インチ Snapdragon X Plus', 190000],
    ['ASUS Zenbook 14 OLED UX3405', 175000], ['Lenovo ThinkPad X1 Carbon Gen 12', 255000],
  ],
  家電・AV: [
    ['デロンギ エレッタ エクスプロア ECAM45086T', 210000], ['デロンギ ディナミカ ECAM35035W', 150000],
    ['Sonos Arc Ultra サウンドバー', 150000], ['ソニー BRAVIA Theatre Bar 9 HT-A9000', 185000],
    ['パナソニック 4K有機EL VIERA TV-55Z90A', 240000], ['LG OLED evo OLED55C4PJA', 180000],
    ['エプソン ホームプロジェクター EH-TW7100', 180000], ['BenQ X3100i ゲーミングプロジェクター', 285000],
    ['Roborock S8 MaxV Ultra', 220000], ['SwitchBot お掃除ロボット S10', 120000],
  ],
  時計・楽器: [
    ['セイコー プロスペックス SBDC101', 155000], ['セイコー プロスペックス SBDC197', 175000],
    ['セイコー プレザージュ SARX055', 135000], ['シチズン アテッサ CC4055-65E', 260000],
    ['シチズン アテッサ CC4050-18L', 220000], ['カシオ G-SHOCK MTG-B3000D-1AJF', 145000],
    ['ヤマハ 電子ピアノ CLP-845', 255000], ['ローランド 電子ピアノ HP704', 200000],
    ['Fender American Professional II Stratocaster', 265000], ['ヤマハ エレキギター PACIFICA Professional PACP12', 280000],
  ],
}

const defaults = Object.entries(groups).flatMap(([category, items]) => items.map(([name, referencePrice]) => ({
  name, category, referencePrice,
  url: 'https://www.amazon.co.jp/s?' + new URLSearchParams({ k: name, 'low-price': '100000', 'high-price': '300000' }),
})))

export const products: Product[] = imported.length >= 40 ? imported : defaults
