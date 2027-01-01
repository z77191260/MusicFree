import { DrawerActions, useNavigation } from '@react-navigation/native';
import { FlashList } from '@shopify/flash-list';
import { useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import {
    LOCAL_PLAYLIST_TITLE_MAX_LENGTH,
    playlist,
    useLocalPlaylists,
    useStarredPlaylists,
} from '@/core/playlist';
import { layout, space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { isCompactHeight } from '@/hooks/useCompactHeight';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { mediaKey } from '@/utils/media';
import { LocalPlaylistRow } from '@/widgets/LocalPlaylistRow';
import { MediaRow } from '@/widgets/MediaRow';
import { MusicBar } from '@/widgets/MusicBar';
import { showTextPromptPanel } from '@/widgets/overlays/TextPromptPanel';

import { HomeBottomInset } from './components/HomeBottomInset';
import { HomeCompactEntries } from './components/HomeCompactEntries';
import { HomeCustomEntries } from './components/HomeCustomEntries';
import { HomeDiscoverEntries } from './components/HomeDiscoverEntries';
import { HomeEntries } from './components/HomeEntries';
import { HomeWide } from './components/HomeWide';
import { PlaylistTabs, type PlaylistTab } from './components/PlaylistTabs';
import { SearchEntry } from './components/SearchEntry';
import { isWideHomeLayout } from './lib/wideHome';
import { useHomeTemplate } from './useHomeTemplate';

import type { LocalPlaylist, StarredPlaylist } from '@/core/playlist';

/**
 * 歌单区的行数据：本地歌单与收藏歌单用不同的行渲染（后者是插件媒体、带来源 Tag 与更全的副标题），
 * 故按 tab 分派成判别联合，仍喂给同一个 FlashList
 */
type PlaylistRowItem =
    | {
          kind: 'local';
          key: string;
          item: LocalPlaylist;
          onPress: () => void;
      }
    | {
          kind: 'starred';
          key: string;
          item: StarredPlaylist;
          onPress: () => void;
      };

/**
 * 首页：AppBar（菜单 + 只读搜索入口）+ 单个 FlashList（入口网格 + 歌单 Tab 作 header、歌单行虚拟化）+ 底部 MusicBar
 * 首页是资料库页而非内容流：header 只有入口与 Tab，不订阅任何会变的数据，高度稳定
 * 宽屏下 header 与行都限宽 listContentMaxWidth 居中（同 MediaList），手机上不多包一层；
 * 矮窗（手机横屏）也不包——网格铺满 780dp 后四张入口卡由 2 × 2 收成一行，直接省下一整行
 * 横屏宽屏（平板横屏 / 车机横屏）改成两栏（HomeWide）：入口区搬到左栏，右栏是 Tabs + 歌单列表
 * 抽屉在 app/navigation/HomeDrawer 外包（仅 Home 有抽屉）
 */
export default function HomeScreen({ library = false }: { library?: boolean }) {
    const t = useT();
    const navigation = useNavigation();
    const back = useBackAction();
    const [tab, setTab] = useState<PlaylistTab>('local');
    const local = useLocalPlaylists();
    const starred = useStarredPlaylists();
    const { width, height } = useWindowDimensions();
    const template = useHomeTemplate();
    // 横屏宽屏（平板横屏 / 车机横屏）：两栏结构，入口区与歌单并列（见 components/HomeWide）
    const wide = isWideHomeLayout(width, height);
    // 只在真的过宽时才包一层：手机上恒等于原来的结构。
    // 矮窗（手机横屏）例外——那里宽度是唯一的余量，限宽换来的留白反而让入口网格多占一行；
    // 宽屏两栏下也不限宽——右栏本就吃满余宽，限宽只会让歌单行缩到中间、和满幅的 Tabs 错位
    const constrain =
        !wide && width > layout.listContentMaxWidth && !isCompactHeight(height);

    // 不 memo：行只携带 core 对象与导航回调，文案由行组件各自经 useT 订阅、切语言自行重渲；
    // 本页自身也订阅 useT，故 tab / 歌单 / 语言变化时重渲，就地映射即按需重算
    const rows: PlaylistRowItem[] =
        tab === 'local'
            ? local.map(p => ({
                  kind: 'local' as const,
                  key: p.id,
                  item: p,
                  onPress: () =>
                      navigation.navigate('PlaylistDetail', { id: p.id }),
              }))
            : starred.map(p => ({
                  kind: 'starred' as const,
                  key: mediaKey(p),
                  item: p,
                  // 收藏（远程）歌单 → 插件详情页：DTO 存 stash、只传 ticket（同搜索结果入口）
                  onPress: () => {
                      const ticket = stash(p);
                      navigation.navigate('PluginPlaylistDetail', { ticket });
                  },
              }));

    const renderItem = useCallback(
        ({ item }: { item: PlaylistRowItem }) => {
            const row =
                item.kind === 'starred' ? (
                    <MediaRow
                        type="playlist"
                        item={item.item}
                        onPress={item.onPress}
                    />
                ) : (
                    <LocalPlaylistRow item={item.item} onPress={item.onPress} />
                );
            return constrain ? (
                <View style={styles.constrained}>{row}</View>
            ) : (
                row
            );
        },
        [constrain],
    );

    // 新建本地歌单：输入名 → createLocalPlaylist；成功切本地 tab 让新歌单（反应式出现）可见，失败留面板重试
    // setTab 放创建成功分支内：即便提交中面板被取消/返回关掉，已成功的写入仍切过去；提交前取消则不切
    const createPlaylist = useCallback(() => {
        showTextPromptPanel<string>({
            title: t('home.playlists.createPlaylist'),
            placeholder: t('home.playlists.playlistName'),
            maxLength: LOCAL_PLAYLIST_TITLE_MAX_LENGTH,
            onSubmit: async name => {
                try {
                    const id = await playlist.createLocalPlaylist({
                        title: name.trim(),
                    });
                    setTab('local');
                    return { ok: true, result: id };
                } catch {
                    showToast(t('feedback.operationFailed'), { type: 'error' });
                    return { ok: false };
                }
            },
        });
    }, [t]);

    // EntryCards 自己限宽居中（网格要按限宽后的实测宽算列数），Tab 行在这里包
    const tabs = (
        <PlaylistTabs tab={tab} onTab={setTab} onCreate={createPlaylist} />
    );
    // 入口区按模板分派：经典（现状）/ 紧凑 / 发现流；竖屏与横屏左栏共用同一组模板组件
    const entries =
        template === 'custom' ? (
            <HomeCustomEntries />
        ) : template === 'compact' ? (
            <HomeCompactEntries />
        ) : template === 'discover' ? (
            <HomeDiscoverEntries />
        ) : (
            <HomeEntries />
        );

    // 宽屏两栏：入口区搬到左栏（HomeWide），右栏 FlashList 的 header 只剩歌单 Tabs
    const list = (
        <FlashList
            data={rows}
            keyExtractor={row => row.key}
            // 两类行结构不同，分池回收避免切 tab 时复用到不匹配的行
            getItemType={row => row.kind}
            renderItem={renderItem}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
            ListHeaderComponent={
                wide ? (
                    tabs
                ) : (
                    <View style={styles.header}>
                        {entries}
                        {constrain ? (
                            <View style={styles.constrained}>{tabs}</View>
                        ) : (
                            tabs
                        )}
                    </View>
                )
            }
            ListEmptyComponent={
                <ContentUnavailable
                    icon="list-music"
                    title={t('home.playlists.empty')}
                    style={styles.empty}
                />
            }
            ListFooterComponent={<HomeBottomInset />}
        />
    );

    return (
        <Screen edges={[]}>
            <AppBar
                leading={
                    library
                        ? back
                        : {
                              icon: 'menu',
                              label: t('home.a11y.openDrawer'),
                              onPress: () =>
                                  navigation.dispatch(
                                      DrawerActions.openDrawer(),
                                  ),
                          }
                }
                center={
                    // 宽屏下搜索 pill 不跟着 AppBar 拉满整行（那会是一条横贯 900dp 的长条）
                    wide ? (
                        <View style={styles.searchWrap}>
                            <SearchEntry
                                onPress={() =>
                                    navigation.navigate('SearchPage')
                                }
                            />
                        </View>
                    ) : (
                        <SearchEntry
                            onPress={() => navigation.navigate('SearchPage')}
                        />
                    )
                }
            />
            {wide ? (
                <HomeWide template={template}>{list}</HomeWide>
            ) : (
                <View style={styles.list}>{list}</View>
            )}
            <MusicBar />
        </Screen>
    );
}

const styles = StyleSheet.create({
    list: {
        flex: 1,
    },
    content: {
        paddingTop: space.md,
        paddingBottom: space.xl,
    },
    header: {
        gap: space.xl,
        paddingBottom: space.sm,
    },
    /** 宽屏下把行 / Tab 收窄居中；手机上这一层压根不会挂 */
    constrained: {
        width: '100%',
        maxWidth: layout.listContentMaxWidth,
        alignSelf: 'center',
    },
    /** 宽屏下 AppBar 中间搜索 pill 的封顶宽（dp）：不跟着 AppBar 横贯整行 */
    searchWrap: {
        flex: 1,
        maxWidth: 520,
    },
    empty: {
        paddingVertical: space['3xl'],
    },
});
