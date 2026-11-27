import { useCallback, useEffect, useRef, useState } from 'react';
import * as groupService from '../services/groupService';
import * as userService from '../services/userService';
import { getErrorMessage } from '../services/api';
import { useDebouncedValue } from './useDebouncedValue';
import { useRealtimeVersion } from './useNotification';
import { ROLE_PRIORITY, defaultCapabilitiesForRoles } from '../utils/permissions';
import type { Group, StudentRow, TeacherSubject, UserRole } from '../types';

/** 编辑弹窗里的草稿（学生 / 老师两页字段一致，只是各自用到的部分不同） */
export interface AccountDraft {
  name: string;
  groupId: number | null;
  isTeacher: boolean;
  subject: TeacherSubject | null;
  roles: UserRole[];
  permissions: string[];
}

interface Options {
  /** 拉列表（关键字已防抖；group 筛选由调用方决定要不要用） */
  fetchList: (params: { keyword?: string; groupId?: number }) => Promise<StudentRow[]>;
  /** 从一行账号生成编辑草稿 */
  buildDraft: (row: StudentRow) => AccountDraft;
  /** 保存草稿，返回成功提示语 */
  save: (row: StudentRow, draft: AccountDraft) => Promise<string>;
  /** 没权限时整页不加载（教师管理页用；默认 true） */
  enabled?: boolean;
}

/**
 * 「学生管理 / 教师管理」两页共用的账号管理逻辑（2026-10-15 抽出）
 *
 * 两页本来各写一遍：加载列表（带搜索防抖 + 请求序号）、新建 / 改资料 / 改密码 / 删除、
 * 以及编辑弹窗的草稿状态。区别只在「拉哪个接口、保存时带哪些字段、提示语怎么写」，
 * 这些用 fetchList / buildDraft / save 三个回调交给调用方。
 */
export const useAccountManagement = ({ fetchList, buildDraft, save, enabled = true }: Options) => {
  const version = useRealtimeVersion();

  // 调用方一般直接写内联箭头函数，每次渲染都是新引用；用 ref 存住，
  // 免得 load 的依赖跟着变 → 每渲染一次就重新请求一次。
  const fetchListRef = useRef(fetchList);
  fetchListRef.current = fetchList;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [keyword, setKeyword] = useState('');
  // 搜索防抖：停手 300ms 才真的去查（以前每敲一个字都发一次请求，中文输入时容易卡/搜不到）
  const debouncedKeyword = useDebouncedValue(keyword, 300);
  const loadSeq = useRef(0);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // 编辑弹窗
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [draft, setDraft] = useState<AccountDraft>({
    name: '',
    groupId: null,
    isTeacher: false,
    subject: null,
    roles: ['USER'],
    permissions: [],
  });

  // 重置密码
  const [pwdTarget, setPwdTarget] = useState<StudentRow | null>(null);
  const [newPwd, setNewPwd] = useState('123456');

  // 删除确认
  const [deleting, setDeleting] = useState<StudentRow | null>(null);

  // 添加账号
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    // 请求序号：慢的那个请求回来时，如果已经有更新的请求发出去过了，就直接丢掉，
    // 否则会出现「搜索结果闪一下又变回全部名单」。
    const seq = ++loadSeq.current;
    try {
      setError(null);
      const [list, groupList] = await Promise.all([
        fetchListRef.current({ keyword: debouncedKeyword.trim() || undefined, groupId: groupId ?? undefined }),
        groupService.fetchGroups().catch(() => []),
      ]);
      if (seq !== loadSeq.current) return;
      setRows(list);
      setGroups(groupList);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(getErrorMessage(err));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [debouncedKeyword, groupId]);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    void load();
  }, [load, version, enabled]);

  /** 打开「改资料」：把这一行的信息铺进草稿 */
  const openEdit = (row: StudentRow) => {
    setEditing(row);
    setDraft(buildDraft(row));
  };

  const closeEdit = () => setEditing(null);

  /**
   * 勾选 / 取消一个身份。
   * 权限清单按「新身份的默认权限 + 之前手动多给的 - 之前手动收回的」重排，
   * 所以多加一个身份不会把他/她原来的权限顶掉。
   */
  const toggleDraftRole = (role: UserRole, checked: boolean) => {
    setDraft((current) => {
      const oldDefaults = defaultCapabilitiesForRoles(current.roles);
      const picked = checked ? [...current.roles, role] : current.roles.filter((item) => item !== role);
      // 2026-10-18（站长要）：勾上「超级管理员」= 拥有全部权限，界面上的身份也一并点亮（仍然可以单独取消）
      const pickedAll =
        checked && role === 'SUPER_ADMIN'
          ? Array.from(new Set([...picked, ...ROLE_PRIORITY]))
          : picked;
      // 用「身份优先级」排序（不要用界面上的列表：那是给勾选用的一组，
      // 里面不含已隐藏的老身份，会把它丢掉）
      const ordered = ROLE_PRIORITY.filter((key) => pickedAll.includes(key));
      const nextRoles = ordered.length ? ordered : (['USER'] as UserRole[]);
      const newDefaults = defaultCapabilitiesForRoles(nextRoles);

      const extra = current.permissions.filter((cap) => !oldDefaults.includes(cap));
      const revoked = oldDefaults.filter((cap) => !current.permissions.includes(cap));

      return {
        ...current,
        roles: nextRoles,
        permissions: Array.from(new Set([...newDefaults, ...extra])).filter((cap) => !revoked.includes(cap)),
      };
    });
  };

  const doSaveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const text = await save(editing, draft);
      setMessage(text);
      setEditing(null);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const openPassword = (row: StudentRow) => {
    setPwdTarget(row);
    setNewPwd('123456');
  };

  const doResetPassword = async () => {
    if (!pwdTarget) return;
    setBusy(true);
    try {
      const result = await userService.resetStudentPassword(pwdTarget.id, newPwd.trim() || undefined);
      setMessage(
        `${pwdTarget.name} 的密码已设为：${result.defaultPassword}（他/她原来的登录已失效，需要用新密码重新登录）`,
      );
      setPwdTarget(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const result = await userService.deleteStudent(deleting.id);
      setMessage(`已删除账号：${result.name}（${result.studentId}）`);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return {
    loading,
    error,
    setError,
    message,
    setMessage,
    /** 当前页的账号列表（学生页是学生，教师页是老师） */
    rows,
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
    closePassword: () => setPwdTarget(null),
    doResetPassword,

    deleting,
    closeDelete: () => setDeleting(null),
    openDelete: (row: StudentRow) => setDeleting(row),
    doDelete,

    createOpen,
    setCreateOpen,
  };
};

export default useAccountManagement;
