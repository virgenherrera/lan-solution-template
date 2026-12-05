const REMOTE = '/plugins/acme-remote/5e1f0c9a/remoteEntry.js';
const SW_TIMEOUT_MS = 10000;

const record = {
  location: location.href,
  userAgent: navigator.userAgent,
  cspViolations: [],
  serviceWorker: { present: 'serviceWorker' in navigator, register: null },
  importError: null,
  marker: null,
};

document.addEventListener('securitypolicyviolation', (event) => {
  record.cspViolations.push({
    directive: event.violatedDirective,
    effectiveDirective: event.effectiveDirective,
    blockedURI: event.blockedURI,
    disposition: event.disposition,
  });
});

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout ${ms} ms`)), ms))]);

try {
  const container = await import(REMOTE);
  await container.init({});
  const factory = await container.get('./entry');
  record.marker = factory().marker;
} catch (error) {
  record.importError = String(error);
}

try {
  if (!('serviceWorker' in navigator)) throw new Error('navigator.serviceWorker is absent');
  const registration = await withTimeout(navigator.serviceWorker.register('/sw.js', { scope: '/' }), SW_TIMEOUT_MS);
  record.serviceWorker.register = { ok: true, scope: registration.scope };
} catch (error) {
  record.serviceWorker.register = { ok: false, error: String(error) };
}

await new Promise((done) => setTimeout(done, 500));

try {
  await fetch('/recorder', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(record),
  });
} catch (error) {
  document.body.setAttribute('data-send-error', String(error));
}
