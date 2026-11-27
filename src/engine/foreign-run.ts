import type { CallResult } from "./languages.ts";

type Call = { id: string; fn: string; args: unknown[] };

const RUBY_JS = "https://cdn.jsdelivr.net/npm/@ruby/wasm-wasi@2.10.1/dist/browser/+esm";
const RUBY_WASM = "https://cdn.jsdelivr.net/npm/@ruby/4.0-wasm-wasi@2.10.1/dist/ruby+stdlib.wasm";
const PHP_WEB = "https://cdn.jsdelivr.net/npm/php-wasm@0.2.0/PhpWeb.mjs";
const PERL_JS = "https://cdn.jsdelivr.net/npm/@6over3/zeroperl-ts@1.0.10/+esm";

function nodeImport(specifier: string): Promise<Record<string, unknown>> {
  const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<Record<string, unknown>>;
  return load(specifier);
}

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === "function") return btoa(binary);
  return Buffer.from(text, "utf8").toString("base64");
}

function outputText(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.filter((item) => typeof item === "string").join("");
  return "";
}

let rubyReady: Promise<{ eval: (code: string) => { toString: () => string } }> | null = null;
let rubyNames: string[] = [];

async function rubyVm(node: boolean) {
  if (!rubyReady) {
    rubyReady = (async () => {
      if (node) {
        const fs = (await nodeImport("node:fs/promises")) as { readFile: (path: string) => Promise<Buffer> };
        const mod = (await nodeImport("node:module")) as { createRequire: (url: string) => { resolve: (id: string) => string } };
        const ruby = (await nodeImport("@ruby/wasm-wasi/dist/node")) as {
          DefaultRubyVM: (wasm: BufferSource) => Promise<{ vm: { eval: (code: string) => { toString: () => string } } }>;
        };
        const require = mod.createRequire(import.meta.url);
        const binary = await fs.readFile(require.resolve("@ruby/4.0-wasm-wasi/dist/ruby+stdlib.wasm"));
        const wasm = await WebAssembly.compile(binary);
        return (await ruby.DefaultRubyVM(wasm)).vm;
      }
      const ruby = (await import(/* @vite-ignore */ RUBY_JS)) as {
        DefaultRubyVM: (wasm: BufferSource) => Promise<{ vm: { eval: (code: string) => { toString: () => string } } }>;
      };
      const response = await fetch(RUBY_WASM);
      if (!response.ok) throw new Error(`Ruby runtime download failed (${response.status}).`);
      const wasm = await WebAssembly.compileStreaming(response);
      return (await ruby.DefaultRubyVM(wasm)).vm;
    })().catch((error) => {
      rubyReady = null;
      throw error;
    });
  }
  return rubyReady;
}

async function runRuby(source: string, calls: Call[], node: boolean): Promise<CallResult[] | { error: string }> {
  let vm: { eval: (code: string) => { toString: () => string } };
  try {
    vm = await rubyVm(node);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `Ruby could not start (${message}).` };
  }
  for (const name of rubyNames) {
    try {
      vm.eval(
        `method = :${name}\nObject.send(:undef_method, method) if Object.private_method_defined?(method) || Object.method_defined?(method)`,
      );
    } catch {
      /* the next program defines its own methods */
    }
  }
  rubyNames = [...source.matchAll(/^def\s+([A-Za-z_]\w*)/gm)].map((match) => match[1]);
  const payload = base64(JSON.stringify({ source, tests: calls }));
  const program = `
require "json"
req = JSON.parse("${payload}".unpack1("m"))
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
`;
  try {
    return JSON.parse(vm.eval(program).toString()) as CallResult[];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return calls.length
      ? calls.map(() => ({ loadError: message }))
      : [{ loadError: message }];
  }
}

type PhpLike = { onoutput: ((event: { detail?: unknown }) => void) | null; run: (code: string) => Promise<unknown> };

async function newPhp(node: boolean): Promise<PhpLike> {
  if (node) {
    const mod = (await nodeImport("php-wasm/PhpNode")) as { PhpNode: new () => PhpLike };
    return new mod.PhpNode();
  }
  const mod = (await import(/* @vite-ignore */ PHP_WEB)) as { PhpWeb: new () => PhpLike };
  return new mod.PhpWeb();
}

async function runPhp(source: string, calls: Call[], node: boolean): Promise<CallResult[] | { error: string }> {
  let php: PhpLike;
  try {
    php = await newPhp(node);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `PHP could not start (${message}).` };
  }
  let printed = "";
  php.onoutput = (event) => {
    printed += outputText(event.detail);
  };
  const payload = base64(JSON.stringify({ source, tests: calls }));
  const program = `<?php
$req = json_decode(base64_decode("${payload}"), true);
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
`;
  try {
    await php.run(program);
    const text = printed.trim();
    if (!text) return { error: "PHP produced no result." };
    return JSON.parse(text) as CallResult[];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `PHP could not run this file (${message}).` };
  }
}

type PerlValue = { project: () => unknown; dispose: () => void };
type PerlVm = {
  eval: (code: string) => Promise<{ success: boolean; error?: string }>;
  call: (name: string, args: PerlValue[], context: "scalar") => Promise<PerlValue | null>;
  reset: () => Promise<void>;
  createInt: (value: number) => PerlValue;
  createDouble: (value: number) => PerlValue;
  createString: (value: string) => PerlValue;
  createBool: (value: boolean) => PerlValue;
  dispose: () => void;
};

let perlReady: Promise<PerlVm> | null = null;

async function perlVm(node: boolean): Promise<PerlVm> {
  if (!perlReady) {
    perlReady = (async () => {
      const mod = node
        ? ((await nodeImport("@6over3/zeroperl-ts")) as { ZeroPerl: { create: () => Promise<PerlVm> } })
        : ((await import(/* @vite-ignore */ PERL_JS)) as { ZeroPerl: { create: () => Promise<PerlVm> } });
      return mod.ZeroPerl.create();
    })().catch((error) => {
      perlReady = null;
      throw error;
    });
  }
  return perlReady;
}

function perlArg(perl: PerlVm, value: unknown): PerlValue {
  if (typeof value === "boolean") return perl.createBool(value);
  if (typeof value === "number") return Number.isInteger(value) ? perl.createInt(value) : perl.createDouble(value);
  if (typeof value === "string") return perl.createString(value);
  return perl.createString(value == null ? "" : JSON.stringify(value));
}

async function runPerl(source: string, calls: Call[], node: boolean): Promise<CallResult[] | { error: string }> {
  let perl: PerlVm;
  try {
    perl = await perlVm(node);
    await perl.reset();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `Perl could not start (${message}).` };
  }
  const loaded = await perl.eval(`${source}\n1;\n`);
  if (!loaded.success) {
    const message = loaded.error || "Perl could not load this file.";
    return calls.length ? calls.map(() => ({ loadError: message })) : [{ loadError: message }];
  }
  const results: CallResult[] = [];
  for (const call of calls) {
    const args = call.args.map((arg) => perlArg(perl, arg));
    try {
      const value = await perl.call(call.fn, args, "scalar");
      if (!value) results.push({ missing: true });
      else {
        const projected = value.project();
        value.dispose();
        results.push({ threw: false, value: projected, message: "" });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/undefined subroutine|can't find/i.test(message)) results.push({ missing: true });
      else results.push({ threw: true, value: null, message });
    } finally {
      for (const arg of args) arg.dispose();
    }
  }
  return results;
}

type LuaState = Record<string, never>;

async function runLua(source: string, calls: Call[]): Promise<CallResult[] | { error: string }> {
  const loaded = await import("fengari");
  const fengari = (loaded.lua ? loaded : (loaded as { default?: typeof loaded }).default) as {
    lua: Record<string, unknown>;
    lauxlib: Record<string, unknown>;
    lualib: Record<string, unknown>;
    to_luastring: (value: string) => unknown;
    to_jsstring: (value: unknown) => string;
  };
  const lua = fengari.lua as {
    LUA_OK: number;
    LUA_TNIL: number;
    LUA_TBOOLEAN: number;
    LUA_TNUMBER: number;
    LUA_TSTRING: number;
    lua_type: (L: LuaState, index: number) => number;
    lua_pcall: (L: LuaState, args: number, results: number, msgh: number) => number;
    lua_getglobal: (L: LuaState, name: unknown) => number;
    lua_pushnumber: (L: LuaState, value: number) => void;
    lua_pushboolean: (L: LuaState, value: boolean) => void;
    lua_pushliteral: (L: LuaState, value: string) => void;
    lua_pushnil: (L: LuaState) => void;
    lua_toboolean: (L: LuaState, index: number) => boolean | number;
    lua_tonumber: (L: LuaState, index: number) => number;
    lua_tostring: (L: LuaState, index: number) => unknown;
    lua_pop: (L: LuaState, n: number) => void;
    lua_close: (L: LuaState) => void;
    lua_isfunction: (L: LuaState, index: number) => boolean;
  };
  const lauxlib = fengari.lauxlib as {
    luaL_newstate: () => LuaState;
    luaL_dostring: (L: LuaState, code: unknown) => number;
  };
  const lualib = fengari.lualib as { luaL_openlibs: (L: LuaState) => void };
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  try {
    if (lauxlib.luaL_dostring(L, fengari.to_luastring(source)) !== lua.LUA_OK) {
      const message = fengari.to_jsstring(lua.lua_tostring(L, -1));
      return calls.length ? calls.map(() => ({ loadError: message })) : [{ loadError: message }];
    }
    const results: CallResult[] = [];
    for (const call of calls) {
      lua.lua_getglobal(L, fengari.to_luastring(call.fn));
      if (!lua.lua_isfunction(L, -1)) {
        lua.lua_pop(L, 1);
        results.push({ missing: true });
        continue;
      }
      for (const arg of call.args) {
        if (typeof arg === "number" && Number.isFinite(arg)) lua.lua_pushnumber(L, arg);
        else if (typeof arg === "boolean") lua.lua_pushboolean(L, arg);
        else if (typeof arg === "string") lua.lua_pushliteral(L, arg);
        else lua.lua_pushnil(L);
      }
      if (lua.lua_pcall(L, call.args.length, 1, 0) !== lua.LUA_OK) {
        results.push({ threw: true, value: null, message: fengari.to_jsstring(lua.lua_tostring(L, -1)) });
        lua.lua_pop(L, 1);
        continue;
      }
      const kind = lua.lua_type(L, -1);
      let value: unknown = null;
      if (kind === lua.LUA_TBOOLEAN) value = Boolean(lua.lua_toboolean(L, -1));
      else if (kind === lua.LUA_TNUMBER) value = lua.lua_tonumber(L, -1);
      else if (kind === lua.LUA_TSTRING) value = fengari.to_jsstring(lua.lua_tostring(L, -1));
      else if (kind === lua.LUA_TNIL) value = null;
      lua.lua_pop(L, 1);
      results.push({ threw: false, value, message: "" });
    }
    return results;
  } finally {
    lua.lua_close(L);
  }
}

export async function runForeign(
  lang: "python" | "ruby" | "php" | "lua" | "perl",
  source: string,
  calls: Call[],
  node: boolean,
): Promise<CallResult[] | { error: string }> {
  if (lang === "lua") return runLua(source, calls);
  if (lang === "ruby") return runRuby(source, calls, node);
  if (lang === "php") return runPhp(source, calls, node);
  if (lang === "perl") return runPerl(source, calls, node);
  return { error: "Python is started separately." };
}
