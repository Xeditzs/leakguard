import { randomBytes, createHash } from 'node:crypto';
const [company,user] = process.argv.slice(2);
if (!company || !user) throw Error('Usage: node scripts/create-access-key.mjs "Company" "Reviewer"');
const key=randomBytes(32).toString('hex');
console.log('Private sign-in key (give only to this reviewer):',key);
console.log('Account entry for LEAKGUARD_ACCOUNTS:',JSON.stringify({company,user,keyHash:createHash('sha256').update(key).digest('hex')}));
