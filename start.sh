#!/usr/bin/env bash
# 阜阳麻将：一键启动（本地 8888 + serveo 公网隧道）
# 用法：bash /workspace/SmallGame/start.sh
set -u
cd /workspace/SmallGame

# 1) 停掉旧的 node / 旧隧道
pkill -f 'node server.js' >/dev/null 2>&1 || true
pkill -f 'serveo.net' >/dev/null 2>&1 || true
sleep 1

# 2) 起游戏服务
PORT=8888 setsid nohup node server.js > /tmp/smallgame.log 2>&1 < /dev/null &
sleep 2
curl -s -o /dev/null -w 'local http: %{http_code}\n' http://127.0.0.1:8888/ || true

# 3) 起公网隧道（box 出网只能走 127.0.0.1:1080 的 SOCKS5 代理，端口限 22/2222/8443/443，所以走 serveo 的 443）
setsid nohup ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes \
  -p 443 -o ProxyCommand='nc -X 5 -x 127.0.0.1:1080 %h %p' \
  -R 80:localhost:8888 serveo.net > /tmp/serveo.log 2>&1 < /dev/null &

# 4) 等隧道地址出现并打印
for i in $(seq 1 15); do
  sleep 2
  URL=$(sed -r 's/\x1b\[[0-9;]*[a-zA-Z]//g' /tmp/serveo.log | grep -aoE 'https://[a-z0-9-]+\.serveousercontent\.com' | head -1)
  [ -n "$URL" ] && break
done

if [ -n "${URL:-}" ]; then
  echo "$URL" > /tmp/public_url.txt
  echo "公网地址: $URL"
else
  echo "隧道没起来，看 /tmp/serveo.log"
fi
