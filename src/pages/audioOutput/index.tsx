/**
 * 音频输出页：展示当前输出设备与系统输出采样率 / 缓冲参数
 * Android 上应用音频经系统混音器输出，采样率由系统决定；本页只做只读展示与 USB / 蓝牙接入提示
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { Text } from '@/components/ui/Text';
import {
    getOutputDevice,
    subscribeOutputDevice,
    type AudioOutputDevice,
} from '@/core/audioEffect';
import { radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';

const EMPTY_DEVICE: AudioOutputDevice = {
    kind: 'speaker',
    name: '',
    id: -1,
    sampleRateHz: 0,
    framesPerBuffer: 0,
};

export default function AudioOutputScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const column = useContentColumn('reading');
    const [device, setDevice] = useState<AudioOutputDevice>(EMPTY_DEVICE);

    useEffect(() => {
        let alive = true;
        getOutputDevice()
            .then(next => {
                if (alive) {
                    setDevice(next);
                }
            })
            .catch(() => undefined);
        const unsubscribe = subscribeOutputDevice(next => {
            if (alive) {
                setDevice(next);
            }
        });
        return () => {
            alive = false;
            unsubscribe();
        };
    }, []);

    const rate = device.sampleRateHz;
    const frames = device.framesPerBuffer;
    const latencyMs =
        rate > 0 && frames > 0 ? (frames / rate) * 1000 : 0;
    const deviceName = device.name ? ` · ${device.name}` : '';

    const rows: { label: string; value: string }[] = [
        {
            label: t('audioOutput.device'),
            value: `${t(`audioOutput.deviceKind.${device.kind}`)}${deviceName}`,
        },
        {
            label: t('audioOutput.systemSampleRate'),
            value: rate > 0 ? `${rate} Hz` : t('audioOutput.unknown'),
        },
        {
            label: t('audioOutput.bufferFrames'),
            value: frames > 0 ? `${frames}` : t('audioOutput.unknown'),
        },
        {
            label: t('audioOutput.bufferLatency'),
            value:
                latencyMs > 0
                    ? `${latencyMs.toFixed(1)} ms`
                    : t('audioOutput.unknown'),
        },
    ];

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('audioOutput.title')}
                leading={back}
                contentWidth="reading"
            />
            <PaperPane width="reading">
                <ScrollView
                    contentContainerStyle={
                        column ? [styles.content, column] : styles.content
                    }
                >
                    <View
                        style={[
                            styles.card,
                            { backgroundColor: colors.surfaceVariant },
                        ]}
                    >
                        {rows.map(row => (
                            <View key={row.label} style={styles.row}>
                                <Text size="sm" color="textSecondary">
                                    {row.label}
                                </Text>
                                <Text size="sm" weight="medium">
                                    {row.value}
                                </Text>
                            </View>
                        ))}
                    </View>
                    <Text size="sm" color="textSecondary" style={styles.note}>
                        {t('audioOutput.note')}
                    </Text>
                    {device.kind === 'usb' ? (
                        <Text
                            size="sm"
                            color="primary"
                            style={styles.note}
                        >
                            {t('audioOutput.usbHint')}
                        </Text>
                    ) : null}
                </ScrollView>
            </PaperPane>
        </Screen>
    );
}

const styles = StyleSheet.create({
    content: {
        padding: space.lg,
        gap: space.md,
    },
    card: {
        borderRadius: radius.md,
        padding: space.md,
        gap: space.sm,
    },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: space.md,
    },
    note: {
        marginTop: space.xs,
    },
});
