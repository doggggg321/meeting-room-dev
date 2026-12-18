const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = process.env.DB_FILE || (process.env.VERCEL ? '/tmp/data.json' : path.join(__dirname, 'data.json'));
const PORT = process.env.PORT || 3000;

function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    const seed = path.join(__dirname, 'data.json');
    if (fs.existsSync(seed) && seed !== DB_FILE) fs.copyFileSync(seed, DB_FILE);
  }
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

// ---- 核心业务：同一会议室时间段重叠校验 ----
function hasConflict(db, roomId, start, end, ignoreId) {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  return db.reservations.some(r =>
    r.roomId === roomId &&
    r.id !== ignoreId &&
    ['待审核', '已通过', '使用中'].includes(r.status) &&
    s < new Date(r.endTime).getTime() &&
    e > new Date(r.startTime).getTime()
  );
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

function pageRooms(db, user, msg) {
  const rows = db.rooms.map(r => {
    const eq = db.equipments.filter(e => e.roomId === r.id).map(e => e.name).join('、') || '无';
    return `<tr><td>${esc(r.id)}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.location)}</td>
<td>${r.capacity} 人</td><td>${esc(eq)}</td>
<td><span class="tag ${r.status === '可用' ? 'pass' : 'cancel'}">${esc(r.status)}</span></td>
<td>
<form method="post" action="/reserve" style="display:flex;gap:6px;align-items:center">
  <input type="hidden" name="roomId" value="${r.id}">
  <input type="datetime-local" name="startTime" value="2026-12-20T09:00" style="width:170px">
  <input type="datetime-local" name="endTime" value="2026-12-20T10:30" style="width:170px">
  <input name="purpose" placeholder="用途" value="项目周会" style="width:100px">
  <button class="mini">预约</button>
</form></td></tr>`;
  }).join('');
  return layout('会议室列表', user, `
${msg || ''}
<div class="card">
  <h2>会议室查询</h2>
  <form class="row" method="get" action="/rooms" style="margin-bottom:14px">
    <input name="kw" placeholder="名称/位置关键词" value="">
    <select name="cap"><option value="">容量不限</option><option value="10">10 人以上</option><option value="20">20 人以上</option></select>
    <button>查询</button>
    <span class="muted">共 ${db.rooms.length} 间会议室，当前空闲 ${db.rooms.filter(r => r.status === '可用').length} 间</span>
  </form>
  <table><thead><tr><th>编号</th><th>名称</th><th>位置</th><th>容量</th><th>设备</th><th>状态</th><th>发起预约</th></tr></thead>
  <tbody>${rows}</tbody></table>
</div>`);
}

function pageMy(db, user, msg) {
  const list = db.reservations.filter(r => r.userId === user.id)
    .sort((a, b) => a.startTime < b.startTime ? 1 : -1);
  const rows = list.map(r => {
    const room = db.rooms.find(x => x.id === r.roomId) || {};
    return `<tr><td>${esc(r.id)}</td><td>${esc(room.name || r.roomId)}</td>
<td>${esc(r.startTime.replace('T', ' '))}</td><td>${esc(r.endTime.replace('T', ' '))}</td>
<td>${esc(r.purpose)}</td><td><span class="tag ${STATUS_STYLE[r.status] || 'cancel'}">${esc(r.status)}</span></td>
<td>${['待审核', '已通过'].includes(r.status)
      ? `<form method="post" action="/cancel"><input type="hidden" name="id" value="${r.id}"><button class="mini ghost">取消</button></form>` : '—'}</td></tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">暂无预约记录</td></tr>';
  return layout('我的预约', user, `
${msg || ''}
<div class="card"><h2>我的预约</h2>
<table><thead><tr><th>单号</th><th>会议室</th><th>开始时间</th><th>结束时间</th><th>用途</th><th>状态</th><th>操作</th></tr></thead>
<tbody>${rows}</tbody></table></div>`);
}

function pageAdmin(db, user, msg) {
  const rows = db.reservations.filter(r => r.status === '待审核').map(r => {
    const room = db.rooms.find(x => x.id === r.roomId) || {};
    const u = db.users.find(x => x.id === r.userId) || {};
    return `<tr><td>${esc(r.id)}</td><td>${esc(u.name)}</td><td>${esc(room.name)}</td>
<td>${esc(r.startTime.replace('T', ' '))}</td><td>${esc(r.endTime.replace('T', ' '))}</td><td>${esc(r.purpose)}</td>
<td><form method="post" action="/audit" style="display:flex;gap:6px">
<input type="hidden" name="id" value="${r.id}">
<button class="mini" name="act" value="pass">通过</button>
<button class="mini ghost" name="act" value="reject">驳回</button></form></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">没有待审核的申请</td></tr>';
  const stat = db.rooms.map(r => {
    const n = db.reservations.filter(x => x.roomId === r.id && x.status !== '已取消' && x.status !== '已驳回').length;
    return `<tr><td>${esc(r.name)}</td><td>${n}</td><td>${Math.round(n / Math.max(1, db.reservations.length) * 100)}%</td></tr>`;
  }).join('');
  return layout('审核管理', user, `
${msg || ''}
<div class="card"><h2>待审核申请</h2>
<table><thead><tr><th>单号</th><th>申请人</th><th>会议室</th><th>开始</th><th>结束</th><th>用途</th><th>操作</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<div class="card"><h2>会议室使用统计</h2>
<table><thead><tr><th>会议室</th><th>预约次数</th><th>占比</th></tr></thead><tbody>${stat}</tbody></table></div>`);
}

function handler(req, res) {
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

    if (url.pathname === '/rooms') {
      return send(pageRooms({ rooms: db.rooms, equipments: db.equipments }, user, null));
    }
    if (url.pathname === '/reserve' && req.method === 'POST') {
      const { roomId, startTime, endTime, purpose } = Object.fromEntries(form);
      if (!startTime || !endTime || new Date(endTime) <= new Date(startTime)) {
        return send(pageRooms({ rooms: db.rooms, equipments: db.equipments }, user,
          '<div class="msg err">预约失败：结束时间必须晚于开始时间</div>'));
      }
      if (hasConflict(db, roomId, startTime, endTime)) {
        return send(pageRooms({ rooms: db.rooms, equipments: db.equipments }, user,
          '<div class="msg err">预约失败：该时间段已被占用，请调整时间或更换会议室</div>'));
      }
      db.reservations.push({
        id: 'R' + String(db.reservations.length + 1).padStart(4, '0'),
        roomId, userId: user.id, startTime, endTime,
        purpose: purpose || '未填写', status: '待审核', createdAt: new Date().toISOString()
      });
      saveDB(db);
      return send(pageRooms({ rooms: db.rooms, equipments: db.equipments }, user,
        '<div class="msg ok">预约申请已提交，等待管理员审核</div>'));
    }
    if (url.pathname === '/my') return send(pageMy(db, user, null));
    if (url.pathname === '/cancel' && req.method === 'POST') {
      const r = db.reservations.find(x => x.id === form.get('id') && x.userId === user.id);
      if (r) { r.status = '已取消'; saveDB(db); }
      return send(pageMy(db, user, '<div class="msg ok">预约已取消</div>'));
    }
    if (url.pathname === '/admin') {
      if (user.role !== '管理员') return send(pageMy(db, user, '<div class="msg err">无权访问</div>'));
      return send(pageAdmin(db, user, null));
    }
    if (url.pathname === '/audit' && req.method === 'POST') {
      const r = db.reservations.find(x => x.id === form.get('id'));
      if (r) { r.status = form.get('act') === 'pass' ? '已通过' : '已驳回'; saveDB(db); }
      return send(pageAdmin(db, user, '<div class="msg ok">审核结果已保存</div>'));
    }
    redirect(user.role === '管理员' ? '/admin' : '/rooms');
  });
}

if (require.main === module) {
  http.createServer(handler).listen(PORT, () => console.log('会议室预约系统已启动：http://localhost:' + PORT));
}

module.exports = handler;

