#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
serial="emulator-5554"
pointer="${TMPDIR:-/tmp}/p6-lan-devices.current"
cacerts="/apex/com.android.conscrypt/cacerts"

adb_() {
  adb -s "$serial" "$@"
}

wait_boot() {
  local i
  for i in $(seq 1 180); do
    if [ "$(adb_ shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then
      echo "boot completed after $i polls"
      return 0
    fi
    sleep 2
  done
  echo "boot did not complete" >&2
  return 1
}

wait_package() {
  local i
  for i in $(seq 1 90); do
    if adb_ shell service check package 2>/dev/null | tr -d '\r' | grep -q ': found'; then
      echo "package service found after $i polls"
      return 0
    fi
    sleep 2
  done
  echo "package service not found" >&2
  return 1
}

ca_path() {
  local root
  root="$(cat "$pointer")"
  printf '%s/base/certs/ca.crt' "$root"
}

cmd_boot() {
  wait_boot
  wait_package
}

cmd_versions() {
  echo "android release: $(adb_ shell getprop ro.build.version.release | tr -d '\r')"
  echo "android sdk: $(adb_ shell getprop ro.build.version.sdk | tr -d '\r')"
  echo "image fingerprint: $(adb_ shell getprop ro.build.fingerprint | tr -d '\r')"
  echo "chrome: $(adb_ shell dumpsys package com.android.chrome | tr -d '\r' | grep -m1 versionName)"
  echo "webview: $(adb_ shell dumpsys package com.google.android.webview | tr -d '\r' | grep -m1 versionName || true)"
}

cmd_push_ca() {
  local cert
  cert="$(ca_path)"
  adb_ push "$cert" /sdcard/Download/ca.crt
  adb_ shell ls -l /sdcard/Download/ca.crt | tr -d '\r'
}

cmd_trust_system() {
  local cert name
  cert="$(ca_path)"
  name="$(node "$here/cert-name.mjs" "$cert")"
  echo "android cert file name: $name"
  adb_ root
  adb_ wait-for-device
  echo "uid after root: $(adb_ shell id -u | tr -d '\r')"
  adb_ push "$cert" "/data/local/tmp/$name"
  adb_ shell "mkdir -p -m 700 /data/local/tmp/p6-cacerts-copy && cp $cacerts/* /data/local/tmp/p6-cacerts-copy/ && ls /data/local/tmp/p6-cacerts-copy | wc -l"
  adb_ shell "mount -t tmpfs tmpfs $cacerts && cp /data/local/tmp/p6-cacerts-copy/* $cacerts/ && cp /data/local/tmp/$name $cacerts/ && chown root:root $cacerts/* && chmod 644 $cacerts/* && chcon u:object_r:system_security_cacerts_file:s0 $cacerts $cacerts/* && ls $cacerts | wc -l && ls -Z $cacerts/$name"
  adb_ shell stop
  adb_ shell start
  wait_boot
  wait_package
  adb_ shell "ls -lZ $cacerts/$name"
}

cmd_stop() {
  adb -s "$serial" emu kill
}

[ "$#" -eq 1 ] || { echo "usage: android.sh boot|versions|push-ca|trust-system|stop" >&2; exit 2; }
case "$1" in
  boot) cmd_boot ;;
  versions) cmd_versions ;;
  push-ca) cmd_push_ca ;;
  trust-system) cmd_trust_system ;;
  stop) cmd_stop ;;
  *) echo "usage: android.sh boot|versions|push-ca|trust-system|stop" >&2; exit 2 ;;
esac
