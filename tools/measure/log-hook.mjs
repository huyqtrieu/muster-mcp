import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { appendFixtureLine, fixturePath } from './fixture-paths.mjs';

const targetFields = new Map([
  ['Edit', 'file_path'],
  ['Write', 'file_path'],
  ['NotebookEdit', 'notebook_path'],
]);
const fixtureBashRedirect =
  /^[ \t]*[A-Za-z0-9_./-]+(?:[ \t]+(?:[A-Za-z0-9_./%+-]+|'[^'\r\n]*'))*[ \t]+>>?[ \t]+([A-Za-z0-9_./-]+)[ \t]*$/;

function logArgument() {
  const usage = 'Usage: node tools/measure/log-hook.mjs --log <fixture-destination> < event.json';
  try {
    const { values } = parseArgs({ options: { log: { type: 'string' } } });
    if (values.log) return values.log;
  } catch {
    // Keep errors to usage rather than echoing arguments.
  }
  throw new Error(usage);
}

function readEvent() {
  const stdin = readFileSync(0, 'utf8');
  try {
    return JSON.parse(stdin);
  } catch {
    throw new Error('Invalid JSON on stdin');
  }
}

function identifier(value, field) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)) {
    throw new Error(`Invalid fixture ${field} identifier`);
  }
  return value;
}

function targetIdentifier(value, field) {
  if (typeof value !== 'string' || value.length > 512 || value.split('/').some((part) => (
    part === '.' || part === '..' || !/^[A-Za-z0-9_.-]+$/.test(part)
  ))) {
    throw new Error(`Invalid fixture ${field} identifier`);
  }
  return value;
}

function bashWriteTarget(command) {
  const match = typeof command === 'string' && !/[\r\n]/.test(command)
    ? fixtureBashRedirect.exec(command) : null;
  if (!match) throw new Error('Expected a fixture Bash command with one literal write target');
  return match[1];
}

function metadata(input) {
  const event = input?.hook_event_name;
  if (event !== 'PreToolUse' && event !== 'PostToolUse' && event !== 'InstructionsLoaded') {
    throw new Error('Unsupported hook event');
  }
  const { tool_name, tool_input, agent_id } = input;
  const record = { event };
  if (agent_id !== undefined) record.agent_id = identifier(agent_id, 'agent_id');
  if (event === 'InstructionsLoaded') {
    record.file_path = targetIdentifier(input.file_path, 'rule file_path');
    record.load_reason = identifier(input.load_reason, 'load_reason');
    if (input.trigger_file_path !== undefined) {
      record.trigger_file_path = targetIdentifier(input.trigger_file_path, 'trigger_file_path');
    }
    return record;
  }
  record.tool_name = tool_name;
  if (tool_name === 'Agent' && event === 'PreToolUse') {
    if (typeof tool_input?.prompt !== 'string') throw new Error('Expected a fixture Agent prompt string');
    record.subagent_type = identifier(tool_input.subagent_type, 'subagent_type');
    record.prompt_chars = [...tool_input.prompt].length;
    return record;
  }
  const field = targetFields.get(tool_name);
  if (!field && tool_name !== 'Bash') throw new Error('Unsupported tool for hook event');
  const target = tool_name === 'Bash' ? bashWriteTarget(tool_input?.command) : tool_input?.[field];
  record.target = targetIdentifier(target, field ?? 'Bash write target');
  if (event === 'PostToolUse' && Object.hasOwn(input, 'tool_response')) {
    const response = input.tool_response;
    record.output_bytes = Buffer.byteLength(typeof response === 'string' ? response : JSON.stringify(response));
  }
  return record;
}

try {
  const log = fixturePath(logArgument());
  appendFixtureLine(log, JSON.stringify(metadata(readEvent())));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
