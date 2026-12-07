import {openDB} from '../db.mjs';
import {initPasskeys,approvePasskey} from '../passkeys.mjs';
import {normalizeEmail} from '../auth.mjs';
const [email,requestId]=process.argv.slice(2);
if(!email||!requestId||!process.stdin.isTTY)throw Error('Usage in trusted terminal: node scripts/approve-passkey.mjs EMAIL REQUEST_ID');
const origin=new URL(process.env.APP_ORIGIN||'http://localhost:3000').origin;
const {db}=openDB(process.env.DATABASE_PATH||'./storage/mcity.sqlite');
try{initPasskeys(db);approvePasskey(db,requestId,normalizeEmail(email),origin);console.log('Passkey approved. Sign in again. Old sessions revoked.');}finally{db.close();}
