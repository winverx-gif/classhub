/**
 * 教师管理 / 账号分类 回归测试（台式机上也能跑）
 *
 * 台式机没有 PostgreSQL，也没有真正的 Prisma Client（prisma generate 跑不起来），
 * 所以这里用「编译后的真实代码 + 假 prisma」的方式验证：
 *   · 老师账号 → 教师管理（**只有超管能建 / 改 / 删**）；学生账号 → 学生管理
 *   · 添加新用户（createAccount）：学科生成默认姓名、自动编号、权限校验
 *   · 改密码会 +1 sessionVersion（旧登录失效）
 *   · 积分明细可见范围：本人 / 同组同学 / 积分管理 / 反馈处理 / 超管
 *
 * 用法（在 backend 目录下）：
 *   node node_modules\typescript\bin\tsc -p tsconfig.json   # 先编译（或 npm run build）
 *   node scripts\test-teacher-account.cjs
 */
const fs = require('fs');
const path = require('path');

const backendDir = path.resolve(__dirname, '..');
const distDir = path.join(backendDir, 'dist');
const tmpDir = path.join(backendDir, '.tmp-test-dist');

if (!fs.existsSync(path.join(distDir, 'src', 'services', 'userService.js'))) {
  console.error('没有找到编译产物，请先执行：node node_modules\\typescript\\bin\\tsc -p tsconfig.json');
  process.exit(1);
}

// ---------- 1. 准备一份带「假 prisma」的编译产物副本 ----------
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.cpSync(distDir, tmpDir, { recursive: true });

const seedUsers = [
  {
    id: 1,
    name: '班主任',
    studentId: 'admin',
    nickname: 'admin',
    avatar: null,
    isTeacher: true,
    subject: 'OTHER',
    password: 'x',
    sessionVersion: 0,
    role: 'SUPER_ADMIN',
    roles: ['SUPER_ADMIN'],
    permissions: null,
    deniedPermissions: null,
    groupId: null,
    createdAt: new Date('2026-09-01'),
    group: null,
  },
  {
    id: 2,
    name: '张小明',
    studentId: '1',
    nickname: null,
    avatar: null,
    isTeacher: false,
    subject: null,
    password: 'x',
    sessionVersion: 0,
    role: 'USER',
    roles: ['USER'],
    permissions: null,
    deniedPermissions: null,
    groupId: 7,
    createdAt: new Date('2026-09-02'),
    group: { id: 7, name: '第一组' },
  },
];

const state = {
  users: seedUsers.map((u) => ({ ...u })),
  seq: 100,
  homework: [],
  announcements: [],
  notifications: [],
};

const sameTime = (a, b) => new Date(a).getTime() === new Date(b).getTime();

const matches = (user, where) => {
  if (!where) return true;
  const tests = [];
  if (where.id !== undefined) tests.push(user.id === where.id);
  if (where.studentId !== undefined) tests.push(user.studentId === where.studentId);
  if (where.nickname !== undefined) tests.push(user.nickname === where.nickname);
  if (where.isTeacher !== undefined) tests.push(user.isTeacher === where.isTeacher);
  if (where.role && where.role.not) tests.push(user.role !== where.role.not);
  if (where.roles && where.roles.has) tests.push((user.roles || []).includes(where.roles.has));
  if (where.NOT && where.NOT.roles && where.NOT.roles.has) {
    tests.push(!(user.roles || []).includes(where.NOT.roles.has));
  }
  if (where.OR) {
    tests.push(
      where.OR.some((item) => {
        if (item.name && item.name.contains) return user.name.includes(item.name.contains);
        if (item.studentId && item.studentId.contains) return user.studentId.includes(item.studentId.contains);
        if (item.nickname && item.nickname.contains) return (user.nickname || '').includes(item.nickname.contains);
        if (item.id !== undefined) return user.id === item.id;
        if (item.role !== undefined) return user.role === item.role;
        if (item.roles && item.roles.has) return (user.roles || []).includes(item.roles.has);
        return false;
      }),
    );
  }
  // 只支持测试里用到的简单 OR（{ id: x } / { role: x }）
  if (Array.isArray(where) && typeof where[0] === 'object') {
    tests.push(where.some((item) => item.id !== undefined && user.id === item.id));
  }
  if (where.role && !where.role.not) tests.push(user.role === where.role);
  return tests.every(Boolean);
};

const withInclude = (user, args) => {
  const out = { ...user };
  if (args && args.include && args.include.group) out.group = user.group;
  return out;
};

const fakePrisma = {
  user: {
    async findUnique(args) {
      const found = state.users.find((u) => matches(u, args.where));
      return found ? withInclude(found, args) : null;
    },
    async findFirst(args) {
      const found = state.users.find((u) => matches(u, args.where));
      return found ? withInclude(found, args) : null;
    },
    async findMany(args = {}) {
      let list = state.users.filter((u) => matches(u, args.where));
      if (args.orderBy) {
        const key = Array.isArray(args.orderBy) ? Object.keys(args.orderBy[0])[0] : Object.keys(args.orderBy)[0];
        list = list.slice().sort((a, b) => String(a[key]).localeCompare(String(b[key])));
      }
      return list.map((u) => withInclude(u, args));
    },
    async count(args = {}) {
      return state.users.filter((u) => matches(u, args.where)).length;
    },
    async create(args) {
      const row = {
        id: ++state.seq,
        nickname: null,
        avatar: null,
        email: null,
        permissions: null,
        deniedPermissions: null,
        groupId: null,
        subject: null,
        sessionVersion: 0,
        roles: ['USER'],
        role: 'USER',
        isTeacher: false,
        createdAt: new Date(),
        group: null,
        ...args.data,
      };
      if (row.groupId) row.group = { id: row.groupId, name: '测试组' };
      state.users.push(row);
      return withInclude(row, args);
    },
    async update(args) {
      const row = state.users.find((u) => matches(u, args.where));
      if (!row) throw new Error('update: 找不到记录');
      Object.entries(args.data || {}).forEach(([key, value]) => {
        if (value && typeof value === 'object' && 'increment' in value) {
          row[key] = (row[key] || 0) + value.increment;
        } else {
          row[key] = value;
        }
      });
      return withInclude(row, args);
    },
    async delete() {
      return {};
    },
    async deleteMany() {
      return { count: 0 };
    },
    async updateMany() {
      return { count: 0 };
    },
  },
  scoreRecord: {
    async groupBy() {
      return [];
    },
    async count() {
      return 0;
    },
  },
  group: {
    async findUnique(args) {
      return state.users.find((u) => u.groupId === args.where.id)?.group ?? { id: args.where.id, name: '第一组' };
    },
  },
  homework: {
    async deleteMany(args = {}) {
      const where = args.where ?? {};
      const before = state.homework.length;
      state.homework = state.homework.filter((row) => {
        if (where.date && !sameTime(row.date, where.date)) return true;
        if (where.subject && where.subject.in && !where.subject.in.includes(row.subject)) return true;
        return false;
      });
      return { count: before - state.homework.length };
    },
    async createMany(args = {}) {
      (args.data ?? []).forEach((row) => {
        state.homework.push({ id: ++state.seq, ...row });
      });
      return { count: (args.data ?? []).length };
    },
    async findMany(args = {}) {
      return state.homework.filter(
        (row) => !args.where?.date || sameTime(row.date, args.where.date),
      );
    },
  },
  announcement: {
    async findFirst(args = {}) {
      const where = args.where ?? {};
      return (
        state.announcements.find((row) => {
          if (where.type && row.type !== where.type) return false;
          if (!where.OR) return true;
          return where.OR.some((item) => {
            if (item.createdAt?.gte) return new Date(row.createdAt).getTime() >= new Date(item.createdAt.gte).getTime();
            if (item.title !== undefined) return row.title === item.title;
            return false;
          });
        }) ?? null
      );
    },
    async create(args) {
      const row = { id: ++state.seq, createdAt: new Date(), ...args.data };
      state.announcements.push(row);
      return row;
    },
    async update(args) {
      const row = state.announcements.find((item) => item.id === args.where.id);
      if (!row) throw new Error('announcement.update: 找不到公告');
      Object.assign(row, args.data);
      return row;
    },
    async findUnique(args) {
      return state.announcements.find((row) => row.id === args.where.id) ?? null;
    },
  },
  notification: {
    async create(args) {
      const row = { id: ++state.seq, createdAt: new Date(), read: false, ...args.data };
      state.notifications.push(row);
      return row;
    },
    async deleteMany() {
      return { count: 0 };
    },
  },
  async $transaction(ops) {
    return Promise.all(ops);
  },
};

fs.writeFileSync(
  path.join(tmpDir, 'src', 'utils', 'prisma.js'),
  `const fake = ${JSON.stringify({})};\nmodule.exports = global.__FAKE_PRISMA__;\nmodule.exports.default = global.__FAKE_PRISMA__;\n`,
);
global.__FAKE_PRISMA__ = fakePrisma;

// bcryptjs 也在 fake 环境里正常工作，不需要 mock

// ---------- 2. 跑用例 ----------
const results = [];
const check = (name, condition, extra = '') => {
  results.push({ name, ok: Boolean(condition), extra });
};

const userService = require(path.join(tmpDir, 'src', 'services', 'userService.js'));
const scoreService = require(path.join(tmpDir, 'src', 'services', 'scoreService.js'));

const lines = [];
const log = (text) => {
  lines.push(text);
  console.log(text);
};

(async () => {
  /** 超级管理员：两种权限都有 */
  const SUPER = { id: 1, roles: ['SUPER_ADMIN'], capabilities: ['student:manage', 'score:manage', 'feedback:manage'] };
  /** 只有「学生管理」权限的班长 */
  const MONITOR = { id: 3, roles: ['ADMIN'], capabilities: ['student:manage'] };

  // 1) 新建老师：学科 → 默认姓名「语文老师」，自动编号 T001
  const teacher1 = await userService.createAccount(
    { isTeacher: true, subject: 'CHINESE', roles: [] },
    SUPER,
  );
  check('新建老师：默认姓名用学科生成', teacher1.name === '语文老师', teacher1.name);
  check('新建老师：自动编号 T001', teacher1.studentId === 'T001', teacher1.studentId);
  check('新建老师：标记 isTeacher', teacher1.isTeacher === true);
  check('新建老师：默认密码 123456', teacher1.defaultPassword === '123456');

  // 2) 再建一个老师：编号自动跳到 T002
  const teacher2 = await userService.createAccount(
    { isTeacher: true, subject: 'MATH', name: '  李老师  ' },
    SUPER,
  );
  check('新建老师：自动编号递增到 T002', teacher2.studentId === 'T002', teacher2.studentId);
  check('新建老师：手填姓名优先', teacher2.name === '李老师', teacher2.name);

  // 3) 新建学生：进学生管理，姓名留空用登录账号
  const student1 = await userService.createAccount({ isTeacher: false, roles: [] }, SUPER);
  check('新建学生：自动编号 S001', student1.studentId === 'S001', student1.studentId);
  check('新建学生：标记 isTeacher=false', student1.isTeacher === false);
  check('新建学生：姓名留空用登录账号', student1.name === 'S001', student1.name);

  // 4) 只有「学生管理」权限的班长：不能建老师账号，但能建学生账号
  let denied = null;
  try {
    await userService.createAccount({ isTeacher: true, subject: 'CHINESE' }, MONITOR);
  } catch (err) {
    denied = err;
  }
  check('班长（学生管理权限）→ 不能建老师账号', denied && denied.status === 403, denied && denied.message);
  const monitorStudent = await userService.createAccount({ isTeacher: false, roles: [] }, MONITOR);
  check('班长（学生管理权限）→ 能建学生账号', monitorStudent.isTeacher === false);

  // 5) 名单分类：学生管理不含老师，教师管理不含学生
  const students = await userService.listStudents();
  const teachers = await userService.listTeachers();
  check(
    '学生名单里没有老师',
    students.every((row) => row.isTeacher === false),
    students.map((r) => `${r.name}:${r.isTeacher}`).join(','),
  );
  check('老师名单里都是老师', teachers.every((row) => row.isTeacher === true));
  const newTeacher = teachers.find((row) => row.studentId === 'T001');
  check('老师名单里能带出学科', newTeacher && newTeacher.subjectLabel === '语文', newTeacher && newTeacher.subjectLabel);

  // 6) 改学生资料 → 勾上「老师账号」就移过去（需要教师管理权限）
  const moved = await userService.updateStudent(2, { isTeacher: true, subject: 'HISTORY' }, SUPER);
  check('勾选老师账号 → isTeacher 变 true', moved.isTeacher === true, String(moved.isTeacher));
  check('勾选老师账号 → 学科保存', moved.subject === 'HISTORY', String(moved.subject));
  const afterMove = await userService.listStudents();
  check('移走后学生名单里不再出现他', !afterMove.some((row) => row.id === 2));

  // 7) 权限不足时不能改老师账号
  let deniedUpdate = null;
  try {
    await userService.updateStudent(2, { name: '张三' }, MONITOR);
  } catch (err) {
    deniedUpdate = err;
  }
  check('班长 → 不能改老师账号', deniedUpdate && deniedUpdate.status === 403, deniedUpdate && deniedUpdate.message);

  // 8) 改密码：返回姓名 + sessionVersion +1（旧登录失效）
  const before = state.users.find((u) => u.studentId === 'S001').sessionVersion;
  const reset = await userService.resetStudentPassword(student1.id, 'abc123', SUPER);
  const after = state.users.find((u) => u.studentId === 'S001').sessionVersion;
  check('改密码返回姓名', reset.name === 'S001', reset.name);
  check('改密码后 sessionVersion +1（踢掉旧登录）', after === before + 1, `${before} → ${after}`);
  check('改密码回显新密码', reset.defaultPassword === 'abc123');

  // 9) 密码太短要拦住
  let shortPwd = null;
  try {
    await userService.resetStudentPassword(student1.id, '123', SUPER);
  } catch (err) {
    shortPwd = err;
  }
  check('密码少于 6 位被拒绝', shortPwd && shortPwd.status === 400);

  // 10) 最后一个超管不能被降级 / 丢权限
  let lastAdmin = null;
  try {
    await userService.updateStudent(1, { roles: ['USER'] }, SUPER);
  } catch (err) {
    lastAdmin = err;
  }
  check('最后一个管理员不能被降级', lastAdmin && lastAdmin.status === 400, lastAdmin && lastAdmin.message);

  // 11) 积分明细可见范围（纯函数）
  const canView = scoreService.canViewScoreDetail;
  check('明细：自己看自己 → 可以', canView({ id: 10, groupId: 7 }, { userId: 10, groupId: 7 }));
  check('明细：看同组同学 → 可以', canView({ id: 10, groupId: 7 }, { userId: 11, groupId: 7 }));
  check('明细：看别组同学 → 不行', !canView({ id: 10, groupId: 7 }, { userId: 12, groupId: 8 }));
  check(
    '明细：积分员看别组 → 可以',
    canView({ id: 10, groupId: 7 }, { userId: 12, groupId: 8 }, ['score:manage']),
  );
  check(
    '明细：反馈处理看别组 → 可以',
    canView({ id: 10, groupId: 7 }, { userId: 12, groupId: 8 }, ['feedback:manage']),
  );
  check('明细：没分组的人看别人 → 不行', !canView({ id: 10, groupId: null }, { userId: 11, groupId: 7 }));

  // 12) 明细接口会查库：看别组同学 → 403；看自己 → 放行
  let detailDenied = null;
  try {
    await scoreService.assertCanViewDetail({ id: 2, capabilities: [] }, 1);
  } catch (err) {
    detailDenied = err;
  }
  check('明细接口：看老师账号 → 403', detailDenied && detailDenied.status === 403, detailDenied && detailDenied.message);
  let detailOk = false;
  try {
    await scoreService.assertCanViewDetail({ id: 2, capabilities: [] }, 2);
    detailOk = true;
  } catch {
    detailOk = false;
  }
  check('明细接口：看自己的 → 放行', detailOk === true);

  // 13) 作业布置：按科目隔离（2026-09-21）
  const hw = require(path.join(tmpDir, 'src', 'services', 'homeworkService.js'));
  const perms = require(path.join(tmpDir, 'src', 'utils', 'permissions.js'));
  const FULL = ['homework:manage'];
  const CHINESE_ONLY = ['homework:manage:CHINESE'];

  check(
    '作业权限：「全部科目」能发数学',
    perms.canManageHomeworkSubject(FULL, 'MATH') && perms.canManageHomeworkSubject(FULL, 'CHINESE'),
  );
  check(
    '作业权限：语文课代表能发语文',
    perms.canManageHomeworkSubject(CHINESE_ONLY, 'CHINESE'),
  );
  check(
    '作业权限：语文课代表不能发数学',
    !perms.canManageHomeworkSubject(CHINESE_ONLY, 'MATH'),
  );
  check('作业权限：没权限的人一科也不能发', !perms.canManageAnyHomework([]));
  check(
    '课代表（通用）默认有全部科目作业权限',
    perms.ROLE_CAPABILITIES.ANNOUNCER.includes('homework:manage'),
  );
  check(
    '语文课代表默认只有语文作业权限',
    perms.ROLE_CAPABILITIES.SUBJECT_REP_CHINESE.join(',') === 'homework:manage:CHINESE',
  );
  check(
    '超管拥有全部 9 科作业权限',
    perms.HOMEWORK_SUBJECT_CODES.every((code) =>
      perms.canManageHomeworkSubject(perms.ROLE_CAPABILITIES.SUPER_ADMIN, code),
    ),
  );
  check('权限码总数 = 23', perms.ALL_CAPABILITIES.length === 23, String(perms.ALL_CAPABILITIES.length));

  // 超管先发数学（当作别的课代表已经发过）
  await hw.publishHomework({ items: [{ subject: 'MATH', content: '课本题 1-5' }] }, 1, FULL);
  check('发布数学后，当天有 1 条公告', state.announcements.length === 1, String(state.announcements.length));

  // 语文课代表发语文：不能把数学删掉
  const chinesePublish = await hw.publishHomework(
    { items: [{ subject: 'CHINESE', content: '拄写生词' }] },
    3,
    CHINESE_ONLY,
  );
  check(
    '语文课代表发语文后，数学还在',
    state.homework.some((row) => row.subject === 'MATH'),
    state.homework.map((row) => row.subject).join(','),
  );
  check('语文也写上去了', state.homework.some((row) => row.subject === 'CHINESE'));
  check('全天仍然只有 1 条作业公告（是更新，不是新建）', state.announcements.length === 1);
  check('发布返回 updated=true', chinesePublish.updated === true);
  check(
    '公告里同时能看到语文和数学',
    state.announcements[0].content.includes('语文') && state.announcements[0].content.includes('数学'),
  );
  check(
    '返回里写明这次覆盖的是语文',
    (chinesePublish.replacedSubjects ?? []).join(',') === '语文',
    (chinesePublish.replacedSubjects ?? []).join(','),
  );

  // 语文课代表想发数学 → 403
  let hwDenied = null;
  try {
    await hw.publishHomework({ items: [{ subject: 'MATH', content: '越权' }] }, 3, CHINESE_ONLY);
  } catch (err) {
    hwDenied = err;
  }
  check('语文课代表发数学 → 403', hwDenied && hwDenied.status === 403, hwDenied && hwDenied.message);

  // 超管改数学：语文不受影响，公告仍只有一条
  await hw.publishHomework({ items: [{ subject: 'MATH', content: '课本题 1-8' }] }, 1, FULL);
  check('超管改数学后，语文作业没被删', state.homework.some((row) => row.subject === 'CHINESE'));
  check('数学内容已更新', state.homework.some((row) => row.content === '课本题 1-8'));
  check('公告仍然只有 1 条', state.announcements.length === 1);
  check(
    '公告内容含最新的数学作业',
    state.announcements[0].content.includes('课本题 1-8'),
  );

  // ---------- 输出 ----------
  const failed = results.filter((item) => !item.ok);
  log('');
  results.forEach((item) => {
    log(`${item.ok ? '  ✔' : '  ✘'} ${item.name}${item.extra ? `　（${item.extra}）` : ''}`);
  });
  log('');
  log(`共 ${results.length} 项，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项`);

  // 台式机的 node 会把输出吞掉（重定向到文件也是空的），所以自己也写一份报告
  try {
    fs.writeFileSync(
      path.join(__dirname, 'test-teacher-account.report.txt'),
      lines.join('\n'),
      'utf8',
    );
  } catch {
    /* 报告写不了不影响测试结果 */
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('测试异常：', err);
  process.exit(1);
});
