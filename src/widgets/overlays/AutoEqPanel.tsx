/**
 * AutoEq 耳机曲线库（底部 Panel）：按当前输出设备推荐 + 关键词搜索 / 浏览 3900+ 型号
 * 点选即应用对应图形均衡曲线（走 audioEffect.selectEqPreset，大库预设按需构造）；面板不自动关，方便边听边换
 */
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { Icon } from '@/components/ui/Icon';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import {
    AUTOEQ_LIBRARY,
    audioEffect,
    browseAutoEq,
    recommendAutoEq,
    searchAutoEq,
    useEqPresetId,
    useOutputDevice,
} from '@/core/audioEffect';
import {
    borderWidth,
    layout,
    opacity,
    radius,
    space,
    useColors,
} from '@/design';
import { useT } from '@/i18n';

import type { OverlayProps } from '@/components/overlay';
import type { AutoEqPreset } from '@/core/audioEffect';

const AUTOEQ_PREFIX = 'builtin/autoeq-';

function AutoEqRow({
    preset,
    selected,
    onPress,
}: {
    preset: AutoEqPreset;
    selected: boolean;
    onPress: () => void;
}) {
    const colors = useColors();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${preset.brand ?? ''} ${preset.name}`.trim()}
            style={({ pressed }) => [
                styles.row,
                {
                    backgroundColor: selected
                        ? colors.primarySoft
                        : colors.surfaceVariant,
                    borderColor: selected ? colors.primary : 'transparent',
                },
                pressed ? styles.pressed : null,
            ]}
        >
            <View style={styles.rowText}>
                {preset.brand ? (
                    <Text size="xs" color="textSecondary" numberOfLines={1}>
                        {preset.brand}
                    </Text>
                ) : null}
                <Text
                    size="md"
                    weight="medium"
                    color={selected ? 'primary' : 'text'}
                    numberOfLines={1}
                >
                    {preset.name}
                </Text>
            </View>
            {selected ? (
                <Icon name="check" size="sm" color="primary" />
            ) : null}
        </Pressable>
    );
}

function AutoEqPanelView({ close }: OverlayProps<void, void>) {
    const t = useT();
    const presetId = useEqPresetId();
    const device = useOutputDevice();
    const [query, setQuery] = useState('');
    const trimmed = query.trim();

    const recommendations = useMemo(
        () => (device.name ? recommendAutoEq(device.name, 5) : []),
        [device.name],
    );
    const results = useMemo(
        () =>
            trimmed
                ? searchAutoEq(trimmed, AUTOEQ_LIBRARY.length)
                : browseAutoEq(AUTOEQ_LIBRARY.length),
        [trimmed],
    );

    const apply = (preset: AutoEqPreset) => {
        audioEffect.selectEqPreset(AUTOEQ_PREFIX + preset.id);
    };

    const header = (
        <View style={styles.section}>
            {recommendations.length > 0 && trimmed === '' ? (
                <>
                    <Text size="sm" weight="bold" color="primary">
                        {t('autoEqPanel.recommended')}
                    </Text>
                    {device.name ? (
                        <Text size="xs" color="textSecondary">
                            {t('autoEqPanel.device', {
                                name: device.name,
                            })}
                        </Text>
                    ) : null}
                    {recommendations.map(preset => (
                        <AutoEqRow
                            key={`recommend-${preset.id}`}
                            preset={preset}
                            selected={presetId === AUTOEQ_PREFIX + preset.id}
                            onPress={() => apply(preset)}
                        />
                    ))}
                </>
            ) : null}
            <Text
                size="xs"
                color="textSecondary"
                style={recommendations.length > 0 && trimmed === '' ? styles.count : null}
            >
                {trimmed
                    ? `${results.length}`
                    : t('autoEqPanel.browseHint', {
                          count: AUTOEQ_LIBRARY.length,
                      })}
            </Text>
        </View>
    );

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
                    {t('autoEqPanel.title')}
                </Text>
                <IconButton
                    icon="x"
                    tone="textSecondary"
                    onPress={() => close()}
                    accessibilityLabel={t('common.close')}
                />
            </View>
            <View style={styles.search}>
                <Input
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t('autoEqPanel.searchPlaceholder')}
                    leadingIcon="search"
                    clearable
                    size="md"
                />
            </View>
            <FlatList
                style={styles.body}
                contentContainerStyle={styles.content}
                data={results}
                keyExtractor={preset => preset.id}
                renderItem={({ item }) => (
                    <AutoEqRow
                        preset={item}
                        selected={presetId === AUTOEQ_PREFIX + item.id}
                        onPress={() => apply(item)}
                    />
                )}
                extraData={presetId}
                ListHeaderComponent={header}
                ListEmptyComponent={
                    <Text size="sm" color="textSecondary">
                        {t('autoEqPanel.empty')}
                    </Text>
                }
                ListFooterComponent={
                    <Text size="xs" color="textDisabled" style={styles.footer}>
                        AutoEq (MIT) · jaakkopasanen/AutoEq
                    </Text>
                }
                initialNumToRender={20}
                windowSize={7}
                keyboardShouldPersistTaps="handled"
            />
        </View>
    );
}

const showAutoEqPanel = definePanel<void, void>(AutoEqPanelView);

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
    search: {
        paddingHorizontal: layout.screenGutter,
        marginBottom: space.sm,
    },
    body: {
        flexGrow: 1,
        flexShrink: 1,
    },
    content: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.lg,
        gap: space.xs,
    },
    section: {
        gap: space.xs,
        marginBottom: space.sm,
    },
    count: {
        marginTop: space.sm,
    },
    footer: {
        marginTop: space.md,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderWidth: borderWidth.hairline,
        borderRadius: radius.md,
    },
    rowText: {
        flex: 1,
        gap: 2,
    },
    pressed: {
        opacity: opacity.pressed,
    },
});

export { showAutoEqPanel };
