// Suggests Roblox group IDs for clans in data/groups.json that have none.
// Prints candidates only; copy the right ID into data/groups.json by hand.
//
//   node scripts/find-groups.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const groups = JSON.parse(readFileSync(join(root, "data/groups.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [clan, id] of Object.entries(groups)) {
  if (id) continue;
  const res = await fetch(
    `https://groups.roblox.com/v1/groups/search?keyword=${encodeURIComponent(clan)}&limit=10`
  );
  if (!res.ok) {
    console.log(`${clan}: search failed (${res.status})`);
    await sleep(5000);
    continue;
  }
  const { data = [] } = await res.json();
  console.log(`\n${clan}`);
  for (const g of data.slice(0, 5)) console.log(`  ${g.id}\t${g.memberCount}\t${g.name}`);
  await sleep(1500);
}
