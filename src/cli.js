import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_CONFIG, buildConfig, parseUpstream, resolveLogFile } from './config.js';
import { classifyToken, credentialFilePath, runDeviceFlow, tokenFromEnv } from './copilot.js';
import { renderDiagnosis, runDoctor } from './doctor.js';
import { NAME, VERSION } from './index.js';
import { Logger, logDetail } from './logger.js';
import { MESSAGES, getLang, normalizeLang, setLang, t } from './messages.js';
import { createProxyServer } from './proxy.js';
import { loadPresetModels, renderModelTable } from './model-catalog.js';
import { SETUP_PRESETS, runSetup, updateConfigModels } from './setup.js';
import { readUsageReport } from './usage.js';

/** 帮助文本用到的默认值快照。 */
const HELP_DEFAULTS = {
  port: DEFAULT_CONFIG.listen.port,
  host: DEFAULT_CONFIG.listen.host,
  timeoutMs: DEFAULT_CONFIG.request.timeoutMs,
  maxBodyBytes: DEFAULT_CONFIG.request.maxBodyBytes,
};

/** 生成帮助文本；默认语言为英文，`--lang zh` 时给中文。 */
export function helpText(lang = getLang()) {
  const previous = getLang();
  setLang(lang);
  const text = t('cli.help', { name: NAME, version: VERSION, defaults: HELP_DEFAULTS });
  setLang(previous);
  return text;
}

/** 向后兼容的英文帮助常量（历史导出名）。 */
export const HELP = helpText('en');

/** 示例配置模板；默认语言为英文，`--init --lang zh` 时给中文。 */
export function sampleConfig(lang = getLang()) {
  return MESSAGES[normalizeLang(lang) || 'en']?.['cli.sampleConfig']() ?? MESSAGES.en['cli.sampleConfig']();
}

/** 向后兼容的英文示例配置常量（历史导出名）。 */
export const SAMPLE_CONFIG = sampleConfig('en');

const VALUE_FLAGS = new Set([
  '-c',
  '--config',
  '-p',
  '--port',
  '--host',
  '-u',
  '--upstream',
  '--base-path',
  '--path-rewrite',
  '--inject',
  '--body-inject',
  '--model-prefix',
  '--model-map',
  '--session-header',
  '--session-field',
  '--session-id-format',
  '--request-id-format',
  '--timeout',
  '--max-body',
  '-l',
  '--lang',
  '--log-level',
  '--log-file',
  '--log-format',
  '--export-endpoint',
  '--usage-file',
]);

/**
 * 预扫描命令行里的 --lang / -l（以及 PROXY_LANG 环境变量）。
 *
 * 存在的理由：parseArgv 自身可能抛错（比如拼错的参数名），而那时还没走到
 * 「合并配置」那一步。先扫一遍拿到语言，报错才会用用户想要的语言。
 */
function scanLang(argv, env = {}) {
  let found = null;
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '-l' || raw === '--lang') {
      if (argv[i + 1] !== undefined) found = argv[i + 1];
    } else if (raw.startsWith('--lang=') || raw.startsWith('-l=')) {
      found = raw.slice(raw.indexOf('=') + 1);
    }
  }
  if (found === null) found = env.PROXY_LANG ?? null;
  return normalizeLang(found);
}

function setByPath(target, keyPath, value) {
  let cursor = target;
  for (let i = 0; i < keyPath.length - 1; i += 1) {
    const key = keyPath[i];
    if (!cursor[key] || typeof cursor[key] !== 'object') cursor[key] = {};
    cursor = cursor[key];
  }
  cursor[keyPath[keyPath.length - 1]] = value;
}

function splitOnce(text, separator) {
  const index = text.indexOf(separator);
  if (index === -1) return [text, undefined];
  return [text.slice(0, index), text.slice(index + separator.length)];
}

/**
 * 解析命令行参数，返回用户显式给出的配置片段。
 * 纯函数，不触碰进程状态，便于单元测试。
 */
export function parseArgv(argv) {
  // argv 里明确写了 --lang 时，连本函数自己的报错也用该语言
  const detected = scanLang(argv);
  if (detected) setLang(detected);

  const flags = {};
  const push = (keyPath, value) => {
    const current = keyPath.reduce((acc, key) => acc?.[key], flags);
    if (Array.isArray(current)) current.push(value);
    else setByPath(flags, keyPath, [value]);
  };

  let configFile = null;
  let printConfig = false;
  let initFile = null;
  let initRequested = false;
  let dryRun = false;
  let doctor = false;
  let doctorModel = null;
  let loginCopilot = false;
  let setupRequested = false;
  let setupPreset = null;
  let setupOutput = null;
  let setupTokenEnv = null;
  let modelsRequested = false;
  let modelsPreset = 'opencode-go';
  let modelsUpdate = null;
  let modelsInPlace = false;
  let noModels = false;
  let usageRequested = false;
  let usageFile = null;

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (!raw.startsWith('-')) {
      throw new Error(t('cli.err.unknownArg', { raw }));
    }
    const [flag, inlineValue] = splitOnce(raw, '=');
    const takeValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) throw new Error(t('cli.err.missingValue', { flag }));
      i += 1;
      return next;
    };

    switch (flag) {
      case '-h':
      case '--help':
        return { help: true };
      case '-v':
      case '--version':
        return { version: true };
      case '-c':
      case '--config':
        configFile = takeValue();
        break;
      case '--print-config':
        printConfig = true;
        break;
      case '--dry-run':
        dryRun = true;
        break;
      case '--doctor':
        doctor = true;
        break;
      case '--model':
        // 只服务于 --dry-run / --doctor：指定一个样例模型名来演示解析结果
        doctorModel = takeValue();
        break;
      case '--login-copilot':
        loginCopilot = true;
        break;
      case '--setup':
        setupRequested = true;
        if (inlineValue !== undefined) {
          setupPreset = inlineValue;
        } else if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
          i += 1;
          setupPreset = argv[i];
        }
        break;
      case '--setup-out':
        setupOutput = takeValue();
        break;
      case '--setup-env':
        setupTokenEnv = takeValue();
        break;
      case '--models':
        modelsRequested = true;
        modelsPreset = inlineValue !== undefined
          ? inlineValue
          : (argv[i + 1] && !argv[i + 1].startsWith('-') ? (i += 1, argv[i]) : 'opencode-go');
        break;
      case '--models-update':
        modelsRequested = true;
        modelsUpdate = takeValue();
        break;
      case '--in-place':
        modelsInPlace = true;
        break;
      case '--no-models':
        noModels = true;
        break;
      case '--usage':
        usageRequested = true;
        break;
      case '--usage-file':
        usageRequested = true;
        usageFile = takeValue();
        break;
      case '--init': {
        initRequested = true;
        if (inlineValue !== undefined) {
          initFile = inlineValue;
        } else if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
          i += 1;
          initFile = argv[i];
        }
        break;
      }
      case '-p':
      case '--port':
        setByPath(flags, ['listen', 'port'], Number(takeValue()));
        break;
      case '--port-auto':
        setByPath(flags, ['listen', 'autoPort'], true);
        break;
      case '--no-port-auto':
        setByPath(flags, ['listen', 'autoPort'], false);
        break;
      case '--host':
        setByPath(flags, ['listen', 'host'], takeValue());
        break;
      case '-u':
      case '--upstream':
        setByPath(flags, ['upstream'], parseUpstream(takeValue()));
        break;
      case '--base-path':
        setByPath(flags, ['upstream', 'basePath'], takeValue());
        break;
      case '-l':
      case '--lang': {
        const value = takeValue();
        // 归一化已知写法（zh-CN → zh）；识别不了的先原样留下，由配置校验统一报错
        setByPath(flags, ['lang'], normalizeLang(value) || value);
        break;
      }
      case '--path-rewrite': {
        const [pattern, replacement] = splitOnce(takeValue(), '=>');
        if (replacement === undefined) throw new Error(t('cli.err.pathRewriteFormat'));
        push(['request', 'pathRewrite'], { pattern, replacement });
        break;
      }
      case '--inject': {
        const [name, value] = splitOnce(takeValue(), '=');
        if (value === undefined) throw new Error(t('cli.err.injectFormat'));
        setByPath(flags, ['inject', 'headers', name], value);
        break;
      }
      case '--body-inject': {
        const [key, value] = splitOnce(takeValue(), '=');
        if (value === undefined) throw new Error(t('cli.err.bodyInjectFormat'));
        setByPath(flags, ['inject', 'body', key], value);
        break;
      }
      case '--model-prefix':
        push(['model', 'stripPrefixes'], takeValue());
        break;
      case '--model-map': {
        const [alias, real] = splitOnce(takeValue(), '=');
        if (real === undefined) throw new Error(t('cli.err.modelMapFormat'));
        setByPath(flags, ['model', 'map', alias], real);
        break;
      }
      case '--transformer':
        // 可重复；与 --model-prefix 一样是「整体替换」，不是追加
        push(['transformers', 'enabled'], takeValue());
        break;
      case '--router':
        // 强制所有请求走指定桶，优先级高于规则与 enabled
        setByPath(flags, ['router', 'forced'], takeValue());
        break;
      case '--no-router':
        setByPath(flags, ['router', 'enabled'], false);
        break;
      case '--protocol':
        // 强制所有请求转成指定协议再发上游，优先级高于 enabled 与 routes
        setByPath(flags, ['protocol', 'forced'], takeValue());
        break;
      case '--no-protocol':
        setByPath(flags, ['protocol', 'enabled'], false);
        break;
      case '--session-header':
        push(['session', 'headerNames'], takeValue().toLowerCase());
        break;
      case '--session-field':
        push(['session', 'bodyFields'], takeValue());
        break;
      case '--session-id-format':
        setByPath(flags, ['session', 'idFormat'], takeValue());
        break;
      case '--request-id-format':
        setByPath(flags, ['session', 'requestIdFormat'], takeValue());
        break;
      case '--no-session':
        setByPath(flags, ['session', 'enabled'], false);
        break;
      case '--no-stream':
        setByPath(flags, ['response', 'stream'], false);
        break;
      case '--timeout':
        setByPath(flags, ['request', 'timeoutMs'], Number(takeValue()));
        break;
      case '--max-body':
        setByPath(flags, ['request', 'maxBodyBytes'], Number(takeValue()));
        break;
      case '--log-level':
        setByPath(flags, ['log', 'level'], takeValue());
        break;
      case '--log-file':
        setByPath(flags, ['log', 'file'], takeValue());
        break;
      case '--no-log-file':
        setByPath(flags, ['log', 'file'], false);
        break;
      case '--log-dir':
        setByPath(flags, ['log', 'dir'], takeValue());
        break;
      case '--log-rotate':
        setByPath(flags, ['log', 'rotate'], takeValue().toLowerCase());
        break;
      case '--log-keep-days':
        setByPath(flags, ['log', 'keepDays'], Number(takeValue()));
        break;
      case '--log-format':
        setByPath(flags, ['log', 'format'], takeValue().toLowerCase());
        break;
      case '--no-metrics':
        setByPath(flags, ['metrics', 'enabled'], false);
        break;
      case '--no-dashboard':
        setByPath(flags, ['dashboard', 'enabled'], false);
        break;
      case '--export-endpoint': {
        const endpoint = takeValue();
        setByPath(flags, ['export', 'enabled'], true);
        setByPath(flags, ['export', 'endpoint'], endpoint);
        break;
      }
      default:
        if (VALUE_FLAGS.has(flag)) throw new Error(t('cli.err.notImplemented', { flag }));
        throw new Error(t('cli.err.unknownFlag', { flag }));
    }
  }

  return {
    flags, configFile, printConfig, initRequested, initFile, dryRun, doctor, model: doctorModel,
    loginCopilot, setupRequested, setupPreset, setupOutput, setupTokenEnv,
    modelsRequested, modelsPreset, modelsUpdate, modelsInPlace, noModels,
    usageRequested, usageFile,
  };
}

/**
 * `--login-copilot`：跑一次 GitHub 设备流登录，把 token 存进凭据文件。
 * 只把设备码与验证地址写到终端，**绝不回显 token**。
 */
export async function runCopilotLogin({
  env = process.env,
  stdout = process.stdout,
  stderr = process.stderr,
  deviceFlow = runDeviceFlow,
} = {}) {
  stdout.write(`${t('cli.copilotLogin.start')}\n`);
  try {
    const result = await deviceFlow({
      env,
      onDeviceCode: ({ userCode, verificationUri }) => {
        stdout.write(`${t('cli.copilotLogin.code', { code: userCode, url: verificationUri })}\n`);
        stdout.write(`${t('cli.copilotLogin.waiting')}\n`);
      },
    });
    const file = credentialFilePath(env);
    const kind = classifyToken(result?.token).kind;
    // 注入的 deviceFlow 可能不带 stored；只有明确写 false 才算没存下来。
    if (result?.stored === false) {
      stderr.write(`${t('cli.copilotLogin.notSaved', { file })}\n`);
      return { ok: false, file, kind };
    }
    stdout.write(`${t('cli.copilotLogin.ok', { file, kind })}\n`);
    // 环境变量比存档优先；用户设过就必须说清楚，否则「登录了却不生效」无从解释
    const envToken = tokenFromEnv(env);
    if (envToken) stderr.write(`${t('cli.copilotLogin.envOverride', { names: envToken.envName })}\n`);
    return { ok: true, file, kind };
  } catch (error) {
    stderr.write(`${t('cli.copilotLogin.fail', { message: error.message })}\n`);
    return { ok: false, error };
  }
}


/** 轮转与归档的一行说明已移到 logger.js（doctor 也要用），这里保持既有导出名。 */
export { logDetail };

export function printBanner(logger, config, proxy, url) {
  const injected = Object.keys(config.inject.headers || {});
  logger.info(t('cli.banner.started', { name: NAME, version: VERSION }));
  logger.info(t('cli.banner.listen', { url }));
  logger.info(t('cli.banner.upstream', { url: `${proxy.upstream.protocol}://${proxy.upstream.hostHeader}${proxy.upstream.basePath}` }));
  logger.info(t('cli.banner.injectHeaders', { list: injected.length ? injected.join(', ') : t('cli.banner.none') }));
  logger.info(
    t('cli.banner.modelAliases', {
      prefix: config.model.stripPrefixes.length
        ? t('cli.banner.stripPrefixes', { list: config.model.stripPrefixes.join(', ') })
        : t('cli.banner.stripDisabled'),
      map: Object.keys(config.model.map || {}).length
        ? t('cli.banner.mapSuffix', { count: Object.keys(config.model.map).length })
        : '',
    }),
  );
  logger.info(
    t('cli.banner.session', {
      value: config.session.enabled
        ? t('cli.banner.sessionValue', {
            format: config.session.idFormat,
            requestIdFormat: config.session.requestIdFormat,
          })
        : t('cli.banner.sessionOff'),
    }),
  );
  logger.info(
    t('cli.banner.pathRewrite', {
      value: config.request.pathRewrite.length
        ? config.request.pathRewrite.map((rule) => `${rule.pattern} => ${rule.replacement}`).join(' | ')
        : t('cli.banner.pathRewritePassthrough'),
    }),
  );
  logger.info(t('cli.banner.baseUrlHeading'));
  if (config.upstream.basePath) {
    logger.info(t('cli.banner.baseUrlPrefixed', { url, basePath: config.upstream.basePath }));
    logger.info(t('cli.banner.baseUrlOtherPath', { url }));
  } else if (config.request.pathRewrite.length) {
    logger.info(t('cli.banner.baseUrlRewritten', { url }));
  } else {
    logger.info(t('cli.banner.baseUrlRaw', { url }));
  }
  logger.info(t('cli.banner.statusEndpoint', { url }));
  if (config.metrics?.enabled !== false) {
    logger.info(t('cli.banner.metricsEndpoint', { url }));
    if (config.dashboard?.enabled !== false) logger.info(t('cli.banner.dashboard', { url }));
  }
  if (config.export?.enabled === true && config.export?.endpoint) {
    logger.info(t('cli.banner.export', { endpoint: config.export.endpoint }));
  }
  if (config.usage?.enabled !== false && proxy.usage?.filePath) {
    logger.info(t('usage.banner.file', { file: proxy.usage.filePath }));
  }
  if (config.__configPath) logger.info(t('cli.banner.configFile', { path: config.__configPath }));
  if (logger.filePath) {
    logger.info(t('cli.banner.logFile', { path: logger.filePath, detail: logDetail(config.log) }));
  } else {
    logger.info(t('cli.banner.logFileOff'));
  }
}

/**
 * 安装进程级兜底。
 *
 * 默认行为下，一个未捕获异常或未处理的 Promise 拒绝会直接终止进程，
 * 而栈信息只打到 stderr —— 日志文件里一个字都不会有，
 * 表现出来就是「日志一切正常，进程却凭空消失」，极难排查。
 * 这里改成：写进日志文件 + stderr，然后**继续运行**。
 * 只有短时间内反复出错（判定为持续故障，再跑下去也没意义）才主动退出。
 */
export function installProcessGuards(logger) {
  const recent = [];
  const WINDOW_MS = 60_000;
  const LIMIT = 20;

  const record = (kind, error) => {
    const now = Date.now();
    while (recent.length && now - recent[0] > WINDOW_MS) recent.shift();
    recent.push(now);

    const detail = error?.stack || error?.message || String(error);
    logger.error(t('cli.guard.uncaught', { kind, detail }));
    try {
      // logger 的文件写入可能因磁盘/权限静默降级，stderr 是最后一道线索
      process.stderr.write(`${kind}: ${detail}\n`);
    } catch {
      /* 连 stderr 都写不进去就只能放弃 */
    }

    if (recent.length > LIMIT) {
      logger.error(t('cli.guard.tooMany', { kind, seconds: WINDOW_MS / 1000, count: recent.length }));
      process.exit(1);
    }
  };

  process.on('uncaughtException', (error) => record('uncaughtException', error));
  process.on('unhandledRejection', (reason) =>
    record('unhandledRejection', reason instanceof Error ? reason : new Error(String(reason))),
  );
}

/**
 * CLI 主入口。返回时服务器已在后台运行（进程不会退出）。
 * 错误通过 process.exitCode 表达，避免在测试中强杀进程。
 */
export async function runCli(argv = process.argv.slice(2)) {
  // 先按命令行/环境变量定下语言，这样连 parseArgv 的报错也是用户想要的语言
  const detected = scanLang(argv, process.env);
  if (detected) setLang(detected);

  let parsed;
  try {
    parsed = parseArgv(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
    return;
  }

  if (parsed.help) {
    process.stdout.write(`${helpText().trim()}\n`);
    return;
  }
  if (parsed.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (parsed.initRequested) {
    const target = path.resolve(parsed.initFile || `${NAME}.config.json`);
    if (fs.existsSync(target)) {
      process.stderr.write(`${t('cli.init.exists', { target })}\n`);
      process.exitCode = 1;
      return;
    }
    fs.writeFileSync(target, sampleConfig(), 'utf8');
    process.stdout.write(t('cli.init.created', { target, name: NAME }));
    return;
  }
  if (parsed.loginCopilot) {
    // 登录只写凭据文件，不读配置、不起服务
    const result = await runCopilotLogin();
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (parsed.setupRequested) {
    // 向导：可选拉一次官方公开的模型清单（GET，无凭据），再生成配置 + 本地凭据探测。
    // --no-models 可跳过网络；失败只降级，不阻塞配置生成。
    let modelResult = null;
    if (!parsed.noModels && parsed.setupPreset !== 'copilot') {
      modelResult = await loadPresetModels({ preset: parsed.setupPreset });
      if (!modelResult.ok) {
        process.stderr.write(`${t('models.note.unavailable', { error: modelResult.error })}\n`);
      }
    } else if (parsed.setupPreset === 'copilot' && !parsed.noModels) {
      process.stderr.write(`${t('models.note.setupCopilot')}\n`);
    }
    const result = await runSetup({
      preset: parsed.setupPreset,
      target: parsed.setupOutput,
      tokenEnv: parsed.setupTokenEnv,
      port: parsed.flags.listen?.port ?? DEFAULT_CONFIG.listen.port,
      modelResult,
    });
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (parsed.modelsRequested) {
    // --models 列清单；--models-update <file> 用清单刷新既有配置。
    const result = await loadPresetModels({ preset: parsed.modelsPreset });
    if (!result.ok) {
      process.stderr.write(`${result.error}\n`);
      process.exitCode = 1;
      return;
    }
    if (result.source === 'cache') {
      process.stderr.write(`${t('models.note.stale', { error: result.refreshError })}\n`);
    }
    if (parsed.modelsUpdate) {
      const updated = updateConfigModels({
        target: parsed.modelsUpdate,
        modelResult: result,
        inPlace: parsed.modelsInPlace,
      });
      if (!updated.ok) process.exitCode = 1;
      return;
    }
    const when = new Date(result.fetchedAt).toISOString().slice(0, 16).replace('T', ' ');
    process.stdout.write(`${t('models.heading', { count: result.models.length, source: result.source, when })}\n\n`);
    process.stdout.write(`${renderModelTable(result.models)}\n`);
    return;
  }
  if (parsed.usageRequested) {
    // 离线命令：只读 JSONL，不建代理、不发请求。价格表来自配置文件（若有）。
    let prices = {};
    let currency = 'USD';
    if (parsed.configFile) {
      try {
        const cfg = buildConfig({ file: parsed.configFile, flags: parsed.flags });
        prices = cfg.usage?.prices || {};
        currency = cfg.usage?.currency || 'USD';
      } catch {
        // 配置写错不该挡住「看一眼用量」；退化为无价格表
      }
    }
    const report = readUsageReport({ file: parsed.usageFile, prices, currency, lang: getLang() });
    if (!report.ok) {
      process.stderr.write(`${t('usage.err.readFailed', { message: report.message })}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(report.text);
    return;
  }

  let config;
  try {
    // buildConfig 内部会按合并后的 lang 再调一次 setLang，配置文件里的语言同样生效
    config = buildConfig({ file: parsed.configFile, flags: parsed.flags });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
    return;
  }

  // --dry-run / --doctor：只体检。不起服务、不建日志文件、不发任何请求。
  if (parsed.dryRun || parsed.doctor) {
    const diagnosis = await runDoctor(config, {
      mode: parsed.doctor ? 'doctor' : 'dryRun',
      model: parsed.model,
      name: NAME,
    });
    process.stdout.write(renderDiagnosis(diagnosis, { name: NAME, version: VERSION }));
    if (!diagnosis.ok) process.exitCode = 1;
    return;
  }

  if (parsed.printConfig) {
    const printable = { ...config };
    delete printable.__configPath;
    // 默认路径依赖家目录，这里把"实际会写到哪"一并算出来，方便一眼确认
    printable.log = { ...printable.log, resolvedFile: resolveLogFile(config.log, { name: NAME }) };
    process.stdout.write(`${JSON.stringify(printable, null, 2)}\n`);
    return;
  }

  const logger = new Logger({
    ...config.log,
    file: resolveLogFile(config.log, { name: NAME }),
    console: config.log.level !== 'silent',
  });
  installProcessGuards(logger);
  const proxy = createProxyServer({ config, logger });

  let address;
  try {
    address = await proxy.listen();
  } catch (error) {
    logger.error(t('cli.startFailed', { message: error.message }));
    if (error.code === 'EADDRINUSE') {
      logger.error(
        t('cli.portInUse', { port: config.listen.port, name: NAME, nextPort: config.listen.port + 1 }),
      );
    }
    process.exitCode = 1;
    return;
  }

  const host = config.listen.host === '0.0.0.0' ? '127.0.0.1' : config.listen.host;
  printBanner(logger, config, proxy, `http://${host}:${address.port}`);

  const shutdown = async (signal) => {
    logger.info(t('cli.shutdown.signal', { signal }));
    await proxy.close();
    logger.info(t('cli.shutdown.done'));
    logger.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
