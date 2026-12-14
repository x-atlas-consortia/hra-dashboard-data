---
name: update-data
description: Update the HRA dashboard data. Runs scripts/10-data-queries.sh against the HRA KG (digital objects per organ, HRA growth, SOPs), checks the results, updates data/dashboards/data.yaml, and commits and deploys when asked. Can be run at any time, not only for releases. Use for "update the data" or "update the dashboard data".
disable-model-invocation: true
---

# Update HRA dashboard data

Run everything from the repo root. This can be run at any time. During a release it runs on the `hra-vX.Y`
branch of the `HRA vX.Y` PR; otherwise it runs on `main`. Ask the user which branch if it isn't clear.

Related skills: `/update-humanatlas-data` (once per release: `scripts/20-humanatlas-io-data.sh`) and
`/update-usage` (usage stats).

## 1. Check the setup

- The working tree is clean apart from the user's untracked scratch `.sql` files.
- **Endpoint.** `ENDPOINT=` in `scripts/10-data-queries.sh`. Before a release, use the local staging Blazegraph
  (`http://localhost:8080/blazegraph/namespace/kb/sparql`). Otherwise, use production
  (`https://lod.humanatlas.io/sparql`). Ask the user if it isn't clear. Check that it responds:
  `curl -s -o /dev/null -w '%{http_code}\n' "$ENDPOINT?query=ASK%7B%7D"`
- **Zenodo.** Check whether Zenodo is reachable:
  `curl -s -o /dev/null -w '%{http_code}\n' "https://zenodo.org/api/communities/ef4a7af8-55bb-4304-9ea4-80c5186236c9/records?q=&sort=newest&page=1&size=25"`.
  If it returns 403 ("unusual traffic from your network"), the script keeps the existing `hra-growth.sop.csv` and
  prints a warning. Tell the user that the SOP list isn't refreshed.

## 2. Back up the outputs and run the script

Copy `data/data` to a `mktemp -d` folder so you can diff against it. Then run the script in the background (about
8 min):

```bash
bash scripts/10-data-queries.sh > $B/run10.log 2>&1; echo "10 exit=$?"
```

Wait for the background-task notification; don't poll. Check the log for the Zenodo warning.

## 3. Check the results

Diff each output in `data/data/` against the backup:

- **Growth deltas** (`hra-growth.csv`, `hra-growth.atlas.csv`). A new release adds rows dated with its release
  date. Negative deltas for anatomical structures or biomarkers can be real, because `ASCTB-TEMP_*` IDs get
  replaced by UBERON, HGNC or CL IDs. Confirm it by listing terms in the new collection but not the old one, and
  vice versa:
  `GRAPH <https://purl.humanatlas.io/collection/hra/vX.Y> { ?term ccf:ccf_asctb_type ?type }`.
  Group them by IRI namespace. Flag any temporary IDs whose label looks like an ID (e.g. "HGNC:1706").
- **Digital object membership.** Compare the members of `collection/hra/vX.Y` in the `https://lod.humanatlas.io`
  graph (`prov:hadMember`), grouped by type (`asct-b`, `omap`, `2d-ftu`, ...), with the previous release. Ask the
  user about removed or consolidated objects (in v2.6, the pancreas FTUs were consolidated, which was intended).
- **`digital-objects-per-organ.csv`.** No organ should appear under two names. Duplicates come from an organ with
  several `ccf_pref_label`s (e.g. "urinary bladder" and "bladder organ"), or from an OMAP listing a general and a
  specific organ (e.g. "tonsil" and "palatine tonsil"). The query already handles the known cases. For a new name
  variant, add it to the alias `REPLACE` list in `queries/sparql/data/digital-objects-per-organ.rq`. The OMAP total
  here can be higher than the number of OMAPs, because OMAPs that cover several organs are counted once per organ.
- **Experts** (`hra-growth.experimental.csv`). Small changes in older dates come from corrected ORCIDs upstream.
  Mention them but don't fix them here.
- **Reordering only.** If a file only has rows in a different order (often `hra-growth.experimental.csv`), check
  that the sorted files are equal and run `git checkout --` to keep the diff clean.

Report findings to the user before changing queries. Upstream data problems should be fixed in hra-kg, not
hidden here.

## 4. Update `data/dashboards/data.yaml`

Calculate every card from current data. If a number can't be reproduced, say so; don't guess. If a card's source
hasn't changed, leave it.

| Card | Source |
| --- | --- |
| `Digital Objects in HRA vX.Y` (title) | latest release in `hra-growth.atlas.csv` |
| ASCT+B Tables | total of the `ASCT+B Table` rows in `data/data/digital-objects-per-organ.csv` (v2.6: 37) |
| OMAP Tables | `OMAPs` for the latest release in `hra-growth.atlas.csv` (v2.6: 43) |
| FTU Illustrations | `2D FTU illustrations` for the latest release in `hra-growth.atlas.csv`, without the crosswalk (v2.6: 27) |
| 3D Anatomical Structure Models | the grlc query `hra/as-3d-cnt.rq` from `hubmapconsortium/ccf-grlc` (`gh api repos/hubmapconsortium/ccf-grlc/contents/hra/as-3d-cnt.rq`), run against the endpoint (v2.6: 1473) |
| Blood Vessel Segment | `vascular-geometry` members of the latest release (v2.6: 1) |
| SOPs | data rows in `data/data/hra-growth.sop.csv` (Zenodo) |
| Nodes / Edges / Size | `../hra-kg/dist/high-level-stats.csv` from the **production** hra-kg build. Don't use Blazegraph's own stats (`blazegraph.high-level-stats.tsv`), which are counted differently. If the file isn't there or hasn't changed, ask the user or leave the numbers |
| Terms added to Uberon / CL | `terms_added` in `data/humanatlas.io/ontology-additions.csv`, which `/update-humanatlas-data` produces. Leave them unchanged if that file hasn't been refreshed. PCL has no query: leave it unchanged |

When the ontology counts change, add rows to `data/data/ontology-terms-added.csv`. This file holds
**increments**; the chart adds them up. For each ontology, add one row dated with the release date (e.g.
`2026-12-15`, the same date as in `hra-growth.atlas.csv`). Its count is the new total minus the current sum of that
ontology's counts, so the running totals match the cards. Keep the rows grouped by ontology.

## 5. Commit and push (only when the user asks)

Commit `data/data/` and `data/dashboards/data.yaml` on the agreed branch and push. Leave the user's untracked
`.sql` files out. During a release, update the `HRA vX.Y` PR description with a dashboard card table (old value,
new value, source of each number).

## 6. Deploy (only when the user asks)

`scripts/80-deploy.sh` syncs `data/` to `s3://cdn-humanatlas-io/hra-dashboard-data/` with `--delete`. Run it from
an up-to-date `main` after the changes are merged:

1. Dry run: `aws s3 sync --delete --dryrun ./data/ s3://cdn-humanatlas-io/hra-dashboard-data/`. Show the uploads
   and **stop if anything would be deleted** that the user hasn't approved.
2. `bash scripts/80-deploy.sh`.
3. Check: a second dry run should print nothing, and
   `curl -s https://cdn.humanatlas.io/hra-dashboard-data/dashboards/data.yaml` should show the new numbers.

## 7. Work log

Add a short bullet to `~/work-logs/YYYY-MM-DD.md` for each step (prefix `**hra-dashboard-data**:`), including
blockers such as Zenodo 403.
