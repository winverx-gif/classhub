/**
 * 统计小卡片（2026-12-08 抽成公共组件）
 *
 * 之前 Dashboard 和「我的小组」各写了一份，都是 Fluent 的 DocumentCard（纯白、方角、无阴影）——
 * 放在新的玻璃卡片中间就很突兀。现在统一成一个玻璃卡：同样的圆角/阴影/内边距，
 * 数字 26~28px，标签小灰字。
 */
import { Text } from '@fluentui/react';
import Avatar from './Avatar';

export interface StatCardProps {
  label: string;
  value: string;
  color?: string;
  hint?: string;
  /** 有头像时显示在数值上方（小组头像） */
  avatar?: string | null;
  avatarSquare?: boolean;
}

const StatCard = ({ label, value, color = '#323130', hint, avatar, avatarSquare = false }: StatCardProps) => (
  <div
    className="glass-card"
    style={{
      flex: 1,
      minWidth: 170,
      padding: '14px 16px 16px',
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}
  >
    <Text variant="small" styles={{ root: { color: '#605e5c', fontWeight: 600 } }}>
      {label}
    </Text>
    {avatar && <Avatar src={avatar} name={value} size={44} square={avatarSquare} />}
    <Text
      styles={{
        root: {
          fontSize: 26,
          fontWeight: 700,
          color,
          fontVariantNumeric: 'tabular-nums',
          lineHeight: '1.25',
        },
      }}
    >
      {value}
    </Text>
    {hint && (
      <Text variant="small" styles={{ root: { color: '#8a8886' } }}>
        {hint}
      </Text>
    )}
  </div>
);

export default StatCard;
