import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { borderWidth, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import { shortDayLabel } from '../lib/format';

import type { DayPoint } from '@/core/playStats';

interface ListeningChartProps {
    /** 逐日收听数据（含 0 值天）；由 buildReport 按范围给出 */
    daily: DayPoint[];
    /** 右上角说明（日期区间或「近 N 天」） */
    caption: string;
}

/** 柱状区高度（dp） */
const CHART_HEIGHT = 88;
/** 有播放时的最小柱高（避免很短的条看不见） */
const MIN_BAR_HEIGHT = 4;
/** 无播放日的地板柱高（标记这一天存在） */
const ZERO_BAR_HEIGHT = 2;

/**
 * 每日收听柱状图：纯 View 柱子，不引入图表库
 * 柱高按本区间最大值归一；零值用 2dp 地板标出日期，整区间无数据时显示空提示
 */
export function ListeningChart({ daily, caption }: ListeningChartProps) {
    const t = useT();
    const colors = useColors();
    let max = 0;
    for (const point of daily) {
        if (point.seconds > max) {
            max = point.seconds;
        }
    }
    const hasData = max > 0;
    const labels =
        daily.length <= 2
            ? daily.map(point => point.date)
            : [
                  daily[0],
                  daily[Math.floor((daily.length - 1) / 2)],
                  daily[daily.length - 1],
              ].flatMap(point => (point ? [point.date] : []));

    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                },
            ]}
        >
            <View style={styles.header}>
                <Text size="md" weight="medium">
                    {t('playStats.chart.title')}
                </Text>
                <Text size="xs" color="textSecondary">
                    {caption}
                </Text>
            </View>
            {hasData ? (
                <>
                    <View
                        style={styles.bars}
                        importantForAccessibility="no-hide-descendants"
                        accessibilityElementsHidden
                    >
                        {daily.map(point => (
                            <View key={point.date} style={styles.barSlot}>
                                <View
                                    style={[
                                        styles.bar,
                                        {
                                            height:
                                                point.seconds > 0
                                                    ? Math.max(
                                                          MIN_BAR_HEIGHT,
                                                          Math.round(
                                                              (point.seconds /
                                                                  max) *
                                                                  CHART_HEIGHT,
                                                          ),
                                                      )
                                                    : ZERO_BAR_HEIGHT,
                                            backgroundColor:
                                                point.seconds > 0
                                                    ? colors.primary
                                                    : colors.border,
                                        },
                                    ]}
                                />
                            </View>
                        ))}
                    </View>
                    <View style={styles.axis}>
                        {labels.map((date, index) => (
                            <Text
                                key={`${date}-${index}`}
                                size="xs"
                                color="textSecondary"
                            >
                                {shortDayLabel(date)}
                            </Text>
                        ))}
                    </View>
                </>
            ) : (
                <Text size="sm" color="textSecondary" style={styles.empty}>
                    {t('playStats.rangeEmpty')}
                </Text>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space.sm,
    },
    bars: {
        height: CHART_HEIGHT,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 2,
    },
    barSlot: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'flex-end',
    },
    bar: {
        width: '100%',
        maxWidth: 20,
        borderTopLeftRadius: 3,
        borderTopRightRadius: 3,
    },
    axis: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    empty: {
        paddingVertical: space.md,
    },
});
