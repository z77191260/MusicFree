/**
 * 耳机 / 蓝牙命令记录面板：最近若干条设备切换 / 自动恢复 / 远端媒体命令，可清空
 */
import { FlatList, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { clearHeadsetLog, useHeadsetLog } from '@/core/headset';
import { layout, space } from '@/design';
import { useT } from '@/i18n';

import type { OverlayProps } from '@/components/overlay';
import type { HeadsetLogEntry } from '@/core/headset';
import type { PlainKey } from '@/i18n';

const DEVICE_KEYS: Record<string, PlainKey> = {
    speaker: 'headsetLogPanel.deviceSpeaker',
    wired: 'headsetLogPanel.deviceWired',
    bluetooth: 'headsetLogPanel.deviceBluetooth',
    usb: 'headsetLogPanel.deviceUsb',
    other: 'headsetLogPanel.deviceOther',
};

const COMMAND_KEYS: Record<string, PlainKey> = {
    play: 'headsetLogPanel.commandPlay',
    pause: 'headsetLogPanel.commandPause',
    next: 'headsetLogPanel.commandNext',
    prev: 'headsetLogPanel.commandPrev',
    stop: 'headsetLogPanel.commandStop',
};

function pad2(value: number): string {
    return value < 10 ? `0${value}` : String(value);
}

function timeText(at: number): string {
    const date = new Date(at);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function HeadsetLogPanelView({ close }: OverlayProps<void, void>) {
    const t = useT();
    const entries = useHeadsetLog();

    const deviceNameOf = (kind: string): string => {
        const key = DEVICE_KEYS[kind];
        return key ? t(key) : kind;
    };

    const textOf = (entry: HeadsetLogEntry): string => {
        if (entry.kind === 'command') {
            const key = COMMAND_KEYS[entry.command];
            return t('headsetLogPanel.command', {
                command: key ? t(key) : entry.command,
            });
        }
        const device = deviceNameOf(entry.device);
        if (entry.kind === 'resume') {
            return t('headsetLogPanel.autoResumed', { device });
        }
        const label = entry.name ? `${device} · ${entry.name}` : device;
        return t('headsetLogPanel.deviceChanged', { device: label });
    };

    return (
        <View style={styles.root}>
            <View style={styles.header}>
                <Text
                    size="xl"
                    weight="bold"
                    numberOfLines={1}
                    accessibilityRole="header"
                    style={styles.title}
                >
                    {t('headsetLogPanel.title')}
                </Text>
                <IconButton
                    icon="x"
                    tone="textSecondary"
                    onPress={() => close()}
                    accessibilityLabel={t('common.close')}
                />
            </View>
            {entries.length === 0 ? (
                <View style={styles.empty}>
                    <Text color="textSecondary">
                        {t('headsetLogPanel.empty')}
                    </Text>
                </View>
            ) : (
                <FlatList
                    style={styles.body}
                    data={entries}
                    keyExtractor={(item, index) => `${item.at}-${index}`}
                    renderItem={({ item }) => (
                        <ListItem
                            title={<Text>{textOf(item)}</Text>}
                            trailing={
                                <Text size="sm" color="textSecondary">
                                    {timeText(item.at)}
                                </Text>
                            }
                            trailingInline
                            dense
                        />
                    )}
                />
            )}
            {entries.length > 0 ? (
                <View style={styles.footer}>
                    <Button
                        variant="outline"
                        tone="danger"
                        icon="trash-2"
                        size="md"
                        onPress={() => clearHeadsetLog()}
                    >
                        {t('headsetLogPanel.clear')}
                    </Button>
                </View>
            ) : null}
        </View>
    );
}

const showHeadsetLogPanel = definePanel<void, void>(HeadsetLogPanelView);

const styles = StyleSheet.create({
    root: {
        flexGrow: 1,
        flexShrink: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: layout.screenGutter,
        paddingRight: iconButtonEdgeInset(layout.screenGutter),
        marginBottom: space.sm,
    },
    title: {
        flex: 1,
        marginRight: space.sm,
    },
    body: {
        flexGrow: 1,
        flexShrink: 1,
    },
    empty: {
        flexGrow: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space.lg,
    },
    footer: {
        paddingHorizontal: layout.screenGutter,
        paddingTop: space.md,
        paddingBottom: space.lg,
    },
});

export { showHeadsetLogPanel };
