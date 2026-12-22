import readline from 'node:readline';
import { callHeadlessRpc } from './headless';
import {
  callLiveBridgeRpc,
  checkLiveBridgeHealth,
  readBridgeDiscovery,
} from './liveClient';
import { handleJsonRpcRequest, type JsonRpcRequest, type RpcExecutor } from './protocol';

const forceHeadless =
  process.argv.includes('--headless') || process.env.TIMLINE_MCP_HEADLESS === '1';

const execRpc: RpcExecutor = async (method, params = {}) => {
  if (!forceHeadless) {
    const discovery = readBridgeDiscovery();
    if (discovery && (await checkLiveBridgeHealth(discovery))) {
      return callLiveBridgeRpc(discovery, method, params);
    }
  }
  return callHeadlessRpc(method, params);
};

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

let chain: Promise<void> = Promise.resolve();

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  chain = chain.then(async () => {
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        })}\n`
      );
      return;
    }
    const response = await handleJsonRpcRequest(parsed, execRpc);
    if (response) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  });
});

rl.on('close', () => {
  void chain.finally(() => process.exit(0));
});

process.stderr.write(
  `[timline-mcp] Ready (${forceHeadless ? 'headless' : 'auto: live/headless'})\n`
);
