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
]);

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
        if (/^\d+$/.test(part) || TITLE_NOISE.has(part.toLowerCase())) {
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
    ['电子', ['电子', '电音', 'edm', 'electronic']],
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
