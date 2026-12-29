import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { borderWidth, radius, space, useColors } from '@/design';
import { formatCount, useT } from '@/i18n';

import { formatHourRange, formatListeningTime } from '../lib/format';

import type { PlayReport } from '@/core/playStats';

interface StatCell {
    key: string;
    label: string;
    value: string;
}

/**
 * 报告概览：2×2 数据格（播放次数 / 收听时长 / 听歌天数 / 连续听歌）+ 最常收听时段脚注
 * 纯展示，数据由 report 给；无数据时由页面决定是否渲染
 */
export function OverviewCard({ report }: { report: PlayReport }) {
    const t = useT();
    const colors = useColors();
    const cells: StatCell[] = [
        {
            key: 'plays',
            label: t('playStats.stats.plays'),
            value: formatCount(report.totalPlays),
        },
        {
            key: 'time',
            label: t('playStats.stats.time'),
            value: formatListeningTime(report.totalSeconds),
        },
        {
            key: 'activeDays',
            label: t('playStats.stats.activeDays'),
            value: t('playStats.stats.dayValue', { count: report.activeDays }),
        },
        {
            key: 'streak',
            label: t('playStats.stats.streak'),
            value: t('playStats.stats.dayValue', { count: report.streakDays }),
        },
    ];
    return (
        <View style={styles.root}>
            <View style={styles.grid}>
                {cells.map(cell => (
                    <View
                        key={cell.key}
                        style={[
                            styles.cell,
                            {
                                backgroundColor: colors.surfaceVariant,
                                borderColor: colors.border,
                            },
                        ]}
                    >
                        <Text size="xs" color="textSecondary" numberOfLines={1}>
                            {cell.label}
                        </Text>
                        <Text size="xl" weight="bold" numberOfLines={2}>
                            {cell.value}
                        </Text>
                    </View>
                ))}
            </View>
            {report.topHour !== null ? (
                <Text size="sm" color="textSecondary">
                    {t('playStats.stats.topHourLine', {
                        range: formatHourRange(report.topHour),
                    })}
                </Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: space.sm,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.sm,
    },
    cell: {
        flexBasis: '47%',
        flexGrow: 1,
        gap: space.xs,
        paddingVertical: space.md,
        paddingHorizontal: space.lg,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
});
