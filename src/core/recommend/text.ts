import { mediaKey, normalizeMatchText } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 稀疏向量：term → 权重 */
export type SparseVector = ReadonlyMap<string, number>;

/** 中英文混排下的常见虚词，不参与内容相似度 */
const STOP_WORDS = new Set([
    '的', '了', '和', '与', '在', '是', '我', '你', '他', '她', '它',
    'the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for', 'with',
    'feat', 'ft', 'live', 'remix', 'version', 'official', 'mv',
]);

/** 文本清洗用到的正则提到模块级复用，分词在每次刷新会对上千首歌跑很多次 */
const SPACES_RE = /[\s]+/g;
const NON_WORD_RE = /[^\p{L}\p{N} ]/gu;
const HAN_ONLY_RE = /^[\p{Script=Han}]+$/u;

/** 中文按 2-gram + 单字兜底，英文数字按词切；全角转半角、去标点 */
export function tokenize(text: string): string[] {
    const clean = text
        .toLowerCase()
        .replace(SPACES_RE, ' ')
        .replace(NON_WORD_RE, ' ')
        .trim();
    if (!clean) {
        return [];
    }
    const tokens: string[] = [];
    for (const chunk of clean.split(' ')) {
        if (!chunk) {
            continue;
        }
        if (HAN_ONLY_RE.test(chunk)) {
            // 中文：bigram 为主，单字在短词时补充，避免「七里香」与「七里」完全无关
            if (chunk.length === 1) {
                if (!STOP_WORDS.has(chunk)) {
                    tokens.push(chunk);
                }
                continue;
            }
            for (let i = 0; i < chunk.length - 1; i++) {
                const gram = chunk.slice(i, i + 2);
                if (!STOP_WORDS.has(gram)) {
                    tokens.push(gram);
                }
            }
            if (chunk.length <= 3 && !STOP_WORDS.has(chunk)) {
                tokens.push(chunk);
            }
        } else {
            // 英文 / 数字：按词边界已切开
            if (!STOP_WORDS.has(chunk) && chunk.length >= 2) {
                tokens.push(chunk);
            }
        }
    }
    return tokens;
}

/** 单曲文本特征缓存：同一份候选池在多次刷新里对象不变，分词（含正则）不必反复做 */
const tokenCache = new WeakMap<MusicItem, string[]>();

/** 单曲的文本特征：标题与歌手权重更高，专辑次之，平台仅作为弱特征 */
export function itemTokens(item: MusicItem): string[] {
    const cached = tokenCache.get(item);
    if (cached) {
        return cached;
    }
    const title = typeof item.title === 'string' ? item.title : '';
    const alias = typeof item.alias === 'string' ? item.alias : '';
    const artist = typeof item.artist === 'string' ? item.artist : '';
    const album = typeof item.album === 'string' ? item.album : '';
    const tokens = [
        ...tokenize(title),
        ...tokenize(title),
        ...tokenize(alias),
        ...tokenize(artist),
        ...tokenize(artist),
        ...tokenize(album),
    ];
    tokenCache.set(item, tokens);
    return tokens;
}

/** 归一化文本字段，缺失按空串处理 */
export function normField(value: unknown): string {
    return normalizeMatchText(typeof value === 'string' ? value : '');
}

/** 构建 IDF 表：出现越少的词区分度越高 */
export function buildIdf(docs: readonly (readonly string[])[]): Map<string, number> {
    const df = new Map<string, number>();
    const n = docs.length;
    for (const doc of docs) {
        for (const term of new Set(doc)) {
            df.set(term, (df.get(term) ?? 0) + 1);
        }
    }
    const idf = new Map<string, number>();
    for (const [term, count] of df) {
        idf.set(term, Math.log((n + 1) / (count + 1)) + 1);
    }
    return idf;
}

/** 生成 L2 归一化 TF-IDF 向量 */
export function tfidfVector(
    tokens: readonly string[],
    idf: ReadonlyMap<string, number>,
): SparseVector {
    const tf = new Map<string, number>();
    for (const term of tokens) {
        tf.set(term, (tf.get(term) ?? 0) + 1);
    }
    const raw = new Map<string, number>();
    let norm2 = 0;
    for (const [term, count] of tf) {
        const w = (1 + Math.log(count)) * (idf.get(term) ?? 1);
        raw.set(term, w);
        norm2 += w * w;
    }
    const norm = Math.sqrt(norm2);
    if (norm === 0) {
        return new Map();
    }
    for (const [term, w] of raw) {
        raw.set(term, w / norm);
    }
    return raw;
}

/** 稀疏向量余弦相似度（用 forEach 迭代 Map：比 for...of 解构条目快约一个数量级） */
export function cosine(a: SparseVector, b: SparseVector): number {
    if (a.size === 0 || b.size === 0) {
        return 0;
    }
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    let sum = 0;
    small.forEach((w, term) => {
        const other = large.get(term);
        if (other !== undefined) {
            sum += w * other;
        }
    });
    return Math.min(1, Math.max(0, sum));
}

/**
 * 曲目内容相似度：TF-IDF 文本余弦 + 歌手/专辑精确命中 + 同平台弱加成
 * 冷启动（无历史）时也能靠歌名/歌手建立相似度，不依赖共现数据
 */
export function contentSimilarity(
    vecA: SparseVector,
    vecB: SparseVector,
    a: MusicItem,
    b: MusicItem,
): number {
    const text = cosine(vecA, vecB);
    const artistA = normField(a.artist);
    const artistB = normField(b.artist);
    const albumA = normField(a.album);
    const albumB = normField(b.album);
    const titleA = normField(a.title);
    const titleB = normField(b.title);
    let bonus = 0;
    if (artistA && artistA === artistB) {
        bonus += 0.35;
    }
    if (albumA && albumA === albumB && titleA !== titleB) {
        bonus += 0.12;
    }
    // 同平台只作轻微加成：不同平台可能是同一首歌的重复条目，也可能是不同曲库风格
    if (a.platform === b.platform) {
        bonus += 0.04;
    }
    return Math.min(1, text * 0.72 + bonus);
}

/** 两首歌是否同一身份（platform + id） */
export function sameTrack(a: MusicItem, b: MusicItem): boolean {
    return mediaKey(a) === mediaKey(b);
}
