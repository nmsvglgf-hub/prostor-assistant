import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const number = (v) => Number.isFinite(v) && v >= 0 ? v : 0;
const size = (v) => typeof v === 'string' ? v.length : JSON.stringify(v ?? '').length;
const digest = (v) => createHash('sha256').update(v).digest('hex').slice(0, 12);

// В отчёт попадают счётчики и хеши, но не тексты, команды, пути чтения или изображения.
export async function analyze(file) {
  const messages = new Map(), codexUsage = new Map(), calls = new Map(), results = new Map();
  const reads = new Map(), commands = new Map(), tokenEvents = [];
  let format, lines = 0, invalidLines = 0, duplicateUsage = 0, shellCalls = 0;
  let textResults = 0, imageBlocks = 0, unknownOutputs = 0;
  const increment = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  function call(id, name, input = {}) {
    if (!id || calls.has(id)) return;
    calls.set(id, name || 'unknown');
    if (/^(Read|read_file)$/i.test(name) && typeof (input.file_path ?? input.path) === 'string') {
      increment(reads, digest(input.file_path ?? input.path));
    }
    if (/^(Bash|exec_command)$/i.test(name)) {
      shellCalls++;
      const command = input.command ?? input.cmd;
      // shortcut: считаем только одинаковые команды cat/sed/head/tail; shell не разбираем и не исполняем.
      if (typeof command === 'string' && /(?:^|[\n;&|])\s*(?:cat|sed|head|tail)\s/.test(command)) {
        increment(commands, digest(command));
      }
    }
  }
  function output(id, content) {
    if (!id || results.has(id)) return;
    let chars = 0;
    if (typeof content === 'string') chars = content.length;
    else if (Array.isArray(content)) {
      for (const block of content) {
        if (block?.type === 'text' || block?.type === 'output_text') chars += size(block.text);
        else if (/image/.test(block?.type)) imageBlocks++;
        else unknownOutputs++;
      }
    } else unknownOutputs++;
    textResults += chars;
    results.set(id, chars);
  }
  const stream = createReadStream(file, { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      lines++;
      let r;
      try { r = JSON.parse(line); } catch { invalidLines++; continue; }
      if (!r || typeof r !== 'object') continue;
      const p = r.payload ?? {};
      if (r.type === 'assistant' || r.type === 'user') {
        format ??= 'claude';
        const m = r.message ?? {};
        if (r.type === 'assistant' && m.usage && m.id) {
          if (messages.has(m.id)) duplicateUsage++;
          const previous = messages.get(m.id) ?? {};
          const usage = {};
          for (const key of ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']) {
            usage[key] = Math.max(number(previous[key]), number(m.usage[key]));
          }
          messages.set(m.id, usage);
        }
        for (const block of Array.isArray(m.content) ? m.content : []) {
          if (block.type === 'tool_use') call(block.id, block.name, block.input);
          if (block.type === 'tool_result') output(block.tool_use_id, block.content);
        }
      }
      if (r.type === 'session_meta' || r.type === 'token_usage_record' || r.type === 'response_item') format ??= 'codex';
      if (r.type === 'token_usage_record' && p.usage && p.response_id) {
        if (codexUsage.has(p.response_id)) duplicateUsage++;
        codexUsage.set(p.response_id, p.usage);
      }
      if (r.type === 'event_msg' && p.type === 'token_count' && p.info?.last_token_usage) {
        format ??= 'codex';
        tokenEvents.push(p.info);
      }
      if (r.type === 'response_item') {
        if (p.type === 'function_call' || p.type === 'custom_tool_call') {
          let input = {};
          try { input = JSON.parse(p.arguments ?? '{}'); } catch { /* код инструмента не исполняется */ }
          call(p.call_id, p.name, input);
        }
        if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') output(p.call_id, p.output);
      }
    }
  } finally { stream.destroy(); }
  if (!format) throw new Error('unsupported_format');
  let usage, totals, source;
  if (format === 'claude') {
    usage = [...messages.values()].filter((u) => Object.values(u).some((n) => n > 0));
    usage = usage.map((u) => ({
      input: u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens,
      cached: u.cache_read_input_tokens, written: u.cache_creation_input_tokens, output: u.output_tokens
    }));
    source = 'assistant.message.id (unique)';
  } else {
    const normalize = (u) => ({ input: number(u.input_tokens), cached: number(u.cached_input_tokens),
      written: number(u.cache_write_input_tokens), output: number(u.output_tokens) });
    usage = [...codexUsage.values()].map(normalize);
    source = 'token_usage_record.response_id (unique)';
    if (!usage.length) {
      usage = tokenEvents.map((e) => normalize(e.last_token_usage));
      // Старые Codex-журналы повторяют token_count: суммировать эти события нельзя.
      const last = tokenEvents.at(-1)?.total_token_usage;
      totals = last ? normalize(last) : null;
      source = 'token_count: last cumulative total; context samples may repeat';
    }
  }
  const sum = (key) => usage.reduce((n, u) => n + u[key], 0);
  totals ??= usage.length && (codexUsage.size || format === 'claude')
    ? Object.fromEntries(['input', 'cached', 'written', 'output'].map((k) => [k, sum(k)])) : null;
  const repeated = (map) => [...map].filter(([, count]) => count > 1)
    .map(([signature, count]) => ({ signature, count })).sort((a, b) => b.count - a.count);
  return {
    session: basename(file), format, lines, invalid_lines: invalidLines, usage_source: source,
    usage_records: codexUsage.size || messages.size || null, duplicate_usage_records: duplicateUsage,
    first_input_tokens: usage[0]?.input ?? null, max_input_tokens: usage.length ? usage.reduce((n, u) => Math.max(n, u.input), 0) : null,
    total_input_tokens: totals?.input ?? null, cached_input_tokens: totals?.cached ?? null,
    cache_write_input_tokens: totals?.written ?? null, output_tokens: totals?.output ?? null,
    tool_calls: calls.size, text_result_chars: textResults, image_blocks: imageBlocks,
    unknown_output_blocks: unknownOutputs,
    largest_results: [...results].map(([id, chars]) => ({ tool: calls.get(id) ?? 'unknown', chars }))
      .sort((a, b) => b.chars - a.chars).slice(0, 5),
    structured_reads: [...reads.values()].reduce((a, b) => a + b, 0), repeated_file_reads: repeated(reads),
    shell_calls: shellCalls, recognized_read_commands: [...commands.values()].reduce((a, b) => a + b, 0),
    repeated_read_commands: repeated(commands),
    limitations: [
      'Input size is the observed API input, not a breakdown of system prompt, plugins or project context.',
      'Cache tokens are included in total_input_tokens; no price or subscription-limit estimate.',
      'Result sizes are JS string lengths, not token counts; image tokens are not estimated.',
      'Repeated reads: structured Read paths and exact cat/sed/head/tail commands only; no shell/JS parsing or file-change detection.',
      'Imported, forked or compacted history may be present; compare complete sessions with equivalent tasks.'
    ]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const files = process.argv.slice(2);
  if (!files.length || files.includes('--help')) {
    console.log('Usage: node tools/agent-usage.mjs <Claude-or-Codex-session.jsonl> [...]');
    if (!files.length) process.exitCode = 1;
  } else {
    const reports = [];
    for (const file of files) {
      try { reports.push(await analyze(file)); }
      catch (error) {
        console.error(`Session ${reports.length + 1}: ${error.code ?? 'unsupported_or_invalid_log'}`);
        process.exitCode = 1;
      }
    }
    console.log(JSON.stringify(reports, null, 2));
  }
}
