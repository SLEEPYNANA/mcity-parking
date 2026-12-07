import {openDB} from '../db.mjs';
import {normalizeEmail} from '../auth.mjs';
import {initPasskeys,revokePasskeys} from '../passkeys.mjs';

const email = normalizeEmail(process.argv[2]);
if (!email || !process.stdin.isTTY) throw Error('Run in a trusted terminal: node scripts/revoke-passkeys.mjs EMAIL');
const {db} = openDB(process.env.DATABASE_PATH || './storage/mcity.sqlite');
try {
  initPasskeys(db);
  revokePasskeys(db,email);
  console.log('Passkeys, password and sessions revoked. Reset the password before enrolling a replacement.');
} finally {
  db.close();
}
