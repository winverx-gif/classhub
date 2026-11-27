import {
  DatePicker,
  DefaultButton,
  Icon,
  IconButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as homeworkService from '../services/homeworkService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import MarkdownEditor from '../components/MarkdownEditor';
import { useAuth } from '../hooks/useAuth';
import { useNotification } from '../hooks/useNotification';
import { HOMEWORK_SUBJECTS } from '../utils/constants';
import { canManageAnyHomework } from '../utils/permissions';
import { CN_DATE_PICKER_STRINGS, CN_DATE_PLACEHOLDER, formatDateCN } from '../utils/dateStrings';

type Draft = Record<string, string[]>;

/** 一个科目（左栏那一列） */
interface SubjectOption {
  key: string;
  text: string;
}

/** 9 科的兜底清单（接口还没回来时先用它撑住界面） */
const FALLBACK_SUBJECTS: SubjectOption[] = HOMEWORK_SUBJECTS.map((subject) => ({
  key: subject.key as string,
  text: subject.text,
}));

const emptyDraft = (subjects: SubjectOption[]): Draft =>
  Object.fromEntries(subjects.map((subject) => [subject.key, [] as string[]]));

/** 真正写了内容的条数（空行不算） */
const filled = (list: string[] | undefined) => (list ?? []).filter((item) => item.trim()).length;

/**
 * 作业布置
 *
 * 谁可以用：有「作业布置（全部科目）」或某一科「XX 作业布置」权限的人。
 * 左边那一列**只显示自己有权限的科目** —— 语文课代表就只看到语文，
 * 看不到也发不了别的科（后端也会拦，不是只有界面上藏起来）。
 *
 * 用法：左边选科目 → 右边点「＋ 添加一条」写作业（自带序号）→ 这一科写完点「完成」→
 * 全部写完点底部「发布作业」。发布后当天只保留**一条**作业公告（别的课代表发的内容也在里面）。
 */
const Homework = () => {
  const navigate = useNavigate();
  // 2026-09-28（站长第 8 条）：公告里点「去布置作业」会带上那天的日期（?date=YYYY-MM-DD），
  // 这里按那一天加载 + 发布：否则第二天点进来看到的是空白，得重新编辑一遍。
  const [searchParams] = useSearchParams();
  const dayParam = searchParams.get('date') ?? undefined;
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  /** 当前在看哪一天（默认今天）—— 2026-10-16 新增日期选择，改往期作业不用再只能从公告那个按钮绕进来 */
  const selectedDate = useMemo(() => new Date(`${dayParam ?? todayIso}T00:00:00`), [dayParam, todayIso]);
  /** 页面文案用：看的是今天，还是「那一天」（不是今天就直接把日期写出来） */
  const dayLabel =
    dayParam && dayParam !== todayIso
      ? `${selectedDate.getMonth() + 1}月${selectedDate.getDate()}日`
      : '今天';
  /** 选好日期后跳一下（换掉 URL 上的 ?date=，页面会按那天重新加载） */
  const pickDate = (date?: Date | null) => {
    if (!date) return;
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    navigate(iso === todayIso ? '/homework' : `/homework?date=${iso}`);
  };
  const { user } = useAuth();
  const { pushToast } = useNotification();
  const allowed = canManageAnyHomework(user?.permissions);

  const [subjects, setSubjects] = useState<SubjectOption[]>(FALLBACK_SUBJECTS);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(FALLBACK_SUBJECTS));
  const [current, setCurrent] = useState<string>(FALLBACK_SUBJECTS[0].key);
  const [finished, setFinished] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 当天已发布的作业（全部科目）：作业布置页最上面那张「今日作业汇总」卡片用 */
  const [dayData, setDayData] = useState<homeworkService.HomeworkView | null>(null);
  /** 哪几条作业在用「多行 / Markdown」编辑（键：科目-序号，2026-09-23 新增） */
  const [mdItems, setMdItems] = useState<string[]>([]);

  // 打开时：① 问后端「我能布置哪几科」 ② 把「今天已经发布过的作业」读回来，方便改完重发
  useEffect(() => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const mine = await homeworkService.fetchHomeworkSubjects();
        const options: SubjectOption[] = mine.map((item) => ({
          key: item.subject as string,
          text: item.label,
        }));
        if (cancelled) return;

        if (options.length > 0) {
          setSubjects(options);
          setCurrent(options[0].key);
        }

        const next = emptyDraft(options.length > 0 ? options : FALLBACK_SUBJECTS);
        const today = await homeworkService.fetchHomework(dayParam).catch(() => null);
        today?.subjects.forEach((group) => {
          if (next[group.subject]) next[group.subject] = group.items.map((item) => item.content);
        });
        if (cancelled) return;

        setDayData(today && today.total > 0 ? today : null);
        setDraft(next);
        // 2026-09-30（站长第 6 条）：这一天的作业已经发过 → 把那条公告的标题回填到标题框，
        // 不用每次重新输（自己另起了标题的话，回填的就是那个标题）。
        if (today?.title) setTitle(today.title);
        const mineKeys = (options.length > 0 ? options : FALLBACK_SUBJECTS).map((item) => item.key);
        setFinished(mineKeys.filter((key) => filled(next[key]) > 0));
        const firstPending = mineKeys.find((key) => filled(next[key]) === 0);
        if (firstPending) setCurrent(firstPending);

        if (today && today.total > 0) {
          setNotice(
            `${dayLabel}已经发布过 ${today.total} 条作业（共 ${today.subjectCount ?? today.subjects.length} 科，含别的课代表发的科目，` +
              '公告里能看到全部）；改完再点一次「发布作业」只会覆盖你自己负责的科目，不会动别人的。',
          );
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allowed, dayParam]);

  const addItem = (subject: string) =>
    setDraft((prev) => ({ ...prev, [subject]: [...(prev[subject] ?? []), ''] }));

  const updateItem = (subject: string, index: number, value: string) =>
    setDraft((prev) => ({
      ...prev,
      [subject]: (prev[subject] ?? []).map((item, i) => (i === index ? value : item)),
    }));

  const removeItem = (subject: string, index: number) => {
    setDraft((prev) => ({
      ...prev,
      [subject]: (prev[subject] ?? []).filter((_item, i) => i !== index),
    }));
    // 2026-09-23 修：删掉一条后，后面的条目序号会往前移，
    // 「多行 / Markdown」的开关状态也得跟着移，否则会串到错误的行上
    setMdItems((prev) =>
      prev
        .map((key) => {
          const [keySubject, keyIndex] = key.split('-');
          if (keySubject !== subject) return key;
          const idx = Number(keyIndex);
          if (idx === index) return null;
          return idx > index ? `${subject}-${idx - 1}` : key;
        })
        .filter((key): key is string => Boolean(key)),
    );
  };

  const toggleMdItem = (itemKey: string) =>
    setMdItems((prev) => (prev.includes(itemKey) ? prev.filter((key) => key !== itemKey) : [...prev, itemKey]));

  const filledCount = (subject: string, data: Draft = draft) => filled(data[subject]);

  const subjectText = (key: string) => subjects.find((item) => item.key === key)?.text ?? key;

  /**
   * 这一科写完了：打勾，并自动跳到下一个「还没写内容」的科目。
   *
   * ⚠️ 判断依据是「真的写了内容」，不是「数组里有没有元素」——
   * 2026-09 修的就是这个：以前点过左边的「＋」（或写过又清空）会在那一科留一个空行，
   * 于是它被当成「已经写过」，点「完成」时就被自动跳过（比如直接跳过政治）。
   */
  const finishSubject = (subject: string) => {
    const nextFinished = finished.includes(subject) ? finished : [...finished, subject];
    setFinished(nextFinished);

    const nextPending = subjects.find(
      (item) => item.key !== subject && !nextFinished.includes(item.key) && filledCount(item.key) === 0,
    );

    if (nextPending) {
      setCurrent(nextPending.key);
      setNotice(`「${subjectText(subject)}」已完成，接着写「${nextPending.text}」吧。`);
      return;
    }

    const missing = subjects.filter((item) => filledCount(item.key) === 0).map((item) => item.text);
    setNotice(
      missing.length
        ? `其它科目都写过了；还没写内容的是：${missing.join('、')}。不打算布置就直接点「发布作业」。`
        : '你能布置的科目都写完了，检查一下，没问题就点下面的「发布作业」。',
    );
  };

  const counts = useMemo(
    () => Object.fromEntries(subjects.map((subject) => [subject.key, filledCount(subject.key)])) as Record<string, number>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, subjects],
  );

  const totalCount = subjects.reduce((sum, subject) => sum + counts[subject.key], 0);
  const currentSubject = subjects.find((subject) => subject.key === current) ?? subjects[0];
  // 只负责一科（或几科）的人给一句提示，免得以为自己少看了什么
  const isPartial = subjects.length < FALLBACK_SUBJECTS.length;

  const publish = async () => {
    const items = subjects.flatMap((subject) =>
      (draft[subject.key] ?? [])
        .map((content) => ({ subject: subject.key as string, content: content.trim() }))
        .filter((item) => item.content),
    );
    if (items.length === 0) {
      setError('还没有填任何作业：先在左边选一个科目，点「＋ 添加一条」写点内容');
      return;
    }

    // 发布前把「这次到底发了哪几科」列清楚，避免某一科明明写了却被漏掉（或反过来漏写了不知道）
    const included = subjects.filter((subject) => counts[subject.key] > 0);
    const empty = subjects.filter((subject) => counts[subject.key] === 0);
    const summary = included.map((subject) => `${subject.text} ${counts[subject.key]} 条`).join('、');
    const confirmText = [
      `确认发布作业吗？共 ${items.length} 条。`,
      '',
      `【会发布】${summary}`,
      empty.length ? `【没内容、不会发布】${empty.map((subject) => subject.text).join('、')}` : '',
      isPartial ? '（你只负责上面这些科目，其它科目由别的课代表负责）' : '',
      '',
      '发布后全班都会收到通知，公告栏里也能翻到。',
    ]
      .filter((line) => line !== '')
      .join('\n');
    if (!(await confirmDialog({ title: '发布作业', message: confirmText, confirmText: '发布' }))) return;

    setBusy(true);
    setError(null);
    try {
      const result = await homeworkService.publishHomework({
        title: title.trim() || undefined,
        items,
        // 2026-10-18：把「这次被清空」的科目也报给后端，否则那一科的旧条目删不掉，
        // 再发布时页面上就会「莫名多出来几条」
        clearedSubjects: empty.map((subject) => subject.key),
        // 2026-09-28：按页面所在的那一天发布（从公告点进来时 = 那条公告的日期）
        date: dayParam,
      });
      const replaced = result.replacedSubjects?.join('、') ?? '';
      pushToast(
        `作业已发布：${result.title}（${replaced ? `${replaced} ` : ''}${result.total} 条）`,
        'homework',
      );
      navigate('/announcements');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingSpinner label={`正在加载${dayLabel}的作业…`} />;

  if (!allowed) {
    return (
      <MessageBar messageBarType={MessageBarType.warning} isMultiline>
        你没有「作业布置」权限。这个功能给超级管理员（服主 / 班主任）和课代表使用，
        需要的话请班主任在「学生管理 / 教师管理 → 改资料 → 权限」里勾上「作业布置（全部科目）」
        或具体某一科（例如「语文作业布置」）。
      </MessageBar>
    );
  }

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {notice && !error && (
        <MessageBar messageBarType={MessageBarType.info} onDismiss={() => setNotice(null)}>
          {notice}
        </MessageBar>
      )}

      {/* 今日作业汇总：各科课代表发的作业都会并到同一条公告里，这里一次看全 */}
      {dayData && (
        <Stack tokens={{ childrenGap: 8, padding: 16 }} styles={{ root: { background: '#fff', borderRadius: 4 } }}>
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 8 }}>
            <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
               {dayLabel}作业汇总（共 {dayData.subjectCount ?? dayData.subjects.length} 科、{dayData.total} 条）
            </Text>
            <DefaultButton
              text="去公告看这一条"
              iconProps={{ iconName: 'Megaphone' }}
              onClick={() => navigate('/announcements')}
            />
          </Stack>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            各科课代表布置的作业都会并到<strong>同一条作业公告</strong>里（一天只有一条，不会一人发一条）。
          </Text>
          {dayData.subjects.map((group) => (
            <Stack key={group.subject} horizontal wrap verticalAlign="baseline" tokens={{ childrenGap: 10 }}>
              <Text styles={{ root: { fontWeight: 600, minWidth: 56 } }}>{group.subjectLabel}</Text>
              <Text>{group.items.length} 条</Text>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                {/* 2026-09-30（站长第 5 条）：这里显示的是该科**原始发布人**（课代表），
                    不是最后编辑的人；另有人改过时再补一句「最后由 X 更新」。 */}
                {group.authors && group.authors.length > 0 ? `由 ${group.authors.join('、')} 发布` : ''}
                {group.lastUpdatedBy && !(group.authors ?? []).includes(group.lastUpdatedBy)
                  ? ` · 最后由 ${group.lastUpdatedBy} 更新`
                  : ''}
                {group.updatedAt
                  ? `（${new Date(group.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}）`
                  : ''}
              </Text>
            </Stack>
          ))}
        </Stack>
      )}

      <PageHeader
        title="作业布置"
        subtitle="左边选科目 → 右边加条目 → 这一科写完点「完成」→ 全部写完点「发布作业」"
        extra={
          isPartial && (
            <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
              你负责的科目：{subjects.map((subject) => subject.text).join('、')}（其它科目由别的课代表负责）
            </Text>
          )
        }
        gap={4}
        align="end"
      >
        <DatePicker
          label="布置哪一天"
          value={selectedDate}
          strings={CN_DATE_PICKER_STRINGS}
          placeholder={CN_DATE_PLACEHOLDER}
          formatDate={formatDateCN}
          onSelectDate={pickDate}
          styles={{ root: { width: 190 } }}
        />
        {dayParam && dayParam !== todayIso && (
          <DefaultButton
            text="回到今天"
            iconProps={{ iconName: 'Calendar' }}
            onClick={() => navigate('/homework')}
          />
        )}
        <TextField
          label={`标题（留空自动用${dayLabel}的日期）`}
          placeholder="例如：9月21日 作业"
          value={title}
          onChange={(_e, value) => setTitle(value ?? '')}
          styles={{ root: { width: 280 } }}
        />
      </PageHeader>

      <Stack horizontal wrap tokens={{ childrenGap: 16 }} styles={{ root: { alignItems: 'flex-start' } }}>
        {/* 左：我有权限布置的科目 */}
        <Stack
          tokens={{ childrenGap: 6, padding: 12 }}
          styles={{ root: { width: 200, background: '#fff', borderRadius: 4 } }}
        >
          <Text variant="small" styles={{ root: { color: '#605e5c', fontWeight: 600 } }}>
            科目（你能布置的）
          </Text>
          {subjects.map((subject) => {
            const isCurrent = subject.key === current;
            const isDone = finished.includes(subject.key) && counts[subject.key] > 0;
            return (
              <Stack
                key={subject.key}
                horizontal
                verticalAlign="center"
                horizontalAlign="space-between"
                onClick={() => setCurrent(subject.key)}
                style={{
                  cursor: 'pointer',
                  padding: '6px 8px',
                  borderRadius: 4,
                  background: isCurrent ? '#eff6fc' : 'transparent',
                  borderLeft: `3px solid ${isCurrent ? '#0078d4' : isDone ? '#107c10' : 'transparent'}`,
                }}
              >
                <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }}>
                  <Text styles={{ root: { fontWeight: isCurrent ? 600 : 400 } }}>{subject.text}</Text>
                  {isDone && <Icon iconName="CheckMark" styles={{ root: { color: '#107c10' } }} />}
                </Stack>
                <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 2 }}>
                  {counts[subject.key] > 0 && (
                    <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                      {counts[subject.key]} 条
                    </Text>
                  )}
                  <IconButton
                    iconProps={{ iconName: 'Add' }}
                    title={`给「${subject.text}」加一条`}
                    styles={{ root: { width: 22, height: 22 } }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCurrent(subject.key);
                      addItem(subject.key);
                    }}
                  />
                </Stack>
              </Stack>
            );
          })}
        </Stack>

        {/* 右：当前科目的作业条目 */}
        <Stack
          tokens={{ childrenGap: 10, padding: 16 }}
          styles={{ root: { flex: 1, minWidth: 320, background: '#fff', borderRadius: 4 } }}
        >
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
            <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
              {currentSubject.text}
            </Text>
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              {counts[currentSubject.key] > 0 ? `已写 ${counts[currentSubject.key]} 条` : '还没有作业'}
            </Text>
          </Stack>
          <Separator />

          {(draft[currentSubject.key] ?? []).length === 0 && (
            <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
              点下面的「＋ 添加一条」开始写这一科的作业。
            </Text>
          )}

          {(draft[currentSubject.key] ?? []).map((content, index) => {
            const itemKey = `${currentSubject.key}-${index}`;
            const useMarkdown = mdItems.includes(itemKey);
            return (
              <Stack
                key={itemKey}
                tokens={{ childrenGap: 6 }}
                styles={{ root: { paddingBottom: 10, borderBottom: '1px dashed #edebe9' } }}
              >
                <Stack horizontal verticalAlign="center" horizontalAlign="space-between" wrap tokens={{ childrenGap: 8 }}>
                  <Text styles={{ root: { fontWeight: 600, color: '#605e5c' } }}>第 {index + 1} 条</Text>
                  <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 4 }}>
                    <DefaultButton
                      text={useMarkdown ? '收起成一行' : '多行 / Markdown'}
                      iconProps={{ iconName: useMarkdown ? 'Hide' : 'Edit' }}
                      styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                      title="写多行作业、加粗、列表、表格……都可以"
                      onClick={() => toggleMdItem(itemKey)}
                    />
                    <IconButton
                      iconProps={{ iconName: 'Delete' }}
                      title="删掉这条"
                      styles={{ root: { height: 26 } }}
                      onClick={() => removeItem(currentSubject.key, index)}
                    />
                  </Stack>
                </Stack>

                {useMarkdown ? (
                  <MarkdownEditor
                    label={`第 ${index + 1} 条（${currentSubject.text}）`}
                    value={content}
                    onChange={(next) => updateItem(currentSubject.key, index, next)}
                    rows={7}
                    // 2026-09-24：站长要求在作业里也能直接看到预览 —— 改成默认打开
                    // （工具栏那个书本图标仍然可以逐条关掉，觉得页太长就关）
                    defaultShowPreview
                  />
                ) : (
                  <TextField
                    placeholder={`第 ${index + 1} 条作业内容（需要写多行就点右边的「多行 / Markdown」）`}
                    value={content}
                    multiline
                    autoAdjustHeight
                    rows={2}
                    onChange={(_e, next) => updateItem(currentSubject.key, index, next ?? '')}
                  />
                )}
              </Stack>
            );
          })}

          <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
            {/* 2026-09-23：以前 text 里带了一个全角「＋」、图标又是一个「＋」，会显示成「＋ ＋ 添加一条」 */}
            <PrimaryButton
              text="添加一条"
              iconProps={{ iconName: 'Add' }}
              onClick={() => addItem(currentSubject.key)}
            />
            <DefaultButton
              text={`完成「${currentSubject.text}」`}
              iconProps={{ iconName: 'CheckMark' }}
              disabled={counts[currentSubject.key] === 0}
              onClick={() => finishSubject(currentSubject.key)}
            />
          </Stack>
        </Stack>
      </Stack>

      <Separator />
      <Stack horizontal verticalAlign="center" horizontalAlign="space-between" wrap tokens={{ childrenGap: 12 }}>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          一共 {totalCount} 条作业（{subjects.filter((s) => counts[s.key] > 0).length} 个科目）。
          点「发布作业」后全班会收到通知，并能在「公告」里随时翻看
          {isPartial ? '；公告里会显示当天全部科目（含别的课代表发的）' : ''}。
        </Text>
        <PrimaryButton
          text={busy ? '发布中…' : '发布作业'}
          iconProps={{ iconName: 'Send' }}
          disabled={busy || totalCount === 0}
          onClick={() => void publish()}
        />
      </Stack>
    </Stack>
  );
};

export default Homework;
