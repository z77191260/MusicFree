/**
 * 标签编辑页的封面编辑块：当前 / 新选封面预览 + 更换 / 移除
 * 只负责展示与回调，选图与写入由页面处理（写入走 writeTags 的 cover 补丁）
 */
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Image } from '@/components/ui/Image';
import { Text } from '@/components/ui/Text';
import { borderWidth, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

interface CoverEditorProps {
    /** 预览 uri；null = 当前无封面 / 已标记移除 */
    preview: string | null;
    disabled?: boolean;
    onPick: () => void;
    onRemove: () => void;
    /** 在线按专辑 / 艺术家获取封面；缺省不显示按钮 */
    onFetchOnline?: () => void;
    fetching?: boolean;
}

function CoverEditor({
    preview,
    disabled = false,
    onPick,
    onRemove,
    onFetchOnline,
    fetching = false,
}: CoverEditorProps) {
    const t = useT();
    const colors = useColors();
    return (
        <View style={styles.root}>
            <View
                style={[
                    styles.preview,
                    { borderColor: colors.border, backgroundColor: colors.surfaceVariant },
                ]}
            >
                {preview ? (
                    <Image
                        source={preview}
                        style={styles.image}
                        accessibilityLabel={t('tagEditor.cover')}
                    />
                ) : (
                    <Icon name="image" size="xl" color="textSecondary" />
                )}
            </View>
            <View style={styles.actions}>
                <Text size="sm" weight="bold">
                    {t('tagEditor.cover')}
                </Text>
                <Text size="xs" color="textSecondary">
                    {t('tagEditor.coverHint')}
                </Text>
                <View style={styles.buttons}>
                    <Button
                        size="sm"
                        variant="soft"
                        onPress={onPick}
                        disabled={disabled}
                    >
                        {t('tagEditor.replaceCover')}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        tone="danger"
                        onPress={onRemove}
                        disabled={disabled || preview === null}
                    >
                        {t('tagEditor.removeCover')}
                    </Button>
                </View>
                {onFetchOnline ? (
                    <View style={styles.buttons}>
                        <Button
                            size="sm"
                            variant="ghost"
                            onPress={onFetchOnline}
                            loading={fetching}
                            disabled={disabled || fetching}
                        >
                            {t('tagEditor.fetchCover')}
                        </Button>
                    </View>
                ) : null}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'center',
    },
    preview: {
        width: 88,
        height: 88,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    image: {
        width: '100%',
        height: '100%',
    },
    actions: {
        flex: 1,
        gap: space.xs,
    },
    buttons: {
        flexDirection: 'row',
        gap: space.sm,
        marginTop: space.xs,
    },
});

export { CoverEditor };
