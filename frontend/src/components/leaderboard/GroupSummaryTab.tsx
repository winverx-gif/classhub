import { DefaultButton, Stack, Text } from '@fluentui/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SCORE_ASPECTS, SCORE_STAR_RULES, scoreStarLevel } from '../../utils/constants';
import { scoreColor } from '../../utils/format';
import type { GroupLeaderboardRow } from '../../types';

interface Props {
  /** 和「小组排行榜」同一份数据（已排好序、带名次） */
  groupRows: GroupLeaderboardRow[];
  /** 当前登录用户的小组 id，用来高亮「我的组」 */
  userGroupId?: number | null;
  /** 2026-12-25：开机脚本用 ?present=1 直接铺满，不依赖浏览器全屏 API 的用户手势 */
  autoPresent?: boolean;
}

/**
 * 周汇总表（2026-12-16 新增）
 *
 * 照着后黑板左侧那张「班级小组量化考核周汇总表」做：
 *   排名 / 组别 / 纪律 / 卫生 / 课堂 / 学业 / 活动 / 本周均分 / 星级等级
 *   · 只有「本周均分」是**平均分**（小组本周总分 ÷ 小组人数），
 *     其他方面列都是**原始总分**（2026-12-16 深夜站长修正）；本站不设基础分；
 *   · 排名直接用「小组排行榜」算好的名次，口径完全一致；
 *   · 星级按本周平均分评（8→5星、6→4星、4→3星、2→2星、其余1星），规则见 utils/constants.ts；
 *   · 右上角「全屏展示」把这张表铺满屏幕（Esc 退出），方便投到教室大屏 / 投影。
 *
 * 数据随积分操作实时更新（由 Leaderboard 页面依赖 realtimeVersion 重新拉取）。
 */
const GroupSummaryTab = ({ groupRows, userGroupId, autoPresent = false }: Props) => {
  /** 2026-12-25：全屏 / 展示舞台。背景画在舞台层上，卡片保留毛玻璃；不再把卡片本身设成全屏元素。 */
  const stageRef = useRef<HTMLDivElement>(null);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [autoPresenting, setAutoPresenting] = useState(autoPresent);
  /** 2026-12-25：排名变化动画（FLIP）：记录上一次每行的位置 */
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());
  const prevTopsRef = useRef<Map<number, number>>(new Map());
  const moveTimerRef = useRef<number | null>(null);
  const [movedIds, setMovedIds] = useState<Set<number>>(new Set());
  const presenting = nativeFullscreen || autoPresenting;

  useEffect(() => {
    const sync = () => setNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (autoPresent) setAutoPresenting(true);
  }, [autoPresent]);

  const exitAutoPresent = () => {
    setAutoPresenting(false);
    // 去掉地址栏里的 present=1，刷新后不会被再次强制全屏；保留 tab=summary
    const url = new URL(window.location.href);
    url.searchParams.delete('present');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  };

  useEffect(() => {
    if (!autoPresenting) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exitAutoPresent();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [autoPresenting]);

  const toggleFullscreen = async () => {
    // 自动展示模式（开机脚本）：点按钮或按 Esc 先退出舞台，再点才进浏览器原生全屏
    if (autoPresenting) {
      exitAutoPresent();
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
        return;
      }
    } catch {
      // 浏览器 / 教室电脑禁掉全屏时，退化成普通窗口内的舞台铺满
    }
    setAutoPresenting(true);
  };

  /** 记录每行位置，数据变动后让换了位置的行平滑移动到新位置（排名变化的 FLIP 动画） */
  useLayoutEffect(() => {
    // 先清掉上一次动画留下的 transform，再量新位置，避免旧动画干扰
    rowRefs.current.forEach((element) => {
      element.style.transition = 'none';
      element.style.transform = '';
    });

    const newTops = new Map<number, number>();
    groupRows.forEach((row) => {
      const element = rowRefs.current.get(row.groupId);
      if (element) newTops.set(row.groupId, element.getBoundingClientRect().top);
    });

    if (prevTopsRef.current.size > 0) {
      const moved = new Set<number>();
      newTops.forEach((top, id) => {
        const previous = prevTopsRef.current.get(id);
        if (previous === undefined || Math.abs(previous - top) < 0.5) return;
        moved.add(id);
        const element = rowRefs.current.get(id);
        if (!element) return;
        element.style.transition = 'none';
        element.style.transform = `translateY(${previous - top}px)`;
        // 强制浏览器先落一下「起点」位置，再开始过渡
        void element.offsetHeight;
        element.style.transition = 'transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1)';
        element.style.transform = 'translateY(0)';
      });

      if (moved.size > 0) {
        setMovedIds(moved);
        if (moveTimerRef.current !== null) window.clearTimeout(moveTimerRef.current);
        moveTimerRef.current = window.setTimeout(() => {
          rowRefs.current.forEach((element) => {
            element.style.transition = '';
            element.style.transform = '';
          });
          setMovedIds(new Set());
          moveTimerRef.current = null;
        }, 900);
      }
    }
    prevTopsRef.current = newTops;
  }, [groupRows]);

  useEffect(
    () => () => {
      if (moveTimerRef.current !== null) window.clearTimeout(moveTimerRef.current);
      rowRefs.current.forEach((element) => {
        element.style.transition = '';
        element.style.transform = '';
      });
    },
    [],
  );

  const setRowRef = (groupId: number) => (element: HTMLTableRowElement | null) => {
    if (element) rowRefs.current.set(groupId, element);
    else rowRefs.current.delete(groupId);
  };

  /** 有「其他」的分数才显示这一列；平时是隐藏的，不打扰五列的表 */
  const hasOther = groupRows.some((row) => (row.aspects?.other ?? 0) !== 0);
  const aspectColumns = [
    ...SCORE_ASPECTS,
    ...(hasOther ? [{ key: 'other' as const, label: '其他' }] : []),
  ];
  const starRuleText = `${SCORE_STAR_RULES.map((rule) => `${rule.min} 分及以上 ${rule.stars} 星`).join('，')}，其余 1 星`;

  return (
    <Stack tokens={{ childrenGap: 10, padding: '12px 0' }}>
      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        照着后黑板的「班级小组量化考核周汇总表」做的：
        只有<strong>本周均分</strong>是平均分（小组本周总分 ÷ 小组人数），
        纪律 / 卫生 / 课堂 / 学业 / 活动各列显示<strong>原始总分</strong>；<strong>不设基础分</strong>。
        排名和「小组排行榜」一致（平均分 → 总分 → 扣分少 → 组名）。
        点右上角「全屏展示」可以铺满屏幕，保留背景和毛玻璃效果，按 Esc 退出。
      </Text>

      {/* 2026-12-25：全屏 / 自动展示时铺满的是「舞台」；舞台自带背景，卡片仍是毛玻璃 */}
      <div
        ref={stageRef}
        className={`score-summary-stage${presenting ? ' is-presenting' : ''}`}
      >
      <div className="glass-card score-summary-card">
        <div className="score-summary-toolbar">
          <div>
            <div className="score-summary-title">班级小组量化考核 · 周汇总表</div>
            <div className="score-summary-subtitle">
              本周（未结算）· {groupRows.length} 个小组 · 方面得分为原始总分 · 本周均分为平均分
            </div>
          </div>
          <DefaultButton
            text={presenting ? '退出全屏' : '全屏展示'}
            iconProps={{ iconName: presenting ? 'BackToWindow' : 'FullScreen' }}
            title="投到教室大屏 / 投影时点这里，按 Esc 可退出"
            onClick={() => void toggleFullscreen()}
          />
        </div>

        <div className="score-summary-scroll">
          <table className="score-summary-table">
            <thead>
              <tr>
                <th scope="col">排名</th>
                <th scope="col">组别</th>
                {aspectColumns.map((column) => (
                  <th key={column.key} scope="col">
                    {column.label}得分
                  </th>
                ))}
                <th scope="col">本周均分</th>
                <th scope="col">星级等级</th>
              </tr>
            </thead>
            <tbody>
              {groupRows.length === 0 ? (
                <tr>
                  <td colSpan={aspectColumns.length + 4} className="score-summary-empty">
                    还没有小组或积分记录
                  </td>
                </tr>
              ) : (
                groupRows.map((row) => {
                  const isMine = userGroupId !== null && userGroupId !== undefined && row.groupId === userGroupId;
                  const count = row.memberCount;
                  const overallAverage = count > 0 ? row.score / count : 0;
                  const starLevel = count > 0 ? scoreStarLevel(overallAverage) : 0;
                  const stars = starLevel > 0 ? '★'.repeat(starLevel) + '☆'.repeat(5 - starLevel) : '—';
                  const rowClass =
                    [isMine ? 'is-mine' : '', movedIds.has(row.groupId) ? 'is-rank-moved' : '']
                      .filter(Boolean)
                      .join(' ') || undefined;
                  return (
                    <tr key={row.groupId} ref={setRowRef(row.groupId)} className={rowClass}>
                      <td className={`score-summary-rank${row.rank <= 3 ? ' is-top' : ''}`}>
                        {row.rank}
                      </td>
                      <th scope="row" className="score-summary-group">
                        {row.groupName}
                        <span className="score-summary-group-members">{count} 人</span>
                        {isMine && <span className="score-summary-mine-tag">我的组</span>}
                      </th>
                      {aspectColumns.map((column) => {
                        const aspectTotal = row.aspects?.[column.key] ?? 0;
                        return (
                          <td
                            key={column.key}
                            style={{ color: count > 0 ? scoreColor(aspectTotal) : '#a19f9d' }}
                          >
                            {count > 0 ? aspectTotal : '—'}
                          </td>
                        );
                      })}
                      <td
                        className="score-summary-total"
                        style={{ color: count > 0 ? scoreColor(overallAverage) : '#a19f9d' }}
                      >
                        {count > 0 ? overallAverage.toFixed(2) : '—'}
                      </td>
                      <td>
                        <span
                          className="score-summary-stars"
                          title={starLevel > 0 ? `${starLevel} 星` : '暂无'}
                          aria-label={`${starLevel} 星`}
                        >
                          {stars}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="score-summary-note">
          本周均分 = 小组本周总分 ÷ 小组人数；纪律 / 卫生 / 课堂 / 学业 / 活动列是原始总分。
          排名规则同「小组排行榜」。
          本周均分：{starRuleText}。
          {hasOther
            ? '「其他」列是还没归类的旧记录，到「常用事由管理」里给对应事由选一下方面就会挪过去。'
            : ''}
        </div>
      </div>
      </div>
    </Stack>
  );
};

export default GroupSummaryTab;
