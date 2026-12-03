// Sums Zenodo download counts for every record in the HRA SOP community.
// Zenodo caps unauthenticated page size at 25, so follow `links.next` until exhausted.
const COMMUNITY = 'ef4a7af8-55bb-4304-9ea4-80c5186236c9';
let url = `https://zenodo.org/api/communities/${COMMUNITY}/records?q=&sort=newest&page=1&size=25`;

let count = 0;
let records = 0;
while (url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text();
    const reason = body.match(/<p>(.*?)<\/p>/)?.[1] ?? body.slice(0, 200);
    console.error(`Zenodo request failed: ${res.status} ${res.statusText}\n  ${url}\n  ${reason}`);
    process.exit(1);
  }
  const results = await res.json();
  for (const hit of results.hits.hits) {
    count += hit.stats?.downloads ?? 0;
    records++;
  }
  url = results.links?.next;
}

console.error(`Records: ${records}`);
console.log(count);
