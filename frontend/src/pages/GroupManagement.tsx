import {
  Checkbox,
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  IColumn,
  MessageBar,
  MessageBarType,
  Persona,
  PersonaSize,
  PrimaryButton,
  SelectionMode,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as groupService from '../services/groupService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import MemberPicker from '../components/MemberPicker';
import AssignGroupsDialog from '../components/AssignGroupsDialog';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import ScoreBadge from '../components/ScoreBadge';
import { useAuth } from '../hooks/useAuth';
import { useNotification, useRealtimeVersion } from '../hooks/useNotification';
import { resolveRoles, roleLabels } from '../utils/permissions';
import { fileToAvatar } from '../utils/avatar';
import type { Group, GroupMember } from '../types';

const GroupManagement = () => {
  // 小组管理要求「小组管理」权限；「更改本组组名」权限只能改自己组
  const { user, canGroup: isSuperAdmin, canGroupRename: isGroupAdmin } = useAuth();
  const version = useRealtimeVersion();
  const { pushToast } = useNotification();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);

  // 小组头像：选文件 → 自动压成 256×256 小图 → 存进数据库
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarTargetId, setAvatarTargetId] = useState<number | null>(null);
  const [avatarBusyId, setAvatarBusyId] = useState<number | null>(null);

  const handleAvatarPicked = async (file?: File | null) => {
    if (!file || avatarTargetId === null) return;
    const groupId = avatarTargetId;
    setAvatarBusyId(groupId);
    setError(null);
    try {
      const dataUrl = await fileToAvatar(file);
      await groupService.updateGroupAvatar(groupId, dataUrl);
      await load();
      pushToast('小组头像已更新', 'success');
    } catch (err) {
      const text = getErrorMessage(err);
      setError(text);
      // 2026-09-30 深夜：错误条挂在页面最上面，而「改头像」按钮在下面某张卡上，
      // 失败了根本看不到 → 再弹一个 toast，保证能看到「到底为什么不行」
      pushToast(text, 'error');
    } finally {
      setAvatarBusyId(null);
      setAvatarTargetId(null);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };
  const [newGroupName, setNewGroupName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [pickerGroupId, setPickerGroupId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  /** 批量删除：勾上的小组 id（2026-10-16 新增） */
  const [pickedGroups, setPickedGroups] = useState<number[]>([]);
  const togglePickedGroup = (id: number, checked: boolean) =>
    setPickedGroups((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));

  const canEditGroup = (group: Group) =>
    isSuperAdmin || (isGroupAdmin && group.id === user?.groupId);

  const load = useCallback(async () => {
    try {
      setError(null);
      setGroups(await groupService.fetchGroups());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  const handleCreate = async () => {
    if (!newGroupName.trim()) return;
    setBusy(true);
    try {
      await groupService.createGroup(newGroupName.trim());
      setNewGroupName('');
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (id: number) => {
    if (!editingName.trim()) return;
    setBusy(true);
    try {
      await groupService.updateGroup(id, { name: editingName.trim() });
      setEditingId(null);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (groupId: number, memberId: number, memberName: string) => {
    if (!(await confirmDialog({ title: '移出小组', message: `确认将「${memberName}」移出该小组吗？`, confirmText: '移出', danger: true }))) return;
    try {
      await groupService.removeMember(groupId, memberId);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleSetLeader = async (groupId: number, leaderId: number) => {
    try {
      await groupService.updateGroup(groupId, { leaderId });
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  /**
   * 批量删除小组（2026-10-16 新增）。
   * ⚠️ 和单个删除一样：组员变未分组，**该小组的积分记录也一起删**（表上级联），组长身份收回。
   */
  const handleBatchDeleteGroups = async () => {
    if (pickedGroups.length === 0) return;
    const names = groups.filter((g) => pickedGroups.includes(g.id)).map((g) => g.name);
    if (
      !(await confirmDialog({
        title: `批量删除 ${names.length} 个小组`,
        message:
          `将删除：${names.join('、')}\n\n` +
          '· 组内成员会变成「未分组」（账号还在）；\n' +
          '· **这些小组的积分记录会一起删掉**，无法恢复；\n' +
          '· 组长的小组长身份会被收回。',
        confirmText: '确认删除',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const result = await groupService.deleteGroups(pickedGroups);
      setPickedGroups([]);
      await load();
      await alertDialog(
        result.skipped.length === 0
          ? `已删除 ${result.removedCount} 个小组`
          : `已删除 ${result.removedCount} 个；${result.skipped.length} 个没删掉——${result.skipped
              .map((s) => `${s.name ?? s.id}：${s.reason}`)
              .join('；')}`,
        '批量删除',
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const buildMemberColumns = (groupId: number): IColumn[] => [
    { key: 'name', name: '姓名', minWidth: 80, maxWidth: 120, onRender: (item: GroupMember) => item.name },
    { key: 'studentId', name: '学号', minWidth: 100, maxWidth: 140, onRender: (item: GroupMember) => item.studentId },
    {
      key: 'role',
      name: '角色',
      minWidth: 90,
      maxWidth: 120,
      onRender: (item: GroupMember) => roleLabels(resolveRoles(item)),
    },
    {
      key: 'actions',
      name: '操作',
      minWidth: 160,
      onRender: (item: GroupMember) => (
        <Stack horizontal tokens={{ childrenGap: 8 }}>
          {isSuperAdmin && (
            <DefaultButton
              text="设为组长"
              styles={{ root: { height: 26, minWidth: 0, padding: '0 8px' } }}
              disabled={item.isLeader}
              onClick={() => void handleSetLeader(groupId, item.id)}
            />
          )}
          {isSuperAdmin && (
            <DefaultButton
              text="移出"
              styles={{ root: { height: 26, minWidth: 0, padding: '0 8px', color: '#a80000' } }}
              onClick={() => void handleRemoveMember(groupId, item.id, item.name)}
            />
          )}
        </Stack>
      ),
    },
  ];

  if (loading) return <LoadingSpinner label="正在加载小组信息…" />;

  const visibleGroups = isSuperAdmin ? groups : groups.filter((g) => g.id === user?.groupId);

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {/* 隐藏的选图输入框：点「改头像」时弹出系统选图 */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => void handleAvatarPicked(e.target.files?.[0])}
      />
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader title="小组管理">
        {isSuperAdmin ? (
          <>
            {isSuperAdmin && (
              <>
                <TextField
                  placeholder="输入新小组名称，例如：第四组"
                  value={newGroupName}
                  onChange={(_e, v) => setNewGroupName(v ?? '')}
                  styles={{ root: { width: 240 } }}
                />
                <PrimaryButton text="新建小组" disabled={busy} onClick={() => void handleCreate()} />
              </>
            )}
            {isSuperAdmin && (
              <DefaultButton
                text="批量分组"
                iconProps={{ iconName: 'GroupedList' }}
                onClick={() => setAssignOpen(true)}
              />
            )}
          </>
        ) : null}
      </PageHeader>

      <Separator />

      {/* 批量删除（2026-10-16）：只有超级管理员能删小组 */}
      {isSuperAdmin && visibleGroups.length > 0 && (
        <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 10 }}>
          <DefaultButton
            text={pickedGroups.length === visibleGroups.length ? '取消全选' : '全选当前名单'}
            onClick={() =>
              setPickedGroups(pickedGroups.length === visibleGroups.length ? [] : visibleGroups.map((g) => g.id))
            }
          />
          <DefaultButton text="清空选择" disabled={pickedGroups.length === 0} onClick={() => setPickedGroups([])} />
          <PrimaryButton
            text={busy ? '删除中…' : `批量删除选中（${pickedGroups.length}）`}
            iconProps={{ iconName: 'Delete' }}
            disabled={busy || pickedGroups.length === 0}
            styles={{ root: { background: '#a80000', borderColor: '#a80000' } }}
            onClick={() => void handleBatchDeleteGroups()}
          />
          <Text variant="small" styles={{ root: { color: '#a80000' } }}>
            删除小组会连带删掉该小组的积分记录
          </Text>
        </Stack>
      )}

      {visibleGroups.length === 0 && (
        <Text styles={{ root: { color: '#605e5c' } }}>暂无小组，请先新建小组并导入学生。</Text>
      )}

      {visibleGroups.map((group) => (
        <Stack
          key={group.id}
          tokens={{ childrenGap: 12, padding: 16 }}
          styles={{ root: { background: '#fff', borderRadius: 4, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' } }}
        >
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 12 }}>
            <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 12 }}>
              {isSuperAdmin && (
                <Checkbox
                  checked={pickedGroups.includes(group.id)}
                  title={`勾选「${group.name}」用于批量删除`}
                  onChange={(_e, checked) => togglePickedGroup(group.id, Boolean(checked))}
                />
              )}
              <Persona
                size={PersonaSize.size40}
                text={group.name}
                // 2026-09-23：列表接口不再传 base64 头像（太大），改用带指纹的图片地址
              imageUrl={(group.avatarUrl ?? group.avatar) ?? undefined}
                secondaryText={`${group.members.length} 人 · 组长：${group.leaderName ?? '未设置'}`}
              />
              <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }}>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  小组总分
                </Text>
                <ScoreBadge value={group.totalScore} size="large" />
              </Stack>
            </Stack>

            <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
              {editingId === group.id ? (
                <>
                  <TextField
                    value={editingName}
                    onChange={(_e, v) => setEditingName(v ?? '')}
                    styles={{ root: { width: 180 } }}
                  />
                  <PrimaryButton text="保存" disabled={busy} onClick={() => void handleRename(group.id)} />
                  <DefaultButton text="取消" onClick={() => setEditingId(null)} />
                </>
              ) : (
                <>
                  {canEditGroup(group) && (
                    <DefaultButton
                      text="修改组名"
                      iconProps={{ iconName: 'Edit' }}
                      onClick={() => {
                        setEditingId(group.id);
                        setEditingName(group.name);
                      }}
                    />
                  )}
                  {canEditGroup(group) && (
                    <DefaultButton
                      text={avatarBusyId === group.id ? '上传中…' : '改头像'}
                      iconProps={{ iconName: 'Picture' }}
                      disabled={avatarBusyId === group.id}
                      title="给小组换一张头像（JPG / PNG 会自动压成小图；GIF 保留动画，最大 3MB）"
                      onClick={() => {
                        setAvatarTargetId(group.id);
                        avatarInputRef.current?.click();
                      }}
                    />
                  )}
                  {isSuperAdmin && (
                    <DefaultButton text="添加成员" iconProps={{ iconName: 'AddFriend' }} onClick={() => setPickerGroupId(group.id)} />
                  )}
                  {isSuperAdmin && (
                    <DefaultButton
                      text="删除小组"
                      iconProps={{ iconName: 'Delete' }}
                      styles={{ root: { color: '#a80000', borderColor: '#a80000' } }}
                      onClick={async () => {
                        if (!(await confirmDialog({ title: '删除小组', message: `删除「${group.name}」后组内成员将变为未分组，**该小组的积分记录也会一起删掉**，确认删除吗？`, confirmText: '删除', danger: true }))) return;
                        try {
                          await groupService.deleteGroup(group.id);
                          await load();
                        } catch (err) {
                          setError(getErrorMessage(err));
                        }
                      }}
                    />
                  )}
                </>
              )}
            </Stack>
          </Stack>

          {group.members.length === 0 ? (
            <Text styles={{ root: { color: '#605e5c' } }}>该小组暂无成员</Text>
          ) : (
            <>
              <DetailsList
                items={group.members}
                columns={buildMemberColumns(group.id)}
                selectionMode={SelectionMode.none}
                layoutMode={DetailsListLayoutMode.justified}
                compact
              />
            </>
          )}
        </Stack>
      ))}

      <AssignGroupsDialog isOpen={assignOpen} onDismiss={() => setAssignOpen(false)} onDone={() => void load()} />

      <MemberPicker
        isOpen={pickerGroupId !== null}
        onDismiss={() => setPickerGroupId(null)}
        title="添加成员到小组"
        excludeIds={groups.find((g) => g.id === pickerGroupId)?.members.map((m) => m.id) ?? []}
        onPick={async (candidate) => {
          if (!pickerGroupId) return;
          try {
            await groupService.addMember(pickerGroupId, { userId: candidate.id });
            await load();
          } catch (err) {
            setError(getErrorMessage(err));
          }
        }}
      />
    </Stack>
  );
};

export default GroupManagement;