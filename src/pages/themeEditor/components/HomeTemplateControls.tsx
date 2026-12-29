import { View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { theme } from '@/core/theme';
import { useT } from '@/i18n';

import type { ThemePack } from '@/core/theme';
import type { PlainKey } from '@/i18n';
import type { HomeTemplate } from '@/types';

interface TemplateOption {
    value: HomeTemplate | null;
    labelKey: PlainKey;
    descKey: PlainKey;
}

const OPTIONS: readonly TemplateOption[] = [
    {
        value: null,
        labelKey: 'themeEditor.home.followGlobal',
        descKey: 'themeEditor.home.followGlobalDesc',
    },
    {
        value: 'classic',
        labelKey: 'appearance.homeTemplate.classic',
        descKey: 'appearance.homeTemplate.classicDesc',
    },
    {
        value: 'compact',
        labelKey: 'appearance.homeTemplate.compact',
        descKey: 'appearance.homeTemplate.compactDesc',
    },
    {
        value: 'discover',
        labelKey: 'appearance.homeTemplate.discover',
        descKey: 'appearance.homeTemplate.discoverDesc',
    },
];

/** 主题编辑器的「主页」页签：给这套主题单独绑定 / 解除绑定首页模板 */
export function HomeTemplateControls({ pack }: { pack: ThemePack }) {
    const t = useT();
    return (
        <View>
            {OPTIONS.map(option => {
                const selected = pack.homeTemplate === option.value;
                const label = t(option.labelKey);
                return (
                    <ListItem
                        key={option.value ?? 'global'}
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
                            theme.setPackHomeTemplate(pack.id, option.value)
                        }
                        accessibilityLabel={`${label} ${t(option.descKey)}`}
                    />
                );
            })}
        </View>
    );
}
