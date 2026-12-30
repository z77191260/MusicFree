/**
 * 从文件名推断标签（纯函数）：给标签编辑页「从文件名填充」用
 * 支持 `01. 艺术家 - 标题`、`艺术家 - 标题`、`艺术家 - 专辑 - 标题 (2004)` 等常见命名
 */
export interface FilenameTags {
    title?: string;
    artist?: string;
    album?: string;
    year?: string;
}

/** 解析文件名（可带目录与扩展名）→ 标题 / 艺术家 / 专辑 / 年份；解析不出的字段不返回 */
export function parseFilenameTags(fileName: string): FilenameTags {
    const leaf = fileName.replace(/^.*[\\/]/, '');
    let base = leaf.replace(/\.[^.]+$/, '');
    try {
        base = decodeURIComponent(base);
    } catch {
        // 非法转义：按原样处理
    }
    // 去掉开头的曲目号（1~3 位数字 + 分隔符）；四位年份不会被当成曲目号
    base = base.replace(/^\s*\d{1,3}\s*[.\-_)）\u3001]\s*/, '').trim();
    const out: FilenameTags = {};
    // 结尾括号年份：`(2004)` / `（2004）`
    const yearMatch = base.match(/[（(](\d{4})[)）]\s*$/);
    if (yearMatch && yearMatch[1]) {
        out.year = yearMatch[1];
        base = base.slice(0, yearMatch.index).trim();
    }
    const parts = base
        .split(/\s+[-–—]\s+/)
        .map(part => part.trim())
        .filter(Boolean);
    if (parts.length === 0) {
        return out;
    }
    if (parts.length === 1) {
        out.title = parts[0];
        return out;
    }
    out.artist = parts[0];
    out.title = parts[parts.length - 1];
    if (parts.length >= 3) {
        out.album = parts.slice(1, -1).join(' - ');
    }
    return out;
}
