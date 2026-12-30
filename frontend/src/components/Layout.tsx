import { Suspense, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  DefaultButton,
  Icon,
  IconButton,
  INavLink,
  INavLinkGroup,
  IRenderFunction,
  Nav,
  Panel,
  PanelType,
  Persona,
  PersonaSize,
  Separator,
  Stack,
  Text,
} from '@fluentui/react';
import { useAuth } from '../hooks/useAuth';
import { useNotification } from '../hooks/useNotification';
import { useOnline } from '../hooks/useOnline';import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import {
  roleLabel as roleLabelOf,
  homeworkCapability,
  HOMEWORK_SUBJECT_CODES,
} from '../utils/permissions';
import { useSocketStatus } from '../hooks/useSocket';
import NotificationToast from './NotificationToast';
import LoadingSpinner from './LoadingSpinner';
import PasswordReminder from './PasswordReminder';
import useIsMobile from '../hooks/useIsMobile';
import { formatDateTime } from '../utils/format';
import { resolveRoles, roleLabels } from '../utils/permissions';
import type { UserRole } from '../types';

interface NavItem {
  key: string;
  name: string;
  iconName: string;
  /** 2026-11-26：菜单分组（首页 / 班级内容 / 积分 / 工具 / 管理 / 我的） */
  group: NavGroupKey;
  /** 需要这个权限才显示（不填 = 所有登录用户都能看到） */
  capability?: string;
  /** 满足其中任意一个权限即可显示 */
  anyCapability?: string[];
  /** 只有超级管理员（站长 / 班主任）能看到的菜单 */
  superAdminOnly?: boolean;
  /** 2026-11-27：不在本站路由里的页面（自习室），点开新标签页 */
  newTab?: boolean;
}

type NavGroupKey = 'main' | 'class' | 'score' | 'tools' | 'admin' | 'mine';

/** 分组标题（main 不显示标题，直接放在最上面） */
const NAV_GROUP_LABEL: Record<NavGroupKey, string> = {
  main: '',
  class: '班级内容',
  score: '积分',
  tools: '工具',
  admin: '管理',
  mine: '我的',
};

const NAV_GROUP_ORDER: NavGroupKey[] = ['main', 'class', 'score', 'tools', 'admin', 'mine'];

/** 2026-12-25：记住侧栏分组有没有展开（站长要求「记忆选项卡展开/收回」） */
const NAV_GROUP_STORAGE_KEY = 'class-manager-nav-group-open';
const NAV_ADMIN_TOGGLED_STORAGE_KEY = 'class-manager-nav-admin-toggled';
const DEFAULT_NAV_GROUP_OPEN: Record<NavGroupKey, boolean> = {
  main: true,
  class: true,
  score: true,
  tools: true,
  admin: false,
  mine: true,
};

const readStoredNavGroupOpen = (): Record<NavGroupKey, boolean> => {
  try {
    const raw = window.localStorage.getItem(NAV_GROUP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NAV_GROUP_OPEN };
    const parsed = JSON.parse(raw) as Partial<Record<NavGroupKey, unknown>>;
    return NAV_GROUP_ORDER.reduce(
      (result, key) => ({
        ...result,
        [key]: typeof parsed[key] === 'boolean' ? (parsed[key] as boolean) : DEFAULT_NAV_GROUP_OPEN[key],
      }),
      { ...DEFAULT_NAV_GROUP_OPEN },
    );
  } catch {
    return { ...DEFAULT_NAV_GROUP_OPEN };
  }
};

const readStoredAdminToggled = (): boolean => {
  try {
    return window.localStorage.getItem(NAV_ADMIN_TOGGLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * pathname 应该高亮哪个菜单项（2026-12-10）
 * 取「最长的、pathname 等于它或以 `它/` 开头的」那一项 —— 子页面（/announcements/12）也能高亮父菜单。
 */
/** 组标题后面挂一个小圆点（当前页在这个收起的组里时用） */
const renderGroupHeaderWithDot: IRenderFunction<INavLinkGroup> = (props, defaultRender) => (
  <span className="nav-group-header-wrap">
    {defaultRender?.(props)}
    <span className="nav-group-dot" title="当前页面在这个分组里" />
  </span>
);

const navKeyForPath = (pathname: string): string => {
  if (pathname === '/') return '/';
  const matched = NAV_ITEMS.filter(
    (item) => item.key !== '/' && (pathname === item.key || pathname.startsWith(`${item.key}/`)),
  ).sort((a, b) => b.key.length - a.key.length);
  return matched[0]?.key ?? '';
};

/** 通知类型徽标 */
const NOTIFICATION_BADGE: Record<string, { text: string; color: string; background: string }> = {
  important: { text: '重要', color: '#ffffff', background: '#a80000' },
  // 2026-09-30（站长第 7、8 条）：账号登录提醒（含 IP / 归属地）单独一个标记
  security: { text: '安全', color: '#ffffff', background: '#a80000' },
  duty: { text: '值日', color: '#ffffff', background: '#0078d4' },
  homework: { text: '作业', color: '#ffffff', background: '#107c10' },
  score: { text: '积分', color: '#ffffff', background: '#107c10' },
  normal: { text: '通知', color: '#ffffff', background: '#a19f9d' },
};

const NAV_ITEMS: NavItem[] = [
  /* ===== 首页 ===== */
  { key: '/', name: '首页概览', iconName: 'Home', group: 'main' },

  /* ===== 班级内容：每天要看的 ===== */
  { key: '/announcements', name: '公告', iconName: 'Megaphone', group: 'class' },
  {
    key: '/homework',
    name: '作业布置',
    iconName: 'ReadingMode',
    group: 'class',
    // 「全部科目」或任何一科（语文课代表等）都看得到这个菜单
    anyCapability: ['homework:manage', ...HOMEWORK_SUBJECT_CODES.map((code) => homeworkCapability(code))],
  },
  { key: '/duty', name: '值日安排', iconName: 'Calendar', group: 'class', capability: 'duty:manage' },
  { key: '/mygroup', name: '我的小组', iconName: 'Group', group: 'class' },

  /* ===== 积分 ===== */
  { key: '/leaderboard', name: '排行榜', iconName: 'Trophy', group: 'score' },
  { key: '/scores', name: '积分管理', iconName: 'AddFavorite', group: 'score', capability: 'score:manage' },

  /* ===== 工具 ===== */
  // 2026-11-27：自习室（Vue 子应用，同一个域名下的 /study/，新标签页打开）
  { key: '/study', name: '自习室', iconName: 'Education', group: 'tools', newTab: true },
  { key: '/rollcall', name: '随机点名', iconName: 'Microphone', group: 'tools', capability: 'rollcall:use' },
  { key: '/feedback', name: '反馈', iconName: 'Feedback', group: 'tools' },

  /* ===== 管理：只有超管/管理员能看到，默认折叠 ===== */
  {
    key: '/groups',
    name: '小组管理',
    iconName: 'GroupedList',
    group: 'admin',
    anyCapability: ['group:manage', 'group:rename'],
  },
  { key: '/students', name: '学生管理', iconName: 'People', group: 'admin', capability: 'student:manage' },
  // 教师管理：只有超级管理员能进（按身份判断，不是可授权的权限码）
  { key: '/teachers', name: '教师管理', iconName: 'ContactInfo', group: 'admin', superAdminOnly: true },

  /* ===== 我的 ===== */
  // 2026-11-25：网站更新日志（所有人可看）
  { key: '/changelog', name: '更新日志', iconName: 'History', group: 'mine' },
  { key: '/profile', name: '个人中心', iconName: 'Contact', group: 'mine' },
];

/** 全局布局：左侧导航 + 顶部栏 + 内容区 */
const Layout = () => {
  const { user, logout, canAnnounce, hasCap } = useAuth();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearMine, clearAll, pushToast } =
    useNotification();
  const { connected } = useSocketStatus(Boolean(user));
  const navigate = useNavigate();
  const location = useLocation();
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  /** 手机上是不是打开了左侧菜单抽屉 */
  const [navOpen, setNavOpen] = useState(false);
  // 2026-11-26：分组展开状态。除「管理」外默认全展开；
  // 不传 isExpanded 时 Fluent 的分组默认是收起的，菜单会变成一排光秃秃的标题。
  const [groupOpen, setGroupOpen] = useState<Record<NavGroupKey, boolean>>(readStoredNavGroupOpen);
  /** 2026-12-10 修：在「管理」页时曾经强制展开、且禁止收起（怕把当前页藏起来）。
      结果是在管理页点过菜单后，这一组再也收不回去。现在记一个「用户手动开合过」的标记：
      没手动点过 → 在管理页自动展开；手动点过 → 完全听用户的。 */
  const [adminToggled, setAdminToggled] = useState(readStoredAdminToggled);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAV_GROUP_STORAGE_KEY, JSON.stringify(groupOpen));
    } catch {
      /* 无痕模式 / 存储被禁用时忽略，退化成不记忆 */
    }
  }, [groupOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAV_ADMIN_TOGGLED_STORAGE_KEY, adminToggled ? '1' : '0');
    } catch {
      /* 同上 */
    }
  }, [adminToggled]);
  /** 在线名单面板 */
  const [onlineOpen, setOnlineOpen] = useState(false);
  const isMobile = useIsMobile();
  const online = useOnline(Boolean(user));

  const navGroups = useMemo<INavLinkGroup[]>(() => {
    const canSee = (item: NavItem): boolean => {
      if (!user) return false;
      if (item.superAdminOnly && !resolveRoles(user).includes('SUPER_ADMIN')) return false;
      const perms = user.permissions ?? [];
      if (item.capability && !perms.includes(item.capability)) return false;
      if (item.anyCapability && !item.anyCapability.some((cap) => perms.includes(cap))) return false;
      return true;
    };

    const groups: INavLinkGroup[] = [];
    // 2026-11-26（学生反馈「侧边栏更复杂了」）：
    // 可见项少的时候（学生一般 7~9 项），组标题反而让菜单变长，直接平铺；
    // 只有项多的时候（管理员 12+ 项）才分组。
    const visibleItems = NAV_ITEMS.filter(canSee);
    const toLink = (item: NavItem): INavLink => ({
      key: item.key,
      name: item.name,
      iconProps: { iconName: item.iconName },
      // 自习室不在本站路由里：真正的 <a target="_blank">，新标签页打开
      // （以前用 onClick + window.open，一旦被拦或没触发，<a href=""> 就会把当前页重载成主站，
      //   表现就是“一点自习室就跳回主站”）
      // 2026-11-27：URL 带一个 from 参数 —— 换一个 URL 就等于绕过浏览器里可能残留的旧 HTML 缓存，
      // 否则改完代码要等最多 1 小时缓存过期才生效
      ...(item.newTab
        ? { url: `${item.key}/?from=classhub`, target: '_blank' }
        : { url: '', onClick: undefined }),
    });    const FLAT_THRESHOLD = 10;
    if (visibleItems.length <= FLAT_THRESHOLD) {
      return [{ links: visibleItems.map(toLink) }];
    }

    // 2026-11-26：当前正停留在「管理」组里的某一页时，这一组必须展开
    // 2026-12-10：改成前缀匹配 —— 以后管理组里加子页面（/students/123 这种）也能自动展开
    const isUnder = (base: string) =>
      location.pathname === base || location.pathname.startsWith(`${base}/`);
    const adminActive = NAV_ITEMS.some((item) => item.group === 'admin' && isUnder(item.key));
    /** 当前页属于哪个组（用来给「收起的组」标一个小圆点） */
    const activeGroupKey = NAV_ITEMS.find((item) => item.key === navKeyForPath(location.pathname))?.group;
    NAV_GROUP_ORDER.forEach((groupKey) => {
      const items = NAV_ITEMS.filter((item) => item.group === groupKey && canSee(item));
      if (items.length === 0) return;
      const links: INavLink[] = items.map(toLink);
      const adminExpanded = adminToggled ? groupOpen.admin : adminActive || groupOpen.admin;
      const expanded = groupKey === 'admin' ? adminExpanded : groupOpen[groupKey];
      // 组收起来了、但当前页面就在这一组里 → 标题右侧点一个小蓝点，提示「你在这里」
      const showActiveDot = !expanded && groupKey === activeGroupKey;
      groups.push({
        // 首页组不显示标题，免得顶上多一行字
        ...(NAV_GROUP_LABEL[groupKey] ? { name: NAV_GROUP_LABEL[groupKey] } : {}),
        links,
        isExpanded: expanded,
        ...(showActiveDot
          ? {
              // 复用 Fluent 默认的标题（箭头 + 点击开合），只在外面套一层，加一个圆点
              onRenderGroupHeader: renderGroupHeaderWithDot,
            }
          : {}),
        onHeaderClick: () => {
          // 用户手动点过组标题之后，就完全按用户的选择来（包括在管理页收起）
          if (groupKey === 'admin') setAdminToggled(true);
          setGroupOpen((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
        },
      });
    });
    return groups;
  }, [user, location.pathname, groupOpen, adminToggled]);

  const roleLabel = roleLabels(resolveRoles(user));

  /**
   * 当前菜单高亮哪一项（2026-12-10）
   * 以前直接用 location.pathname：进到 /announcements/12 这种子页面时，一个菜单都不亮。
   * 现在取「最长的、pathname 以它开头的」那个菜单项。
   */
  const selectedNavKey = useMemo(() => navKeyForPath(location.pathname), [location.pathname]);

  // 左侧导航内容（电脑上固定在左边，手机上装进抽屉，同一份内容）
  const navContent = (
    <>
      <Stack tokens={{ padding: '16px 16px 8px', childrenGap: 4 }}>
        <Text variant="large" styles={{ root: { fontWeight: 700, color: '#0078d4' } }}>
           ClassHub
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          示例班级
        </Text>
      </Stack>
      <Separator />
      <Nav
        groups={navGroups}
        selectedKey={selectedNavKey}
        onLinkClick={(event, item) => {
          // 自习室是新标签页打开的外链，交给它自己的 onClick 处理，不走路由
          if (item?.key === '/study') return;
          event?.preventDefault();
          if (item?.key) navigate(item.key);
          setNavOpen(false);
        }}
        styles={{
          root: { width: isMobile ? '100%' : 232 },
          link: { height: 40, lineHeight: '40px' },
        }}
      />
    </>
  );

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'transparent' }}>
      {/* 侧边导航：电脑上固定左侧，手机上收成抽屉（点左上角三横按钮打开） */}
      {isMobile ? (
        <Panel
          isOpen={navOpen}
          onDismiss={() => setNavOpen(false)}
          type={PanelType.custom}
          customWidth="248px"
          headerText="菜单"
          closeButtonAriaLabel="关闭"
        >
          {navContent}
        </Panel>
      ) : (
        <aside
          className="glass-shell"
          style={{
            width: 232,
            flexShrink: 0,
            borderRight: '1px solid #e2e8f0',
            overflowY: 'auto',
          }}
        >
          {navContent}
        </aside>
      )}

      {/* 主区域 */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          className="glass-shell"
          style={{
            height: 56,
            flexShrink: 0,
            borderBottom: '1px solid #e2e8f0',
            boxShadow: '0 1px 2px rgba(15, 34, 54, 0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: isMobile ? '0 10px' : '0 20px',
          }}
        >
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: isMobile ? 4 : 8 }}>
            {isMobile && (
              <IconButton
                iconProps={{ iconName: 'GlobalNavButton' }}
                title="打开菜单"
                ariaLabel="打开菜单"
                onClick={() => setNavOpen(true)}
              />
            )}
            <Text styles={{ root: { fontWeight: 600, whiteSpace: 'nowrap' } }}>
              {NAV_ITEMS.find((item) => item.key === location.pathname)?.name ?? 'ClassHub'}
            </Text>
            <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 4 }} title={connected ? '实时已连接' : '实时未连接'}>
              <Icon
                iconName={connected ? 'CircleFill' : 'CircleRing'}
                styles={{ root: { fontSize: 8, color: connected ? '#107c10' : '#a80000' } }}
              />
              {!isMobile && (
                <Text variant="small" styles={{ root: { color: connected ? '#107c10' : '#a80000' } }}>
                  {connected ? '实时已连接' : '实时未连接'}
                </Text>
              )}
            </Stack>

            {/* 在线人数：点一下看「谁在线」 */}
            <Stack
              horizontal
              verticalAlign="center"
              tokens={{ childrenGap: 4 }}
              role="button"
              tabIndex={0}
              title={`当前在线 ${online.count} 人（全班 ${online.total} 人）——点一下看在线名单`}
              onClick={() => {
                setOnlineOpen(true);
                void online.refresh();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  setOnlineOpen(true);
                  void online.refresh();
                }
              }}
              style={{ cursor: 'pointer', padding: '0 4px' }}
            >
              <Icon iconName="People" styles={{ root: { fontSize: 13, color: '#0078d4' } }} />
              {!isMobile && (
                <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
                  在线 {online.count}
                </Text>
              )}
            </Stack>
          </Stack>

          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: isMobile ? 6 : 12 }}>
            <Stack horizontal verticalAlign="center">
              <IconButton
                iconProps={{ iconName: unreadCount > 0 ? 'RingerSolid' : 'Ringer' }}
                title="通知"
                ariaLabel="通知"
                onClick={() => setIsPanelOpen(true)}
                // 2026-09-24 再调：不要一大块实心灰，改成「淡淡一层」的半透明底色，
                // 按钮也收紧到 32×32、圆角 6，看着更像常见的顶栏图标
                styles={{
                  root: {
                    width: 28,
                    height: 28,
                    borderRadius: 4,
                    padding: 0,
                    background: 'transparent',
                    border: 'none',
                  },
                  rootHovered: { background: 'rgba(0, 0, 0, 0.03)', borderRadius: 4 },
                  rootPressed: { background: 'rgba(0, 0, 0, 0.06)', borderRadius: 4 },
                  icon: { fontSize: 17 },
                }}
              />
              {unreadCount > 0 && (
                <span
                  style={{
                    background: '#a80000',
                    color: '#fff',
                    borderRadius: 10,
                    fontSize: 11,
                    padding: '1px 6px',
                    marginLeft: -6,
                  }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Stack>
            <Persona
              size={PersonaSize.size32}
              imageUrl={user?.avatarUrl ?? undefined}
              text={user?.name}
              hidePersonaDetails={isMobile}
              secondaryText={
                isMobile ? undefined : `${roleLabel}${user?.groupName ? ` · ${user.groupName}` : ''}`
              }
            />
            {isMobile ? (
              <IconButton
                iconProps={{ iconName: 'SignOut' }}
                title="退出登录"
                ariaLabel="退出登录"
                onClick={() => {
                  logout();
                  navigate('/login', { replace: true });
                }}
              />
            ) : (
              <DefaultButton
                text="退出"
                iconProps={{ iconName: 'SignOut' }}
                onClick={() => {
                  logout();
                  navigate('/login', { replace: true });
                }}
              />
            )}
          </Stack>
        </header>

        <main style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 12 : 24, overflowX: 'hidden' }}>
          <Suspense fallback={<LoadingSpinner label="正在加载页面…" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* 通知面板 */}
      <Panel
        isOpen={isPanelOpen}
        onDismiss={() => setIsPanelOpen(false)}
        type={PanelType.custom}
        customWidth={isMobile ? '100%' : '420px'}
        headerText="我的通知"
        closeButtonAriaLabel="关闭"
      >
        <Stack tokens={{ childrenGap: 12 }}>
          <Stack horizontal wrap horizontalAlign="end" tokens={{ childrenGap: 8 }}>
            {canAnnounce && (
              <DefaultButton
                text="预览弹窗效果"
                iconProps={{ iconName: 'LightningBolt' }}
                title="依次弹出一张重要公告（红）、一张值日公告（蓝）、一条积分变动（绿），只在本机预览，不会真的发出去"
                onClick={() => {
                  pushToast('明天上午 8:30 全班到操场集合，穿好校服（这是预览，不会真的发出去）', 'important', {
                    title: '📢 重要公告（预览）',
                  });
                  window.setTimeout(
                    () =>
                      pushToast('本周值日由第三组负责，室内 / 室外分工见「值日安排」（这是预览）', 'duty', {
                        title: '🕒 值日公告（预览）',
                      }),
                    900,
                  );
                  window.setTimeout(
                    () =>
                      pushToast('本组 张三 在「课堂积极发言」中 +2 分（他/她当前 15 分）（这是预览）', 'score', {
                        title: '积分变动（预览）',
                      }),
                    1800,
                  );
                }}
              />
            )}
            <DefaultButton text="全部标记已读" onClick={() => void markAllAsRead()} disabled={unreadCount === 0} />
          </Stack>

          {/* 清空通知：自己的谁都能清；全班的要「清空全部通知」权限 */}
          <Stack horizontal wrap horizontalAlign="end" tokens={{ childrenGap: 8 }}>
            <DefaultButton
              text="清空我的通知"
              iconProps={{ iconName: 'Delete' }}
              disabled={notifications.length === 0}
              title="只清掉你自己看到这些通知，别人不受影响"
              onClick={async () => {
                if (!(await confirmDialog({ title: '清空我的通知', message: `确认清空你自己的 ${notifications.length} 条通知吗？清空后不能恢复。`, confirmText: '清空', danger: true }))) return;
                try {
                  const deleted = await clearMine();
                  pushToast(`已清空你的 ${deleted} 条通知`, 'success');
                } catch (err) {
                  pushToast(getErrorMessage(err), 'error');
                }
              }}
            />
            {hasCap('notification:clear') && (
              <DefaultButton
                text="清空全班通知"
                iconProps={{ iconName: 'Delete' }}
                styles={{ root: { color: '#a80000' } }}
                title="需要「清空全部通知」权限（超级管理员默认有）"
                onClick={async () => {
                  const okAll = await confirmDialog({
                    title: '清空全班通知',
                    message:
                      '确认清空【全班所有人】的通知吗？\n\n所有人的铃铛都会被清空，清空后不能恢复。\n（积分记录、公告、学生数据都不会被删，只是通知记录没了）',
                    confirmText: '清空',
                    danger: true,
                  });
                  if (!okAll) return;
                  try {
                    const deleted = await clearAll();
                    pushToast(`已清空全班通知，共 ${deleted} 条`, 'success');
                  } catch (err) {
                    pushToast(getErrorMessage(err), 'error');
                  }
                }}
              />
            )}
          </Stack>
          {notifications.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无通知</Text>}
          {notifications.map((item) => {
            const badge = NOTIFICATION_BADGE[item.type] ?? NOTIFICATION_BADGE.normal;
            return (
              <div
                key={item.id}
                onClick={() => {
                  void markAsRead(item.id);
                  // 2026-09-24：公告类通知点一下就进那条公告的详情页
                  if (item.announcementId) {
                    setIsPanelOpen(false);
                    navigate(`/announcements/${item.announcementId}`);
                  }
                }}
                style={{
                  padding: 12,
                  background: item.read ? '#faf9f8' : '#eff6fc',
                  borderLeft: `3px solid ${badge.background}`,
                  cursor: 'pointer',
                  borderRadius: 2,
                }}
              >
                <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }}>
                  <span
                    style={{
                      fontSize: 10,
                      padding: '1px 6px',
                      borderRadius: 8,
                      color: badge.color,
                      background: badge.background,
                      flexShrink: 0,
                    }}
                  >
                    {badge.text}
                  </span>
                  <Text styles={{ root: { fontWeight: item.read ? 400 : 600 } }}>{item.message}</Text>
                </Stack>
                <div style={{ paddingLeft: 4 }}>
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    {formatDateTime(item.createdAt)}
                  </Text>
                </div>
              </div>
            );
          })}
        </Stack>
      </Panel>

      {/* 在线名单（点顶栏的「在线 N」打开） */}
      <Panel
        isOpen={onlineOpen}
        onDismiss={() => setOnlineOpen(false)}
        type={PanelType.custom}
        customWidth={isMobile ? '100%' : '380px'}
        headerText={`当前在线（${online.count} / ${online.total} 人）`}
        closeButtonAriaLabel="关闭"
      >
        <Stack tokens={{ childrenGap: 10 }}>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            这里显示的是「现在正开着网站」的人。关掉网页后，一般几十秒内就会从名单里消失。
          </Text>
          <DefaultButton
            text="刷新名单"
            iconProps={{ iconName: 'Refresh' }}
            styles={{ root: { alignSelf: 'flex-end' } }}
            onClick={() => void online.refresh()}
          />
          {online.users.length === 0 && (
            <Text styles={{ root: { color: '#605e5c' } }}>暂时没有人在线</Text>
          )}
          {online.users.map((item) => (
            <Stack
              key={item.id}
              horizontal
              horizontalAlign="space-between"
              verticalAlign="center"
              tokens={{ childrenGap: 8 }}
              styles={{ root: { padding: '6px 10px', background: '#faf9f8', borderRadius: 4 } }}
            >
              <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
                <Icon iconName="CircleFill" styles={{ root: { fontSize: 8, color: '#107c10' } }} />
                <Text>{item.name}</Text>
                {item.groupName && (
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    {item.groupName}
                  </Text>
                )}
              </Stack>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                {roleLabelOf(item.role)}
              </Text>
            </Stack>
          ))}
        </Stack>
      </Panel>

      <NotificationToast
        onToastClick={(toast) => {
          if (toast.notificationId) void markAsRead(toast.notificationId);
          // 2026-09-24：只要是公告类通知（普通 / 重要 / 值日 / 作业），点一下直接进公告详情页
          // （以前只跳到公告列表，还得自己找那一条）
          if (toast.announcementId) {
            navigate(`/announcements/${toast.announcementId}`);
          } else if (
            toast.category === 'important' ||
            toast.category === 'duty' ||
            toast.category === 'homework'
          ) {
            navigate('/announcements');
          } else {
            setIsPanelOpen(true);
          }
        }}
      />

      {/* 还在用默认密码时提醒他/她改掉 */}
      <PasswordReminder />
    </div>
  );
};

export default Layout;
