import { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { MediaList } from '@/components/ui/MediaList';
import { Text } from '@/components/ui/Text';
import { useDailyRecommend } from '@/core/dailyRecommend';
import { player } from '@/core/player';
import { clearRecommendationQueue } from '@/core/recommend';
import { space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { MusicBar } from '@/widgets/MusicBar';
import { MusicRow } from '@/widgets/MusicRow';
import { showMusicItemOptionsPanel } from '@/widgets/overlays/MusicItemOptionsPanel';
import { PlayAllBar } from '@/widgets/PlayAllBar';

import type { MusicItem } from '@/types';

/** 每日推荐页：每天 0:00 自动更新的 30 首歌单，全部播放 / 单曲起播 / 下拉强制刷新 */
export default function DailyRecommendScreen() {
    const t = useT();
    const back = useBackAction();
    const { items, dateKey, generatedAt, loading, refresh } =
        useDailyRecommend();

    const musicList = useMemo(() => [...items], [items]);

    const playFrom = useCallback(
        (item: MusicItem) => {
            // 每日推荐是固定 30 首歌单，不参与猜你喜欢滑动补歌
            clearRecommendationQueue();
            player.replaceQueueAndPlay(item, musicList).catch(() => {});
        },
        [musicList],
    );

    const playAll = useCallback(() => {
        clearRecommendationQueue();
        player.playAll(musicList).catch(() => {});
    }, [musicList]);

    const openItemMenu = useCallback((item: MusicItem) => {
        showMusicItemOptionsPanel({
            item,
            source: { kind: 'generic' },
        });
    }, []);

    const renderItem = useCallback(
        ({ item, index }: { item: MusicItem; index: number }) => (
            <MusicRow
                item={item}
                position={index + 1}
                onPress={playFrom}
                onMore={openItemMenu}
            />
        ),
        [openItemMenu, playFrom],
    );

    const reload = useCallback(() => {
        refresh(true).catch(() => {});
    }, [refresh]);

    const header = useMemo(
        () => (
            <View style={styles.header}>
                <View style={styles.intro}>
                    <Text size="sm" color="textSecondary" numberOfLines={1}>
                        {t('dailyRecommend.subtitle')}
                    </Text>
                    {generatedAt && dateKey ? (
                        <Text size="xs" color="textSecondary" numberOfLines={1}>
                            {t('dailyRecommend.updatedAt', { date: dateKey })}
                        </Text>
                    ) : null}
                </View>
                {items.length > 0 ? (
                    <PlayAllBar musicList={musicList} onPlayAll={playAll} />
                ) : null}
            </View>
        ),
        [dateKey, generatedAt, items.length, musicList, playAll, t],
    );

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('dailyRecommend.title')}
                leading={back}
                contentWidth="list"
                actions={[
                    {
                        icon: 'refresh-cw',
                        label: t('dailyRecommend.refresh'),
                        onPress: reload,
                    },
                ]}
            />
            <PaperPane width="list">
                <MediaList
                    data={items}
                    keyExtractor={item => mediaKey(item)}
                    renderItem={renderItem}
                    isLoading={loading && items.length === 0}
                    isRefreshing={loading}
                    onRefresh={reload}
                    ListHeaderComponent={header}
                    empty={{
                        icon: 'sun',
                        title: t('dailyRecommend.empty'),
                        description: t('dailyRecommend.emptyHint'),
                        action: {
                            label: t('dailyRecommend.refresh'),
                            icon: 'refresh-cw',
                            onPress: reload,
                        },
                    }}
                />
            </PaperPane>
            <MusicBar />
        </Screen>
    );
}

const styles = StyleSheet.create({
    header: {
        gap: space.sm,
    },
    intro: {
        paddingHorizontal: space.md,
        paddingTop: space.md,
        gap: space.xs,
    },
});
