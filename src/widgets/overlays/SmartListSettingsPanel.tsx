/**
 * 自动分类设置面板：低评分阈值、长曲目阈值、每类数量上限 + 自定义智能歌单管理（新建 / 编辑删除）
 * 数值写 config 的 smartLists.*；自定义规则编辑交给 SmartListRulePanel
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Slider } from '@/components/ui/Slider';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import {
    LONG_TRACK_SECONDS_MAX,
    LONG_TRACK_SECONDS_MIN,
    LOW_RATING_MAX,
    LOW_RATING_MIN,
    SMART_LIST_MAX_ITEMS_MAX,
    SMART_LIST_MAX_ITEMS_MIN,
    SMART_LIST_RULES_MAX,
} from '@/core/smartLists';
import {
    borderWidth,
    layout,
    opacity,
    radius,
    space,
    useColors,
} from '@/design';
import { useT } from '@/i18n';

import { showSmartListRulePanel } from './SmartListRulePanel';

import type { OverlayProps } from '@/components/overlay';

const LOW_RATING_OPTIONS: readonly number[] = [
    LOW_RATING_MIN,
    LOW_RATING_MIN + 1,
    LOW_RATING_MIN + 2,
    LOW_RATING_MAX,
];

function SmartListSettingsPanelView({ close }: OverlayProps<void, void>) {
    const t = useT();
    const colors = useColors();
    const lowThreshold = useConfig('smartLists.lowRatingThreshold') ?? 2;
    const longSeconds = useConfig('smartLists.longTrackSeconds') ?? 600;
    const maxItems = useConfig('smartLists.maxItems') ?? 100;
    const rules = useConfig('smartLists.custom') ?? [];
    const [longPreview, setLongPreview] = useState<number | null>(null);
    const [capPreview, setCapPreview] = useState<number | null>(null);

    const longValue = longPreview ?? longSeconds;
    const capValue = capPreview ?? maxItems;
    const longMinutes = Math.round(longValue / 60);

    const openCreate = () => {
        showSmartListRulePanel({});
    };

    const openEdit = (rule: (typeof rules)[number]) => {
        showSmartListRulePanel({ rule });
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
                    {t('smartListSettings.title')}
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
            >
                <View style={styles.section}>
                    <Text size="md" weight="medium">
                        {t('smartListSettings.lowRating')}
                    </Text>
                    <Text size="xs" color="textSecondary">
                        {t('smartListSettings.lowRatingHint')}
                    </Text>
                    <View style={styles.chipRow}>
                        {LOW_RATING_OPTIONS.map(stars => (
                            <Chip
                                key={stars}
                                label={t('smartListSettings.starsAtMost', {
                                    stars,
                                })}
                                selected={lowThreshold === stars}
                                accessibilityRole="radio"
                                onPress={() =>
                                    config.set(
                                        'smartLists.lowRatingThreshold',
                                        stars,
                                    )
                                }
                            />
                        ))}
                    </View>
                </View>

                <View style={styles.section}>
                    <Text size="md" weight="medium">
                        {t('smartListSettings.longTrack')}
                    </Text>
                    <Text size="sm" color="primary">
                        {t('smartListSettings.longTrackValue', {
                            minutes: longMinutes,
                        })}
                    </Text>
                    <Slider
                        value={longValue}
                        min={LONG_TRACK_SECONDS_MIN}
                        max={LONG_TRACK_SECONDS_MAX}
                        step={60}
                        onChange={setLongPreview}
                        onChangeEnd={value => {
                            setLongPreview(null);
                            config.set('smartLists.longTrackSeconds', value);
                        }}
                        onChangeCancel={() => setLongPreview(null)}
                        accessibilityLabel={t('smartListSettings.longTrack')}
                        accessibilityValueText={t(
                            'smartListSettings.longTrackValue',
                            { minutes: Math.round(valueOrZero(longValue) / 60) },
                        )}
                    />
                </View>

                <View style={styles.section}>
                    <Text size="md" weight="medium">
                        {t('smartListSettings.maxItems')}
                    </Text>
                    <Text size="sm" color="primary">
                        {t('smartListSettings.maxItemsValue', {
                            count: capValue,
                        })}
                    </Text>
                    <Slider
                        value={capValue}
                        min={SMART_LIST_MAX_ITEMS_MIN}
                        max={SMART_LIST_MAX_ITEMS_MAX}
                        step={10}
                        onChange={setCapPreview}
                        onChangeEnd={value => {
                            setCapPreview(null);
                            config.set('smartLists.maxItems', value);
                        }}
                        onChangeCancel={() => setCapPreview(null)}
                        accessibilityLabel={t('smartListSettings.maxItems')}
                        accessibilityValueText={t(
                            'smartListSettings.maxItemsValue',
                            { count: capValue },
                        )}
                    />
                </View>

                <View style={styles.section}>
                    <Text size="md" weight="medium">
                        {t('smartListSettings.customTitle')}
                    </Text>
                    <Text size="xs" color="textSecondary">
                        {t('smartListSettings.customHint')}
                    </Text>
                    {rules.length === 0 ? (
                        <Text size="sm" color="textDisabled">
                            {t('smartListSettings.customEmpty')}
                        </Text>
                    ) : (
                        rules.map(rule => (
                            <Pressable
                                key={rule.id}
                                onPress={() => openEdit(rule)}
                                accessibilityRole="button"
                                accessibilityLabel={t(
                                    'smartListSettings.editA11y',
                                    { name: rule.name },
                                )}
                                style={({ pressed }) => [
                                    styles.ruleRow,
                                    {
                                        backgroundColor:
                                            colors.surfaceVariant,
                                        borderColor: colors.border,
                                        opacity: pressed
                                            ? opacity.pressed
                                            : 1,
                                    },
                                ]}
                            >
                                <Text
                                    size="md"
                                    numberOfLines={1}
                                    style={styles.ruleName}
                                >
                                    {rule.name}
                                </Text>
                                <IconButton
                                    icon="pencil"
                                    size="sm"
                                    tone="textSecondary"
                                    onPress={() => openEdit(rule)}
                                    accessibilityLabel={t(
                                        'smartListSettings.editA11y',
                                        { name: rule.name },
                                    )}
                                />
                            </Pressable>
                        ))
                    )}
                    <Button
                        variant="soft"
                        size="sm"
                        icon="list-plus"
                        disabled={rules.length >= SMART_LIST_RULES_MAX}
                        onPress={openCreate}
                    >
                        {t('smartListSettings.add')}
                    </Button>
                    {rules.length >= SMART_LIST_RULES_MAX ? (
                        <Text size="xs" color="textDisabled">
                            {t('smartListSettings.limitReached', {
                                count: SMART_LIST_RULES_MAX,
                            })}
                        </Text>
                    ) : null}
                </View>
            </ScrollView>
        </View>
    );
}

function valueOrZero(value: number): number {
    return Number.isFinite(value) ? value : 0;
}

const showSmartListSettingsPanel = definePanel<void, void>(
    SmartListSettingsPanelView,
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
        gap: space.lg,
    },
    section: {
        gap: space.xs,
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.sm,
        marginTop: space.xs,
    },
    ruleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingLeft: space.md,
        paddingRight: space.xs,
        borderWidth: borderWidth.hairline,
        borderRadius: radius.md,
    },
    ruleName: {
        flex: 1,
    },
});

export { showSmartListSettingsPanel };
