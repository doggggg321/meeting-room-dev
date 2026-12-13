const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'data.json');
const PORT = 3000;

function loadDB() {
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}
function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

// ---- 会话：内存中的 sid -> userId ----
const sessions = new Map();
function currentUser(req, db) {
  const m = /sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const uid = sessions.get(m[1]);
  return uid ? db.users.find(u => u.id === uid) : null;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const STATUS_STYLE = {
  '待审核': 'wait', '已通过': 'pass', '已驳回': 'reject',
  '已取消': 'cancel', '使用中': 'using', '已结束': 'done'
};

function layout(title, user, body) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>${title} - 会议室预约系统</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:"Microsoft YaHei",sans-serif;background:#f2f4f7;color:#1f2329}
header{background:#1e3a5f;color:#fff;padding:0 28px;height:56px;display:flex;align-items:center;justify-content:space-between}
header b{font-size:17px;letter-spacing:1px}
header span{font-size:13px;opacity:.85}
header a{color:#fff;text-decoration:none;font-size:13px;margin-left:14px}
main{max-width:1080px;margin:24px auto;padding:0 16px}
.card{background:#fff;border:1px solid #e3e6eb;border-radius:6px;padding:18px 20px;margin-bottom:18px}
h2{font-size:16px;margin:0 0 14px;padding-left:9px;border-left:3px solid #1e3a5f}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:9px 10px;border-bottom:1px solid #eceef1;text-align:left}
th{background:#f7f8fa;font-weight:600;color:#4b5563}
tr:hover td{background:#fafbfc}
.tag{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;white-space:nowrap}
.wait{background:#fff4e5;color:#b26a00}
.pass{background:#e7f5ea;color:#1f7a33}
.reject{background:#fdeaea;color:#b3261e}
.cancel{background:#eef0f3;color:#5f6b7a}
.using{background:#e6f0fd;color:#1a56b3}
.done{background:#eef0f3;color:#5f6b7a}
input,select{padding:7px 9px;border:1px solid #d0d5dd;border-radius:4px;font-size:13px;font-family:inherit}
button{background:#1e3a5f;color:#fff;border:0;border-radius:4px;padding:8px 16px;font-size:13px;cursor:pointer;white-space:nowrap}
button.ghost{background:#fff;color:#1e3a5f;border:1px solid #1e3a5f}
button.mini{padding:4px 10px;font-size:12px}
.row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}
.msg{padding:9px 14px;border-radius:4px;font-size:13px;margin-bottom:14px}
.msg.err{background:#fdeaea;color:#b3261e;border:1px solid #f5c6c2}
.msg.ok{background:#e7f5ea;color:#1f7a33;border:1px solid #bfe3c8}
.muted{color:#8a94a6;font-size:12px}
</style></head><body>
<header><b>会议室预约系统 MeetingRoom Reservation</b>
<span>${user ? esc(user.name) + '（' + esc(user.role) + '）' : ''}
${user ? '<a href="/rooms">会议室</a><a href="/my">我的预约</a>' + (user.role === '管理员' ? '<a href="/admin">审核管理</a>' : '') + '<a href="/logout">退出</a>' : ''}</span></header>
<main>${body}</main></body></html>`;
}

function pageLogin(err) {
  return layout('登录', null, `
<div class="card" style="max-width:380px;margin:60px auto">
  <h2>用户登录</h2>
  ${err ? `<div class="msg err">${err}</div>` : ''}
  <form method="post" action="/login">
    <p><input name="empNo" placeholder="工号" style="width:100%" value="2024214421"></p>
    <p><input name="password" type="password" placeholder="密码" style="width:100%" value="123456"></p>
    <p><button style="width:100%">登录</button></p>
  </form>
  <p class="muted">测试账号：员工 2024214421 / 123456；管理员 admin / 123456</p>
</div>`);
}

const server = http.createServer((req, res) => {
  const db = loadDB();
  const url = new URL(req.url, 'http://localhost');
  const user = currentUser(req, db);
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const form = new URLSearchParams(body);
    const send = (html, code = 200) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); };
    const redirect = (to, sid) => {
      const h = { Location: to };
      if (sid) h['Set-Cookie'] = `sid=${sid}; Path=/`;
      res.writeHead(302, h); res.end();
    };
    if (url.pathname === '/login' && req.method === 'POST') {
      const u = db.users.find(x => x.empNo === form.get('empNo') && x.password === form.get('password'));
      if (!u) return send(pageLogin('工号或密码错误，请重新输入'), 200);
      const sid = crypto.randomBytes(8).toString('hex');
      sessions.set(sid, u.id);
      return redirect(u.role === '管理员' ? '/admin' : '/rooms', sid);
    }
    if (url.pathname === '/logout') { return redirect('/login'); }

    if (!user) return send(pageLogin(null));

    redirect(user.role === '管理员' ? '/admin' : '/rooms');
  });
});

server.listen(PORT, () => console.log('会议室预约系统已启动：http://localhost:' + PORT));

