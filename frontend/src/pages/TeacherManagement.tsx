import {
  Checkbox,
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  Dialog,
  DialogFooter,
  DialogType,
  Dropdown,
  IDropdownOption,
  IColumn,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  SelectionMode,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useMemo } from 'react';
import * as userService from '../services/userService';
import LoadingSpinner from '../components/LoadingSpinner';
import FilterSearchBox from '../components/FilterSearchBox';
import RolePermissionPicker from '../components/RolePermissionPicker';
import CreateAccountDialog from '../components/CreateAccountDialog';
import PageHeader from '../components/PageHeader';
import { useAccountManagement } from '../hooks/useAccountManagement';
import { useAuth } from '../hooks/useAuth';
import { SUBJECT_OPTIONS } from '../utils/constants';
import {
  TEACHER_ROLE_OPTIONS,
  ROLE_GROUPS,
  defaultCapabilitiesForRoles,
  isGroupedRole,
  resolveRoles,
  roleGroupText,
  teacherRoleLabels,
} from '../utils/permissions';
import { formatDate } from '../utils/format';
import type { StudentRow, TeacherSubject } from '../types';

/** 科目下拉（含「其他」，老师账号用） */
const SUBJECT_DROPDOWN: IDropdownOption[] = SUBJECT_OPTIONS.map((item) => ({
  key: item.key,
  text: item.text,
}));

const randomPassword = () => Math.random().toString(36).slice(2, 8);

/**
 * 教师管理：「老师」账号单独放一页。
 *   · 学生管理页只列学生，老师（班主任、任课老师、协助管理的老师）都在这里；
 *   · 老师不参加小组 / 积分 / 排行榜，所以和学生对调也不会互相干扰；
 *   · 权限沿用「学生那一套」（同一套能力码），只是身份名称换成教师版
 *     （管理员 / 积分管理员 / 公告管理员 / 值日管理员 / 只读用户…）。
 *
 * 2026-10-15：列表 / 新建 / 改资料 / 改密码 / 删除这套逻辑和学生管理页共用一个 hook。
 */
const TeacherManagement = () => {
  // 2026-09-20 起：老师账号只归超级管理员管（不是可授权的权限码）
  const { user, isSuperAdmin } = useAuth();
  const allowed = isSuperAdmin;

  const {
    loading,
    error,
    setError,
    message,
    setMessage,
    rows: teachers,
    keyword,
    setKeyword,
    busy,
    load,
    editing,
    draft,
    setDraft,
    openEdit,
    closeEdit,
    doSaveEdit,
    pwdTarget,
    newPwd,
    setNewPwd,
    openPassword,
    closePassword,
    doResetPassword,
    deleting,
    closeDelete,
    openDelete,
    doDelete,
    createOpen,
    setCreateOpen,
  } = useAccountManagement({
    enabled: allowed,
    fetchList: ({ keyword }) => userService.fetchTeachers({ keyword }),
    buildDraft: (row) => ({
      name: row.name,
      groupId: null,
      isTeacher: Boolean(row.isTeacher),
      subject: (row.subject as TeacherSubject | null) ?? null,
      roles: resolveRoles(row),
      permissions: row.permissions ?? defaultCapabilitiesForRoles(resolveRoles(row)),
    }),
    save: async (row, draft) => {
      const defaults = defaultCapabilitiesForRoles(draft.roles);
      await userService.updateStudent(row.id, {
        name: draft.name.trim() || undefined,
        isTeacher: draft.isTeacher,
        subject: draft.isTeacher ? draft.subject : null,
        roles: draft.roles,
        permissions: draft.permissions.filter((cap) => !defaults.includes(cap)),
        deniedPermissions: defaults.filter((cap) => !draft.permissions.includes(cap)),
      });
      return draft.isTeacher
        ? `已更新：${draft.name.trim() || row.name}`
        : `已更新：${draft.name.trim() || row.name}，并移到了「学生管理」`;
    },
  });

  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'name',
        name: '姓名',
        minWidth: 90,
        maxWidth: 140,
        isResizable: true,
        onRender: (item: StudentRow) => item.name,
      },
      {
        key: 'subject',
        name: '学科',
        minWidth: 70,
        maxWidth: 100,
        onRender: (item: StudentRow) =>
          item.subjectLabel ?? <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>—</Text>,
      },
      {
        key: 'studentId',
        name: '登录账号',
        minWidth: 100,
        maxWidth: 150,
        isResizable: true,
        onRender: (item: StudentRow) => item.studentId,
      },
      {
        key: 'role',
        name: '身份',
        minWidth: 110,
        maxWidth: 190,
        onRender: (item: StudentRow) => teacherRoleLabels(resolveRoles(item)),
      },
      {
        key: 'created',
        name: '创建时间',
        minWidth: 100,
        maxWidth: 130,
        onRender: (item: StudentRow) => (item.createdAt ? formatDate(item.createdAt) : '—'),
      },
      {
        key: 'actions',
        name: '操作',
        minWidth: 230,
        onRender: (item: StudentRow) => (
          <Stack horizontal tokens={{ childrenGap: 6 }}>
            <DefaultButton
              text="改资料"
              styles={{ root: { height: 26, minWidth: 0, padding: '0 8px' } }}
              onClick={() => openEdit(item)}
            />
            <DefaultButton
              text="改密码"
              styles={{ root: { height: 26, minWidth: 0, padding: '0 8px' } }}
              onClick={() => openPassword(item)}
            />
            <DefaultButton
              text="删除"
              disabled={item.id === user?.id}
              styles={{ root: { height: 26, minWidth: 0, padding: '0 8px', color: '#a80000', borderColor: '#a80000' } }}
              onClick={() => openDelete(item)}
            />
          </Stack>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id],
  );

  if (loading) return <LoadingSpinner label="正在加载老师账号…" />;

  if (!allowed) {
    return (
      <MessageBar messageBarType={MessageBarType.warning} isMultiline>
        你没有权限看这一页：<strong>老师账号只有超级管理员（服主 / 班主任）能管理</strong>。
      </MessageBar>
    );
  }

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {message && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setMessage(null)}>
          {message}
        </MessageBar>
      )}

      <PageHeader
        title="教师管理"
        subtitle="这里放「老师」账号（班主任、任课老师、协助管理的老师）；学生都在「学生管理」里。老师不参加小组和排行榜。"
      >
        <PrimaryButton
          text="添加教师"
          iconProps={{ iconName: 'AddFriend' }}
          title="新建一个老师账号（学科、姓名、工号、密码、身份和权限）"
          onClick={() => setCreateOpen(true)}
        />
        <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load()} />
      </PageHeader>

      <Stack
        className="glass-card"
        horizontal
        wrap
        verticalAlign="end"
        tokens={{ childrenGap: 12 }}
      >
        <FilterSearchBox
          label="搜索老师"
          placeholder="搜姓名 / 登录账号"
          value={keyword}
          onChange={setKeyword}
          width={260}
        />
        <Text variant="small" styles={{ root: { color: '#605e5c', paddingBottom: 8 } }}>
          共 {teachers.length} 个老师账号
        </Text>
      </Stack>

      {teachers.length === 0 ? (
        <Text styles={{ root: { color: '#605e5c' } }}>
          还没有老师账号。点右上角「添加教师」就能新建（班主任自己的账号在这里改资料 / 改密码）。
        </Text>
      ) : (
        <Stack className="glass-card" styles={{ root: { padding: 10 } }}>
          <DetailsList
            items={teachers}
            columns={columns}
            selectionMode={SelectionMode.none}
            layoutMode={DetailsListLayoutMode.justified}
            compact
          />
        </Stack>
      )}

      <Separator />

      {/* 教师版身份说明 */}
      <Stack className="glass-card" tokens={{ childrenGap: 8 }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          老师身份说明（权限和学生那边完全一样，只是名字更适合老师）
        </Text>
        {TEACHER_ROLE_OPTIONS.filter((role) => !isGroupedRole(role.key)).map((role) => (
          <Stack key={role.key} horizontal wrap verticalAlign="baseline" tokens={{ childrenGap: 8 }}>
            <Text styles={{ root: { fontWeight: 600, minWidth: 190 } }}>{role.text}</Text>
            <Text styles={{ root: { color: '#605e5c' } }}>{role.description}</Text>
          </Stack>
        ))}
        {ROLE_GROUPS.map((group) => (
          <Stack key={group.key} tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 4 } }}>
            <Text styles={{ root: { fontWeight: 600, color: '#0078d4' } }}>
              {roleGroupText(group, true)}（下面这一组，按科目细分）
            </Text>
            {TEACHER_ROLE_OPTIONS.filter((role) => group.roles.includes(role.key)).map((role) => (
              <Stack
                key={role.key}
                horizontal
                wrap
                verticalAlign="baseline"
                tokens={{ childrenGap: 8 }}
                styles={{ root: { marginLeft: 14 } }}
              >
                <Text styles={{ root: { fontWeight: 600, minWidth: 190 } }}>{role.text}</Text>
                <Text styles={{ root: { color: '#605e5c' } }}>{role.description}</Text>
              </Stack>
            ))}
          </Stack>
        ))}
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          对应的学生版叫法：超级管理员 / 普通管理员（班长）/ 积分员 / 课代表 / 值日安排人员 / 小组长 / 学生。
          只是显示名称不同，权限一模一样；每一项具体能做什么，见「学生管理」页底部的权限说明。
        </Text>
      </Stack>

      {/* 添加教师：和以前「添加新用户」是同一套流程，只是这里只能建老师 */}
      <CreateAccountDialog
        isOpen={createOpen}
        mode="teacher"
        onDismiss={() => setCreateOpen(false)}
        onCreated={(created) => {
          setMessage(
            `已创建老师账号：${created.name}（登录账号 ${created.studentId}，初始密码 ${created.defaultPassword}），已放进「教师管理」`,
          );
          void load();
        }}
      />

      {/* 改资料 */}
      <Dialog
        hidden={!editing}
        onDismiss={closeEdit}
        minWidth={620}
        dialogContentProps={{
          type: DialogType.normal,
          title: '修改老师资料',
          subText: editing ? `${editing.name}（登录账号 ${editing.studentId}）` : '',
        }}
        styles={{ main: { maxWidth: 740 } }}
        modalProps={{ isBlocking: false }}
      >
        <Stack tokens={{ childrenGap: 12 }}>
          <TextField label="姓名" value={draft.name} onChange={(_e, v) => setDraft((d) => ({ ...d, name: v ?? '' }))} />
          <Dropdown
            label="学科"
            options={SUBJECT_DROPDOWN}
            selectedKey={draft.subject ?? undefined}
            placeholder="未设置"
            onChange={(_e, option) =>
              setDraft((d) => ({ ...d, subject: (option?.key as TeacherSubject) ?? null }))
            }
          />
          <Checkbox
            label="这是老师账号（取消勾选就移回「学生管理」）"
            checked={draft.isTeacher}
            onChange={(_e, checked) => {
              const next = Boolean(checked);
              setDraft((d) => ({
                ...d,
                isTeacher: next,
                roles: ['USER'],
                permissions: defaultCapabilitiesForRoles(['USER']),
              }));
            }}
          />
          <Separator />
          <RolePermissionPicker
            teacher={draft.isTeacher}
            roles={draft.roles}
            permissions={draft.permissions}
            onChange={({ roles, permissions }) => setDraft((d) => ({ ...d, roles, permissions }))}
          />
        </Stack>
        <DialogFooter>
          <PrimaryButton text={busy ? '保存中…' : '保存'} disabled={busy} onClick={() => void doSaveEdit()} />
          <DefaultButton text="取消" onClick={closeEdit} />
        </DialogFooter>
      </Dialog>

      {/* 改密码 */}
      <Dialog
        hidden={!pwdTarget}
        onDismiss={closePassword}
        dialogContentProps={{
          type: DialogType.normal,
          title: '修改密码',
          subText: pwdTarget ? `给「${pwdTarget.name}」设置一个新的登录密码` : '',
        }}
        modalProps={{ isBlocking: false }}
      >
        <Stack tokens={{ childrenGap: 10 }}>
          <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 8 }}>
            <TextField
              label="新密码（至少 6 位，留空则用 123456）"
              value={newPwd}
              onChange={(_e, v) => setNewPwd(v ?? '')}
              styles={{ root: { width: 260 } }}
            />
            <DefaultButton text="随机生成" onClick={() => setNewPwd(randomPassword())} />
          </Stack>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            改完后他/她原来登录的设备会自动退出，需要用新密码重新登录（请在微信 / 短信里把新密码告诉本人）。
          </Text>
        </Stack>
        <DialogFooter>
          <PrimaryButton text={busy ? '提交中…' : '确认修改'} disabled={busy} onClick={() => void doResetPassword()} />
          <DefaultButton text="取消" onClick={closePassword} />
        </DialogFooter>
      </Dialog>

      {/* 删除确认 */}
      <Dialog
        hidden={!deleting}
        onDismiss={closeDelete}
        dialogContentProps={{
          type: DialogType.normal,
          title: '确认删除这个账号？',
          subText: deleting ? `将删除「${deleting.name}（${deleting.studentId}）」，无法恢复。` : '',
        }}
        modalProps={{ isBlocking: true }}
      >
        <DialogFooter>
          <PrimaryButton
            text={busy ? '删除中…' : '确认删除'}
            disabled={busy}
            styles={{ root: { background: '#a80000', borderColor: '#a80000' } }}
            onClick={() => void doDelete()}
          />
          <DefaultButton text="取消" onClick={closeDelete} />
        </DialogFooter>
      </Dialog>
    </Stack>
  );
};

export default TeacherManagement;
