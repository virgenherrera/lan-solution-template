const remote = '/plugins/acme-remote/5e1f0c9a/widget.js';

import(remote).then(
  (mod) => {
    document.body.dataset.marker = mod.marker;
  },
  (err) => {
    document.body.dataset.error = String(err);
  },
);
