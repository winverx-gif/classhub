import { Text } from '@fluentui/react';
import { formatScore, scoreColor } from '../utils/format';

/** 积分展示：正数绿色 #107c10，负数红色 #a80000，零分默认色 */
const ScoreBadge = ({
  value,
  showSign = true,
  size = 'medium',
}: {
  value: number;
  showSign?: boolean;
  size?: 'small' | 'medium' | 'large';
}) => {
  const fontSize = size === 'small' ? 12 : size === 'large' ? 20 : 14;
  return (
    <Text
      styles={{
        root: {
          color: scoreColor(value),
          fontWeight: 600,
          fontSize,
          fontVariantNumeric: 'tabular-nums',
        },
      }}
    >
      {showSign ? formatScore(value) : value}
    </Text>
  );
};

export default ScoreBadge;
