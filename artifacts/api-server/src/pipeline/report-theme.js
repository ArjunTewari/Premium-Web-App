"use strict";
// Shared stylesheet for Client View and scoped exports.
module.exports = (ORGS, topicCols) => `:root{--ink:#0a0e17;--surface:#111520;--surface2:#181e2e;--surface3:#1e2638;--border:#252d40;--border2:#6b7e9a;--text:#d8e4f0;--muted:#5e7494;--muted2:#8fa3b8;--amber:#c9922a;--amber-dim:rgba(201,146,42,.12);--amber-glow:rgba(201,146,42,.06);--good:#4caf74;--warn:#d4a017;--bad:#e05c5c}
:root[data-theme="light"]{--ink:#f1f5f9;--surface:#ffffff;--surface2:#ffffff;--surface3:#f8fafc;--border:#e2e8f0;--border2:#cbd5e1;--text:#0f172a;--muted:#64748b;--muted2:#475569;--amber:#b07020;--amber-dim:rgba(176,112,32,.12);--amber-glow:rgba(176,112,32,.06);--good:#2d8a52;--warn:#a8710b;--bad:#dc2626}
*{box-sizing:border-box;margin:0;padding:0}html{scroll-behavior:smooth}
body{font-family:'Inter',sans-serif;background:var(--ink);color:var(--text);line-height:1.65;font-size:19px;transition:background .2s ease,color .2s ease}
.shell{display:flex;min-height:100vh}
.sidenav{width:220px;flex-shrink:0;position:sticky;top:0;height:100vh;overflow-y:auto;background:var(--surface);border-right:1px solid var(--border);padding:28px 0;display:flex;flex-direction:column}
.sidenav-logo{padding:0 20px 24px;border-bottom:1px solid var(--border);margin-bottom:16px}
.sidenav-logo-link{display:block;text-decoration:none;color:inherit;cursor:pointer;transition:background .15s}
.sidenav-logo-link:hover .sidenav-logo{background:var(--surface2)}
.sidenav-logo-name{font-size:16px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--amber)}
.sidenav-logo-sub{font-size:15px;color:var(--muted);margin-top:2px;font-family:monospace}
.badge-type{display:inline-block;font-family:monospace;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted2);background:var(--surface3);border:1px solid var(--border2);border-radius:3px;padding:2px 8px;margin-bottom:10px}
.badge-type.client{color:#3d8ef0;background:rgba(61,142,240,.12);border-color:rgba(61,142,240,.3)}
.badge-type .bt-type,.badge-type .bt-meta{display:block}
.badge-type .bt-sep{display:none}
.org-count-badge{font-family:monospace;font-size:14px;color:var(--muted2);background:var(--surface3);border:1px solid var(--border2);border-radius:5px;padding:6px 13px;line-height:1.4;white-space:nowrap}
.nav-lbl{font-size:14px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--muted);padding:12px 20px 6px}
.nav-a{display:block;padding:7px 20px;font-size:17px;color:var(--muted2);text-decoration:none;border-left:2px solid transparent}
.nav-a:hover{color:var(--text);background:var(--surface2)}.nav-a.active{color:var(--amber);border-left-color:var(--amber);background:var(--amber-glow)}
.sidenav-footer{margin-top:auto;padding:16px 20px 0;border-top:1px solid var(--border);font-family:monospace;font-size:15px;color:var(--muted);line-height:1.8}
.main{flex:1;min-width:0;padding:0 48px 80px}
.rh{padding:52px 0 44px;border-bottom:1px solid var(--border);margin-bottom:48px}
.ey{font-family:monospace;font-size:16px;color:var(--amber);letter-spacing:.12em;text-transform:uppercase;margin-bottom:14px}
.rt{font-family:'DM Serif Display',serif;font-size:47px;line-height:1.15;margin-bottom:10px;font-weight:400}
.rti{color:var(--amber);font-style:italic}
.rm{font-size:18px;color:var(--muted2);margin-bottom:28px;font-family:monospace}
.chips{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.chip{display:inline-flex;align-items:center;gap:7px;padding:5px 12px;border-radius:4px;font-size:17px;font-weight:600}
.dn{background:var(--amber-glow);border:1px solid rgba(201,146,42,.2);border-radius:6px;padding:11px 16px;font-size:17px;color:var(--muted2);font-family:monospace}
.dn strong{color:var(--amber)}
.sec{margin-bottom:56px;scroll-margin-top:24px}
.sh{margin-bottom:24px}
.se{font-family:monospace;font-size:15px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
.st{font-family:'DM Serif Display',serif;font-size:33px;font-weight:400;color:var(--text);line-height:1.2}
.sd{margin-top:8px;font-size:18px;color:var(--muted2);max-width:680px}
.sdiv{width:40px;height:2px;background:var(--amber);margin:14px 0 0}
.mg{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.mc{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:16px}
.ml{font-family:monospace;font-size:15px;font-weight:500;letter-spacing:.12em;text-transform:uppercase;color:var(--amber);margin-bottom:6px}
.mt{font-size:17px;color:var(--muted2);line-height:1.6}
.sb-scope{background:var(--amber-glow);border:1px solid rgba(201,146,42,.18);border-radius:8px;padding:14px 18px;font-size:17px;color:var(--muted2);margin-bottom:20px;line-height:1.7}
.sb-scope strong{color:var(--amber)}
.cp{display:grid;grid-template-columns:${ORGS.map(() => "1fr").join(" ")};gap:16px;margin-bottom:16px}
.op{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:20px}
.opn{font-size:16px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;margin-bottom:12px}
.mch{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:20px;margin-bottom:16px}
.ch-hdr{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px}
.wbars{display:flex;gap:5px;align-items:flex-end;height:96px;margin-bottom:8px}
.tg{display:grid;grid-template-columns:${topicCols};border:1px solid var(--border);border-radius:8px;overflow:hidden;margin-bottom:16px;font-size:17px}
.tgh{background:var(--surface3);padding:10px 14px;font-family:monospace;font-size:15px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);border-bottom:1px solid var(--border)}
.tc{padding:12px 14px;border-bottom:1px solid var(--border);border-right:1px solid var(--border)}
.tc:nth-child(${ORGS.length + 1}n){border-right:none}
.tn{font-weight:600;color:var(--text);margin-bottom:3px}.cell-hl{font-size:16px;color:var(--muted);line-height:1.4;margin-top:5px}
.owns{background:rgba(76,175,116,.06)}.con{background:rgba(61,142,240,.04)}
.ob{display:inline-block;font-family:monospace;font-size:15px;font-weight:600;padding:1px 7px;border-radius:3px;margin-bottom:4px}
.badge-owns{background:rgba(76,175,116,.15);color:var(--good);border:1px solid rgba(76,175,116,.3)}
.badge-con{background:rgba(61,142,240,.1);color:#3d8ef0;border:1px solid rgba(61,142,240,.25)}
.badge-absent{background:var(--surface3);color:var(--muted);border:1px solid var(--border)}
.nt,.at,.apt{width:100%;border-collapse:collapse;font-size:17px;margin-bottom:16px}
.nt th,.at th,.apt th{background:var(--surface3);padding:10px 14px;text-align:left;font-family:monospace;font-size:15px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);border-bottom:1px solid var(--border)}
.nt td,.at td,.apt td{padding:11px 14px;border-bottom:1px solid var(--border);vertical-align:top}
.nt tr:hover td{background:var(--surface2)}
.pos-auth{display:inline-block;background:rgba(76,175,116,.12);color:var(--good);border:1px solid rgba(76,175,116,.3);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600}
.pos-per{display:inline-block;background:var(--surface3);color:var(--muted2);border:1px solid var(--border2);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600}
.pos-abs{display:inline-block;background:rgba(224,92,92,.1);color:var(--bad);border:1px solid rgba(224,92,92,.25);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600}
.ctag{display:inline-flex;font-family:monospace;font-size:15px;color:var(--amber);background:var(--amber-dim);border:1px solid rgba(201,146,42,.25);border-radius:3px;padding:1px 6px;cursor:pointer;text-decoration:none;vertical-align:middle;margin-left:4px}
.evd{display:none;background:var(--ink);border:1px solid var(--border2);border-radius:5px;padding:12px 14px;margin-top:9px}
.evd.open{display:block}
.ei{display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);align-items:flex-start}
.ei:last-child{border:none;padding-bottom:0}
.en{font-family:monospace;font-size:15px;color:var(--muted);flex-shrink:0;min-width:40px;padding-top:2px}
.eq{font-family:monospace;font-size:16px;color:var(--text);line-height:1.6;background:var(--surface3);border-left:2px solid var(--amber);padding:5px 9px;border-radius:0 3px 3px 0;margin-bottom:4px}
.es{font-family:monospace;font-size:15px;color:var(--muted)}.es a{color:var(--amber);text-decoration:none}
.lc{font-family:monospace;font-size:15px;color:var(--warn);background:rgba(212,160,23,.1);border:1px solid rgba(212,160,23,.25);border-radius:3px;padding:2px 6px}
.cqp{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:18px}
.cqe{padding:8px 10px;border-radius:4px;margin-bottom:6px;font-size:16px;line-height:1.6}
.cqd{background:rgba(76,175,116,.07);border-left:2px solid var(--good)}
.cqv{background:var(--surface3);border-left:2px solid var(--muted)}
.cqet{font-family:monospace;font-size:14px;font-weight:600;text-transform:uppercase;letter-spacing:.1em;margin-bottom:3px}
.cqd .cqet{color:var(--good)}.cqv .cqet{color:var(--muted)}.cqetx{color:var(--text);font-family:monospace;font-size:16px}
.em-card{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:18px 20px;margin-bottom:12px}
.em-hdr{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px;gap:12px}
.em-topic{font-size:19px;font-weight:600;color:var(--text)}
.em-mom{font-family:monospace;font-size:16px;color:var(--good);background:rgba(76,175,116,.1);border:1px solid rgba(76,175,116,.25);border-radius:3px;padding:2px 8px;flex-shrink:0}
.em-body{font-size:18px;color:var(--muted2);line-height:1.65;margin-bottom:10px}
.em-inf{background:rgba(212,160,23,.07);border:1px solid rgba(212,160,23,.2);border-radius:4px;padding:8px 12px;font-size:16px;color:var(--warn);font-family:monospace}
.em-inf::before{content:"⚠ INFERENCE — ";font-weight:600}
.em-src{font-size:16px;color:var(--muted);padding:3px 0;font-family:monospace;display:flex;gap:8px}
.em-src::before{content:"→";color:var(--amber)}
.scc{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-bottom:20px}
.sca{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:22px;text-align:center}
.scn{font-size:16px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;margin-bottom:4px}
.scg{font-family:'DM Serif Display',serif;font-size:49px;line-height:1;margin:8px 0 4px;font-weight:400}
#score table tbody tr{border-bottom:1px solid var(--border)}
#score table tbody tr:hover{background:var(--surface2)}
#score table td{padding:12px 12px}
#score table thead th{padding:10px 12px;background:var(--surface3)}
.scs{font-family:monospace;font-size:18px;color:var(--muted2);margin-bottom:14px}
.scf{background:var(--surface3);border:1px solid var(--border);border-radius:6px;padding:12px 16px;font-family:monospace;font-size:16px;color:var(--muted2);margin-top:8px}
.scf strong{color:var(--amber)}
.fc{background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:20px 22px;display:flex;gap:18px;align-items:flex-start;margin-bottom:14px}
.fn{font-family:'DM Serif Display',serif;font-size:41px;color:var(--amber);line-height:1;flex-shrink:0;opacity:.45;margin-top:2px}
.fb{flex:1}.fh{font-size:20px;font-weight:600;color:var(--text);margin-bottom:6px;line-height:1.4}
.fd{font-size:18px;color:var(--muted2);line-height:1.65}
.pri-fix{display:inline-block;background:rgba(212,160,23,.12);color:var(--warn);border:1px solid rgba(212,160,23,.3);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600;white-space:nowrap}
.pri-lev{display:inline-block;background:rgba(76,175,116,.12);color:var(--good);border:1px solid rgba(76,175,116,.3);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600;white-space:nowrap}
.pri-opt{display:inline-block;background:rgba(61,142,240,.1);color:#3d8ef0;border:1px solid rgba(61,142,240,.25);border-radius:3px;padding:2px 8px;font-family:monospace;font-size:15px;font-weight:600;white-space:nowrap}
.pri-inv{display:inline-block;background:rgba(224,92,92,.1);color:var(--bad);border:1px solid rgba(224,92,92,.25);border-radius:3px;padding:2px 7px;font-family:monospace;font-size:15px;font-weight:600;white-space:nowrap}
.rat{font-size:16px;color:var(--text);font-family:monospace;line-height:1.55}
.apt td{font-family:monospace;color:var(--muted2);font-size:16px}.apt td a{color:var(--amber);text-decoration:none}
.rf{border-top:1px solid var(--border);padding:28px 0 0;font-family:monospace;font-size:15px;color:var(--muted);line-height:2}
.edit-bar{position:fixed;top:14px;right:18px;z-index:2000;display:flex;gap:8px;align-items:center}
.edit-btn{background:var(--surface3);border:1px solid var(--border2);border-radius:5px;padding:6px 13px;font-family:monospace;font-size:16px;color:var(--muted2);cursor:pointer;transition:all .15s;line-height:1.4}
.edit-btn:hover,.edit-btn.on{background:rgba(201,146,42,.15);border-color:rgba(201,146,42,.4);color:var(--amber)}
.edit-dl{color:var(--good)!important;border-color:rgba(76,175,116,.3)!important;background:rgba(76,175,116,.07)!important;display:none}
body.edit-mode .edit-dl{display:inline-block}
body.edit-mode [contenteditable="true"]:hover{outline:1.5px dashed rgba(201,146,42,.55);border-radius:2px;cursor:text}
body.edit-mode [contenteditable="true"]:focus{outline:1.5px solid rgba(201,146,42,.7);border-radius:2px}
.sec-x{display:none;position:absolute;top:10px;right:14px;width:22px;height:22px;border-radius:4px;background:rgba(224,92,92,.12);border:1px solid rgba(224,92,92,.3);color:var(--bad);font-size:20px;cursor:pointer;align-items:center;justify-content:center;line-height:1;font-weight:700}
.sec-x:hover{background:rgba(224,92,92,.28)}
body.edit-mode .sec-x{display:flex}
.sec.sec-hidden{display:none}
@media(max-width:900px){
  .sidenav{display:none}
  .main{padding:24px 20px 60px;max-width:100%}
  .rh{padding:32px 0 28px;margin-bottom:32px}
  .rt{font-size:33px}
  .st{font-size:27px}
  .sd{font-size:17px}
  .cp,.scc,.mg{grid-template-columns:1fr}
  .tg{grid-template-columns:1fr!important}
  .ch-hdr{flex-direction:column;gap:8px}
  .wbars{height:64px}
  .fc{flex-direction:column;gap:10px}
  .fn{font-size:31px}
  .em-hdr{flex-direction:column;gap:6px}
  .scg{font-size:37px}
  .edit-bar{top:8px;right:8px;gap:5px}
  .nt,.at,.apt{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
  #score table{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
}
@media(max-width:480px){
  .main{padding:16px 14px 60px}
  .rt{font-size:25px}
  .st{font-size:23px}
  .op{padding:14px 12px}
  .sec{margin-bottom:36px}
  .mch{padding:14px 12px}
  .em-card{padding:14px 16px}
  .scg{font-size:31px}
  .ey{font-size:14px;letter-spacing:.08em}
}
@media(max-width:380px){
  .main{padding:12px 10px 60px}
  .rt{font-size:22px}
  .st{font-size:21px}
  .chip{font-size:15px;padding:4px 8px}
  .rm,.sd{font-size:14px}
}
.mob-nav{display:none}
@media(max-width:900px){
  body{overflow-x:hidden}
  .shell{display:block!important}
  .mob-nav{display:flex;overflow-x:auto;background:var(--surface);border-bottom:1px solid var(--border);position:sticky;top:0;z-index:50;padding:0;-webkit-overflow-scrolling:touch;scrollbar-width:none}
  .mob-nav::-webkit-scrollbar{display:none}
  .mob-nav a{padding:11px 14px;font-size:16px;font-weight:600;color:var(--muted2);text-decoration:none;white-space:nowrap;letter-spacing:.04em;flex-shrink:0;border-bottom:2px solid transparent}
  .mob-nav a:active{color:var(--amber);border-bottom-color:var(--amber)}
}
@media print{
  .sidenav,.edit-bar,.mob-nav{display:none!important}
  .main{padding:16px!important}
  .shell{display:block!important}
  body{overflow-x:visible!important}
  .sec{page-break-inside:avoid}
  a[href]:after{content:""}
}`;
