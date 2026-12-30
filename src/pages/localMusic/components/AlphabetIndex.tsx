/**
 * A-Z 快速索引：竖排首字母（A–Z 与 #），点按跳到对应首项
 * 覆盖在列表右侧，自身不拦截横向滑动（容器 box-none，只有字母块可点）
 */
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

export interface AlphabetEntry {
    letter: string;
    /** 该首字母第一项在列表中的下标 */
    index: number;
}

interface AlphabetIndexProps {
    entries: readonly AlphabetEntry[];
    onPick: (index: number) => void;
}

export function AlphabetIndex({ entries, onPick }: AlphabetIndexProps) {
    const t = useT();
    const colors = useColors();
    return (
        <View
            style={styles.root}
            pointerEvents="box-none"
            accessibilityLabel={t('localMusic.alphabet.a11y')}
        >
            <View
                style={[
                    styles.rail,
                    { backgroundColor: colors.surfaceVariant },
                ]}
            >
                {entries.map(entry => (
                    <Pressable
                        key={entry.letter}
                        onPress={() => onPick(entry.index)}
                        accessibilityRole="button"
                        accessibilityLabel={entry.letter}
                        hitSlop={{ top: 2, bottom: 2, left: space.sm, right: 2 }}
                        style={styles.cell}
                    >
                        <Text size="xs" weight="bold" color="textSecondary">
                            {entry.letter}
                        </Text>
                    </Pressable>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        position: 'absolute',
        right: 2,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
    },
    rail: {
        borderRadius: radius.full,
        paddingVertical: space.xs,
        paddingHorizontal: 2,
        alignItems: 'center',
    },
    cell: {
        minWidth: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
