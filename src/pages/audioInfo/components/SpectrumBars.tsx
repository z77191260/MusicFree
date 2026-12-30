/**
 * 实时频谱柱状图：轮询原生频谱数据（0..1 的对数频段幅值），用普通 View 画柱
 * 约 20fps 刷新；取不到数据（页面刚打开 / 未播放）时展示提示
 */
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import {
    downsampleBands,
    SPECTRUM_BARS,
    useSpectrumBands,
} from '@/core/audioEffect';
import { radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

const BAR_HEIGHT = 96;

export function SpectrumBars() {
    const t = useT();
    const colors = useColors();
    const bands = useSpectrumBands();
    const bars = useMemo(
        () => downsampleBands(bands, SPECTRUM_BARS),
        [bands],
    );
    const active = bars.some(value => value > 0.01);
    return (
        <View style={styles.root}>
            <View
                style={styles.row}
                accessible
                accessibilityRole="image"
                accessibilityLabel={t('audioInfo.spectrum')}
            >
                {bars.map((value, index) => (
                    <View
                        key={index}
                        style={[
                            styles.bar,
                            {
                                height: Math.max(2, value * BAR_HEIGHT),
                                backgroundColor: colors.primary,
                            },
                        ]}
                    />
                ))}
            </View>
            {!active ? (
                <Text size="xs" color="textDisabled" style={styles.hint}>
                    {t('audioInfo.spectrumIdle')}
                </Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: space.xs,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        height: BAR_HEIGHT,
        gap: 2,
    },
    bar: {
        flex: 1,
        borderRadius: radius.sm,
        opacity: 0.9,
    },
    hint: {
        marginTop: space.xs,
    },
});
