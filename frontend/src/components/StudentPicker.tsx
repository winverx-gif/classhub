import { SearchBox, Stack, Text } from '@fluentui/react';
import { useMemo, useState } from 'react';
import { matchStudentQuery } from '../utils/studentSearch';

export interface PickableStudent {
  id: number;
  name: string;
  studentId: string;
  groupId: number | null;
}

interface Props {
  students: PickableStudent[];
  /** 只看某个小组（null = 全班） */
  groupId?: number | null;
  value: number | null;
  onChange: (id: number | null) => void;
  label?: string;
  /** 加载中或没有名单时的提示 */
  emptyHint?: string;
}

/**
 * 可搜索的学生选择器（2026-09-23 新增）
 *
 * 为什么不用下拉框：Fluent 的 Dropdown 只能「键盘打头几个字」跳一下，
 * 没法一边打字一边筛；42 个人要滚很久。这里改成「搜索框 + 结果列表」，
 * 打「李」或「9」都能马上筛出来，加分的时候省事很多。
 */
const StudentPicker = ({
  students,
  groupId = null,
  value,
  onChange,
  label = '学生（直接输入姓名 / 学号搜索）',
  emptyHint = '没有找到学生，换个关键词试试；也可以在「小组管理」里核对名单',
}: Props) => {
  const [keyword, setKeyword] = useState('');

  const visible = useMemo(
    () =>
      students
        .filter((student) => (groupId ? student.groupId === groupId : true))
        .filter((student) => matchStudentQuery(keyword, student)),
    [students, groupId, keyword],
  );

  const selected = students.find((student) => student.id === value) ?? null;

  return (
    <Stack tokens={{ childrenGap: 6 }}>
      <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 8 }}>
        <Text styles={{ root: { fontWeight: 600 } }}>{label}</Text>
        <Text variant="small" styles={{ root: { color: selected ? '#0078d4' : '#a80000' } }}>
          {selected ? `已选：${selected.name}（学号 ${selected.studentId}）` : '还没选学生'}
        </Text>
      </Stack>

      <SearchBox
        placeholder="搜姓名 / 学号（例如：同学14 或 9）"
        value={keyword}
        onChange={(_e, text) => setKeyword(text ?? '')}
        styles={{ root: { maxWidth: 320 } }}
      />

      <Stack
        tokens={{ childrenGap: 0 }}
        styles={{
          root: {
            maxHeight: 200,
            overflowY: 'auto',
            border: '1px solid #edebe9',
            borderRadius: 4,
            background: '#fff',
          },
        }}
      >
        {visible.length === 0 && (
          <Text variant="small" styles={{ root: { padding: 10, color: '#605e5c' } }}>
            {emptyHint}
          </Text>
        )}
        {visible.map((student) => {
          const isSelected = student.id === value;
          return (
            <div
              key={student.id}
              role="button"
              tabIndex={0}
              onClick={() => onChange(student.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') onChange(student.id);
              }}
              style={{
                padding: '6px 10px',
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
                background: isSelected ? '#eff6fc' : 'transparent',
                borderBottom: '1px solid #f3f2f1',
              }}
            >
              <Text styles={{ root: { fontWeight: isSelected ? 600 : 400 } }}>{student.name}</Text>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                学号 {student.studentId}
                {isSelected ? ' · 已选' : ''}
              </Text>
            </div>
          );
        })}
      </Stack>
    </Stack>
  );
};

export default StudentPicker;
