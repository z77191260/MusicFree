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
    key: HomeTemplate;
    labelKey: PlainKey;
    descKey: PlainKey;
}

const TEMPLATE_OPTIONS: readonly TemplateOption[] = [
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
];

/**
 * 主页模板选择：三选一的单选列表，点选即写全局配置
 * 当前主题单独绑定了模板时给出提示——此时全局设置暂不生效，避免用户以为点了没反应
 */
export function HomeTemplateSection() {
    const t = useT();
    const activePack = useAtomValue(activePackAtom);
    const current = useConfig('appearance.homeTemplate') ?? 'classic';
    const overridden = activePack.homeTemplate !== null;
    return (
        <View>
            {TEMPLATE_OPTIONS.map(option => {
                const selected = option.key === current;
                const label = t(option.labelKey);
                return (
                    <ListItem
                        key={option.key}
                        title={<Text>{label}</Text>}
                        subtitle={
                            <Text size="sm" color="textSecondary">
                                {t(option.descKey)}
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
                            config.set('appearance.homeTemplate', option.key)
                        }
                        accessibilityLabel={`${label} ${t(option.descKey)}`}
                    />
                );
            })}
            {overridden ? (
                <Text size="sm" color="textSecondary" style={styles.hint}>
                    {t('appearance.homeTemplate.overriddenByTheme')}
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
