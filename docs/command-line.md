# Without a window

For scripts and scheduled runs the app takes one command on its command
line, does it and exits. No window opens.

```
<app> --list-watchlists
<app> --count=<watchlist> [--redo]
<app> --replication=<watchlist> --out=<file.zip> [--include-pilot-only]
<app> --report=<watchlist> --out=<file.md> [--include-pilot-only]
```

`<app>` is the installed program, or `npx electron .` in `desktop-app/`
after `npm run build`. `<watchlist>` is an id from `--list-watchlists` or an
exact name.

| Command             | Does                                                                              |
| ------------------- | --------------------------------------------------------------------------------- |
| `--list-watchlists` | prints id, number of stores and name, tab-separated                               |
| `--count`           | what "Count cars" does: outlines, images, counts, store by store; prints progress |
| `--replication`     | writes the replication package (below)                                            |
| `--report`          | writes the report draft: reporting window, hindsight, fill as counted             |

Exit code 0: done. 1: failed, or a store failed while counting. 2: the
command could not be read, or the app is already open (quit it first; two
programs on one database would overwrite each other).

- A file that exists is not overwritten.
- Counts from the Esri archive are left out unless `--include-pilot-only` is
  given; they are for piloting and must not be published.
- Only the command line of the start itself is read. A watchlist file, a
  second start or the window cannot run a command.
- No command reads or writes returns of the held-out period.

## The replication package

A ZIP file, also under "Export":

| File                 | Content                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `images.csv`         | one row per image that enters a figure, in the input format of `research/measurement/fill.py`                       |
| `fiscal_periods.csv` | the days the fiscal quarters of these chains ended                                                                  |
| `firm_quarters.csv`  | the app's change in fill per chain and quarter, with pairs and standard error                                       |
| `manifest.json`      | app version, specification, detector, threshold, image sources, limitations, number of images, SHA-256 of the files |
| `README.txt`         | how to compute the result again                                                                                     |

It holds no prices, returns or reported figures. On the example watchlist
`fill.py` reproduces all 376 chain-quarters of `firm_quarters.csv` from
`images.csv` and `fiscal_periods.csv` (difference below 0.0001, the rounding of its output).
