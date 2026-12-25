import { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { MediaList } from '@/components/ui/MediaList';
import { Text } from '@/components/ui/Text';
import { player } from '@/core/player';
import {
    markRecommendationQueue,
    pickFeedWindow,
    RECOMMEND_FEED_SIZE,
    recommend,
    useRecommendations,
} from '@/core/recommend';
import { space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { MusicBar } from '@/widgets/MusicBar';
import { showMusicItemOptionsPanel } from '@/widgets/overlays/MusicItemOptionsPanel';
import { PlayAllBar } from '@/widgets/PlayAllBar';

import { RecommendRow } from './components/RecommendRow';

import type { Recommendation } from '@/core/recommend';

/** 推荐页：本地混合算法生成的「猜你喜欢」曲目列表，全部播放 / 单曲更多 / 下拉重新生成 */
export default function RecommendScreen() {
    const t = useT();
    const back = useBackAction();
    const { snapshot, loading, refresh } = useRecommendations();
    const items = useMemo(
        () => (snapshot?.items ?? []).slice(0, RECOMMEND_FEED_SIZE),
        [snapshot],
    );

    const musicList = useMemo(() => items.map(rec => rec.item), [items]);

    const openItemMenu = useCallback((rec: Recommendation) => {
        showMusicItemOptionsPanel({ item: rec.item, source: { kind: 'generic' } });
    }, []);

    // 猜你喜欢队列固定 10 首滑动窗口：点某一行从该曲起播（环形取窗口），后续自动续接
    const playFrom = useCallback(
        (index: number) => {
            const windowItems = pickFeedWindow(
                items.map(rec => rec.item),
                index,
                RECOMMEND_FEED_SIZE,
            );
            const target = windowItems[0];
            if (!target) {
                return;
            }
            markRecommendationQueue(windowItems);
            player.replaceQueueAndPlay(target, windowItems).catch(() => {});
        },
        [items],
    );

    const renderItem = useCallback(
        ({ item, index }: { item: Recommendation; index: number }) => (
            <RecommendRow
                rec={item}
                position={index + 1}
                onPress={() => playFrom(index)}
                onMore={openItemMenu}
            />
        ),
        [openItemMenu, playFrom],
    );

    const regenerate = useCallback(() => {
        recommend.clearCache();
        refresh(true).catch(() => {});
    }, [refresh]);

    const header = useMemo(() => {
        const time = snapshot?.generatedAt
            ? new Date(snapshot.generatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : '';
        return (
            <View style={styles.header}>
                <View style={styles.intro}>
                    <Text size="sm" color="textSecondary" numberOfLines={1}>
                        {t('recommendForYou.subtitle')}
                    </Text>
                    {snapshot ? (
                        <Text size="xs" color="textSecondary" numberOfLines={1}>
                            {snapshot.coldStart
                                ? t('recommendForYou.coldStart')
                                : t('recommendForYou.stats', {
                                      played: snapshot.items.length,
                                      candidates: snapshot.candidateCount,
                                  })}
                            {time ? ` · ${t('recommendForYou.updatedAt', { time })}` : ''}
                        </Text>
                    ) : null}
                </View>
                {items.length > 0 ? (
                    <PlayAllBar
                        musicList={musicList}
                        onPlayAll={() => playFrom(0)}
                    />
                ) : null}
            </View>
        );
    }, [snapshot, items.length, musicList, playFrom, t]);

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('recommendForYou.title')}
                leading={back}
                contentWidth="list"
                actions={[
                    {
                        icon: 'refresh-cw',
                        label: t('recommendForYou.refresh'),
                        onPress: regenerate,
                    },
                ]}
            />
            <PaperPane width="list">
                <MediaList
                    data={items}
                    keyExtractor={rec => mediaKey(rec.item)}
                    renderItem={renderItem}
                    isLoading={loading && items.length === 0}
                    isRefreshing={loading}
                    onRefresh={regenerate}
                    ListHeaderComponent={header}
                    empty={{
                        icon: 'disc-3',
                        title: t('recommendForYou.empty'),
                        description: t('recommendForYou.emptyHint'),
                        action: {
                            label: t('recommendForYou.refresh'),
                            icon: 'refresh-cw',
                            onPress: regenerate,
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
