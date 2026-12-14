---
name: update-humanatlas-data
description: Update the humanatlas.io data for a new HRA release. Runs scripts/20-humanatlas-io-data.sh against the HRA KG (reference organs, FTU illustrations, AS per organ, ASCT+B and OMAP release tables, FTU cell counts, ontology additions), checks the results against the previous release, and commits, opens or updates the release PR and merges when asked. Run once per release. Use for "update the humanatlas.io data" or a new HRA release (e.g. v2.7).
disable-model-invocation: true
---

# Update humanatlas.io data for a release

Run everything from the repo root. This runs once per release, on a branch named `hra-vX.Y`. The work goes into
one PR titled `HRA vX.Y` (e.g. PR #39 for v2.6), which is squash-merged into `main` with the title `HRA vX.Y`.

Related skills: `/update-data` (dashboard data, run more often; it also uses `ontology-additions.csv` from this
skill) and `/update-usage` (usage stats).

## 1. Check the setup

- The working tree is clean apart from the user's untracked scratch `.sql` files. Create or check out the
  `hra-vX.Y` branch.
- **Endpoint.** `ENDPOINT=` in `scripts/20-humanatlas-io-data.sh`. Before the release, use the local staging
  Blazegraph (`http://localhost:8080/blazegraph/namespace/kb/sparql`). After it, use production. Ask the user if
  it isn't clear. Check that it responds:
  `curl -s -o /dev/null -w '%{http_code}\n' "$ENDPOINT?query=ASK%7B%7D"`

## 2. Back up the outputs and run the script

Copy `data/humanatlas.io` to a `mktemp -d` folder so you can diff against it. Then run the script in the background
(about 10 min):

```bash
bash scripts/20-humanatlas-io-data.sh > $B/run20.log 2>&1; echo "20 exit=$?"
```

Wait for the background-task notification; don't poll. The script ends with a `sed` that rewrites staging CDN
URLs (`cdn.humanatlas.io/hra-kg--staging/`) to the production path (`cdn.humanatlas.io/digital-objects/`).

## 3. Check the results against the previous release

For each output, compare the rows and distinct URLs with the backup, list what was added or removed by name
(strip the `/vX.Y` suffix), and check for empty columns. Check these things that went wrong in v2.6:

- **Staging CDN URLs.** `grep -rc hra-kg--staging data/humanatlas.io` should find nothing. New assets return 404
  on the production CDN until the release is deployed, which is expected.
- **`as-per-organ.csv`.** There should be one row per ref-organ URL, with counts equal to the number of distinct
  structures. Duplicates or doubled counts come from an organ with several `ccf_pref_label`s (e.g. "urinary
  bladder" and "bladder organ", or "Uterus" and "uterus"). The query picks one label per organ (a pref label
  matching `rdfs:label`, then any pref label, then `rdfs:label`). Check suspicious counts with a
  `COUNT(DISTINCT ?structure)` query.
- **`omaps-release.csv`.** There should be one row per OMAP. OMAPs that cover several organs have their organs
  joined by `, `, listed alphabetically (built from MIN/MAX, which only works for up to two organs). The query drops
  a general organ when a more specific one is also listed (e.g. "tonsil" and "palatine tonsil"). In Blazegraph,
  write that kind of filter as `OPTIONAL { ... } FILTER(!BOUND(?x))`, because `FILTER NOT EXISTS` with outer
  variables doesn't match.
- **`asctb-release.csv`.** New tables are expected. A table that disappears needs explaining.
- **`ref-organs.csv` / `ftu-illustrations.csv`.** Each organ and FTU gets one extra row for the new release
  version, which is expected. Check that new FTUs and organs are listed and that removed ones were intended
  (ask the user).
- **`ontology-additions.csv`.** Uberon and CL `terms_added` and `axioms_added` (terms tagged `added_by_HRA`)
  should not go down. These numbers feed the Ontologies Extended cards in `/update-data`.
- **`ftu-cell-counts.csv`.** Changes should match FTU or ASCT+B changes in the release.
- **Reordering only.** If a file only has rows in a different order, check that the sorted files are equal and
  run `git checkout --` to keep the diff clean.

Report findings to the user before changing queries. Upstream data problems should be fixed in hra-kg, not
hidden here.

## 4. Commit, PR and merge (only when the user asks)

- Commit `data/humanatlas.io/` and any query changes to `hra-vX.Y` and push. Leave the user's untracked `.sql`
  files out.
- Open the `HRA vX.Y` PR against `main`, or update its description. List the query fixes, a v-previous vs vX.Y
  table of changes in digital objects, and known upstream issues.
- Merge only when asked: `gh pr merge N --squash --subject "HRA vX.Y" --match-head-commit <full sha>`.
  Afterwards, check out `main`, pull, and delete the branch. A squash merge needs `git branch -D`; first check
  that `git diff main hra-vX.Y` is empty and nothing is unpushed. Delete the remote branch only when asked.

## 5. Deploy (only when the user asks)

Deploy from an up-to-date `main` after the merge, the same way as in `/update-data`. Dry run first with
`aws s3 sync --delete --dryrun ./data/ s3://cdn-humanatlas-io/hra-dashboard-data/` and stop if anything would be
deleted that the user hasn't approved. Then run `bash scripts/80-deploy.sh`, and check that a second dry run
prints nothing.

## 6. Work log

Add a short bullet to `~/work-logs/YYYY-MM-DD.md` for each step (prefix `**hra-dashboard-data**:`).
