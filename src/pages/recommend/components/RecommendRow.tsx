import { StyleSheet } from 'react-native';

import { Box } from '@/components/ui/Box';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { Tag } from '@/components/ui/Tag';
import { Text } from '@/components/ui/Text';
import { player, useIsCurrentMusic } from '@/core/player';
import { space } from '@/design';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import type { Recommendation } from '@/core/recommend';
import type { PlainKey } from '@/i18n';

const REASON_KEYS: Record<Recommendation['reason'], PlainKey> = {
    coplay: 'recommendForYou.reason.coplay',
    similar: 'recommendForYou.reason.similar',
    artist: 'recommendForYou.reason.artist',
    session: 'recommendForYou.reason.session',
    favorite: 'recommendForYou.reason.favorite',
    hot: 'recommendForYou.reason.hot',
    explore: 'recommendForYou.reason.explore',
};

interface RecommendRowProps {
    rec: Recommendation;
    position: number;
    onPress?: () => void;
    onMore?: (rec: Recommendation) => void;
}

/** 推荐曲目行：在标准曲目行基础上显示算法给出的推荐理由 */
export function RecommendRow({
    rec,
    position,
    onPress,
    onMore,
}: RecommendRowProps) {
    const t = useT();
    const { item } = rec;
    const isCurrent = useIsCurrentMusic(item);
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist) ?? t('media.unknownArtist');
    const album = firstNonBlank(item.album);
    const subtitle = [artist, album].filter(Boolean).join(' - ');
    const anchor = firstNonBlank(rec.anchor);
    const reasonText =
        anchor &&
        rec.reason !== 'hot' &&
        rec.reason !== 'artist' &&
        rec.reason !== 'explore'
            ? t('recommendForYou.reason.anchor', { title: anchor })
            : t(REASON_KEYS[rec.reason]);

    return (
        <ListItem
            selected={isCurrent}
            leading={
                <Box
                    align="center"
                    justify="center"
                    style={{ width: space.xl }}
                >
                    <Text
                        size="md"
                        color={isCurrent ? 'onPrimarySoft' : 'textSecondary'}
                        numberOfLines={1}
                    >
                        {position}
                    </Text>
                </Box>
            }
            title={
                <Box row align="center" gap="xs">
                    <Text
                        size="md"
                        color={isCurrent ? 'onPrimarySoft' : 'text'}
                        numberOfLines={1}
                        style={styles.flexShrink}
                    >
                        {title}
                    </Text>
                    <Tag label={item.platform} />
                </Box>
            }
            subtitle={
                <Box row align="center" gap="xs">
                    <Text
                        size="xs"
                        color="primary"
                        numberOfLines={1}
                        style={styles.flexShrink}
                    >
                        {reasonText}
                    </Text>
                    <Icon name="audio-lines" size="xs" color="primary" />
                    <Text
                        size="xs"
                        color="textSecondary"
                        numberOfLines={1}
                        style={styles.flexShrink}
                    >
                        {subtitle}
                    </Text>
                </Box>
            }
            trailing={
                onMore ? (
                    <IconButton
                        icon="ellipsis-vertical"
                        edgeAlign="end"
                        accessibilityLabel={t('musicRow.a11y.more', { title })}
                        onPress={() => onMore(rec)}
                    />
                ) : undefined
            }
            accessibilityLabel={[title, subtitle, reasonText, item.platform]
                .filter(Boolean)
                .join('，')}
            onPress={() => {
                if (onPress) {
                    onPress();
                } else {
                    player.play(item).catch(() => {});
                }
            }}
        />
    );
}

const styles = StyleSheet.create({
    flexShrink: {
        flexShrink: 1,
    },
});
