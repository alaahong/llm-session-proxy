import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { DEFAULT_CONFIG, buildConfig } from '../src/config.js';
import { createCopilotSessionManager } from '../src/copilot.js';
import {
  checkCopilotUpstreams,
  checkListenPort,
  diagnose,
  explainModel,
  mapComposition,
  pickSampleModel,
  probeTcp,
  renderDiagnosis,
  runDoctor,
} from '../src/doctor.js';
import { DEFAULT_LANG, setLang } from '../src/messages.js';
import { DEFAULT_MODEL_MAP } from '../src/models.js';

/** 固定 LSP_HOME，避免体检报告里的日志路径随真实家目录变化。 */
const ENV = { LSP_HOME: '/tmp/lsp-doctor' };
const enConfig = () => buildConfig({ env: ENV, flags: {} });

/** 起一个真实在听的 TCP 服务，返回 { server, port, close }。 */
async function listenOnce() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('pickSampleModel 默认取映射表首条并补上第一个前缀', () => {
  const config = enConfig();
  const firstAlias = Object.keys(config.model.map)[0];

  assert.equal(pickSampleModel(config), `proxy-${firstAlias}`, '默认样例要覆盖「剥前缀 + 查映射」这条路径');
  assert.equal(pickSampleModel(config, 'proxy-custom'), 'proxy-custom', '显式指定优先');
  assert.equal(pickSampleModel({ model: { map: {}, stripPrefixes: [] } }), 'example-model');
  assert.equal(pickSampleModel({ model: { map: {}, stripPrefixes: ['proxy-'] } }), 'proxy-example-model');
});

test('explainModel 把四种结果分清楚', () => {
  const config = enConfig();

  const mapped = explainModel(config.model, 'proxy-glm');
  assert.equal(mapped.outcome, 'mapped');
  assert.equal(mapped.resolved, config.model.map.glm);
  assert.equal(mapped.strippedPrefix, 'proxy-');
  assert.equal(mapped.aliasKey, 'glm', '命中的是剥完前缀后的短别名');

  const passthrough = explainModel(config.model, 'glm-5.3');
  assert.equal(passthrough.outcome, 'passthrough', '没有前缀可剥就是正常透传');
  assert.equal(passthrough.resolved, 'glm-5.3');

  const unmapped = explainModel(config.model, 'proxy-nope');
  assert.equal(unmapped.outcome, 'stripped-unmapped');
  assert.equal(unmapped.resolved, 'nope', '剥了前缀但没有映射，会原样发出去');

  // model.default 只在「名字完全没被动过」时兜底；剥过前缀的不兜。
  // 这正是「proxy-xxx 被剥成 xxx 后原样发出去」的由来，值得钉住。
  const fallback = explainModel({ ...config.model, map: {}, default: 'fallback-model' }, 'unknown-model');
  assert.equal(fallback.outcome, 'default');
  assert.equal(fallback.resolved, 'fallback-model');

  const notRescued = explainModel({ ...config.model, map: {}, default: 'fallback-model' }, 'proxy-nope');
  assert.equal(notRescued.outcome, 'stripped-unmapped', 'model.default 不兜底「剥完前缀仍无映射」');
  assert.equal(notRescued.resolved, 'nope');
});

test('mapComposition 区分内置项与用户改写/新增项', () => {
  const config = enConfig();
  const builtinCount = Object.keys(DEFAULT_MODEL_MAP).length;

  assert.deepEqual(mapComposition(config.model), {
    total: builtinCount,
    builtin: builtinCount,
    overrides: 0,
  });

  const patched = {
    ...config.model,
    map: { ...config.model.map, glm: 'glm-custom', 'my-alias': 'my-model' },
  };
  const composition = mapComposition(patched);
  assert.equal(composition.overrides, 2, '改写内置键与新增键都算覆盖');
  assert.equal(composition.builtin + composition.overrides, composition.total);
});

test('diagnose 对默认配置给出完整分节，且没有问题也没有警告', () => {
  const diagnosis = diagnose(enConfig(), { env: ENV });

  assert.deepEqual(diagnosis.problems, []);
  assert.deepEqual(diagnosis.warnings, []);
  assert.deepEqual(
    diagnosis.sections.map((section) => section.title),
    ['Config', 'Upstream', 'Routing', 'Injection', 'Model', 'Router', 'Transformers', 'Protocol', 'Upstream pool', 'Log'],
  );
  assert.equal(diagnosis.explanation.outcome, 'mapped');
});

test('diagnose 会把注入模板真的渲染一遍，而不是回显模板', () => {
  const diagnosis = diagnose(enConfig(), { env: ENV });
  const injection = diagnosis.sections.find((section) => section.title === 'Injection');
  const sessionRow = injection.rows.find(([, value]) => value.includes('x-opencode-session'));

  assert.ok(sessionRow, '应当列出 x-opencode-session 这一行');
  // 行格式是 `名字 = 模板  ->  渲染结果`，只取箭头右边来判断渲染是否真的发生了
  const rendered = sessionRow[1].split('->').pop().trim();
  assert.match(rendered, /^ses_[0-9a-z]+$/, `模板要渲染成真实样例值，实际是 ${rendered}`);
  assert.ok(!rendered.includes('{{'), '渲染结果里不该残留占位符');
  assert.ok(
    injection.rows.some(([, value]) => value.split('->').pop().includes('msg_1')),
    'requestId 模板也要渲染（msg_{{session.count}} -> msg_1）',
  );
});

test('显式点名一个解析不出来的别名算问题，退出判定为失败', async () => {
  const diagnosis = await runDoctor(enConfig(), { model: 'proxy-nope', env: ENV });

  assert.equal(diagnosis.problems.length, 1);
  assert.match(diagnosis.problems[0], /proxy-nope/);
  assert.match(diagnosis.problems[0], /nope/);
  assert.equal(diagnosis.ok, false);
});

test('映射表为空且启用了前缀剥离时给出警告（自动取样不升级为问题）', () => {
  const config = enConfig();
  const diagnosis = diagnose(
    { ...config, model: { ...config.model, map: {} } },
    { env: ENV },
  );

  assert.equal(diagnosis.explanation.outcome, 'stripped-unmapped');
  assert.equal(diagnosis.problems.length, 0, '自动取样的未命中只算警告，不该让体检失败');
  assert.equal(diagnosis.warnings.length, 2, '空映射表 + 剥完无映射各一条');
  assert.ok(diagnosis.warnings.some((line) => /model\.map is empty/.test(line)));
});

test('监听端口落在 WHATWG 禁用清单里时给出警告（这种端口客户端按规范连不上）', () => {
  // 6000 / 6666 / 10080 都在清单里：Node 绑得上，浏览器和 fetch 客户端却直接拒绝
  for (const port of [6000, 6666, 10080]) {
    const config = buildConfig({ env: ENV, flags: { listen: { port } } });
    const diagnosis = diagnose(config, { env: ENV });

    assert.equal(diagnosis.problems.length, 0, '端口占用与否另说，配置本身是合法的，不该判成问题');
    const hit = diagnosis.warnings.find((line) => line.includes(`port ${port}`));
    assert.ok(hit, `端口 ${port} 应当触发禁用端口告警: ${diagnosis.warnings.join(' | ')}`);
    assert.match(hit, /forbidden-port list/);
    assert.match(hit, /refuse to connect/);
  }
});

test('默认端口与随机端口都不触发禁用端口告警', () => {
  for (const port of [DEFAULT_CONFIG.listen.port, 0]) {
    const config = buildConfig({ env: ENV, flags: { listen: { port } } });
    const diagnosis = diagnose(config, { env: ENV });
    assert.deepEqual(
      diagnosis.warnings.filter((line) => /forbidden-port/.test(line)),
      [],
      `端口 ${port} 不该触发禁用端口告警`,
    );
  }
});

test('禁用端口告警也出中文版', () => {
  const config = buildConfig({ env: ENV, flags: { lang: 'zh', listen: { port: 6000 } } });
  const diagnosis = diagnose(config, { env: ENV });

  const hit = diagnosis.warnings.find((line) => line.includes('6000'));
  assert.ok(hit, '中文告警里要点名端口');
  assert.match(hit, /禁用端口清单/);
  assert.match(hit, /浏览器/);
});

test('dry-run 模式不做任何网络检查', async () => {
  const diagnosis = await runDoctor(enConfig(), { mode: 'dryRun', env: ENV });

  assert.equal(diagnosis.checks, undefined, '不该有检查结果');
  assert.ok(!diagnosis.sections.some((section) => section.title === 'Checks'));
  assert.equal(diagnosis.ok, true);
});

test('probeTcp 对在听端口成功、对已关闭端口失败', async () => {
  const target = await listenOnce();

  const alive = await probeTcp({ host: '127.0.0.1', port: target.port, timeoutMs: 2000 });
  assert.equal(alive.ok, true);
  assert.ok(Number.isFinite(alive.ms), '应当给出握手耗时');

  await target.close();
  const dead = await probeTcp({ host: '127.0.0.1', port: target.port, timeoutMs: 2000 });
  assert.equal(dead.ok, false);
  assert.ok(dead.message || dead.timeout, '失败时要带上原因');
});

test('checkListenPort 能分辨端口空闲与占用', async () => {
  const free = await checkListenPort({ host: '127.0.0.1', port: 0 });
  assert.equal(free.ok, true, '端口 0 交给系统分配，永远可用');

  const busy = await listenOnce();
  const occupied = await checkListenPort({ host: '127.0.0.1', port: busy.port });
  await busy.close();

  assert.equal(occupied.ok, false);
  assert.equal(occupied.code, 'EADDRINUSE');
});

test('doctor 模式对本地可达上游判定通过', async () => {
  const upstream = await listenOnce();
  const config = buildConfig({
    env: ENV,
    flags: {
      upstream: { protocol: 'http', host: '127.0.0.1', port: upstream.port },
      listen: { port: 0 },
    },
  });

  const diagnosis = await runDoctor(config, { mode: 'doctor', env: ENV });
  await upstream.close();

  assert.ok(diagnosis.sections.some((section) => section.title === 'Checks'));
  assert.equal(diagnosis.problems.length, 0, diagnosis.problems.join('; '));
  assert.equal(diagnosis.ok, true);
  assert.ok(diagnosis.checks.some((line) => line.includes('tcp ok')));
  assert.ok(diagnosis.checks.some((line) => line.includes('is free')));

  const text = renderDiagnosis(diagnosis, { name: 'llm-session-proxy', version: '9.9.9' });
  assert.ok(text.includes('— doctor'), '标题里要标出当前是 doctor 模式');
  assert.ok(text.includes('OK — the configuration is valid and every check passed.'));
});

test('doctor 模式对连不上的上游端口判定失败并给出问题', async () => {
  const upstream = await listenOnce();
  const port = upstream.port;
  await upstream.close();

  const config = buildConfig({
    env: ENV,
    flags: { upstream: { protocol: 'http', host: '127.0.0.1', port } },
  });
  const diagnosis = await runDoctor(config, { mode: 'doctor', env: ENV });

  assert.equal(diagnosis.ok, false);
  assert.ok(
    diagnosis.problems.some((line) => line.includes(String(port))),
    `问题里应当带上端口号 ${port}: ${diagnosis.problems.join('; ')}`,
  );
});

test('renderDiagnosis 输出标题、分节与结果行，中英各自成篇', async () => {
  const en = await runDoctor(enConfig(), { env: ENV });
  const enText = renderDiagnosis(en, { name: 'llm-session-proxy', version: '9.9.9' });

  assert.ok(enText.startsWith('llm-session-proxy v9.9.9 — dry run'), enText.slice(0, 80));
  assert.ok(enText.includes('Result'));
  assert.ok(enText.includes('OK — the configuration is valid.'));
  assert.ok(!/\p{Script=Han}/u.test(enText), `英文体检报告里不应有中文:\n${enText}`);

  try {
    const zh = await runDoctor(buildConfig({ env: ENV, flags: { lang: 'zh' } }), { env: ENV });
    const zhText = renderDiagnosis(zh, { name: 'llm-session-proxy', version: '9.9.9' });

    assert.ok(zhText.startsWith('llm-session-proxy v9.9.9 —— 试运行'), zhText.slice(0, 80));
    assert.ok(zhText.includes('通过 —— 配置有效。'));
    assert.ok(zhText.includes('映射表'), '中文分节标题应当本地化');
  } finally {
    setLang(DEFAULT_LANG);
  }
});

test('renderDiagnosis 在有问题时给出 FAILED 结果行', async () => {
  const diagnosis = await runDoctor(enConfig(), { model: 'proxy-nope', env: ENV });
  const text = renderDiagnosis(diagnosis, { name: 'llm-session-proxy', version: '9.9.9' });

  assert.match(text, /FAILED/);
  assert.match(text, /1 problem\(s\)/);
});

// ---------- v0.2.1 路由与变换区块 ----------

function routerConfig(flags = {}) {
  return buildConfig({
    env: ENV,
    flags: {
      router: {
        enabled: true,
        buckets: {
          think: { model: 'glm-5.3-think', transformers: ['drop-empty-fields'] },
          longContext: { model: 'glm-5.3-long' },
        },
        rules: [
          { bucket: 'think', path: '/zen/go/v1/messages' },
          { bucket: 'longContext', minBytes: 60000 },
        ],
      },
      transformers: { enabled: ['noop'], options: {} },
      ...flags,
    },
  });
}

test('diagnose 会真的跑一遍路由，并列出桶与规则', () => {
  const diagnosis = diagnose(routerConfig(), { env: ENV });
  const router = diagnosis.sections.find((section) => section.title === 'Router');

  assert.ok(router, '应当有 Router 区块');
  const rows = router.rows.map(([label, value]) => `${label} :: ${value}`).join('\n');
  assert.match(rows, /enabled :: yes/);
  assert.match(rows, /default bucket :: default/);
  assert.match(rows, /bucket think :: model=glm-5\.3-think transformers=drop-empty-fields/);
  assert.match(rows, /bucket longContext :: model=glm-5\.3-long/);
  assert.match(rows, /#0 :: path\^=\/zen\/go\/v1\/messages -> think/);
  assert.match(rows, /#1 :: bytes>=60000 -> longContext/);
  // 默认样例模型是 proxy-glm，两条规则都不该命中
  assert.match(rows, /sample route :: default {2}\(default bucket/);
});

test('Transformers 区块区分全局、生效与可用三行', () => {
  const diagnosis = diagnose(routerConfig(), { env: ENV });
  const transformers = diagnosis.sections.find((section) => section.title === 'Transformers');
  const rows = Object.fromEntries(transformers.rows);

  assert.equal(rows.global, 'noop');
  // 样例落在 default 桶，而 default 桶没挂变换 → 生效的只有全局那一个
  assert.equal(rows.effective, 'noop');
  assert.match(rows.available, /^noop, drop-fields, drop-empty-fields, rename-fields, clamp-max-tokens$/);
});

test('样例请求命中规则时，生效变换会把桶挂的一并算上', () => {
  // 样例路径固定为 /v1/chat/completions，所以用 modelPrefix 把样例模型引到 think 桶
  const config = buildConfig({
    env: ENV,
    flags: {
      transformers: { enabled: ['noop'] },
      router: {
        enabled: true,
        buckets: { think: { transformers: ['drop-empty-fields'] } },
        rules: [{ bucket: 'think', modelPrefix: 'proxy-' }],
      },
    },
  });
  const diagnosis = diagnose(config, { env: ENV });
  const router = Object.fromEntries(
    diagnosis.sections.find((section) => section.title === 'Router').rows,
  );
  const transformers = Object.fromEntries(
    diagnosis.sections.find((section) => section.title === 'Transformers').rows,
  );

  assert.match(router['sample route'], /think {2}\(rule #0/);
  assert.equal(transformers.effective, 'noop, drop-empty-fields', '全局在前，桶的追加在后');
});

test('router 开启但什么都没配会给出警告', () => {
  const diagnosis = diagnose(buildConfig({ env: ENV, flags: { router: { enabled: true } } }), { env: ENV });

  assert.equal(diagnosis.warnings.length, 1);
  assert.match(diagnosis.warnings[0], /no rule and no bucket is configured/);
});

test('router 关闭时不产生这个警告，即使桶是空的', () => {
  const diagnosis = diagnose(enConfig(), { env: ENV });
  assert.deepEqual(diagnosis.warnings, []);
});

test('--router 强制桶会在报告里标出来', () => {
  const diagnosis = diagnose(buildConfig({ env: ENV, flags: { router: { forced: 'think' } } }), { env: ENV });
  const rows = Object.fromEntries(diagnosis.sections.find((section) => section.title === 'Router').rows);

  assert.match(rows.enabled, /forced to "think"/);
  assert.match(rows['sample route'], /think {2}\(forced by --router\)/);
});

test('中文报告里的新区块也成对出现，且不与既有的"路由"区块撞名', () => {
  const diagnosis = diagnose(routerConfig({ lang: 'zh' }), { env: ENV, model: 'proxy-glm' });
  const titles = diagnosis.sections.map((section) => section.title);

  // 既有的 Routing 区块在中文里叫「路由」，新的 Router 区块必须能区分开
  assert.ok(titles.includes('路由'), titles.join(','));
  assert.ok(titles.includes('路由分桶'), titles.join(','));
  assert.ok(titles.includes('变换'), titles.join(','));
  assert.equal(titles.filter((title) => title === '路由').length, 1, '区块标题不能重复');
  assert.equal(new Set(titles).size, titles.length, '所有区块标题必须互不相同');

  const router = diagnosis.sections.find((section) => section.title === '路由分桶');
  assert.ok(router.rows.some(([label]) => label === '样例路由'), router.rows.map(([l]) => l).join(','));
  // 规则行是 [「#序号」, 「<匹配式> -> <桶>」]，序号在标签列、桶在值列
  assert.ok(router.rows.some(([label]) => label === '#0'), '规则行要有序号标签');
  assert.ok(router.rows.some(([, value]) => value.includes('-> think')), '规则行要写明落进哪个桶');
  setLang(DEFAULT_LANG);
});

// ---------- v0.3.0 难度打分与上游池区块 ----------

function poolConfig(flags = {}) {
  return buildConfig({
    env: ENV,
    flags: {
      router: {
        enabled: true,
        scorers: { enabled: ['builtin-complexity'] },
        bands: [
          { name: 'easy', maxScore: 30 },
          { name: 'hard', maxScore: 100 },
        ],
        buckets: {
          easy: { model: 'gpt-4o-mini', upstream: 'cheap' },
          hard: { model: 'gpt-5', upstream: 'strong' },
        },
        rules: [
          { bucket: 'hard', difficulty: 'hard' },
          { bucket: 'easy', difficulty: 'easy' },
        ],
      },
      upstreams: {
        providers: {
          cheap: { type: 'openai', baseUrl: 'https://api.openai.com/v1', auth: { env: 'OPENAI_API_KEY' } },
          strong: { type: 'copilot', baseUrl: 'https://api.githubcopilot.com' },
        },
        routes: [{ model: 'gpt-5', upstream: 'strong' }],
        default: 'cheap',
      },
      ...flags,
    },
  });
}

test('Router 区块会列出打分器、档位与样例难度', () => {
  const diagnosis = diagnose(poolConfig(), { env: ENV });
  const router = diagnosis.sections.find((section) => section.title === 'Router');

  const rows = router.rows.map(([label, value]) => `${label} :: ${value}`).join('\n');
  assert.match(rows, /scorers :: builtin-complexity/);
  assert.match(rows, /available scorers :: builtin-complexity/);
  assert.match(rows, /bands :: easy<=30 {2}hard<=100/);
  assert.match(rows, /sample difficulty :: \w+ \(score \d+\)/);
});

test('没配打分器时明确说「难度规则永远不会命中」', () => {
  // 这是最容易踩的坑：规则写得好好的，但 difficulty 条件永远不参与判定
  const diagnosis = diagnose(routerConfig(), { env: ENV });
  const router = diagnosis.sections.find((section) => section.title === 'Router');
  const scorers = router.rows.find(([label]) => label === 'scorers');

  assert.ok(scorers, '应当有 scorers 这一行');
  assert.match(scorers[1], /never match without a scorer/);
});

test('桶行里会带上 upstream=xxx', () => {
  const diagnosis = diagnose(poolConfig(), { env: ENV });
  const router = diagnosis.sections.find((section) => section.title === 'Router');
  const rows = router.rows.map(([label, value]) => `${label} :: ${value}`).join('\n');

  assert.match(rows, /bucket easy :: model=gpt-4o-mini upstream=cheap/);
  assert.match(rows, /bucket hard :: model=gpt-5 upstream=strong/);
});

test('Upstream pool 区块列出 provider 的类型、协议与凭据来源', () => {
  const diagnosis = diagnose(poolConfig(), { env: ENV });
  const pool = diagnosis.sections.find((section) => section.title === 'Upstream pool');

  assert.ok(pool, '应当有 Upstream pool 区块');
  const rows = pool.rows.map(([label, value]) => `${label} :: ${value}`).join('\n');
  assert.match(rows, /pool :: 2 provider\(s\)/);
  assert.match(rows, /default :: cheap/);
  assert.match(rows, /cheap :: type=openai wire=chat\|responses credential=env:OPENAI_API_KEY/);
  assert.match(rows, /strong :: type=copilot wire=chat\|responses mode=direct/);
  assert.match(rows, /#0 :: gpt-5 -> strong/);
  assert.match(rows, /sample :: \w+ {2}\(\w+\)/);
});

test('上游池为空时明确说「只有一个上游，与之前完全一致」', () => {
  const diagnosis = diagnose(enConfig(), { env: ENV });
  const pool = diagnosis.sections.find((section) => section.title === 'Upstream pool');
  const poolRow = pool.rows.find(([label]) => label === 'pool');

  assert.ok(poolRow, '应当有 pool 这一行');
  assert.match(poolRow[1], /empty/);
});

test('上游池的区块在中文里叫「上游池」，与「上游」不撞名', () => {
  const diagnosis = diagnose(poolConfig({ lang: 'zh' }), { env: ENV, model: 'proxy-glm' });
  const titles = diagnosis.sections.map((section) => section.title);

  assert.ok(titles.includes('上游'), titles.join(','));
  assert.ok(titles.includes('上游池'), titles.join(','));
  assert.equal(new Set(titles).size, titles.length, '所有区块标题必须互不相同');
  setLang(DEFAULT_LANG);
});

// ---------- Copilot 凭据探测 ----------

function copilotConfig(extra = {}) {
  return buildConfig({
    env: ENV,
    flags: {
      upstreams: {
        providers: {
          c: {
            type: 'copilot',
            baseUrl: 'https://api.githubcopilot.com',
            auth: { allowCommand: false, ...extra },
          },
        },
        default: 'c',
      },
    },
  });
}

const COPILOT_ENV = { ...ENV, COPILOT_GITHUB_TOKEN: 'gho_test' };

test('没有 Copilot provider 时不做凭据探测', async () => {
  const result = await checkCopilotUpstreams(enConfig(), { env: ENV });
  assert.deepEqual(result, { checks: [], problems: [] });
});

test('checkCopilotUpstreams 用 GitHub token 打 /models，并报告模型数量', async () => {
  const calls = [];
  const result = await checkCopilotUpstreams(copilotConfig(), {
    env: COPILOT_ENV,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  assert.equal(result.problems.length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.githubcopilot.com/models');
  assert.equal(calls[0].options.headers.authorization, 'Bearer gho_test');
  assert.equal(calls[0].options.headers['x-github-api-version'], '2026-08-01');
  assert.match(result.checks[0], /copilot "c" auth ok/);
  assert.match(result.checks[0], /env:COPILOT_GITHUB_TOKEN/);
  assert.match(result.checks[0], /mode direct/);
  assert.match(result.checks[0], /2 models/);
  assert.ok(!JSON.stringify(result).includes('gho_test'), '探测结果绝不能带上 token');
});

test('checkCopilotUpstreams 在 401 时给出明确失败与问题', async () => {
  const result = await checkCopilotUpstreams(copilotConfig(), {
    env: COPILOT_ENV,
    fetchImpl: async () => new Response('{}', { status: 401 }),
  });

  assert.equal(result.checks.length, 1);
  assert.match(result.checks[0], /copilot "c" auth FAILED \(HTTP 401\)/);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /rejected the resolved credential/);
});

test('checkCopilotUpstreams 尊重 auth.tokenMode: session', async () => {
  const calls = [];
  const manager = createCopilotSessionManager({
    env: COPILOT_ENV,
    exchangeSession: async () => ({ token: 'session-xyz', expiresAt: Date.now() + 600000 }),
  });

  const result = await checkCopilotUpstreams(copilotConfig({ tokenMode: 'session' }), {
    env: COPILOT_ENV,
    manager,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    },
  });

  assert.equal(calls[0].options.headers.authorization, 'Bearer session-xyz');
  assert.match(result.checks[0], /mode session/);
  assert.match(result.checks[0], /0 models/);
});

test('runDoctor 会把 Copilot 凭据探测整合进 Checks', async () => {
  const upstream = await listenOnce();
  const config = buildConfig({
    env: ENV,
    flags: {
      upstream: { protocol: 'http', host: '127.0.0.1', port: upstream.port },
      listen: { port: 0 },
      upstreams: {
        providers: { c: { type: 'copilot', baseUrl: 'https://api.githubcopilot.com', auth: { allowCommand: false } } },
        default: 'c',
      },
    },
  });

  const diagnosis = await runDoctor(config, {
    mode: 'doctor',
    env: COPILOT_ENV,
    fetchImpl: async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
  });
  await upstream.close();

  assert.equal(diagnosis.ok, true, diagnosis.problems.join('; '));
  assert.ok(
    diagnosis.checks.some((line) => line.includes('copilot "c" auth ok')),
    diagnosis.checks.join('\n'),
  );
  assert.ok(diagnosis.checks.some((line) => line.includes('0 models')));
});

// ---- 端口探测失败的分类：EACCES ≠ 被占用 ------------------------------------

test('doctor：EACCES 不再误报成已被占用，且算 problem', async () => {
  const probe = async () => ({ ok: false, code: 'EACCES', message: 'permission denied' });
  const diagnosis = await runDoctor(enConfig(), {
    mode: 'doctor',
    env: ENV,
    probePortImpl: probe,
  });
  const text = diagnosis.problems.concat(diagnosis.warnings).join(' | ');
  assert.match(text, /EACCES/);
  assert.match(text, /reserved|Hyper-V|WSL2|Docker/i);
  assert.match(text, /--port-auto/);
  assert.doesNotMatch(text, /already in use/i, 'EACCES 不该被说成端口被占');
  assert.ok(diagnosis.problems.some((line) => line.includes('EACCES')), 'doctor 模式应算 problem');
  assert.equal(diagnosis.ok, false);
});

test('doctor：EADDRINUSE 仍报已被占用（不误伤原有分支）', async () => {
  const probe = async () => ({ ok: false, code: 'EADDRINUSE', message: 'address already in use' });
  const diagnosis = await runDoctor(enConfig(), {
    mode: 'doctor', env: ENV, probePortImpl: probe,
  });
  const text = diagnosis.warnings.concat(diagnosis.problems).join(' | ');
  assert.match(text, /already in use/);
  assert.doesNotMatch(text, /EACCES/);
});

test('doctor：其他探测失败不误报成占用，单独说明', async () => {
  const probe = async () => ({ ok: false, code: 'ETIMEDOUT', message: 'probe timed out' });
  const diagnosis = await runDoctor(enConfig(), {
    mode: 'doctor', env: ENV, probePortImpl: probe,
  });
  const text = diagnosis.warnings.concat(diagnosis.problems).join(' | ');
  assert.match(text, /probe failed|could not probe/i);
  assert.doesNotMatch(text, /already in use/);
});

test('doctor：中文版 EACCES 告警含 netsh 与 --port-auto', async () => {
  setLang('zh');
  try {
    const config = buildConfig({ env: ENV, flags: { lang: 'zh' } });
    const diagnosis = await runDoctor(config, {
      mode: 'doctor', env: ENV,
      probePortImpl: async () => ({ ok: false, code: 'EACCES', message: 'permission denied' }),
    });
    const text = diagnosis.problems.concat(diagnosis.warnings).join(' | ');
    assert.match(text, /netsh/);
    assert.match(text, /--port-auto/);
    assert.match(text, /保留段/);
  } finally {
    setLang(DEFAULT_LANG);
  }
});
