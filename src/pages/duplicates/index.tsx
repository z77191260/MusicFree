/**
 * 重复歌曲页：本地库内标题 + 艺术家相同且时长相差 ≤2 秒的文件分组列出
 * 点文件按该组播放；右侧删除按钮走确认弹窗 + 写权限校验后物理删除
 */
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { localMusic, useLocalMusicList } from '@/core/localMusic';
import { findDuplicateGroups } from '@/core/localMusic/duplicates';
import { player, useHasCurrentMusic } from '@/core/player';
import { radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { uriToLocalPath } from '@/utils/media';
import { formatDuration } from '@/utils/time';
import { MusicBar } from '@/widgets/MusicBar';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';

import type { DuplicateGroup } from '@/core/localMusic/duplicates';
import type { MusicItem } from '@/types';

function fileNameOf(item: MusicItem): string {
    const path = item.url ? uriToLocalPath(item.url) : item.title;
    const leaf = path.replace(/^.*[\\/]/, '');
    return leaf || item.title;
}

export default function DuplicatesScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const hasCurrent = useHasCurrentMusic();
    const column = useContentColumn('list');
    const items = useLocalMusicList();
    const groups = useMemo(() => findDuplicateGroups(items), [items]);

    const playItem = (item: MusicItem, group: DuplicateGroup) => {
        player.replaceQueueAndPlay(item, group.items).catch(() => undefined);
    };

    const deleteItem = async (item: MusicItem) => {
        const ok = await showConfirmDialog({
            title: t('duplicates.deleteConfirmTitle'),
            message: t('duplicates.deleteConfirmMessage', {
                name: fileNameOf(item),
            }),
            confirmText: t('duplicates.delete'),
            danger: true,
        });
        if (!ok) {
            return;
        }
        const perm = await localMusic.requestFileWriteAccess();
        if (perm !== 'granted') {
            showToast(t('tagEditor.permission'), { type: 'error' });
            return;
        }
        const ref = { platform: item.platform, id: item.id };
        try {
            const report = await localMusic.deleteFiles([ref]);
            if (report.deleted > 0) {
                showToast(t('duplicates.deleteDone'), { type: 'success' });
                await player.removeFromQueue(ref).catch(() => undefined);
            } else {
                showToast(t('duplicates.deleteFailed'), { type: 'error' });
            }
        } catch {
            showToast(t('duplicates.deleteFailed'), { type: 'error' });
        }
    };

    const contentContainerStyle = column
        ? [styles.listContent, column]
        : styles.listContent;

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('duplicates.title')}
                leading={back}
                contentWidth="list"
            />
            <PaperPane width="list">
                <FlatList
                    data={groups}
                    keyExtractor={group => group.key}
                    contentContainerStyle={contentContainerStyle}
                    ListHeaderComponent={
                        groups.length > 0 ? (
                            <Text
                                size="sm"
                                color="textSecondary"
                                style={styles.hint}
                            >
                                {t('duplicates.hint')}
                            </Text>
                        ) : undefined
                    }
                    ListEmptyComponent={
                        <ContentUnavailable
                            icon="copy"
                            title={t('duplicates.empty')}
                            style={styles.empty}
                        />
                    }
                    renderItem={({ item: group }) => (
                        <View
                            style={[
                                styles.group,
                                { backgroundColor: colors.surfaceVariant },
                            ]}
                        >
                            <View style={styles.groupHeader}>
                                <Text
                                    size="md"
                                    weight="medium"
                                    numberOfLines={1}
                                    style={styles.flex}
                                >
                                    {group.title}
                                </Text>
                                <Text size="xs" color="textSecondary">
                                    {t('duplicates.count', {
                                        count: group.items.length,
                                    })}
                                </Text>
                            </View>
                            {group.artist ? (
                                <Text
                                    size="sm"
                                    color="textSecondary"
                                    numberOfLines={1}
                                >
                                    {group.artist}
                                </Text>
                            ) : null}
                            {group.items.map(file => (
                                <View
                                    key={`${file.platform}:${file.id}`}
                                    style={styles.fileRow}
                                >
                                    <Pressable
                                        onPress={() =>
                                            playItem(file, group)
                                        }
                                        style={styles.flex}
                                        accessibilityRole="button"
                                    >
                                        <Text
                                            size="sm"
                                            numberOfLines={1}
                                        >
                                            {fileNameOf(file)}
                                        </Text>
                                        <Text
                                            size="xs"
                                            color="textSecondary"
                                        >
                                            {formatDuration(file.duration)}
                                        </Text>
                                    </Pressable>
                                    <Pressable
                                        onPress={() => {
                                            deleteItem(file).catch(
                                                () => undefined,
                                            );
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel={t(
                                            'duplicates.delete',
                                        )}
                                        style={styles.deleteButton}
                                    >
                                        <Icon
                                            name="trash-2"
                                            size="sm"
                                            color="danger"
                                        />
                                    </Pressable>
                                </View>
                            ))}
                        </View>
                    )}
                />
            </PaperPane>
            {hasCurrent ? <MusicBar /> : null}
        </Screen>
    );
}

const styles = StyleSheet.create({
    listContent: {
        padding: space.lg,
        gap: space.md,
    },
    hint: {
        marginBottom: space.xs,
    },
    empty: {
        flex: 1,
    },
    flex: {
        flex: 1,
    },
    group: {
        borderRadius: radius.md,
        padding: space.md,
        gap: space.xs,
    },
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
    },
    fileRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingVertical: space.xs,
    },
    deleteButton: {
        padding: space.sm,
    },
});
