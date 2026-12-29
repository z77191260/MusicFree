import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { borderWidth, opacity, radius, space, useColors } from '@/design';

import { useHomeEntryItems } from './HomeEntries';

/** 紧凑模板的类型入口：全部类型入口并排一行，图标在上、标签在下 */
export function CompactEntryTiles() {
    const items = useHomeEntryItems();
    const colors = useColors();
    return (
        <View style={styles.row}>
            {items.map(item => (
                <Pressable
                    key={item.key}
                    onPress={item.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={item.a11yLabel}
                    style={({ pressed }) => [
                        styles.tile,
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
                        <Icon
                            name={item.icon}
                            size="md"
                            color="onPrimarySoft"
                        />
                    </View>
                    <Text
                        size="xs"
                        weight="medium"
                        numberOfLines={1}
                        style={styles.label}
                    >
                        {item.label}
                    </Text>
                </Pressable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        gap: space.sm,
    },
    tile: {
        flex: 1,
        alignItems: 'center',
        gap: space.xs,
        paddingVertical: space.sm,
        paddingHorizontal: space.xs,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    iconWell: {
        width: 36,
        height: 36,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        textAlign: 'center',
    },
});
