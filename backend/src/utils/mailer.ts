import { randomUUID } from 'crypto';
import net from 'net';
import os from 'os';
import tls from 'tls';

/**
 * 极简 SMTP 发信器（「邮箱验证码找回密码 / 绑定邮箱」用）
 *
 * 为什么自己写、不用 nodemailer：
 *   这个项目跑在班级的笔记本上，能少一个依赖就少一个依赖（不用 npm install，不用联网）。
 *   只用 Node 自带的 net / tls 就能把一封纯文本邮件发出去，够用而且可控。
 *
 * 配置（写在 backend/.env，全部可选；只要没配 SMTP_HOST/SMTP_USER/SMTP_PASS 就算「没开启邮箱功能」）：
 *   SMTP_HOST=smtp.qq.com       邮箱服务器地址
 *   SMTP_PORT=465               端口：465 用 SSL（推荐），587 用 STARTTLS
 *   SMTP_SECURE=true            true=直接 SSL（465）；false=先明文，服务器支持就自动升级 STARTTLS
 *   SMTP_USER=xxx@qq.com        登录账号（也是默认发件地址）
 *   SMTP_PASS=xxxxxxxxxxxx      授权码（不是邮箱登录密码！QQ 邮箱在设置→账号里生成）
 *   SMTP_FROM=xxx@qq.com        发件地址，一般不用填（默认与 SMTP_USER 相同）
 *   SMTP_FROM_NAME=ClassHub 班级系统   发件人显示名
 *
 * 用 setup-smtp.ps1 可以交互式填好这些配置。
 */

export interface MailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  fromName: string;
}

export interface MailOptions {
  to: string;
  subject: string;
  text: string;
}

/** 发信相关的错误：message 是可以直接给用户看的中文 */
export class MailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailError';
  }
}

const CONNECT_TIMEOUT_MS = 15000;
const SESSION_TIMEOUT_MS = 20000;
/** 整封信最多发多久 */
const SEND_TIMEOUT_MS = 30000;
const IDLE_TIMEOUT_MS = 2000;

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** 粗略判断是不是一个像样的邮箱地址 */
export const isEmailLike = (value: string): boolean => EMAIL_PATTERN.test((value ?? '').trim());

/** 统一处理邮箱：去空格 + 转小写（邮箱大小写不敏感） */
export const normalizeEmail = (value: string): string => (value ?? '').trim().toLowerCase();

const readEnv = (key: string): string => (process.env[key] ?? '').trim();

/** 读配置；只要关键项缺一个就返回 null（= 功能未开启） */
export const getMailConfig = (): MailConfig | null => {
  const host = readEnv('SMTP_HOST');
  const user = readEnv('SMTP_USER');
  // 授权码偶尔会被复制成「xxxx xxxx xxxx xxxx」，空格要去掉
  const pass = readEnv('SMTP_PASS').replace(/\s+/g, '');
  if (!host || !user || !pass) return null;

  const port = Number(readEnv('SMTP_PORT')) || 465;
  const secureEnv = readEnv('SMTP_SECURE').toLowerCase();
  const secure = secureEnv
    ? ['1', 'true', 'yes', 'on'].includes(secureEnv)
    : port === 465;

  return {
    host,
    port,
    secure,
    user,
    pass,
    from: readEnv('SMTP_FROM') || user,
    fromName: readEnv('SMTP_FROM_NAME') || 'ClassHub 班级系统',
  };
};

/** 邮箱功能是否已开启（前端 /auth/config 会读它决定是否显示「忘记密码」入口） */
export const isMailConfigured = (): boolean => getMailConfig() !== null;

// ---------------------------------------------------------------- 编码工具

const isAscii = (text: string): boolean => /^[\x20-\x7e]*$/.test(text);

/** 含中文的标题要按 RFC 2047 编码，否则会变成乱码 */
const encodeHeader = (text: string): string =>
  isAscii(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;

const formatAddress = (name: string, address: string): string => {
  if (!name) return `<${address}>`;
  const safe = name.replace(/[\\"]/g, '');
  return isAscii(safe) ? `"${safe}" <${address}>` : `${encodeHeader(safe)} <${address}>`;
};

/** base64 正文按每行 76 个字符折行（SMTP 单行上限 998） */
const wrapBase64 = (text: string): string =>
  text.replace(/(.{76})/g, '$1\r\n').replace(/\r\n$/, '');

const buildMessage = (config: MailConfig, options: MailOptions): string => {
  const body = wrapBase64(Buffer.from(options.text, 'utf8').toString('base64'));
  return [
    `Date: ${new Date().toUTCString()}`,
    `From: ${formatAddress(config.fromName, config.from)}`,
    `To: <${options.to}>`,
    `Subject: ${encodeHeader(options.subject)}`,
    `Message-ID: <${randomUUID()}@classhub>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    'X-Mailer: ClassHub',
    '',
    body,
  ].join('\r\n');
};

// ---------------------------------------------------------------- SMTP 会话

interface SmtpReply {
  code: number;
  text: string;
}

const describeNetworkError = (err: Error, host: string, port: number): MailError => {
  const code = (err as NodeJS.ErrnoException).code ?? '';
  const base = `连不上邮箱服务器 ${host}:${port}`;
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return new MailError(`${base}：服务器地址（SMTP_HOST）填错了，或者这台电脑没联网`);
    case 'ECONNREFUSED':
      return new MailError(`${base}：端口不对（465 用 SSL、587 用 STARTTLS），或防火墙挡住了`);
    case 'ETIMEDOUT':
      return new MailError(`${base}：连接超时，检查网络，或把端口换成 465`);
    case 'CERT_HAS_EXPIRED':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return new MailError(`${base}：SSL 证书校验没通过（换回 465 端口一般就好了）`);
    default:
      return new MailError(`${base}（${err.message}）`);
  }
};

const clientHostname = (): string => {
  const name = (os.hostname() || '').replace(/[^A-Za-z0-9.-]/g, '');
  return name && name.includes('.') ? name : 'classhub.local';
};

class SmtpClient {
  private socket: net.Socket | null = null;
  private pending = '';
  private queue: SmtpReply[] = [];
  private resolveNext: ((reply: SmtpReply) => void) | null = null;
  private rejectNext: ((err: Error) => void) | null = null;
  private failure: Error | null = null;

  constructor(private readonly config: MailConfig) {}

  // ---------- 连接 ----------

  private prepare(socket: net.Socket): void {
    this.pending = '';
    socket.setEncoding('utf8');
    socket.setTimeout(SESSION_TIMEOUT_MS);
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
    socket.on('timeout', this.onTimeout);
    this.socket = socket;
  }

  private detach(): void {
    const socket = this.socket;
    if (!socket) return;
    socket.off('data', this.onData);
    socket.off('error', this.onError);
    socket.off('close', this.onClose);
    socket.off('timeout', this.onTimeout);
    this.pending = '';
    this.socket = null;
  }

  private onData = (chunk: string | Buffer): void => {
    this.pending += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    for (;;) {
      const reply = this.takeReply();
      if (!reply) break;
      if (this.resolveNext) {
        const resolve = this.resolveNext;
        this.resolveNext = null;
        this.rejectNext = null;
        resolve(reply);
      } else {
        this.queue.push(reply);
      }
    }
  };

  /** 从缓冲里取出一个完整回复（多行回复以「250-」开头、以「250 」结尾） */
  private takeReply(): SmtpReply | null {
    const lines = this.pending.split('\r\n');
    if (lines.length < 2) return null; // 最后一段可能还没收完
    const complete = lines.slice(0, -1);
    const used: string[] = [];
    for (const line of complete) {
      used.push(line);
      if (/^\d{3} /.test(line)) {
        this.pending = lines.slice(used.length).join('\r\n');
        return {
          code: Number(line.slice(0, 3)),
          text: used.join(' | ').replace(/\s*\|/g, ' |').trim(),
        };
      }
      if (!/^\d{3}[- ]/.test(line)) {
        // 不是标准回复行：丢掉这一段，避免卡死
        break;
      }
    }
    return null;
  }

  private onError = (err: Error): void => {
    this.fail(describeNetworkError(err, this.config.host, this.config.port));
  };

  private onTimeout = (): void => {
    this.fail(new MailError('邮箱服务器一直没有回应（超时），稍后再试或换个时间'));
  };

  private onClose = (): void => {
    this.fail(new MailError('邮箱服务器把连接断开了'));
  };

  private fail(err: Error): void {
    if (!this.failure) this.failure = err;
    if (this.rejectNext) {
      const reject = this.rejectNext;
      this.rejectNext = null;
      this.resolveNext = null;
      reject(this.failure);
    }
    this.destroy();
  }

  destroy(): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    try {
      socket.off('data', this.onData);
      socket.off('error', this.onError);
      socket.off('close', this.onClose);
      socket.off('timeout', this.onTimeout);
      socket.destroy();
    } catch {
      /* 忽略 */
    }
  }

  /** 建立 TCP / TLS 连接（先挂好监听，避免问候语在连接回调之前到达而丢失） */
  private connect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const { host, port, secure } = this.config;
      let socket: net.Socket;
      try {
        socket = secure
          ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
          : net.connect({ host, port });
      } catch (err) {
        reject(describeNetworkError(err as Error, host, port));
        return;
      }

      this.prepare(socket);

      let done = false;
      const readyEvent = secure ? 'secureConnect' : 'connect';
      const timer = setTimeout(() => {
        finish(() => reject(new MailError(`连接邮箱服务器超时（${host}:${port}）`)));
      }, CONNECT_TIMEOUT_MS);
      if (typeof timer.unref === 'function') timer.unref();

      const onReady = (): void => finish(() => resolve());
      const onFail = (err: Error): void =>
        finish(() => reject(describeNetworkError(err, host, port)));
      const onClosed = (): void => finish(() => reject(new MailError('还没连上就被断开了')));

      function finish(action: () => void): void {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket.off(readyEvent, onReady);
        socket.off('error', onFail);
        socket.off('close', onClosed);
        action();
      }

      socket.once(readyEvent, onReady);
      socket.once('error', onFail);
      socket.once('close', onClosed);
    });
  }

  // ---------- 收发 ----------

  private writeRaw(data: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || socket.destroyed) {
        reject(this.failure ?? new MailError('与邮箱服务器的连接已断开'));
        return;
      }
      socket.write(data, (err) => (err ? reject(err) : resolve()));
    });
  }

  private readReply(): Promise<SmtpReply> {
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<SmtpReply>((resolve, reject) => {
      this.resolveNext = resolve;
      this.rejectNext = reject;
    });
  }

  private async command(line: string): Promise<SmtpReply> {
    await this.writeRaw(`${line}\r\n`);
    return this.readReply();
  }

  // ---------- 协议流程 ----------

  private async authFailed(reply: SmtpReply, fallback: SmtpReply): Promise<never> {
    const target = reply.code >= 500 && fallback.code >= 500 ? fallback : reply;
    if (target.code === 535 || target.code === 534 || target.code === 530) {
      throw new MailError('邮箱拒绝了登录：授权码（SMTP_PASS）不对，或这个邮箱没开启 SMTP 服务');
    }
    throw new MailError(`邮箱登录失败（${target.code} ${target.text}）`);
  }

  private async auth(): Promise<void> {
    const { user, pass } = this.config;
    if (!user || !pass) return;

    const start = await this.command('AUTH LOGIN');
    if (start.code === 334) {
      const userStep = await this.command(Buffer.from(user, 'utf8').toString('base64'));
      if (userStep.code !== 334) await this.authFailed(userStep, start);
      const passStep = await this.command(Buffer.from(pass, 'utf8').toString('base64'));
      if (passStep.code !== 235) await this.authFailed(passStep, start);
      return;
    }

    // 少数服务器只认 AUTH PLAIN
    const token = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf8').toString('base64');
    const plain = await this.command(`AUTH PLAIN ${token}`);
    if (plain.code !== 235) await this.authFailed(plain, start);
  }

  async open(): Promise<void> {
    await this.connect();

    const greeting = await this.readReply();
    if (greeting.code !== 220) {
      throw new MailError(`邮箱服务器没有正常问候（${greeting.code} ${greeting.text}）`);
    }

    let ehlo = await this.command(`EHLO ${clientHostname()}`);
    if (ehlo.code !== 250) {
      ehlo = await this.command(`HELO ${clientHostname()}`);
      if (ehlo.code !== 250) throw new MailError(`邮箱服务器拒绝了 EHLO（${ehlo.text}）`);
    }

    // 明文端口（587/25）：服务器支持就升级成加密连接，否则明文继续（仅限本机测试用）
    if (!this.config.secure && /STARTTLS/i.test(ehlo.text)) {
      const starttls = await this.command('STARTTLS');
      if (starttls.code === 220) {
        await this.upgrade();
        const again = await this.command(`EHLO ${clientHostname()}`);
        if (again.code !== 250) throw new MailError(`STARTTLS 之后 EHLO 失败（${again.text}）`);
      }
    }

    await this.auth();
  }

  private upgrade(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const plainSocket = this.socket;
      if (!plainSocket) {
        reject(new MailError('STARTTLS 失败：连接已断开'));
        return;
      }
      const host = this.config.host;
      const secureSocket = tls.connect({ socket: plainSocket, servername: host });
      this.detach();
      this.prepare(secureSocket);

      const timer = setTimeout(() => {
        finish(() => reject(new MailError('STARTTLS 握手超时')));
      }, CONNECT_TIMEOUT_MS);
      if (typeof timer.unref === 'function') timer.unref();

      const onReady = (): void => finish(() => resolve());
      const onFail = (err: Error): void =>
        finish(() => reject(describeNetworkError(err, host, this.config.port)));

      function finish(action: () => void): void {
        clearTimeout(timer);
        secureSocket.off('secureConnect', onReady);
        secureSocket.off('error', onFail);
        action();
      }

      secureSocket.once('secureConnect', onReady);
      secureSocket.once('error', onFail);
    });
  }

  async send(options: MailOptions): Promise<void> {
    const message = buildMessage(this.config, options);

    const from = await this.command(`MAIL FROM:<${this.config.from}>`);
    if (from.code !== 250) {
      throw new MailError(`发件地址被拒绝（${from.code} ${from.text}），检查 SMTP_FROM / SMTP_USER 是否一致`);
    }

    const to = await this.command(`RCPT TO:<${options.to}>`);
    if (to.code !== 250 && to.code !== 251) {
      throw new MailError(`收件地址被拒绝（${to.code} ${to.text}）`);
    }

    const data = await this.command('DATA');
    if (data.code !== 354) {
      throw new MailError(`邮箱服务器不接受邮件内容（${data.code} ${data.text}）`);
    }

    await this.writeRaw(`${message}\r\n.\r\n`);
    const result = await this.readReply();
    if (result.code !== 250) {
      throw new MailError(`邮件被退回（${result.code} ${result.text}）`);
    }
  }

  async quit(): Promise<void> {
    try {
      await this.command('QUIT');
      await new Promise((resolve) => setTimeout(resolve, IDLE_TIMEOUT_MS / 100));
    } catch {
      /* 退出失败无所谓，邮件已经发出去了 */
    }
    this.destroy();
  }
}

/**
 * 发一封纯文本邮件。失败会抛 MailError，message 是可以直接展示给用户的中文。
 */
export const sendMail = async (options: MailOptions): Promise<void> => {
  const config = getMailConfig();
  if (!config) {
    throw new MailError('还没有配置发信邮箱（backend/.env 里的 SMTP_* 都是空的）');
  }
  const to = normalizeEmail(options.to);
  if (!isEmailLike(to)) throw new MailError('收件邮箱地址不正确');

  const client = new SmtpClient(config);
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      (async () => {
        await client.open();
        await client.send({ ...options, to });
        await client.quit();
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new MailError('发送邮件超时（30 秒），稍后再试')),
          SEND_TIMEOUT_MS,
        );
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
  } catch (err) {
    client.destroy();
    throw err instanceof MailError ? err : new MailError(`发送邮件失败（${(err as Error).message}）`);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export interface MailStatus {
  enabled: boolean;
  host?: string;
  port?: number;
  secure?: boolean;
  from?: string;
}

/** 给「自检脚本 / 状态接口」看的配置摘要（不含密码） */
export const describeMailConfig = (): MailStatus => {
  const config = getMailConfig();
  if (!config) return { enabled: false };
  return {
    enabled: true,
    host: config.host,
    port: config.port,
    secure: config.secure,
    from: config.from,
  };
};
