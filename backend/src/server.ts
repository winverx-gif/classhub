import http from 'http';
import dotenv from 'dotenv';
import createApp from './app';
import prisma from './utils/prisma';
import { initSocket } from './socket';
import { initStudyChat } from './socket/studyChat';
import { cleanupOldMessages } from './services/chatService';
import { initCronJobs } from './cron/weeklyReset';

dotenv.config();

const PORT = Number(process.env.PORT || 3001);
/** 自习室聊天记录保留天数（上游也是 7 天） */
const CHAT_RETENTION_DAYS = 7;

const runChatCleanup = async () => {
  try {
    const removed = await cleanupOldMessages(CHAT_RETENTION_DAYS);
    if (removed > 0) console.log(`🧹 自习室：清掉了 ${removed} 条 ${CHAT_RETENTION_DAYS} 天前的聊天记录`);
  } catch (error) {
    console.error('自习室聊天清理失败', error);
  }
};

const bootstrap = async () => {
  const app = createApp();
  const server = http.createServer(app);

  initSocket(server);
  // 自习室聊天走原生 WebSocket（前端是 Vue 那套，用不了 Socket.IO 的协议）
  initStudyChat(server);
  initCronJobs();

  // 启动时先清一次，之后每天清一次（只删 7 天前的聊天记录，不动别的表）
  void runChatCleanup();
  setInterval(() => void runChatCleanup(), 24 * 60 * 60 * 1000).unref();

  server.listen(PORT, () => {
    console.log(`✅ 后端已启动: http://localhost:${PORT}/api`);
  });

  const shutdown = async (signal: string) => {
    console.log(`\n收到 ${signal}，正在优雅退出...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

bootstrap().catch(async (err) => {
  console.error('❌ 服务启动失败', err);
  await prisma.$disconnect();
  process.exit(1);
});

process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason));
