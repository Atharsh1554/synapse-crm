import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'synapse-rules-test',
    firestore: { rules: readFileSync(resolve(__dirname, '../../../firestore.rules'), 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'organizations/orgA'), { name: 'A', ownerUid: 'alice' });
    await setDoc(doc(db, 'organizations/orgA/members/alice'), { uid: 'alice', role: 'owner' });
    await setDoc(doc(db, 'organizations/orgA/members/dave'), { uid: 'dave', role: 'manager' });
    await setDoc(doc(db, 'organizations/orgA/members/erin'), { uid: 'erin', role: 'employee' });
    await setDoc(doc(db, 'organizations/orgA/customers/c1'), { name: 'Acme Client' });
    await setDoc(doc(db, 'organizations/orgA/leads/l1'), { name: 'Lead 1' });
    await setDoc(doc(db, 'organizations/orgA/interactions/int1'), { summary: 'Call' });
    await setDoc(doc(db, 'organizations/orgA/emails/e1'), { subject: 'Hi' });
    await setDoc(doc(db, 'organizations/orgA/invoices/i1'), { totalAmount: 100 });
    await setDoc(doc(db, 'organizations/orgA/payments/p1'), { amount: 100 });
    await setDoc(doc(db, 'organizations/orgA/meetings/m1'), { title: 'Sync' });
    await setDoc(doc(db, 'organizations/orgA/tasks/t1'), { title: 'Follow up' });
    await setDoc(doc(db, 'organizations/orgA/notifications/n_erin'), { userId: 'erin', title: 'Ping' });
    await setDoc(doc(db, 'organizations/orgA/notifications/n_dave'), { userId: 'dave', title: 'Ping' });
    await setDoc(doc(db, 'organizations/orgA/ai_conversations/conv_erin'), { userId: 'erin', title: 'Chat' });
    await setDoc(doc(db, 'organizations/orgA/ai_conversations/conv_erin/messages/msg1'), { content: 'Hello' });
    await setDoc(doc(db, 'organizations/orgA/approvals/app1'), { status: 'PENDING' });
    await setDoc(doc(db, 'organizations/orgA/agent_runs/run1'), { status: 'completed' });
    await setDoc(doc(db, 'organizations/orgA/agent_actions/act1'), { toolName: 'list_invoices' });
    await setDoc(doc(db, 'organizations/orgA/automation_rules/rule1'), { name: 'Rule 1' });
    await setDoc(doc(db, 'organizations/orgA/audit_logs/log1'), { action: 'member.add' });
    await setDoc(doc(db, 'organizations/orgA/integrations/gmail'), { encryptedRefreshToken: 'SECRET' });

    await setDoc(doc(db, 'organizations/orgB'), { name: 'B', ownerUid: 'bob' });
    await setDoc(doc(db, 'organizations/orgB/members/bob'), { uid: 'bob', role: 'owner' });
    await setDoc(doc(db, 'users/alice'), { email: 'alice@a.com' });
  });
});

afterAll(async () => env?.cleanup());

const as = (uid: string, verified = true) =>
  env.authenticatedContext(uid, { email_verified: verified }).firestore();

describe('firestore security rules (Phase 3)', () => {
  it('denies unauthenticated and unverified reads', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'organizations/orgA')));
    await assertFails(getDoc(doc(as('alice', false), 'organizations/orgA/customers/c1')));
  });

  it('allows org members to read CRM collections and denies cross-org reads', async () => {
    for (const path of [
      'customers/c1',
      'leads/l1',
      'interactions/int1',
      'emails/e1',
      'invoices/i1',
      'payments/p1',
      'meetings/m1',
      'tasks/t1',
    ]) {
      await assertSucceeds(getDoc(doc(as('erin'), `organizations/orgA/${path}`)));
      await assertFails(getDoc(doc(as('bob'), `organizations/orgA/${path}`)));
    }
  });

  it('denies all direct client writes and role/ownership tampering', async () => {
    await assertFails(setDoc(doc(as('alice'), 'organizations/orgA/customers/c2'), { name: 'Direct' }));
    await assertFails(updateDoc(doc(as('erin'), 'organizations/orgA/members/erin'), { role: 'owner' }));
    await assertFails(updateDoc(doc(as('alice'), 'organizations/orgA'), { ownerUid: 'bob' }));
    await assertFails(setDoc(doc(as('alice'), 'users/alice'), { email: 'x' }));
  });

  it('restricts notifications to the target user within the org', async () => {
    await assertSucceeds(getDoc(doc(as('erin'), 'organizations/orgA/notifications/n_erin')));
    await assertFails(getDoc(doc(as('erin'), 'organizations/orgA/notifications/n_dave')));
    await assertFails(getDoc(doc(as('bob'), 'organizations/orgA/notifications/n_erin')));
  });

  it('restricts ai_conversations and messages to owner of chat or org admin/owner', async () => {
    await assertSucceeds(getDoc(doc(as('erin'), 'organizations/orgA/ai_conversations/conv_erin')));
    await assertSucceeds(getDoc(doc(as('erin'), 'organizations/orgA/ai_conversations/conv_erin/messages/msg1')));
    await assertSucceeds(getDoc(doc(as('alice'), 'organizations/orgA/ai_conversations/conv_erin')));
    await assertFails(getDoc(doc(as('dave'), 'organizations/orgA/ai_conversations/conv_erin')));
    await assertFails(getDoc(doc(as('bob'), 'organizations/orgA/ai_conversations/conv_erin')));
  });

  it('restricts approvals, agent_runs, agent_actions, and automation_rules to manager+', async () => {
    for (const path of ['approvals/app1', 'agent_runs/run1', 'agent_actions/act1', 'automation_rules/rule1']) {
      await assertSucceeds(getDoc(doc(as('dave'), `organizations/orgA/${path}`)));
      await assertFails(getDoc(doc(as('erin'), `organizations/orgA/${path}`)));
      await assertFails(getDoc(doc(as('bob'), `organizations/orgA/${path}`)));
    }
  });

  it('restricts audit_logs to owner/admin only', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'organizations/orgA/audit_logs/log1')));
    await assertFails(getDoc(doc(as('dave'), 'organizations/orgA/audit_logs/log1')));
    await assertFails(getDoc(doc(as('erin'), 'organizations/orgA/audit_logs/log1')));
  });

  it('completely blocks client reads and writes on integrations, oauth_states, ai_usage, and ai_idempotency', async () => {
    await assertFails(getDoc(doc(as('alice'), 'organizations/orgA/integrations/gmail')));
    await assertFails(getDocs(collection(as('alice'), 'organizations/orgA/integrations')));
    await assertFails(setDoc(doc(as('alice'), 'organizations/orgA/integrations/gmail'), { status: 'connected' }));
    await assertFails(getDoc(doc(as('alice'), 'oauth_states/state1')));
    await assertFails(setDoc(doc(as('alice'), 'oauth_states/state1'), { orgId: 'orgA' }));
    await assertFails(getDoc(doc(as('alice'), 'organizations/orgA/ai_usage/u1')));
    await assertFails(getDoc(doc(as('alice'), 'organizations/orgA/ai_usage_daily/2026-12-12')));
    await assertFails(getDoc(doc(as('alice'), 'organizations/orgA/ai_idempotency/k1')));
  });

  it('denies unauthenticated reads and writes across all collections', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, 'users/alice')));
    await assertFails(getDoc(doc(anon, 'organizations/orgA')));
    await assertFails(getDoc(doc(anon, 'organizations/orgA/customers/c1')));
    await assertFails(setDoc(doc(anon, 'organizations/orgA/customers/c_anon'), { name: 'Anon' }));
    await assertFails(getDoc(doc(anon, 'organizations/orgA/integrations/gmail')));
  });

  it('denies client reads and writes on users/{uid}/fcm_tokens and notification_preferences', async () => {
    await assertFails(getDoc(doc(as('alice'), 'users/alice/fcm_tokens/tok1')));
    await assertFails(setDoc(doc(as('alice'), 'users/alice/fcm_tokens/tok1'), { token: 'fake' }));
    await assertFails(getDoc(doc(as('alice'), 'users/alice/notification_preferences/default')));
    await assertFails(setDoc(doc(as('alice'), 'users/alice/notification_preferences/default'), { pushEnabled: true }));
  });

  it('denies client writes on approvals and audit_logs even for owners/managers', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'organizations/orgA/approvals/app1'), { status: 'APPROVED' }));
    await assertFails(setDoc(doc(as('dave'), 'organizations/orgA/approvals/app_fake'), { status: 'COMPLETED' }));
    await assertFails(setDoc(doc(as('alice'), 'organizations/orgA/audit_logs/log_fake'), { action: 'tamper' }));
    await assertFails(updateDoc(doc(as('alice'), 'organizations/orgA/audit_logs/log1'), { action: 'tamper' }));
  });

  it('denies unlisted collections by default', async () => {
    await assertFails(getDoc(doc(as('alice'), 'organizations/orgA/unlisted/x1')));
  });
});
