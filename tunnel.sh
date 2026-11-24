#!/usr/bin/env bash
# 守护 serveo 隧道（固定子域名 fuyang-mahjong，用已注册的 SSH 身份密钥）
cd /workspace/SmallGame || exit 1
while true; do
  ssh -i /home/user/.ssh/serveo_ed25519 -o IdentitiesOnly=yes \
      -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes \
      -o ConnectTimeout=25 \
      -p 443 -o ProxyCommand='nc -X 5 -x 127.0.0.1:1080 %h %p' \
      -R fuyang-mahjong:80:localhost:8888 serveo.net > /tmp/serveo.log 2>&1
  echo "$(date -u +%H:%M:%S) tunnel down, reconnecting..." >> /tmp/tunnel_events.log
  sleep 3
done
