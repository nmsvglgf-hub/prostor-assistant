import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze } from './agent-usage.mjs';

async function report(records, tail = '') {
  const dir = await mkdtemp(join(tmpdir(), 'agent-usage-'));
  try {
    const file = join(dir, 'session.jsonl');
    await writeFile(file, records.map((r) => JSON.stringify(r)).join('\n') + tail);
    return await analyze(file);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
const claude = (id, usage, content = []) => ({ type: 'assistant', message: { id, usage, content } });
const codex = (id, input, cached = 0) => ({ type: 'token_usage_record', payload: {
  response_id: id, usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: 7 }
} });

test('Claude: уникальные ответы, кэш отдельно и поздние данные usage', async () => {
  const r = await report([
    claude('a', { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 3 }),
    claude('a', { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 9 }),
    claude('b', { input_tokens: 4, cache_read_input_tokens: 120, output_tokens: 5 })
  ]);
  assert.equal(r.first_input_tokens, 112); assert.equal(r.max_input_tokens, 124);
  assert.equal(r.total_input_tokens, 236); assert.equal(r.cached_input_tokens, 220);
  assert.equal(r.output_tokens, 14); assert.equal(r.duplicate_usage_records, 1);
});

test('Codex: response_id не дублируется и token_count не прибавляется повторно', async () => {
  const r = await report([codex('a', 100, 80), codex('a', 100, 80), codex('b', 150, 100),
    { type: 'event_msg', payload: { type: 'token_count', info: {
      last_token_usage: { input_tokens: 150 }, total_token_usage: { input_tokens: 250 }
    } } }]);
  assert.equal(r.total_input_tokens, 250); assert.equal(r.cached_input_tokens, 180);
  assert.equal(r.usage_records, 2); assert.equal(r.max_input_tokens, 150);
});

test('Codex старого формата: берётся последнее накопительное значение', async () => {
  const event = { type: 'event_msg', payload: { type: 'token_count', info: {
    last_token_usage: { input_tokens: 20 }, total_token_usage: { input_tokens: 50, output_tokens: 3 }
  } } };
  const r = await report([event, event]);
  assert.equal(r.total_input_tokens, 50); assert.equal(r.usage_records, null);
});

test('Повторы чтений и результаты без утечки содержимого и путей', async () => {
  const blocks = [
    { type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/private/secret.env' } },
    { type: 'tool_use', id: 'b', name: 'Read', input: { file_path: '/private/secret.env' } },
    { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'cat app/core/catalog.js' } },
    { type: 'tool_use', id: 'd', name: 'Bash', input: { command: 'cat app/core/catalog.js' } }
  ];
  const result = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: [
    { type: 'text', text: 'secret=1234' }, { type: 'image', source: { data: 'SECRET_IMAGE' } }
  ] }] } };
  const r = await report([claude('a', {}, blocks), claude('a', {}, blocks), result, result]);
  assert.equal(r.tool_calls, 4); assert.equal(r.text_result_chars, 11); assert.equal(r.image_blocks, 1);
  assert.equal(r.repeated_file_reads[0].count, 2); assert.equal(r.repeated_read_commands[0].count, 2);
  assert.doesNotMatch(JSON.stringify(r), /secret|SECRET_IMAGE|catalog\.js|private/);
});

test('Нулевой usage — отсутствующий замер, повреждённый хвост отмечен', async () => {
  const r = await report([claude('a', { input_tokens: 0, output_tokens: 0 })], '\n{"partial":');
  assert.equal(r.first_input_tokens, null); assert.equal(r.total_input_tokens, null);
  assert.equal(r.invalid_lines, 1);
});

test('Пустой/неизвестный формат отклоняется', async () => {
  await assert.rejects(() => report([{ type: 'unknown' }]), /unsupported_format/);
});

test('Codex: вызов и вывод инструмента учитываются один раз', async () => {
  const call = { type: 'response_item', payload: { type: 'function_call', call_id: 'a', name: 'exec_command',
    arguments: JSON.stringify({ cmd: 'head app/core/ui.js' }) } };
  const output = { type: 'response_item', payload: { type: 'function_call_output', call_id: 'a', output: 'hello' } };
  const r = await report([codex('r', 12), call, call, output]);
  assert.equal(r.tool_calls, 1); assert.equal(r.recognized_read_commands, 1); assert.equal(r.text_result_chars, 5);
});
