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

/** 品牌别名（中文 / 常见英文叫法）：键为数据里品牌名的小写形式，搜索与设备推荐都靠它转成英文品牌再匹配 */
const BRAND_ALIASES: Record<string, readonly string[]> = {
    sennheiser: ['森海塞尔', '森海', '声海'],
    sony: ['索尼'],
    apple: ['苹果'],
    samsung: ['三星'],
    xiaomi: ['小米', '米家'],
    redmi: ['红米'],
    huawei: ['华为'],
    oneplus: ['一加'],
    oppo: ['欧珀'],
    vivo: ['维沃'],
    realme: ['真我'],
    meizu: ['魅族'],
    lenovo: ['联想'],
    motorola: ['摩托罗拉'],
    google: ['谷歌'],
    microsoft: ['微软'],
    amazon: ['亚马逊'],
    jabra: ['捷波朗'],
    plantronics: ['缤特力'],
    anker: ['安克', '声阔', 'soundcore'],
    baseus: ['倍思'],
    edifier: ['漫步者'],
    '1more': ['万魔'],
    fiil: ['斐耳'],
    soundpeats: ['泥炭'],
    haylou: ['嘿喽'],
    skullcandy: ['骷髅头'],
    monster: ['魔声'],
    marshall: ['马歇尔'],
    razer: ['雷蛇'],
    logitech: ['罗技'],
    steelseries: ['赛睿'],
    corsair: ['海盗船'],
    hyperx: ['极度未知'],
    creative: ['创新'],
    philips: ['飞利浦'],
    moondrop: ['水月雨'],
    fiio: ['飞傲'],
    hifiman: ['海菲曼', '男人家'],
    audeze: ['奥蒂兹'],
    dunu: ['达音科'],
    simgot: ['兴戈'],
    'kiwi ears': ['奇异果'],
    tanchjim: ['天使吉米'],
    '7hz': ['七赫兹', '七赫'],
    tfz: ['锦瑟香也'],
    'audio-technica': ['铁三角'],
    beyerdynamic: ['拜亚动力', '拜雅', '拜亚', 'beyer'],
    akg: ['爱科技'],
    grado: ['歌德'],
    shure: ['舒尔'],
    bose: ['博士'],
    'bowers & wilkins': ['宝华韦健', 'b&w'],
    'bang & olufsen': ['b&o'],
    koss: ['高斯'],
    focal: ['劲浪'],
    denon: ['天龙'],
    yamaha: ['雅马哈'],
    pioneer: ['先锋'],
    onkyo: ['安桥'],
    panasonic: ['松下'],
    etymotic: ['音特美'],
    westone: ['威士顿'],
    'campfire audio': ['篝火'],
    shokz: ['韶音'],
    aftershokz: ['韶音'],
    fostex: ['丰达'],
    ultrasone: ['极致'],
    'soundmagic': ['声美'],
    superlux: ['舒伯乐'],
    takstar: ['得胜'],
    somic: ['硕美科'],
    aune: ['奥莱尔'],
    shanling: ['山灵'],
    hiby: ['海贝'],
    cayin: ['凯音'],
    ibasso: ['艾巴索'],
    meze: ['梅泽'],
};

/** 别名表反向索引：长别名优先替换，避免「拜亚」先命中「拜亚动力」 */
const ALIAS_ENTRIES: readonly { alias: string; brand: string }[] = Object.entries(
    BRAND_ALIASES,
)
    .flatMap(([brand, aliases]) =>
        aliases.map(alias => ({
            alias: alias.toLowerCase(),
            brand: brand.replace(/[^a-z0-9]+/g, ''),
        })),
    )
    .filter(entry => entry.brand.length > 0)
    .sort((a, b) => b.alias.length - a.alias.length);

/** 设备名里的中文 / 别名先换成英文品牌（如「小米 Buds 5」→ xiaomi buds 5） */
function translateDeviceAliases(text: string): string {
    let out = text.toLowerCase();
    for (const entry of ALIAS_ENTRIES) {
        if (out.includes(entry.alias)) {
            out = out.split(entry.alias).join(` ${entry.brand} `);
        }
    }
    return out;
}

/** 品牌的别名文本（拼到搜索索引里，中文品牌名也能搜到） */
function brandAliasText(brand: string | undefined): string {
    if (!brand) {
        return '';
    }
    const aliases = BRAND_ALIASES[brand.toLowerCase()];
    return aliases ? aliases.join(' ') : '';
}

/** 型号搜索里没实际意义的通用词（只输入它们时忽略，搭配品牌一起输入时不影响） */
const CJK_GENERIC_TERMS = new Set([
    '耳机',
    '蓝牙',
    '耳塞',
    '头戴',
    '入耳',
    '音箱',
    '音响',
    '无线',
    '有线',
    '耳麦',
]);

/** 归一成可比较的紧凑串（小写、去标点空格） */
function compactText(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function getSearchIndex() {
    const current = currentView();
    if (!current.search) {
        current.search = current.list.map(preset => ({
            preset,
            haystack: `${preset.brand ?? ''} ${preset.name} ${brandAliasText(preset.brand)}`.toLowerCase(),
        }));
    }
    return current.search;
}

/**
 * 按关键词搜索 AutoEq 型号（空格分词、全部命中；品牌与型号都能搜；结果截断 limit）
 * 空关键词返回空数组；已按品牌 + 型号排好序，前缀命中的排前面
 */
function searchAutoEq(query: string, limit = 80): readonly AutoEqPreset[] {
    const rawTerms = query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(term => term.length > 0);
    if (rawTerms.length === 0) {
        return [];
    }
    const specific = rawTerms.filter(term => !CJK_GENERIC_TERMS.has(term));
    const terms = specific.length > 0 ? specific : rawTerms;
    const prefix = terms[0]!;
    const matched: { preset: AutoEqPreset; rank: number }[] = [];
    for (const row of getSearchIndex()) {
        if (!terms.every(term => row.haystack.includes(term))) {
            continue;
        }
        const name = row.preset.name.toLowerCase();
        const brand = (row.preset.brand ?? '').toLowerCase();
        const alias = brandAliasText(row.preset.brand).toLowerCase();
        const rank =
            name.startsWith(prefix) ||
            brand.startsWith(prefix) ||
            alias.startsWith(prefix)
                ? 0
                : name.includes(prefix) ||
                  brand.includes(prefix) ||
                  alias.includes(prefix)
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

/** 设备名里不代表型号的通用词（"Buds"/"Pro"/"Bluetooth" 等）：不能只靠它们推荐 */
const DEVICE_GENERIC_TOKENS = new Set([
    'bluetooth',
    'audio',
    'headset',
    'headphones',
    'headphone',
    'earbuds',
    'earbud',
    'earphone',
    'earphones',
    'bt',
    'a2dp',
    'handsfree',
    'handfree',
    'wireless',
    'stereo',
    'speaker',
    'speakers',
    'bud',
    'buds',
    'pro',
    'plus',
    'max',
    'anc',
    'on',
    'off',
    'le',
    'ldac',
    'aptx',
    'sbc',
    'aac',
    'hd',
    'mini',
    'lite',
    'se',
    'sound',
    'music',
    'gen',
    'generation',
    'edition',
    'version',
    'usb',
    'pair',
    'new',
]);

/** 拆成小写字母数字词 */
function textTokens(text: string): string[] {
    return text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(token => token.length > 0);
}

/** 型号名去掉通用词后剩下的有区分度的词 */
function distinctNameTokens(name: string): string[] {
    return textTokens(name).filter(
        token => token.length >= 2 && !DEVICE_GENERIC_TOKENS.has(token),
    );
}

/**
 * 按当前输出设备名推荐 AutoEq 型号（蓝牙名常带品牌前缀 / 后缀噪声，也可能是中文设备名）
 * 匹配顺序：归一后的完整「品牌+型号」或「型号」互相包含；其次型号的区分词全部出现在设备名里
 * 只在通用词（Buds / Pro / Speaker 等）上重合不算命中；找不到时返回空数组，由界面提示未匹配
 */
function recommendAutoEq(
    deviceName: string,
    limit = 5,
): readonly AutoEqPreset[] {
    const translated = translateDeviceAliases(deviceName);
    const device = compactText(translated);
    if (device.length < 3) {
        return [];
    }
    // 设备名只有通用词（"Bluetooth Speaker" / "Buds Pro"）时没有可匹配的型号
    const deviceDistinct = textTokens(translated).filter(
        token => token.length >= 2 && !DEVICE_GENERIC_TOKENS.has(token),
    );
    if (deviceDistinct.length === 0) {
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
        // 只有通用词的型号（"Buds" / "Buds Pro"）不能靠型号名直接命中
        const hasDistinctName = distinctNameTokens(preset.name).length > 0;
        let score = 0;
        if (device === fullCompact || (device === nameCompact && hasDistinctName)) {
            score = 1000;
        } else if (fullCompact.length >= 4 && device.includes(fullCompact)) {
            score = 900 - (device.length - fullCompact.length);
        } else if (
            nameCompact.length >= 5 &&
            hasDistinctName &&
            device.includes(nameCompact)
        ) {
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

/** 官方 AutoEq 曲线包（.mfeffect）的包 id：包内预设与内置曲线库一一重复，预设列表里按它去重 */
const AUTOEQ_CURVE_PACK_ID = 'starlisle-autoeq-curves';
/** AutoEq 参数版曲线包的包 id：几千条参数曲线不进预设条，只在「均衡预设」面板里搜索 */
const AUTOEQ_PARAMETRIC_PACK_ID = 'starlisle-autoeq-parametric';

export {
    AUTOEQ_CURVE_PACK_ID,
    AUTOEQ_PARAMETRIC_PACK_ID,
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
