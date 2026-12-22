import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callHeadlessRpc } from '../mcp/src/headless';
import { handleJsonRpcRequest } from '../mcp/src/protocol';

describe('MCP server (pure-Node headless JSON-RPC)', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'timline-mcp-test-'));
  });

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('handles initialize, ping and tools/list without report_plan', async () => {
    const init = await handleJsonRpcRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      callHeadlessRpc
    );
    expect((init?.result as { serverInfo: { name: string } }).serverInfo.name).toBe('timline-mcp');

    const ping = await handleJsonRpcRequest(
      { jsonrpc: '2.0', id: 2, method: 'ping' },
      callHeadlessRpc
    );
    expect(ping?.result).toEqual({});

    const list = await handleJsonRpcRequest(
      { jsonrpc: '2.0', id: 3, method: 'tools/list' },
      callHeadlessRpc
    );
    const names = ((list?.result as { tools: Array<{ name: string }> }).tools ?? []).map(
      (t) => t.name
    );
    expect(names).toContain('timline_status');
    expect(names).toContain('timline_get_document');
    expect(names).toContain('timline_add_clip');
    expect(names).toContain('timline_split_clip');
    expect(names).toContain('timline_get_project_info');
    expect(names).not.toContain('report_plan');
    expect(names).not.toContain('timline_report_plan');
  });

  it('runs new_document -> batch ($ref) -> single Undo -> save/open .timline', async () => {
    await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'timline_new_document', arguments: { name: 'MCP Edit' } },
      },
      callHeadlessRpc
    );

    const beforeStatusRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 10.5,
        method: 'tools/call',
        params: { name: 'timline_status', arguments: {} },
      },
      callHeadlessRpc
    );
    const beforeCount = JSON.parse(
      (beforeStatusRes?.result as { content: Array<{ text: string }> }).content[0].text
    ).clipCount as number;

    const batchRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'timline_batch',
          arguments: {
            steps: [
              {
                tool: 'add_clip',
                args: { name: 'First Title', kind: 'title', startSec: 0, durationSec: 6, text: 'Intro' },
              },
              {
                tool: 'split_clip',
                args: { id: '$prev.id', timeSec: 3 },
              },
            ],
          },
        },
      },
      callHeadlessRpc
    );
    const batchText = (batchRes?.result as { content: Array<{ text: string }> }).content[0].text;
    const batchJson = JSON.parse(batchText);
    expect(batchJson.stepsExecuted).toBe(2);
    expect(batchJson.results[1].right.startSec).toBe(3);

    const filePath = path.join(tmpDir, 'sample.timline');
    const saveRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'timline_save_file', arguments: { path: filePath } },
      },
      callHeadlessRpc
    );
    expect((saveRes?.result as { isError?: boolean }).isError).toBeUndefined();

    // Отклоняем неподдерживаемое расширение .txt
    const badRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'timline_open_file', arguments: { path: path.join(tmpDir, 'bad.txt') } },
      },
      callHeadlessRpc
    );
    expect((badRes?.result as { isError?: boolean }).isError).toBe(true);

    // 1 Undo откатывает весь batch
    const undoRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: { name: 'timline_undo', arguments: { steps: 1 } },
      },
      callHeadlessRpc
    );
    const undoJson = JSON.parse(
      (undoRes?.result as { content: Array<{ text: string }> }).content[0].text
    );
    expect(undoJson.clipCount).toBe(beforeCount);

    // Открываем обратно сохранённый .timline
    await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'timline_open_file', arguments: { path: filePath } },
      },
      callHeadlessRpc
    );
    const statusRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 16,
        method: 'tools/call',
        params: { name: 'timline_status', arguments: {} },
      },
      callHeadlessRpc
    );
    const statusJson = JSON.parse(
      (statusRes?.result as { content: Array<{ text: string }> }).content[0].text
    );
    expect(statusJson.documentName).toBe('MCP Edit');
    expect(statusJson.clipCount).toBe(beforeCount + 2);
  });

  it('serves resources/read for timline://document and timline://tools', async () => {
    const docRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 20,
        method: 'resources/read',
        params: { uri: 'timline://document' },
      },
      callHeadlessRpc
    );
    expect((docRes?.result as { contents: Array<{ mimeType: string }> }).contents[0].mimeType).toBe(
      'application/json'
    );

    const toolsRes = await handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 21,
        method: 'resources/read',
        params: { uri: 'timline://tools' },
      },
      callHeadlessRpc
    );
    const parsed = JSON.parse(
      (toolsRes?.result as { contents: Array<{ text: string }> }).contents[0].text
    );
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThanOrEqual(16);
  });
});
