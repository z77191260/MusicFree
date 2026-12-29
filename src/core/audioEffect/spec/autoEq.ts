/**
 * 精选 AutoEq 耳机均衡预设（10 段图形近似）
 *
 * 数据来源：AutoEq（https://github.com/jaakkopasanen/AutoEq ，MIT）里 oratory1990 测量源的 GraphicEQ.txt，
 * 在 31 / 62 / 125 / 250 / 500 / 1k / 2k / 4k / 8k / 16k Hz 按对数频率插值采样，并把峰值平移到 +5 dB
 * （整体偏移无意义，保留官方补偿曲线的相对走向；增益范围与内置曲线一致）
 * 这里只存结果数值，不内嵌原始长文本；内置预设短 id 为 `autoeq-<id>`，显示名是型号原文（不翻译）
 *
 * 移动端 src/core/audioEffect/spec 与桌面端 src/common/audioEffect 按桌面端 Prettier 配置格式化后内容一致。
 * 本目录只允许纯 TS、零外部 import（只能 import 目录内文件），不依赖 RN / Node / DOM。
 */

type AutoEqCurve = readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
];

interface AutoEqPreset {
    /** 预设短 id（完整 id = `builtin/autoeq-<id>`） */
    id: string;
    /** 型号展示名（原文；省略常见品牌前缀以便在 3 列预设网格里不截断到无法区分） */
    name: string;
    /** 10 段增益（dB，顺序同 GRAPHIC_EQ.freqs） */
    curve: AutoEqCurve;
}

const AUTOEQ_PRESETS: readonly AutoEqPreset[] = [
    {
        id: 'sony-wh1000xm4',
        name: 'WH-1000XM4',
        curve: [-4.4, -4, -6.5, -3, -0.7, 1.1, 5, -0.7, 0.3, -2.4],
    },
    {
        id: 'sony-wh1000xm5',
        name: 'WH-1000XM5',
        curve: [-3.3, -2.9, -5, -3.6, 0.9, 2.9, 5, -0.2, 2.1, 4.3],
    },
    {
        id: 'sennheiser-hd650',
        name: 'HD 650',
        curve: [5, 2.4, -1.8, -2.9, -1.3, -1.6, -0.1, -0.2, 3.3, -4],
    },
    {
        id: 'sennheiser-hd600',
        name: 'HD 600',
        curve: [5, 3, -1.3, -2.4, -0.9, -1.4, -0.6, -0.3, 1.8, -5.3],
    },
    {
        id: 'sennheiser-hd560s',
        name: 'HD 560S',
        curve: [5, 2.7, 0.2, -0.6, 0.2, -1, 0.7, 0.3, 3, -5.6],
    },
    {
        id: 'audio-technica-ath-m50x',
        name: 'ATH-M50x',
        curve: [2.8, 2.9, -1.1, 2.8, 3.8, 2.9, 3.5, 3.1, 5, -2.4],
    },
    {
        id: 'akg-k371',
        name: 'AKG K371',
        curve: [-2.9, -0.2, -2, -1.9, -0.5, -1.3, 0.2, 5, 0, 1],
    },
    {
        id: 'apple-airpods-max',
        name: 'AirPods Max',
        curve: [-2.8, -1.6, -1.4, -2.2, -0.9, -1.8, 2.4, 5, 4, -5],
    },
    {
        id: 'beyerdynamic-dt990-pro',
        name: 'DT 990 Pro',
        curve: [5, 1.4, -1.3, -0.6, 2.6, 1.3, 1.6, -0.1, -4.1, -10.2],
    },
    {
        id: 'samsung-galaxy-buds2-pro',
        name: 'Galaxy Buds2 Pro',
        curve: [1.2, 3, 2.6, 2.5, 3.2, 4.2, 3.7, 2.3, 5, -0.8],
    },
    {
        id: 'moondrop-aria',
        name: 'Moondrop Aria',
        curve: [2.8, 3, 1.2, 1.8, 3.8, 3.9, 3.8, 4.2, 5, -2.1],
    },
    {
        id: 'moondrop-blessing-2',
        name: 'Moondrop Blessing 2',
        curve: [5, 4.7, 2, 0.9, 2.3, 2.6, 1, 3.8, 2.8, -4.4],
    },
];

export { AUTOEQ_PRESETS };
export type { AutoEqCurve, AutoEqPreset };
