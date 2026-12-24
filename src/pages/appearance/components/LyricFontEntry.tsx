import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';

import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import {
    SYSTEM_FONT_ID,
    lyricFontDisplayName,
    useLyricFontState,
} from '@/core/lyricFont';
import { useT } from '@/i18n';

/** 外观与主题页的「歌词字体」入口行：显示当前使用的字体名，点开字体列表页 */
export function LyricFontEntry() {
    const t = useT();
    const navigation = useNavigation();
    const state = useLyricFontState();
    const currentName = useMemo(() => {
        if (state.activeId === SYSTEM_FONT_ID) {
            return t('lyricFont.systemDefault');
        }
        return (
            lyricFontDisplayName(state.activeId, state) ??
            t('lyricFont.systemDefault')
        );
    }, [state, t]);
    return (
        <ListItem
            title={<Text>{t('lyricFont.title')}</Text>}
            subtitle={<Text size="sm" color="textSecondary">{currentName}</Text>}
            trailing={
                <Icon name="chevron-right" size="sm" color="textSecondary" />
            }
            trailingInline
            onPress={() => navigation.navigate('LyricFont')}
            accessibilityLabel={`${t('lyricFont.title')} ${currentName}`}
        />
    );
}
