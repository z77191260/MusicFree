/**
 * 星级评分面板：点星打分（再点同一颗清除），供单曲「更多」面板与正在播放页打开
 */
import { Pressable, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { PanelRow } from '@/components/ui/PanelRow';
import { Text } from '@/components/ui/Text';
import { setRating, useRating } from '@/core/ratings';
import { space } from '@/design';
import { useT } from '@/i18n';

import type { OverlayProps } from '@/components/overlay';
import type { MusicItem } from '@/types';

export interface RatingPanelInput {
    item: MusicItem;
}

function RatingPanelView({
    payload,
    close,
}: OverlayProps<RatingPanelInput, void>) {
    const t = useT();
    const { item } = payload;
    const rating = useRating(item);
    return (
        <View style={styles.root}>
            <Text size="xl" weight="bold" lineHeight="tight">
                {t('ratingsPanel.title')}
            </Text>
            <Text
                size="sm"
                color="textSecondary"
                numberOfLines={1}
                style={styles.sub}
            >
                {item.title}
                {item.artist ? ` - ${item.artist}` : ''}
            </Text>
            <View style={styles.stars}>
                {[1, 2, 3, 4, 5].map(value => (
                    <Pressable
                        key={value}
                        accessibilityRole="button"
                        accessibilityLabel={`${value}`}
                        hitSlop={8}
                        onPress={() =>
                            setRating(item, value === rating ? 0 : value)
                        }
                        style={styles.star}
                    >
                        <Text
                            size="3xl"
                            color={value <= rating ? 'primary' : 'textDisabled'}
                        >
                            {value <= rating ? '★' : '☆'}
                        </Text>
                    </Pressable>
                ))}
            </View>
            <Text size="xs" color="textSecondary" style={styles.hint}>
                {t('ratingsPanel.hint')}
            </Text>
            {rating > 0 ? (
                <PanelRow
                    icon="star"
                    label={t('ratingsPanel.clear')}
                    onPress={() => {
                        setRating(item, 0);
                        close();
                    }}
                    separatorBefore
                />
            ) : null}
        </View>
    );
}

export const showRatingPanel = definePanel(RatingPanelView);

const styles = StyleSheet.create({
    root: {
        paddingHorizontal: space.lg,
        paddingBottom: space.lg,
        gap: space.sm,
    },
    sub: {
        marginBottom: space.xs,
    },
    stars: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: space.sm,
    },
    star: {
        paddingHorizontal: space.xs,
    },
    hint: {
        marginBottom: space.xs,
    },
});
