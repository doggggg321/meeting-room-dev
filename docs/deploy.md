# 部署说明

生产环境使用 Render 免费 Web Service 部署，Build Command 留空，Start Command 为 node server.js，
监听端口取环境变量 PORT。仓库为公开仓库，Render 通过 Public Git Repository 直接拉取。