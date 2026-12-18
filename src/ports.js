/**
 * 禁用端口清单、判定，以及「起监听时避开禁用端口」的公共逻辑。
 *
 * 背景（这是个真实会咬人的坑）：
 *
 *   WHATWG Fetch 规范和所有浏览器都内置了一张「坏端口」名单。向这些端口发起的请求
 *   会在**真正发出之前**被直接拒绝（undici 报 `bad port`），连接根本不会建立。
 *   Node 原生的 http.request / https.request **不受**这份名单约束——所以同一个端口，
 *   curl 和自建客户端连得上，浏览器和 fetch 客户端按规范拒绝。
 *
 *   后果：代理如果监听在清单内的端口上，服务端一切正常、日志一片干净，
 *   但客户端「起来了却谁都连不上」。
 *
 *   本清单与当前运行时内置 undici 的 badPortsSet 逐项一致（82 项）。
 *   test/ports.test.mjs 会拿运行时源码逐项核对：Node 升级改了名单，测试会红，
 *   而不是等到用户连不上才发现。
 *
 * 第二类坑是「监听直接失败」：端口被占（EADDRINUSE），或被系统/虚拟交换机保留
 * （Windows 上 Hyper-V / WSL2 / Docker 会动态保留一段端口，段内的端口绑定报
 *  EACCES——它跟管理员权限无关，提权也解不了）。这类只能换端口重试。
 * 默认仍然尊重用户显式写下的端口；只有 autoPort 打开时才重挑，并在回调里
 * 把「被拒的端口 + 原因」报给调用方写日志，免得静默换端口让客户端连不上。
 */

/** 升序、唯一的禁用端口全集（WHATWG Fetch 规范 / undici badPortsSet）。 */
export const FORBIDDEN_PORTS = [
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103,
  104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513,
  514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719,
  1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679,
  6697, 10080,
];

const FORBIDDEN_PORT_SET = new Set(FORBIDDEN_PORTS);

/**
 * 端口是否在禁用清单里。
 *
 * 只认「整数的端口号」：null / undefined / 字符串 / 小数一律 false，
 * 交给调用方按自己的语义处理（0 表示让系统分配，不在清单内）。
 */
export function isForbiddenPort(port) {
  return typeof port === 'number' && Number.isInteger(port) && FORBIDDEN_PORT_SET.has(port);
}

/**
 * 让 server 监听，并在「系统自动分配的端口命中禁用清单」时换一个。
 *
 * 只轮换 `port === 0` 的情况：那是「随便给我一个端口」，换一个不违背用户意图；
 * 用户显式写下的端口要尊重（哪怕它在清单里），提醒交给 doctor 去做。
 *
 * 轮换做法是 close 之后重新 listen——同一个 server 对象可以反复 listen，
 * Node 会重建内部句柄（test/ports.test.mjs 有覆盖）。
 *
 * 可重试的监听错误：端口被占 / 被系统保留。其他错误（如地址不存在）不重试。
 */
export const RETRYABLE_LISTEN_ERRORS = new Set(['EADDRINUSE', 'EACCES']);

/**
 * 关闭一次失败的 listen 留下的句柄。server 可能从未真正 listening 成功，
 * 此时 close() 会用 ERR_SERVER_NOT_RUNNING 回调——吞掉即可，不能让清理盖过原始错误。
 */
function closeFailedServer(server) {
  return new Promise((resolve) => {
    try {
      server.closeAllConnections?.();
      const done = () => resolve();
      server.close(done);
    } catch {
      resolve();
    }
  });
}

/**
 * 每次 listen 失败后，Node 内部挂在 'listening' 上的监听器不会自动摘掉，
 * 连试几十个端口就会触发 MaxListenersExceededWarning。这里只清 'listening'：
 * 我们自己的 error 监听已在 promise 里移除，常驻的 error 处理器不能误伤。
 */
function clearFailedListenListeners(server) {
  for (const listener of server.listeners('listening')) {
    server.removeListener('listening', listener);
  }
}

/**
 * 让 server 监听，并避开两类「起不来 / 连不上」的端口。
 *
 * 1. port === 0（系统分配）：若命中 WHATWG 禁用清单就换一个（undici/fetch 客户端会拒绝连接）。
 * 2. autoPort === true（显式开关）：绑定报 EADDRINUSE / EACCES 时把端口号 +1 重试，
 *    最多 maxAttempts 次。用户没开这个开关时，显式端口的绑定错误原样抛出。
 *
 * 换端口前必须 close 掉失败的句柄：Node 的 server 可以反复 listen，但失败后的
 * 句柄状态要让 close() 清一遍，否则下一次 listen 可能仍复用旧句柄。
 *
 * @param {import('node:http').Server|import('node:https').Server} server
 * @param {{port?: number, host?: string, maxAttempts?: number, autoPort?: boolean,
 *          onAbandon?: (port: number, reason: string) => void,
 *          onRetry?: (port: number, error: Error, attempt: number, maxAttempts: number) => void,
 *          onGiveUp?: (port: number) => void}} options
 * @returns {Promise<import('node:net').AddressInfo>} 最终监听地址
 */
export async function listenUntilUsablePort(server, options = {}) {
  const {
    port,
    host,
    autoPort = false,
    maxAttempts = 128,
    onAbandon = null,
    onRetry = null,
    onGiveUp = null,
  } = options;

  let attempts = 0;
  let candidate = port;
  for (;;) {
    attempts += 1;
    let address;
    try {
      address = await new Promise((resolve, reject) => {
        const onStartupError = (error) => {
          server.removeListener('error', onStartupError);
          reject(error);
        };
        server.once('error', onStartupError);
        try {
          server.listen(candidate, host, () => {
            server.removeListener('error', onStartupError);
            resolve(server.address());
          });
        } catch (error) {
          server.removeListener('error', onStartupError);
          reject(error);
        }
      });
    } catch (error) {
      const retryable = autoPort && RETRYABLE_LISTEN_ERRORS.has(error && error.code);
      if (!retryable || attempts >= maxAttempts) throw error;
      if (typeof onRetry === 'function') onRetry(candidate, error, attempts, maxAttempts);
      // 显式端口逐个 +1 重试；port:0 继续让系统分配（+1 会掉进特权端口区）。
      if (Number(candidate) > 0) candidate = Number(candidate) + 1;
      await closeFailedServer(server);
      clearFailedListenListeners(server);
      continue;
    }

    // 自动分配的端口才有得选；显式配置的端口哪怕在清单里也原样返回
    const forbidden = port === 0 && isForbiddenPort(address && address.port);
    if (!forbidden || attempts >= maxAttempts) {
      if (forbidden && typeof onGiveUp === 'function') onGiveUp(address.port);
      return address;
    }

    if (typeof onAbandon === 'function') onAbandon(address.port, 'forbidden');
    await new Promise((resolve) => {
      // 这个端口反正不要了，把它上面可能已经建起来的连接一并收掉，
      // 否则 close() 会一直等下去
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
}
