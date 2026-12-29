/**
 * 设备与歌曲预设卡片（均衡器页顶部）：
 * 显示当前输出 / 应用中的绑定 → 存为当前设备或歌曲预设 / 恢复全局默认 → 已保存绑定列表（可删）
 * 业务全走 core/audioEffect；这里只做展示与触发
 */
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Text } from '@/components/ui/Text';
import {
    audioEffect,
    normalizeDeviceName,
    scopeKey,
    trackKeyOf,
    trackLabelOf,
    useActiveEqBindingKey,
    useEqBindings,
    useOutputDevice,
} from '@/core/audioEffect';
import { useCurrentMusic } from '@/core/player';
import { borderWidth, space, useColors } from '@/design';
import { useT } from '@/i18n';

import type { BindingScope, EqBinding, OutputKind } from '@/core/audioEffect';
import type { PlainKey } from '@/i18n';

const OUTPUT_KEYS: Record<OutputKind, PlainKey> = {
    speaker: 'audioEffect.equalizer.binding.outputSpeaker',
    wired: 'audioEffect.equalizer.binding.outputWired',
    bluetooth: 'audioEffect.equalizer.binding.outputBluetooth',
    usb: 'audioEffect.equalizer.binding.outputUsb',
    other: 'audioEffect.equalizer.binding.outputOther',
};

function EqBindingCard() {
    const t = useT();
    const colors = useColors();
    const device = useOutputDevice();
    const bindings = useEqBindings();
    const activeKey = useActiveEqBindingKey();
    const current = useCurrentMusic();

    const kindKey = OUTPUT_KEYS[device.kind];
    const kindText = t(kindKey);
    const deviceLabel =
        device.kind === 'speaker' || !device.name
            ? kindText
            : `${kindText} · ${device.name}`;

    const deviceName = normalizeDeviceName(
        device.kind === 'speaker' ? '' : device.name,
    );
    const deviceScope: BindingScope = deviceName
        ? { type: 'device', device: deviceName }
        : { type: 'output', output: device.kind };
    const deviceScopeKey = scopeKey(deviceScope);

    const track = current ? trackKeyOf(current) : undefined;
    const trackScopeKey = track ? scopeKey({ type: 'track', track }) : undefined;

    const active = bindings.find(b => scopeKey(b.scope) === activeKey);

    const labelOf = (binding: EqBinding): string => {
        if (binding.label) {
            return binding.label;
        }
        switch (binding.scope.type) {
            case 'device':
                return binding.scope.device;
            case 'track':
                return binding.scope.track.replace(/\|/g, ' — ');
            case 'output':
                return t(OUTPUT_KEYS[binding.scope.output]);
        }
    };

    const saveDevice = () => {
        if (deviceName) {
            audioEffect.saveBinding(
                { type: 'device', device: deviceName },
                device.name,
            );
            return;
        }
        audioEffect.saveBinding(
            { type: 'output', output: device.kind },
            kindText,
        );
    };

    const saveTrack = () => {
        if (track && current) {
            audioEffect.saveBinding(
                { type: 'track', track },
                trackLabelOf(current),
            );
        }
    };

    return (
        <View style={[styles.root, { borderTopColor: colors.border }]}>
            <View style={styles.head}>
                <Text size="sm" weight="bold">
                    {t('audioEffect.equalizer.binding.title')}
                </Text>
                <Text
                    size="xs"
                    color="textSecondary"
                    numberOfLines={1}
                    style={styles.output}
                >
                    {t('audioEffect.equalizer.binding.currentOutput', {
                        device: deviceLabel,
                    })}
                </Text>
            </View>
            {active ? (
                <Text size="xs" color="primary" numberOfLines={1}>
                    {t('audioEffect.equalizer.binding.applied', {
                        label: labelOf(active),
                    })}
                </Text>
            ) : (
                <Text size="xs" color="textSecondary">
                    {t('audioEffect.equalizer.binding.hint')}
                </Text>
            )}
            <View style={styles.actions}>
                {activeKey !== null ? (
                    <Button
                        size="sm"
                        variant="outline"
                        tone="neutral"
                        icon="rotate-ccw"
                        onPress={() => audioEffect.useGlobalEq()}
                    >
                        {t('audioEffect.equalizer.binding.restoreGlobal')}
                    </Button>
                ) : null}
                {activeKey !== deviceScopeKey ? (
                    <Button
                        size="sm"
                        variant="soft"
                        icon="check"
                        onPress={saveDevice}
                    >
                        {deviceName
                            ? t('audioEffect.equalizer.binding.saveDevice')
                            : t('audioEffect.equalizer.binding.saveOutput', {
                                  kind: kindText,
                              })}
                    </Button>
                ) : null}
                {trackScopeKey && activeKey !== trackScopeKey ? (
                    <Button
                        size="sm"
                        variant="soft"
                        icon="check"
                        onPress={saveTrack}
                    >
                        {t('audioEffect.equalizer.binding.saveTrack')}
                    </Button>
                ) : null}
            </View>
            {bindings.length > 0 ? (
                <View style={styles.saved}>
                    <Text size="xs" color="textSecondary">
                        {t('audioEffect.equalizer.binding.saved')}
                    </Text>
                    <View style={styles.chips}>
                        {bindings.map(binding => {
                            const key = scopeKey(binding.scope);
                            return (
                                <Chip
                                    key={key}
                                    label={labelOf(binding)}
                                    selected={key === activeKey}
                                    onRemove={() =>
                                        audioEffect.removeBinding(key)
                                    }
                                    removeAccessibilityLabel={t(
                                        'audioEffect.equalizer.binding.remove',
                                    )}
                                />
                            );
                        })}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        borderTopWidth: borderWidth.hairline,
        paddingTop: space.md,
        gap: space.xs,
    },
    head: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: space.sm,
    },
    output: {
        flexShrink: 1,
        textAlign: 'right',
    },
    actions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.sm,
        marginTop: space.xs,
    },
    saved: {
        marginTop: space.sm,
        gap: space.sm,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.md,
    },
});

export { EqBindingCard };
