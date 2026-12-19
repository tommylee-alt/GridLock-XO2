// One-time Cloudflare setup: creates the D1 database, writes its id into wrangler.jsonc,
// applies migrations, builds and deploys. Run after `npx wrangler login`: npm run setup
import {execSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';

const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const run = (cmd) => execSync(cmd, {encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit']});
const show = (cmd) => execSync(cmd, {stdio: 'inherit'});

let config = readFileSync('wrangler.jsonc', 'utf8');
if (config.includes(PLACEHOLDER)) {
  let id;
  try {
    const list = JSON.parse(run('npx wrangler d1 list --json'));
    id = list.find((d) => d.name === 'gridlock-xo')?.uuid;
  } catch {
    /* fall through to create */
  }
  if (!id) {
    const out = run('npx wrangler d1 create gridlock-xo');
    console.log(out);
    id = out.match(/database_id"?\s*[:=]\s*"([0-9a-f-]{36})"/i)?.[1];
  }
  if (!id) {
    console.error('Could not read the D1 database id. Copy it from the Cloudflare dashboard into wrangler.jsonc.');
    process.exit(1);
  }
  config = config.replace(PLACEHOLDER, id);
  writeFileSync('wrangler.jsonc', config);
  console.log(`D1 database id saved to wrangler.jsonc: ${id}\nCommit this change.`);
}

show('npm run build');
show('npx wrangler d1 migrations apply DB --remote');
show('npx wrangler deploy');
