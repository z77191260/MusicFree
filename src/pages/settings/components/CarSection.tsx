import { Platform } from 'react-native';

import { Section } from '@/components/ui/Section';
import { config, useConfig } from '@/core/config';
import { useT } from '@/i18n';
import {
    DEFAULT_HEADSET_KEY_CONFIG,
    HEADSET_ACTIONS,
    HEADSET_KEY_SLOTS,
} from '@/utils/headsetKeys';
import { showHeadsetLogPanel } from '@/widgets/overlays/HeadsetLogPanel';

import { ActionRow, ControlledChoiceRow, SwitchRow } from './SettingRows';

import type { PlainKey } from '@/i18n';
import type { HeadsetAction, HeadsetKeySlot } from '@/utils/headsetKeys';
import type { ReactElement } from 'react';

const SLOT_LABELS: Record<HeadsetKeySlot, PlainKey> = {
    click: 'settings.car.keyClick',
    doubleClick: 'settings.car.keyDoubleClick',
    tripleClick: 'settings.car.keyTripleClick',
    longPress: 'settings.car.keyLongPress',
};

const ACTION_LABELS: Record<HeadsetAction, PlainKey> = {
    default: 'settings.car.actionDefault',
    togglePlay: 'settings.car.actionTogglePlay',
    play: 'settings.car.actionPlay',
    pause: 'settings.car.actionPause',
    next: 'settings.car.actionNext',
    prev: 'settings.car.actionPrev',
    stop: 'settings.car.actionStop',
    none: 'settings.car.actionNone',
};

const ACTION_OPTIONS = HEADSET_ACTIONS.map(action => ({
    value: action,
    labelKey: ACTION_LABELS[action],
}));

/**
 * 车机与蓝牙分区：
 * - 车机 / 蓝牙设备上显示歌词、断开自动暂停、车机版启动进播放页
 * - 耳机 / 蓝牙连接时自动恢复播放、媒体按键响应与按键动作映射、命令记录
 * 依赖 Android 媒体会话与输出设备桥，iOS 整块不渲染
 */
export function CarSection(): ReactElement | null {
    const t = useT();
    const keyActions = useConfig('headset.keyActions') ?? DEFAULT_HEADSET_KEY_CONFIG;
    if (Platform.OS !== 'android') {
        return null;
    }
    return (
        <>
            <Section title={t('settings.car.section')}>
                <SwitchRow
                    configKey="sessionLyric.enabled"
                    label={t('settings.car.showLyric')}
                    description={t('settings.car.showLyricHint')}
                />
                <SwitchRow
                    configKey="playback.autoPauseOnDisconnect"
                    label={t('settings.car.autoPauseOnDisconnect')}
                    description={t('settings.car.autoPauseOnDisconnectHint')}
                />
                <SwitchRow
                    configKey="playback.carOpenPlayer"
                    label={t('settings.car.carOpenPlayer')}
                    description={t('settings.car.carOpenPlayerHint')}
                />
                <SwitchRow
                    configKey="playback.autoResumeBluetooth"
                    label={t('settings.car.autoResumeBluetooth')}
                    description={t('settings.car.autoResumeBluetoothHint')}
                />
                <SwitchRow
                    configKey="playback.autoResumeWired"
                    label={t('settings.car.autoResumeWired')}
                    description={t('settings.car.autoResumeWiredHint')}
                />
                <SwitchRow
                    configKey="headset.respondToMediaKeys"
                    label={t('settings.car.respondToMediaKeys')}
                    description={t('settings.car.respondToMediaKeysHint')}
                />
            </Section>
            <Section title={t('settings.car.headsetSection')}>
                {HEADSET_KEY_SLOTS.map(slot => (
                    <ControlledChoiceRow
                        key={slot}
                        label={t(SLOT_LABELS[slot])}
                        options={ACTION_OPTIONS.map(option => ({
                            value: option.value,
                            label: t(option.labelKey),
                        }))}
                        value={keyActions[slot]}
                        onChange={action => {
                            config.set('headset.keyActions', {
                                ...keyActions,
                                [slot]: action,
                            });
                        }}
                    />
                ))}
                <ActionRow
                    label={t('settings.car.headsetLog')}
                    description={t('settings.car.headsetLogHint')}
                    onPress={() => showHeadsetLogPanel()}
                />
            </Section>
        </>
    );
}
