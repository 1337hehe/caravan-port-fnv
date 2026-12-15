/**
 * server/promote-admin.js
 * -----------------------
 * CLI helper to promote (or demote) a registered user to Administrator.
 *
 * Usage:
 *   npm run promote-admin <username>
 *   node server/promote-admin.js <username> --revoke
 */

const { getUser, updateUser } = require('./db');

const username = process.argv[2];
const revoke = process.argv.includes('--revoke');

if (!username) {
  console.error('Usage: node server/promote-admin.js <username> [--revoke]');
  process.exit(1);
}

const user = getUser(username);
if (!user) {
  console.error(`Error: Account "${username}" not found in database.`);
  process.exit(1);
}

updateUser(username, (u) => ({ ...u, isAdmin: !revoke }));
console.log(
  revoke
    ? `Revoked admin privileges from "${user.username}".`
    : `Successfully promoted "${user.username}" to Administrator!`
);
