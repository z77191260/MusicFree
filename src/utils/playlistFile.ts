/**
 * 歌单文件：M3U / M3U8 / PLS / WPL 解析、M3U8 序列化，以及把条目对到本地库 / 远端流的纯函数
 * 无 IO：文件读写与分享由调用方（widgets/playlistFileTransfer）负责
 */
import {
    LOCAL_MEDIA_PLATFORM,
    mediaKey,
    STREAM_MEDIA_PLATFORM,
    uriToLocalPath,
} from '@/utils/media';

import type { MusicItem } from '@/types';

export type PlaylistFileFormat = 'm3u' | 'pls' | 'wpl';

/** 解析出的单条：位置（本地路径 / file:// URI / http(s) URL）+ 可选标题、歌手、时长（秒） */
export interface PlaylistFileEntry {
    location: string;
    title?: string;
    artist?: string;
    duration?: number;
}

/** 导出用条目（M3U8 的 #EXTINF + 位置） */
export interface PlaylistExportEntry {
    location: string;
    title: string;
    artist: string;
    duration?: number;
}

function stripBom(text: string): string {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 按文件名扩展名 + 内容嗅探判定格式；判断不出返回 null */
export function detectPlaylistFormat(
    fileName: string,
    text = '',
): PlaylistFileFormat | null {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.m3u8') || lower.endsWith('.m3u')) {
        return 'm3u';
    }
    if (lower.endsWith('.pls')) {
        return 'pls';
    }
    if (lower.endsWith('.wpl')) {
        return 'wpl';
    }
    const body = stripBom(text);
    const head = body.trimStart().slice(0, 512).toLowerCase();
    if (head.startsWith('[playlist]')) {
        return 'pls';
    }
    if (
        head.startsWith('<smil') ||
        head.startsWith('<?xml') ||
        head.includes('<smil') ||
        head.includes('<media')
    ) {
        return 'wpl';
    }
    if (
        head.startsWith('#extm3u') ||
        /^(https?|file):\/\//m.test(body) ||
        /^[a-z]:\\/im.test(body) ||
        /\n\//m.test(body)
    ) {
        return 'm3u';
    }
    return null;
}

function splitArtistTitle(label: string): {
    artist?: string;
    title?: string;
} {
    const trimmed = label.trim();
    if (!trimmed) {
        return {};
    }
    const sep = trimmed.indexOf(' - ');
    if (sep > 0) {
        const artist = trimmed.slice(0, sep).trim();
        const title = trimmed.slice(sep + 3).trim();
        return {
            ...(artist ? { artist } : {}),
            ...(title ? { title } : {}),
        };
    }
    return { title: trimmed };
}

/** 解析 M3U / M3U8 文本：#EXTINF 取时长与「歌手 - 标题」，非注释行作位置 */
export function parseM3u(text: string): PlaylistFileEntry[] {
    const entries: PlaylistFileEntry[] = [];
    let pending: Omit<PlaylistFileEntry, 'location'> | null = null;
    for (const raw of stripBom(text).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) {
            continue;
        }
        if (line.startsWith('#')) {
            if (/^#EXTINF:/i.test(line)) {
                const rest = line.slice(line.indexOf(':') + 1);
                const comma = rest.indexOf(',');
                const meta = comma >= 0 ? rest.slice(0, comma) : rest;
                const label = comma >= 0 ? rest.slice(comma + 1) : '';
                const durationText = meta.trim().split(/\s+/)[0] ?? '';
                const durationNum = Number(durationText);
                const names = splitArtistTitle(label);
                pending = {
                    ...names,
                    ...(Number.isFinite(durationNum) && durationNum >= 0
                        ? { duration: durationNum }
                        : {}),
                };
            }
            continue;
        }
        entries.push({ ...(pending ?? {}), location: line });
        pending = null;
    }
    return entries.filter(entry => entry.location.length > 0);
}

/** 解析 PLS 文本：FileN / TitleN / LengthN 按序号配对 */
export function parsePls(text: string): PlaylistFileEntry[] {
    const map = new Map<number, PlaylistFileEntry>();
    for (const raw of stripBom(text).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith(';') || line.startsWith('[')) {
            continue;
        }
        const eq = line.indexOf('=');
        if (eq <= 0) {
            continue;
        }
        const key = line.slice(0, eq).trim().toLowerCase();
        const value = line.slice(eq + 1).trim();
        const match = /^([a-z]+)(\d+)$/.exec(key);
        if (!match) {
            continue;
        }
        const field = match[1];
        const index = Number(match[2]);
        if (!Number.isFinite(index)) {
            continue;
        }
        const entry = map.get(index) ?? { location: '' };
        if (field === 'file') {
            entry.location = value;
        } else if (field === 'title') {
            const names = splitArtistTitle(value);
            if (names.title) {
                entry.title = names.title;
            }
            if (names.artist) {
                entry.artist = names.artist;
            }
        } else if (field === 'length') {
            const length = Number(value);
            if (Number.isFinite(length) && length > 0) {
                entry.duration = length;
            }
        }
        map.set(index, entry);
    }
    return [...map.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, entry]) => entry)
        .filter(entry => entry.location.length > 0);
}

function decodeXmlEntities(text: string): string {
    return text
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

/** 解析 WPL（SMIL）文本：取每个 <media> 的 src / trackTitle 属性 */
export function parseWpl(text: string): PlaylistFileEntry[] {
    const entries: PlaylistFileEntry[] = [];
    const mediaRe = /<media\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = mediaRe.exec(stripBom(text)))) {
        const attrs = match[1] ?? '';
        const src = /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(attrs)?.[2];
        if (!src) {
            continue;
        }
        const location = decodeXmlEntities(src).trim();
        if (!location) {
            continue;
        }
        const title = /\btrackTitle\s*=\s*(["'])(.*?)\1/i.exec(attrs)?.[2];
        entries.push({
            location,
            ...(title
                ? { title: decodeXmlEntities(title).trim() || undefined }
                : {}),
        });
    }
    return entries;
}

/** 按已判定格式解析文本 */
export function parsePlaylistFile(
    format: PlaylistFileFormat,
    text: string,
): PlaylistFileEntry[] {
    switch (format) {
        case 'pls':
            return parsePls(text);
        case 'wpl':
            return parseWpl(text);
        default:
            return parseM3u(text);
    }
}

function oneLine(text: string): string {
    return text.replace(/[\r\n]+/g, ' ').trim();
}

/** 生成 UTF-8 扩展 M3U（#EXTM3U / #EXTINF / 位置），末尾带换行 */
export function buildM3u8(entries: readonly PlaylistExportEntry[]): string {
    const lines = ['#EXTM3U'];
    for (const entry of entries) {
        const location = entry.location.trim();
        if (!location) {
            continue;
        }
        const seconds =
            entry.duration !== undefined &&
            Number.isFinite(entry.duration) &&
            entry.duration > 0
                ? Math.round(entry.duration)
                : -1;
        const label =
            [oneLine(entry.artist), oneLine(entry.title)]
                .filter(Boolean)
                .join(' - ') || 'Unknown';
        lines.push(`#EXTINF:${seconds},${label}`);
        lines.push(oneLine(location));
    }
    return `${lines.join('\n')}\n`;
}

/** 远端流条目 → MusicItem（无插件，播放走 item.url 直链） */
export function streamItemFromUrl(
    location: string,
    entry: Pick<PlaylistFileEntry, 'title' | 'artist' | 'duration'> = {},
): MusicItem {
    let fallbackTitle = location;
    try {
        const clean = location.split('#')[0]?.split('?')[0] ?? location;
        const segment = clean.slice(clean.lastIndexOf('/') + 1);
        fallbackTitle = decodeURIComponent(segment) || location;
    } catch {
        fallbackTitle = location;
    }
    return {
        platform: STREAM_MEDIA_PLATFORM,
        id: location,
        title: entry.title?.trim() || fallbackTitle,
        artist: entry.artist?.trim() ?? '',
        album: '',
        artwork: '',
        duration:
            entry.duration !== undefined &&
            Number.isFinite(entry.duration) &&
            entry.duration > 0
                ? entry.duration
                : 0,
        url: location,
    };
}

function normalizeLocationPath(location: string): string {
    let path = location.trim();
    if (/^file:\/\//i.test(path)) {
        path = uriToLocalPath(path);
    }
    return path.replace(/\\/g, '/');
}

function baseNameOf(path: string): string {
    const slash = path.lastIndexOf('/');
    return slash >= 0 ? path.slice(slash + 1) : path;
}

export interface PlaylistResolveResult {
    /** 去重后的曲目（本地命中沿用库内条目身份；http(s) 条目生成直链曲目） */
    items: MusicItem[];
    /** 本地路径未在本地库命中的条数 */
    missing: number;
    /** 远端 http(s) 流条数 */
    streams: number;
}

/**
 * 把解析出的条目对到本地库：先按规范路径精确匹配，再按小写路径与唯一文件名兜底；
 * http(s) 位置生成直链曲目；其余计为 missing。结果按 mediaKey 去重保首条
 */
export function resolvePlaylistEntries(
    entries: readonly PlaylistFileEntry[],
    libraryItems: readonly MusicItem[],
): PlaylistResolveResult {
    const byPath = new Map<string, MusicItem>();
    const byLowerPath = new Map<string, MusicItem>();
    const byBase = new Map<string, MusicItem[]>();
    const localItems = libraryItems.filter(
        item => item.platform === LOCAL_MEDIA_PLATFORM,
    );
    for (const item of localItems) {
        if (!item.url) {
            continue;
        }
        const path = normalizeLocationPath(item.url);
        byPath.set(path, item);
        byLowerPath.set(path.toLowerCase(), item);
        const base = baseNameOf(path).toLowerCase();
        const list = byBase.get(base);
        if (list) {
            list.push(item);
        } else {
            byBase.set(base, [item]);
        }
    }

    const items: MusicItem[] = [];
    const seen = new Set<string>();
    let missing = 0;
    let streams = 0;
    const push = (music: MusicItem) => {
        const key = mediaKey(music);
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        items.push(music);
    };

    for (const entry of entries) {
        const location = entry.location.trim();
        if (!location) {
            continue;
        }
        if (/^https?:\/\//i.test(location)) {
            streams += 1;
            push(streamItemFromUrl(location, entry));
            continue;
        }
        const path = normalizeLocationPath(location);
        const byExact = byPath.get(path);
        if (byExact) {
            push(byExact);
            continue;
        }
        const byLower = byLowerPath.get(path.toLowerCase());
        if (byLower) {
            push(byLower);
            continue;
        }
        const candidates = byBase.get(baseNameOf(path).toLowerCase());
        if (candidates?.length === 1 && candidates[0]) {
            push(candidates[0]);
            continue;
        }
        missing += 1;
    }
    return { items, missing, streams };
}
