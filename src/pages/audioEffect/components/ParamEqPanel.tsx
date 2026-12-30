/**
 * 参数均衡编辑区：任意段（最多 20），每段可改滤波器类型 / 频率 / Q / 增益
 * 频率滑杆按对数刻度映射（20 Hz–20 kHz）；低通 / 高通 / 陷波不用增益，隐藏增益滑杆
 * 拖动走 previewParamBand（实时生效不落库），松手 commitParamBand；段结构变化新增 / 删除立即落库
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { ChipRow } from '@/components/ui/ChipRow';
import { IconButton } from '@/components/ui/IconButton';
import { Slider } from '@/components/ui/Slider';
import { Text } from '@/components/ui/Text';
import { audioEffect, useEqParametric } from '@/core/audioEffect';
import { borderWidth, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import { formatDb, formatHzWithUnit } from '../lib/format';

import type { ParamEqBand, ParamEqFilter } from '@/core/audioEffect';

const FREQ_MIN = 20;
const FREQ_MAX = 20000;
const LOG_MIN = Math.log(FREQ_MIN);
const LOG_MAX = Math.log(FREQ_MAX);
const FILTERS: readonly ParamEqFilter[] = [
    'peaking',
    'lowshelf',
    'highshelf',
    'lowpass',
    'highpass',
    'notch',
];
const FILTER_LABELS = {
    peaking: 'audioEffect.equalizer.parametricEq.filters.peaking',
    lowshelf: 'audioEffect.equalizer.parametricEq.filters.lowshelf',
    highshelf: 'audioEffect.equalizer.parametricEq.filters.highshelf',
    lowpass: 'audioEffect.equalizer.parametricEq.filters.lowpass',
    highpass: 'audioEffect.equalizer.parametricEq.filters.highpass',
    notch: 'audioEffect.equalizer.parametricEq.filters.notch',
} as const;
/** 不带增益的滤波器：低通 / 高通 / 陷波 */
const NO_GAIN: readonly ParamEqFilter[] = ['lowpass', 'highpass', 'notch'];

interface SliderRowProps {
    label: string;
    valueText: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    disabled?: boolean;
    onChange: (value: number) => void;
    onChangeEnd: (value: number) => void;
}

function SliderRow({
    label,
    valueText,
    value,
    min,
    max,
    step,
    disabled,
    onChange,
    onChangeEnd,
}: SliderRowProps) {
    return (
        <View style={styles.sliderRow}>
            <Text size="xs" color="textSecondary" style={styles.sliderLabel}>
                {label}
            </Text>
            <View style={styles.sliderBox}>
                <Slider
                    value={value}
                    min={min}
                    max={max}
                    step={step}
                    disabled={disabled}
                    onChange={onChange}
                    onChangeEnd={onChangeEnd}
                    accessibilityLabel={label}
                    accessibilityValueText={valueText}
                />
            </View>
            <Text size="xs" weight="bold" style={styles.sliderValue}>
                {valueText}
            </Text>
        </View>
    );
}

interface BandCardProps {
    index: number;
    band: ParamEqBand;
    canRemove: boolean;
}

const BandCard = memo(function BandCardBase({
    index,
    band,
    canRemove,
}: BandCardProps) {
    const t = useT();
    const colors = useColors();
    const filterItems = FILTERS.map(f => ({
        key: f,
        label: t(FILTER_LABELS[f]),
    }));
    const setGain = (v: number, commit: boolean) =>
        commit
            ? audioEffect.commitParamBand(index, { gain: v })
            : audioEffect.previewParamBand(index, { gain: v });
    const setFreq = (v: number, commit: boolean) => {
        const freq = Math.min(
            FREQ_MAX,
            Math.max(FREQ_MIN, Math.round(Math.exp(v))),
        );
        if (commit) {
            audioEffect.commitParamBand(index, { freq });
        } else {
            audioEffect.previewParamBand(index, { freq });
        }
    };
    const setQ = (v: number, commit: boolean) =>
        commit
            ? audioEffect.commitParamBand(index, { q: v })
            : audioEffect.previewParamBand(index, { q: v });
    return (
        <View
            style={[
                styles.card,
                { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
        >
            <View style={styles.cardHead}>
                <Text size="sm" weight="bold">
                    {t('audioEffect.equalizer.parametricEq.bandTitle', {
                        index: index + 1,
                    })}
                </Text>
                {canRemove ? (
                    <IconButton
                        icon="trash-2"
                        onPress={() => audioEffect.removeParamBand(index)}
                        accessibilityLabel={t(
                            'audioEffect.equalizer.parametricEq.removeBand',
                            { index: index + 1 },
                        )}
                    />
                ) : null}
            </View>
            <ChipRow
                items={filterItems}
                activeKey={band.filter}
                onSelect={key =>
                    audioEffect.commitParamBand(index, {
                        filter: key as ParamEqFilter,
                    })
                }
            />
            {!NO_GAIN.includes(band.filter) ? (
                <SliderRow
                    label={t('audioEffect.equalizer.parametricEq.gain')}
                    value={band.gain}
                    min={-24}
                    max={12}
                    step={0.5}
                    valueText={`${formatDb(band.gain)} dB`}
                    onChange={v => setGain(v, false)}
                    onChangeEnd={v => setGain(v, true)}
                />
            ) : null}
            <SliderRow
                label={t('audioEffect.equalizer.parametricEq.freq')}
                value={Math.log(band.freq)}
                min={LOG_MIN}
                max={LOG_MAX}
                valueText={formatHzWithUnit(Math.round(band.freq))}
                onChange={v => setFreq(v, false)}
                onChangeEnd={v => setFreq(v, true)}
            />
            <SliderRow
                label={t('audioEffect.equalizer.parametricEq.q')}
                value={band.q}
                min={0.1}
                max={10}
                step={0.05}
                valueText={band.q.toFixed(2).replace(/\.?0+$/, '')}
                onChange={v => setQ(v, false)}
                onChangeEnd={v => setQ(v, true)}
            />
        </View>
    );
});

function ParamEqPanel() {
    const t = useT();
    const bands = useEqParametric() ?? [];
    return (
        <View style={styles.root}>
            <View style={styles.head}>
                <Text size="xs" color="textSecondary" style={styles.hint}>
                    {t('audioEffect.equalizer.parametricEq.hint')}
                </Text>
                <Button
                    size="sm"
                    variant="soft"
                    icon="plus"
                    disabled={bands.length >= 20}
                    onPress={() => audioEffect.addParamBand()}
                >
                    {t('audioEffect.equalizer.parametricEq.addBand')}
                </Button>
            </View>
            {bands.map((band, index) => (
                <BandCard
                    key={index}
                    index={index}
                    band={band}
                    canRemove={bands.length > 1}
                />
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: space.sm,
    },
    head: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
    },
    hint: {
        flex: 1,
    },
    card: {
        borderWidth: borderWidth.hairline,
        borderRadius: radius.md,
        padding: space.sm,
        gap: space.xs,
    },
    cardHead: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    sliderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
    },
    sliderLabel: {
        width: space.xl * 2,
    },
    sliderBox: {
        flex: 1,
    },
    sliderValue: {
        minWidth: space.xl * 2.5,
        textAlign: 'right',
    },
});

export { ParamEqPanel };
