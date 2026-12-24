import { ScrollView, StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { Section } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { layout, space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { showThirdPartyLicensesPanel } from '@/widgets/overlays/ThirdPartyLicensesPanel';

import { AppIdentity } from './components/AppIdentity';

/**
 * 关于页：只保留产品身份（图标、名称、版本）与开源许可入口
 * 不展示作者社交渠道、报障入口、更新检查等与使用无关的信息
 */
export default function AboutScreen() {
    const t = useT();
    const back = useBackAction();
    // 平板：整页是一次线性阅读，限阅读宽（手机 undefined，样式原样）
    const column = useContentColumn('reading');
    const detailIcon = (
        <Icon name="chevron-right" size="md" color="textDisabled" />
    );

    return (
        <Screen edges={['bottom']}>
            <AppBar
                title={t('common.about')}
                leading={back}
                contentWidth="reading"
            />
            <PaperPane width="reading">
                <ScrollView
                    contentContainerStyle={
                        column ? [styles.content, column] : styles.content
                    }
                >
                    <AppIdentity />

                    <Section title={t('about.section.terms')}>
                        <ListItem
                            title={<Text>{t('about.thirdPartyLicenses')}</Text>}
                            trailing={detailIcon}
                            trailingInline
                            dense
                            onPress={() => {
                                showThirdPartyLicensesPanel().catch(() => {});
                            }}
                            accessibilityHint={t('about.a11y.detailHint')}
                        />
                    </Section>
                </ScrollView>
            </PaperPane>
        </Screen>
    );
}

const styles = StyleSheet.create({
    // 宽屏限宽居中：整页是一次线性阅读，行宽再长只会让眼睛来回扫
    content: {
        gap: space.lg,
        paddingBottom: space['3xl'],
        width: '100%',
        maxWidth: layout.listContentMaxWidth,
        alignSelf: 'center',
    },
});
