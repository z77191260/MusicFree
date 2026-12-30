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

import { AUTO_EQ_ROWS } from './autoEqRows';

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
    /** 品牌（大库项有；精简 12 条此前没记，缺省按型号原文匹配） */
    brand?: string;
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

/** 解析大库紧凑行：每行多条 ';' 分条，'|' 分字段（id|品牌|型号|10 段增益） */
function parseRows(raw: string): AutoEqPreset[] {
    const out: AutoEqPreset[] = [];
    for (const line of raw.split('\n')) {
        if (!line.trim()) {
            continue;
        }
        for (const item of line.split(';')) {
            const parts = item.split('|');
            if (parts.length < 4) {
                continue;
            }
            const id = parts[0]!;
            const brand = parts[1]!;
            const name = parts[2]!;
            const values = parts[3]!.split(',').map(Number);
            if (
                !id ||
                values.length !== 10 ||
                values.some(v => !Number.isFinite(v))
            ) {
                continue;
            }
            out.push({
                id,
                brand,
                name,
                curve: values as unknown as AutoEqCurve,
            });
        }
    }
    return out;
}

const CURATED_IDS = new Set(AUTOEQ_PRESETS.map(preset => preset.id));
const BIG_LIBRARY: readonly AutoEqPreset[] = parseRows(AUTO_EQ_ROWS).filter(
    preset => !CURATED_IDS.has(preset.id),
);

/** 全量 AutoEq 库（精简 12 条 + 大库 3900+ 条） */
const AUTOEQ_LIBRARY: readonly AutoEqPreset[] = [
    ...AUTOEQ_PRESETS,
    ...BIG_LIBRARY,
];

const LIBRARY_BY_ID = new Map<string, AutoEqPreset>(
    AUTOEQ_LIBRARY.map(preset => [preset.id, preset]),
);

/** 用户导入的额外曲线（来自曲线包；由核心层从持久化读回并注入，本目录不碰存储） */
let userCurves: readonly AutoEqPreset[] = [];

interface LibraryView {
    list: readonly AutoEqPreset[];
    byId: ReadonlyMap<string, AutoEqPreset>;
    search: readonly { preset: AutoEqPreset; haystack: string }[] | null;
    sorted: readonly AutoEqPreset[] | null;
}

let view: LibraryView | null = null;

/** 合并后的库视图：同 id 的用户曲线覆盖内置曲线，新 id 追加在后；有变更时整体重建 */
function currentView(): LibraryView {
    if (!view) {
        const overrides = new Map(userCurves.map(preset => [preset.id, preset]));
        const list: AutoEqPreset[] = AUTOEQ_LIBRARY.map(
            preset => overrides.get(preset.id) ?? preset,
        );
        for (const preset of userCurves) {
            if (!LIBRARY_BY_ID.has(preset.id)) {
                list.push(preset);
            }
        }
        view = {
            list,
            byId: new Map(list.map(preset => [preset.id, preset])),
            search: null,
            sorted: null,
        };
    }
    return view;
}

/** 替换用户导入的曲线（核心层在导入 / 初始化时调用）；重复 id 以后出现的为准 */
function setAutoEqUserCurves(curves: readonly AutoEqPreset[]): void {
    const byId = new Map<string, AutoEqPreset>();
    for (const preset of curves) {
        byId.set(preset.id, preset);
    }
    userCurves = [...byId.values()];
    view = null;
}

/** 合并后的全量库（内置 + 用户导入），浏览 / 搜索 / 推荐 / 导出都基于它 */
function autoEqLibrary(): readonly AutoEqPreset[] {
    return currentView().list;
}

function autoeqById(id: string): AutoEqPreset | undefined {
    return currentView().byId.get(id);
}

/** 归一成可比较的紧凑串（小写、去标点空格） */
function compactText(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function getSearchIndex() {
    const current = currentView();
    if (!current.search) {
        current.search = current.list.map(preset => ({
            preset,
            haystack: `${preset.brand ?? ''} ${preset.name}`.toLowerCase(),
        }));
    }
    return current.search;
}

/**
 * 按关键词搜索 AutoEq 型号（空格分词、全部命中；品牌与型号都能搜；结果截断 limit）
 * 空关键词返回空数组；已按品牌 + 型号排好序，前缀命中的排前面
 */
function searchAutoEq(query: string, limit = 80): readonly AutoEqPreset[] {
    const terms = query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(term => term.length > 0);
    if (terms.length === 0) {
        return [];
    }
    const prefix = terms[0]!;
    const matched: { preset: AutoEqPreset; rank: number }[] = [];
    for (const row of getSearchIndex()) {
        if (!terms.every(term => row.haystack.includes(term))) {
            continue;
        }
        const name = row.preset.name.toLowerCase();
        const brand = (row.preset.brand ?? '').toLowerCase();
        const rank =
            name.startsWith(prefix) || brand.startsWith(prefix)
                ? 0
                : name.includes(prefix) || brand.includes(prefix)
                ? 1
                : 2;
        matched.push({ preset: row.preset, rank });
    }
    matched.sort(
        (a, b) =>
            a.rank - b.rank ||
            (a.preset.brand ?? '').localeCompare(b.preset.brand ?? '') ||
            a.preset.name.localeCompare(b.preset.name),
    );
    return matched.slice(0, limit).map(row => row.preset);
}

/**
 * 按当前输出设备名推荐 AutoEq 型号（蓝牙名常带品牌前缀 / 后缀噪声）
 * 匹配：归一后的完整「品牌+型号」或「型号」彼此包含；命中数不足时返回空数组
 */
function recommendAutoEq(
    deviceName: string,
    limit = 5,
): readonly AutoEqPreset[] {
    const device = compactText(deviceName);
    if (device.length < 4) {
        return [];
    }
    const scored: { preset: AutoEqPreset; score: number }[] = [];
    for (const preset of currentView().byId.values()) {
        const nameCompact = compactText(preset.name);
        if (nameCompact.length < 3) {
            continue;
        }
        const fullCompact = compactText(
            `${preset.brand ?? ''}${preset.name}`,
        );
        let score = 0;
        if (device === fullCompact || device === nameCompact) {
            score = 1000;
        } else if (fullCompact.length >= 4 && device.includes(fullCompact)) {
            score = 900 - (device.length - fullCompact.length);
        } else if (nameCompact.length >= 4 && device.includes(nameCompact)) {
            score = 850 - (device.length - nameCompact.length);
        } else if (
            device.length >= 5 &&
            fullCompact.length >= 4 &&
            fullCompact.includes(device)
        ) {
            score = 800 - (fullCompact.length - device.length);
        }
        if (score > 0) {
            scored.push({ preset, score });
        }
    }
    scored.sort(
        (a, b) =>
            b.score - a.score ||
            a.preset.name.localeCompare(b.preset.name) ||
            a.preset.id.localeCompare(b.preset.id),
    );
    return scored.slice(0, limit).map(row => row.preset);
}

/** 无搜索词时的浏览列表：按品牌 + 型号排序后分页截取 */
function browseAutoEq(limit = 60, offset = 0): readonly AutoEqPreset[] {
    const current = currentView();
    if (!current.sorted) {
        current.sorted = [...current.list].sort(
            (a, b) =>
                (a.brand ?? '').localeCompare(b.brand ?? '') ||
                a.name.localeCompare(b.name),
        );
    }
    return current.sorted.slice(offset, offset + limit);
}

export {
    AUTOEQ_LIBRARY,
    autoEqLibrary,
    browseAutoEq,
    AUTOEQ_PRESETS,
    autoeqById,
    recommendAutoEq,
    searchAutoEq,
    setAutoEqUserCurves,
};
export type { AutoEqCurve, AutoEqPreset };
