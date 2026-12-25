import { normField } from './text';

import type { MusicItem } from '@/types';

/**
 * 曲目级轻量特征：语言 / 版本 / 歌单标题标签 / 标签同义归一
 * 全部基于标题、歌手、专辑等现有文本字段推导，零网络请求、零音频分析
 */

export type TrackLanguage = 'zh' | 'ja' | 'ko' | 'en' | 'other' | 'unknown';

/** 推断曲目语言：假名 → 日文；谚文 → 韩文；汉字 → 中文；拉丁字母 → 英文 */
export function languageOf(item: MusicItem): TrackLanguage {
    const text = `${item.title ?? ''} ${item.artist ?? ''} ${item.alias ?? ''}`;
    if (!text.trim()) {
        return 'unknown';
    }
    if (/[\u3040-\u30ff]/.test(text)) {
        return 'ja';
    }
    if (/[\uac00-\ud7af]/.test(text)) {
        return 'ko';
    }
    if (/[\u4e00-\u9fff]/.test(text)) {
        return 'zh';
    }
    if (/[a-z]/i.test(text)) {
        return 'en';
    }
    return 'other';
}

export type TrackVersion =
    | 'main'
    | 'live'
    | 'remix'
    | 'dj'
    | 'instrumental'
    | 'cover'
    | 'acoustic'
    | 'demo';

const VERSION_PATTERNS: readonly (readonly [TrackVersion, RegExp])[] = [
    ['live', /\blive\b|现场版?|演唱会版?/i],
    ['remix', /\b(remix|rmx|mashup)\b|混音版?/i],
    ['dj', /\bdj\b|dj版/i],
    [
        'instrumental',
        /伴奏版?|纯音乐|instrumental|\binst\b|karaoke|消音版?|无和声/i,
    ],
    ['cover', /翻唱版?|\bcover\b/i],
    ['acoustic', /\bacoustic\b|不插电/i],
    ['demo', /\bdemo\b|小样/i],
];

/** 识别版本类型：原版之外的 Live / Remix / DJ / 伴奏 / 纯音乐 / 翻唱… */
export function versionOf(item: MusicItem): TrackVersion {
    const text = `${item.title ?? ''} ${item.alias ?? ''}`;
    for (const [version, pattern] of VERSION_PATTERNS) {
        if (pattern.test(text)) {
            return version;
        }
    }
    return 'main';
}

/**
 * 版本族键：去掉括号备注与版本关键词后的「歌名|歌手」
 * 同一首歌的原版 / Live / DJ 版共享该键，用于结果去重（同族只留一首）
 */
export function versionFamily(item: MusicItem): string {
    const rawTitle = typeof item.title === 'string' ? item.title : '';
    const title = normField(
        rawTitle
            .replace(/[（([【].*?[)）\]】]/g, ' ')
            .replace(
                /\b(live|remix|rmx|mashup|dj|acoustic|demo|cover|instrumental|inst|karaoke|version|edit|mix)\b/gi,
                ' ',
            )
            .replace(
                /现场版?|演唱会版?|混音版?|伴奏版?|纯音乐|翻唱版?|dj版?|消音版?/gi,
                ' ',
            ),
    );
    if (!title) {
        return '';
    }
    return `${title}|${normField(item.artist)}`;
}

/** 歌单标题里常见的营销词，不当标签 */
const TITLE_NOISE = new Set([
    '歌单',
    '每日',
    '每日更新',
    '每天更新',
    '持续更新',
    '更新',
    '推荐',
    '精选',
    '热门',
    '必备',
    '必听',
    '循环',
    '无损',
    '高音质',
    '抖音',
    '热门歌曲',
    'bgm',
    '背景音乐',
    '音乐',
    '歌曲',
    '排行',
    '榜单',
    '官方',
    '最新',
    '超好听',
    '好听',
    '合集',
    '系列',
    '完整版',
    '免费',
    '在线',
    '下载',
    '音乐馆',
    '金曲',
    '经典',
    '经典老歌',
    '老歌',
    '神曲',
    '热歌',
    '爆款',
    '刷屏',
    '网红',
    '串烧',
    '流行金曲',
    '怀旧金曲',
]);

/** 歌单 / 榜单标题里的营销词缀：整段里含这些词也不当标签（如「抖音热歌2024」「怀旧金曲」） */
const TITLE_NOISE_PART = /金曲|神曲|热歌|爆款|刷屏|经典老歌|网络歌曲|抖音热歌/;

const TITLE_SPLIT = /[|｜/\\,，、·•\-—–_~!！?？:：;；\s]+/;

/**
 * 从歌单标题提取弱标签：按分隔符切分，过滤纯数字 / 营销词，取前 4 个片段
 * 例：「华语流行｜治愈系｜2024」→ ['华语流行', '治愈系']
 */
export function titleTagsOf(title: string | undefined): string[] {
    if (!title) {
        return [];
    }
    const out: string[] = [];
    for (const raw of title.split(TITLE_SPLIT)) {
        const part = raw.trim();
        if (part.length < 2 || part.length > 10) {
            continue;
        }
        if (
            /^\d+$/.test(part) ||
            TITLE_NOISE.has(part.toLowerCase()) ||
            TITLE_NOISE_PART.test(part)
        ) {
            continue;
        }
        if (!out.includes(part)) {
            out.push(part);
        }
        if (out.length >= 4) {
            break;
        }
    }
    return out;
}

/** 同义 / 包含归一词表：[标准标签, 命中它的关键词（小写）] */
const TAG_CANONICAL: readonly (readonly [string, readonly string[]])[] = [
    ['华语', ['华语', '国语', '中文', 'mandopop', 'cpop', '中文歌']],
    ['粤语', ['粤语', 'cantopop']],
    ['欧美', ['欧美', '英文歌', 'western']],
    ['日语', ['日语', '日文', 'j-pop', 'jpop', '日系']],
    ['韩语', ['韩语', '韩文', 'k-pop', 'kpop']],
    ['流行', ['流行', 'pop', '芭乐']],
    ['摇滚', ['摇滚', 'rock']],
    ['民谣', ['民谣', 'folk']],
    ['说唱', ['说唱', '嘻哈', 'rap', 'hip-hop', 'hiphop', 'hip hop']],
    ['电子', ['电子', '电音', 'edm', 'electronic', '舞曲', 'disco', 'dance']],
    ['古典', ['古典', 'classical']],
    ['纯音乐', ['纯音乐', '轻音乐', 'instrumental']],
    ['爵士', ['爵士', 'jazz', 'r&b', 'rnb', '灵魂乐', 'soul']],
    ['古风', ['古风', '国风', '中国风']],
    ['二次元', ['动漫', '二次元', 'acg', '动画']],
    ['治愈', ['治愈', '放松', '减压']],
    ['伤感', ['伤感', '抒情', '悲伤', '失恋']],
];

/**
 * 标签归一 / 展开：一个原始标签可命中多个标准标签
 * 例：「华语流行」→ ['华语', '流行']；「Rock」→ ['摇滚']；未命中保留归一化原文
 */
export function expandTag(raw: string): string[] {
    const text = normField(raw);
    if (!text) {
        return [];
    }
    const hits: string[] = [];
    for (const [canonical, keywords] of TAG_CANONICAL) {
        if (canonical === text || keywords.some(k => text.includes(k))) {
            if (!hits.includes(canonical)) {
                hits.push(canonical);
            }
        }
    }
    return hits.length > 0 ? hits : [text];
}

/**
 * 标签维度：决定标签在相似度里的权重上限
 *  - genre / language：区分度最高，满权重
 *  - mood / scene：场景与情绪，适度降权（一个歌单常跨曲风拼盘）
 *  - other：未归类的原文标签，弱权重
 *  - noise：营销 / 传播泛词，直接丢弃（不进入相似度，也不参与类型级负反馈）
 */
export type TagDimension =
    | 'genre'
    | 'language'
    | 'mood'
    | 'scene'
    | 'other'
    | 'noise';

const GENRE_TAGS = new Set([
    '流行',
    '摇滚',
    '民谣',
    '说唱',
    '电子',
    '古典',
    '纯音乐',
    '爵士',
    '古风',
    '二次元',
]);
const LANGUAGE_TAGS = new Set(['华语', '粤语', '欧美', '日语', '韩语']);
const MOOD_TAGS = new Set([
    '治愈',
    '伤感',
    '怀旧',
    '清新',
    '浪漫',
    '快乐',
    '孤独',
]);
const SCENE_TAGS = new Set([
    '夜晚',
    '深夜',
    '学习',
    '运动',
    '情歌',
    '睡前',
    '助眠',
    '通勤',
    '旅行',
    '健身',
    '跑步',
    '游戏',
    '咖啡',
    '酒吧',
    '婚礼',
    '生日',
    '圣诞',
    '节日',
]);
/** 泛化 / 营销 / 传播标签：几乎无区分度，进相似度只会拉近不相关的歌 */
const NOISE_TAGS = new Set([
    '网络',
    '翻唱',
    '综艺',
    '金曲',
    '经典',
    '经典老歌',
    '老歌',
    '热门',
    '热歌',
    '神曲',
    '爆款',
    '刷屏',
    '抖音',
    '网红',
    '无损',
    '高音质',
    '免费',
    '每日推荐',
    '推荐',
    '精选',
    '音乐',
    '歌曲',
    '歌单',
    '排行',
    '榜单',
    '合集',
    '串烧',
    '好听',
    '必听',
]);
const NOISE_TAG_PART = /金曲|神曲|经典老歌|网络歌曲|抖音热歌|爆款|刷屏/;

/** 标签所属维度（先按归一词，再看原文 / 子串） */
export function tagDimensionOf(tag: string): TagDimension {
    const text = normField(tag);
    if (!text) {
        return 'noise';
    }
    if (GENRE_TAGS.has(text)) {
        return 'genre';
    }
    if (LANGUAGE_TAGS.has(text)) {
        return 'language';
    }
    if (MOOD_TAGS.has(text)) {
        return 'mood';
    }
    if (SCENE_TAGS.has(text)) {
        return 'scene';
    }
    if (NOISE_TAGS.has(text) || NOISE_TAG_PART.test(text)) {
        return 'noise';
    }
    return 'other';
}

/** 维度权重系数：作为标签权重的乘数，noise = 0 表示丢弃 */
export function tagWeightFactor(tag: string): number {
    switch (tagDimensionOf(tag)) {
        case 'genre':
        case 'language':
            return 1;
        case 'mood':
            return 0.6;
        case 'scene':
            return 0.4;
        case 'other':
            return 0.5;
        default:
            return 0;
    }
}

/** 曲目自带标签上限（防止插件塞进过多长尾标签撑爆候选缓存） */
export const MAX_ITEM_TAGS = 6;

/** 清洗曲目级 tags 字段：只收非空字符串，去重，限长限量 */
export function cleanItemTags(raw: unknown): string[] {
    if (!Array.isArray(raw)) {
        return [];
    }
    const out: string[] = [];
    for (const value of raw) {
        if (typeof value !== 'string') {
            continue;
        }
        const tag = value.trim();
        if (!tag || tag.length > 20) {
            continue;
        }
        if (!out.includes(tag)) {
            out.push(tag);
        }
        if (out.length >= MAX_ITEM_TAGS) {
            break;
        }
    }
    return out;
}

/**
 * 从歌单 / 榜单标题里提取可逐字升级为强标签的分类词
 * 只收曲风 / 语种这类高区分维度；「飙升榜」「治愈系」这类不进（前者是品牌词，后者仍走标题弱标签）
 */
export function strongTitleTags(title: string | undefined): string[] {
    const out: string[] = [];
    for (const part of titleTagsOf(title)) {
        for (const tag of expandTag(part)) {
            const dimension = tagDimensionOf(tag);
            if (dimension !== 'genre' && dimension !== 'language') {
                continue;
            }
            if (!out.includes(tag)) {
                out.push(tag);
            }
        }
    }
    return out;
}
