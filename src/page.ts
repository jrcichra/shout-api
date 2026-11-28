export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#2563eb"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M13.5 18.5l5-5"/><path d="M15 11.5l1.8-1.8a4.2 4.2 0 0 1 6 6L21 17.5"/><path d="M17 20.5l-1.8 1.8a4.2 4.2 0 0 1-6-6L11 14.5"/></g></svg>`;

const CSS = `
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--fg:#14171f;--mut:#667085;--line:#e4e7ec;--acc:#2563eb;--accbg:#eff4ff;--err:#b42318}
@media(prefers-color-scheme:dark){:root{--bg:#0d1017;--card:#161a23;--fg:#e8ebf2;--mut:#98a2b3;--line:#262c39;--acc:#7aa2ff;--accbg:#1a2338;--err:#f97066}button:not(.ghost){color:#0d1017}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:1.25rem;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:36rem;min-width:0}
.card{background:var(--card);border:1px solid var(--line);border-radius:1rem;padding:1.75rem;box-shadow:0 1px 2px #0000000d}
h1{margin:0;font-size:1.6rem}.sub{margin:.2rem 0 1.25rem;color:var(--mut)}
form{display:flex;gap:.6rem;flex-wrap:wrap}
input,select,button{font:inherit;border-radius:.6rem;border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:.6rem .8rem}
input{flex:1 1 16rem;min-width:0}
button{background:var(--acc);border-color:var(--acc);color:#fff;cursor:pointer}
button.ghost{background:var(--accbg);color:var(--acc);border-color:var(--line);padding:.35rem .8rem;font-size:.85rem}
#out{margin-top:1.25rem}
.link{display:flex;gap:.6rem;align-items:center;flex-wrap:wrap}
.link a{font:600 clamp(1.2rem,5vw,1.7rem)/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--acc);overflow-wrap:anywhere}
.mut{color:var(--mut);font-size:.9rem;margin:.5rem 0 0}.err{color:var(--err)}
h2{font-size:.8rem;letter-spacing:.06em;text-transform:uppercase;color:var(--mut);margin:1.75rem 0 .6rem;font-weight:500}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:.85rem 1rem;border-radius:.75rem;background:var(--bg);border:1px solid var(--line);font:.85rem/1.7 ui-monospace,SFMono-Regular,Menlo,monospace}
[hidden]{display:none}
`;

const JS = `
const $=(i)=>document.getElementById(i),out=$("out");
const show=(h,err)=>{out.hidden=false;out.innerHTML=h;if(err)out.firstChild.className="mut err"};
const mins={300:"5 minutes",3600:"1 hour",86400:"1 day"};
$("f").onsubmit=async(e)=>{e.preventDefault();$("go").disabled=true;
 try{
  const r=await fetch("/",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:$("u").value,ttl:+$("t").value})});
  const d=await r.json();
  if(!r.ok)return show("<p>"+(d.error||"Something went wrong")+"</p>",1);
  show('<div class="link"><a id="l" href="'+d.link+'">'+d.link.replace(/^https?:\\/\\//,"")+'</a><button class="ghost" id="c" type="button">Copy</button><button class="ghost" id="d" type="button">Delete now</button></div><p class="mut">Works for '+mins[d.ttl]+'.</p>');
  $("c").onclick=async()=>{try{await navigator.clipboard.writeText(d.link);$("c").textContent="Copied ✓"}catch{$("c").textContent="Press Ctrl+C"}setTimeout(()=>$("c").textContent="Copy",1500)};
  $("d").onclick=async()=>{const x=await fetch("/"+d.word,{method:"DELETE",headers:{authorization:"Bearer "+d.delete_token}});show(x.ok?'<p class="mut">Deleted.</p>':"<p>Couldn't delete it.</p>",!x.ok)};
 }catch{show("<p>Network error, try again.</p>",1)}
 $("go").disabled=false};
`;

export function page(req: Request): Response {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))));
  const host = new URL(req.url).host;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>shout · short-lived links</title><link rel="icon" href="/favicon.ico"><style>${CSS}</style></head><body><main><div class="card">
<h1>shout</h1><p class="sub">Short-lived links with one easy word. Paste a URL, say the word.</p>
<form id="f"><input id="u" type="text" inputmode="url" autocapitalize="off" spellcheck="false" required placeholder="example.com/a/very/long/link" autofocus aria-label="URL to shorten"><select id="t" aria-label="How long it lasts"><option value="300">5 minutes</option><option value="3600">1 hour</option><option value="86400">1 day</option></select><button id="go">Shorten</button></form>
<div id="out" hidden aria-live="polite"></div>
<h2>From a terminal</h2>
<pre>curl -X POST https://${host}/ \\
  -H 'content-type: application/json' \\
  -d '{"url":"https://example.com","ttl":300}'

# the reply includes "delete_token"; remove a link early with
curl -X DELETE https://${host}/&lt;word&gt; -H 'authorization: Bearer &lt;delete_token&gt;'</pre>
</div></main><script nonce="${nonce}">${JS}</script></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'`,
    },
  });
}
