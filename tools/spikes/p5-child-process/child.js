const mode = process.argv[2] ?? 'ok';
console.log(`CHILD_MARKER mode=${mode}`);
if (mode === 'exit3') process.exit(3);
if (mode === 'sigkill') process.kill(process.pid, 'SIGKILL');
