const http = require('http');
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'data.json');
const PORT = process.env.PORT || 3000;

function loadDB() {
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}
function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

// 服务骨架：目前仅提供占位页，业务页面在后续提交中补全
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><meta charset="utf-8"><h1>会议室预约系统</h1><p>服务已启动，页面开发中。</p>');
});

server.listen(PORT, () => console.log('会议室预约系统已启动：http://localhost:' + PORT));
