// Runs after `npm run sync` (npm calls it as `postsync`): compares the room data just written with the last commit's,
// and writes the addresses that moved to src/_data/roomRouteAliases.json (lib/old-addresses.js).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildCatalog } = require('../lib/catalog');
const { keepOldAddresses } = require('../lib/old-addresses');

const root = path.join(__dirname, '..');
const dataDir = 'src/_data/airtable';
const aliasesFile = path.join(root, 'src/_data/roomRouteAliases.json');
const options = {
  imagesDir: path.join(root, 'src/images/rooms'),
  publicSlugs: JSON.parse(fs.readFileSync(path.join(root, 'src/_data/publicSlugs.json'), 'utf8'))
};

function catalogFrom(read) {
  const files = fs.readdirSync(path.join(root, dataDir)).filter((name) => name.endsWith('.json'));
  return buildCatalog(
    Object.fromEntries(files.map((name) => [path.basename(name, '.json'), JSON.parse(read(`${dataDir}/${name}`))])),
    options
  );
}

const before = catalogFrom((file) =>
  execFileSync('git', ['show', `HEAD:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
);
const after = catalogFrom((file) => fs.readFileSync(path.join(root, file), 'utf8'));
const current = fs.readFileSync(aliasesFile, 'utf8');
const { aliases, added } = keepOldAddresses(before, after, JSON.parse(current));
const next = `${JSON.stringify(aliases, null, 2)}\n`;

if (next !== current) fs.writeFileSync(aliasesFile, next);
added.forEach((from) => console.log(`  Kept an old address: /room/${from}/`));
