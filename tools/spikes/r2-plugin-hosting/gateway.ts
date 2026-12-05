// Service `gateway`: wraps the unedited r1 gateway bundle (gateway-r1.js). MODE=d adds the plugin control port in this process.
import { dirname, join } from 'node:path';
import { startControl, type Mode } from './plugin-host.js';

if (process.env['MODE'] === 'd') startControl('d' satisfies Mode);
await import(join(dirname(process.execPath), 'services', 'gateway-r1.js'));
