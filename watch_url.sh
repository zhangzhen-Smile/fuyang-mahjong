#!/usr/bin/env bash
while true; do
  U=$(sed -r 's/\x1b\[[0-9;]*[a-zA-Z]//g' /tmp/serveo.log 2>/dev/null | grep -a 'Forwarding HTTP traffic from' | grep -aoE 'https://[a-z0-9.-]+' | tail -1)
  [ -n "$U" ] && echo "$U" > /workspace/SmallGame/public_url.txt
  sleep 5
done
