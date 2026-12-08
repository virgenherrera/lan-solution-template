process.on('message', (message: { kind?: string }) => {
  if (message.kind === 'ping') process.send?.({ kind: 'pong' });
  if (message.kind === 'shutdown') process.exit(0);
});
process.on('disconnect', () => process.exit(0));
process.send?.({ kind: 'ready' });
