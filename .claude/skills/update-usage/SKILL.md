---
name: update-usage
description: Update the HRA usage stats. Rebuilds the Athena all_logs table and runs the usage queries (scripts/10-usage-queries.sh), then exports the logs (scripts/11x-export-usage-logs.sh), checks the results, updates data/dashboards/usage.yaml, and commits to main and deploys when asked. Use for "update the usage", "update usage stats", or a usage refresh.
disable-model-invocation: true
---

# Update HRA usage stats

Run everything from the repo root, on an up-to-date `main` (`git checkout main && git pull --ff-only`). The
working tree should be clean apart from the user's untracked scratch `.sql` files. Usage updates are committed
straight to `main` with the message `Update usage stats`.

Release data is a separate task: see the `/update-data` skill.

## 1. Run the scripts in order, never in parallel

`scripts/10-usage-queries.sh` first runs `src/usage/scripts/setup-athena-table.sh`. That script **deletes
`s3://hra-cdn-logs/all_logs` and rebuilds the Athena `all_logs` table** from the latest logs, then runs the usage
queries into `data/usage/*.csv`. `scripts/11x-export-usage-logs.sh` exports that same table with DuckDB to
`scratch/<yesterday>_hra-logs.parquet` and `.csv.gz` (about 3 GB and 4 GB). 11x must only start after script 10
has finished successfully.

Run both in one background command, with 11x gated on script 10's exit code:

```bash
L=$(mktemp -d); echo "logs=$L"
bash scripts/10-usage-queries.sh > $L/10.log 2>&1; e=$?; echo "10 exit=$e"
[ $e -eq 0 ] && { bash scripts/11x-export-usage-logs.sh > $L/11x.log 2>&1; echo "11x exit=$?"; }
```

The whole run takes about 15 min (script 10 about 1 min after the table rebuild, the 11x export about 13 min). Wait
for the background-task notification; don't poll. When reporting, say clearly that the scripts ran one after the
other.

## 2. Check the results

- Both exit codes are 0.
- The order is right. The `all_logs` objects (`aws s3 ls s3://hra-cdn-logs/all_logs/ --recursive`) are older than
  the `data/usage/*.csv` files, and those are older than the `scratch/*_hra-logs.*` files.
- `data/usage/time-period.csv` `end_date` is about yesterday.
- `data/usage/total-requests.csv`: all three totals (HRA-API, HRA Portal, HRA KG) went up compared with
  `git show HEAD:data/usage/total-requests.csv`.
- The other `data/usage/*.csv` files have grown, not shrunk. `top-referrers.csv` still has 10 rows with plausible
  counts.

## 3. SOP downloads

`node src/usage/sop-downloads.js` prints the total SOP downloads from Zenodo. If Zenodo returns 403 ("unusual
traffic from your network"), leave the `SOP downloads` count unchanged and tell the user.

## 4. Update `data/dashboards/usage.yaml`

| Field | Source |
| --- | --- |
| `HRA Requests` counts (HRA-API, HRA Portal, HRA KG) | `data/usage/total-requests.csv`. The label order in the CSV may differ from the yaml, so match by label |
| `HRA Requests` tooltip date (`... up to <Month D, YYYY>.`) | `end_date` in `data/usage/time-period.csv` |
| `SOP downloads` | step 3, if Zenodo works. Update the `HRA Resources` tooltip date only if the user also gives new manual numbers |
| VHMOOC students and hours, EBI OLS, NCBO BioPortal, NIH3D, BioArt | entered by hand from emails or other sources. Don't change them; ask the user if they have new numbers. If they do, update the `source` notes too (e.g. the OLS sum) and the `Ontology Requests` tooltip date |

## 5. Commit, push and deploy (only when the user asks)

1. `git add data/dashboards/usage.yaml data/usage/` and commit to `main` with the message `Update usage stats`
   (optionally list the new totals). Push.
2. Dry run: `aws s3 sync --delete --dryrun ./data/ s3://cdn-humanatlas-io/hra-dashboard-data/`. Only
   `dashboards/usage.yaml` and `usage/*.csv` should upload. **Stop if anything would be deleted** or if unexpected
   files would upload.
3. `bash scripts/80-deploy.sh`.
4. Check: a second dry run should print nothing, and
   `curl -s https://cdn.humanatlas.io/hra-dashboard-data/usage/total-requests.csv` should show the new totals.

## 6. Work log

Add a short bullet to `~/work-logs/YYYY-MM-DD.md` for each step (prefix `**hra-dashboard-data**:`), including the
log end date, the new totals, the commit hash, the deploy and any blockers (e.g. Zenodo 403).
