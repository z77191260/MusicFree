/**
 * 均衡器 tab 的内容：预设条（右侧「全部预设」）→ 频响曲线 → 10 段推杆（含低 / 中 / 高标尺）→ 音量提升
 * 导入的均衡预设（音效包里的）不是 10 段曲线，推杆拿不出它的真实形状：选中时推杆换成锁定说明，音量提升照常可调
 * 「导出当前预设」在页面顶栏（见 useExportCurrent）
 */
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import {
    audioEffect,
    useEqParametric,
    useEqPresetId,
    useEqPresets,
} from '@/core/audioEffect';
import { borderWidth, layout, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { VolumeBoostRow } from '@/widgets/audioEffect/VolumeBoostRow';
import { showEqPresetPanel } from '@/widgets/overlays/EqPresetPanel';

import { EqBandSliders } from './EqBandSliders';
import { EqBindingCard } from './EqBindingCard';
import { EqCurve } from './EqCurve';
import { EqLockedCard } from './EqLockedCard';
import { EqPresetStrip } from './EqPresetStrip';
import { ParamEqPanel } from './ParamEqPanel';

function selectEq(presetId: string | null): void {
    if (presetId === null) {
        audioEffect.selectEqCustom();
    } else {
        audioEffect.selectEqPreset(presetId);
    }
}

function EqualizerSection() {
    const t = useT();
    const colors = useColors();
    const presets = useEqPresets();
    const presetId = useEqPresetId();
    const parametric = useEqParametric();
    const paramMode = parametric !== null;
    const [activeBand, setActiveBand] = useState<number | null>(null);

    const selected = presets.find(p => p.id === presetId);
    const locked = selected !== undefined && !selected.builtin;

    // 以下回调传给 memo 的推杆列，须稳定引用
    const onDragStart = useCallback((index: number) => {
        setActiveBand(index);
    }, []);
    const onDragEnd = useCallback(() => {
        setActiveBand(null);
    }, []);
    const onDoubleTap = useCallback((index: number) => {
        audioEffect.commitEqBand(index, 0);
    }, []);

    return (
        <View style={styles.root}>
            {paramMode ? null : (
                <EqPresetStrip
                    onSelect={selectEq}
                    onOpenAll={() => showEqPresetPanel({ mixerOnScreen: true })}
                />
            )}
            <View style={styles.body}>
                <View
                    style={styles.modeRow}
                    accessibilityRole="tablist"
                    accessibilityLabel={t(
                        'audioEffect.equalizer.parametricEq.modeA11y',
                    )}
                >
                    <Chip
                        label={t(
                            'audioEffect.equalizer.parametricEq.modeGraphic',
                        )}
                        selected={!paramMode}
                        accessibilityRole="tab"
                        onPress={() => {
                            if (paramMode) {
                                audioEffect.disableParametricEq();
                            }
                        }}
                    />
                    <Chip
                        label={t(
                            'audioEffect.equalizer.parametricEq.modeParametric',
                        )}
                        selected={paramMode}
                        accessibilityRole="tab"
                        onPress={() => {
                            if (!paramMode) {
                                audioEffect.enableParametricEq();
                            }
                        }}
                    />
                </View>
                <EqBindingCard />
                <EqCurve activeBand={activeBand} />
                {paramMode ? (
                    <ParamEqPanel />
                ) : locked ? (
                    <EqLockedCard
                        packName={selected.packName ?? ''}
                        onSwitchToCustom={() => selectEq(null)}
                    />
                ) : (
                    <EqBandSliders
                        onDragStart={onDragStart}
                        onDragEnd={onDragEnd}
                        onDragCancel={onDragEnd}
                        onDoubleTap={onDoubleTap}
                    />
                )}
                <VolumeBoostRow
                    showHint
                    style={{ ...styles.boost, borderTopColor: colors.border }}
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    // 撑满滚动区：推杆随可用高度伸展（见 EqBandSliders）
    root: {
        flexGrow: 1,
    },
    body: {
        flexGrow: 1,
        paddingHorizontal: layout.screenGutter,
        paddingTop: space.sm,
        paddingBottom: space.md,
        gap: space.md,
    },
    modeRow: {
        flexDirection: 'row',
        gap: space.sm,
    },
    boost: {
        borderTopWidth: borderWidth.hairline,
        paddingTop: space.md,
    },
});

export { EqualizerSection };
