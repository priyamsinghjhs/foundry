const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./fengari-DJOpdhMt.js","./dev-CletdyLP.js","./dev-CC9Z69h9.css"])))=>i.map(i=>d[i]);
import{i as e,t}from"./dev-CletdyLP.js";var n=`https://cdn.jsdelivr.net/npm/@ruby/wasm-wasi@2.10.1/dist/browser/+esm`,r=`https://cdn.jsdelivr.net/npm/@ruby/4.0-wasm-wasi@2.10.1/dist/ruby+stdlib.wasm`,i=`https://cdn.jsdelivr.net/npm/php-wasm@0.2.0/PhpWeb.mjs`,a=`https://cdn.jsdelivr.net/npm/@6over3/zeroperl-ts@1.0.10/+esm`;function o(e){return Function(`specifier`,`return import(specifier)`)(e)}function s(e){let t=new TextEncoder().encode(e),n=``;for(let e of t)n+=String.fromCharCode(e);return typeof btoa==`function`?btoa(n):Buffer.from(e,`utf8`).toString(`base64`)}function c(e){return typeof e==`string`?e:Array.isArray(e)?e.filter(e=>typeof e==`string`).join(``):``}var l=null,u=[];async function d(e){return l||=(async()=>{if(e){let e=await o(`node:fs/promises`),t=await o(`node:module`),n=await o(`@ruby/wasm-wasi/dist/node`),r=t.createRequire(import.meta.url),i=await e.readFile(r.resolve(`@ruby/4.0-wasm-wasi/dist/ruby+stdlib.wasm`)),a=await WebAssembly.compile(i);return(await n.DefaultRubyVM(a)).vm}let t=await import(n),i=await fetch(r);if(!i.ok)throw Error(`Ruby runtime download failed (${i.status}).`);let a=await WebAssembly.compileStreaming(i);return(await t.DefaultRubyVM(a)).vm})().catch(e=>{throw l=null,e}),l}async function f(e,t,n){let r;try{r=await d(n)}catch(e){return{error:`Ruby could not start (${e instanceof Error?e.message:String(e)}).`}}for(let e of u)try{r.eval(`method = :${e}\nObject.send(:undef_method, method) if Object.private_method_defined?(method) || Object.method_defined?(method)`)}catch{}u=[...e.matchAll(/^def\s+([A-Za-z_]\w*)/gm)].map(e=>e[1]);let i=`
require "json"
req = JSON.parse("${s(JSON.stringify({source:e,tests:t}))}".unpack1("m"))
out = []
begin
  eval(req["source"])
rescue => e
  list = req["tests"].empty? ? [{}] : req["tests"]
  list.each { out << { "loadError" => e.message } }
else
  req["tests"].each do |test|
    unless respond_to?(test["fn"], true)
      out << { "missing" => true }
      next
    end
    begin
      value = send(test["fn"], *test["args"])
      JSON.generate(value)
      out << { "threw" => false, "value" => value, "message" => "" }
    rescue => e
      out << { "threw" => true, "value" => nil, "message" => e.message }
    end
  end
end
JSON.generate(out)
`;try{return JSON.parse(r.eval(i).toString())}catch(e){let n=e instanceof Error?e.message:String(e);return t.length?t.map(()=>({loadError:n})):[{loadError:n}]}}async function p(e){return e?new(await(o(`php-wasm/PhpNode`))).PhpNode:new(await(import(i))).PhpWeb}async function m(e,t,n){let r;try{r=await p(n)}catch(e){return{error:`PHP could not start (${e instanceof Error?e.message:String(e)}).`}}let i=``;r.onoutput=e=>{i+=c(e.detail)};let a=`<?php
$req = json_decode(base64_decode("${s(JSON.stringify({source:e,tests:t}))}"), true);
$out = [];
try { eval("?>" . $req["source"]); }
catch (Throwable $e) {
  $list = $req["tests"] ?: [[]];
  foreach ($list as $test) { $out[] = ["loadError" => $e->getMessage()]; }
  echo json_encode($out);
  return;
}
foreach ($req["tests"] as $test) {
  if (!function_exists($test["fn"])) { $out[] = ["missing" => true]; continue; }
  try {
    $value = call_user_func_array($test["fn"], $test["args"]);
    json_encode($value);
    $out[] = ["threw" => false, "value" => $value, "message" => ""];
  } catch (Throwable $e) {
    $out[] = ["threw" => true, "value" => null, "message" => $e->getMessage()];
  }
}
echo json_encode($out);
`;try{await r.run(a);let e=i.trim();return e?JSON.parse(e):{error:`PHP produced no result.`}}catch(e){return{error:`PHP could not run this file (${e instanceof Error?e.message:String(e)}).`}}}var h=null;async function g(e){return h||=(async()=>(e?await o(`@6over3/zeroperl-ts`):await import(a)).ZeroPerl.create())().catch(e=>{throw h=null,e}),h}function _(e,t){return typeof t==`boolean`?e.createBool(t):typeof t==`number`?Number.isInteger(t)?e.createInt(t):e.createDouble(t):typeof t==`string`?e.createString(t):e.createString(t==null?``:JSON.stringify(t))}async function v(e,t,n){let r;try{r=await g(n),await r.reset()}catch(e){return{error:`Perl could not start (${e instanceof Error?e.message:String(e)}).`}}let i=await r.eval(`${e}\n1;\n`);if(!i.success){let e=i.error||`Perl could not load this file.`;return t.length?t.map(()=>({loadError:e})):[{loadError:e}]}let a=[];for(let e of t){let t=e.args.map(e=>_(r,e));try{let n=await r.call(e.fn,t,`scalar`);if(!n)a.push({missing:!0});else{let e=n.project();n.dispose(),a.push({threw:!1,value:e,message:``})}}catch(e){let t=e instanceof Error?e.message:String(e);/undefined subroutine|can't find/i.test(t)?a.push({missing:!0}):a.push({threw:!0,value:null,message:t})}finally{for(let e of t)e.dispose()}}return a}async function y(n,r){let i=await t(()=>import(`./fengari-DJOpdhMt.js`).then(t=>e(t.default,1)),__vite__mapDeps([0,1,2]),import.meta.url),a=i.lua?i:i.default,o=a.lua,s=a.lauxlib,c=a.lualib,l=s.luaL_newstate();c.luaL_openlibs(l);try{if(s.luaL_dostring(l,a.to_luastring(n))!==o.LUA_OK){let e=a.to_jsstring(o.lua_tostring(l,-1));return r.length?r.map(()=>({loadError:e})):[{loadError:e}]}let e=[];for(let t of r){if(o.lua_getglobal(l,a.to_luastring(t.fn)),!o.lua_isfunction(l,-1)){o.lua_pop(l,1),e.push({missing:!0});continue}for(let e of t.args)typeof e==`number`&&Number.isFinite(e)?o.lua_pushnumber(l,e):typeof e==`boolean`?o.lua_pushboolean(l,e):typeof e==`string`?o.lua_pushliteral(l,e):o.lua_pushnil(l);if(o.lua_pcall(l,t.args.length,1,0)!==o.LUA_OK){e.push({threw:!0,value:null,message:a.to_jsstring(o.lua_tostring(l,-1))}),o.lua_pop(l,1);continue}let n=o.lua_type(l,-1),r=null;n===o.LUA_TBOOLEAN?r=!!o.lua_toboolean(l,-1):n===o.LUA_TNUMBER?r=o.lua_tonumber(l,-1):n===o.LUA_TSTRING?r=a.to_jsstring(o.lua_tostring(l,-1)):n===o.LUA_TNIL&&(r=null),o.lua_pop(l,1),e.push({threw:!1,value:r,message:``})}return e}finally{o.lua_close(l)}}async function b(e,t,n,r){return e===`lua`?y(t,n):e===`ruby`?f(t,n,r):e===`php`?m(t,n,r):e===`perl`?v(t,n,r):{error:`Python is started separately.`}}export{b as runForeign};