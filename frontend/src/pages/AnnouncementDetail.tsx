import { DefaultButton, MessageBar, MessageBarType, Separator, Stack, Text } from '@fluentui/react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import LoadingSpinner from '../components/LoadingSpinner';
import MarkdownContent from '../components/MarkdownContent';
import * as announcementService from '../services/announcementService';
import { getErrorMessage } from '../services/api';
import { ANNOUNCEMENT_TYPE_LABEL } from '../utils/constants';
import { formatDateTime } from '../utils/format';
import type { Announcement } from '../types';

/**
 * 公告详情页（2026-09-24 新增）
 *
 * 为什么单独做成一个路由：用户要求「点进去看详情时不要遮住左侧导航和顶栏，尽量铺满，还要能返回」。
 * 独立路由 `/announcements/:id` 渲染在 Layout 的内容区里 ——
 * 左侧菜单、顶栏、通知铃铛都还在，内容区尽量铺满，左上角一个「返回公告列表」。
 * 通知弹窗 / 首页最新公告 / 公告列表点进来，走的都是这个页面。
 */
const AnnouncementDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [item, setItem] = useState<Announcement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItem(await announcementService.fetchAnnouncement(Number(id)));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Stack
      tokens={{ childrenGap: 12 }}
      styles={{ root: { width: '100%', maxWidth: 1040, margin: '0 auto', paddingBottom: 48 } }}
    >
      <DefaultButton
        text="返回公告列表"
        iconProps={{ iconName: 'Back' }}
        onClick={() => navigate('/announcements')}
        styles={{ root: { alignSelf: 'flex-start' } }}
      />

      {loading && <LoadingSpinner label="正在加载公告…" />}

      {error && !loading && (
        <MessageBar messageBarType={MessageBarType.error} isMultiline>
          打不开这条公告：{error}
        </MessageBar>
      )}

      {item && !loading && (
        <Stack
          tokens={{ childrenGap: 10 }}
          styles={{
            root: {
              background: '#ffffff',
              border: '1px solid #edebe9',
              borderRadius: 6,
              padding: '18px 22px',
            },
          }}
        >
          <Text variant="xxLarge" styles={{ root: { fontWeight: 600, lineHeight: '36px' } }}>
            {item.title}
          </Text>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            [{ANNOUNCEMENT_TYPE_LABEL[item.type]}] {item.author?.name ?? '系统'} · {formatDateTime(item.createdAt)}
          </Text>
          <Separator />
          <MarkdownContent content={item.content} />
        </Stack>
      )}
    </Stack>
  );
};

export default AnnouncementDetail;
