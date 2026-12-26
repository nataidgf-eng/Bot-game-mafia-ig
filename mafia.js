// Game Mafia web. Jalankan: node mafia.js  lalu buka http://localhost:3000
const http = require('http');
const crypto = require('crypto');

const rooms = new Map();
const MIN = 4, MAX = 20;
const acak = a => a[crypto.randomInt(a.length)];
const kocok = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const CERITA = {
  malam: ['Lampu desa padam satu per satu...', 'Kabut turun. Ada langkah kaki di gang sempit...', 'Anjing melolong. Mafia mulai bergerak...'],
  mati: ['{n} ditemukan tak bernyawa di dekat sumur.', 'Kursi {n} di warung kopi kosong pagi ini.', 'Warga menemukan topi {n} di sawah. Ia telah tiada.'],
  selamat: ['Pagi yang tenang. Dokter datang tepat waktu!', 'Ada jeritan semalam, tapi semua selamat.'],
  gantung: ['Warga sepakat: {n} diusir dari desa. Perannya: {r}.', 'Suara terbanyak jatuh pada {n}. Ternyata ia {r}.'],
  seri: ['Warga berdebat sampai senja dan tidak ada yang diusir.'],
};
const cerita = (k, d = {}) => acak(CERITA[k]).replace('{n}', d.n).replace('{r}', d.r);

const hidup = r => r.players.filter(p => p.alive);
const perlu = r => hidup(r).filter(p => r.phase === 'siang' || p.role !== 'Warga');

function mulai(r) {
  const n = r.players.length;
  const peran = Array(Math.max(1, Math.floor(n / 4))).fill('Mafia');
  peran.push('Dokter', 'Detektif');
  while (peran.length < n) peran.push('Warga');
  kocok(peran);
  r.players.forEach((p, i) => Object.assign(p, { role: peran[i], alive: true, notes: [] }));
  r.log = []; r.winner = null; r.day = 0;
  malam(r);
}
function malam(r) { r.phase = 'malam'; r.day++; r.choice = {}; r.log.push(`Malam ${r.day}: ` + cerita('malam')); }

function cekMenang(r) {
  const m = hidup(r).filter(p => p.role === 'Mafia').length;
  if (m === 0) r.winner = 'Warga';
  else if (m >= hidup(r).length - m) r.winner = 'Mafia';
  if (r.winner) { r.phase = 'selesai'; r.log.push(`Permainan selesai. Tim ${r.winner} menang!`); }
  return !!r.winner;
}

// Target dengan suara terbanyak; null jika tidak ada suara
function terbanyak(ids, seriAcak) {
  const h = {};
  ids.filter(Boolean).forEach(id => h[id] = (h[id] || 0) + 1);
  const max = Math.max(0, ...Object.values(h));
  const top = Object.keys(h).filter(id => h[id] === max);
  if (!top.length || (top.length > 1 && !seriAcak)) return null;
  return acak(top);
}

function lanjut(r) {
  const cari = id => r.players.find(p => p.id === id);
  if (r.phase === 'malam') {
    const pilih = role => hidup(r).filter(p => p.role === role).map(p => r.choice[p.id]);
    const korban = terbanyak(pilih('Mafia'), true);
    const lindung = pilih('Dokter')[0];
    hidup(r).filter(p => p.role === 'Detektif' && r.choice[p.id]).forEach(d => {
      const t = cari(r.choice[d.id]);
      d.notes.push(`${t.name} ${t.role === 'Mafia' ? 'ADALAH' : 'bukan'} Mafia.`);
    });
    if (korban && korban !== lindung) { cari(korban).alive = false; r.log.push(cerita('mati', { n: cari(korban).name })); }
    else r.log.push(cerita('selamat'));
    if (!cekMenang(r)) { r.phase = 'siang'; r.choice = {}; r.log.push('Diskusikan di grup, lalu vote.'); }
  } else if (r.phase === 'siang') {
    const id = terbanyak(hidup(r).map(p => r.choice[p.id]), false);
    if (id) { const t = cari(id); t.alive = false; r.log.push(cerita('gantung', { n: t.name, r: t.role })); }
    else r.log.push(cerita('seri'));
    if (!cekMenang(r)) malam(r);
  }
}

// Hanya mengirim informasi yang boleh dilihat pemain ini
function lihat(r, me) {
  const mafia = me.role === 'Mafia';
  return {
    code: r.code, phase: r.phase, day: r.day, log: r.log.slice(-12), winner: r.winner,
    me: { id: me.id, name: me.name, role: me.role, alive: me.alive, notes: me.notes, choice: r.choice[me.id], host: r.players[0] === me },
    players: r.players.map(p => ({
      id: p.id, name: p.name, alive: p.alive,
      role: r.phase === 'selesai' || (mafia && p.role === 'Mafia') ? p.role : null,
    })),
  };
}

function aksi(b) {
  if (b.a === 'buat' || b.a === 'gabung') {
    const name = String(b.name || '').trim().slice(0, 20);
    if (!name) throw 'Isi nama dulu.';
    let r;
    if (b.a === 'buat') {
      if (rooms.size >= 500) throw 'Server penuh.';
      let code; do code = crypto.randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
      r = { code, players: [], phase: 'lobby', log: [], choice: {}, day: 0 };
      rooms.set(code, r);
    } else {
      r = rooms.get(String(b.code || '').trim().toUpperCase());
      if (!r) throw 'Room tidak ditemukan.';
      if (r.phase !== 'lobby') throw 'Permainan sudah dimulai.';
      if (r.players.length >= MAX) throw 'Room penuh.';
      if (r.players.some(p => p.name.toLowerCase() === name.toLowerCase())) throw 'Nama sudah dipakai.';
    }
    const p = { id: crypto.randomUUID(), token: crypto.randomUUID(), name, alive: true, notes: [] };
    r.players.push(p); r.used = Date.now();
    return { code: r.code, token: p.token };
  }
  const r = rooms.get(String(b.code));
  const me = r && r.players.find(p => p.token === b.token);
  if (!me) throw 'Sesi berakhir.';
  r.used = Date.now();
  const host = r.players[0] === me;
  if (b.a === 'mulai') {
    if (!host || !['lobby', 'selesai'].includes(r.phase)) throw 'Hanya host yang bisa memulai.';
    if (r.players.length < MIN) throw `Minimal ${MIN} pemain.`;
    mulai(r);
  } else if (b.a === 'pilih') {
    const t = r.players.find(p => p.id === b.target);
    if (!['malam', 'siang'].includes(r.phase) || !me.alive || !t || !t.alive || !perlu(r).includes(me)) throw 'Tidak bisa memilih.';
    if (t === me && !(r.phase === 'malam' && me.role === 'Dokter')) throw 'Tidak bisa memilih diri sendiri.';
    if (r.phase === 'malam' && me.role === 'Mafia' && t.role === 'Mafia') throw 'Itu rekan Anda.';
    r.choice[me.id] = t.id;
    if (perlu(r).every(p => r.choice[p.id])) lanjut(r);
  } else if (b.a === 'paksa') {
    if (!host) throw 'Hanya host.';
    if (b.phase === r.phase && b.day === r.day) lanjut(r);
  } else if (b.a !== 'status') throw 'Perintah tidak dikenal.';
  return lihat(r, me);
}

const HTML = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mafia</title><style>
body{font-family:system-ui;background:#14121c;color:#eee;max-width:460px;margin:auto;padding:16px}
button,input{font:inherit;width:100%;box-sizing:border-box;padding:12px;margin:5px 0;border-radius:10px;border:0}
button{background:#c0392b;color:#fff}button.p{background:#2c2940;text-align:left}button.on{background:#8e44ad}
.k{background:#211e2e;padding:12px;border-radius:10px;margin:10px 0}</style><div id="app"></div><script>
const app=document.getElementById('app');let s=null,last='';
try{s=JSON.parse(localStorage.getItem('mafia'))}catch(e){}
function simpan(){try{localStorage.setItem('mafia',JSON.stringify(s))}catch(e){}}
function el(t,x,c){const e=document.createElement(t);if(x)e.textContent=x;if(c)e.className=c;app.append(e);return e}
function tombol(x,f,c){el('button',x,c).onclick=f}
async function api(b){const r=await fetch('/api',{method:'POST',body:JSON.stringify(b)});const j=await r.json();if(j.error)throw j.error;return j}
function awal(){last='';app.innerHTML='';el('h1','🕵️ Mafia');const n=el('input');n.placeholder='Nama Anda';n.maxLength=20;
const k=el('input');k.placeholder='Kode room (untuk gabung)';k.value=new URLSearchParams(location.search).get('room')||'';
const masuk=a=>async()=>{try{s=await api({a,name:n.value,code:k.value});simpan();muat()}catch(e){alert(e)}};
tombol('Gabung',masuk('gabung'));tombol('Buat room baru',masuk('buat'),'p')}
async function kirim(a,x){try{gambar(await api({...s,a,...x}))}catch(e){alert(e)}}
async function muat(){if(!s)return;try{gambar(await api({...s,a:'status'}))}catch(e){if(e==='Sesi berakhir.'){s=null;simpan();awal()}}}
function gambar(g){const j=JSON.stringify(g);if(j===last)return;last=j;app.innerHTML='';const me=g.me;
el('h2','Room '+g.code);
if(g.phase==='lobby'){el('div','Menunggu pemain ('+g.players.length+'). Minimal 4.','k');
tombol('Salin link undangan',()=>navigator.clipboard?navigator.clipboard.writeText(location.origin+'/?room='+g.code):prompt('Link',location.origin+'/?room='+g.code),'p')}
else el('div','Peran Anda: '+me.role+(me.alive?'':' (sudah gugur)'),'k');
g.log.forEach(t=>el('div',t));me.notes.forEach(t=>el('div','🔎 '+t,'k'));
const bisa=me.alive&&(g.phase==='siang'||(g.phase==='malam'&&me.role!=='Warga'));
if(bisa)el('h3',g.phase==='siang'?'Vote siapa yang diusir:':{Mafia:'Pilih korban:',Dokter:'Lindungi siapa?',Detektif:'Selidiki siapa?'}[me.role]);
else el('h3','Pemain');
g.players.forEach(p=>{const x=(p.alive?'':'💀 ')+p.name+(p.role?' ('+p.role+')':'');
const boleh=bisa&&p.alive&&(p.id!==me.id||(g.phase==='malam'&&me.role==='Dokter'))&&!(g.phase==='malam'&&me.role==='Mafia'&&p.role==='Mafia');
if(boleh)tombol(x,()=>kirim('pilih',{target:p.id}),me.choice===p.id?'p on':'p');else el('div',x,'k')});
if(me.host){if(g.phase==='lobby')tombol('Mulai permainan',()=>kirim('mulai'));
else if(g.phase==='selesai')tombol('Main lagi',()=>kirim('mulai'));
else tombol('Lewati waktu (host)',()=>kirim('paksa',{phase:g.phase,day:g.day}),'p')}
if(g.phase==='selesai')tombol('Keluar',()=>{s=null;simpan();awal()},'p')}
s?muat():awal();setInterval(muat,1500);
</script></html>`;

const server = http.createServer((req, res) => {
  const kirim = (status, type, body) => { res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' }); res.end(body); };
  if (req.method === 'POST' && req.url === '/api') {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 2000) req.destroy(); });
    req.on('end', () => {
      try { kirim(200, 'application/json', JSON.stringify(aksi(JSON.parse(data)))); }
      catch (e) { kirim(400, 'application/json', JSON.stringify({ error: typeof e === 'string' ? e : 'Permintaan salah.' })); }
    });
  } else kirim(200, 'text/html', HTML);
});

setInterval(() => rooms.forEach((r, k) => { if (Date.now() - r.used > 6 * 3600e3) rooms.delete(k); }), 600e3).unref();
if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log('Mafia jalan di port ' + (process.env.PORT || 3000)));
module.exports = { server };
