/**
 * 初始化数据：班主任账号 + 示例小组
 * 运行：npm run seed
 */
import bcrypt from 'bcryptjs';
import { PrismaClient, UserRole, TeacherSubject } from '@prisma/client';
import { getWeekStart, getWeekNumber } from '../src/utils/constants';

const prisma = new PrismaClient();

const DEFAULT_PASSWORD = '123456';

async function main() {
  console.log('开始初始化数据...');

  const teacherPassword = process.env.SEED_TEACHER_PASSWORD || 'teacher123';

  const teacher = await prisma.user.upsert({
    where: { studentId: 'admin' },
    update: {
      role: UserRole.SUPER_ADMIN,
      roles: [UserRole.SUPER_ADMIN],
      nickname: 'admin',
      isTeacher: true,
    },
    create: {
      name: '班主任',
      studentId: 'admin',
      nickname: 'admin',
      password: await bcrypt.hash(teacherPassword, 10),
      role: UserRole.SUPER_ADMIN,
      roles: [UserRole.SUPER_ADMIN],
      isTeacher: true,
      subject: TeacherSubject.OTHER,
    },
  });
  console.log(`✓ 班主任账号：admin / ${teacherPassword}`);

  const demoStudents: { name: string; studentId: string; groupName: string }[] = [
    { name: '张小明', studentId: '2024001', groupName: '第一组' },
    { name: '李小红', studentId: '2024002', groupName: '第一组' },
    { name: '王大力', studentId: '2024003', groupName: '第一组' },
    { name: '刘思远', studentId: '2024004', groupName: '第二组' },
    { name: '陈雨欣', studentId: '2024005', groupName: '第二组' },
    { name: '赵子航', studentId: '2024006', groupName: '第二组' },
    { name: '孙佳怡', studentId: '2024007', groupName: '第三组' },
    { name: '周浩然', studentId: '2024008', groupName: '第三组' },
    { name: '吴梓涵', studentId: '2024009', groupName: '第三组' },
  ];

  const hashed = await bcrypt.hash(DEFAULT_PASSWORD, 10);
  const groupIds = new Map<string, number>();

  for (const item of demoStudents) {
    if (!groupIds.has(item.groupName)) {
      const group =
        (await prisma.group.findFirst({ where: { name: item.groupName } })) ??
        (await prisma.group.create({ data: { name: item.groupName } }));
      groupIds.set(item.groupName, group.id);
    }

    await prisma.user.upsert({
      where: { studentId: item.studentId },
      update: { groupId: groupIds.get(item.groupName) },
      create: {
        name: item.name,
        studentId: item.studentId,
        password: hashed,
        role: UserRole.USER,
        roles: [UserRole.USER],
        groupId: groupIds.get(item.groupName),
      },
    });
  }
  console.log(`✓ 已创建 ${demoStudents.length} 名示例学生（默认密码 ${DEFAULT_PASSWORD}）`);

  // 每组第一人设为组长
  for (const [groupName, groupId] of groupIds) {
    const first = demoStudents.find((s) => s.groupName === groupName);
    if (!first) continue;
    const leader = await prisma.user.findUnique({ where: { studentId: first.studentId } });
    if (!leader) continue;
    await prisma.group.update({ where: { id: groupId }, data: { leaderId: leader.id } });
    await prisma.user.update({
      where: { id: leader.id },
      data: { role: UserRole.GROUP_ADMIN, roles: [UserRole.USER, UserRole.GROUP_ADMIN] },
    });
  }
  console.log('✓ 已设置各组组长');

  // 示例公告
  const announcementCount = await prisma.announcement.count();
  if (announcementCount === 0) {
    await prisma.announcement.create({
      data: {
        title: '欢迎使用 ClassHub',
        content:
          '同学们好！本系统用于记录小组积分、发布公告与值日安排。每周五 23:59:59 积分自动清零并存档排行榜，请及时查看自己的积分明细。',
        type: 'important',
        authorId: teacher.id,
      },
    });
    console.log('✓ 已创建示例公告');
  }

  // 本周值日（组的先后顺序 = 建组顺序）
  const order = [...groupIds.values()];
  const startDate = getWeekStart();
  const firstGroupId = order[0];
  if (firstGroupId) {
    await prisma.dutyRecord.deleteMany({ where: { startDate } });
    for (const location of ['indoor', 'outdoor'] as const) {
      await prisma.dutyRecord.create({
        data: {
          groupId: firstGroupId,
          weekNumber: getWeekNumber(startDate),
          startDate,
          location,
          dutyType: location === 'indoor' ? '扫地' : null,
          nightShift1: '张小明,李小红',
        },
      });
    }
    console.log('✓ 已生成本周值日记录');
  }

  // 示例积分
  const scoreCount = await prisma.scoreRecord.count();
  if (scoreCount === 0) {
    const students = await prisma.user.findMany({
      where: { role: { not: UserRole.SUPER_ADMIN } },
      take: 6,
    });
    const reasons: { value: number; reason: string; subject: TeacherSubject }[] = [
      { value: 5, reason: '课堂积极发言', subject: TeacherSubject.CHINESE },
      { value: 3, reason: '作业按时完成', subject: TeacherSubject.MATH },
      { value: -2, reason: '上课说话', subject: TeacherSubject.ENGLISH },
      { value: 4, reason: '小组合作表现好', subject: TeacherSubject.BIOLOGY },
    ];
    for (const [index, student] of students.entries()) {
      const item = reasons[index % reasons.length];
      if (!student.groupId) continue;
      await prisma.scoreRecord.create({
        data: {
          userId: student.id,
          groupId: student.groupId,
          value: item.value,
          subject: item.subject,
          reason: item.reason,
          operatorId: teacher.id,
          weekStart: startDate,
        },
      });
    }
    console.log('✓ 已创建示例积分记录');
  }

  console.log('数据初始化完成 🎉');
}

main()
  .catch((err) => {
    console.error('初始化失败', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
