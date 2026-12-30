/**
 * CUE 分轨表解析（纯函数）：把整轨无损专辑的 .cue 文本拆成曲目区间
 * 支持多 FILE（每轨一个文件或整轨一个文件）、REM / TITLE / PERFORMER / INDEX 00/01
 */
export interface CueTrack {
    /** 曲目号（CUE 里的两位序号） */
    number: number;
    title: string;
    performer: string;
    /** 相对 FILE 的起始毫秒 */
    startMs: number;
    /** 结束毫秒；null=到文件末尾（由调用方用实际时长补齐） */
    endMs: number | null;
    /** 所属音频文件名（CUE 里 FILE 行给出的名字，可能含相对子目录） */
    file: string;
}

export interface CueSheet {
    album: string;
    performer: string;
    genre: string;
    date: string;
    tracks: CueTrack[];
}

/** 解析 CUE 时间 `mm:ss:ff`（ff = 帧，75 帧/秒）或 `mm:ss` → 毫秒；非法返回 null */
export function parseCueTime(text: string): number | null {
    const parts = text.trim().split(':');
    if (parts.length < 2 || parts.length > 3) {
        return null;
    }
    const minutes = Number(parts[0] ?? '');
    const seconds = Number(parts[1] ?? '');
    const framesRaw = parts.length === 3 ? parts[2] : undefined;
    const frames = framesRaw === undefined ? 0 : Number(framesRaw);
    if (
        !Number.isFinite(minutes) ||
        !Number.isFinite(seconds) ||
        !Number.isFinite(frames)
    ) {
        return null;
    }
    if (
        minutes < 0 ||
        seconds < 0 ||
        seconds >= 60 ||
        frames < 0 ||
        frames >= 75
    ) {
        return null;
    }
    return Math.round((minutes * 60 + seconds + frames / 75) * 1000);
}

function unquote(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"')) {
        const end = trimmed.lastIndexOf('"');
        if (end > 0) {
            return trimmed.slice(1, end);
        }
    }
    return trimmed;
}

interface KeyValue {
    key: string;
    value: string;
}

function splitKeyValue(rest: string): KeyValue | null {
    const match = rest.trim().match(/^(\w+)\s+(.*)$/);
    if (!match) {
        return null;
    }
    return {
        key: (match[1] ?? '').toUpperCase(),
        value: unquote(match[2] ?? ''),
    };
}

/** 解析整份 CUE 文本；无有效 TRACK 返回 null */
export function parseCueSheet(text: string): CueSheet | null {
    const lines = text.split(/\r?\n/);
    const sheet: CueSheet = {
        album: '',
        performer: '',
        genre: '',
        date: '',
        tracks: [],
    };
    let currentFile = '';
    let currentTrack: CueTrack | null = null;
    let pendingIndex00: number | null = null;

    const flushTrack = (): void => {
        if (currentTrack) {
            if (currentTrack.startMs < 0) {
                currentTrack.startMs = pendingIndex00 ?? 0;
            }
            sheet.tracks.push(currentTrack);
        }
        currentTrack = null;
        pendingIndex00 = null;
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('REM ')) {
            const kv = splitKeyValue(line.slice(4));
            if (kv && !currentTrack) {
                if (kv.key === 'GENRE') {
                    sheet.genre = kv.value;
                } else if (kv.key === 'DATE') {
                    sheet.date = kv.value;
                }
            }
            continue;
        }
        if (upper.startsWith('FILE ')) {
            flushTrack();
            const m = line.match(/^FILE\s+(.+?)\s+\w+\s*$/i);
            currentFile = m ? unquote(m[1] ?? '') : line.slice(5).trim();
            continue;
        }
        if (upper.startsWith('TRACK ')) {
            flushTrack();
            const m = line.match(/^TRACK\s+(\d+)\s+AUDIO/i);
            if (!m) {
                continue;
            }
            currentTrack = {
                number: Number(m[1] ?? '0'),
                title: '',
                performer: '',
                startMs: -1,
                endMs: null,
                file: currentFile,
            };
            pendingIndex00 = null;
            continue;
        }
        if (!currentTrack) {
            const kv = splitKeyValue(line);
            if (kv) {
                if (kv.key === 'TITLE') {
                    sheet.album = kv.value;
                } else if (kv.key === 'PERFORMER') {
                    sheet.performer = kv.value;
                }
            }
            continue;
        }
        const kv = splitKeyValue(line);
        if (!kv) {
            continue;
        }
        if (kv.key === 'TITLE') {
            currentTrack.title = kv.value;
        } else if (kv.key === 'PERFORMER') {
            currentTrack.performer = kv.value;
        } else if (kv.key === 'INDEX') {
            const parts = kv.value.trim().split(/\s+/);
            if (parts.length >= 2) {
                const indexNo = Number(parts[0] ?? '');
                const ms = parseCueTime(parts.slice(1).join(' '));
                if (ms !== null) {
                    if (indexNo === 0) {
                        pendingIndex00 = ms;
                    } else if (indexNo === 1 && currentTrack.startMs < 0) {
                        currentTrack.startMs = ms;
                    }
                }
            }
        }
    }
    flushTrack();

    if (sheet.tracks.length === 0) {
        return null;
    }
    for (let i = 0; i < sheet.tracks.length; i++) {
        const track = sheet.tracks[i];
        if (!track) {
            continue;
        }
        if (track.startMs < 0) {
            track.startMs = 0;
        }
        let end: number | null = null;
        for (let j = i + 1; j < sheet.tracks.length; j++) {
            const next = sheet.tracks[j];
            if (next && next.file === track.file) {
                end = next.startMs;
                break;
            }
        }
        track.endMs = end;
    }
    return sheet;
}
