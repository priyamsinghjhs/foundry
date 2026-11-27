# Foundry

A browser task factory. It runs on the phone, laptop, or desktop that opens it. Source and tests stay on that device. There is no account and no model API.

The cast locks a green module, breaks it with a deterministic edit, and keeps the task only when hidden tests fail before the reference patch and pass after it. Families: bug fix, feature, test generation, API migration, security repair.

## Run from this folder

```bash
npm install
npm run dev
```

Open the address the command prints. `npm run build && npm start` serves the static build.

## Site

Use this address:

https://priyamsinghjhs.github.io/foundry/

A push to `main` rebuilds that site. Do not use `tech_foundry.com`. That name is not registered, so every browser will report `DNS_PROBE_FINISHED_NXDOMAIN` for it. No setting in this repository can change that.

## Use it

- **Built-in sheet** casts the modules shipped in the tool.
- **Local module** reads a JavaScript file and a tests JSON file from this device, or pasted text. `Load sample` fills both and casts them.
- **Git repo** needs only the repository link. Foundry reads JavaScript, TypeScript, Python, Ruby, PHP, Lua, and Perl from the files. JavaScript and TypeScript run in the page. Python runs in the page through Pyodide, the open-source CPython WebAssembly build. Ruby, PHP, Lua, and Perl run through the open-source interpreter installed on the device. Paste a GitHub token only when the repository is private. The token stays in this browser and is sent only to GitHub.

- **Download git repo** saves a zip. Unzip it, then `git init` and commit. `tasks/*/solver/` is what a solver should see. `tasks/*/author/` is the oracle. Do not publish the author folder if the task must stay blind.

Tests JSON is an array, or an object with a `tests` array:

```json
{
  "name": "Quota",
  "tests": [
    { "id": "left", "fn": "quota", "args": [2, 10], "expect": { "kind": "value", "value": 8 } },
    { "id": "zero-limit", "fn": "quota", "args": [0, 0], "expect": { "kind": "throw", "includes": "limit" } }
  ]
}
```

The module can be plain functions or `exports.name = name`. The baseline must already pass. If it does not, Foundry refuses to lock it.
