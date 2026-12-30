/**
 * 「分类」页：流派 / 年份 / 作曲 / 专辑艺术家 四个维度的集合概览
 * 顶部 chip 切维度（默认流派）；每行点进通用集合详情（或横屏分栏右栏），与文件夹 / 专辑 / 歌手同一套 openCollection
 * 多值标签拆分与未知桶归并在 core derive 层完成，这里只负责展示与文案回退
 */
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChipRow } from '@/components/ui/ChipRow';
import { ListItem } from '@/components/ui/ListItem';
import { MediaList } from '@/components/ui/MediaList';
import { Text } from '@/components/ui/Text';
import { useLocalCollections } from '@/core/localMusic';
import { space } from '@/design';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import { CollectionCover } from './CollectionCover';

import type { IconName } from '@/components/ui/icons.generated';
import type { LocalCollection, LocalCollectionView } from '@/core/localMusic';

type CategoryView = Extract<
    LocalCollectionView,
    'genres' | 'years' | 'composers' | 'albumArtists'
>;

const GROUPS: readonly CategoryView[] = [
    'genres',
    'years',
    'composers',
    'albumArtists',
];

interface CategoryRow {
    key: string;
    label: string;
    subtitle: string;
    a11yLabel: string;
    icon: IconName;
    coverRef?: Readonly<{ platform: string; id: string }>;
}

export function CategoriesView({
    onOpen,
    inPane = false,
}: {
    onOpen: (view: LocalCollectionView, key: string, title: string) => void;
    inPane?: boolean;
}) {
    const t = useT();
    const insets = useSafeAreaInsets();
    const [group, setGroup] = useState<CategoryView>('genres');
    const collections: readonly LocalCollection[] = useLocalCollections(group);

    const groupItems = useMemo(
        () =>
            GROUPS.map(key => ({
                key,
                label: t(`localMusic.tabs.${key}`),
            })),
        [t],
    );

    const rows: CategoryRow[] = [];
    for (const item of collections) {
        if (item.kind === 'genre') {
            const label =
                firstNonBlank(item.genre) ??
                t('localMusic.collections.unknownGenre');
            rows.push({
                key: item.genre,
                label,
                subtitle: t('media.songCount', { count: item.count }),
                a11yLabel: `${t('localMusic.collections.a11y.genre', {
                    name: label,
                })} ${t('media.songCount', { count: item.count })}`,
                icon: 'tags',
                coverRef: item.coverRef,
            });
        } else if (item.kind === 'year') {
            const label =
                item.year > 0
                    ? String(item.year)
                    : t('localMusic.collections.unknownYear');
            rows.push({
                key: item.key,
                label,
                subtitle: t('media.songCount', { count: item.count }),
                a11yLabel: `${t('localMusic.collections.a11y.year', {
                    year: label,
                })} ${t('media.songCount', { count: item.count })}`,
                icon: 'clock',
                coverRef: item.coverRef,
            });
        } else if (item.kind === 'composer') {
            const label =
                firstNonBlank(item.composer) ??
                t('localMusic.collections.unknownComposer');
            rows.push({
                key: item.composer,
                label,
                subtitle: t('media.songCount', { count: item.count }),
                a11yLabel: `${t('localMusic.collections.a11y.composer', {
                    name: label,
                })} ${t('media.songCount', { count: item.count })}`,
                icon: 'pencil',
                coverRef: item.coverRef,
            });
        } else if (item.kind === 'albumArtist') {
            const label =
                firstNonBlank(item.albumArtist) ??
                t('localMusic.collections.unknownAlbumArtist');
            rows.push({
                key: item.albumArtist,
                label,
                subtitle: `${t('localMusic.collections.albumCount', {
                    count: item.albumCount,
                })} · ${t('media.songCount', { count: item.count })}`,
                a11yLabel: `${t('localMusic.collections.a11y.albumArtist', {
                    name: label,
                })} ${t('localMusic.collections.albumCount', {
                    count: item.albumCount,
                })} ${t('media.songCount', { count: item.count })}`,
                icon: 'id-card',
                coverRef: item.coverRef,
            });
        }
    }

    const contentStyle = useMemo(
        () => ({ paddingBottom: insets.bottom }),
        [insets.bottom],
    );

    const renderItem = useCallback(
        ({ item }: { item: CategoryRow }) => (
            <ListItem
                leading={
                    <CollectionCover
                        coverRef={item.coverRef}
                        fallbackIcon={item.icon}
                        size={44}
                    />
                }
                title={
                    <Text numberOfLines={1}>{item.label}</Text>
                }
                subtitle={
                    <Text size="sm" color="textSecondary" numberOfLines={1}>
                        {item.subtitle}
                    </Text>
                }
                onPress={() => onOpen(group, item.key, item.label)}
                accessibilityLabel={item.a11yLabel}
            />
        ),
        [group, onOpen],
    );

    return (
        <View style={styles.root}>
            <View style={styles.chips}>
                <ChipRow
                    items={groupItems}
                    activeKey={group}
                    onSelect={key => setGroup(key as CategoryView)}
                />
            </View>
            <MediaList
                inPane={inPane}
                data={rows}
                renderItem={renderItem}
                keyExtractor={row => row.key}
                contentContainerStyle={contentStyle}
                empty={{
                    icon: 'inbox',
                    title: t('localMusic.empty.title'),
                    description: t('localMusic.empty.description'),
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
    },
    chips: {
        paddingVertical: space.xs,
    },
});
