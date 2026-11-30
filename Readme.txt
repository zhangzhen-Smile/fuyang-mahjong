# 1) 安装 Node.js 20
sudo apt update
sudo apt install -y curl ca-certificates gnupg
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 2) 安装 PM2（进程守护）
sudo npm i -g pm2

# 3) 创建部署目录
sudo mkdir -p /opt/SmallGame
sudo chown -R $USER:$USER /opt/SmallGame

# 4) 安装依赖
cd /opt/SmallGame
npm install

# 5) 用 8888 端口启动
PORT=8888 pm2 start server.js --name mahjong

# 6) 设置开机自启
pm2 save
pm2 startup
# 按它输出的那条 sudo 命令再执行一次

放行 防火墙
sudo ufw allow 8888/tcp
sudo ufw reload

验证
pm2 status
pm2 logs mahjong --lines 50
curl -I http://127.0.0.1:8888