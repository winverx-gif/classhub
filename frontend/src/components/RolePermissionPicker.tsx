import { Checkbox, Icon, Stack, Text } from '@fluentui/react';
import { useMemo, useState } from 'react';
import {
  CAPABILITY_GROUP_ITEMS,
  ROLE_GROUPS,
  ROLE_OPTIONS,
  ROLE_PRIORITY,
  TEACHER_ROLE_OPTIONS,
  UNGROUPED_CAPABILITIES,
  defaultCapabilitiesForRoles,
  isCapabilityDerived,
  isCapabilityEffectivelyOn,
  isGroupedRole,
  roleGroupText,
  type CapabilityItem,
  defaultCapabilities,
  toggleHomeworkSubject,
} from '../utils/permissions';
import type { UserRole } from '../types';

interface Props {
  /** 当前勾选的身份（可多个） */
  roles: UserRole[];
  /** 当前勾选的权限（角色默认 + 额外授予 - 取消的，最终生效的那一份） */
  permissions: string[];
  onChange: (next: { roles: UserRole[]; permissions: string[] }) => void;
  /** true = 用「教师版」身份名称（管理员 / 积分管理员 / 只读用户…） */
  teacher?: boolean;
  /** 顶部说明文字 */
  hint?: string;
}

/**
 * 身份 + 权限选择器（学生管理和教师管理共用）。
 *
 * 权限表本身完全一样（同一套能力码），只有显示的名称分学生版 / 教师版：
 * 老师不可能被叫「积分员 / 课代表 / 小组长」，所以教师版统一叫「XX 管理员」。
 */
const RolePermissionPicker = ({ roles, permissions, onChange, teacher = false, hint }: Props) => {
  const [expanded, setExpanded] = useState<string[]>(['announcement']);
  const roleOptions = teacher ? TEACHER_ROLE_OPTIONS : ROLE_OPTIONS;
  /** 身份的父项（「课代表」）默认展开，一眼能看到 9 个科目课代表 */
  const [expandedRoles, setExpandedRoles] = useState<string[]>(ROLE_GROUPS.map((group) => group.key));

  const defaults = useMemo(() => defaultCapabilitiesForRoles(roles), [roles]);

  /** 勾 / 取消一个身份：权限清单按「新身份默认 + 手动多给的 - 手动收回的」重排 */
  const toggleRole = (role: UserRole, checked: boolean) => {
    const oldDefaults = defaultCapabilitiesForRoles(roles);
    const picked = checked ? [...roles, role] : roles.filter((item) => item !== role);
      // 2026-10-18（站长要）：勾上「超级管理员」= 拥有全部权限，界面上的身份也一并点亮（仍然可以单独取消）
      const pickedAll =
        checked && role === 'SUPER_ADMIN'
          ? Array.from(new Set([...picked, ...ROLE_PRIORITY]))
          : picked;
    // 用「身份优先级」排序（界面上的列表只含可勾选项，不含已隐藏的老身份）
    const ordered = ROLE_PRIORITY.filter((key) => pickedAll.includes(key));
    const nextRoles = ordered.length ? ordered : (['USER'] as UserRole[]);
    const newDefaults = defaultCapabilitiesForRoles(nextRoles);

    const extra = permissions.filter((cap) => !oldDefaults.includes(cap));
    const revoked = oldDefaults.filter((cap) => !permissions.includes(cap));
    const nextPermissions = Array.from(new Set([...newDefaults, ...extra])).filter(
      (cap) => !revoked.includes(cap),
    );

    onChange({ roles: nextRoles, permissions: nextPermissions });
  };

  const toggleCapability = (key: string, checked: boolean) =>
    onChange({
      roles,
      permissions: checked ? [...permissions, key] : permissions.filter((item) => item !== key),
    });

  const renderCapability = (cap: CapabilityItem) => {
    const fromRole = defaults.includes(cap.key);
    const derived = isCapabilityDerived(cap.key, permissions);
    const checked = isCapabilityEffectivelyOn(cap.key, permissions);
    const revoked = fromRole && !checked;
    return (
      <Checkbox
        key={cap.key}
        label={`${cap.text}${fromRole ? (revoked ? '（身份自带 · 已取消）' : '（身份自带）') : ''}${derived ? '（含在「全部科目」里）' : ''}`}
        title={derived ? '已被上面的「作业布置（全部科目）」包含，不用单独勾' : cap.description}
        checked={checked}
        onChange={(_e, next) => toggleCapability(cap.key, Boolean(next))}
      />
    );
  };

  const renderRole = (role: { key: UserRole; text: string; description: string }) => (
    <Checkbox
      key={role.key}
      label={role.text}
      title={role.description}
      checked={roles.includes(role.key)}
      onChange={(_e, checked) => toggleRole(role.key, Boolean(checked))}
    />
  );

  // 「课代表」是个可展开的父项（和权限里的「公告管理」一个样子），
  // 展开后才是「课代表（全部科目）」+ 9 个科目课代表
  const mainRoles = roleOptions.filter((item) => !isGroupedRole(item.key));
  const roleGroups = ROLE_GROUPS.map((group) => ({
    ...group,
    items: roleOptions.filter((item) => group.roles.includes(item.key)),
  })).filter((group) => group.items.length > 0);

  return (
    <Stack tokens={{ childrenGap: 10 }}>
      <Stack tokens={{ childrenGap: 4 }}>
        <Text styles={{ root: { fontWeight: 600 } }}>身份（可以同时勾选多个）</Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {hint ??
            '一个人可以同时拥有多个身份：比如既是「小组长」又是「超级管理员」。勾上新的不会影响原来的权限，多个身份的权限会自动叠加。'}
        </Text>
        {mainRoles.map(renderRole)}
        {roleGroups.map((group) => {
          const isOpen = expandedRoles.includes(group.key);
          const picked = group.items.filter((item) => roles.includes(item.key)).length;
          return (
            <Stack key={group.key} tokens={{ childrenGap: 2 }} styles={{ root: { marginTop: 4 } }}>
              <Stack
                horizontal
                verticalAlign="center"
                tokens={{ childrenGap: 6 }}
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() =>
                  setExpandedRoles((prev) =>
                    isOpen ? prev.filter((key) => key !== group.key) : [...prev, group.key],
                  )
                }
              >
                <Icon
                  iconName={isOpen ? 'ChevronDown' : 'ChevronRight'}
                  styles={{ root: { fontSize: 12, color: '#0078d4' } }}
                />
                <Text styles={{ root: { fontWeight: 600 } }}>{roleGroupText(group, teacher)}</Text>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  已勾 {picked}/{group.items.length} 项 —— 点一下展开逐项勾选
                </Text>
              </Stack>
              {isOpen && (
                <Stack tokens={{ childrenGap: 2 }} styles={{ root: { marginLeft: 20 } }}>
                  {group.selectAllLabel && (
                      <Checkbox
                        label={`${group.selectAllLabel}（共 ${group.items.length} 项）`}
                        checked={group.items.every((role) => roles.includes(role.key))}
                        onChange={(_e, checked) => {
                          const nextRoles = new Set(roles);
                          const nextCaps = new Set(permissions);
                          group.items.forEach((role) => {
                            if (checked) {
                              nextRoles.add(role.key);
                              defaultCapabilities(role.key).forEach((cap) => nextCaps.add(cap));
                            } else {
                              nextRoles.delete(role.key);
                              defaultCapabilities(role.key).forEach((cap) => nextCaps.delete(cap));
                            }
                          });
                          onChange({
                            roles: ROLE_PRIORITY.filter((role) => nextRoles.has(role)),
                            permissions: Array.from(nextCaps),
                          });
                        }}
                      />
                    )}
                    {group.items.map(renderRole)}
                </Stack>
              )}
            </Stack>
          );
        })}
      </Stack>

      <Stack tokens={{ childrenGap: 4 }}>
        <Text styles={{ root: { fontWeight: 600 } }}>权限（勾上 = 允许他/她做这件事）</Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          默认已经按上面选的身份把权限勾好了；标着「身份自带」的就是这些身份本来就能做的。
          想收回就取消勾选，想多给就补勾上。
        </Text>

        {UNGROUPED_CAPABILITIES.map(renderCapability)}

        {CAPABILITY_GROUP_ITEMS.map((group) => {
          const isOpen = expanded.includes(group.key);
          const checkedCount = group.items.filter((item) => isCapabilityEffectivelyOn(item.key, permissions)).length;
          return (
            <Stack key={group.key} tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 4 } }}>
              <Stack
                horizontal
                verticalAlign="center"
                tokens={{ childrenGap: 6 }}
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() =>
                  setExpanded((prev) =>
                    isOpen ? prev.filter((key) => key !== group.key) : [...prev, group.key],
                  )
                }
              >
                <Icon
                  iconName={isOpen ? 'ChevronDown' : 'ChevronRight'}
                  styles={{ root: { fontSize: 12, color: '#0078d4' } }}
                />
                <Text styles={{ root: { fontWeight: 600 } }}>{group.label}</Text>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  已勾 {checkedCount}/{group.items.length} 项 —— 点一下展开逐项勾选
                </Text>
              </Stack>
              {isOpen && (
                <Stack tokens={{ childrenGap: 4 }} styles={{ root: { marginLeft: 20 } }}>
                  {group.selectAllLabel && (
                        <Checkbox
                          label={`${group.selectAllLabel}（共 ${group.items.length} 项）`}
                          checked={group.items.every((item) =>
                            isCapabilityEffectivelyOn(item.key, permissions),
                          )}
                          onChange={(_e, checked) =>
                            onChange({
                              roles,
                              permissions: Array.from(
                                new Set(
                                  checked
                                    ? [...permissions, ...group.items.map((item) => item.key)]
                                    : permissions.filter(
                                        (item) => !group.items.some((g) => g.key === item),
                                      ),
                                ),
                              ),
                            })
                          }
                        />
                      )}
                      {group.items.map(renderCapability)}
                </Stack>
              )}
            </Stack>
          );
        })}
      </Stack>
    </Stack>
  );
};

export default RolePermissionPicker;
