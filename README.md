# Foundry

A browser task factory. It runs on the phone, laptop, or desktop that opens it. Source and tests stay on that device. There is no account and no model API.

The cast locks a green module, breaks it with a deterministic edit, and keeps the task only when hidden tests fail before the reference patch and pass after it. Families: bug fix, feature, test generation, API migration, security repair.

## Run from this folder

```bash
cd foundry
npm install
npm run dev
```

Open the address the command prints. `npm run build && npm start` serves the static build.

## GitHub Pages

This repo deploys `dist/` to GitHub Pages on every push to `main`.

https://priyamsinghjhs.github.io/foundry/

The first deploy needs GitHub Pages set to **GitHub Actions** (Settings → Pages → Source). After that, pushes publish themselves.

## Use it

- **Built-in sheet** casts the modules shipped in the tool.
- **Local module** reads a JavaScript file and a tests JSON file from this device, or pasted text. `Load sample` fills both and casts them.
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
