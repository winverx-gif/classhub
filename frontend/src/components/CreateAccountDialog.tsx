import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  Dropdown,
  IDropdownOption,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useEffect, useState } from 'react';
import * as userService from '../services/userService';
import { getErrorMessage } from '../services/api';
import RolePermissionPicker from './RolePermissionPicker';
import { SUBJECT_OPTIONS } from '../utils/constants';
import { defaultCapabilitiesForRoles } from '../utils/permissions';
import type { Group, TeacherSubject, UserRole } from '../types';

const DEFAULT_PASSWORD = '123456';
const randomPassword = () => Math.random().toString(36).slice(2, 8);

const SUBJECT_DROPDOWN: IDropdownOption[] = SUBJECT_OPTIONS.map((item) => ({
  key: item.key,
  text: item.text,
}));

interface Props {
  isOpen: boolean;
  /**
   * student = 新建学生（在「学生管理」页打开）
   * teacher = 新建老师（在「教师管理」页打开，这一页只有超级管理员能进）
   */
  mode: 'student' | 'teacher';
  /** 学生可以顺手选个小组（老师不需要） */
  groups?: Group[];
  onDismiss: () => void;
  onCreated: (account: { name: string; studentId: string; defaultPassword: string }) => void;
}

/**
 * 新建账号弹窗（学生 / 老师共用一个组件，靠 mode 区分）：
 *   · 学生：姓名、学号（可留空自动 S001）、密码、小组、身份和权限
 *   · 老师：学科（用来生成默认姓名「语文老师」）、姓名（可留空）、工号（可留空自动 T001）、密码、身份和权限
 * 权限部分完全沿用「学生那一套」（同一套能力码），老师那边只是换成教师版的名称。
 */
const CreateAccountDialog = ({ isOpen, mode, groups = [], onDismiss, onCreated }: Props) => {
  const isTeacher = mode === 'teacher';

  const [name, setName] = useState('');
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState(DEFAULT_PASSWORD);
  const [subject, setSubject] = useState<TeacherSubject>('CHINESE');
  const [groupId, setGroupId] = useState<number | null>(null);
  const [roles, setRoles] = useState<UserRole[]>(['USER']);
  const [permissions, setPermissions] = useState<string[]>(defaultCapabilitiesForRoles(['USER']));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 每次打开都恢复成初始状态，免得看到上一次填的内容
  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setLoginName('');
    setPassword(DEFAULT_PASSWORD);
    setSubject('CHINESE');
    setGroupId(null);
    setRoles(['USER']);
    setPermissions(defaultCapabilitiesForRoles(['USER']));
    setError(null);
    setBusy(false);
  }, [isOpen]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const defaults = defaultCapabilitiesForRoles(roles);
      const created = await userService.createAccount({
        isTeacher,
        subject: isTeacher ? subject : null,
        name: name.trim() || undefined,
        loginName: loginName.trim() || undefined,
        password: password.trim() || undefined,
        groupId: isTeacher ? null : groupId,
        roles,
        // 比身份自带多的 = 额外授予；身份自带里被取消的 = 收回
        permissions: permissions.filter((cap) => !defaults.includes(cap)),
        deniedPermissions: defaults.filter((cap) => !permissions.includes(cap)),
      });
      onCreated(created);
      onDismiss();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      hidden={!isOpen}
      onDismiss={onDismiss}
      minWidth={640}
      dialogContentProps={{
        type: DialogType.normal,
        title: isTeacher ? '添加教师' : '添加学生',
        subText: isTeacher
          ? '填学科和姓名（姓名可留空），再给他/她勾身份和权限。老师不参加小组、积分和排行榜。'
          : '填姓名、学号（可留空自动编号），再勾身份和权限；学生默认密码是 123456。',
      }}
      styles={{ main: { maxWidth: 760 } }}
      modalProps={{ isBlocking: false }}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}

        {isTeacher && (
          <Dropdown
            label="学科（用来生成默认姓名，例如「语文老师」）"
            options={SUBJECT_DROPDOWN}
            selectedKey={subject}
            onChange={(_e, option) => setSubject((option?.key as TeacherSubject) ?? 'CHINESE')}
          />
        )}

        <TextField
          label="姓名（可以不填）"
          placeholder={
            isTeacher
              ? `留空就用「${SUBJECT_OPTIONS.find((item) => item.key === subject)?.text}老师」`
              : '留空就用下面的学号当姓名'
          }
          value={name}
          onChange={(_e, value) => setName(value ?? '')}
        />

        <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
          <TextField
            label={isTeacher ? '登录账号（工号，可留空）' : '学号（可留空）'}
            placeholder={isTeacher ? '留空自动生成 T001' : '留空自动生成 S001'}
            value={loginName}
            onChange={(_e, value) => setLoginName(value ?? '')}
            styles={{ root: { width: 240 } }}
          />
          <TextField
            label="初始密码（至少 6 位）"
            value={password}
            onChange={(_e, value) => setPassword(value ?? '')}
            styles={{ root: { width: 220 } }}
          />
          <DefaultButton
            text="随机生成"
            iconProps={{ iconName: 'Refresh' }}
            styles={{ root: { marginBottom: 1 } }}
            onClick={() => setPassword(randomPassword())}
          />
        </Stack>

        {!isTeacher && (
          <Dropdown
            label="所属小组（可以之后再调）"
            placeholder="未分组"
            options={[{ key: 0, text: '（未分组）' }, ...groups.map((group) => ({ key: group.id, text: group.name }))]}
            selectedKey={groupId ?? 0}
            onChange={(_e, option) => setGroupId(option?.key ? Number(option.key) : null)}
          />
        )}

        <Separator />

        <RolePermissionPicker
          teacher={isTeacher}
          roles={roles}
          permissions={permissions}
          onChange={({ roles: nextRoles, permissions: nextPermissions }) => {
            setRoles(nextRoles);
            setPermissions(nextPermissions);
          }}
          hint={
            isTeacher
              ? '老师账号同样能同时拥有多个身份（例如「管理员 + 积分管理员」），权限自动叠加；「课代表」那一组在教师版里叫「作业管理（按科目）」。'
              : '一个人可以同时拥有多个身份（例如「语文课代表 + 小组长」），权限自动叠加。'
          }
        />
      </Stack>
      <DialogFooter>
        <PrimaryButton
          text={busy ? '创建中…' : isTeacher ? '创建老师账号' : '创建学生账号'}
          disabled={busy}
          onClick={() => void submit()}
        />
        <DefaultButton text="取消" onClick={onDismiss} />
      </DialogFooter>
    </Dialog>
  );
};

export default CreateAccountDialog;
