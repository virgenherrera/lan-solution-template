// Publishes one server instance over DNS-SD. argv: name port
import { Bonjour } from 'bonjour-service';

const [name = 'lan-server', port = '4000'] = process.argv.slice(2);
const bonjour = new Bonjour();
bonjour.publish({
  name,
  type: 'lanst',
  protocol: 'tcp',
  port: Number(port),
  txt: { v: '1', id: name, api: '/api' },
});
console.log(`published ${name} on ${port}`);
const stop = (): void => {
  bonjour.unpublishAll(() => {
    bonjour.destroy();
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
