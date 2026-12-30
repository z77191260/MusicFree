/**
 * CUE 虚拟曲目身份编码：把物理文件路径 + 起止毫秒编码进 MusicItem.id
 * 纯函数、无原生依赖，供 Player（解析区间）与本地扫描（生成条目）共用
 */
export const CUE_ID_PREFIX = 'cue:';

export interface CueRange {
    path: string;
    startMs: number;
    endMs: number;
}

/** 生成 CUE 虚拟曲目的 id（路径 + 区间） */
export function encodeCueId(range: CueRange): string {
    return `${CUE_ID_PREFIX}${JSON.stringify([
        range.path,
        Math.round(range.startMs),
        Math.round(range.endMs),
    ])}`;
}

/** 解析 CUE 虚拟曲目 id；不是 CUE 条目返回 null */
export function decodeCueId(id: string): CueRange | null {
    if (typeof id !== 'string' || !id.startsWith(CUE_ID_PREFIX)) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(id.slice(CUE_ID_PREFIX.length));
        if (
            Array.isArray(parsed) &&
            parsed.length === 3 &&
            typeof parsed[0] === 'string' &&
            typeof parsed[1] === 'number' &&
            typeof parsed[2] === 'number' &&
            Number.isFinite(parsed[1]) &&
            Number.isFinite(parsed[2]) &&
            parsed[2] > parsed[1]
        ) {
            return { path: parsed[0], startMs: parsed[1], endMs: parsed[2] };
        }
    } catch {
        // 非 CUE id
    }
    return null;
}
