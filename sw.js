const CACHE='thikra-pwa-flat-v117';
const AUDIO_CACHE='thikra-audio-v1';
const ASSETS=['./','./index.html','./manifest.json','./manifest.webmanifest','./icon-192.png?v=116','./icon-512.png?v=116','./icon-maskable-512.png?v=116'];
/* v66: the SW must NOT intercept MP3 streaming. Intercepting every media
   request (async cache lookup, then fetch(request) with Range) stalls or
   aborts playback on mobile Chrome/PWA even though desktop works and the
   files/Range headers are fine. Only audio the user explicitly downloaded
   (known URLs, kept in memory + synced from the page) is served from
   AUDIO_CACHE; every other MP3 request is left alone so the browser
   streams it natively with its own Range handling. */
let downloaded=new Set();
async function loadDownloaded(){
 try{
  const cache=await caches.open(AUDIO_CACHE);
  const keys=await cache.keys();
  downloaded=new Set(keys.map(k=>k.url));
 }catch(e){/* keep previous set */}
}
self.addEventListener('message',e=>{
 const d=e.data||{};
 if(d.type==='thikra-downloaded'&&Array.isArray(d.urls))downloaded=new Set(d.urls);
});
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(Promise.all([
 caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE&&x!==AUDIO_CACHE).map(x=>caches.delete(x)))),
 loadDownloaded()
]).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET')return;
 const url=new URL(r.url);
 const isGhAudio=url.origin==='https://raw.githubusercontent.com'&&/\.mp3$/i.test(url.pathname);
 if(url.origin!==self.location.origin&&!isGhAudio)return;
 if(/\.mp3$/i.test(url.pathname)){
  if(!downloaded.has(url.href))return; /* not downloaded: do not intercept at all */
  e.respondWith((async()=>{
   const cache=await caches.open(AUDIO_CACHE);
   const hit=await cache.match(url.href);
   if(!hit){downloaded.delete(url.href);return fetch(r);}
   const range=r.headers.get('range');
   if(!range)return hit;
   const blob=await hit.blob();
   const m=/bytes=(\d*)-(\d*)/.exec(range);
   if(!m)return new Response(blob,{status:200,headers:{'Content-Type':'audio/mpeg','Content-Length':String(blob.size),'Accept-Ranges':'bytes','Access-Control-Allow-Origin':'*'}});
   let start=m[1]?parseInt(m[1],10):0;
   let end=m[2]?parseInt(m[2],10):blob.size-1;
   if(m[1]===''&&m[2]){start=Math.max(0,blob.size-parseInt(m[2],10));end=blob.size-1;}
   end=Math.min(end,blob.size-1);
   if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
   const slice=blob.slice(start,end+1,'audio/mpeg');
   return new Response(slice,{status:206,headers:{'Content-Type':'audio/mpeg','Content-Length':String(slice.size),'Content-Range':'bytes '+start+'-'+end+'/'+blob.size,'Accept-Ranges':'bytes','Access-Control-Allow-Origin':'*'}});
  })());
  return;
 }
 if(r.headers.has('range')||/\.(m4a|ogg|wav|mp4|webm)$/i.test(url.pathname))return;
 const isDoc=url.pathname==='/'||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/thikra-app/')||url.pathname.endsWith('/thikra-app/index.html');
 if(isDoc){
  /* Cache-first so the app opens instantly; refresh in background. */
  e.respondWith((async()=>{
   const cache=await caches.open(CACHE);
   const hit=await cache.match('./index.html');
   const net=fetch(r,{cache:'no-store'}).then(res=>{
    if(res.ok){cache.put('./index.html',res.clone()).catch(()=>{})}
    return res;
   }).catch(()=>null);
   if(hit){e.waitUntil(net.catch(()=>{}));return hit;}
   const res=await net;
   return res||new Response('offline',{status:503});
  })());
  return;
 }
 e.respondWith(caches.match(r).then(h=>h||fetch(r).then(res=>{
  if(res.ok&&res.status===200){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c)).catch(()=>{})}
  return res;
 })));
});
