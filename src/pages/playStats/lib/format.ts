import { t } from '@/i18n';

/** 统计页的时长拆解结果（纯数据，便于单测；文案拼接交给 formatListeningTime） */
export type DurationParts =
    | { kind: 'second'; seconds: number }
    | { kind: 'minuteSecond'; minutes: number; seconds: number }
    | { kind: 'minute'; minutes: number }
    | { kind: 'hourMinute'; hours: number; minutes: number }
    | { kind: 'hour'; hours: number };

/**
 * 秒 → 口语化时长分段
 * 规则：<1 分钟按秒；<10 分钟「x 分 y 秒」；其余整分钟；整小时「x 小时」否则「x 小时 y 分」
 * 全程四舍五入到分钟档，避免出现「59 分钟 59 秒」这种难读读数
 */
export function splitListeningDuration(totalSeconds: number): DurationParts {
    const s = Math.max(
        0,
        Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0),
    );
    if (s < 60) {
        return { kind: 'second', seconds: s };
    }
    if (s < 3600) {
        const minutes = Math.floor(s / 60);
        const rem = s % 60;
        if (minutes < 10 && rem > 0) {
            return { kind: 'minuteSecond', minutes, seconds: rem };
        }
        return { kind: 'minute', minutes: Math.min(59, Math.round(s / 60)) };
    }
    const totalMinutes = Math.round(s / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes === 0
        ? { kind: 'hour', hours }
        : { kind: 'hourMinute', hours, minutes };
}

/** 秒 → 本地化口语化时长（「1 小时 5 分」「5 分 30 秒」） */
export function formatListeningTime(totalSeconds: number): string {
    const parts = splitListeningDuration(totalSeconds);
    switch (parts.kind) {
        case 'second':
            return t('playStats.duration.second', { count: parts.seconds });
        case 'minuteSecond':
            return t('playStats.duration.minuteSecond', {
                minutes: parts.minutes,
                seconds: parts.seconds,
            });
        case 'minute':
            return t('playStats.duration.minute', { count: parts.minutes });
        case 'hourMinute':
            return t('playStats.duration.hourMinute', {
                hours: parts.hours,
                minutes: parts.minutes,
            });
        case 'hour':
            return t('playStats.duration.hour', { count: parts.hours });
    }
}

/** 日期键 YYYY-MM-DD → 图表轴用的短标签 MM/DD */
export function shortDayLabel(day: string): string {
    return day.length >= 10 ? day.slice(5).replace('-', '/') : day;
}

/** 小时 → 区间文案（20 → 20:00–21:00；23 → 23:00–24:00） */
export function formatHourRange(hour: number): string {
    const h = Math.min(23, Math.max(0, Math.floor(hour)));
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${pad(h)}:00–${pad(h + 1)}:00`;
}
