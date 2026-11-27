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

https://priyamsinghjhs.github.io/foundry/

A push to `main` rebuilds that site. `tech_foundry.com` is not a registered domain, so it is not attached. After the name is registered, point it at GitHub Pages with these A records, then set the custom domain in the repo settings:

- `185.199.108.153`
- `185.199.109.153`
- `185.199.110.153`
- `185.199.111.153`

## Use it

- **Built-in sheet** casts the modules shipped in the tool.
- **Local module** reads a JavaScript file and a tests JSON file from this device, or pasted text. `Load sample` fills both and casts them.
- **Git repo** reads a public GitHub repository in the browser. The cast still runs on this device.

Add this `foundry.json` at the repository root:

```json
{
  "name": "Quota",
  "source": "examples/quota.js",
  "tests": "examples/quota.tests.json"
}
```

`source` is the module. `tests` is the tests JSON. You can also paste the two paths in the form instead of a manifest. This repository is a working example: `https://github.com/priyamsinghjhs/foundry`.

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
