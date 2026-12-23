/* バスのデータ（data.js）は暗号化してある。専用リンクの「#k=…」の鍵で開き、鍵は端末に覚えさせる。
   「#」より後ろはサーバーへ送られない。鍵は端末ごとに1回受け取れば、次からは普段のURLで開ける。
   使い方: busReady(()=>{ 画面の処理 }) 。中では busData などをそのまま使える。 */
(()=>{
  const KEY="busKey";
  const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  const fromUrl=()=>(location.hash.match(/[#&]k=([\w-]+)/)||[])[1]||"";
  const saved=()=>{try{return localStorage.getItem(KEY)||"";}catch(e){return "";}};
  function stop(lines){
    document.body.innerHTML='<div id="locked" style="padding:24px;max-width:36em;margin:0 auto;font:16px/1.8 \'Hiragino Kaku Gothic ProN\',\'Hiragino Sans\',\'Noto Sans JP\',Meiryo,sans-serif;color:#222;background:#fff;border-radius:8px"></div>';
    document.getElementById("locked").innerHTML=lines.join("<br>");
    addEventListener("hashchange",()=>location.reload());   // この画面のまま専用リンクを開いたとき
  }
  async function open(k){
    try{
      const key=await crypto.subtle.importKey("raw",bytes(k),"AES-GCM",false,["decrypt"]);
      const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(BUS_LOCKED.iv)},key,bytes(BUS_LOCKED.data));
      return JSON.parse(new TextDecoder().decode(raw));
    }catch(e){return null;}
  }
  window.busReady=async run=>{
    if(typeof BUS_LOCKED==="undefined") return stop(["時刻データ（data.js）が見つかりません。","このHTMLと同じフォルダに data.js を置いてください。"]);
    if(!(window.crypto&&crypto.subtle)) return stop(["この開き方では時刻データを読めません。","https:// で始まるURLから開いてください。"]);
    const u=fromUrl(), s=saved();
    let data=u?await open(u):null;
    if(data){ if(u!==s) try{localStorage.setItem(KEY,u);}catch(e){} }   // 開けた鍵だけを覚える
    else if(s) data=await open(s);
    if(!data) return stop(u||s
      ?["<b>この鍵では開けませんでした</b>","リンクが途中で切れているか、鍵が新しくなっています。最新の専用リンクを開いてください。"]
      :["<b>専用リンクから開いてください</b>","この端末で1回開けば、次からは普段のページのまま使えます。"]);
    Object.assign(window,data);
    run();
  };
})();
