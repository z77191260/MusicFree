import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { recommend, type RecommendSnapshot } from '@/core/recommend';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

/** 与「最近播放」通栏卡同高，保证首页 header 高度恒定 */
const CARD_HEIGHT = 72;
const ICON_WELL = 40;

/** 「猜你喜欢」入口：本地算法推荐，副题展示已生成条数或冷启动提示 */
export function GuessYouLikeEntryCard() {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const [snapshot, setSnapshot] = useState<RecommendSnapshot | null>(() =>
        recommend?.getSnapshot() ?? null,
    );

    useEffect(() => {
        setSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setSnapshot(recommend.getSnapshot()));
    }, []);

    const subtitle = snapshot?.items.length
        ? t('media.songCount', { count: snapshot.items.length })
        : t('recommendForYou.entryEmpty');

    return (
        <Pressable
            onPress={() => navigation.navigate('RecommendForYou')}
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.openRecommendForYou')}
            accessibilityValue={{ text: subtitle }}
            style={({ pressed }) => [
                styles.card,
                {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <View
                style={[
                    styles.iconWell,
                    { backgroundColor: colors.primarySoft },
                ]}
            >
                <Icon name="disc-3" size="md" color="onPrimarySoft" />
            </View>
            <View style={styles.text}>
                <Text size="md" weight="medium" numberOfLines={1}>
                    {t('recommendForYou.title')}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {subtitle} · {t('recommendForYou.entrySubtitle')}
                </Text>
            </View>
            <Icon name="chevron-right" size="sm" color="textSecondary" />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        height: CARD_HEIGHT,
        paddingLeft: space.sm,
        paddingRight: space.md,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    iconWell: {
        width: ICON_WELL,
        height: ICON_WELL,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    text: {
        flex: 1,
        minWidth: 0,
        gap: space.xs,
    },
});
