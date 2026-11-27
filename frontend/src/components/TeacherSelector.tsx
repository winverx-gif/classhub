import { Dropdown, IDropdownOption } from '@fluentui/react';
import { useMemo } from 'react';
import { SUBJECT_OPTIONS, TEACHERS } from '../utils/constants';
import type { TeacherSubject } from '../types';

interface Props {
  label?: string;
  selected: TeacherSubject | null;
  onChange: (subject: TeacherSubject | null) => void;
  showTeacherName?: boolean;
  disabled?: boolean;
  required?: boolean;
}

/** 老师科目下拉选择器（可显示对应老师姓名） */
const TeacherSelector = ({
  label = '老师科目',
  selected,
  onChange,
  showTeacherName = true,
  disabled,
  required,
}: Props) => {
  const options = useMemo<IDropdownOption[]>(
    () =>
      SUBJECT_OPTIONS.map((item) => {
        const teacher = TEACHERS.find((t) => t.subject === item.key);
        return {
          key: item.key,
          text: showTeacherName && teacher?.name ? `${item.text}（${teacher.name}）` : item.text,
        };
      }),
    [showTeacherName],
  );

  return (
    <Dropdown
      label={label}
      required={required}
      disabled={disabled}
      selectedKey={selected ?? undefined}
      options={options}
      placeholder="请选择学科"
      onChange={(_event, option) => onChange((option?.key as TeacherSubject) ?? null)}
    />
  );
};

export default TeacherSelector;
