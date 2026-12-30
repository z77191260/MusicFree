/**
 * 网络电台页：列出收藏的 HTTP 电台流，点按以全部电台为队列播放，右上角 + 新增
 * 每条尾部菜单可编辑 / 删除；播放走 item.url 直链（platform=网络电台，无插件）
 */
import { useCallback } from 'react';
import { FlatList, StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { player, useHasCurrentMusic } from '@/core/player';
import {
    removeRadioStation,
    stationToMusicItem,
    useRadioStations,
} from '@/core/radio';
import { space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { MusicBar } from '@/widgets/MusicBar';
import { showActionSheetPanel } from '@/widgets/overlays/ActionSheetPanel';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';
import { showRadioStationPanel } from '@/widgets/overlays/RadioStationPanel';

import type { RadioStation } from '@/core/radio';

export default function RadioScreen() {
    const t = useT();
    const back = useBackAction();
    const hasCurrent = useHasCurrentMusic();
    const column = useContentColumn('list');
    const stations = useRadioStations();

    const playStation = useCallback(
        (station: RadioStation) => {
            const list = stations.map(stationToMusicItem);
            player
                .replaceQueueAndPlay(stationToMusicItem(station), list)
                .catch(() => {});
        },
        [stations],
    );

    const openMenu = useCallback(
        (station: RadioStation) => {
            showActionSheetPanel({
                items: [
                    {
                        icon: 'pencil',
                        label: t('radio.edit'),
                        onPress: () => showRadioStationPanel({ station }),
                    },
                    {
                        icon: 'trash-2',
                        label: t('radio.delete'),
                        danger: true,
                        separatorBefore: true,
                        onPress: () => {
                            showConfirmDialog({
                                title: t('radio.delete'),
                                message: t('radio.deleteConfirm', {
                                    name: station.name,
                                }),
                                confirmText: t('common.delete'),
                                danger: true,
                            })
                                .then(ok => {
                                    if (
                                        ok &&
                                        removeRadioStation(station.id)
                                    ) {
                                        showToast(
                                            t('radio.deleted', {
                                                name: station.name,
                                            }),
                                            { type: 'success' },
                                        );
                                    }
                                })
                                .catch(() => {});
                        },
                    },
                ],
            });
        },
        [t],
    );

    const renderItem = useCallback(
        ({ item }: { item: RadioStation }) => (
            <ListItem
                leading={<Icon name="rss" size="md" color="primary" />}
                title={
                    <Text size="md" weight="medium" numberOfLines={1}>
                        {item.name}
                    </Text>
                }
                subtitle={
                    <Text
                        size="xs"
                        color="textSecondary"
                        numberOfLines={1}
                    >
                        {item.note ? `${item.note} · ${item.url}` : item.url}
                    </Text>
                }
                trailing={
                    <IconButton
                        icon="ellipsis-vertical"
                        tone="textSecondary"
                        onPress={() => openMenu(item)}
                        accessibilityLabel={t('radio.moreA11y', {
                            name: item.name,
                        })}
                        edgeAlign="end"
                    />
                }
                onPress={() => playStation(item)}
                accessibilityLabel={t('radio.playA11y', {
                    name: item.name,
                })}
            />
        ),
        [openMenu, playStation, t],
    );

    const contentContainerStyle = column
        ? [styles.listContent, column]
        : styles.listContent;

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('radio.title')}
                leading={back}
                contentWidth="list"
                actions={[
                    {
                        icon: 'plus',
                        label: t('radio.add'),
                        onPress: () => showRadioStationPanel({}),
                    },
                ]}
            />
            <PaperPane width="list">
                <FlatList
                    data={stations}
                    keyExtractor={station => station.id}
                    renderItem={renderItem}
                    style={styles.list}
                    contentContainerStyle={contentContainerStyle}
                    ListEmptyComponent={
                        <ContentUnavailable
                            icon="rss"
                            title={t('radio.empty')}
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
