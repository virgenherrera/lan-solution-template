import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';

const port = 4411;
const token = 'tok-m2';
const serverPath = new URL('./server.ts', import.meta.url).pathname;
const child = Bun.spawn(['bun', serverPath, String(port), token], {
  stdout: 'inherit',
  stderr: 'inherit',
});
const url = new URL(`http://127.0.0.1:${port}/mcp`);
for (let i = 0; i < 50; i += 1) {
  try {
    await fetch(url);
    break;
  } catch {
    await Bun.sleep(200);
  }
}
let fail = 0;
const check = (id: string, want: unknown, got: unknown): void => {
  const ok = String(want) === String(got);
  if (!ok) fail += 1;
  console.log(`M2 ${id} want=${want} got=${got} ${ok ? 'PASS' : 'FAIL'}`);
};
const noAuth = await fetch(url, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  },
  body: '{}',
});
check('M2.1 no token is refused', 401, noAuth.status);

const client = new Client({ name: 'probe', version: '0.0.0' });
await client.connect(
  new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }),
);
const tools = await client.listTools();
check('M2.2 tool is listed', 'add', tools.tools.map((t) => t.name).join(','));
const res = (await client.callTool({
  name: 'add',
  arguments: { a: 2, b: 40 },
})) as { content: { text: string }[] };
check('M2.3 tool call returns 42', '42', res.content[0]?.text);
const bad = (await client
  .callTool({ name: 'add', arguments: { a: 'x', b: 1 } })
  .catch((e: unknown) => ({ isError: true, e }))) as { isError?: boolean };
check(
  'M2.4 invalid arguments are rejected',
  'true',
  String(bad.isError === true),
);
await client.close();
child.kill('SIGTERM');
console.log(`M2 RESULT ${fail === 0 ? 'PASS' : 'FAIL'} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
