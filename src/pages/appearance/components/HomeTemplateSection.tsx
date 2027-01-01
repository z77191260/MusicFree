import { useAtomValue } from 'jotai';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import { activePackAtom, space } from '@/design';
import { useT } from '@/i18n';

import type { PlainKey } from '@/i18n';
import type { HomeTemplate } from '@/types';

interface TemplateOption {
    /** null = 跟随当前主题自带的模板 */
    key: HomeTemplate | null;
    labelKey: PlainKey;
    descKey: PlainKey;
}

const TEMPLATE_LABEL: Record<HomeTemplate, PlainKey> = {
    classic: 'appearance.homeTemplate.classic',
    compact: 'appearance.homeTemplate.compact',
    discover: 'appearance.homeTemplate.discover',
    custom: 'appearance.homeTemplate.custom',
};

const TEMPLATE_OPTIONS: readonly TemplateOption[] = [
    {
        key: null,
        labelKey: 'appearance.homeTemplate.followTheme',
        descKey: 'appearance.homeTemplate.followThemeDesc',
    },
    {
        key: 'classic',
        labelKey: 'appearance.homeTemplate.classic',
        descKey: 'appearance.homeTemplate.classicDesc',
    },
    {
        key: 'compact',
        labelKey: 'appearance.homeTemplate.compact',
        descKey: 'appearance.homeTemplate.compactDesc',
    },
    {
        key: 'discover',
        labelKey: 'appearance.homeTemplate.discover',
        descKey: 'appearance.homeTemplate.discoverDesc',
    },
    {
        key: 'custom',
        labelKey: 'appearance.homeTemplate.custom',
        descKey: 'appearance.homeTemplate.customDesc',
    },
];

/**
 * 主页模板选择：点选即写全局配置并立即生效（优先于当前主题自带的模板绑定）
 * 「跟随当前主题」把全局选择清空，回落到主题自带模板
 */
export function HomeTemplateSection() {
    const t = useT();
    const activePack = useAtomValue(activePackAtom);
    // 空串 = 没有手动指定，跟随当前主题
    const globalTemplate = useConfig('appearance.homeTemplate') ?? '';
    const themeTemplate = activePack.homeTemplate ?? 'classic';
    const followDesc = t('appearance.homeTemplate.followThemeDesc', {
        template: t(TEMPLATE_LABEL[themeTemplate]),
    });
    return (
        <View>
            {TEMPLATE_OPTIONS.map(option => {
                const selected =
                    option.key === null
                        ? globalTemplate === ''
                        : globalTemplate === option.key;
                const label = t(option.labelKey);
                const desc = option.key === null ? followDesc : t(option.descKey);
                return (
                    <ListItem
                        key={option.key ?? 'follow'}
                        title={<Text>{label}</Text>}
                        subtitle={
                            <Text size="sm" color="textSecondary">
                                {desc}
                            </Text>
                        }
                        trailing={
                            selected ? (
                                <Icon name="check" size="sm" color="primary" />
                            ) : undefined
                        }
                        trailingInline
                        selected={selected}
                        onPress={() =>
                            config.set(
                                'appearance.homeTemplate',
                                option.key ?? undefined,
                            )
                        }
                        accessibilityLabel={`${label} ${desc}`}
                    />
                );
            })}
            {globalTemplate === '' ? (
                <Text size="sm" color="textSecondary" style={styles.hint}>
                    {t('appearance.homeTemplate.followHint')}
                </Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    hint: {
        paddingHorizontal: space.xl,
        paddingTop: space.sm,
    },
});
