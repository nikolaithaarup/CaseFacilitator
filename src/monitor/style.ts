export const monitorCss = `
.cfm,.cfm *{box-sizing:border-box}
.cfm{--line:#253947;--muted:#a1b5c3;--key:#243949;--aqua:#63e4d7;color-scheme:dark;display:grid;place-items:center;min-height:100vh;min-height:100dvh;background:#07101a;color:#ecf5fb;font:500 15px/1.26 system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:clamp(8px,2vw,26px);overflow:auto;overscroll-behavior:contain}
.cfm button,.cfm select{font:inherit;font-weight:650;font-size:14px;cursor:pointer;color:inherit;min-height:44px;background:var(--key);border:1px solid #ffffff0f;border-radius:11px;padding:8px 12px;box-shadow:inset 0 1px #ffffff0c,0 2px 2px #03070b4d;transition:background .15s,filter .15s}
.cfm button{display:inline-flex;align-items:center;justify-content:center;gap:8px}
.cfm button:enabled:hover,.cfm select:enabled:hover{filter:brightness(1.2)}
.cfm button:enabled:active{transform:translateY(1px);filter:brightness(.91)}
.cfm button:disabled,.cfm select:disabled{opacity:.5;cursor:default}
.cfm :focus-visible{outline:3px solid #f6faff;outline-offset:3px}
.cfm-frame{width:min(100%,1300px);min-width:0;background:linear-gradient(125deg,#172b3b,#101f2c);border-radius:26px;border:1px solid #33495b;padding:clamp(14px,1.8vw,23px);box-shadow:inset 0 1px 0 #ffffff08,0 26px 56px #0003}
.cfm-head,.cfm-clock,.cfm-head .cfm-power,.cfm-notice,.cfm dialog header,.cfm-record,.cfm dialog label{display:flex;align-items:center}
.cfm-head{gap:14px;padding-bottom:16px}
.cfm-head .cfm-back{width:44px;height:44px;border-radius:50%;box-shadow:none;padding:0}
.cfm-ident{display:grid;gap:2px}
.cfm-ident strong{font-size:13px;font-weight:800;letter-spacing:.14em;color:var(--aqua)}
.cfm-ident span,.cfm-code{color:var(--muted);font-size:13px}
.cfm-code{padding-left:16px;border-left:1px solid #395164}
.cfm-clock{gap:14px;margin-left:auto}
.cfm-clock span{display:flex;align-items:center;font-size:13px;color:#ffd296;gap:8px}
.cfm-clock span:before{content:"";height:7px;width:7px;border-radius:50%;background:currentColor}
.cfm-clock span[data-ok=true]{color:var(--aqua)}
.cfm-clock strong{font-size:22px;font-weight:600;letter-spacing:.03em}
.cfm-head .cfm-power{color:var(--aqua);border-color:#326161;background:#143a40;padding:8px 16px}
.cfm-body{display:grid;grid-template-columns:minmax(0,1fr) clamp(164px,16vw,202px);gap:clamp(12px,1.6vw,22px)}
.cfm-deck{min-width:0;display:grid;grid-template-rows:1fr auto;gap:14px}
.cfm-glass{background:#030b11;box-shadow:inset 0 4px 9px #0008,0 1px #ffffff0d;display:grid;grid-template-rows:1fr auto auto;overflow:hidden;border:1px solid #020a10;border-radius:15px}
.cfm-waves{display:grid;grid-template-rows:repeat(3,minmax(0,1fr));height:clamp(305px,calc(100dvh - 393px),550px);min-height:100%}
.cfm-wave{min-height:0;display:grid;grid-template-columns:minmax(0,1fr) clamp(120px,14vw,176px);border-bottom:1px solid #18303f}
.cfm-scope{min-width:0;display:grid;grid-template-rows:auto minmax(0,1fr);padding:10px 12px 6px 16px;background-image:linear-gradient(#6398b30b 1px,transparent 1px),linear-gradient(90deg,#6398b30b 1px,transparent 1px);background-size:22px 22px}
.cfm-legend{display:flex;align-items:baseline;gap:10px}
.cfm-legend b{font-size:14px;letter-spacing:.015em}
.cfm-legend span,.cfm-spots time,.cfm-spots small{font-weight:500;font-size:12px;color:var(--muted)}
.cfm-plot{min-width:0;min-height:0;position:relative}.cfm canvas{position:absolute;inset:0;width:100%;height:100%;display:block;min-height:0}
.cfm-value{display:flex;flex-direction:column;justify-content:center;align-items:flex-end;gap:2px;padding:4px 18px 4px 6px;border-left:1px solid #152530;background:#040e15}
.cfm-value span{font-size:13px;font-weight:600}
.cfm-value strong,.cfm-spots strong{font-size:clamp(38px,min(5vw,7.2dvh),72px);line-height:1;font-weight:650;letter-spacing:-.04em}
.cfm-sleep{display:flex;grid-row:1/-1;align-items:center;justify-content:center;flex-direction:column;gap:10px;text-align:center;padding:12px;border-bottom:1px solid var(--line);color:var(--muted);background:radial-gradient(ellipse at center,#0d2533,transparent 65%)}
.cfm-sleep svg{width:70px;height:70px;stroke-width:1;color:var(--aqua)}
.cfm-sleep strong{font-size:22px;color:#eaf4fb}
.cfm-spots{display:grid;grid-template-columns:1.26fr 1fr 1fr;gap:10px;padding:12px 16px;color:#cfddff}
.cfm-spots div{display:grid;gap:4px}
.cfm-spots div+div{padding-left:16px;border-left:1px solid #18303f;color:#f1f5f8}
.cfm-spots strong{font-size:clamp(26px,3vw,38px)}
.cfm-spots span{font-weight:650}
.cfm-notice{background:#10232d;color:#a8e7e1;gap:14px;padding:6px 16px;justify-content:space-between;font-size:14px;min-height:48px}
.cfm-notice[data-warn=true]{color:#ffcb84;background:#38291b}
.cfm-notice[data-charged=true]{color:#ffbfaf;background:#451e20}
.cfm-notice button{min-height:38px;padding:4px 12px;color:white}
.cfm-notice progress{width:min(30%,200px);accent-color:currentColor;height:7px}
.cfm-keys{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}
.cfm-keys button{min-height:52px;padding:8px 3px}
.cfm-keys button[data-current=true]{opacity:1;color:var(--aqua);border-color:#42827e}
.cfm-rail,.cfm-access,.cfm-energy{display:flex;flex-direction:column;gap:10px}
.cfm-rail{justify-content:space-between;gap:16px}
.cfm-access button{background:#1b3242;box-shadow:none;justify-content:flex-start;padding:11px 16px;min-height:48px}
.cfm-access svg{color:#8ab7ce}
.cfm-energy span{color:var(--muted);font-size:13px;text-align:center}
.cfm-energy label,.cfm-energy select{width:100%;min-width:0}
.cfm-energy select{font-size:18px;text-align:center;background:#0b1821;padding:8px;border-color:#3e5164}
.cfm-energy button{min-height:48px;font-size:16px}
.cfm-energy .cfm-charge{background:#ffbf59;color:#31220c}
.cfm-energy .cfm-shock{flex-direction:column;min-height:94px;background:#532e34;border:1px solid #86585c;color:#ffdcd9;border-radius:16px}
.cfm-shock svg{width:28px;height:28px;stroke-width:2}
.cfm-energy .cfm-shock:enabled{background:#df4236;color:white;border:2px solid #ff9a8f;box-shadow:0 0 20px #ff604442}
.cfm dialog{color:#f3f8fb;background:#132533;border:1px solid #355061;border-radius:18px;width:min(92vw,510px);max-width:95vw;max-height:92dvh;padding:18px;box-shadow:0 14px 48px #0007}
.cfm dialog:has(.cfm-strip){width:min(94vw,1090px)}
.cfm dialog::backdrop{background:#010810ba;backdrop-filter:blur(4px)}
.cfm dialog header,.cfm dialog label,.cfm-record{justify-content:space-between;gap:12px;padding:10px 0}
.cfm dialog header{font-size:18px;padding-top:0}
.cfm dialog label,.cfm-record{border-top:1px solid #304554}
.cfm dialog p,.cfm dialog time{font-size:14px;color:#c0cfdb;line-height:1.5}
.cfm dialog a{display:inline-block;padding:16px 0 5px;color:var(--aqua)}
.cfm-strip>div{overflow:auto}
.cfm-strip img{display:block;width:100%;min-width:760px}
@media(min-width:781px) and (max-height:730px){
 .cfm{padding:7px}.cfm-frame{padding:12px}.cfm-head{padding-bottom:10px}.cfm-rail,.cfm-access,.cfm-energy{gap:6px}
 .cfm-waves{height:clamp(273px,calc(100dvh - 306px),440px)}.cfm-deck{gap:9px}
 .cfm-spots{padding:9px 14px}.cfm-spots strong{font-size:27px}.cfm-energy .cfm-shock{min-height:68px;flex-direction:row;font-size:14px}
 .cfm-energy button,.cfm-access button,.cfm-keys button{min-height:44px}
}
@media(max-width:780px){
 .cfm{display:block;padding:0;background:#101f2c}
 .cfm-frame{padding:max(9px,env(safe-area-inset-top)) 9px max(10px,env(safe-area-inset-bottom));border:none;border-radius:0;box-shadow:none}
 .cfm-head{gap:9px;padding-bottom:10px}.cfm-head .cfm-back{width:38px;height:40px;min-height:40px}
 .cfm-ident strong{font-size:11px;letter-spacing:.1em}.cfm-ident span{font-size:11px}
 .cfm-head .cfm-power{padding:6px 9px;font-size:13px;gap:5px}.cfm-code{display:none}
 .cfm-clock{display:grid;justify-items:end;gap:1px}.cfm-clock span{font-size:11px;gap:5px}.cfm-clock strong{font-size:17px}
 .cfm-body{grid-template-columns:minmax(0,1fr);gap:8px}.cfm-deck,.cfm-rail{gap:8px}
 .cfm-waves{height:clamp(252px,calc(100dvh - 437px),534px)}
 .cfm-wave{grid-template-columns:minmax(0,1fr) clamp(96px,25vw,140px)}
 .cfm-value{padding:3px 9px 3px 3px}.cfm-value strong{font-size:clamp(30px,min(9.3vw,5.3dvh),50px)}
 .cfm-value span{font-size:12px}
 .cfm-scope{padding:7px 8px 6px 10px}.cfm-legend{gap:7px}.cfm-legend b,.cfm-legend span{font-size:12px}
 .cfm-spots{gap:6px;padding:9px 10px}.cfm-spots span,.cfm-spots small,.cfm-spots time{font-size:11px}
 .cfm-spots div+div{padding-left:9px}.cfm-spots strong{font-size:clamp(20px,5.6vw,30px)}
 .cfm-notice{font-size:13px;gap:5px;padding:4px 9px;min-height:46px}.cfm-notice button{font-size:13px;padding:3px 8px}
 .cfm-keys,.cfm-access{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
 .cfm-keys button,.cfm-access button{padding:5px 2px;min-height:44px;justify-content:center;gap:5px;font-size:13px}
 .cfm-energy{display:grid;grid-template-columns:1.18fr 1fr 1fr 1.36fr;align-items:stretch;gap:6px;margin-top:3px;border-top:1px solid #324757;padding-top:10px}
 .cfm-energy span{display:none}
 .cfm-energy button,.cfm-energy select,.cfm-energy .cfm-shock{padding:4px 1px;height:100%;min-height:56px;gap:3px;font-size:13px;border-radius:10px}
 .cfm-energy .cfm-shock{font-size:12px}
 .cfm-shock svg{width:19px;height:19px}.cfm-access svg{width:16px;height:16px}
 .cfm-record{flex-wrap:wrap;font-size:13px}.cfm dialog{padding:13px}
}
@media(max-width:360px){.cfm-head{gap:5px}.cfm-ident strong{font-size:10px}.cfm-access button{font-size:12px}.cfm-energy .cfm-shock{font-size:11px}.cfm-legend span{font-size:10px}.cfm-head .cfm-power{padding:6px}}
@media(max-height:500px) and (orientation:landscape) and (min-width:590px){
 .cfm{display:block;padding:0}.cfm-frame{padding:6px 9px;border-radius:0;border:none}
 .cfm-head{padding-bottom:5px;gap:9px}.cfm-head button,.cfm-head .cfm-back{height:36px;width:auto;min-height:36px;padding:4px 9px}
 .cfm-head .cfm-back{width:36px}.cfm-clock{display:flex;gap:12px}.cfm-clock strong{font-size:16px}
 .cfm-ident span{display:none}.cfm-body{grid-template-columns:minmax(0,1fr) 155px;gap:9px}.cfm-deck{gap:5px}
 .cfm-waves{height:clamp(177px,calc(100dvh - 201px),300px)}
 .cfm-wave{grid-template-columns:minmax(0,1fr) 112px}.cfm-value{display:grid;grid-template-columns:1fr auto;align-content:center;align-items:center;gap:1px 4px;padding:1px 4px;text-align:right}
 .cfm-value strong{font-size:24px;grid-column:2;grid-row:1/3}.cfm-value span{font-size:10px}
 .cfm-scope{padding:2px 6px}.cfm-legend b,.cfm-legend span{font-size:10px}.cfm-spots{padding:5px 10px}.cfm-spots div{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px}
 .cfm-spots span,.cfm-spots small,.cfm-spots time{font-size:10px}.cfm-spots strong{font-size:18px}
 .cfm-notice{min-height:34px;padding:2px 9px;font-size:12px}.cfm-notice button{min-height:30px}
 .cfm-keys{grid-template-columns:repeat(6,1fr);gap:4px}.cfm-keys button{font-size:11px;min-height:38px;padding:3px}
 .cfm-rail,.cfm-access{display:flex;flex-direction:column;gap:5px}.cfm-access button{min-height:35px;padding:4px;font-size:13px;justify-content:center}
 .cfm-energy{display:grid;grid-template-columns:1fr 1fr;gap:5px;border:none;padding:0;margin:0}
 .cfm-energy span{display:none}.cfm-energy button,.cfm-energy select{min-height:40px;font-size:13px;padding:5px}
 .cfm-energy label,.cfm-energy .cfm-shock{grid-column:1/-1}.cfm-energy .cfm-shock{min-height:50px;flex-direction:row;gap:6px;font-size:13px}
}
`;
