# Security Policy

## Supported Versions

This project is pre-1.0 and under active development. Only the latest
version on the `main` branch is supported with security fixes.

| Version | Supported          |
| ------- | ------------------ |
| latest  | :white_check_mark: |
| older   | :x:                |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, use GitHub's private reporting feature:
[Report a vulnerability](https://github.com/JanisKre/Grocery-lot-occupancy/security/advisories/new)

If that isn't available, open a regular issue asking for a private contact
channel, without describing the vulnerability itself.

You can expect an initial response within a few days. This is a solo/small
open-source project maintained outside of working hours, so please be patient.

## Scope & Design Notes

Grocery Lot Occupancy is a **local, single-user Electron desktop app** —
there is no multi-tenant backend, no hosted server, and no user accounts.
Relevant security properties already in place:

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` in all
  renderer windows
- The renderer reaches Node **only** through channels explicitly exposed by
  the preload script (`window.api`)
- All IPC payloads are validated at the boundary with Zod
- IPC requests are accepted only from the top frame of the app's trusted
  `BrowserWindow` while it shows the app's own `app://bundle` page
- Renderer navigation and external links are restricted to approved origins
- Session permission requests, permission checks and device access are
  denied
- A link opens outside the app only as `https:` or `mailto:`. The sites
  the app itself links to (the project, the map's credit, the local model
  runtime, the price providers) open at once; any other address is shown
  in a native dialog of the main process first. A navigation of the window
  is stopped and opens nothing
- A restrictive Content Security Policy blocks object embeds, framing, and
  non-self scripts
- LLM provider API keys are stored via Electron's `safeStorage` (OS-keychain
  encrypted) — never written to disk in plaintext, never exposed to the
  renderer. On Linux without a keyring (Electron's `basic_text` fallback,
  a fixed password) the app refuses to store keys and tokens the user enters
- A stored AI key is bound to the origin it was saved for and is sent
  nowhere else: changing the base URL does not hand it to the new server.
  Vendor keys from the environment go only to the vendor's endpoint (or the
  one its `*_BASE_URL` variable names); the generic `LLM_API_KEY` goes to
  the address in `LLM_BASE_URL`, else only to a proxy on this computer or
  the provider's official endpoint. A key saved before keys were bound has
  no origin and is sent nowhere: it has to be entered once more. AI endpoints must
  use HTTPS unless they run on this computer
- The key of the share-price provider is kept the same way. That provider
  takes the key in the address, so its errors and the log never show the
  address
- Requests that carry a key or token (`Authorization`, `x-api-key`,
  `x-goog-api-key`) refuse redirects, so a redirect cannot forward the key
  to another host. Requests to a server that is not built into the app
  (own AI endpoint, Overpass or tile server, the policy's geocoders, a
  local model server) refuse redirects as well: such a server cannot send
  the main process on to this computer, a link-local address or the
  intranet. Responses of user-configured servers (AI, Overpass, own tile
  server) are size-limited: error and JSON bodies, each streamed line and
  the answer as a whole
- The main process and its workers send requests only to this computer,
  to the services built into the app, and to the addresses saved in the
  settings or the managed policy; beyond this computer only over HTTPS.
  The check sits in the one function every request passes
  (`fetchWithResilience`), so a service that forgot to validate an address
  cannot send to it. `src/shared/egress-hosts.ts` is the complete list of
  built-in hosts; a test fails when the code names a host that is not on
  it. Only redirects of a built-in service are followed (release assets,
  model files); requests that carry a key never follow one. A saved address
  names one host: a name with `*` in it allows nothing
- Images: the window's CSP allows `img-src https:` (for a user's own tile
  server), but the main process lets window requests through only to the
  basemap, Wayback and NAIP hosts and the configured tile servers, over
  HTTPS only and never as a WebSocket
  (`src/shared/renderer-image-hosts.ts`)
- Imported spreadsheets are read by the app's own reader
  (`src/main/services/io/xlsx-read.ts`, no third-party parser), in a
  separate `utilityProcess` with a memory cap and a timeout. It opens only
  the parts a workbook names for its sheets, strings and number formats,
  never formulas, macros, drawings or external links, and its XML reader
  refuses a document type declaration, so a file can define no entities.
  An XLSX package may hold 4,096 parts and unpack to 256 MiB in all, a
  sheet may spread over 10 million cells, a store list may have 100,000
  rows. Text files are read in time linear in their size
- Exported Excel files are written by the app's own writer: typed cells
  and no formulas; text a spreadsheet would run as one gets a quote in
  front
- The address of the user's own tile server is checked before each
  request: not this computer, not a link-local address (incl. the cloud
  metadata service, also written as an IPv4-mapped or NAT64 IPv6 address)
  and not a reserved range. The request follows no redirect and is
  size-limited; company intranets stay allowed. The check resolves the
  name itself, so a name server that answers differently a moment later
  (DNS rebinding) is not ruled out; HTTPS limits what that can reach.
  Every capture tile is size-limited
- Images from the network are decoded only as PNG, JPEG or WebP and up to
  4,096 × 4,096 pixels (`src/main/services/imagery/tile-image.ts`)
- The vehicle model is checked against the SHA-256 in its manifest before
  it is loaded, not only when it is downloaded; a file that fails is
  skipped
- Untrusted text in AI prompts (store names, notes, imported columns)
  cannot close or open the fences that mark it as data, however deeply the
  tags are nested (`src/shared/prompt-fence.ts`). The assistant only reads the open
  watchlist; it changes nothing and calls no tools outside the app
- Databases, their backups and the logs are owner-only (`0600`/`0700`);
  export file names are cleaned before they reach the save dialog
- What cannot be undone, or opens a new way out of the app, is confirmed
  once more in a native dialog of the main process, which the window can
  neither answer nor fake: "Delete all data", restoring a backup, opening
  the held-out period, emptying the AI log, and saving an address on a
  server the settings did not name before (AI endpoint, own tile or
  Overpass server). Declined, nothing is changed
- A backup is accepted for a restore only if it holds no trigger or view
  besides the app's own; the question before the restore names the servers
  its settings would make the app contact. The schema of a database file is
  not trusted (`trusted_schema = OFF`)
- Release builds have no developer tools and a minimal menu (no "Toggle
  Developer Tools", no "Force Reload"); no page may attach a `<webview>`
- The returns of the held-out period stay in the main process until the user
  opens it; the record of that cannot be changed, only removed together with
  all data
- Tables neutralise cells that a spreadsheet would run as a formula
- The local model provider only accepts loopback URLs (`localhost`,
  `127.0.0.0/8`, `[::1]`) and never sends an API key, so a cloud token cannot
  reach whatever listens on a local port. Ollama pulls accept only
  `hf.co/<owner>/<repo>:<quant>` references, validated at the IPC boundary
- Hugging Face model discovery sends only the search term to the public Hub
  API (`huggingface.co`); no token or watchlist data is transmitted
- ONNX model inference runs in a separate `utilityProcess`, isolated from the
  main IPC event loop
- Address search sends the typed text and the map centre to Photon
  (`photon.komoot.io`); lot outlines send the store's position to a public
  Overpass server or, if none answers, ask `vector.openstreetmap.org` for
  the map tiles around it (about 1.8 km wide each)

Hardening of the packaged app and its supply chain:

- All main-process and worker HTTP requests use Electron's `net.fetch`
  (Chromium's network stack), so the system proxy (PAC/WPAD, authenticating
  proxies) and the operating system's certificate store, including a
  company's TLS-inspection root, apply. Schemes other than HTTP(S) are
  refused, and requests carry no session cookies
- Electron fuses are set at packaging time: `RunAsNode`, `NODE_OPTIONS` and
  `--inspect` are disabled, the app loads only from `app.asar`, whose
  integrity is validated at start-up, the cookie store is encrypted, and
  `file://` has no extra privileges
- The UI is served from the app's own `app://bundle/` scheme, which reads
  only files below the built renderer folder and sends the Content Security
  Policy as a response header (with `frame-ancestors 'none'`)
- Updates come only from this repository's GitHub releases. On Windows,
  electron-updater verifies the installer's SHA-512 from the release's
  `latest.yml` before installing it; the builds are not code-signed yet, so
  there is no publisher check. Only an install from the NSIS installer
  updates itself; the machine-wide MSI package and unsigned macOS builds
  only link to the release page
- The local log file masks API keys (incl. Google `AIza…` and GitHub
  tokens), tokens, URL credentials and keys in query strings; diagnostics
  exports contain no watchlists (the log can name stores)
- CodeQL (GitHub default setup) and the OpenSSF Scorecard run on every
  push to `main` and weekly; every GitHub Action, including the ones an
  action uses itself, is locked to a commit in
  `.github/workflows/actions.lock`, and the repository only allows
  GitHub-owned actions and the Scorecard action, with pinning enforced
- Actions policies (`.github/actions-policies/`) limit which events start a
  workflow and let only admins start the release, model and maintenance
  workflows
- Dependencies: CI and release builds install with `npm ci
  --ignore-scripts` from lockfiles and run `npm audit signatures` (registry
  signatures and provenance attestations) and `npm audit`; Dependabot
  offers version updates once they are a week old, except Electron, whose
  Chromium and V8 security backports come without that wait, and a weekly
  workflow fails when a newer Electron of the same major is out. The model
  publishing job installs its Python tools only from a hash-pinned lock
  (`training/requirements-publish.txt`, `--require-hashes`)
- Repository controls, checked against the GitHub rulesets API on
  2026-12-14 (the reviewed copies are in
  [`.github/rulesets/`](.github/rulesets/README.md)): the repository is
  public and four rulesets are active. "Main: integrity" (no bypass for
  anyone) blocks force-pushes and deletion of `main` and requires a linear
  history; "Release tags: immutable" (no bypass) stops `v*` and `model-*`
  tags from being moved or deleted; "Protect release tags" lets only admins
  create them; "Main: review and CI" requires a pull request with
  code-owner approval, the CI checks and CodeQL results, **with a bypass
  for repository admins**: the maintainer pushes to `main` directly, so
  review and CI gates do not bind the maintainer's own commits (CI still
  runs on every push). Releases are immutable once published, and the
  `release` environment needs the maintainer's approval before a release
  is published. Secret scanning with push protection, Dependabot security
  updates and private vulnerability reporting are switched on
- Managed deployments: a root/administrator-owned policy file can switch AI
  off or restrict it to listed hosts, forbid the share-price provider and API
  keys from environment variables, stop update checks and replace the public
  geocoders ([admin guide](docs/admin-guide.md#policy-file)). On macOS and
  Linux the app ignores a policy file that is not owned by root or is
  writable by group or others; on Windows the folder's ACL must keep
  standard users out
- Proxies: integrated authentication (NTLM, Kerberos, Negotiate) is left to
  Chromium. A Basic or Digest proxy challenge gets a prompt in the app
  window (pushed over its own channel, answered once over a Zod-validated
  IPC call from the app's main frame, refused on cancel or after two
  minutes). A window in the background still asks: it is not focused by
  force, it flashes in the taskbar or bounces in the Dock, so a running
  count can sign in. Without any app window the challenge is refused.
  The password is never
  stored on disk or logged; "remember for this session" keeps it in the
  main process's memory until quit. The policy's `proxy.prompt: false`
  refuses such challenges without a prompt
- Keys stay out of the repository at three points: a pre-commit hook
  (`.githooks/pre-commit`, gitleaks or a built-in key check), GitHub secret
  scanning with push protection, and a gitleaks scan of the whole history
  in CI (`.gitleaks.toml`). A key that reached a commit is revoked at the
  provider and replaced; removing it from the history is not enough, since
  public repositories are scanned for keys within minutes

## Known limitations

- **Builds are not code-signed.** The Windows updater checks the installer
  against the SHA-512 in the same GitHub release, so whoever controls the
  maintainer's GitHub account (or the release workflow) can ship an update.
  Until Windows code signing and macOS notarization are in place, that
  account needs a phishing-resistant second factor (passkey or security
  key); release tags can only be created by admins ("Protect release tags"
  ruleset, active) and can be neither moved nor deleted ("Release tags:
  immutable", active, no bypass), a release is published
  only after the maintainer approves it and is immutable from then on (tag
  and assets are locked). Before publishing, the workflow holds every asset
  of the draft against the checksums its own build kept as a workflow
  artifact and verifies each installer's attestation, so an asset exchanged
  in the draft stops the release. Only a version tag is built for
  publishing, and every release carries checksums, an SBOM and a
  build-provenance attestation (`gh attestation verify <file> --repo
JanisKre/Grocery-lot-occupancy --signer-workflow
JanisKre/Grocery-lot-occupancy/.github/workflows/release.yml --source-ref
refs/tags/<tag>`; see docs/admin-guide.md). Once a certificate exists, set
  `win.signtoolOptions.publisherName` in `electron-builder.json` so
  electron-updater also checks the publisher.
- The local database is not encrypted beyond the OS keychain secrets; it
  holds watchlists, prices and, while the AI log is on, full AI prompts.
  Full-disk encryption (FileVault, BitLocker) protects it at rest.

- The local helper servers of the training pipeline (`training/studio.py`,
  `training/review.py`) are guarded against web pages (Host/Origin checks,
  a per-start token for changes), not against other programs running as
  the same user: those can already read and change the training data and
  the app's model folder directly.

Reports about missing multi-user auth, rate limiting, or similar are out of
scope by design — this is not a hosted, multi-tenant service.
