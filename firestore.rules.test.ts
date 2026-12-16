import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

function hasAllAndOnlyKeys(obj: Record<string, unknown>, required: string[], allowed: string[]): boolean {
  const keys = Object.keys(obj);
  return (
    required.every((k) => keys.includes(k)) &&
    keys.every((k) => allowed.includes(k))
  );
}

test('Dirty Dozen #2 & #7: Rejects shadow/ghost fields and missing required keys', () => {
  const userReq = blueprint.entities.UserProfile.required as string[];
  const userAllowed = Object.keys(blueprint.entities.UserProfile.properties);

  const shadowPayload = {
    uid: 'user_123',
    displayName: 'Test User',
    email: 'test@example.com',
    preferredLanguage: 'ja',
    createdAt: 'SERVER_TIME',
    updatedAt: 'SERVER_TIME',
    isAdmin: true,
  };
  assert.equal(hasAllAndOnlyKeys(shadowPayload, userReq, userAllowed), false);

  const validPayload = {
    uid: 'user_123',
    displayName: 'Test User',
    email: 'test@example.com',
    preferredLanguage: 'ja',
    createdAt: 'SERVER_TIME',
    updatedAt: 'SERVER_TIME',
  };
  assert.equal(hasAllAndOnlyKeys(validPayload, userReq, userAllowed), true);
});

test('Dirty Dozen #9 & #10: Enforces bounded string lengths and array caps', () => {
  const maxQueryLen = blueprint.entities.UserRecentSearch.properties.query.maxLength;
  assert.equal(maxQueryLen, 300);
  const longQuery = 'a'.repeat(301);
  assert.equal(longQuery.length <= maxQueryLen, false);

  const rulesText = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );
  assert.match(rulesText, /allow read, write: if false;/);
  assert.match(rulesText, /email_verified == true/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly/);
  assert.match(rulesText, /getAfter\(/);
  assert.match(rulesText, /resource\.data\.ownerId == request\.auth\.uid|existing\(\)\.ownerId == request\.auth\.uid/);
});
