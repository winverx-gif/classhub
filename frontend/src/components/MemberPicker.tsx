import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  SearchBox,
  Stack,
  Text,
} from '@fluentui/react';
import { useEffect, useMemo, useState } from 'react';
import * as groupService from '../services/groupService';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from './LoadingSpinner';
import { matchStudentQuery } from '../utils/studentSearch';

interface Candidate {
  id: number;
  name: string;
  studentId: string;
  groupId: number | null;
}

interface Props {
  isOpen: boolean;
  onDismiss: () => void;
  onPick: (candidate: Candidate) => void;
  title?: string;
  excludeIds?: number[];
}

/** 从导入名单中选择成员的弹窗 */
const MemberPicker = ({ isOpen, onDismiss, onPick, title = '选择成员', excludeIds = [] }: Props) => {
  const [keyword, setKeyword] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    groupService
      .fetchCandidates()
      .then((list) => setCandidates(list))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const filtered = useMemo(
    () =>
      candidates
        .filter((c) => !excludeIds.includes(c.id))
        .filter((c) => matchStudentQuery(keyword, c)),
    [candidates, keyword, excludeIds],
  );

  return (
    <Dialog
      hidden={!isOpen}
      onDismiss={onDismiss}
      minWidth={480}
      dialogContentProps={{
        type: DialogType.normal,
        title,
        subText: '可直接输入姓名或学号搜索，点击列表项加入小组',
      }}
      styles={{ main: { maxWidth: 620 } }}
      modalProps={{ isBlocking: false }}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        <SearchBox
          placeholder="搜索姓名 / 学号"
          value={keyword}
          onChange={(_e, value) => setKeyword(value ?? '')}
        />
        {loading && <LoadingSpinner height={120} label="正在加载学生名单…" />}
        {error && <Text styles={{ root: { color: '#a80000' } }}>{error}</Text>}
        {!loading && !error && (
          <Stack
            tokens={{ childrenGap: 4 }}
            styles={{ root: { maxHeight: 320, overflowY: 'auto', border: '1px solid #edebe9' } }}
          >
            {filtered.length === 0 && (
              <Text styles={{ root: { padding: 12, color: '#605e5c' } }}>没有匹配的学生，请先在「小组管理」中导入名单。</Text>
            )}
            {filtered.map((candidate) => (
              <div
                key={candidate.id}
                role="button"
                tabIndex={0}
                onClick={() => onPick(candidate)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onPick(candidate);
                }}
                style={{
                  padding: '10px 12px',
                  cursor: 'pointer',
                  borderBottom: '1px solid #f3f2f1',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <Text>{candidate.name}</Text>
                <Text styles={{ root: { color: '#605e5c' } }}>
                  {candidate.studentId} {candidate.groupId ? `· 已在组 ${candidate.groupId}` : '· 未分组'}
                </Text>
              </div>
            ))}
          </Stack>
        )}
      </Stack>
      <DialogFooter>
        <DefaultButton text="关闭" onClick={onDismiss} />
      </DialogFooter>
    </Dialog>
  );
};

export default MemberPicker;
