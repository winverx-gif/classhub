import { DefaultButton, Text } from '@fluentui/react';

/**
 * 排行榜表格里的「明细」单元格（2026-10-18 统一）。
 *
 * 以前三处各写各的：
 *   · 学生排行榜：有权限给按钮，没权限给灰字「不可见」
 *   · 小组排行榜 / 历史存档的小组榜：不管有没有权限都给按钮 → 点开才被后端 403 打回来
 *   · 历史存档的学生榜：又写了「只能看本组」另一种文案
 * 现在统一走这个组件：**按钮只给看得到的人，看不到的人显示灰字「不可见」+ 悬停说明**，
 * 免得同学点了才吃一脸报错。后端的权限判断不动，这里只是界面上的前置提示。
 */
interface Props {
  /** 当前用户能不能看这条明细（和后端同一套判断） */
  allowed: boolean;
  onClick: () => void;
  /** 按钮 / 灰字的悬停提示 */
  title?: string;
  /** 弹窗里 / 窄列用紧凑样式 */
  compact?: boolean;
}

/** 没权限时的统一文案 + 悬停提示（规则写死在提示里，同学一看就知道找谁） */
const DENIED_TEXT = '不可见';
const DENIED_TITLE = '加减分明细只有本人、本组同学、小组长、积分员和班主任能看（要看别组请找站长/班主任）';

const DetailCell = ({ allowed, onClick, title, compact }: Props) => {
  if (allowed) {
    return (
      <DefaultButton
        text="看明细"
        title={title}
        onClick={onClick}
        styles={compact ? { root: { height: 26, minWidth: 0, padding: '0 10px' } } : { root: { height: 26, minWidth: 0 } }}
      />
    );
  }
  // 外面套一层原生 span 挂 title：鼠标停在灰字上就能看到原因（Fluent 的 Text 不透传 title）
  return (
    <span title={DENIED_TITLE} style={{ cursor: 'default' }}>
      <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
        {DENIED_TEXT}
      </Text>
    </span>
  );
};

export default DetailCell;
