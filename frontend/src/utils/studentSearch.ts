/**
 * 学生搜索的统一口径（2026-10-16 新增）—— 全站 6 个搜索框都走这里。
 *
 * 背景：以前各页面都用「包含」匹配（`studentId.includes(kw)`），
 * 而学号是 1~42 这种**纯数字短号**，打「9」会把 9 / 19 / 29 / 39 全列出来，噪音很大。
 *
 * 现在统一成：
 *  - 关键词是**纯数字** → 按「学号精确匹配」（`studentId === 关键词`），
 *    只出那一个人；查不到就什么都不出（不再退回包含匹配）。
 *  - 关键词含**非数字** → 按「姓名 / 昵称包含」匹配（打「李」筛出所有姓李的）。
 *
 * ⚠️ 纯数字关键词不会再拿去匹配姓名（极少数名字里带数字的情况匹配不到，属预期取舍）。
 * 顺带做了**全角转半角**：老师用中文输入法时容易打出全角数字「９」，一样能识别。
 */
export interface StudentSearchTarget {
  name: string;
  studentId: string;
  nickname?: string | null;
}

/** 全角 → 半角、去首尾空白、转小写（用于比较，不改原值） */
function normalize(value: string): string {
  return value
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * 判断一个学生是否命中搜索关键词。
 * 空关键词 → 全部命中（调用方不用再自己判空）。
 */
export function matchStudentQuery(keyword: string, target: StudentSearchTarget): boolean {
  const kw = normalize(keyword);
  if (!kw) return true;
  if (/^\d+$/.test(kw)) {
    return normalize(target.studentId) === kw;
  }
  return normalize(target.name).includes(kw) || normalize(target.nickname ?? '').includes(kw);
}
