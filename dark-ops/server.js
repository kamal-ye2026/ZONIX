import express from "express";
import dns from "node:dns/promises";
import tls from "node:tls";
import https from "node:https";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { URL } from "node:url";

const app = express();
app.use(express.json({limit:"20kb"}));
app.use(express.static("public"));
const jobs = new Map();

function normalizeTarget(input) {
  const u = new URL(input.includes("://") ? input : `https://${input}`);
  if (!["http:","https:"].includes(u.protocol)) throw new Error("يسمح فقط بعناوين HTTP وHTTPS");
  if (u.username || u.password) throw new Error("بيانات الدخول داخل الرابط غير مسموحة");
  return u;
}
function requestHeaders(url) {
  return new Promise((resolve,reject)=>{
    const transport=url.protocol==="https:"?https:http;
    const req=transport.request(url,{method:"HEAD",timeout:8000,headers:{"User-Agent":"ZONIX-DarkOps/1.0 (authorized-security-audit)"}},res=>{
      resolve({status:res.statusCode,headers:res.headers}); res.resume();
    });
    req.on("timeout",()=>req.destroy(new Error("انتهت مهلة الاتصال")));
    req.on("error",reject); req.end();
  });
}
async function audit(raw) {
  const u=normalizeTarget(raw), host=u.hostname;
  const result={target:u.origin,startedAt:new Date().toISOString(),checks:[]};
  const add=(name,severity,detail)=>result.checks.push({name,severity,detail});
  try {
    const records=await dns.lookup(host,{all:true});
    add("DNS", "info", `تم حل النطاق إلى ${records.map(x=>x.address).join(", ")}`);
  } catch(e) { add("DNS","high",`تعذر حل النطاق: ${e.message}`); }
  try {
    const {status,headers}=await requestHeaders(u);
    add("HTTP response","info",`استجابة الخادم: ${status}`);
    const required=["strict-transport-security","content-security-policy","x-content-type-options","referrer-policy"];
    for (const h of required) add(`Header: ${h}`,headers[h]?"pass":"medium",headers[h]?"الترويسة موجودة":"الترويسة غير موجودة؛ راجع إعدادات الأمان");
    if (headers.server) add("Server disclosure","low",`الخادم يكشف الترويسة: ${String(headers.server).slice(0,120)}`);
    if (headers["x-powered-by"]) add("Technology disclosure","low","الخادم يكشف تقنية التشغيل عبر X-Powered-By");
  } catch(e) { add("HTTP headers","medium",`تعذر فحص الترويسات: ${e.message}`); }
  if(u.protocol==="https:") {
    try {
      const cert=await new Promise((resolve,reject)=>{
        const socket=tls.connect({host,port:Number(u.port)||443,servername:host,rejectUnauthorized:false},()=>{
          const c=socket.getPeerCertificate(); socket.end(); resolve({valid:socket.authorized,reason:socket.authorizationError,expires:c.valid_to});
        });
        socket.setTimeout(8000,()=>socket.destroy(new Error("انتهت مهلة TLS")));
        socket.on("error",reject);
      });
      add("TLS certificate",cert.valid?"pass":"high",cert.valid?`الشهادة مقبولة وتنتهي في ${cert.expires}`:`تحقق من الشهادة: ${cert.reason}`);
    } catch(e) { add("TLS certificate","medium",e.message); }
  }
  result.finishedAt=new Date().toISOString();
  result.summary={total:result.checks.length,high:result.checks.filter(x=>x.severity==="high").length,medium:result.checks.filter(x=>x.severity==="medium").length};
  return result;
}
app.get("/api/health",(_,res)=>res.json({ok:true,name:"ZONIX DARK OPS"}));
app.post("/api/audit",async(req,res)=>{
  try {
    if(req.body?.authorized!==true) return res.status(403).json({error:"أكد امتلاكك للنطاق أو وجود تصريح مكتوب قبل الفحص."});
    const target=String(req.body.target||"").trim();
    if(!target || target.length>253) return res.status(400).json({error:"أدخل نطاقاً صحيحاً."});
    const result=await audit(target);
    const id=randomUUID();
    jobs.set(id,result);
    res.json({id,...result});
  } catch(e) { res.status(400).json({error:e.message||"تعذر تنفيذ الفحص"}); }
});
app.get("/api/reports/:id",(req,res)=>{
  const item=jobs.get(req.params.id);
  if(!item) return res.status(404).json({error:"التقرير غير موجود"});
  res.json(item);
});
const port=process.env.PORT||3000;
app.listen(port,"0.0.0.0",()=>console.log(`ZONIX DARK OPS listening on ${port}`));
