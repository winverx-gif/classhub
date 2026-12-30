import { MessageBar, MessageBarType, Stack } from '@fluentui/react';
import type { ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';

/**
 * 页面级权限守卫（2026-10-16 新增）。
 *
 * 为什么需要它：以前管理页只靠「左侧菜单按权限隐藏」挡人，但**菜单藏了 ≠ 进不去**——
 * 直接敲网址（或点收藏的旧链接）照样能把页面渲染出来，只是接口 403、页面里一片空。
 * 值日安排页就是这么被站长抓到的：拿测试账号直接访问 /duty，照样能打开。
 *
 * 用法（在 `App.tsx` 的路由上包一层）：
 *   <Route path="students" element={
 *     <RequireCapability capability="student:manage"><StudentManagement /></RequireCapability>
 *   } />
 *
 * ⚠️ 这只是**体验层**的提示：真正的权限判定始终在后端（service 层），前端藏不藏都拦不住接口。
 */
const RequireCapability = ({
  capability,
  anyOf,
  superAdminOnly = false,
  children,
}: {
  /** 需要这个能力码 */
  capability?: string;
  /** 或者：有其中任意一个能力码即可 */
  anyOf?: string[];
  /** 或者：只有超级管理员能看 */
  superAdminOnly?: boolean;
  children: ReactNode;
}) => {
  const { hasCap, isSuperAdmin } = useAuth();

  const allowed = superAdminOnly
    ? isSuperAdmin
    : anyOf && anyOf.length > 0
      ? anyOf.some((cap) => hasCap(cap))
      : !capability || hasCap(capability);

  if (allowed) return <>{children}</>;

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      <MessageBar messageBarType={MessageBarType.info}>
        你没有权限看这一页。如果这不对，找站长/班主任（超级管理员）给你加上对应的身份或权限。
      </MessageBar>
    </Stack>
  );
};

export default RequireCapability;
