/**
 * 标签编辑页：编辑本地 / 已下载音频文件的标签（标题、艺术家、专辑、专辑艺术家、流派、年份、内嵌歌词）
 * 单文件预填现有值；批量（传入多个曲目）时留空字段保持不变；保存后清 ReplayGain 缓存
 */
import {
    useNavigation,
    useRoute,
    type RouteProp,
} from '@react-navigation/native';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Input } from '@/components/ui/Input';
import { Loading } from '@/components/ui/Loading';
import { Text } from '@/components/ui/Text';
import { updateLocalFileTags } from '@/core/localMusic';
import { parseFilenameTags } from '@/core/localMusic/filenameTags';
import { mediaMeta } from '@/core/mediaMeta';
import { invalidateReplayGainCache } from '@/core/player/outputGain';
import { radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import {
    AudioTagStatus,
    invalidateCover,
    readTags,
    resolveCover,
    TagError,
    writeTags,
} from '@/infra/audioTags';
import { fetchAlbumCover } from '@/infra/coverLookup';
import { claim } from '@/infra/stash';
import { isLocalPlatform, mediaKey, uriToLocalPath } from '@/utils/media';

import { CoverEditor } from './components/CoverEditor';
import { useCoverEdit } from './hooks/useCoverEdit';

import type { AudioTagSnapshot } from '@/infra/audioTags';
import type { MusicItem } from '@/types';

/** 标签编辑页路由参数：仅 stash 取件号（目标曲目 / 曲目列表） */
export interface TagEditorParams {
    ticket: string;
}

type FieldKey =
    | 'TITLE'
    | 'ARTIST'
    | 'ALBUM'
    | 'ALBUMARTIST'
    | 'GENRE'
    | 'DATE'
    | 'LYRICS';

interface FormState {
    title: string;
    artist: string;
    album: string;
    albumArtist: string;
    genre: string;
    year: string;
    lyrics: string;
}

const EMPTY_FORM: FormState = {
    title: '',
    artist: '',
    album: '',
    albumArtist: '',
    genre: '',
    year: '',
    lyrics: '',
};

const FIELD_TO_TAG: Record<keyof FormState, FieldKey> = {
    title: 'TITLE',
    artist: 'ARTIST',
    album: 'ALBUM',
    albumArtist: 'ALBUMARTIST',
    genre: 'GENRE',
    year: 'DATE',
    lyrics: 'LYRICS',
};

function locationOf(item: MusicItem): string | null {
    if (isLocalPlatform(item.platform) && item.url) {
        return item.url;
    }
    const local = mediaMeta.getLocalFiles({
        platform: item.platform,
        id: item.id,
    })[0];
    return local?.path ?? null;
}

function snapshotToForm(snapshot: AudioTagSnapshot): FormState {
    const text = (key: FieldKey): string => {
        const values = snapshot.fields[key];
        if (!values || values.length === 0) {
            return '';
        }
        return values.join(key === 'LYRICS' ? '\n' : '; ');
    };
    return {
        title: text('TITLE'),
        artist: text('ARTIST'),
        album: text('ALBUM'),
        albumArtist: text('ALBUMARTIST'),
        genre: text('GENRE'),
        year: text('DATE'),
        lyrics: text('LYRICS'),
    };
}

function errorTextKey(error: unknown): 'tagEditor.permission' | 'tagEditor.notWritable' | 'tagEditor.saveFailed' {
    if (error instanceof TagError) {
        if (error.status === AudioTagStatus.Permission) {
            return 'tagEditor.permission';
        }
        if (
            error.status === AudioTagStatus.NotWritable ||
            error.status === AudioTagStatus.Unsupported
        ) {
            return 'tagEditor.notWritable';
        }
    }
    return 'tagEditor.saveFailed';
}

export default function TagEditorScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const navigation = useNavigation();
    const column = useContentColumn('reading');
    const { ticket } =
        useRoute<RouteProp<{ TagEditor: TagEditorParams }, 'TagEditor'>>()
            .params;

    const [claimed, setClaimed] = useState<{
        ticket: string;
        items: MusicItem[];
    }>();
    useEffect(() => {
        const raw = claim<MusicItem | MusicItem[]>(ticket);
        const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
        setClaimed({ ticket, items });
    }, [ticket]);
    const items = useMemo(
        () => (claimed?.ticket === ticket ? claimed.items : []),
        [claimed, ticket],
    );
    const isBatch = items.length > 1;

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<
        'noFile' | 'loadFailed' | null
    >(null);
    const [original, setOriginal] = useState<FormState>(EMPTY_FORM);
    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    // 封面编辑（仅单曲）：预览 / 待写入补丁由 hook 管理
    const cover = useCoverEdit();
    const showCoverExisting = cover.showExisting;
    const [fetchingCover, setFetchingCover] = useState(false);

    useEffect(() => {
        if (!claimed || claimed.ticket !== ticket) {
            return;
        }
        if (items.length === 0) {
            setLoading(false);
            setLoadError('noFile');
            return;
        }
        if (items.length > 1) {
            // 批量：不预填单曲值，留空字段不修改
            setOriginal(EMPTY_FORM);
            setForm(EMPTY_FORM);
            setLoading(false);
            setLoadError(null);
            return;
        }
        let alive = true;
        setLoading(true);
        setLoadError(null);
        const first = items[0];
        if (!first) {
            setLoading(false);
            setLoadError('noFile');
            return;
        }
        const location = locationOf(first);
        if (!location) {
            setLoading(false);
            setLoadError('noFile');
            return;
        }
        (async () => {
            try {
                const snapshot = await readTags(location);
                if (!alive) {
                    return;
                }
                const next = snapshotToForm(snapshot);
                setOriginal(next);
                setForm(next);
                // 现有封面（内嵌优先，其次同目录文件夹封面）；失败按无封面展示
                resolveCover(
                    mediaKey(first),
                    location,
                    snapshot.hasCoverArt,
                )
                    .then(uri => {
                        if (alive) {
                            showCoverExisting(uri);
                        }
                    })
                    .catch(() => {
                        // 读封面失败不影响标签编辑
                    });
            } catch {
                if (alive) {
                    setLoadError('loadFailed');
                }
            } finally {
                if (alive) {
                    setLoading(false);
                }
            }
        })();
        return () => {
            alive = false;
        };
    }, [claimed, items, ticket, showCoverExisting]);

    const setField = (key: keyof FormState, value: string) => {
        setForm(prev => ({ ...prev, [key]: value }));
    };

    /** 从文件名推断标题 / 艺术家 / 专辑 / 年份并填入（仅非空字段覆盖） */
    const fillFromFilename = () => {
        const first = items[0];
        if (!first) {
            return;
        }
        const location = locationOf(first);
        const parsed = parseFilenameTags(location ?? first.title ?? '');
        const hasAny = Boolean(
            parsed.title || parsed.artist || parsed.album || parsed.year,
        );
        if (!hasAny) {
            showToast(t('tagEditor.fromFilenameEmpty'), { type: 'info' });
            return;
        }
        setForm(prev => ({
            ...prev,
            title: parsed.title ?? prev.title,
            artist: parsed.artist ?? prev.artist,
            album: parsed.album ?? prev.album,
            year: parsed.year ?? prev.year,
        }));
        showToast(t('tagEditor.fromFilenameApplied'));
    };

    const fetchOnlineCover = async () => {
        if (fetchingCover) {
            return;
        }
        setFetchingCover(true);
        try {
            const path = await fetchAlbumCover(form.artist, form.album);
            if (path) {
                cover.applyLocal(path);
            } else {
                showToast(t('tagEditor.coverNotFound'), { type: 'info' });
            }
        } catch {
            showToast(t('tagEditor.coverNotFound'), { type: 'info' });
        } finally {
            setFetchingCover(false);
        }
    };

    const hasChanges = useMemo(() => {
        if (isBatch) {
            return Object.values(form).some(value => value.trim() !== '');
        }
        if (cover.hasChange) {
            return true;
        }
        return (Object.keys(FIELD_TO_TAG) as (keyof FormState)[]).some(
            key => form[key] !== original[key],
        );
    }, [form, original, isBatch, cover.hasChange]);

    const save = async () => {
        if (saving || items.length === 0 || !hasChanges) {
            if (!hasChanges) {
                showToast(t('tagEditor.noChange'));
            }
            return;
        }
        const setFields: Record<string, string[]> = {};
        const removeFields: string[] = [];
        const coverPatch = isBatch ? undefined : cover.patch;
        const keys = Object.keys(FIELD_TO_TAG) as (keyof FormState)[];
        for (const key of keys) {
            const tag = FIELD_TO_TAG[key];
            const value = form[key].trim();
            if (isBatch) {
                if (value !== '') {
                    setFields[tag] = [value];
                }
                continue;
            }
            if (form[key] === original[key]) {
                continue;
            }
            if (value === '') {
                removeFields.push(tag);
            } else {
                setFields[tag] = [value];
            }
        }
        if (
            Object.keys(setFields).length === 0 &&
            removeFields.length === 0 &&
            !coverPatch
        ) {
            showToast(t('tagEditor.noChange'));
            return;
        }
        setSaving(true);
        setProgress({ done: 0, total: items.length });
        let done = 0;
        let rejected = false;
        let failed = 0;
        let lastError: unknown = null;
        for (const item of items) {
            const location = locationOf(item);
            if (!location) {
                failed += 1;
                continue;
            }
            try {
                const result = await writeTags(location, {
                    setFields,
                    removeFields,
                    ...(coverPatch ? { cover: coverPatch } : {}),
                });
                if (result.fieldsRejected) {
                    rejected = true;
                }
                if (coverPatch) {
                    await invalidateCover(mediaKey(item));
                }
                invalidateReplayGainCache(mediaKey(item));
                // 同步本地库条目，列表 / 搜索里立刻看到新标签
                const path = uriToLocalPath(location);
                const trim = (value: string): string | undefined => {
                    const text = value.trim();
                    return text === '' ? undefined : text;
                };
                updateLocalFileTags(path, {
                    title: trim(form.title),
                    artist: trim(form.artist),
                    album: trim(form.album),
                    albumArtist: trim(form.albumArtist),
                    ...(cover.action === 'remove'
                        ? { hasCoverArt: false }
                        : cover.action === 'replace'
                        ? { hasCoverArt: true }
                        : {}),
                });
            } catch (error) {
                failed += 1;
                lastError = error;
            }
            done += 1;
            setProgress({ done, total: items.length });
        }
        setSaving(false);
        if (failed === items.length) {
            showToast(t(lastError ? errorTextKey(lastError) : 'tagEditor.saveFailed'), {
                type: 'error',
            });
            return;
        }
        if (rejected) {
            showToast(t('tagEditor.savedFieldsRejected'), { type: 'info' });
        } else if (failed > 0) {
            showToast(t('tagEditor.savedPartial', { done: items.length - failed }), {
                type: 'info',
            });
        } else {
            showToast(t('tagEditor.saved'));
        }
        navigation.goBack();
    };

    const header = (
        <AppBar
            title={
                isBatch
                    ? t('tagEditor.batchTitle')
                    : t('tagEditor.title')
            }
            leading={back}
            contentWidth="reading"
        />
    );

    if (!claimed) {
        return (
            <Screen edges={['bottom']}>
                {header}
                <Loading variant="fullscreen" />
            </Screen>
        );
    }
    if (loading) {
        return (
            <Screen edges={['bottom']}>
                {header}
                <Loading variant="fullscreen" />
            </Screen>
        );
    }
    if (loadError) {
        return (
            <Screen edges={['bottom']}>
                {header}
                <PaperPane width="reading">
                    <ContentUnavailable
                        icon="triangle-alert"
                        title={
                            loadError === 'noFile'
                                ? t('tagEditor.noFile')
                                : t('tagEditor.loadFailed')
                        }
                        style={styles.empty}
                    />
                </PaperPane>
            </Screen>
        );
    }

    const fieldRows: { key: keyof FormState; label: string }[] = [
        { key: 'title', label: t('tagEditor.titleField') },
        { key: 'artist', label: t('tagEditor.artistField') },
        { key: 'album', label: t('tagEditor.albumField') },
        { key: 'albumArtist', label: t('tagEditor.albumArtistField') },
        { key: 'genre', label: t('tagEditor.genreField') },
        { key: 'year', label: t('tagEditor.yearField') },
    ];

    return (
        <Screen edges={['bottom']}>
            {header}
            <PaperPane width="reading">
                <ScrollView
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={
                        column ? [styles.content, column] : styles.content
                    }
                >
                    {isBatch ? (
                        <View
                            style={[
                                styles.banner,
                                { backgroundColor: colors.surfaceVariant },
                            ]}
                        >
                            <Text size="sm" color="textSecondary">
                                {t('tagEditor.batchCount', {
                                    count: items.length,
                                })}
                            </Text>
                            <Text size="sm" color="textSecondary">
                                {t('tagEditor.leaveEmptyBatchHint')}
                            </Text>
                        </View>
                    ) : null}
                    {!isBatch ? (
                        <View style={styles.coverRow}>
                            <CoverEditor
                                preview={cover.preview}
                                disabled={saving}
                                onPick={() => {
                                    cover.pick().catch(() => {});
                                }}
                                onRemove={cover.remove}
                                fetching={fetchingCover}
                                onFetchOnline={() => {
                                    fetchOnlineCover().catch(() => {});
                                }}
                            />
                        </View>
                    ) : null}
                    {fieldRows.map(row => (
                        <View
                            key={row.key}
                            style={styles.field}
                        >
                            <Text
                                size="sm"
                                color="textSecondary"
                                style={styles.label}
                            >
                                {row.label}
                            </Text>
                            <Input
                                value={form[row.key]}
                                onChangeText={text => setField(row.key, text)}
                                disabled={saving}
                            />
                        </View>
                    ))}
                    <View style={styles.field}>
                        <Text
                            size="sm"
                            color="textSecondary"
                            style={styles.label}
                        >
                            {t('tagEditor.lyricsField')}
                        </Text>
                        <Input
                            value={form.lyrics}
                            onChangeText={text => setField('lyrics', text)}
                            multiline
                            minRows={4}
                            maxRows={10}
                            disabled={saving}
                        />
                    </View>
                    <View style={styles.footer}>
                        {!isBatch ? (
                            <Button
                                variant="outline"
                                onPress={fillFromFilename}
                                disabled={saving}
                            >
                                {t('tagEditor.fromFilename')}
                            </Button>
                        ) : null}
                        <Button
                            onPress={() => void save()}
                            disabled={saving || !hasChanges}
                            loading={saving}
                        >
                            {saving
                                ? t('tagEditor.savingProgress', {
                                      done: progress.done,
                                      total: progress.total,
                                  })
                                : t('tagEditor.save')}
                        </Button>
                    </View>
                </ScrollView>
            </PaperPane>
        </Screen>
    );
}

const styles = StyleSheet.create({
    content: {
        padding: space.lg,
        gap: space.md,
    },
    empty: {
        flex: 1,
    },
    field: {
        gap: space.xs,
    },
    label: {
        marginLeft: space.xs,
    },
    banner: {
        padding: space.md,
        borderRadius: radius.md,
        gap: space.xs,
    },
    coverRow: {
        marginBottom: space.lg,
    },
    footer: {
        marginTop: space.sm,
        paddingTop: space.md,
    },
});
