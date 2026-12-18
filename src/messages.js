/**
 * 运行时输出的文案表（i18n）。
 *
 * 设计取舍：
 * - **默认英文**。命令行帮助、启动横幅、日志、回给客户端的错误消息一律先出英文，
 *   需要中文时显式指定 `--lang zh`（或 `PROXY_LANG=zh` / 配置文件里的 `"lang": "zh"`）。
 * - **日志前缀不翻译**。`[req]` / `[res]` / `[request-failed]` 这类标签在两种语言下完全一致，
 *   这样 `grep '\[res\]'` 之类的排查手法不会因为语言切换而失效。
 * - 用**全局当前语言**而不是层层传参：这是单进程 CLI 工具，全局变量换来的是
 *   调用点统一写成 `t('key', { ... })`，不需要把 translator 透传进每个模块。
 *   作为库内嵌使用时，默认英文；想换语言显式调 `setLang()` 或在配置里给 `lang`。
 * - 缺 key 时 `t()` 原样返回 key 本身（不抛错），配合「两套文案 key 集合必须一致」的测试，
 *   漏翻译会在测试里暴露，而不是在用户面前变成 `undefined`。
 */

/** 支持的语言。第一个是默认值。 */
export const SUPPORTED_LANGS = ['en', 'zh'];
export const DEFAULT_LANG = 'en';

/** 把各种写法归一化：zh / zh-CN / zh-Hans / cn / 中文 → 'zh'；en / en-US / english → 'en'。 */
export function normalizeLang(value) {
  if (typeof value !== 'string') return null;
  const tag = value.trim().toLowerCase().replace(/_/g, '-');
  if (!tag) return null;
  if (tag === 'zh' || tag.startsWith('zh-') || tag === 'cn' || tag === 'chinese' || value.trim() === '中文') {
    return 'zh';
  }
  if (tag === 'en' || tag.startsWith('en-') || tag === 'english') return 'en';
  return null;
}

const en = {
  // ---------- config.js：配置解析与校验 ----------
  'config.parseFailed': ({ source, message }) => `Failed to parse the config file (${source}): ${message}`,
  'config.rootNotObject': ({ path }) => `The config file root must be an object (${path})`,
  'config.envNotNumber': ({ key, raw }) => `Environment variable ${key} must be a number, got "${raw}"`,
  'config.badRegex': ({ pattern, message }) => `Invalid regular expression in pathRewrite "${pattern}": ${message}`,
  'config.badPort': ({ port }) => `Invalid listen.port: ${port}`,
  'config.badAutoPort': ({ value }) => `listen.autoPort must be a boolean, got ${value}`,
  'config.emptyHost': () => 'upstream.host cannot be empty',
  'config.badProtocol': ({ protocol }) => `upstream.protocol only supports http / https, got ${protocol}`,
  'config.badIdFormat': ({ format }) => `Unsupported session.idFormat: ${format}`,
  'config.injectNotObject': () => 'inject.headers must be an object (values are template strings)',
  'config.badLang': ({ lang }) => `Unsupported lang: ${lang} (expected: ${SUPPORTED_LANGS.join(' | ')})`,
  'config.validationFailed': ({ list }) => `Config validation failed:\n  - ${list}`,
  'config.badLog': () => 'log must be an object',
  'config.badLogFile': ({ file }) =>
    `log.file must be a path string or false (console only), got ${file}`,
  'config.badLogDir': ({ dir }) => `log.dir must be a path string or null, got ${dir}`,
  'config.badLogRotate': ({ rotate, modes }) => `log.rotate must be ${modes}, got ${rotate}`,
  'config.badLogFormat': ({ format, formats }) => `log.format must be ${formats}, got ${format}`,
  'config.badObservabilityFlag': ({ key }) => `${key}.enabled must be a boolean`,
  'config.badExport': () => 'export must be an object',
  'config.badExportEnabled': () => 'export.enabled must be a boolean',
  'config.badExportEndpoint': () => 'export.endpoint must be an http:// or https:// URL',
  'config.badExportHeaders': () => 'export.headers must contain only string values and no line breaks',
  'config.badExportTimeout': () => 'export.timeoutMs must be a positive number',
  'config.badLogLevel': ({ level, levels }) => `log.level must be ${levels}, got ${level}`,
  'config.badLogNumber': ({ key, value }) => `${key} must be a non-negative number, got ${value}`,
  'config.badModel': () => 'model must be an object',
  'config.badModelMap': ({ value }) => `model.map must be an object of { alias: realModelId }, got ${value}`,
  'config.badModelMapEntry': ({ alias, value }) =>
    `model.map["${alias}"] must be a non-empty model id string, got ${value}`,
  'config.badModelField': ({ field }) => `model.field must be a non-empty string, got ${field}`,
  'config.badRouter': () => 'router must be an object',
  'config.badRouterBuckets': () => 'router.buckets must declare at least one bucket',
  'config.badRouterDefaultBucket': ({ bucket, buckets }) =>
    `router.defaultBucket ${bucket} is not declared in router.buckets (available: ${buckets})`,
  'config.badRouterForced': ({ bucket, buckets }) =>
    `--router "${bucket}" is not a declared bucket (available: ${buckets})`,
  'config.badRouterRuleBucket': ({ index, bucket, buckets }) =>
    `router.rules[${index}] points at bucket "${bucket}", which is not declared (available: ${buckets})`,
  'config.badRouterRuleNoMatch': ({ index, bucket }) =>
    `router.rules[${index}] (bucket "${bucket}") has no matcher — add one of path / modelPrefix / bodyField / minBytes / maxBytes, or the rule can never apply`,
  'config.badRouterRuleBytes': ({ index, key, value }) =>
    `router.rules[${index}].${key} must be a non-negative number, got ${value}`,
  'config.badTransformerName': ({ where, name, known }) =>
    `${where}: "${name}" is not a registered transformer (available: ${known})`,
  'config.badTransformerOptions': () => 'transformers.options must be an object keyed by transformer name',
  'config.badTransformers': () => 'transformers must be an object with "enabled" and "options"',
  'config.badTransformerEnabled': () => 'transformers.enabled must be an array of transformer names',

  // ---------- scoring.js：难度打分器与档位 ----------
  'scorer.builtinComplexity': () =>
    'builtin-complexity: scores the request shape (size, turns, code, diffs, tools, files, reasoning)',
  'config.badScorerEnabled': ({ value }) =>
    `router.scorers.enabled must be an array of scorer names, got ${value}`,
  'config.badScorerName': ({ name, known }) =>
    `router.scorers.enabled: "${name}" is not a registered scorer (available: ${known})`,
  'config.badBandDuplicate': ({ name }) => `router.bands: duplicate band name "${name}"`,
  'config.badBandScore': ({ name, value }) =>
    `router.bands["${name}"].maxScore must be a number between 0 and 100, got ${value}`,
  'config.badRouterRuleDifficulty': ({ index, value, known }) =>
    `router.rules[${index}].difficulty must be a declared band (${known}), got ${value}`,

  // ---------- upstreams.js：上游池 ----------
  'config.badUpstreams': () => 'upstreams must be an object with "providers", "routes" and "default"',
  'config.badUpstreamProvider': ({ name }) => `upstreams.providers["${name}"] must be an object`,
  'config.badUpstreamType': ({ name, type, known }) =>
    `upstreams.providers["${name}"].type must be one of ${known}, got ${type}`,
  'config.badUpstreamBaseUrl': ({ name }) =>
    `upstreams.providers["${name}"].baseUrl is required and must be a non-empty string`,
  'config.badUpstreamBaseUrlScheme': ({ name, scheme }) =>
    `upstreams.providers["${name}"].baseUrl must start with http:// or https://, got ${scheme}`,
  'config.badUpstreamPath': ({ name, wire, value }) =>
    `upstreams.providers["${name}"].paths["${wire}"] must be a path starting with "/", got ${value}`,
  'config.badUpstreamWire': ({ name, wire, known }) =>
    `upstreams.providers["${name}"].wire must be one of ${known}, got ${wire}`,
  'config.badUpstreamAuth': ({ name }) =>
    `upstreams.providers["${name}"].auth must be an object with "env" / "command" / "header" / "prefix"`,
  'config.badUpstreamAuthSource': ({ name }) =>
    `upstreams.providers["${name}"].auth must declare where the credential comes from: "env" or "command"`,
  'config.badUpstreamRouteTarget': ({ index, name }) =>
    `upstreams.routes[${index}] points at upstream "${name}", which is not declared in upstreams.providers`,
  'config.badUpstreamDefault': ({ name }) =>
    `upstreams.default "${name}" is not declared in upstreams.providers`,
  'config.tokenModeOnlyCopilot': ({ name }) =>
    `upstreams.providers["${name}"].auth.tokenMode is only valid for type "copilot"`,
  'config.badCopilotTokenMode': ({ name, mode, known }) =>
    `upstreams.providers["${name}"].auth.tokenMode must be one of ${known}, got ${mode}`,

  // ---------- protocol.js / converters.js / replies.js / stream.js：协议互转 ----------
  'config.badProtocolSection': () => 'protocol must be an object with "enabled", "paths" and "routes"',
  'config.badProtocolEnabled': ({ value }) => `protocol.enabled must be a boolean, got ${value}`,
  'config.badProtocolForced': ({ target, known }) => `--protocol "${target}" is not a known protocol (available: ${known})`,
  'config.badProtocolPath': ({ name, value }) => `protocol.paths.${name} must be a path starting with "/", got ${value}`,
  'config.badProtocolRouteTarget': ({ index, target, known }) =>
    `protocol.routes[${index}].target must be one of ${known}, got ${target}`,
  'config.badProtocolRouteModel': ({ index, model }) =>
    `protocol.routes[${index}].model must be a non-empty model prefix, got ${model}`,
  'config.badProtocolRoutePath': ({ index, path }) =>
    `protocol.routes[${index}].path must be a path starting with "/", got ${path}`,
  'config.badProtocolRouteUnresolved': ({ index, target }) =>
    `protocol.routes[${index}] (target "${target}") resolves to no upstream path — set routes[${index}].path or protocol.paths.${target}`,
  'proxy.log.protocolStreamFallback': ({ status }) =>
    `the client asked for a stream but the upstream returned a JSON body (${status}) — forwarding it converted but not streamed`,
  'proxy.log.protocolFailed': ({ from, to, message }) =>
    `protocol conversion ${from}->${to} failed, forwarding the body unchanged: ${message}`,
  'doctor.section.protocol': () => 'Protocol',
  'doctor.label.protocolEnabled': () => 'enabled',
  'doctor.label.protocolPaths': () => 'paths',
  'doctor.label.protocolSample': () => 'sample conversion',
  'doctor.value.protocolOff': () => 'no (pass-through)',
  'doctor.value.protocolForced': ({ target }) => `yes — forced to "${target}"`,
  'doctor.value.protocolSame': ({ protocol }) => `${protocol} -> ${protocol}  (same protocol, nothing to convert)`,
  'doctor.value.protocolConvert': ({ from, to, via }) => `${from} -> ${to}${via ? `  (via ${via})` : ''}`,
  'doctor.value.protocolNone': () => 'no conversion for the sample request',
  'doctor.warn.protocolEmpty': () =>
    'protocol is enabled but no route is configured and nothing is forced — the conversion layer costs a lookup and converts nothing',

  // ---------- cli.js：帮助与示例配置 ----------
  'cli.help': ({ name, version, defaults }) => `
${name} v${version}
A configurable local reverse proxy for LLM APIs: generates or forwards session IDs,
injects arbitrary request headers, and rewrites model aliases and request paths.

USAGE
  ${name} [options]

OPTIONS
  -c, --config <file>          Read a JSON config file (// and /* */ comments and trailing commas allowed)
  -p, --port <number>          Listen port (default ${defaults.port})
      --port-auto              If the port is busy or reserved (EADDRINUSE / EACCES), try the next one
      --host <addr>            Listen address (default ${defaults.host})
  -u, --upstream <url>         Upstream, e.g. https://opencode.ai or host:port
      --base-path <path>       Prefix prepended to every forwarded path, e.g. /zen/go/v1
      --path-rewrite <a=>b>    Path rewrite (regex => replacement), repeatable
      --inject <name=value>    Add or override a request header, repeatable. Values support templates such as {{session.id}}
      --body-inject <k=v>      Inject a request body field (dot paths and templates supported), repeatable
      --model-prefix <prefix>  Model name prefix to strip, repeatable (default proxy-)
      --model-map <a=b>        Exact model name mapping, repeatable (takes precedence over prefix
                               stripping; merged over the built-in OpenCode alias table)
      --transformer <name>     Attach a named body transform, repeatable (replaces the whole list;
                               the name alone enables it). Available: noop | drop-fields |
                               drop-empty-fields | rename-fields | clamp-max-tokens
      --router <bucket>        Force every request through one bucket, ignoring the rules
      --no-router              Disable router buckets
      --protocol <target>      Convert every request to this protocol before forwarding (chat |
                               messages | responses), overriding protocol.routes
      --no-protocol            Disable protocol conversion entirely
      --session-header <name>  Add a request header to read the client session from, repeatable
      --session-field <path>   Add a request body field to read the client session from, repeatable
      --session-id-format <f>  Session ID format: hex26 | hex | uuid | base36 | short
      --request-id-format <t>  Request ID template, e.g. "msg_{{session.count}}"
      --no-session             Disable session ID injection entirely
      --no-stream              Disable streaming pass-through (buffer the whole response)
      --timeout <ms>           Upstream request timeout (default ${defaults.timeoutMs})
      --max-body <bytes>       Maximum request body size (default ${defaults.maxBodyBytes})
  -l, --lang <en|zh>           Language of console output and log messages (default en)
      --log-level <level>      Log level: silent | error | warn | info | debug
      --log-file <file>        Log file (default ~/.lsp/logs/${name}.log)
      --no-log-file            Do not write a log file (console only)
      --log-dir <dir>          Directory of the default log file
      --log-rotate <mode>      size | daily | off (default size)
      --log-keep-days <days>   Delete rotated logs older than this (default 30, 0 = keep forever)
      --log-format <fmt>       text (default) | json (one structured object per request)
      --no-metrics             Disable the local /metrics endpoint
      --no-dashboard           Disable the local dashboard page
      --export-endpoint <url>  Enable OTLP/JSON export to this HTTP(S) endpoint (off by default)

LOCAL TOOLS
      --print-config           Print the merged config and exit
      --dry-run                Check the config and show how a request would be routed, without any network I/O
      --doctor                 Like --dry-run, plus upstream reachability, listen-port and Copilot
                               credential checks; exits non-zero on problems
      --model <id>             Sample model name used by --dry-run / --doctor (default: derived from the model map)
      --init [file]            Write an annotated sample config (default ./${name}.config.json)
      --login-copilot          Sign in to GitHub Copilot with the OAuth device flow and save the credential
      --setup [preset]         One-click setup wizard: opencode-go (official) | copilot (community path).
                               Prints a config plus the prepare/flow/verify checklist; use --setup-out to save
      --setup-out <file>       Write the generated setup config to a file (refuses to overwrite)
      --setup-env <NAME>       Env var holding the OpenCode Console key (default OPENCODE_API_KEY)
      --no-models              Skip the live model-list fetch during --setup
      --models [preset]        List currently available models (Go: official public endpoint)
      --models-update <file>   Refresh a config's model.map with the current model list;
                               writes <file>.updated.json unless --in-place is given
      --in-place               With --models-update, overwrite the original (keeps a .bak)
      --usage                  Show token usage summary from ~/.lsp/usage.jsonl (by model, source and session)
      --usage-file <file>      Read usage data from a specific file (implies --usage)
  -h, --help                   Show this help
  -v, --version                Show the version

EXAMPLES
  # OpenCode Go: point the client Base URL at http://127.0.0.1:18465/zen/go/v1
  ${name}

  # Map the client's /v1/... onto the upstream's /zen/go/v1/...
  ${name} -u https://opencode.ai --path-rewrite "^/v1/=>/zen/go/v1/"

  # Any custom upstream: swap the address and the injected headers
  ${name} -u https://api.example.com --inject "x-api-version=2026-01-01" \\
          --inject "x-session-id={{session.id}}" --model-prefix ""

  # Generate a config file and edit it as needed
  ${name} --init

  # Check the setup before starting: config, routing, injection and model resolution
  ${name} --dry-run

  # Same, plus upstream reachability and Copilot credential probes
  ${name} --doctor
`,

  'cli.sampleConfig': () => `{
  // Notes: this file allows // and /* */ comments and trailing commas.
  // Every field may be omitted; omitted fields fall back to their defaults.

  "listen": { "host": "127.0.0.1", "port": 18465 },

  // Upstream. "host" may also be a full URL, e.g. "https://opencode.ai"
  "upstream": {
    "protocol": "https",
    "host": "opencode.ai",
    "port": null,
    "basePath": ""            // prefix prepended to every forwarded path, e.g. "/zen/go/v1"
  },

  "request": {
    "bufferBody": true,        // must be true to rewrite the request body
    "maxBodyBytes": 67108864,
    "timeoutMs": 600000,
    // Map the client's /v1/... onto the upstream's /zen/go/v1/...
    "pathRewrite": [
      // { "pattern": "^/v1/", "replacement": "/zen/go/v1/" }
    ],
    "dropHeaders": [],
    "forwardClientSessionHeaders": true
  },

  "session": {
    "enabled": true,
    // Where to read a client-supplied session identifier from (highest priority first)
    "headerNames": ["x-opencode-session", "x-session-id", "x-conversation-id", "x-thread-id"],
    "bodyFields": ["session_id", "sessionId", "conversation_id", "conversationId"],
    // Fall back to a content fingerprint of system + the first user message
    "contentHash": {
      "enabled": true,
      "fields": ["system", "system_instruction", "instructions"],
      "includeFirstUserMessage": true
    },
    "idPrefix": "ses_",
    "idFormat": "hex26",                     // hex26 | hex | uuid | base36 | short
    "requestIdFormat": "msg_{{session.count}}",
    "maxSessions": 512,
    "ttlSeconds": 0                          // 0 means never expire
  },

  "inject": {
    // Values support templates: {{session.id}} {{session.requestId}} {{session.count}}
    //                         {{uuid}} {{random}} {{randomHex:16}} {{timestamp}} {{env.HOME}}
    "headers": {
      "x-opencode-session": "{{session.id}}",
      "x-opencode-request": "{{session.requestId}}",
      "x-opencode-client": "cli",
      "x-opencode-project": "global"
    },
    "body": {},                  // fields appended to the request body, e.g. { "temperature": 0.2 }
    "removeBodyFields": [],
    "overwrite": true            // false means never overwrite a header the client already sent
  },

  "model": {
    "enabled": true,
    "field": "model",
    // Prefixes clients add to dodge their built-in channel; stripped here
    "stripPrefixes": ["proxy-"],
    // Exact alias -> real model id. Takes precedence over prefix stripping.
    // Merged key by key over the built-in OpenCode alias table: a key here
    // overrides the built-in entry with the same name, the rest are kept.
    // Built-in entries cannot be deleted from here — override them instead.
    "map": {},
    "default": null,              // fall back to this model when nothing matches
    "warnUnmapped": true          // warn once per alias that strips to an unmapped name
  },

  // Named body transforms, applied in order. Always active, router or not.
  // Available names: noop | drop-fields | drop-empty-fields | rename-fields | clamp-max-tokens
  "transformers": {
    "enabled": [],
    "options": {
      // "drop-empty-fields": { "fields": ["tools", "temperature"] },
      // "rename-fields":     { "map": { "max_completion_tokens": "max_tokens" } },
      // "clamp-max-tokens":  { "max": 32000 }
    }
  },

  // Router buckets: pick a model and a set of transforms per request.
  // Rules are evaluated top-down, first match wins; conditions inside one rule are ANDed.
  "router": {
    "enabled": false,
    "forced": null,               // a bucket name, or null; overrides every rule (--router)
    "defaultBucket": "default",
    "buckets": {
      "default":     { "model": null, "transformers": [] },
      "background":  { "model": null, "transformers": [] },
      "think":       { "model": null, "transformers": [] },
      "longContext": { "model": null, "transformers": [] }
    },
    "rules": [
      // { "bucket": "think",       "path": "/zen/go/v1/messages" },
      // { "bucket": "think",       "modelPrefix": "proxy-think" },
      // { "bucket": "background",  "bodyField": "metadata.kind", "bodyFieldValue": "background" },
      // { "bucket": "longContext", "minBytes": 60000 }
    ]
  },

  // Protocol conversion: let a client that only speaks one protocol reach
  // models that speak another (chat | messages | responses). Off by default.
  // Routes are matched top-down by model prefix; a route without "model"
  // matches every request. --protocol <target> overrides everything.
  "protocol": {
    "enabled": false,
    "forced": null,               // a protocol name, or null; overrides every route (--protocol)
    "paths": {
      "chat": "/zen/go/v1/chat/completions",
      "messages": "/zen/go/v1/messages",
      "responses": "/zen/go/v1/responses"
    },
    "routes": [
      // { "model": "minimax", "target": "messages" },
      // { "model": "gpt", "target": "responses" }
    ]
  },

  "userAgent": "opencode/1.18.29 cli",
  "userAgentMode": "replace-generic",  // keep | replace | replace-generic

  "response": { "stream": true, "timeoutMs": 600000 },

  "lang": "en",                          // language of console output and log messages: en | zh

  "log": {
    "level": "info",                     // silent | error | warn | info | debug
    // Where logs go. null = default location ($LSP_HOME/logs or ~/.lsp/logs)<name>.log
    //                 a path = that file;  false = no log file, console only
    "file": null,
    "dir": null,                         // change the directory only, keep the default file name
    "rotate": "size",                    // size | daily | off
    "maxBytes": 5242880,                 // rotate after this many bytes (size and daily modes)
    "backups": 2,                        // how many .1/.2 backups to keep
    "keepDays": 30                       // delete logs older than N days; 0 = keep forever
  }
}
`,

  // ---------- cli.js：参数解析错误 ----------
  'cli.err.unknownArg': ({ raw }) => `Unrecognized argument: ${raw}`,
  'cli.err.unknownFlag': ({ flag }) => `Unrecognized argument: ${flag} (run --help for usage)`,
  'cli.err.missingValue': ({ flag }) => `Argument ${flag} requires a value`,
  'cli.err.notImplemented': ({ flag }) => `Argument ${flag} is not implemented yet`,
  'cli.err.pathRewriteFormat': () => '--path-rewrite expects the form "regex=>replacement"',
  'cli.err.injectFormat': () => '--inject expects the form name=value',
  'cli.err.bodyInjectFormat': () => '--body-inject expects the form key=value',
  'cli.err.modelMapFormat': () => '--model-map expects the form alias=real',

  // ---------- cli.js：启动横幅 ----------
  'cli.banner.started': ({ name, version }) => `${name} v${version} started`,
  'cli.banner.listen': ({ url }) => `  listening    ${url}`,
  'cli.banner.upstream': ({ url }) => `  upstream     ${url}`,
  'cli.banner.injectHeaders': ({ list }) => `  inject       ${list}`,
  'cli.banner.none': () => '(none)',
  'cli.banner.modelAliases': ({ prefix, map }) => `  model        ${prefix}${map}`,
  'cli.banner.stripPrefixes': ({ list }) => `strip prefixes ${list}`,
  'cli.banner.stripDisabled': () => 'prefix stripping disabled',
  'cli.banner.mapSuffix': ({ count }) => ` | ${count} mapped aliases`,
  'cli.banner.session': ({ value }) => `  session      ${value}`,
  'cli.banner.sessionValue': ({ format, requestIdFormat }) => `${format}, request id ${requestIdFormat}`,
  'cli.banner.sessionOff': () => 'disabled',
  'cli.banner.pathRewrite': ({ value }) => `  path rewrite ${value}`,
  'cli.banner.pathRewritePassthrough': () => '(none, passed through as-is)',
  'cli.banner.baseUrlHeading': () => '  ── what to put in the client Base URL ──',
  'cli.banner.baseUrlPrefixed': ({ url, basePath }) => `      ${url}     (${basePath} is appended automatically)`,
  'cli.banner.baseUrlOtherPath': ({ url }) => `      other paths ${url}/<path>`,
  'cli.banner.baseUrlRewritten': ({ url }) => `      ${url}/v1   (rewritten by the rules above)`,
  'cli.banner.baseUrlRaw': ({ url }) => `      ${url}/zen/go/v1   or the upstream path appended as-is`,
  'cli.banner.statusEndpoint': ({ url }) => `  status       ${url}/__llm_session_proxy__/status`,
  'cli.banner.metricsEndpoint': ({ url }) => `  metrics      ${url}/__llm_session_proxy__/metrics`,
  'cli.banner.dashboard': ({ url }) => `  dashboard    ${url}/__llm_session_proxy__/dashboard`,
  'cli.banner.export': ({ endpoint }) => `  export       OTLP/JSON -> ${endpoint}`,
  'cli.banner.configFile': ({ path }) => `  config file  ${path}`,
  'cli.banner.logFile': ({ path, detail }) => `  log file     ${path}${detail ? `  [${detail}]` : ''}`,
  'cli.banner.logFileOff': () => '  log file     (disabled, console only)',

  // ---------- 日志轮转与归档（横幅里拼接展示） ----------
  'log.rotate.size': () => 'size',
  'log.rotate.daily': () => 'daily',
  'log.rotate.off': () => 'off',
  'log.join': () => ', ',
  'log.rotateMode': ({ mode }) => `${mode} rotation`,
  'log.rotateOff': () => 'no rotation',
  'log.sizeLimit': ({ maxBytes, backups }) => `max ${maxBytes} B, ${backups} backups`,
  'log.keepDays': ({ days }) => `keep ${days} days`,
  'log.keepForever': () => 'keep forever',

  // ---------- doctor / dry-run：配置体检与路由预演 ----------
  'doctor.title': ({ name, version, mode }) => `${name} v${version} — ${mode}`,
  'doctor.mode.dryRun': () => 'dry run',
  'doctor.mode.doctor': () => 'doctor',
  'doctor.section.config': () => 'Config',
  'doctor.section.upstream': () => 'Upstream',
  'doctor.section.routing': () => 'Routing',
  'doctor.section.injection': () => 'Injection',
  'doctor.section.model': () => 'Model',
  'doctor.section.router': () => 'Router',
  'doctor.section.transformers': () => 'Transformers',
  'doctor.section.upstreams': () => 'Upstream pool',
  'doctor.section.log': () => 'Log',
  'doctor.section.checks': () => 'Checks',
  'doctor.section.result': () => 'Result',
  'doctor.label.file': () => 'file',
  'doctor.label.language': () => 'language',
  'doctor.label.listen': () => 'listen',
  'doctor.label.url': () => 'url',
  'doctor.label.hostHeader': () => 'host header',
  'doctor.label.basePath': () => 'base path',
  'doctor.label.rewriteHost': () => 'rewrite host',
  'doctor.label.userAgent': () => 'user agent',
  'doctor.label.pathRewrite': () => 'path rewrite',
  'doctor.label.sessionFrom': () => 'session from',
  'doctor.label.sessionId': () => 'session id',
  'doctor.label.injectHeader': () => 'header',
  'doctor.label.injectBody': () => 'body',
  'doctor.label.removeBody': () => 'remove',
  'doctor.label.sample': () => 'sample',
  'doctor.label.strip': () => 'strip',
  'doctor.label.mapped': () => 'mapped',
  'doctor.label.mapResult': () => 'result',
  'doctor.label.map': () => 'map',
  'doctor.label.routerEnabled': () => 'enabled',
  'doctor.label.defaultBucket': () => 'default bucket',
  'doctor.label.bucketRow': ({ name }) => `bucket ${name}`,
  'doctor.label.rules': () => 'rules',
  'doctor.label.scorers': () => 'scorers',
  'doctor.label.availableScorers': () => 'available scorers',
  'doctor.label.bands': () => 'bands',
  'doctor.label.sampleDifficulty': () => 'sample difficulty',
  'doctor.label.upstreamPool': () => 'pool',
  'doctor.label.poolDefault': () => 'default',
  'doctor.label.poolProvider': ({ name }) => name,
  'doctor.label.poolSample': () => 'sample',
  'doctor.label.sampleRoute': () => 'sample route',
  'doctor.label.globalTransformers': () => 'global',
  'doctor.label.effectiveTransformers': () => 'effective',
  'doctor.label.availableTransformers': () => 'available',
  'doctor.label.logFile': () => 'file',
  'doctor.label.rotation': () => 'rotation',
  'doctor.label.upstreamCheck': () => 'upstream',
  'doctor.label.portCheck': () => 'listen port',
  'doctor.label.credentials': () => 'credentials',
  'doctor.value.none': () => '(none)',
  'doctor.value.passthrough': () => '(none, passed through as-is)',
  'doctor.value.yes': () => 'yes',
  'doctor.value.no': () => 'no',
  'doctor.value.forced': ({ bucket }) => `yes — forced to "${bucket}"`,
  'doctor.value.disabled': ({ bucket }) => `${bucket} (router disabled)`,
  'doctor.value.noRules': () => '(no rules)',
  'doctor.value.noScorers': () => '(none — "difficulty" rules never match without a scorer)',
  'doctor.value.sampleDifficulty': ({ band, score, signals }) => {
    const detail = Object.entries(signals || {})
      .filter(([, value]) => typeof value === 'number' && value > 0)
      .map(([key, value]) => `${key}=${value}`)
      .join(' ');
    return `${band} (score ${score})${detail ? `  ${detail}` : ''}`;
  },
  'doctor.value.poolEmpty': () => '(empty — a single upstream, same as before)',
  'doctor.value.poolSize': ({ count }) => `${count} provider(s)`,
  'doctor.value.poolNoDefault': () => '(none — falls back to the configured upstream)',
  'doctor.value.poolSample': ({ name, source }) => `${name}  (${source})`,
  'doctor.value.poolNone': () => '(none — falls back to the configured upstream)',
  'doctor.value.routeBy': ({ bucket, index, path }) => `${bucket}  (rule #${index}, sample path ${path})`,
  'doctor.value.routeDefault': ({ bucket, path }) => `${bucket}  (default bucket, no rule matched ${path})`,
  'doctor.value.routeForced': ({ bucket }) => `${bucket}  (forced by --router)`,
  'doctor.value.ua': ({ ua, mode }) => `${ua} (mode ${mode})`,
  'doctor.value.sessionFrom': ({ headers, body }) => `header ${headers}; body ${body}`,
  'doctor.value.mapSize': ({ builtin, overrides }) => `${builtin} built-in aliases, ${overrides} overrides`,
  'doctor.value.headerRow': ({ name, template, rendered }) => `${name} = ${template}  ->  ${rendered}`,
  'doctor.model.stripped': ({ prefix, resolved }) => `prefix "${prefix}" -> ${resolved}`,
  'doctor.model.mapped': ({ alias, resolved }) => `${alias} -> ${resolved}`,
  'doctor.model.resultMapped': ({ resolved }) => `${resolved}  (mapped)`,
  'doctor.model.resultDefault': ({ resolved }) => `${resolved}  (from model.default)`,
  'doctor.model.resultPassthrough': ({ resolved }) =>
    `${resolved}  (no prefix matched, forwarded as-is — the client sent a real model id)`,
  'doctor.model.resultStrippedUnmapped': ({ resolved }) =>
    `${resolved}  (prefix stripped, NO mapping — sent upstream as-is; this is what the "model not found" errors come from)`,
  'doctor.check.dnsOk': ({ host, address }) => `dns ok (${host} -> ${address})`,
  'doctor.check.dnsFail': ({ host, message }) => `dns FAILED (${host}: ${message})`,
  'doctor.check.tcpOk': ({ host, port, ms }) => `tcp ok (${host}:${port}, ${ms} ms)`,
  'doctor.check.tcpFail': ({ host, port, message }) => `tcp FAILED (${host}:${port}: ${message})`,
  'doctor.check.tlsOk': ({ detail }) => `tls ok${detail}`,
  'doctor.check.tlsFail': ({ message }) => `tls FAILED (${message})`,
  'doctor.check.timeout': ({ ms }) => `timeout after ${ms} ms`,
  'doctor.check.tlsUnverified': () => ', certificate NOT verified by the system CA store',
  'doctor.check.portFree': ({ port }) => `port ${port} is free`,
  'doctor.check.portBusy': ({ port }) =>
    `port ${port} is already in use — is another instance already running?`,
  'doctor.check.portReserved': ({ port }) =>
    `port ${port} cannot be bound (EACCES) — likely in a system-reserved range`,
  'doctor.check.portProbeFailed': ({ port, message }) =>
    `port ${port} probe failed: ${message}`,
  'doctor.check.credentials': ({ header }) =>
    `the proxy only injects credentials for upstream-pool providers; requests to the main upstream ` +
    `must carry their own ${header} header`,
  'doctor.check.copilotOk': ({ name, source, mode, models }) =>
    `copilot "${name}" auth ok (${source}, mode ${mode}${models === null ? '' : `, ${models} models`})`,
  'doctor.check.copilotFail': ({ name, message }) => `copilot "${name}" auth FAILED (${message})`,
  'doctor.check.skipped': () => 'not checked in dry-run mode (use --doctor)',
  'doctor.result.ok': () => 'OK — the configuration is valid.',
  'doctor.result.okDoctor': () => 'OK — the configuration is valid and every check passed.',
  'doctor.result.fail': ({ count }) => `FAILED — ${count} problem(s) above must be fixed first.`,
  'doctor.warnings': ({ count, list }) => `${count} warning(s):\n  - ${list}`,
  'doctor.problems': ({ count, list }) => `${count} problem(s):\n  - ${list}`,
  'doctor.warn.modelMapEmpty': () =>
    'model.map is empty while prefix stripping is enabled — aliases such as "proxy-deepseek" will be forwarded stripped and verbatim',
  'doctor.warn.portBusy': ({ port }) => `listen port ${port} is already in use`,
  'doctor.warn.portReserved': ({ port }) =>
    `listen port ${port} is blocked by the OS (EACCES) — on Windows this is usually a range reserved ` +
    `by Hyper-V / WSL2 / Docker, not a permissions issue; running as Administrator will not help. ` +
    `Pick another port or use --port-auto; check reserved ranges with ` +
    `"netsh interface ipv4 show excludedportrange protocol=tcp"`,
  'doctor.warn.portProbeFailed': ({ port, message }) =>
    `could not probe listen port ${port}: ${message}`,
  'doctor.warn.forbiddenPort': ({ port }) =>
    `listen port ${port} is on the WHATWG forbidden-port list — the proxy will bind it, but browsers and ` +
    `fetch-based clients refuse to connect by spec, so pick another port`,
  'doctor.warn.routerEmpty': () =>
    'router is enabled but no rule and no bucket is configured — every request falls through to the default bucket, so the routing layer costs a check and decides nothing',
  'doctor.fail.dns': ({ host }) => `cannot resolve upstream host ${host}`,
  'doctor.fail.connect': ({ host, port }) => `cannot connect to ${host}:${port}`,
  'doctor.fail.tls': () => 'TLS handshake failed',
  'doctor.fail.unresolvedAlias': ({ alias, resolved }) =>
    `alias "${alias}" strips to "${resolved}", which matches no model.map entry and no model.default — ` +
    `the upstream will most likely reject it as an unknown model`,
  'doctor.fail.copilot': ({ name }) =>
    `Copilot upstream "${name}" rejected the resolved credential — check the GitHub token and ` +
    `whether the account has Copilot access`,

  // ---------- router.js：路由分桶 ----------
  'router.ruleNoMatch': () => '(no matcher — this rule never applies)',

  // ---------- transformers.js：命名变换 ----------
  'transformer.noop': () => 'do nothing; useful for verifying the pipeline end to end',
  'transformer.dropFields': () => 'delete the body fields listed in options.fields (dot paths allowed)',
  'transformer.dropEmptyFields': () =>
    'delete fields whose value is null, "", [] or {} — upstreams commonly reject empty arrays such as tools: []',
  'transformer.renameFields': () =>
    'rename body fields per options.map, e.g. max_completion_tokens -> max_tokens',
  'transformer.clampMaxTokens': () => 'cap max_tokens / max_completion_tokens at options.max',

  // ---------- cli.js：进程级兜底 ----------
  'cli.guard.uncaught': ({ kind, detail }) => `[${kind}] uncaught error (process continues): ${detail}`,
  'cli.guard.tooMany': ({ kind, seconds, count }) =>
    `[${kind}] ${count} occurrences within ${seconds}s — persistent failure, exiting`,

  // ---------- cli.js：--init 与生命周期 ----------
  'cli.init.exists': ({ target }) => `File already exists, not overwritten: ${target}`,
  'cli.init.created': ({ target, name }) =>
    `Sample config written: ${target}\nEdit it as needed, then start with: ${name} --config "${target}"\n`,
  'cli.copilotLogin.start': () => 'Signing in to GitHub Copilot with the OAuth device flow…',
  'cli.copilotLogin.code': ({ code, url }) => `Open ${url} and enter the code: ${code}`,
  'cli.copilotLogin.waiting': () => 'Waiting for authorization in the browser…',
  'cli.copilotLogin.ok': ({ file, kind }) =>
    `Signed in. Credential saved to ${file} (token kind: ${kind}); the proxy picks it up automatically.`,
  'cli.copilotLogin.notSaved': ({ file }) =>
    `Signed in, but the credential could not be saved to ${file} — check directory permissions ` +
    `or use an environment variable instead.`,
  'cli.copilotLogin.envOverride': ({ names }) =>
    `Note: ${names} is set in the environment and takes precedence over the saved credential.`,
  'cli.copilotLogin.fail': ({ message }) => `Sign-in failed: ${message}`,
  'cli.startFailed': ({ message }) => `Failed to start: ${message}`,
  'cli.portInUse': ({ port, name, nextPort }) =>
    `Port ${port} is already in use, try another: ${name} --port ${nextPort}`,
  'cli.shutdown.signal': ({ signal }) => `Received ${signal}, shutting down…`,
  'cli.shutdown.done': () => 'Stopped',

  // ---------- proxy.js：回给客户端的错误消息 ----------
  'proxy.err.bodyTooLarge': ({ maxBytes }) => `Request body exceeds the limit of ${maxBytes} bytes`,
  'proxy.err.clientAbortedBody': () => 'Client disconnected before the request body was fully read',
  'proxy.err.internal': ({ message }) => `Proxy failed to handle the request: ${message}`,
  'proxy.err.badRequestTarget': ({ url, host }) =>
    `Cannot parse the request target: ${url} (Host header is ${host})`,
  'proxy.err.unknownEndpoint': ({ pathname }) => `Unknown local endpoint: ${pathname}`,
  'proxy.err.localMethod': () => 'Local endpoints are read-only (GET only)',
  'proxy.err.localForbidden': () => 'Local endpoints are available from the loopback interface only',
  'proxy.err.buildUpstream': ({ message }) => `Cannot build the upstream request: ${message}`,
  'proxy.err.upstreamTimeout': ({ timeoutMs }) => `Upstream did not respond within ${timeoutMs}ms`,
  'proxy.err.upstreamUnreachable': ({ origin, message }) => `Cannot reach upstream ${origin}: ${message}`,
  'proxy.err.clientAborted': () => 'Client aborted the request',
  'proxy.err.credentialFailed': ({ upstream, message }) =>
    `Cannot obtain the credential for upstream "${upstream}": ${message}`,

  // ---------- proxy.js：日志 ----------
  'proxy.log.respondFailed': ({ message }) => `[client] failed to write the response (client may be gone): ${message}`,
  'proxy.log.badReasonPhrase': ({ value }) =>
    `[res] upstream reason phrase has illegal characters, using the default instead: ${value}`,
  'proxy.log.writeHeadRetry': ({ message }) => `[res] writeHead failed, dropping suspect headers and retrying: ${message}`,
  'proxy.log.dropIllegalHeader': ({ key }) => `[res] dropped illegal response header: ${key}`,
  'proxy.log.writeHeadGaveUp': ({ message }) => `[res] response headers still cannot be written, giving up: ${message}`,
  'proxy.log.requestFailed': ({ method, url, detail }) =>
    `[request-failed] ${method} ${url} threw while handling the request (caught, process continues): ${detail}`,
  'proxy.log.resStreamError': ({ message }) => `[client] response stream error (client may be gone): ${message}`,
  'proxy.log.reqStreamError': ({ message }) => `[client] request stream error: ${message}`,
  'proxy.log.badRequestTarget': ({ url, host }) => `[req] cannot parse request target ${url} (Host=${host})`,
  'proxy.log.readBodyFailed': ({ method, url, message }) => `[req] ${method} ${url} failed to read the body: ${message}`,
  'proxy.log.buildUpstreamFailed': ({ method, url, targetPath, message }) =>
    `[proxy-error] failed to build the upstream request ${method} ${url} -> ${targetPath}: ${message}`,
  'proxy.log.upstreamFailed': ({ method, url, targetPath, message }) =>
    `[proxy-error] ${method} ${url} -> ${targetPath}: ${message}`,
  'proxy.log.writeUpstreamFailed': ({ message }) => `[proxy-error] failed to write the upstream request: ${message}`,
  'proxy.log.upstreamHeaderDropped': ({ key }) => `[res] upstream response header has illegal characters, dropped: ${key}`,
  'proxy.log.upstreamStreamError': ({ message }) => `[res] upstream response stream error: ${message}`,
  'proxy.log.pipeFailed': ({ message }) => `[res] pipe failed: ${message}`,
  'proxy.log.bufferWriteFailed': ({ message }) => `[res] failed to write the buffered response: ${message}`,
  'proxy.log.unmappedModelAlias': ({ alias, prefix, resolved }) =>
    `[model] alias "${alias}" matched no mapping after stripping "${prefix}" — forwarding "${resolved}" to the upstream as-is. ` +
    `Add model.map["${resolved}"], or have the client send the real model id.`,
  'proxy.log.clientParseFailed': ({ code }) => `[client] failed to parse the request: ${code}`,
  'proxy.log.transformerSkipped': ({ name, bucket }) =>
    `[transformer] "${name}" from bucket "${bucket}" is not a registered request-phase transformer — skipped`,
  'proxy.log.serverError': ({ detail }) => `[server] server error (process continues): ${detail}`,
  'proxy.log.upstreamMissing': ({ name }) =>
    `[upstream] "${name}" is not declared in upstreams.providers — falling back to the default upstream`,
  'proxy.log.credentialFailed': ({ upstream, message }) =>
    `[upstream] cannot obtain the credential for "${upstream}": ${message}`,
  'proxy.log.protocolUnknown': ({ upstream, wire, path }) =>
    `[upstream] cannot tell which protocol "${path}" uses, so the body cannot be converted to "${wire}" — forwarding as-is`,
  'proxy.log.autoPortRetry': ({ port }) =>
    `[listen] auto-assigned port ${port} is on the WHATWG forbidden-port list — retrying on another port`,
  'proxy.log.autoPortBindFailed': ({ port, code }) =>
    `[listen] port ${port} cannot be bound (${code}) — trying ${Number(port) + 1}`,
  'proxy.log.autoPortLanded': ({ requested, actual, retries }) =>
    `[listen] requested port ${requested} was unavailable; listening on ${actual} after ${retries} retries — update the client Base URL`,
  'proxy.log.autoPortForbidden': ({ port }) =>
    `[listen] could not get off forbidden port ${port}; browsers and fetch-based clients will refuse to connect`,

  // ---------- copilot.js：GitHub Copilot 凭据 ----------
  'copilot.err.noGitHubToken': ({ envs }) =>
    `No GitHub token found (checked ${envs}, then the credential file, then the gh CLI) — ` +
    `set one of them, or run the device-flow login`,
  'copilot.err.classicPat': () =>
    'GitHub Copilot does not accept classic PATs (ghp_) — use an OAuth token (gho_ / ghu_) ' +
    'or a fine-grained PAT (github_pat_) with the Copilot Requests permission',
  'copilot.err.tokenExchangeFailed': ({ status }) =>
    `The Copilot token endpoint returned ${status}`,
  'copilot.err.tokenNotJson': () => 'The Copilot token endpoint did not return JSON',
  'copilot.err.tokenMissing': () => 'The Copilot token endpoint returned no token field',
  'copilot.err.tokenTimeout': () => 'The Copilot token endpoint timed out',
  'copilot.err.deviceCodeFailed': ({ status }) => `The device code endpoint returned ${status}`,
  'copilot.err.deviceCodeMissing': () => 'The device code endpoint returned no device_code field',
  'copilot.err.deviceCodeNotJson': () => 'The device code endpoint did not return JSON',
  'copilot.err.deviceTimeout': () => 'The device flow timed out before the login was confirmed',
  'copilot.err.deviceFailed': ({ error }) => `The device token endpoint returned ${error}`,
  'copilot.err.deviceTokenNotJson': () => 'The device token endpoint did not return JSON',
  'copilot.log.noApiKey': ({ upstream }) =>
    `[upstream] no API key found for "${upstream}" — forwarding without a credential header`,
  'copilot.log.deviceCode': ({ code, url }) =>
    `[copilot] open ${url} and enter the code ${code} to sign in with GitHub`,

  // ---------- setup.js：一键接入向导 ----------
  'setup.err.badPort': ({ value }) => `Invalid listen port: ${value}`,
  'setup.err.unknownPreset': ({ preset, known }) => `Unknown preset "${preset}" (known: ${known})`,
  'setup.err.needPreset': ({ known }) => `Choose a preset with --setup <${known}>`,
  'setup.err.fileExists': ({ target }) => `Refusing to overwrite an existing file: ${target}`,
  'setup.written': ({ target }) => `Setup config written to ${target}\n`,
  'setup.config.generated': ({ preset }) => `Generated by the ${preset} preset — review before use`,
  'setup.section.prepare': () => 'WHAT YOU NEED',
  'setup.section.flow': () => 'HOW IT WORKS',
  'setup.section.verify': () => 'HOW TO VERIFY',
  'setup.section.limit': () => 'IMPORTANT LIMIT',
  'setup.note.go.prepare': ({ tokenEnv }) =>
    `An OpenCode Console Go subscription (Go / Go Plus / Go Teams) and a personal API key starting with oc_sk_... (Console → Account → Personal API keys). Export it as ${tokenEnv}; the key is never written into the config.`,
  'setup.note.go.flow': ({ port }) =>
    `Point the client Base URL at http://127.0.0.1:${port}/inference/go/openai/v1 and pick a model from GET https://opencode.ai/inference/go/v1/models. The proxy adds the x-opencode-session header that OpenCode Go requires.`,
  'setup.note.go.verify': ({ url }) =>
    `Run --doctor first (transport probe only). Then GET ${url} to confirm the live model list, and send one short coding request through the proxy. Go returns MissingSessionID if the session header is ever lost.`,
  'setup.note.copilot.prepare': () =>
    'A GitHub Copilot plan, plus ONE of: run "copilot login" (official device flow), run "gh auth login", or export a fine-grained PAT with the Copilot Requests permission as COPILOT_GITHUB_TOKEN. Classic ghp_ tokens are not supported by GitHub.',
  'setup.note.copilot.flow': ({ port }) =>
    `Set the client Base URL to http://127.0.0.1:${port} and use a Copilot model such as gpt-5. The proxy resolves credentials from the environment, gh CLI, or its own device-flow credential file, then forwards to api.githubcopilot.com.`,
  'setup.note.copilot.verify': () =>
    'Run --doctor to check credential sources locally. A real model call must be verified by the client itself: GitHub does not publish a general HTTP chat-completions contract for third-party proxies, so only a live request can prove the route works.',
  'setup.note.copilot.limit': () =>
    "NOT an official one-click integration. The official Copilot surfaces are the CLI/SDK (in-process JSON-RPC) and OpenCode's own /connect. This preset uses the community HTTP path; GitHub may change it without notice. If you use OpenCode itself, prefer its built-in /connect → GitHub Copilot.",
  'setup.check.go.envOk': ({ name }) => `Credential source ${name} is set in the environment.`,
  'setup.check.go.envMissing': ({ name }) => `Credential source ${name} is NOT set — export your Console API key before starting.`,
  'setup.check.copilot.ok': ({ source, kind }) => `Credential found via ${source} (token kind: ${kind}).`,
  'setup.check.copilot.unsupported': ({ source, kind }) => `Credential found via ${source}, but ${kind} is not supported by Copilot.`,
  'setup.check.copilot.missing': ({ checked }) => `No Copilot credential found. Checked: ${checked}. Run "copilot login" or set a token.`,

  // ---------- model-catalog.js / --models ----------
  'models.err.noFetch': () => 'No fetch implementation is available in this runtime',
  'models.err.http': ({ status }) => `Model list endpoint returned HTTP ${status}`,
  'models.err.empty': () => 'Model list endpoint returned no models',
  'models.err.unknownPreset': ({ preset }) => `No model catalog is available for preset "${preset}"`,
  'models.err.copilotNoEndpoint': () =>
    'GitHub does not publish a public model-list API for Copilot. Use "copilot" CLI and /model, or OpenCode /connect → GitHub Copilot, to see your account\'s models.',
  'models.heading': ({ count, source, when }) => `Available Go models: ${count} (${source}, ${when})`,
  'models.note.stale': ({ error }) => `Live fetch failed (${error}); showing cached list. Use --models to retry.`,
  'models.note.unavailable': ({ error }) => `Model list unavailable: ${error}. You can still configure models by hand.`,
  'models.note.setupAdded': ({ count }) => `Added ${count} model ids to model.map so proxy-<id> resolves cleanly.`,
  'models.note.setupCopilot': () =>
    'Copilot has no public model-list API — skipping the model list. Check your models with the copilot CLI (/model).',
  'models.updated': ({ target, count }) => `Wrote ${count} model ids into ${target}`,
  'models.updated.backup': ({ backup }) => `Previous file backed up to ${backup}`,
  'models.err.needFile': () => 'Use --models-update <config-file> to refresh a config with the current model list',
  'models.err.fileMissing': ({ target }) => `Config file not found: ${target}`,
  'models.err.noModels': () => 'No model list available — nothing to update',
  'models.note.inPlaceHint': () => 'By default the result is written to <config>.updated.json; add --in-place to overwrite the original (a .bak is kept).',

  // ---------- usage.js / --usage ----------
  'usage.report.heading': ({ count, file }) => `Usage summary — ${count} requests (${file})`,
  'usage.report.totals': () => 'TOTALS',
  'usage.report.bySource': () => 'BY SOURCE',
  'usage.report.byModel': () => 'BY MODEL',
  'usage.report.bySession': () => 'BY SESSION',
  'usage.report.more': ({ count }) => `… ${count} more`,
  'usage.report.priceHint': () => 'No prices configured — set usage.prices (per 1M tokens) to see cost.',
  'usage.col.metric': () => 'METRIC',
  'usage.col.value': () => 'VALUE',
  'usage.col.source': () => 'SOURCE',
  'usage.col.model': () => 'MODEL',
  'usage.col.session': () => 'SESSION',
  'usage.col.requests': () => 'REQ',
  'usage.col.tokens': () => 'TOKENS',
  'usage.col.fail': () => 'FAIL',
  'usage.col.cost': () => 'COST',
  'usage.col.avgMs': () => 'AVG ms',
  'usage.col.tokPerSec': () => 'OUT tok/s',
  'usage.metric.requests': () => 'requests',
  'usage.metric.success': () => 'ok',
  'usage.metric.failed': () => 'failures',
  'usage.metric.transport': () => 'transport',
  'usage.metric.tokens': () => 'tokens',
  'usage.metric.in': () => 'in',
  'usage.metric.out': () => 'out',
  'usage.metric.cacheRead': () => 'cache-read',
  'usage.metric.cacheWrite': () => 'cache-write',
  'usage.metric.reasoning': () => 'reasoning',
  'usage.metric.latency': () => 'latency',
  'usage.metric.avg': () => 'avg',
  'usage.metric.max': () => 'max',
  'usage.metric.throughput': () => 'throughput',
  'usage.metric.avgTokens': () => 'avg tokens/req',
  'usage.metric.outRatio': () => 'out ratio',
  'usage.metric.cost': () => 'cost',
  'usage.metric.noPrice': () => '(no price table)',
  'usage.err.readFailed': ({ message }) => `Could not read usage data: ${message}`,
  'usage.banner.file': ({ file }) => `usage   ${file}`,

  // ---------- source prefix (model.js / proxy.js) ----------
  'proxy.log.sourcePrefixUnknown': ({ source, model }) =>
    `Model "${model}" names source "${source}", but there is no such provider — ignoring the prefix.`,
  'proxy.log.sourcePrefixMissing': ({ source, provider }) =>
    `Model names source "${provider}", but provider "${provider}" is missing in upstreams.providers — falling back to normal routing (source=${source}).`,
  'proxy.log.sourcePrefixForced': ({ source, model }) => `source=${source} from model ${model}`,
  'config.badUsageFile': () => 'usage.file must be a non-empty string',
  'config.badUsageMaxEntries': () => 'usage.maxEntries must be a positive integer',
  'config.badUsagePrices': () => 'usage.prices must be an object mapping model names to per-1M-token prices',
  'config.badSourcePrefix': () => 'model.sourcePrefix.enabled must be a boolean',
  'config.badSourcePrefixSep': () => 'model.sourcePrefix.separator must be a single non-empty string',
  'config.badSourcePrefixAliases': () => 'model.sourcePrefix.aliases must be an object',
};

const zh = {
  // ---------- config.js ----------
  'config.parseFailed': ({ source, message }) => `配置文件解析失败（${source}）: ${message}`,
  'config.rootNotObject': ({ path }) => `配置文件根节点必须是对象（${path}）`,
  'config.envNotNumber': ({ key, raw }) => `环境变量 ${key} 需要是数字，收到 "${raw}"`,
  'config.badRegex': ({ pattern, message }) => `pathRewrite 里的正则不合法 "${pattern}": ${message}`,
  'config.badPort': ({ port }) => `listen.port 不合法: ${port}`,
  'config.badAutoPort': ({ value }) => `listen.autoPort 必须是布尔值，收到 ${value}`,
  'config.emptyHost': () => 'upstream.host 不能为空',
  'config.badProtocol': ({ protocol }) => `upstream.protocol 只支持 http / https，收到 ${protocol}`,
  'config.badIdFormat': ({ format }) => `session.idFormat 不支持: ${format}`,
  'config.injectNotObject': () => 'inject.headers 必须是对象（值为模板字符串）',
  'config.badLang': ({ lang }) => `不支持的 lang: ${lang}（可选 ${SUPPORTED_LANGS.join(' | ')}）`,
  'config.validationFailed': ({ list }) => `配置校验失败:\n  - ${list}`,
  'config.badLog': () => 'log 必须是对象',
  'config.badLogFile': ({ file }) => `log.file 必须是路径字符串或 false（只输出到控制台），收到 ${file}`,
  'config.badLogDir': ({ dir }) => `log.dir 必须是路径字符串或 null，收到 ${dir}`,
  'config.badLogRotate': ({ rotate, modes }) => `log.rotate 只能是 ${modes}，收到 ${rotate}`,
  'config.badLogFormat': ({ format, formats }) => `log.format 只能是 ${formats}，收到 ${format}`,
  'config.badObservabilityFlag': ({ key }) => `${key}.enabled 必须是布尔值`,
  'config.badExport': () => 'export 必须是对象',
  'config.badExportEnabled': () => 'export.enabled 必须是布尔值',
  'config.badExportEndpoint': () => 'export.endpoint 必须是 http:// 或 https:// 的 URL',
  'config.badExportHeaders': () => 'export.headers 的值必须是字符串，且不能包含换行',
  'config.badExportTimeout': () => 'export.timeoutMs 必须是正数',
  'config.badLogLevel': ({ level, levels }) => `log.level 只能是 ${levels}，收到 ${level}`,
  'config.badLogNumber': ({ key, value }) => `${key} 必须是非负数，收到 ${value}`,
  'config.badModel': () => 'model 必须是对象',
  'config.badModelMap': ({ value }) => `model.map 必须是 { 别名: 真实模型 ID } 形式的对象，收到 ${value}`,
  'config.badModelMapEntry': ({ alias, value }) =>
    `model.map["${alias}"] 必须是非空的模型 ID 字符串，收到 ${value}`,
  'config.badModelField': ({ field }) => `model.field 必须是非空字符串，收到 ${field}`,
  'config.badRouter': () => 'router 必须是对象',
  'config.badRouterBuckets': () => 'router.buckets 至少要声明一个桶',
  'config.badRouterDefaultBucket': ({ bucket, buckets }) =>
    `router.defaultBucket ${bucket} 不在 router.buckets 里（可用：${buckets}）`,
  'config.badRouterForced': ({ bucket, buckets }) =>
    `--router 指定的「${bucket}」不是已声明的桶（可用：${buckets}）`,
  'config.badRouterRuleBucket': ({ index, bucket, buckets }) =>
    `router.rules[${index}] 指向的桶「${bucket}」未声明（可用：${buckets}）`,
  'config.badRouterRuleNoMatch': ({ index, bucket }) =>
    `router.rules[${index}]（桶「${bucket}」）没有任何匹配条件 —— 请补 path / modelPrefix / bodyField / minBytes / maxBytes 之一，否则这条规则永远不会生效`,
  'config.badRouterRuleBytes': ({ index, key, value }) =>
    `router.rules[${index}].${key} 必须是非负数字，收到 ${value}`,
  'config.badTransformerName': ({ where, name, known }) =>
    `${where}：「${name}」不是已注册的变换（可用：${known}）`,
  'config.badTransformerOptions': () => 'transformers.options 必须是以变换名为键的对象',
  'config.badTransformers': () => 'transformers 必须是带 enabled 与 options 的对象',
  'config.badTransformerEnabled': () => 'transformers.enabled 必须是变换名数组',

  // ---------- scoring.js：难度打分器与档位 ----------
  'scorer.builtinComplexity': () =>
    'builtin-complexity：按请求形态打分（体积、轮数、代码块、diff、工具、文件、推理意图）',
  'config.badScorerEnabled': ({ value }) =>
    `router.scorers.enabled 必须是打分器名数组，实际是 ${value}`,
  'config.badScorerName': ({ name, known }) =>
    `router.scorers.enabled：「${name}」不是已注册的打分器（可用：${known}）`,
  'config.badBandDuplicate': ({ name }) => `router.bands：档位名重复「${name}」`,
  'config.badBandScore': ({ name, value }) =>
    `router.bands["${name}"].maxScore 必须是 0 到 100 之间的数字，实际是 ${value}`,
  'config.badRouterRuleDifficulty': ({ index, value, known }) =>
    `router.rules[${index}].difficulty 必须是已声明的档位（${known}），实际是 ${value}`,

  // ---------- upstreams.js：上游池 ----------
  'config.badUpstreams': () => 'upstreams 必须是包含 "providers"、"routes" 与 "default" 的对象',
  'config.badUpstreamProvider': ({ name }) => `upstreams.providers["${name}"] 必须是对象`,
  'config.badUpstreamType': ({ name, type, known }) =>
    `upstreams.providers["${name}"].type 只能是 ${known} 之一，实际是 ${type}`,
  'config.badUpstreamBaseUrl': ({ name }) =>
    `upstreams.providers["${name}"].baseUrl 必填，且必须是非空字符串`,
  'config.badUpstreamBaseUrlScheme': ({ name, scheme }) =>
    `upstreams.providers["${name}"].baseUrl 必须以 http:// 或 https:// 开头，实际是 ${scheme}`,
  'config.badUpstreamPath': ({ name, wire, value }) =>
    `upstreams.providers["${name}"].paths["${wire}"] 必须是以 "/" 开头的路径，实际是 ${value}`,
  'config.badUpstreamWire': ({ name, wire, known }) =>
    `upstreams.providers["${name}"].wire 只能是 ${known} 之一，实际是 ${wire}`,
  'config.badUpstreamAuth': ({ name }) =>
    `upstreams.providers["${name}"].auth 必须是对象，含 "env" / "command" / "header" / "prefix"`,
  'config.badUpstreamAuthSource': ({ name }) =>
    `upstreams.providers["${name}"].auth 必须说明凭据从哪来："env" 或 "command"`,
  'config.badUpstreamRouteTarget': ({ index, name }) =>
    `upstreams.routes[${index}] 指向的上游「${name}」未在 upstreams.providers 里声明`,
  'config.badUpstreamDefault': ({ name }) =>
    `upstreams.default「${name}」未在 upstreams.providers 里声明`,
  'config.tokenModeOnlyCopilot': ({ name }) =>
    `upstreams.providers["${name}"].auth.tokenMode 只能用于 type "copilot"`,
  'config.badCopilotTokenMode': ({ name, mode, known }) =>
    `upstreams.providers["${name}"].auth.tokenMode 只能是 ${known}，收到 ${mode}`,

  // ---------- protocol.js / converters.js / replies.js / stream.js：协议互转 ----------
  'config.badProtocolSection': () => 'protocol 必须是包含 "enabled"、"paths" 与 "routes" 的对象',
  'config.badProtocolEnabled': ({ value }) => `protocol.enabled 必须是布尔值，实际是 ${value}`,
  'config.badProtocolForced': ({ target, known }) => `--protocol "${target}" 不是已知的协议（可选：${known}）`,
  'config.badProtocolPath': ({ name, value }) => `protocol.paths.${name} 必须是以 "/" 开头的路径，实际是 ${value}`,
  'config.badProtocolRouteTarget': ({ index, target, known }) =>
    `protocol.routes[${index}].target 必须是 ${known} 之一，实际是 ${target}`,
  'config.badProtocolRouteModel': ({ index, model }) =>
    `protocol.routes[${index}].model 必须是非空的模型前缀，实际是 ${model}`,
  'config.badProtocolRoutePath': ({ index, path }) =>
    `protocol.routes[${index}].path 必须是以 "/" 开头的路径，实际是 ${path}`,
  'config.badProtocolRouteUnresolved': ({ index, target }) =>
    `protocol.routes[${index}]（target "${target}"）解析不出上游路径——请设置 routes[${index}].path 或 protocol.paths.${target}`,
  'proxy.log.protocolStreamFallback': ({ status }) =>
    `客户端要求流式返回，但上游给的是 JSON 响应体（${status}）——已做转换、但无法流式`,
  'proxy.log.protocolFailed': ({ from, to, message }) =>
    `协议转换 ${from}->${to} 失败，请求体按原样转发：${message}`,
  'doctor.section.protocol': () => '协议互转',
  'doctor.label.protocolEnabled': () => '启用',
  'doctor.label.protocolPaths': () => '路径',
  'doctor.label.protocolSample': () => '样例转换',
  'doctor.value.protocolOff': () => '否（原样透传）',
  'doctor.value.protocolForced': ({ target }) => `是——强制转成 "${target}"`,
  'doctor.value.protocolSame': ({ protocol }) => `${protocol} -> ${protocol}（同协议，无需转换）`,
  'doctor.value.protocolConvert': ({ from, to, via }) => `${from} -> ${to}${via ? `（经 ${via} 中转）` : ''}`,
  'doctor.value.protocolNone': () => '样例请求不发生转换',
  'doctor.warn.protocolEmpty': () =>
    'protocol 已启用但没有任何 route，也没有强制目标——互转层每次都要查一遍表，却什么都不会转换',

  // ---------- cli.js ----------
  'cli.help': ({ name, version, defaults }) => `
${name} v${version}
可自定义参数的 LLM 本地反向代理：自动生成/透传会话 ID、注入任意请求头、重写模型别名与请求路径。

用法
  ${name} [选项]

常用选项
  -c, --config <file>          读取 JSON 配置文件（支持 // 与 /* */ 注释、尾随逗号）
  -p, --port <number>          监听端口（默认 ${defaults.port}）
      --port-auto              端口被占用或被系统保留（EADDRINUSE / EACCES）时自动换下一个
      --host <addr>            监听地址（默认 ${defaults.host}）
  -u, --upstream <url>         上游地址，如 https://opencode.ai 或 host:port
      --base-path <path>       转发路径统一前缀，如 /zen/go/v1
      --path-rewrite <a=>b>    路径重写（正则 => 替换），可重复
      --inject <name=value>    追加/覆盖注入的请求头，可重复。值支持模板，如 {{session.id}}
      --body-inject <k=v>      往请求体注入字段（支持点路径与模板），可重复
      --model-prefix <prefix>  需要剥离的模型名前缀，可重复（默认 proxy-）
      --model-map <a=b>        模型名精确映射，可重复（优先于前缀剥离，与内置别名表逐键合并）
      --transformer <name>     挂一个命名请求体变换，可重复（整体替换，只写名字即启用）。
                               可用：noop | drop-fields | drop-empty-fields | rename-fields | clamp-max-tokens
      --router <bucket>        强制所有请求走指定桶，忽略规则
      --no-router              关闭路由分桶
      --protocol <target>      转发前把所有请求转成指定协议（chat | messages | responses），
                               优先级高于 protocol.routes
      --no-protocol            完全关闭协议互转
      --session-header <name>  追加"从哪个请求头读客户端会话"，可重复
      --session-field <path>   追加"从哪个请求体字段读客户端会话"，可重复
      --session-id-format <f>  会话 ID 格式：hex26 | hex | uuid | base36 | short
      --request-id-format <t>  请求号模板，如 "msg_{{session.count}}"
      --no-session             完全关闭会话 ID 注入
      --no-stream              关闭流式透传（整体缓冲后返回）
      --timeout <ms>           上游请求超时（默认 ${defaults.timeoutMs}）
      --max-body <bytes>       请求体上限（默认 ${defaults.maxBodyBytes}）
  -l, --lang <en|zh>            控制台与日志文案语言（默认 en）
      --log-level <level>       日志级别：silent | error | warn | info | debug
      --log-file <file>         日志文件（默认 ~/.lsp/logs/${name}.log）
      --no-log-file             不写日志文件（只输出到控制台）
      --log-dir <dir>           默认日志文件所在目录
      --log-rotate <mode>       轮转方式：size | daily | off（默认 size）
      --log-keep-days <days>    自动删除超过该天数的历史日志（默认 30，0 为永久保留）
      --log-format <fmt>        日志格式：text（默认）| json（每请求一条结构化对象）
      --no-metrics              关闭本地 /metrics 端点
      --no-dashboard            关闭本地看板页面
      --export-endpoint <url>   启用 OTLP/JSON 导出到该 HTTP(S) 端点（默认关闭）

本地工具
      --print-config           打印合并后的最终配置并退出
      --dry-run                检查配置并预演一次请求会怎么走，不产生任何网络请求
      --doctor                 同 --dry-run，另加上游可达性、监听端口与 Copilot 凭据检查；有问题时退出码非 0
      --model <id>             --dry-run / --doctor 演示用的样例模型名（默认从映射表推导）
      --init [file]            生成一份带注释的示例配置（默认 ./${name}.config.json）
      --login-copilot          用 OAuth 设备流登录 GitHub Copilot 并保存凭据
      --setup [preset]         一键接入向导：opencode-go（官方）| copilot（社区路径）。
                               输出配置与准备/流程/验证清单；用 --setup-out 落盘
      --setup-out <file>       把生成的配置写入文件（拒绝覆盖已有文件）
      --setup-env <NAME>       存放 OpenCode Console key 的环境变量名（默认 OPENCODE_API_KEY）
      --no-models              --setup 时跳过实时模型清单拉取
      --models [preset]        列出当前可用模型（Go：官方公开端点）
      --models-update <file>   用当前模型清单刷新配置的 model.map；
                               默认写 <file>.updated.json，除非加 --in-place
      --in-place               配合 --models-update 覆盖原文件（保留 .bak）
      --usage                  显示用量汇总（~/.lsp/usage.jsonl，按模型/来源/会话分组）
      --usage-file <file>      从指定文件读取用量数据（隐含 --usage）
  -h, --help                   显示帮助
  -v, --version                显示版本

示例
  # OpenCode Go：客户端 Base URL 填 http://127.0.0.1:18465/zen/go/v1
  ${name}

  # 把客户端的 /v1/... 映射到上游的 /zen/go/v1/...
  ${name} -u https://opencode.ai --path-rewrite "^/v1/=>/zen/go/v1/"

  # 任意自建上游：换地址 + 换注入头
  ${name} -u https://api.example.com --inject "x-api-version=2026-01-01" \\
          --inject "x-session-id={{session.id}}" --model-prefix ""

  # 生成配置文件后按需修改
  ${name} --init

  # 启动前先体检：配置、路由、注入与模型解析
  ${name} --dry-run

  # 同上，另外探测上游可达性与 Copilot 凭据
  ${name} --doctor
`,

  'cli.sampleConfig': () => `{
  // 说明：本文件支持 // 与 /* */ 注释以及尾随逗号。
  // 所有字段都可以省略，省略即采用默认值。

  "listen": { "host": "127.0.0.1", "port": 18465 },

  // 上游。host 也可以直接写完整 URL，例如 "https://opencode.ai"
  "upstream": {
    "protocol": "https",
    "host": "opencode.ai",
    "port": null,
    "basePath": ""            // 转发时统一加的前缀，如 "/zen/go/v1"
  },

  "request": {
    "bufferBody": true,        // 需要改写请求体时必须为 true
    "maxBodyBytes": 67108864,
    "timeoutMs": 600000,
    // 把客户端请求的 /v1/... 映射到上游的 /zen/go/v1/...
    "pathRewrite": [
      // { "pattern": "^/v1/", "replacement": "/zen/go/v1/" }
    ],
    "dropHeaders": [],
    "forwardClientSessionHeaders": true
  },

  "session": {
    "enabled": true,
    // 从哪里读取客户端自带的会话标识（优先级从高到低）
    "headerNames": ["x-opencode-session", "x-session-id", "x-conversation-id", "x-thread-id"],
    "bodyFields": ["session_id", "sessionId", "conversation_id", "conversationId"],
    // 客户端没带会话标识时，用 system + 首条 user 消息的内容指纹兜底
    "contentHash": {
      "enabled": true,
      "fields": ["system", "system_instruction", "instructions"],
      "includeFirstUserMessage": true
    },
    "idPrefix": "ses_",
    "idFormat": "hex26",                     // hex26 | hex | uuid | base36 | short
    "requestIdFormat": "msg_{{session.count}}",
    "maxSessions": 512,
    "ttlSeconds": 0                          // 0 表示不过期
  },

  "inject": {
    // 值支持模板：{{session.id}} {{session.requestId}} {{session.count}}
    //             {{uuid}} {{random}} {{randomHex:16}} {{timestamp}} {{env.HOME}}
    "headers": {
      "x-opencode-session": "{{session.id}}",
      "x-opencode-request": "{{session.requestId}}",
      "x-opencode-client": "cli",
      "x-opencode-project": "global"
    },
    "body": {},                  // 追加到请求体的字段，如 { "temperature": 0.2 }
    "removeBodyFields": [],
    "overwrite": true            // false 表示不覆盖客户端已有的同名头
  },

  "model": {
    "enabled": true,
    "field": "model",
    // 客户端为避开内置通道而加的前缀，这里剥掉
    "stripPrefixes": ["proxy-"],
    // 别名 -> 真实模型 ID，优先于前缀剥离。
    // 与内置的 OpenCode 别名表**逐键合并**：同名的以这里为准，其余保留。
    // 内置项删不掉，想改就覆盖同名的键。
    "map": {},
    "default": null,              // 全都命中不了时的兜底模型
    "warnUnmapped": true          // 别名剥完前缀仍无映射时，每个别名告警一次
  },

  // 命名请求体变换，按数组顺序执行。与 router 无关，始终生效。
  // 可用名字：noop | drop-fields | drop-empty-fields | rename-fields | clamp-max-tokens
  "transformers": {
    "enabled": [],
    "options": {
      // "drop-empty-fields": { "fields": ["tools", "temperature"] },
      // "rename-fields":     { "map": { "max_completion_tokens": "max_tokens" } },
      // "clamp-max-tokens":  { "max": 32000 }
    }
  },

  // 路由分桶：按请求的性质决定用哪个模型、挂哪些变换。
  // 规则自上而下匹配，首个命中生效；同一条规则内的多个条件是 AND。
  "router": {
    "enabled": false,
    "forced": null,               // 桶名或 null；写了就压过所有规则（对应 --router）
    "defaultBucket": "default",
    "buckets": {
      "default":     { "model": null, "transformers": [] },
      "background":  { "model": null, "transformers": [] },
      "think":       { "model": null, "transformers": [] },
      "longContext": { "model": null, "transformers": [] }
    },
    "rules": [
      // { "bucket": "think",       "path": "/zen/go/v1/messages" },
      // { "bucket": "think",       "modelPrefix": "proxy-think" },
      // { "bucket": "background",  "bodyField": "metadata.kind", "bodyFieldValue": "background" },
      // { "bucket": "longContext", "minBytes": 60000 }
    ]
  },

  // 协议互转：让只会说一种协议的客户端，调到说另一种协议的模型（chat | messages | responses）。
  // 默认关闭。路由按模型前缀自上而下匹配；不带 "model" 的路由匹配所有请求。
  // --protocol <target> 写了就压过所有路由。
  "protocol": {
    "enabled": false,
    "forced": null,               // 协议名或 null；写了就压过所有路由（对应 --protocol）
    "paths": {
      "chat": "/zen/go/v1/chat/completions",
      "messages": "/zen/go/v1/messages",
      "responses": "/zen/go/v1/responses"
    },
    "routes": [
      // { "model": "minimax", "target": "messages" },
      // { "model": "gpt", "target": "responses" }
    ]
  },

  "userAgent": "opencode/1.18.29 cli",
  "userAgentMode": "replace-generic",  // keep | replace | replace-generic

  "response": { "stream": true, "timeoutMs": 600000 },

  "lang": "en",                          // 控制台与日志文案语言：en | zh

  "log": {
    "level": "info",                     // silent | error | warn | info | debug
    // 日志写到哪里。null = 默认位置（$LSP_HOME/logs 或 ~/.lsp/logs）下的 <包名>.log
    //              路径 = 写到该文件；false = 不写文件，只输出到控制台
    "file": null,
    "dir": null,                         // 只想换目录、文件名保持默认时用它
    "rotate": "size",                    // size | daily | off
    "maxBytes": 5242880,                 // 超过该字节数就轮转（size 与 daily 都生效）
    "backups": 2,                        // 保留几份 .1/.2 备份
    "keepDays": 30                       // 自动删除超过 N 天的历史日志；0 表示永久保留
  }
}
`,

  // ---------- cli.js：参数解析错误 ----------
  'cli.err.unknownArg': ({ raw }) => `无法识别的参数: ${raw}`,
  'cli.err.unknownFlag': ({ flag }) => `无法识别的参数: ${flag}（用 --help 查看用法）`,
  'cli.err.missingValue': ({ flag }) => `参数 ${flag} 缺少取值`,
  'cli.err.notImplemented': ({ flag }) => `参数 ${flag} 尚未实现`,
  'cli.err.pathRewriteFormat': () => '--path-rewrite 需要 "正则=>替换" 形式',
  'cli.err.injectFormat': () => '--inject 需要 name=value 形式',
  'cli.err.bodyInjectFormat': () => '--body-inject 需要 key=value 形式',
  'cli.err.modelMapFormat': () => '--model-map 需要 alias=real 形式',

  // ---------- cli.js：启动横幅 ----------
  'cli.banner.started': ({ name, version }) => `${name} v${version} 已启动`,
  'cli.banner.listen': ({ url }) => `  监听地址    ${url}`,
  'cli.banner.upstream': ({ url }) => `  上游        ${url}`,
  'cli.banner.injectHeaders': ({ list }) => `  注入请求头  ${list}`,
  'cli.banner.none': () => '(无)',
  'cli.banner.modelAliases': ({ prefix, map }) => `  模型别名    ${prefix}${map}`,
  'cli.banner.stripPrefixes': ({ list }) => `剥离前缀 ${list}`,
  'cli.banner.stripDisabled': () => '未启用前缀剥离',
  'cli.banner.mapSuffix': ({ count }) => ` | 已映射 ${count} 个别名`,
  'cli.banner.session': ({ value }) => `  会话 ID     ${value}`,
  'cli.banner.sessionValue': ({ format, requestIdFormat }) => `${format}，请求号 ${requestIdFormat}`,
  'cli.banner.sessionOff': () => '已关闭',
  'cli.banner.pathRewrite': ({ value }) => `  路径重写    ${value}`,
  'cli.banner.pathRewritePassthrough': () => '(无，原样透传)',
  'cli.banner.baseUrlHeading': () => '  ── 客户端 Base URL 怎么填 ──',
  'cli.banner.baseUrlPrefixed': ({ url, basePath }) => `      ${url}     （自动补上 ${basePath}）`,
  'cli.banner.baseUrlOtherPath': ({ url }) => `      其他路径   ${url}/原路径`,
  'cli.banner.baseUrlRewritten': ({ url }) => `      ${url}/v1   （按上面的重写规则转到上游）`,
  'cli.banner.baseUrlRaw': ({ url }) => `      ${url}/zen/go/v1   或按上游路径原样拼接`,
  'cli.banner.statusEndpoint': ({ url }) => `  状态端点    ${url}/__llm_session_proxy__/status`,
  'cli.banner.metricsEndpoint': ({ url }) => `  指标端点    ${url}/__llm_session_proxy__/metrics`,
  'cli.banner.dashboard': ({ url }) => `  本地看板    ${url}/__llm_session_proxy__/dashboard`,
  'cli.banner.export': ({ endpoint }) => `  导出        OTLP/JSON -> ${endpoint}`,
  'cli.banner.configFile': ({ path }) => `  配置文件    ${path}`,
  'cli.banner.logFile': ({ path, detail }) => `  日志文件    ${path}${detail ? `  [${detail}]` : ''}`,
  'cli.banner.logFileOff': () => '  日志文件    （已关闭，只输出到控制台）',

  // ---------- 日志轮转与归档（横幅里拼接展示） ----------
  'log.rotate.size': () => '按大小',
  'log.rotate.daily': () => '按日期',
  'log.rotate.off': () => '关闭',
  'log.join': () => '，',
  'log.rotateMode': ({ mode }) => `${mode}轮转`,
  'log.rotateOff': () => '不轮转',
  'log.sizeLimit': ({ maxBytes, backups }) => `单文件 ${maxBytes} 字节，保留 ${backups} 份`,
  'log.keepDays': ({ days }) => `保留 ${days} 天`,
  'log.keepForever': () => '永久保留',

  // ---------- doctor / dry-run：配置体检与路由预演 ----------
  'doctor.title': ({ name, version, mode }) => `${name} v${version} —— ${mode}`,
  'doctor.mode.dryRun': () => '试运行',
  'doctor.mode.doctor': () => '体检',
  'doctor.section.config': () => '配置',
  'doctor.section.upstream': () => '上游',
  'doctor.section.routing': () => '路由',
  'doctor.section.injection': () => '注入',
  'doctor.section.model': () => '模型',
  'doctor.section.router': () => '路由分桶',
  'doctor.section.transformers': () => '变换',
  'doctor.section.upstreams': () => '上游池',
  'doctor.section.log': () => '日志',
  'doctor.section.checks': () => '检查',
  'doctor.section.result': () => '结果',
  'doctor.label.file': () => '文件',
  'doctor.label.language': () => '语言',
  'doctor.label.listen': () => '监听',
  'doctor.label.url': () => '地址',
  'doctor.label.hostHeader': () => 'Host 头',
  'doctor.label.basePath': () => '路径前缀',
  'doctor.label.rewriteHost': () => '改写 Host',
  'doctor.label.userAgent': () => 'UA',
  'doctor.label.pathRewrite': () => '路径重写',
  'doctor.label.sessionFrom': () => '会话来源',
  'doctor.label.sessionId': () => '会话 ID',
  'doctor.label.injectHeader': () => '请求头',
  'doctor.label.injectBody': () => '请求体',
  'doctor.label.removeBody': () => '删除字段',
  'doctor.label.sample': () => '样例',
  'doctor.label.strip': () => '剥离',
  'doctor.label.mapped': () => '映射',
  'doctor.label.mapResult': () => '结果',
  'doctor.label.map': () => '映射表',
  'doctor.label.routerEnabled': () => '启用',
  'doctor.label.defaultBucket': () => '默认桶',
  'doctor.label.bucketRow': ({ name }) => `桶 ${name}`,
  'doctor.label.rules': () => '规则',
  'doctor.label.scorers': () => '打分器',
  'doctor.label.availableScorers': () => '可用打分器',
  'doctor.label.bands': () => '档位',
  'doctor.label.sampleDifficulty': () => '样例难度',
  'doctor.label.upstreamPool': () => '池子',
  'doctor.label.poolDefault': () => '默认上游',
  'doctor.label.poolProvider': ({ name }) => name,
  'doctor.label.poolSample': () => '样例上游',
  'doctor.label.sampleRoute': () => '样例路由',
  'doctor.label.globalTransformers': () => '全局',
  'doctor.label.effectiveTransformers': () => '生效',
  'doctor.label.availableTransformers': () => '可用',
  'doctor.label.logFile': () => '文件',
  'doctor.label.rotation': () => '轮转',
  'doctor.label.upstreamCheck': () => '上游',
  'doctor.label.portCheck': () => '监听端口',
  'doctor.label.credentials': () => '凭据',
  'doctor.value.none': () => '（无）',
  'doctor.value.passthrough': () => '（无，原样透传）',
  'doctor.value.yes': () => '是',
  'doctor.value.no': () => '否',
  'doctor.value.forced': ({ bucket }) => `是 —— 已强制为「${bucket}」`,
  'doctor.value.disabled': ({ bucket }) => `${bucket}（路由已关闭）`,
  'doctor.value.noRules': () => '（无规则）',
  'doctor.value.noScorers': () => '（无 —— 没有打分器时「难度」规则永远不会命中）',
  'doctor.value.sampleDifficulty': ({ band, score, signals }) => {
    const detail = Object.entries(signals || {})
      .filter(([, value]) => typeof value === 'number' && value > 0)
      .map(([key, value]) => `${key}=${value}`)
      .join(' ');
    return `${band}（分数 ${score}）${detail ? `  ${detail}` : ''}`;
  },
  'doctor.value.poolEmpty': () => '（空 —— 只有一个上游，与之前完全一致）',
  'doctor.value.poolSize': ({ count }) => `${count} 个上游`,
  'doctor.value.poolNoDefault': () => '（无 —— 回退到配置里的上游）',
  'doctor.value.poolSample': ({ name, source }) => `${name}（${source}）`,
  'doctor.value.poolNone': () => '（无 —— 回退到配置里的上游）',
  'doctor.value.routeBy': ({ bucket, index, path }) => `${bucket}（规则 #${index}，样例路径 ${path}）`,
  'doctor.value.routeDefault': ({ bucket, path }) => `${bucket}（默认桶，${path} 未命中任何规则）`,
  'doctor.value.routeForced': ({ bucket }) => `${bucket}（由 --router 强制）`,
  'doctor.value.ua': ({ ua, mode }) => `${ua}（模式 ${mode}）`,
  'doctor.value.sessionFrom': ({ headers, body }) => `请求头 ${headers}；请求体 ${body}`,
  'doctor.value.mapSize': ({ builtin, overrides }) => `内置 ${builtin} 条，覆盖 ${overrides} 条`,
  'doctor.value.headerRow': ({ name, template, rendered }) => `${name} = ${template}  ->  ${rendered}`,
  'doctor.model.stripped': ({ prefix, resolved }) => `前缀 "${prefix}" -> ${resolved}`,
  'doctor.model.mapped': ({ alias, resolved }) => `${alias} -> ${resolved}`,
  'doctor.model.resultMapped': ({ resolved }) => `${resolved}  （命中映射）`,
  'doctor.model.resultDefault': ({ resolved }) => `${resolved}  （来自 model.default）`,
  'doctor.model.resultPassthrough': ({ resolved }) =>
    `${resolved}  （未匹配任何前缀，原样转发 —— 客户端填的是真实模型 ID）`,
  'doctor.model.resultStrippedUnmapped': ({ resolved }) =>
    `${resolved}  （剥了前缀却没有映射，原样发上游 —— 「模型不存在」多半就是这么来的）`,
  'doctor.check.dnsOk': ({ host, address }) => `DNS 正常（${host} -> ${address}）`,
  'doctor.check.dnsFail': ({ host, message }) => `DNS 失败（${host}：${message}）`,
  'doctor.check.tcpOk': ({ host, port, ms }) => `TCP 正常（${host}:${port}，${ms} ms）`,
  'doctor.check.tcpFail': ({ host, port, message }) => `TCP 失败（${host}:${port}：${message}）`,
  'doctor.check.tlsOk': ({ detail }) => `TLS 正常${detail}`,
  'doctor.check.tlsFail': ({ message }) => `TLS 失败（${message}）`,
  'doctor.check.timeout': ({ ms }) => `超时（${ms} ms）`,
  'doctor.check.tlsUnverified': () => '，证书未通过系统 CA 校验',
  'doctor.check.portFree': ({ port }) => `端口 ${port} 空闲`,
  'doctor.check.portBusy': ({ port }) => `端口 ${port} 已被占用 —— 是不是已经跑着一个实例了？`,
  'doctor.check.portReserved': ({ port }) =>
    `端口 ${port} 无法绑定（EACCES）—— 多半落在系统保留段里`,
  'doctor.check.portProbeFailed': ({ port, message }) =>
    `端口 ${port} 探测失败：${message}`,
  'doctor.check.credentials': ({ header }) =>
    `代理只为上游池里的 provider 注入凭据；主上游的请求仍需客户端自己带 ${header} 头`,
  'doctor.check.copilotOk': ({ name, source, mode, models }) =>
    `Copilot「${name}」鉴权正常（${source}，模式 ${mode}${models === null ? '' : `，${models} 个模型`}）`,
  'doctor.check.copilotFail': ({ name, message }) => `Copilot「${name}」鉴权失败（${message}）`,
  'doctor.check.skipped': () => '试运行模式不检查（用 --doctor）',
  'doctor.result.ok': () => '通过 —— 配置有效。',
  'doctor.result.okDoctor': () => '通过 —— 配置有效，检查全部通过。',
  'doctor.result.fail': ({ count }) => `未通过 —— 上面 ${count} 个问题需要先解决。`,
  'doctor.warnings': ({ count, list }) => `${count} 条警告：\n  - ${list}`,
  'doctor.problems': ({ count, list }) => `${count} 个问题：\n  - ${list}`,
  'doctor.warn.modelMapEmpty': () =>
    '前缀剥离已启用但 model.map 为空 —— proxy-deepseek 这类别名会被剥完前缀后原样转发',
  'doctor.warn.portBusy': ({ port }) => `监听端口 ${port} 已被占用`,
  'doctor.warn.portReserved': ({ port }) =>
    `监听端口 ${port} 被系统拒绝（EACCES）—— Windows 上通常是 Hyper-V / WSL2 / Docker 划走的保留段，` +
    `不是权限问题，提权到管理员也没用。换个端口，或用 --port-auto；` +
    `可用 "netsh interface ipv4 show excludedportrange protocol=tcp" 查看保留段`,
  'doctor.warn.portProbeFailed': ({ port, message }) =>
    `端口 ${port} 探测失败：${message}`,
  'doctor.warn.forbiddenPort': ({ port }) =>
    `监听端口 ${port} 在 WHATWG 禁用端口清单里 —— 代理照样绑得上，但浏览器和基于 fetch 的客户端会按规范拒绝连接，建议换一个端口`,
  'doctor.warn.routerEmpty': () =>
    '路由已开启，但既没有规则、也没有任何桶配了模型或变换 —— 所有请求都会落到默认桶，等于白跑一层判定',
  'doctor.fail.dns': ({ host }) => `无法解析上游主机名 ${host}`,
  'doctor.fail.connect': ({ host, port }) => `无法连接 ${host}:${port}`,
  'doctor.fail.tls': () => 'TLS 握手失败',
  'doctor.fail.unresolvedAlias': ({ alias, resolved }) =>
    `别名 "${alias}" 剥完前缀是 "${resolved}"，既没命中 model.map 也没有 model.default —— ` +
    `上游极可能直接以「未知模型」拒绝`,
  'doctor.fail.copilot': ({ name }) =>
    `Copilot 上游「${name}」拒绝了取到的凭据 —— 检查 GitHub token 以及账号是否有 Copilot 权限`,

  // ---------- cli.js：进程级兜底 ----------
  // ---------- router.js：路由分桶 ----------
  'router.ruleNoMatch': () => '（没有匹配条件 —— 这条规则永远不会生效）',

  // ---------- transformers.js：命名变换 ----------
  'transformer.noop': () => '什么都不做；用来端到端验证流水线本身',
  'transformer.dropFields': () => '删除 options.fields 列出的请求体字段（支持点路径）',
  'transformer.dropEmptyFields': () =>
    '删除值为 null、""、[] 或 {} 的字段 —— 上游普遍不接受空数组，比如 tools: []',
  'transformer.renameFields': () =>
    '按 options.map 重命名字段，例如 max_completion_tokens -> max_tokens',
  'transformer.clampMaxTokens': () => '把 max_tokens / max_completion_tokens 压到 options.max 以内',

  // ---------- cli.js：进程级兜底 ----------
  'cli.guard.uncaught': ({ kind, detail }) => `[${kind}] 未捕获的错误（进程继续运行）: ${detail}`,
  'cli.guard.tooMany': ({ kind, seconds, count }) =>
    `[${kind}] ${seconds} 秒内已发生 ${count} 次，判定为持续故障，主动退出`,

  // ---------- cli.js：--init 与生命周期 ----------
  'cli.init.exists': ({ target }) => `文件已存在，未覆盖: ${target}`,
  'cli.init.created': ({ target, name }) => `已生成示例配置: ${target}\n按需修改后用 ${name} --config "${target}" 启动。\n`,
  'cli.copilotLogin.start': () => '正在通过 OAuth 设备流登录 GitHub Copilot…',
  'cli.copilotLogin.code': ({ code, url }) => `打开 ${url}，输入代码：${code}`,
  'cli.copilotLogin.waiting': () => '等待浏览器里完成授权…',
  'cli.copilotLogin.ok': ({ file, kind }) =>
    `登录成功。凭据已保存到 ${file}（token 形态：${kind}），代理会自动使用。`,
  'cli.copilotLogin.notSaved': ({ file }) =>
    `登录成功，但凭据未能保存到 ${file} —— 检查目录权限，或改用环境变量。`,
  'cli.copilotLogin.envOverride': ({ names }) =>
    `注意：环境变量 ${names} 已设置，它的优先级高于刚保存的凭据。`,
  'cli.copilotLogin.fail': ({ message }) => `登录失败：${message}`,
  'cli.startFailed': ({ message }) => `启动失败: ${message}`,
  'cli.portInUse': ({ port, name, nextPort }) => `端口 ${port} 已被占用，换一个：${name} --port ${nextPort}`,
  'cli.shutdown.signal': ({ signal }) => `收到 ${signal}，正在关闭…`,
  'cli.shutdown.done': () => '已停止',

  // ---------- proxy.js：回给客户端的错误消息 ----------
  'proxy.err.bodyTooLarge': ({ maxBytes }) => `请求体超过上限 ${maxBytes} 字节`,
  'proxy.err.clientAbortedBody': () => '客户端在请求体读完前断开',
  'proxy.err.internal': ({ message }) => `代理处理请求时出错: ${message}`,
  'proxy.err.badRequestTarget': ({ url, host }) => `无法解析请求目标: ${url}（Host 头为 ${host}）`,
  'proxy.err.unknownEndpoint': ({ pathname }) => `未知的本地端点: ${pathname}`,
  'proxy.err.localMethod': () => '本地端点只读（仅支持 GET）',
  'proxy.err.localForbidden': () => '本地端点仅允许回环地址访问',
  'proxy.err.buildUpstream': ({ message }) => `无法构造上游请求: ${message}`,
  'proxy.err.upstreamTimeout': ({ timeoutMs }) => `上游 ${timeoutMs}ms 未响应，已超时`,
  'proxy.err.upstreamUnreachable': ({ origin, message }) => `无法连接上游 ${origin}: ${message}`,
  'proxy.err.clientAborted': () => '客户端中断了请求',
  'proxy.err.credentialFailed': ({ upstream, message }) => `拿不到上游「${upstream}」的凭据: ${message}`,

  // ---------- proxy.js：日志 ----------
  'proxy.log.respondFailed': ({ message }) => `[client] 回写响应失败（客户端可能已断开）: ${message}`,
  'proxy.log.badReasonPhrase': ({ value }) => `[res] 上游 reason phrase 含非法字符，已改用默认短语: ${value}`,
  'proxy.log.writeHeadRetry': ({ message }) => `[res] 写响应头失败，丢弃可疑头后重试: ${message}`,
  'proxy.log.dropIllegalHeader': ({ key }) => `[res] 丢弃非法响应头: ${key}`,
  'proxy.log.writeHeadGaveUp': ({ message }) => `[res] 响应头仍无法写出，放弃本次响应: ${message}`,
  'proxy.log.requestFailed': ({ method, url, detail }) =>
    `[request-failed] ${method} ${url} 处理请求时抛错（已拦截，进程继续）: ${detail}`,
  'proxy.log.resStreamError': ({ message }) => `[client] 响应流出错（客户端可能已断开）: ${message}`,
  'proxy.log.reqStreamError': ({ message }) => `[client] 请求流出错: ${message}`,
  'proxy.log.badRequestTarget': ({ url, host }) => `[req] 无法解析请求目标 ${url}（Host=${host}）`,
  'proxy.log.readBodyFailed': ({ method, url, message }) => `[req] ${method} ${url} 读取请求体失败: ${message}`,
  'proxy.log.buildUpstreamFailed': ({ method, url, targetPath, message }) =>
    `[proxy-error] 组装上游请求失败 ${method} ${url} -> ${targetPath}: ${message}`,
  'proxy.log.upstreamFailed': ({ method, url, targetPath, message }) =>
    `[proxy-error] ${method} ${url} -> ${targetPath}: ${message}`,
  'proxy.log.writeUpstreamFailed': ({ message }) => `[proxy-error] 写入上游请求失败: ${message}`,
  'proxy.log.upstreamHeaderDropped': ({ key }) => `[res] 上游响应头含非法字符，已丢弃: ${key}`,
  'proxy.log.upstreamStreamError': ({ message }) => `[res] 上游响应流出错: ${message}`,
  'proxy.log.pipeFailed': ({ message }) => `[res] 管道连接失败: ${message}`,
  'proxy.log.bufferWriteFailed': ({ message }) => `[res] 回写缓冲响应失败: ${message}`,
  'proxy.log.unmappedModelAlias': ({ alias, prefix, resolved }) =>
    `[model] 别名 "${alias}" 剥掉前缀 "${prefix}" 后没有命中任何映射 —— 会把 "${resolved}" 原样发给上游。` +
    `请补 model.map["${resolved}"]，或让客户端直接填真实模型 ID。`,
  'proxy.log.clientParseFailed': ({ code }) => `[client] 解析请求失败: ${code}`,
  'proxy.log.transformerSkipped': ({ name, bucket }) =>
    `[transformer] 桶 "${bucket}" 挂的 "${name}" 不是已注册的请求相位变换 —— 已跳过`,
  'proxy.log.serverError': ({ detail }) => `[server] 服务器错误（进程继续）: ${detail}`,
  'proxy.log.upstreamMissing': ({ name }) =>
    `[upstream] 「${name}」未在 upstreams.providers 里声明 —— 回退到默认上游`,
  'proxy.log.credentialFailed': ({ upstream, message }) =>
    `[upstream] 拿不到「${upstream}」的凭据: ${message}`,
  'proxy.log.protocolUnknown': ({ upstream, wire, path }) =>
    `[upstream] 认不出 "${path}" 用的是哪套协议，请求体没法转成 "${wire}" —— 按原样转发`,
  'proxy.log.autoPortRetry': ({ port }) =>
    `[listen] 自动分配的端口 ${port} 在 WHATWG 禁用端口清单里 —— 换个端口重试`,
  'proxy.log.autoPortBindFailed': ({ port, code }) =>
    `[listen] 端口 ${port} 无法绑定（${code}）—— 尝试 ${Number(port) + 1}`,
  'proxy.log.autoPortLanded': ({ requested, actual, retries }) =>
    `[listen] 指定端口 ${requested} 不可用；重试 ${retries} 次后监听在 ${actual} —— 记得改客户端的 Base URL`,
  'proxy.log.autoPortForbidden': ({ port }) =>
    `[listen] 没能避开禁用端口 ${port} —— 浏览器和基于 fetch 的客户端将拒绝连接`,

  // ---------- copilot.js：GitHub Copilot 凭据 ----------
  'copilot.err.noGitHubToken': ({ envs }) =>
    `没找到 GitHub token（已查 ${envs}，再查凭据文件，再问 gh CLI）—— ` +
    `请设置其中之一，或走设备流登录`,
  'copilot.err.classicPat': () =>
    'GitHub Copilot 不接受 classic PAT（ghp_）—— 请用 OAuth token（gho_ / ghu_），' +
    '或带 Copilot Requests 权限的 fine-grained PAT（github_pat_）',
  'copilot.err.tokenExchangeFailed': ({ status }) => `Copilot token 端点返回 ${status}`,
  'copilot.err.tokenNotJson': () => 'Copilot token 端点返回的不是 JSON',
  'copilot.err.tokenMissing': () => 'Copilot token 端点返回里没有 token 字段',
  'copilot.err.tokenTimeout': () => 'Copilot token 端点超时',
  'copilot.err.deviceCodeFailed': ({ status }) => `设备码端点返回 ${status}`,
  'copilot.err.deviceCodeMissing': () => '设备码端点返回里没有 device_code 字段',
  'copilot.err.deviceCodeNotJson': () => '设备码端点返回的不是 JSON',
  'copilot.err.deviceTimeout': () => '设备流在确认登录前就超时了',
  'copilot.err.deviceFailed': ({ error }) => `设备 token 端点返回 ${error}`,
  'copilot.err.deviceTokenNotJson': () => '设备 token 端点返回的不是 JSON',
  'copilot.log.noApiKey': ({ upstream }) =>
    `[upstream] 没找到「${upstream}」的 API key —— 不带凭据头转发`,
  'copilot.log.deviceCode': ({ code, url }) =>
    `[copilot] 打开 ${url} 并输入代码 ${code} 完成 GitHub 登录`,

  // ---------- setup.js：一键接入向导 ----------
  'setup.err.badPort': ({ value }) => `监听端口无效: ${value}`,
  'setup.err.unknownPreset': ({ preset, known }) => `未知预设「${preset}」（可选: ${known}）`,
  'setup.err.needPreset': ({ known }) => `请用 --setup <${known}> 选择预设`,
  'setup.err.fileExists': ({ target }) => `拒绝覆盖已存在的文件: ${target}`,
  'setup.written': ({ target }) => `配置已写入 ${target}\n`,
  'setup.config.generated': ({ preset }) => `由 ${preset} 预设生成 —— 使用前请复核`,
  'setup.section.prepare': () => '你需要准备',
  'setup.section.flow': () => '关键流程',
  'setup.section.verify': () => '验证方式',
  'setup.section.limit': () => '重要限制',
  'setup.note.go.prepare': ({ tokenEnv }) =>
    `OpenCode Console 的 Go 订阅（Go / Go Plus / Go Teams），以及以 oc_sk_ 开头的个人 API key（Console → Account → Personal API keys）。把它导出到环境变量 ${tokenEnv}；key 不会写进配置文件。`,
  'setup.note.go.flow': ({ port }) =>
    `客户端 Base URL 填 http://127.0.0.1:${port}/inference/go/openai/v1，模型名从 GET https://opencode.ai/inference/go/v1/models 里挑。代理会补上 OpenCode Go 明确要求的 x-opencode-session 头。`,
  'setup.note.go.verify': ({ url }) =>
    `先跑 --doctor（只做传输层探测）。再 GET ${url} 看实时模型清单，最后经代理发一条短请求。一旦 session 头丢失，Go 会回 MissingSessionID。`,
  'setup.note.copilot.prepare': () =>
    '需要有 GitHub Copilot 套餐，并具备以下之一：运行 "copilot login"（官方设备流）、运行 "gh auth login"，或把带 Copilot Requests 权限的 fine-grained PAT 导出为 COPILOT_GITHUB_TOKEN。GitHub 不支持传统 ghp_ token。',
  'setup.note.copilot.flow': ({ port }) =>
    `客户端 Base URL 填 http://127.0.0.1:${port}，模型用 gpt-5 等 Copilot 模型。代理按环境变量 → gh CLI → 自身设备流凭据文件的顺序取凭据，再转发到 api.githubcopilot.com。`,
  'setup.note.copilot.verify': () =>
    '跑 --doctor 在本地查凭据来源。真实模型调用必须由客户端自己验证：GitHub 没有公开给第三方代理通用的 HTTP chat-completions 契约，只有实际请求能证明这条路通。',
  'setup.note.copilot.limit': () =>
    '这不是官方一键集成。官方入口是 CLI / SDK（进程内 JSON-RPC），以及 OpenCode 自带的 /connect。本预设走社区通行的 HTTP 路径，GitHub 随时可能改动。如果你用的就是 OpenCode，优先用它内置的 /connect → GitHub Copilot。',
  'setup.check.go.envOk': ({ name }) => `凭据来源 ${name} 已在环境变量中设置。`,
  'setup.check.go.envMissing': ({ name }) => `凭据来源 ${name} 未设置 —— 启动前请先导出 Console API key。`,
  'setup.check.copilot.ok': ({ source, kind }) => `已通过 ${source} 找到凭据（token 类型: ${kind}）。`,
  'setup.check.copilot.unsupported': ({ source, kind }) => `通过 ${source} 找到了凭据，但 ${kind} 不被 Copilot 支持。`,
  'setup.check.copilot.missing': ({ checked }) => `没找到 Copilot 凭据。已检查: ${checked}。请运行 "copilot login" 或设置 token。`,

  // ---------- model-catalog.js / --models ----------
  'models.err.noFetch': () => '当前运行时没有可用的 fetch 实现',
  'models.err.http': ({ status }) => `模型清单端点返回 HTTP ${status}`,
  'models.err.empty': () => '模型清单端点没有返回任何模型',
  'models.err.unknownPreset': ({ preset }) => `预设「${preset}」没有可用的模型清单`,
  'models.err.copilotNoEndpoint': () =>
    'GitHub 没有公开 Copilot 的模型列表 API。请用 "copilot" CLI 的 /model，或 OpenCode 的 /connect → GitHub Copilot 查看账号可用模型。',
  'models.heading': ({ count, source, when }) => `可用 Go 模型：${count} 个（${source}，${when}）`,
  'models.note.stale': ({ error }) => `实时拉取失败（${error}），当前显示缓存清单。可再跑 --models 重试。`,
  'models.note.unavailable': ({ error }) => `模型清单不可用：${error}。你仍然可以手工配置模型。`,
  'models.note.setupAdded': ({ count }) => `已把 ${count} 个模型 ID 写进 model.map，proxy-<id> 可以直接命中。`,
  'models.note.setupCopilot': () =>
    'Copilot 没有公开的模型列表 API —— 本次跳过。请用 copilot CLI 的 /model 查看你的模型。',
  'models.updated': ({ target, count }) => `已把 ${count} 个模型 ID 写入 ${target}`,
  'models.updated.backup': ({ backup }) => `原文件已备份到 ${backup}`,
  'models.err.needFile': () => '请用 --models-update <配置文件> 来刷新配置里的模型清单',
  'models.err.fileMissing': ({ target }) => `找不到配置文件: ${target}`,
  'models.err.noModels': () => '没有可用的模型清单 —— 无需更新',
  'models.note.inPlaceHint': () => '默认写到 <配置>.updated.json；加 --in-place 才覆盖原文件（会保留 .bak 备份）。',

  // ---------- usage.js / --usage ----------
  'usage.report.heading': ({ count, file }) => `用量汇总 — ${count} 次请求（${file}）`,
  'usage.report.totals': () => '总计',
  'usage.report.bySource': () => '按来源',
  'usage.report.byModel': () => '按模型',
  'usage.report.bySession': () => '按会话',
  'usage.report.more': ({ count }) => `… 另有 ${count} 条`,
  'usage.report.priceHint': () => '未配置价格 —— 在 usage.prices 里填每百万 token 的单价即可显示成本。',
  'usage.col.metric': () => '指标',
  'usage.col.value': () => '值',
  'usage.col.source': () => '来源',
  'usage.col.model': () => '模型',
  'usage.col.session': () => '会话',
  'usage.col.requests': () => '请求',
  'usage.col.tokens': () => 'token',
  'usage.col.fail': () => '失败率',
  'usage.col.cost': () => '成本',
  'usage.col.avgMs': () => '平均 ms',
  'usage.col.tokPerSec': () => '输出 tok/s',
  'usage.metric.requests': () => '请求数',
  'usage.metric.success': () => '成功',
  'usage.metric.failed': () => '失败',
  'usage.metric.transport': () => '传输',
  'usage.metric.tokens': () => 'token',
  'usage.metric.in': () => '输入',
  'usage.metric.out': () => '输出',
  'usage.metric.cacheRead': () => '缓存读',
  'usage.metric.cacheWrite': () => '缓存写',
  'usage.metric.reasoning': () => '推理',
  'usage.metric.latency': () => '延迟',
  'usage.metric.avg': () => '平均',
  'usage.metric.max': () => '最大',
  'usage.metric.throughput': () => '吞吐',
  'usage.metric.avgTokens': () => '平均 token/请求',
  'usage.metric.outRatio': () => '输出占比',
  'usage.metric.cost': () => '成本',
  'usage.metric.noPrice': () => '（未配价格表）',
  'usage.err.readFailed': ({ message }) => `读取用量数据失败：${message}`,
  'usage.banner.file': ({ file }) => `用量文件 ${file}`,

  // ---------- 来源前缀 ----------
  'proxy.log.sourcePrefixUnknown': ({ source, model }) =>
    `模型 "${model}" 指定了来源 "${source}"，但配置里没有这个 provider —— 忽略前缀。`,
  'proxy.log.sourcePrefixMissing': ({ source, provider }) =>
    `模型指定了来源 "${provider}"，但 upstreams.providers 里没有这个 provider —— 回退到常规路由（source=${source}）。`,
  'proxy.log.sourcePrefixForced': ({ source, model }) => `来源=${source}，来自模型 ${model}`,
  'config.badUsageFile': () => 'usage.file 必须是非空字符串',
  'config.badUsageMaxEntries': () => 'usage.maxEntries 必须是正整数',
  'config.badUsagePrices': () => 'usage.prices 必须是「模型名 → 每百万 token 价格」的对象',
  'config.badSourcePrefix': () => 'model.sourcePrefix.enabled 必须是布尔值',
  'config.badSourcePrefixSep': () => 'model.sourcePrefix.separator 必须是单个非空字符串',
  'config.badSourcePrefixAliases': () => 'model.sourcePrefix.aliases 必须是对象',
};

export const MESSAGES = { en, zh };

/** 文案 key 清单（测试用它保证两套语言不漂移）。 */
export const MESSAGE_KEYS = Object.keys(en);

let currentLang = DEFAULT_LANG;

/** 切换当前语言，返回归一化后的语言代码；无法识别时退回默认语言。 */
export function setLang(lang) {
  currentLang = normalizeLang(lang) || DEFAULT_LANG;
  return currentLang;
}

export function getLang() {
  return currentLang;
}

/**
 * 取一条文案。params 是给函数型文案用的具名参数。
 * token 不存在时原样返回 token，避免把 `undefined` 打给用户。
 */
export function t(key, params) {
  const entry = (MESSAGES[currentLang] || MESSAGES.en)[key];
  const fallback = MESSAGES.en[key];
  const value = entry === undefined ? fallback : entry;
  if (value === undefined) return key;
  return typeof value === 'function' ? value(params || {}) : value;
}
