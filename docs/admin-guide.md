# Administration guide

For people who install Grocery Lot Occupancy on computers they manage.

## Installers and updates

Releases are published on GitHub with checksums, an SBOM and a build
provenance attestation. The builds are **not code-signed** yet: macOS and
Windows warn at the first start.

```bash
gh attestation verify <file> --repo JanisKre/Grocery-lot-occupancy
```

The app looks for a new release at start and once a day. On Windows it can
download and install it; on macOS it links to the release page. Switch the
check off with `updateChecks: false` if you roll out versions yourself.

## Policy file

One JSON file, read once at start, sets rules for all users of a computer. A
value in it beats the user's setting, and the settings page shows the control
as locked.

| System | Path |
| --- | --- |
| macOS | `/Library/Application Support/Grocery Lot Occupancy/policy.json` |
| Windows | `%ProgramData%\Grocery Lot Occupancy\policy.json` |
| Linux | `/etc/grocery-lot-occupancy/policy.json` |

On macOS and Linux the file must belong to root and must not be writable by
group or others, or it is ignored. On Windows the permissions of the folder
must keep standard users out. Limit: 64 KB. A file with an error is ignored
as a whole and the reason is logged.

| Key | Values | Effect |
| --- | --- | --- |
| `version` | `1` | version of the file format |
| `updateChecks` | `true`, `false` | `false`: no check for new versions |
| `ai.mode` | `off`, `local-only`, `allowed-hosts` | which AI servers the assistant may use |
| `ai.allowedHosts` | host names | the servers for `allowed-hosts` |
| `priceProvider` | `true`, `false` | `false`: share prices only from files |
| `environmentKeys` | `true`, `false` | `false`: ignore API keys in environment variables |
| `geocoding.nominatimUrl`, `geocoding.photonUrl` | HTTPS addresses | your own servers for address search |
| `geocoding.cacheDays` | 1–30 | how long answers are kept |
| `allowedHosts` | host names | more servers for map images |
| `proxy.authServerAllowlist`, `proxy.authNegotiateDelegateAllowlist` | host patterns | who may receive integrated sign-in |
| `proxy.prompt` | `true`, `false` | `false`: refuse a proxy that asks for a password |

```json
{
  "version": 1,
  "updateChecks": false,
  "ai": { "mode": "local-only" },
  "priceProvider": false
}
```

## Network, proxy and TLS inspection

The app uses the system's proxy settings and certificate store, including a
company's own root certificate. Integrated sign-in (Kerberos, NTLM) works for
the servers you allow. A proxy that asks for a name and password gets a
prompt in the app; the password is kept in memory only.

The main process sends requests only to these servers
(`desktop-app/src/shared/egress-hosts.ts`) and to addresses set in the
settings or in the policy file:

| Purpose | Servers |
| --- | --- |
| Images, capture dates, archive | `server.arcgisonline.com`, `services.arcgisonline.com`, `wayback.maptiles.arcgis.com`, `metadata.maptiles.arcgis.com`, one folder on `s3-us-west-2.amazonaws.com`; NAIP from `imagery.nationalmap.gov` |
| Map background | `*.tile.openstreetmap.org`, `*.tile.opentopomap.org` |
| Parking areas and buildings | `overpass-api.de`, `lz4.overpass-api.de`, `overpass.kumi.systems`, `overpass.private.coffee`; if none answers, `vector.openstreetmap.org` |
| Address search | `photon.komoot.io`, `nominatim.openstreetmap.org` |
| Share prices, only with the user's key | `api.twelvedata.com` or `eodhd.com` |
| Assistant, only if set up | `api.openai.com`, `api.anthropic.com` or the address in the settings; `huggingface.co` to find local models |
| Updates | `api.github.com`, `github.com` |
| Detector download | `huggingface.co` and the storage it redirects to (`*.hf.co`) |

## Data on the computer

| What | Where |
| --- | --- |
| Watchlists, counted images, prices, study record, conversations | `lot-occupancy.db` in the user's data folder |
| Tiles and answers that can be fetched again | `lot-occupancy-cache.db` |
| Keys | the system's keychain |
| Log | rotating files, keys and tokens masked |

The database is not encrypted; use FileVault or BitLocker. The settings have
a backup, a restore and "Delete all data".
