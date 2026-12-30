/**
 * 自动分类页：按本地库 / 播放统计 / 评分 / 历史 / 书签 / CUE 分轨 / 自定义规则自动聚合曲目
 * 顶部切换分类，点曲目以当前列表为队列播放；进入条目「更多」沿用单曲操作面板
 * 右上角设置面板调整低评分阈值、长曲目阈值、每类上限并管理自定义智能歌单
 */
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Text } from '@/components/ui/Text';
import { player, useHasCurrentMusic } from '@/core/player';
import {
    SMART_LIST_CATEGORIES,
    buildSmartListItems,
    customSelectionOf,
    customSelectionRuleId,
    isCustomSelection,
    type SmartListSelection,
} from '@/core/smartLists';
import { borderWidth, radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import {
    useCustomSmartLists,
    useSmartListSettings,
    useSmartListSources,
} from '@/hooks/useSmartLists';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { MusicBar } from '@/widgets/MusicBar';
import { MusicRow } from '@/widgets/MusicRow';
import { showMusicItemOptionsPanel } from '@/widgets/overlays/MusicItemOptionsPanel';
import { showSmartListSettingsPanel } from '@/widgets/overlays/SmartListSettingsPanel';

import type { MusicItem } from '@/types';

export default function SmartListsScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const hasCurrent = useHasCurrentMusic();
    const column = useContentColumn('list');
    const settings = useSmartListSettings();
    const rules = useCustomSmartLists();
    const sources = useSmartListSources();
    const params = useRoute<
        RouteProp<{ SmartLists?: { category?: SmartListSelection } }, 'SmartLists'>
    >().params;
    const [selection, setSelection] = useState<SmartListSelection>(
        params?.category ?? 'recentAdded',
    );
    useEffect(() => {
        if (params?.category) {
            setSelection(params.category);
        }
    }, [params?.category]);

    const selections = useMemo<SmartListSelection[]>(
        () => [
            ...SMART_LIST_CATEGORIES,
            ...rules.map(rule => customSelectionOf(rule.id)),
        ],
        [rules],
    );

    // 自定义智能歌单被删除后，当前选中回落到「最近添加」
    useEffect(() => {
        if (
            isCustomSelection(selection) &&
            !rules.some(
                rule => rule.id === customSelectionRuleId(selection),
            )
        ) {
            setSelection('recentAdded');
        }
    }, [rules, selection]);

    const items = useMemo<readonly MusicItem[]>(
        () =>
            buildSmartListItems(
                selection,
                sources,
                rules,
                settings,
                Date.now(),
            ),
        [selection, sources, rules, settings],
    );

    const openItemMenu = useCallback((item: MusicItem) => {
        showMusicItemOptionsPanel({ item, source: { kind: 'generic' } });
    }, []);

    const playItem = useCallback(
        (item: MusicItem) => {
            player.replaceQueueAndPlay(item, items).catch(() => {});
        },
        [items],
    );

    const renderItem = useCallback(
        ({ item }: { item: MusicItem }) => (
            <MusicRow item={item} onPress={playItem} onMore={openItemMenu} />
        ),
        [playItem, openItemMenu],
    );

    const labelOf = useCallback(
        (key: SmartListSelection): string =>
            isCustomSelection(key)
                ? rules.find(
                      rule => rule.id === customSelectionRuleId(key),
                  )?.name ?? ''
                : t(`smartLists.${key}`),
        [rules, t],
    );

    const contentContainerStyle = column
        ? [styles.listContent, column]
        : styles.listContent;

    const empty =
        selection === 'cue' && sources.cueLoading
            ? t('common.loading')
            : t('smartLists.empty');

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('smartLists.title')}
                leading={back}
                contentWidth="list"
                actions={[
                    {
                        icon: 'settings',
                        label: t('smartLists.settings'),
                        onPress: () => showSmartListSettingsPanel(),
                    },
                ]}
            />
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipBar}
                contentContainerStyle={styles.chipRow}
            >
                {selections.map(key => {
                    const active = key === selection;
                    return (
                        <Pressable
                            key={key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setSelection(key)}
                            style={[
                                styles.chip,
                                {
                                    backgroundColor: active
                                        ? colors.primarySoft
                                        : colors.surfaceVariant,
                                    borderColor: active
                                        ? colors.primary
                                        : 'transparent',
                                },
                            ]}
                        >
                            <Text
                                size="sm"
                                color={active ? 'primary' : 'textSecondary'}
                                weight={active ? 'medium' : 'regular'}
                            >
                                {labelOf(key)}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            <PaperPane width="list">
                <FlatList
                    data={items}
                    keyExtractor={mediaKey}
                    renderItem={renderItem}
                    style={styles.list}
                    contentContainerStyle={contentContainerStyle}
                    ListEmptyComponent={
                        <ContentUnavailable
                            icon="list-music"
                            title={empty}
                            style={styles.empty}
                        />
                    }
                />
            </PaperPane>
            {hasCurrent ? <MusicBar /> : null}
        </Screen>
    );
}

const styles = StyleSheet.create({
    chipBar: {
        flexGrow: 0,
    },
    chipRow: {
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        gap: space.sm,
    },
    chip: {
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        borderRadius: radius.full,
        borderWidth: borderWidth.hairline,
    },
    list: {
        flex: 1,
    },
    listContent: {
        paddingBottom: space.lg,
    },
    empty: {
        flex: 1,
    },
});
