/**
 * 自定义智能歌单编辑面板：名称 + 评分 / 播放次数 / 年份 / 流派 / 关键字 / 时长 / 添加时间 / 数量上限
 * 保存时规整并写回 config 的 smartLists.custom；编辑态可删除
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { definePanel, showToast } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import {
    generateSmartListId,
    normalizeSmartListRule,
    SMART_LIST_RULES_MAX,
} from '@/core/smartLists';
import { layout, space } from '@/design';
import { useT } from '@/i18n';


import type { OverlayProps } from '@/components/overlay';
import type { SmartListRule } from '@/core/smartLists';
import type { ReactNode } from 'react';

export interface SmartListRulePanelPayload {
    /** 传了 = 编辑现有规则；缺省 = 新建 */
    rule?: SmartListRule;
}

function numberToText(value: number | undefined): string {
    return value === undefined ? '' : String(value);
}

function parseNumberField(text: string): number | undefined {
    const trimmed = text.trim();
    if (!trimmed) {
        return undefined;
    }
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : undefined;
}

function minutesToSeconds(minutes: number | undefined): number | undefined {
    return minutes === undefined ? undefined : Math.round(minutes * 60);
}

function secondsToMinutesText(seconds: number | undefined): string {
    if (seconds === undefined) {
        return '';
    }
    return String(Math.round((seconds / 60) * 10) / 10);
}

function FieldRow({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}) {
    return (
        <View style={styles.field}>
            <Text size="sm" color="textSecondary">
                {label}
            </Text>
            {children}
        </View>
    );
}

function TwoFields({
    leftLabel,
    left,
    rightLabel,
    right,
}: {
    leftLabel: string;
    left: ReactNode;
    rightLabel: string;
    right: ReactNode;
}) {
    return (
        <View style={styles.pair}>
            <View style={styles.pairItem}>
                <FieldRow label={leftLabel}>{left}</FieldRow>
            </View>
            <View style={styles.pairItem}>
                <FieldRow label={rightLabel}>{right}</FieldRow>
            </View>
        </View>
    );
}

function SmartListRulePanelView({
    payload,
    close,
}: OverlayProps<SmartListRulePanelPayload, void>) {
    const t = useT();
    const storedRules = useConfig('smartLists.custom');
    const editing = payload?.rule;
    const [name, setName] = useState(editing?.name ?? '');
    const [ratingMin, setRatingMin] = useState(numberToText(editing?.ratingMin));
    const [ratingMax, setRatingMax] = useState(numberToText(editing?.ratingMax));
    const [playsMin, setPlaysMin] = useState(numberToText(editing?.playsMin));
    const [yearMin, setYearMin] = useState(numberToText(editing?.yearMin));
    const [yearMax, setYearMax] = useState(numberToText(editing?.yearMax));
    const [genre, setGenre] = useState(editing?.genre ?? '');
    const [keyword, setKeyword] = useState(editing?.keyword ?? '');
    const [durationMin, setDurationMin] = useState(
        secondsToMinutesText(editing?.minDuration),
    );
    const [durationMax, setDurationMax] = useState(
        secondsToMinutesText(editing?.maxDuration),
    );
    const [addedWithinDays, setAddedWithinDays] = useState(
        numberToText(editing?.addedWithinDays),
    );
    const [limit, setLimit] = useState(numberToText(editing?.limit));

    const handleSave = () => {
        const existing = storedRules ?? [];
        const draft: SmartListRule = {
            id: editing?.id ?? generateSmartListId(existing),
            name,
            ratingMin: parseNumberField(ratingMin),
            ratingMax: parseNumberField(ratingMax),
            playsMin: parseNumberField(playsMin),
            yearMin: parseNumberField(yearMin),
            yearMax: parseNumberField(yearMax),
            genre: genre.trim() || undefined,
            keyword: keyword.trim() || undefined,
            minDuration: minutesToSeconds(parseNumberField(durationMin)),
            maxDuration: minutesToSeconds(parseNumberField(durationMax)),
            addedWithinDays: parseNumberField(addedWithinDays),
            limit: parseNumberField(limit),
        };
        const normalized = normalizeSmartListRule(draft);
        if (!normalized) {
            showToast(t('smartListRulePanel.invalidName'));
            return;
        }
        const next = editing
            ? existing.map(rule =>
                  rule.id === normalized.id ? normalized : rule,
              )
            : [...existing, normalized];
        if (!editing && next.length > SMART_LIST_RULES_MAX) {
            showToast(
                t('smartListRulePanel.limitReached', {
                    count: SMART_LIST_RULES_MAX,
                }),
            );
            return;
        }
        config.set('smartLists.custom', next);
        showToast(t('smartListRulePanel.saved', { name: normalized.name }));
        close();
    };

    const handleDelete = () => {
        if (!editing) {
            return;
        }
        const existing = storedRules ?? [];
        config.set(
            'smartLists.custom',
            existing.filter(rule => rule.id !== editing.id),
        );
        showToast(t('smartListRulePanel.deleted', { name: editing.name }));
        close();
    };

    const canSave = name.trim().length > 0;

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
                    {editing
                        ? t('smartListRulePanel.titleEdit')
                        : t('smartListRulePanel.titleCreate')}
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
                <Text size="xs" color="textSecondary">
                    {t('smartListRulePanel.hint')}
                </Text>
                <FieldRow label={t('smartListRulePanel.name')}>
                    <Input
                        value={name}
                        onChangeText={setName}
                        placeholder={t('smartListRulePanel.namePlaceholder')}
                        maxLength={40}
                        size="md"
                    />
                </FieldRow>
                <TwoFields
                    leftLabel={t('smartListRulePanel.ratingMin')}
                    left={
                        <Input
                            value={ratingMin}
                            onChangeText={setRatingMin}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                    rightLabel={t('smartListRulePanel.ratingMax')}
                    right={
                        <Input
                            value={ratingMax}
                            onChangeText={setRatingMax}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                />
                <Text size="xs" color="textDisabled">
                    {t('smartListRulePanel.ratingHint')}
                </Text>
                <FieldRow label={t('smartListRulePanel.playsMin')}>
                    <Input
                        value={playsMin}
                        onChangeText={setPlaysMin}
                        placeholder={t('smartListRulePanel.unlimited')}
                        keyboardType="number-pad"
                        size="md"
                    />
                </FieldRow>
                <TwoFields
                    leftLabel={t('smartListRulePanel.yearMin')}
                    left={
                        <Input
                            value={yearMin}
                            onChangeText={setYearMin}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                    rightLabel={t('smartListRulePanel.yearMax')}
                    right={
                        <Input
                            value={yearMax}
                            onChangeText={setYearMax}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                />
                <FieldRow label={t('smartListRulePanel.genre')}>
                    <Input
                        value={genre}
                        onChangeText={setGenre}
                        placeholder={t('smartListRulePanel.unlimited')}
                        maxLength={60}
                        size="md"
                        autoCapitalize="none"
                    />
                </FieldRow>
                <FieldRow label={t('smartListRulePanel.keyword')}>
                    <Input
                        value={keyword}
                        onChangeText={setKeyword}
                        placeholder={t('smartListRulePanel.unlimited')}
                        maxLength={60}
                        size="md"
                        autoCapitalize="none"
                    />
                </FieldRow>
                <TwoFields
                    leftLabel={t('smartListRulePanel.durationMin')}
                    left={
                        <Input
                            value={durationMin}
                            onChangeText={setDurationMin}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="decimal-pad"
                            size="md"
                        />
                    }
                    rightLabel={t('smartListRulePanel.durationMax')}
                    right={
                        <Input
                            value={durationMax}
                            onChangeText={setDurationMax}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="decimal-pad"
                            size="md"
                        />
                    }
                />
                <TwoFields
                    leftLabel={t('smartListRulePanel.addedWithinDays')}
                    left={
                        <Input
                            value={addedWithinDays}
                            onChangeText={setAddedWithinDays}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                    rightLabel={t('smartListRulePanel.limit')}
                    right={
                        <Input
                            value={limit}
                            onChangeText={setLimit}
                            placeholder={t('smartListRulePanel.unlimited')}
                            keyboardType="number-pad"
                            size="md"
                        />
                    }
                />
                <View style={styles.actions}>
                    <Button
                        variant="filled"
                        size="md"
                        disabled={!canSave}
                        onPress={handleSave}
                    >
                        {t('smartListRulePanel.save')}
                    </Button>
                    {editing ? (
                        <Button
                            variant="outline"
                            tone="danger"
                            size="md"
                            icon="trash-2"
                            onPress={handleDelete}
                        >
                            {t('smartListRulePanel.delete')}
                        </Button>
                    ) : null}
                </View>
            </ScrollView>
        </View>
    );
}

const showSmartListRulePanel = definePanel<
    SmartListRulePanelPayload,
    void
>(SmartListRulePanelView);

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
        gap: space.sm,
    },
    field: {
        flex: 1,
        gap: space.xs,
    },
    pair: {
        flexDirection: 'row',
        gap: space.md,
    },
    pairItem: {
        flex: 1,
    },
    actions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.sm,
        marginTop: space.sm,
    },
});

export { showSmartListRulePanel };
