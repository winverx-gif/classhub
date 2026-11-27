import {
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  IColumn,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  Persona,
  PersonaSize,
  PrimaryButton,
  SelectionMode,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as scoreService from '../services/scoreService';
import * as authService from '../services/authService';
import { getErrorMessage } from '../services/api';
import { fileToAvatar } from '../utils/avatar';
import LoadingSpinner from '../components/LoadingSpinner';
import EmailBinding from '../components/EmailBinding';
import ScoreBadge from '../components/ScoreBadge';
import { useAuth } from '../hooks/useAuth';
import { useNotification, useRealtimeVersion } from '../hooks/useNotification';
import { resolveRoles, roleLabels, roleLabel as singleRoleLabel, roleDescription, CAPABILITY_GROUP_ITEMS, UNGROUPED_CAPABILITIES, ALL_CAPABILITIES } from '../utils/permissions';
import { formatDateTime } from '../utils/format';
import type { UserScoreDetail } from '../types';

type ScoreRow = UserScoreDetail['records'][number];

/** 通知类型颜色（与全局通知样式保持一致） */
const NOTIFICATION_COLOR: Record<string, { text: string; color: string }> = {
  important: { text: '重要', color: '#a80000' },
  duty: { text: '值日', color: '#0078d4' },
  homework: { text: '作业', color: '#107c10' },
  score: { text: '积分', color: '#107c10' },
  normal: { text: '通知', color: '#a19f9d' },
};

const Profile = () => {
  const { user, applyToken, refresh: refreshMe } = useAuth();
  const version = useRealtimeVersion();
  const { notifications, unreadCount, markAsRead, markAllAsRead, refresh, pushToast } = useNotification();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<UserScoreDetail | null>(null);

  const [showArchived, setShowArchived] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // 从「默认密码提醒」跳过来（/profile?change=1）：自动打开改密码面板
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('change') !== '1') return;
    setPanelOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('change');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // —— 我的资料：头像 + ID（昵称）——
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [nickname, setNickname] = useState('');
  /**
   * 头像草稿（2026-09-30 深夜）：
   *   undefined = 没动过（显示 user.avatarUrl）
   *   string    = 刚选了新图（data URL，GIF 会保留动画）
   *   null      = 明确点了「移除」
   * 为什么要分「没改」和「移除」：后端约定「请求里不带 avatar = 保持原样」，
   * 而 /auth/me 现在只回头像短地址（不再传 base64），没法用 user.avatar 判断。
   */
  const [avatarDraft, setAvatarDraft] = useState<string | null | undefined>(undefined);
  const [savingProfile, setSavingProfile] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setError(null);
      setDetail(await scoreService.fetchUserScores(user.id));
      await refresh();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user, refresh]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // 登录信息变化时把资料同步到表单
  useEffect(() => {
    setNickname(user?.nickname ?? '');
    setAvatarDraft(undefined);
  }, [user]);

  const handleAvatarFile = async (file: File) => {
    try {
      setError(null);
      setAvatarDraft(await fileToAvatar(file));
      pushToast('头像选好了，点下面「保存资料」才会生效', 'success');
    } catch (err) {
      const text = err instanceof Error ? err.message : '图片处理失败';
      setError(text);
      // 2026-09-30 修：头像在页面上半部分，只在顶部挂一条错误很容易被当成「没反应」→ 再弹一下
      pushToast(text, 'error');
    }
  };

  /** 现在该显示的头像：草稿优先（undefined = 用服务端给的短地址） */
  const avatarShown = avatarDraft === undefined ? user?.avatarUrl ?? null : avatarDraft;

  const saveProfile = async () => {
    setSavingProfile(true);
    setError(null);
    try {
      await authService.updateProfile({ nickname: nickname.trim() || null, avatar: avatarDraft });
      // 重新拉一次 /auth/me：后端现在只回头像短地址，拉完才能看到新头像
      await refreshMe();
      setAvatarDraft(undefined);
      setMessage('资料已保存，下次登录就可以用名字或这个 ID 了');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const rows = useMemo<ScoreRow[]>(
    () => (detail?.records ?? []).filter((r) => (showArchived ? true : !r.archived)),
    [detail, showArchived],
  );

  const columns = useMemo<IColumn[]>(
    () => [
      { key: 'time', name: '时间', minWidth: 140, maxWidth: 160, onRender: (item: ScoreRow) => formatDateTime(item.createdAt) },
      { key: 'subject', name: '科目', minWidth: 60, maxWidth: 80, onRender: (item) => item.subjectLabel },
      { key: 'reason', name: '事由', minWidth: 160, maxWidth: 280, onRender: (item) => item.reason },
      { key: 'operator', name: '操作人', minWidth: 80, maxWidth: 110, onRender: (item) => item.operatorName },
      {
        key: 'value',
        name: '分值',
        minWidth: 70,
        maxWidth: 90,
        onRender: (item: ScoreRow) => <ScoreBadge value={item.value} />,
      },
      {
        key: 'state',
        name: '状态',
        minWidth: 70,
        maxWidth: 90,
        onRender: (item: ScoreRow) => (item.archived ? '已归档' : '本周'),
      },
    ],
    [],
  );

  if (loading) return <LoadingSpinner label="正在加载个人信息…" />;

  const roleLabel = roleLabels(resolveRoles(user));
  const weekTotal = (detail?.records ?? []).filter((r) => !r.archived).reduce((sum, r) => sum + r.value, 0);

  /** 我当前拥有的身份（可能多个：小组长 + 超级管理员…） */
  const myRoles = resolveRoles(user);
  /** 我最终生效的权限（身份默认 + 额外授予 - 被收回） */
  const myCapabilities = user?.permissions ?? [];
  const myCapabilityCount = ALL_CAPABILITIES.filter((key) => myCapabilities.includes(key)).length;

  /** 一行权限：✔ = 我现在能做，✘ = 不能做（占位显示，方便对照） */
  const renderCapabilityRow = (
    key: string,
    text: string,
    description: string,
    indent = false,
  ) => {
    const held = myCapabilities.includes(key);
    return (
      <Stack
        key={key}
        horizontal
        wrap
        verticalAlign="baseline"
        tokens={{ childrenGap: 6 }}
        styles={{ root: { marginLeft: indent ? 20 : 0 } }}
      >
        <Text
          styles={{
            root: { fontWeight: 700, minWidth: 16, color: held ? '#107c10' : '#c8c6c4' },
          }}
        >
          {held ? '✔' : '✘'}
        </Text>
        <Text
          styles={{ root: { fontWeight: held ? 600 : 400, color: held ? '#201f1e' : '#a19f9d' } }}
        >
          {text}
        </Text>
        <Text variant="small" styles={{ root: { color: held ? '#605e5c' : '#c8c6c4' } }}>
          {description}
        </Text>
      </Stack>
    );
  };

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      {user?.usingDefaultPassword && (
        <MessageBar messageBarType={MessageBarType.warning} isMultiline>
          你还在用初始密码（新同学都是 123456，谁都能猜到）。建议马上点下面的「修改密码」，换成只有自己知道的密码。
        </MessageBar>
      )}

      <Stack tokens={{ childrenGap: 16, padding: 20 }} styles={{ root: { background: '#fff', borderRadius: 4 } }}>
        {message && (
          <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setMessage(null)}>
            {message}
          </MessageBar>
        )}
        <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 24 }}>
          <Stack horizontalAlign="center" tokens={{ childrenGap: 8 }}>
            {avatarShown ? (
              <img
                src={avatarShown}
                alt="我的头像"
                style={{ width: 100, height: 100, borderRadius: '50%', objectFit: 'cover', border: '3px solid #eff6fc' }}
              />
            ) : (
              <Persona size={PersonaSize.size100} text={user?.name} hidePersonaDetails />
            )}
            <Stack horizontal tokens={{ childrenGap: 6 }}>
              <DefaultButton
                text="上传头像"
                iconProps={{ iconName: 'Camera' }}
                styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                onClick={() => fileRef.current?.click()}
              />
              {avatarShown && (
                <DefaultButton
                  text="移除"
                  styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                  onClick={() => setAvatarDraft(null)}
                />
              )}
            </Stack>
            <Text variant="small" styles={{ root: { color: '#605e5c', maxWidth: 220, textAlign: 'center' } }}>
              JPG / PNG 会自动裁成方图并压缩；GIF 保留动画，最大 3MB
            </Text>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAvatarFile(file);
                e.target.value = '';
              }}
            />
          </Stack>

          <Stack tokens={{ childrenGap: 6 }} styles={{ root: { flex: 1, minWidth: 280 } }}>
            <Text variant="xLarge" styles={{ root: { fontWeight: 700 } }}>
              {user?.name}
            </Text>
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              {roleLabel} · 学号 {user?.studentId}
              {user?.groupName ? ` · ${user.groupName}` : ''}
            </Text>
            <TextField
              label="我的 ID（昵称）"
              placeholder="例如：小赵 / zhaoming"
              value={nickname}
              onChange={(_e, v) => setNickname(v ?? '')}
              description="设好后，登录时用「姓名」或「这个 ID」都可以；留空则只能用姓名登录"
              styles={{ root: { maxWidth: 360 } }}
            />
          </Stack>

          <Stack horizontal verticalAlign="center" wrap tokens={{ childrenGap: 24 }}>
            <Stack horizontalAlign="center">
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                本周积分
              </Text>
              <ScoreBadge value={weekTotal} size="large" />
            </Stack>
            <Stack horizontalAlign="center">
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                未读通知
              </Text>
              <Text styles={{ root: { fontSize: 20, fontWeight: 700 } }}>{unreadCount}</Text>
            </Stack>
            <Stack tokens={{ childrenGap: 8 }}>
              <PrimaryButton
                text={savingProfile ? '保存中…' : '保存资料'}
                iconProps={{ iconName: 'Save' }}
                disabled={savingProfile}
                onClick={() => void saveProfile()}
              />
              <DefaultButton text="修改密码" iconProps={{ iconName: 'Lock' }} onClick={() => setPanelOpen(true)} />
            </Stack>
          </Stack>
        </Stack>
      </Stack>

      <EmailBinding />

      {/* 我的身份和权限（只读，方便同学搞清自己到底能做什么） */}
      <Stack tokens={{ childrenGap: 10, padding: 16 }} styles={{ root: { background: '#fff', borderRadius: 4 } }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          我的身份和权限
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          身份决定默认权限；班主任还可以给你单独多给一项或收回一项。下面标 ✔ 的就是你现在能做的（
          {myCapabilityCount} / {ALL_CAPABILITIES.length} 项），✘ 是不能做的。改完立即生效，不用重新登录。
        </Text>

        <Separator />

        <Text styles={{ root: { fontWeight: 600 } }}>我的身份（{myRoles.length} 个）</Text>
        {myRoles.map((role) => (
          <Stack key={role} horizontal wrap verticalAlign="baseline" tokens={{ childrenGap: 8 }}>
            <span
              style={{
                background: '#eff6fc',
                color: '#005a9e',
                borderRadius: 12,
                padding: '2px 10px',
                fontSize: 13,
                whiteSpace: 'nowrap',
              }}
            >
              {singleRoleLabel(role)}
            </span>
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              {roleDescription(role)}
            </Text>
          </Stack>
        ))}

        <Separator />

        <Text styles={{ root: { fontWeight: 600 } }}>我的权限（✔ {myCapabilityCount} 项）</Text>
        {UNGROUPED_CAPABILITIES.map((cap) => renderCapabilityRow(cap.key, cap.text, cap.description))}
        {CAPABILITY_GROUP_ITEMS.map((group) => {
          const heldCount = group.items.filter((item) => myCapabilities.includes(item.key)).length;
          return (
            <Stack key={group.key} tokens={{ childrenGap: 2 }}>
              <Stack horizontal wrap verticalAlign="baseline" tokens={{ childrenGap: 8 }}>
                <Text styles={{ root: { fontWeight: 600 } }}>{group.label}</Text>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  已拥有 {heldCount}/{group.items.length} 项
                </Text>
              </Stack>
              {group.items.map((cap) => renderCapabilityRow(cap.key, cap.text, cap.description, true))}
            </Stack>
          );
        })}
      </Stack>

      <Stack horizontal wrap tokens={{ childrenGap: 16 }}>
        <Stack
          tokens={{ childrenGap: 8, padding: 16 }}
          styles={{ root: { flex: 2, minWidth: 320, background: '#fff', borderRadius: 4 } }}
        >
          <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
            个人积分明细
          </Text>
          {detail && detail.bySubject.length > 0 && (
            <Stack horizontal wrap tokens={{ childrenGap: 16 }}>
              {detail.bySubject.map((item) => (
                <Stack key={item.subject} horizontalAlign="center">
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    {item.label}
                  </Text>
                  <ScoreBadge value={item.value} />
                </Stack>
              ))}
            </Stack>
          )}
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 12 }}>
            <DefaultButton
              text={showArchived ? '只看本周' : '显示历史'}
              onClick={() => setShowArchived((v) => !v)}
              styles={{ root: { height: 28 } }}
            />
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              共 {rows.length} 条
            </Text>
          </Stack>
          <DetailsList
            items={rows}
            columns={columns}
            selectionMode={SelectionMode.none}
            layoutMode={DetailsListLayoutMode.justified}
            compact
          />
          {rows.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无积分记录</Text>}
        </Stack>

        <Stack
          tokens={{ childrenGap: 8, padding: 16 }}
          styles={{ root: { flex: 1, minWidth: 280, background: '#fff', borderRadius: 4 } }}
        >
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
            <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
              通知列表
            </Text>
            <DefaultButton
              text="全部已读"
              disabled={unreadCount === 0}
              styles={{ root: { height: 28 } }}
              onClick={() => void markAllAsRead()}
            />
          </Stack>
          {notifications.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无通知</Text>}
          <Stack tokens={{ childrenGap: 8 }} styles={{ root: { maxHeight: 420, overflowY: 'auto' } }}>
            {notifications.map((item) => {
              const badge = NOTIFICATION_COLOR[item.type] ?? NOTIFICATION_COLOR.normal;
              return (
                <div
                  key={item.id}
                  onClick={() => void markAsRead(item.id)}
                  style={{
                    padding: 10,
                    cursor: 'pointer',
                    background: item.read ? '#faf9f8' : '#eff6fc',
                    borderLeft: `3px solid ${badge.color}`,
                  }}
                >
                  <Text styles={{ root: { fontWeight: item.read ? 400 : 600 } }}>
                    {badge.text}：{item.message}
                  </Text>
                  <div>
                    <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                      {formatDateTime(item.createdAt)}
                    </Text>
                  </div>
                </div>
              );
            })}
          </Stack>
        </Stack>
      </Stack>

      <Panel
        isOpen={panelOpen}
        onDismiss={() => {
          setPanelOpen(false);
          setMessage(null);
        }}
        type={PanelType.smallFixedFar}
        headerText="修改密码"
        closeButtonAriaLabel="关闭"
      >
        <Stack tokens={{ childrenGap: 16 }}>
          {message && <MessageBar messageBarType={MessageBarType.success}>{message}</MessageBar>}
          <TextField
            label="原密码"
            type="password"
            canRevealPassword
            value={oldPassword}
            onChange={(_e, v) => setOldPassword(v ?? '')}
          />
          <TextField
            label="新密码（至少 6 位）"
            type="password"
            canRevealPassword
            value={newPassword}
            onChange={(_e, v) => setNewPassword(v ?? '')}
          />
          <TextField
            label="确认新密码"
            type="password"
            canRevealPassword
            value={confirmPassword}
            onChange={(_e, v) => setConfirmPassword(v ?? '')}
          />
          <PrimaryButton
            text={busy ? '提交中…' : '确认修改'}
            disabled={busy}
            onClick={async () => {
              if (newPassword.length < 6) {
                setError('新密码至少 6 位');
                return;
              }
              if (newPassword !== confirmPassword) {
                setError('两次输入的新密码不一致');
                return;
              }
              setBusy(true);
              setError(null);
              try {
                const result = await authService.changePassword(oldPassword, newPassword);
                // 服务端已把旧凭证作废（其它设备掉线），这里把本机的新凭证存下来
                applyToken(result.token);
                setMessage('密码修改成功：其它设备上的登录已自动退出，本机不用重新登录');
                setOldPassword('');
                setNewPassword('');
                setConfirmPassword('');
              } catch (err) {
                setError(getErrorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </Stack>
      </Panel>
    </Stack>
  );
};

export default Profile;
