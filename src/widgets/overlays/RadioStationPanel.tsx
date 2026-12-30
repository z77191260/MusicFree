/**
 * 网络电台编辑面板：新增 / 编辑电台（名称、http(s) 流地址、备注）
 * 写 core/radio；校验失败就地 toast 并留面板
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { definePanel, showToast } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import {
    addRadioStation,
    getRadioStations,
    isValidStationUrl,
    RADIO_NAME_MAX_LENGTH,
    RADIO_NOTE_MAX_LENGTH,
    updateRadioStation,
} from '@/core/radio';
import { layout, space } from '@/design';
import { useT } from '@/i18n';

import type { OverlayProps } from '@/components/overlay';
import type { RadioStation } from '@/core/radio';

export interface RadioStationPanelPayload {
    /** 传了 = 编辑现有电台；缺省 = 新增 */
    station?: RadioStation;
}

const FAILURE_KEYS = {
    invalidName: 'radio.invalidName',
    invalidUrl: 'radio.invalidUrl',
    duplicate: 'radio.duplicate',
    limit: 'radio.limit',
} as const;

function RadioStationPanelView({
    payload,
    close,
}: OverlayProps<RadioStationPanelPayload, void>) {
    const t = useT();
    const editing = payload?.station;
    const [name, setName] = useState(editing?.name ?? '');
    const [url, setUrl] = useState(editing?.url ?? '');
    const [note, setNote] = useState(editing?.note ?? '');

    const handleSave = () => {
        const trimmedName = name.trim();
        const trimmedUrl = url.trim();
        if (!trimmedName) {
            showToast(t('radio.invalidName'), { type: 'error' });
            return;
        }
        if (!isValidStationUrl(trimmedUrl)) {
            showToast(t('radio.invalidUrl'), { type: 'error' });
            return;
        }
        const duplicate = getRadioStations().some(
            station =>
                station.url === trimmedUrl &&
                station.id !== editing?.id,
        );
        if (duplicate) {
            showToast(t('radio.duplicate'), { type: 'error' });
            return;
        }
        if (editing) {
            const ok = updateRadioStation(editing.id, {
                name: trimmedName,
                url: trimmedUrl,
                note: note.trim() || null,
            });
            if (!ok) {
                showToast(t('radio.saveFailed'), { type: 'error' });
                return;
            }
        } else {
            const result = addRadioStation({
                name: trimmedName,
                url: trimmedUrl,
                note,
            });
            if (!result.ok) {
                showToast(t(FAILURE_KEYS[result.reason]), { type: 'error' });
                return;
            }
        }
        showToast(t('radio.saved', { name: trimmedName }), {
            type: 'success',
        });
        close();
    };

    const canSave = name.trim().length > 0 && url.trim().length > 0;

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
                    {editing ? t('radio.editTitle') : t('radio.addTitle')}
                </Text>
                <IconButton
                    icon="x"
                    tone="textSecondary"
                    onPress={() => close()}
                    accessibilityLabel={t('common.close')}
                />
            </View>
            <ScrollView
                style={styles.body}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <View style={styles.field}>
                    <Text size="sm" color="textSecondary">
                        {t('radio.name')}
                    </Text>
                    <Input
                        value={name}
                        onChangeText={setName}
                        placeholder={t('radio.namePlaceholder')}
                        maxLength={RADIO_NAME_MAX_LENGTH}
                        size="md"
                    />
                </View>
                <View style={styles.field}>
                    <Text size="sm" color="textSecondary">
                        {t('radio.url')}
                    </Text>
                    <Input
                        value={url}
                        onChangeText={setUrl}
                        placeholder={t('radio.urlPlaceholder')}
                        autoCapitalize="none"
                        autoCorrect={false}
                        inputMode="url"
                        size="md"
                    />
                    <Text size="xs" color="textDisabled">
                        {t('radio.urlHint')}
                    </Text>
                </View>
                <View style={styles.field}>
                    <Text size="sm" color="textSecondary">
                        {t('radio.note')}
                    </Text>
                    <Input
                        value={note}
                        onChangeText={setNote}
                        placeholder={t('radio.notePlaceholder')}
                        maxLength={RADIO_NOTE_MAX_LENGTH}
                        size="md"
                    />
                </View>
                <Button
                    variant="filled"
                    size="md"
                    disabled={!canSave}
                    onPress={handleSave}
                >
                    {t('radio.save')}
                </Button>
            </ScrollView>
        </View>
    );
}

const showRadioStationPanel = definePanel<RadioStationPanelPayload, void>(
    RadioStationPanelView,
);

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
    content: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.lg,
        gap: space.md,
    },
    field: {
        gap: space.xs,
    },
});

export { showRadioStationPanel };
