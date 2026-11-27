import { Stack } from '@fluentui/react';

/**
 * 积分条：以中线为 0，正分向右（绿）、负分向左（红），零分不显示。
 *
 * 2026-09-23 重写：以前用 left:50% / right:50% 两套写法，负分那条看起来跟正分站在同一边
 * （用户反馈「负分还在正半轴上」）。现在正负都只用 left 定位，算清楚就没有歧义了；
 * 同时给最少 1.5% 宽度，1 分也能看见一点红/绿。
 *
 * 2026-09-28 再做（站长反馈「-1 分的条看起来在正半轴」）：
 * 1. 判断本身是对的（负分画在中线左侧），但**轨道底色几乎看不见、中线也太淡**，
 *    负分那条紧贴中线左侧，一眼看过去像是「在中线右边」；
 * 2. 0 分也会画一小截（1.5%），同样容易被误读成正分。
 * 现在：左半格淡淡染红、右半格淡淡染绿、中线加深 —— 哪边是负的一眼就能分清；
 * 0 分不画条；条子再短也留 2%（约 4px），否则 -1 这种肉眼几乎看不到。
 */
const ScoreBar = ({ value, max }: { value: number; max: number }) => {
  const safeMax = max > 0 ? max : 0;
  const ratio = safeMax > 0 ? Math.min(Math.abs(value) / safeMax, 1) : 0;
  const hasValue = safeMax > 0 && value !== 0;
  const width = hasValue ? Math.max(ratio * 50, 2) : 0;
  const positive = value > 0;

  return (
    <Stack horizontal verticalAlign="center" styles={{ root: { width: '100%' } }}>
      <div
        title={hasValue ? `${positive ? '加分' : '扣分'} ${Math.abs(value)} 分` : '本周还没有积分'}
        style={{
          position: 'relative',
          flex: 1,
          height: 10,
          borderRadius: 5,
          border: '1px solid #edebe9',
          // 左半红 = 负分侧，右半绿 = 正分侧：哪边是负的不用猜
          background: 'linear-gradient(90deg, #fdf1f2 0%, #fdf1f2 50%, #f1f9f2 50%, #f1f9f2 100%)',
          overflow: 'hidden',
        }}
      >
        {hasValue && (
          <div
            style={{
              position: 'absolute',
              top: 1,
              bottom: 1,
              left: positive ? '50%' : `${50 - width}%`,
              width: `${width}%`,
              background: positive ? '#107c10' : '#a4262c',
              borderRadius: 4,
            }}
          />
        )}
        {/* 中线：负 / 正的分界（画在条子之后，保证不被盖住） */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            bottom: 0,
            width: 1,
            background: '#b3b0ad',
          }}
        />
      </div>
    </Stack>
  );
};

export default ScoreBar;
