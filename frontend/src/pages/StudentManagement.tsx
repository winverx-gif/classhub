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
  Icon,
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
import { useMemo, useState } from 'react';
import * as userService from '../services/userService';
import { getErrorMessage } from '../services/api';
import { confirmDialog } from '../utils/confirmDialog';
import LoadingSpinner from '../components/LoadingSpinner';
import FilterSearchBox from '../components/FilterSearchBox';
import ScoreBadge from '../components/ScoreBadge';
import Avatar from '../components/Avatar';
import CreateAccountDialog from '../components/CreateAccountDialog';
import PageHeader from '../components/PageHeader';
import { useAccountManagement } from '../hooks/useAccountManagement';
import { useAuth } from '../hooks/useAuth';
import ImportStudentsDialog from '../components/ImportStudentsDialog';
import { ROLE_OPTIONS, SUBJECT_OPTIONS, roleDescription } from '../utils/constants';
import {
  CAPABILITY_GROUP_ITEMS,
  ROLE_GROUPS,
  UNGROUPED_CAPABILITIES,
  defaultCapabilities,
  ROLE_PRIORITY,
  defaultCapabilitiesForRoles,
  isCapabilityDerived,
  isCapabilityEffectivelyOn,
  isGroupedRole,
  toggleHomeworkSubject,
  resolveRoles,
  roleLabels,
  type CapabilityItem,
} from '../utils/permissions';
import { formatDate } from '../utils/format';
import type { StudentRow, TeacherSubject, UserRole } from '../types';

const SUBJECT_DROPDOWN: IDropdownOption[] = SUBJECT_OPTIONS.map((item) => ({
  key: item.key,
  text: item.text,
}));

const randomPassword = () => Math.random().toString(36).slice(2, 8);
/** 单个权限的勾选框（抽成小组件，「公告管理」分组展开后复用） */
const CapabilityCheckbox = ({
  cap,
  fromRole,
  checked,
  derived = false,
  revoked = false,
  onToggle,
}: {
  cap: CapabilityItem;
  fromRole: boolean;
  checked: boolean;
  /** true = 被「作业布置（全部科目）」包含，只读显示为已勾 */
  derived?: boolean;
  /** true = 身份自带、但被手动取消了 */
  revoked?: boolean;
  onToggle: (next: boolean) => void;
}) => (
  <Checkbox
    label={`${cap.text}${fromRole ? (revoked ? '（身份自带 · 已取消）' : '（身份自带）') : ''}${derived ? '（含在「全部科目」里）' : ''}`}
    title={derived ? '已被上面的「作业布置（全部科目）」包含，不用单独勾' : cap.description}
    checked={checked}
    onChange={(_e, next) => onToggle(Boolean(next))}
  />
);

const StudentManagement = () => {
  const { user, hasCap, isSuperAdmin } = useAuth();
  /** 2026-11-26：「批量导入学生」从小组管理挪到这里（它本质是建账号） */
  const canImport = isSuperAdmin || hasCap('student:import');
  const [importOpen, setImportOpen] = useState(false);

  /** 「公告管理」这类分组权限：展开哪几个分组 */
  const [expandedCapGroups, setExpandedCapGroups] = useState<string[]>(['announcement']);
  /** 身份里的父项（「课代表」）默认展开 */
  const [expandedRoleGroups, setExpandedRoleGroups] = useState<string[]>(
    ROLE_GROUPS.map((group) => group.key),
  );

  /** 批量删除：勾上的学生账号 id（2026-10-16 新增） */
  const [picked, setPicked] = useState<number[]>([]);
  const togglePicked = (id: number, checked: boolean) =>
    setPicked((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));

  const {
    loading,
    error,
    setError,
    message,
    setMessage,
    rows: students,
    groups,
    keyword,
    setKeyword,
    groupId,
    setGroupId,
    busy,
    setBusy,
    load,
    editing,
    draft,
    setDraft,
    openEdit,
    closeEdit,
    toggleDraftRole,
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
    fetchList: ({ keyword, groupId }) => userService.fetchStudents({ keyword, groupId }),
    buildDraft: (row) => ({
      name: row.name,
      groupId: row.groupId,
      isTeacher: Boolean(row.isTeacher),
      subject: (row.subject as TeacherSubject | null) ?? null,
      roles: resolveRoles(row),
      permissions: row.permissions ?? defaultCapabilitiesForRoles(resolveRoles(row)),
    }),
    save: async (row, draft) => {
      const defaults = defaultCapabilitiesForRoles(draft.roles);
      await userService.updateStudent(row.id, {
        name: draft.name.trim() || undefined,
        groupId: draft.groupId,
        isTeacher: draft.isTeacher,
        subject: draft.isTeacher ? draft.subject : null,
        roles: draft.roles,
        // 比角色自带多的 = 额外授予；角色自带里被取消勾选的 = 收回
        permissions: draft.permissions.filter((cap) => !defaults.includes(cap)),
        deniedPermissions: defaults.filter((cap) => !draft.permissions.includes(cap)),
      });
      return draft.isTeacher
        ? `已更新：${draft.name.trim() || row.name}，并移到了「教师管理」（他/她不再参加小组和排行榜）`
        : `已更新：${draft.name.trim() || row.name}`;
    },
  });

  const allPicked = students.length > 0 && students.every((s) => picked.includes(s.id));

  /**
   * 批量删除选中的学生（2026-10-16 新增）。
   * 二次确认后逐个删；删不掉的（比如「当前登录的账号」）会带原因回来，不会整批失败。
   */
  const handleBatchDelete = async () => {
    if (picked.length === 0) return;
    const targets = students.filter((s) => picked.includes(s.id));
    const names = targets.map((s) => `${s.name}（${s.studentId}）`);
    const preview = names.slice(0, 6).join('、') + (names.length > 6 ? ` 等 ${names.length} 人` : '');
    if (
      !(await confirmDialog({
        title: `批量删除 ${targets.length} 个账号`,
        message:
          `将删除：${preview}\n\n` +
          '· 每个人的**积分记录和通知**会一起删掉；\n' +
          '· 其中如果有人是小组长，小组的组长位置会清空；\n' +
          '· 删除后**不可恢复**。',
        confirmText: '确认删除',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const result = await userService.deleteStudents(picked);
      setPicked([]);
      await load();
      if (result.skipped.length === 0) {
        setMessage(`已删除 ${result.removedCount} 个账号`);
      } else {
        setMessage(
          `已删除 ${result.removedCount} 个；${result.skipped.length} 个没删掉——` +
            result.skipped.map((s) => `${s.name ?? s.id}：${s.reason}`).join('；'),
        );
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'pick',
        name: '',
        minWidth: 36,
        maxWidth: 36,
        // 2026-10-16：批量删除用的勾选框
        onRender: (item: StudentRow) => (
          <Checkbox
            checked={picked.includes(item.id)}
            title={`勾选「${item.name}」用于批量删除`}
            onChange={(_e, checked) => togglePicked(item.id, Boolean(checked))}
          />
        ),
      },
      {
        key: 'name',
        name: '姓名',
        minWidth: 120,
        maxWidth: 170,
        isResizable: true,
        // 2026-09-28（站长第 10 条）：学生管理列表也显示头像
        onRender: (item: StudentRow) => (
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
            <Avatar src={item.avatarUrl} name={item.name} size={30} />
            <Text>{item.name}</Text>
          </Stack>
        ),
      },
      {
        key: 'nickname',
        name: 'ID（昵称）',
        minWidth: 100,
        maxWidth: 150,
        onRender: (item: StudentRow) =>
          item.nickname ?? <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>未设置</Text>,
      },
      { key: 'studentId', name: '学号', minWidth: 90, maxWidth: 140, isResizable: true, onRender: (item: StudentRow) => item.studentId },
      {
        key: 'group',
        name: '小组',
        minWidth: 70,
        maxWidth: 120,
        onRender: (item: StudentRow) => item.groupName ?? '未分组',
      },
      {
        key: 'role',
        name: '角色',
        minWidth: 80,
        maxWidth: 130,
        onRender: (item: StudentRow) => roleLabels(resolveRoles(item)),
      },
      {
        key: 'score',
        name: '当前积分',
        minWidth: 80,
        maxWidth: 100,
        onRender: (item: StudentRow) => <ScoreBadge value={item.score} />,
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
    [user?.id, picked],
  );

  if (loading) return <LoadingSpinner label="正在加载学生名单…" />;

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
        title="学生管理"
        subtitle={
          <>
            这里只显示<strong>学生</strong>账号：改名、调组、改密码、删除，右上角「<strong>添加学生</strong>」可以新建账号。
            老师账号在「教师管理」里。（删除会连同他/她的积分记录一起清掉）
          </>
        }
      >
        <PrimaryButton
          text="添加学生"
          iconProps={{ iconName: 'AddFriend' }}
          title="新建一个学生账号（姓名、学号、密码、身份和权限）"
          onClick={() => setCreateOpen(true)}
        />
        {canImport && (
          <DefaultButton
            text="批量导入"
            iconProps={{ iconName: 'Upload' }}
            title="按「姓名,学号,小组名」批量创建学生账号"
            onClick={() => setImportOpen(true)}
          />
        )}
        <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load()} />
      </PageHeader>

      <ImportStudentsDialog isOpen={importOpen} onDismiss={() => setImportOpen(false)} onDone={() => void load()} />

      <Stack className="glass-card" horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
        <FilterSearchBox
          label="搜索学生"
          placeholder="搜姓名 / 学号"
          value={keyword}
          onChange={setKeyword}
          width={260}
        />
        <Dropdown
          label="按小组筛选"
          styles={{ root: { width: 200 } }}
          options={[{ key: 0, text: '全部小组' }, ...groups.map((g) => ({ key: g.id, text: g.name }))]}
          selectedKey={groupId ?? 0}
          onChange={(_e, option) => setGroupId(option?.key ? Number(option.key) : null)}
        />
        <Text variant="small" styles={{ root: { color: '#605e5c', paddingBottom: 8 } }}>
          共 {students.length} 人
        </Text>
      </Stack>

      {students.length === 0 ? (
        <Text styles={{ root: { color: '#605e5c' } }}>没有找到学生，可以点右上角「批量导入」按名单建号。</Text>
      ) : (
        <Stack className="glass-card" styles={{ root: { padding: 10 } }}>
          <DetailsList
            items={students}
            columns={columns}
            selectionMode={SelectionMode.none}
            layoutMode={DetailsListLayoutMode.justified}
            compact
          />
        </Stack>
      )}

      <Separator />

      {/* 批量删除（2026-10-16）：勾选多个学生，一起删 */}
      <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 10 }}>
        <DefaultButton
          text={allPicked ? '取消全选' : '全选当前名单'}
          disabled={students.length === 0}
          onClick={() => setPicked(allPicked ? [] : students.map((s) => s.id))}
        />
        <DefaultButton text="清空选择" disabled={picked.length === 0} onClick={() => setPicked([])} />
        <PrimaryButton
          text={busy ? '删除中…' : `批量删除选中（${picked.length}）`}
          iconProps={{ iconName: 'Delete' }}
          disabled={busy || picked.length === 0}
          styles={{ root: { background: '#a80000', borderColor: '#a80000' } }}
          onClick={() => void handleBatchDelete()}
        />
        {picked.length > 0 && (
          <Text variant="small" styles={{ root: { color: '#a80000' } }}>
            已选 {picked.length} 人（勾选框在最左边那一列）
          </Text>
        )}
      </Stack>

      {/* 改资料 */}
      {/* 权限说明 */}
      <Stack className="glass-card" tokens={{ childrenGap: 8 }}>
        <Text variant="xLarge" styles={{ root: { fontWeight: 700 } }}>
          权限说明
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          「角色」决定默认权限；如果某个同学需要额外的权力，在「改资料」里勾选「额外权限」即可。
        </Text>
        <Separator />
        {ROLE_OPTIONS.filter((role) => !isGroupedRole(role.key)).map((role) => (
          <Stack key={role.key} horizontal wrap verticalAlign="baseline" tokens={{ childrenGap: 8 }}>
            <Text styles={{ root: { fontWeight: 600, minWidth: 200 } }}>{role.text}</Text>
            <Text styles={{ root: { color: '#605e5c' } }}>{role.description}</Text>
          </Stack>
        ))}
        {ROLE_GROUPS.map((group) => (
          <Stack key={group.key} tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 4 } }}>
            <Text styles={{ root: { fontWeight: 600, color: '#0078d4' } }}>
              {group.text}（下面这一组，按科目细分）
            </Text>
            {ROLE_OPTIONS.filter((role) => group.roles.includes(role.key)).map((role) => (
              <Stack
                key={role.key}
                horizontal
                wrap
                verticalAlign="baseline"
                tokens={{ childrenGap: 8 }}
                styles={{ root: { marginLeft: 14 } }}
              >
                <Text styles={{ root: { fontWeight: 600, minWidth: 200 } }}>{role.text}</Text>
                <Text styles={{ root: { color: '#605e5c' } }}>{role.description}</Text>
              </Stack>
            ))}
          </Stack>
        ))}
        <Separator />
        <Text variant="small" styles={{ root: { color: '#605e5c', fontWeight: 600 } }}>
          可以单独勾选的权限：
        </Text>
        {CAPABILITY_GROUP_ITEMS.map((group) => (
          <Stack key={group.key} tokens={{ childrenGap: 2 }}>
            <Text variant="small" styles={{ root: { color: '#605e5c', fontWeight: 600 } }}>
              · {group.label}：{group.description}
            </Text>
            {group.items.map((cap) => (
              <Text key={cap.key} variant="small" styles={{ root: { color: '#605e5c', marginLeft: 14 } }}>
                — {cap.text}：{cap.description}
              </Text>
            ))}
          </Stack>
        ))}
        {UNGROUPED_CAPABILITIES.map((cap) => (
          <Text key={cap.key} variant="small" styles={{ root: { color: '#605e5c' } }}>
            · {cap.text}：{cap.description}
          </Text>
        ))}
      </Stack>

      <Dialog
        hidden={!editing}
        onDismiss={closeEdit}
        dialogContentProps={{
          type: DialogType.normal,
          title: '修改学生资料',
          subText: editing ? `${editing.name}（学号 ${editing.studentId}）` : '',
        }}
        modalProps={{ isBlocking: false }}
      >
        <Stack tokens={{ childrenGap: 14 }}>
          <TextField label="姓名" value={draft.name} onChange={(_e, v) => setDraft((d) => ({ ...d, name: v ?? '' }))} />
          <Checkbox
            label="这是老师账号（勾上就移到「教师管理」，不再参加小组和排行榜）"
            checked={draft.isTeacher}
            onChange={(_e, checked) => setDraft((d) => ({ ...d, isTeacher: Boolean(checked) }))}
          />
          {draft.isTeacher && (
            <Dropdown
              label="任课学科"
              options={SUBJECT_DROPDOWN}
              selectedKey={draft.subject ?? undefined}
              placeholder="未设置"
              onChange={(_e, option) =>
                setDraft((d) => ({ ...d, subject: (option?.key as TeacherSubject) ?? null }))
              }
            />
          )}
          {!draft.isTeacher && (
            <Dropdown
              label="所属小组"
              placeholder="未分组"
              options={[{ key: 0, text: '（未分组）' }, ...groups.map((g) => ({ key: g.id, text: g.name }))]}
              selectedKey={draft.groupId ?? 0}
              onChange={(_e, option) =>
                setDraft((d) => ({ ...d, groupId: option?.key ? Number(option.key) : null }))
              }
            />
          )}
          <Stack tokens={{ childrenGap: 4 }}>
            <Text styles={{ root: { fontWeight: 600 } }}>身份（可以同时勾选多个）</Text>
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              一个人可以同时拥有多个身份：比如既是「小组长」又是「超级管理员」。勾上小组长不会影响他/她原来的权限，
              多个身份的权限会自动叠加。
            </Text>
            {ROLE_OPTIONS.filter((role) => !isGroupedRole(role.key)).map((role) => (
              <Checkbox
                key={role.key}
                label={role.text}
                title={role.description}
                checked={draft.roles.includes(role.key)}
                onChange={(_e, checked) => toggleDraftRole(role.key, Boolean(checked))}
              />
            ))}

            {/* 「课代表」是可展开的父项：展开后才是课代表（全部科目）+ 9 个科目课代表 */}
            {ROLE_GROUPS.map((group) => {
              const items = ROLE_OPTIONS.filter((role) => group.roles.includes(role.key));
              const picked = items.filter((role) => draft.roles.includes(role.key)).length;
              const isOpen = expandedRoleGroups.includes(group.key);
              return (
                <Stack key={group.key} tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 4 } }}>
                  <Stack
                    horizontal
                    verticalAlign="center"
                    tokens={{ childrenGap: 6 }}
                    style={{ cursor: 'pointer', userSelect: 'none' }}
                    title={group.description}
                    onClick={() =>
                      setExpandedRoleGroups((prev) =>
                        isOpen ? prev.filter((key) => key !== group.key) : [...prev, group.key],
                      )
                    }
                  >
                    <Icon
                      iconName={isOpen ? 'ChevronDown' : 'ChevronRight'}
                      styles={{ root: { fontSize: 12, color: '#0078d4' } }}
                    />
                    <Text styles={{ root: { fontWeight: 600 } }}>{group.text}</Text>
                    <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                      已勾 {picked}/{items.length} 项 —— 点一下展开逐项勾选
                    </Text>
                  </Stack>
                  {isOpen && (
                    <Stack tokens={{ childrenGap: 4 }} styles={{ root: { marginLeft: 20 } }}>
                                            {group.selectAllLabel && (
                        <Checkbox
                          label={`${group.selectAllLabel}（共 ${items.length} 项）`}
                          checked={items.every((role) => draft.roles.includes(role.key))}
                          onChange={(_e, checked) =>
                            setDraft((d) => {
                              const nextRoles = new Set(d.roles);
                              const nextCaps = new Set(d.permissions);
                              items.forEach((role) => {
                                if (checked) {
                                  nextRoles.add(role.key);
                                  defaultCapabilities(role.key).forEach((cap) => nextCaps.add(cap));
                                } else {
                                  nextRoles.delete(role.key);
                                  defaultCapabilities(role.key).forEach((cap) => nextCaps.delete(cap));
                                }
                              });
                              return {
                                ...d,
                                roles: ROLE_PRIORITY.filter((role) => nextRoles.has(role)),
                                permissions: Array.from(nextCaps),
                              };
                            })
                          }
                        />
                      )}
                      {items.map((role) => (
                        <Checkbox
                          key={role.key}
                          label={role.text}
                          title={role.description}
                          checked={draft.roles.includes(role.key)}
                          onChange={(_e, checked) => toggleDraftRole(role.key, Boolean(checked))}
                        />
                      ))}
                    </Stack>
                  )}
                </Stack>
              );
            })}
          </Stack>
        </Stack>
        <MessageBar messageBarType={MessageBarType.info} isMultiline>
          {draft.roles.includes('SUPER_ADMIN')
          ? `${roleDescription('SUPER_ADMIN')}（同时还勾了别的身份，但超级管理员已经包含全部权限，其它那些"只读 / 只能改本组"的限制对他不生效）`
          : draft.roles.map((role) => roleDescription(role)).join(' ')}
        </MessageBar>
        <Stack tokens={{ childrenGap: 4 }}>
          <Text styles={{ root: { fontWeight: 600 } }}>权限（勾上 = 允许他/她做这件事）</Text>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            默认已经按上面选的身份把权限勾好了；标着「身份自带」的就是这些身份本来就能做的。
            想收回某个权限就取消勾选，想多给就补勾上；改身份时下面的勾选会按新身份的默认值重排（你手动多给 / 收回的会保留）。
          </Text>
          {/* 不在分组里的权限：平铺 */}
          {UNGROUPED_CAPABILITIES.map((cap) => (
            <CapabilityCheckbox
              key={cap.key}
              cap={cap}
              fromRole={defaultCapabilitiesForRoles(draft.roles).includes(cap.key)}
              checked={isCapabilityEffectivelyOn(cap.key, draft.permissions)}
              derived={isCapabilityDerived(cap.key, draft.permissions)}
              revoked={
                defaultCapabilitiesForRoles(draft.roles).includes(cap.key) &&
                !isCapabilityEffectivelyOn(cap.key, draft.permissions)
              }
              onToggle={(next) =>
                setDraft((d) => ({ ...d, permissions: toggleHomeworkSubject(d.permissions, cap.key, next) }))
              }
            />
          ))}

          {/* 分组权限（公告管理）：点标题展开，里面逐项勾选普通 / 重要 / 值日 */}
          {CAPABILITY_GROUP_ITEMS.map((group) => {
            const expanded = expandedCapGroups.includes(group.key);
            const checkedCount = group.items.filter((item) =>
              isCapabilityEffectivelyOn(item.key, draft.permissions),
            ).length;
            return (
              <Stack key={group.key} tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 4 } }}>
                <Stack
                  horizontal
                  verticalAlign="center"
                  tokens={{ childrenGap: 6 }}
                  style={{ cursor: 'pointer', userSelect: 'none' }}
                  onClick={() =>
                    setExpandedCapGroups((prev) =>
                      expanded ? prev.filter((key) => key !== group.key) : [...prev, group.key],
                    )
                  }
                >
                  <Icon
                    iconName={expanded ? 'ChevronDown' : 'ChevronRight'}
                    styles={{ root: { fontSize: 12, color: '#0078d4' } }}
                  />
                  <Text styles={{ root: { fontWeight: 600 } }}>{group.label}</Text>
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    已勾 {checkedCount}/{group.items.length} 项 —— 点一下展开逐项勾选
                  </Text>
                </Stack>
                {expanded && (
                  <Stack tokens={{ childrenGap: 4 }} styles={{ root: { marginLeft: 20 } }}>
                    {group.selectAllLabel && (
                      <Checkbox
                        label={`${group.selectAllLabel}（共 ${group.items.length} 项）`}
                        checked={group.items.every((item) => isCapabilityEffectivelyOn(item.key, draft.permissions))}
                        onChange={(_e, checked) =>
                          setDraft((d) => {
                            const nextCaps = new Set(d.permissions);
                            group.items.forEach((item) => {
                              if (checked) nextCaps.add(item.key);
                              else nextCaps.delete(item.key);
                            });
                            return { ...d, permissions: Array.from(nextCaps) };
                          })
                        }
                      />
                    )}
{group.items.map((cap) => (
                      <CapabilityCheckbox
                        key={cap.key}
                        cap={cap}
                        fromRole={defaultCapabilitiesForRoles(draft.roles).includes(cap.key)}
                        checked={isCapabilityEffectivelyOn(cap.key, draft.permissions)}
                        derived={isCapabilityDerived(cap.key, draft.permissions)}
                        revoked={
                          defaultCapabilitiesForRoles(draft.roles).includes(cap.key) &&
                          !isCapabilityEffectivelyOn(cap.key, draft.permissions)
                        }
                        onToggle={(next) =>
                          setDraft((d) => ({ ...d, permissions: toggleHomeworkSubject(d.permissions, cap.key, next) }))
                        }
                      />
                    ))}
                  </Stack>
                )}
              </Stack>
            );
          })}
        </Stack>
        <DialogFooter>
          <PrimaryButton text={busy ? '保存中…' : '保存'} disabled={busy} onClick={() => void doSaveEdit()} />
          <DefaultButton text="取消" onClick={closeEdit} />
        </DialogFooter>
      </Dialog>

      {/* 删除确认 */}
      <Dialog
        hidden={!deleting}
        onDismiss={closeDelete}
        dialogContentProps={{
          type: DialogType.normal,
          title: '确认删除这个账号？',
          subText: deleting
            ? `将删除「${deleting.name}（${deleting.studentId}）」，他/她的积分记录和通知也会一起删除，且无法恢复。`
            : '',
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
            改完后他/她原来登录的设备会自动退出，需要用新密码重新登录（把新密码告诉本人）。
          </Text>
        </Stack>
        <DialogFooter>
          <PrimaryButton text={busy ? '提交中…' : '确认修改'} disabled={busy} onClick={() => void doResetPassword()} />
          <DefaultButton text="取消" onClick={closePassword} />
        </DialogFooter>
      </Dialog>

      {/* 添加学生：和以前「添加新用户」是同一套流程，只是这里只能建学生 */}
      <CreateAccountDialog
        isOpen={createOpen}
        mode="student"
        groups={groups}
        onDismiss={() => setCreateOpen(false)}
        onCreated={(created) => {
          setMessage(
            `已创建学生账号：${created.name}（学号 ${created.studentId}，初始密码 ${created.defaultPassword}）`,
          );
          void load();
        }}
      />
    </Stack>
  );
};

export default StudentManagement;
