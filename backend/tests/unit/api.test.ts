import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { FakeDirectory, FakeTokenVerifier, InMemoryOrgRepo, USERS } from '../support/fakes.js';

function build() {
  const repo = new InMemoryOrgRepo();
  const app = createApp({
    verifier: new FakeTokenVerifier(USERS),
    repo,
    directory: new FakeDirectory(Object.values(USERS)),
    corsOrigins: ['http://localhost:5173'],
    rateLimitPerMinute: 10_000,
  });
  return { app, repo };
}
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('authentication', () => {
  const { app } = build();
  it('health is public', async () => {
    await request(app).get('/health').expect(200);
  });
  it('rejects missing token', async () => {
    await request(app).get('/api/me').expect(401);
  });
  it('rejects malformed authorization header', async () => {
    await request(app).get('/api/me').set('Authorization', 'Token tok-alice').expect(401);
  });
  it('rejects invalid token', async () => {
    await request(app).get('/api/me').set(bearer('forged')).expect(401);
  });
  it('accepts a valid token', async () => {
    const res = await request(app).get('/api/me').set(bearer('tok-alice')).expect(200);
    expect(res.body.user.uid).toBe('alice');
    expect(res.body.organizations).toEqual([]);
  });
  it('does not trust role/uid headers or body from the client', async () => {
    await request(app).get('/api/me').set('x-user-id', 'alice').set('x-role', 'owner').expect(401);
  });
  it('unknown routes return 404 JSON', async () => {
    await request(app).get('/api/nope').expect(404);
  });
  it('legacy unauthenticated PostgreSQL routes are not exposed', async () => {
    await request(app).get('/api/customers').expect(404);
    await request(app).get('/api/invoices').expect(404);
  });
});

describe('organizations, roles and isolation', () => {
  let app: ReturnType<typeof build>['app'];
  let repo: InMemoryOrgRepo;
  let orgA: string;
  let orgB: string;

  async function addMember(org: string, ownerTok: string, email: string, role: string) {
    return request(app).post(`/api/organizations/${org}/members`).set(bearer(ownerTok)).send({ email, role });
  }

  beforeEach(async () => {
    ({ app, repo } = build());
    orgA = (await request(app).post('/api/organizations').set(bearer('tok-alice')).send({ name: 'Acme' })).body.organization.id;
    orgB = (await request(app).post('/api/organizations').set(bearer('tok-bob')).send({ name: 'Beta' })).body.organization.id;
    await addMember(orgA, 'tok-alice', 'carol@a.com', 'admin');
    await addMember(orgA, 'tok-alice', 'dave@a.com', 'manager');
    await addMember(orgA, 'tok-alice', 'erin@a.com', 'employee');
  });

  it('creator becomes owner', async () => {
    const res = await request(app).get(`/api/organizations/${orgA}`).set(bearer('tok-alice')).expect(200);
    expect(res.body.role).toBe('owner');
  });

  it('requires verified email to create an org', async () => {
    await request(app).post('/api/organizations').set(bearer('tok-unverified')).send({ name: 'Nope Inc' }).expect(403);
  });

  it('validates input with Zod', async () => {
    await request(app).post('/api/organizations').set(bearer('tok-alice')).send({ name: 'x' }).expect(400);
    await request(app).post('/api/organizations').set(bearer('tok-alice')).send({ name: 'Valid', ownerUid: 'evil' }).expect(400);
    await request(app).post('/api/organizations').set(bearer('tok-alice')).send({}).expect(400);
    await request(app).post(`/api/organizations/${orgA}/members`).set(bearer('tok-alice')).send({ email: 'bad', role: 'owner' }).expect(400);
    await request(app).post(`/api/organizations/${orgA}/members`).set(bearer('tok-alice')).send({ email: 'bob@b.com', role: 'superuser' }).expect(400);
  });

  it('rejects invalid org id format', async () => {
    await request(app).get('/api/organizations/a%2Fb').set(bearer('tok-alice')).expect(400);
  });

  describe('organization isolation', () => {
    it('non-members get 403 on every org route', async () => {
      const t = bearer('tok-bob');
      await request(app).get(`/api/organizations/${orgA}`).set(t).expect(403);
      await request(app).patch(`/api/organizations/${orgA}`).set(t).send({ name: 'Hacked' }).expect(403);
      await request(app).get(`/api/organizations/${orgA}/members`).set(t).expect(403);
      await request(app).post(`/api/organizations/${orgA}/members`).set(t).send({ email: 'bob@b.com', role: 'employee' }).expect(403);
      await request(app).patch(`/api/organizations/${orgA}/members/erin`).set(t).send({ role: 'admin' }).expect(403);
      await request(app).delete(`/api/organizations/${orgA}/members/erin`).set(t).expect(403);
      expect((await repo.getOrganization(orgA))!.name).toBe('Acme');
      expect(await repo.getMember(orgA, 'bob')).toBeNull();
    });
    it('a role in one org grants nothing in another', async () => {
      // bob is OWNER of orgB; still no access to orgA
      await request(app).get(`/api/organizations/${orgA}/members`).set(bearer('tok-bob')).expect(403);
      // alice (owner of A) cannot touch B
      await request(app).delete(`/api/organizations/${orgB}/members/bob`).set(bearer('tok-alice')).expect(403);
    });
    it('/me lists only own organizations', async () => {
      const res = await request(app).get('/api/me').set(bearer('tok-bob'));
      expect(res.body.organizations.map((o: { organization: { id: string } }) => o.organization.id)).toEqual([orgB]);
    });
    it('unauthenticated requests are 401', async () => {
      await request(app).get(`/api/organizations/${orgA}`).expect(401);
      await request(app).get(`/api/organizations/${orgA}/members`).expect(401);
    });
    it('nonexistent org is 403 (no existence oracle)', async () => {
      await request(app).get('/api/organizations/doesnotexist').set(bearer('tok-alice')).expect(403);
    });
  });

  describe('RBAC', () => {
    it('employee and manager cannot update org or manage members', async () => {
      for (const tok of ['tok-erin', 'tok-dave']) {
        await request(app).patch(`/api/organizations/${orgA}`).set(bearer(tok)).send({ name: 'X1' }).expect(403);
        await addMember(orgA, tok, 'bob@b.com', 'employee').then((r) => expect(r.status).toBe(403));
        await request(app).patch(`/api/organizations/${orgA}/members/erin`).set(bearer(tok)).send({ role: 'manager' }).expect(403);
      }
    });
    it('all roles can read org and members', async () => {
      for (const tok of ['tok-alice', 'tok-carol', 'tok-dave', 'tok-erin']) {
        await request(app).get(`/api/organizations/${orgA}/members`).set(bearer(tok)).expect(200);
      }
    });
    it('admin can rename org', async () => {
      const res = await request(app).patch(`/api/organizations/${orgA}`).set(bearer('tok-carol')).send({ name: 'Acme 2' }).expect(200);
      expect(res.body.name).toBe('Acme 2');
    });
    it('admin cannot grant admin or owner; cannot touch owner or peers', async () => {
      await addMember(orgA, 'tok-carol', 'bob@b.com', 'admin').then((r) => expect(r.status).toBe(403));
      await addMember(orgA, 'tok-carol', 'bob@b.com', 'owner').then((r) => expect(r.status).toBe(403));
      await request(app).patch(`/api/organizations/${orgA}/members/alice`).set(bearer('tok-carol')).send({ role: 'employee' }).expect(403);
      await request(app).delete(`/api/organizations/${orgA}/members/alice`).set(bearer('tok-carol')).expect(403);
      expect((await repo.getMember(orgA, 'alice'))!.role).toBe('owner');
    });
    it('admin can add and promote within lower roles', async () => {
      await addMember(orgA, 'tok-carol', 'bob@b.com', 'employee').then((r) => expect(r.status).toBe(201));
      await request(app).patch(`/api/organizations/${orgA}/members/bob`).set(bearer('tok-carol')).send({ role: 'manager' }).expect(200);
    });
    it('owner can promote to admin but nobody can create a second owner', async () => {
      await request(app).patch(`/api/organizations/${orgA}/members/dave`).set(bearer('tok-alice')).send({ role: 'admin' }).expect(200);
      await request(app).patch(`/api/organizations/${orgA}/members/dave`).set(bearer('tok-alice')).send({ role: 'owner' }).expect(403);
    });
    it('cannot change own role (no self-escalation)', async () => {
      await request(app).patch(`/api/organizations/${orgA}/members/carol`).set(bearer('tok-carol')).send({ role: 'admin' }).expect(403);
      await request(app).patch(`/api/organizations/${orgA}/members/alice`).set(bearer('tok-alice')).send({ role: 'employee' }).expect(403);
    });
    it('owner cannot be removed, even by themselves', async () => {
      await request(app).delete(`/api/organizations/${orgA}/members/alice`).set(bearer('tok-alice')).expect(403);
    });
    it('members can leave; others cannot be removed by lower roles', async () => {
      await request(app).delete(`/api/organizations/${orgA}/members/dave`).set(bearer('tok-erin')).expect(403);
      await request(app).delete(`/api/organizations/${orgA}/members/erin`).set(bearer('tok-erin')).expect(204);
      expect(await repo.getMember(orgA, 'erin')).toBeNull();
      // removed member immediately loses access (membership is read from DB, not token)
      await request(app).get(`/api/organizations/${orgA}`).set(bearer('tok-erin')).expect(403);
    });
    it('rejects duplicates, unknown users and unverified users', async () => {
      await addMember(orgA, 'tok-alice', 'dave@a.com', 'employee').then((r) => expect(r.status).toBe(409));
      await addMember(orgA, 'tok-alice', 'ghost@x.com', 'employee').then((r) => expect(r.status).toBe(404));
      await addMember(orgA, 'tok-alice', 'frank@a.com', 'employee').then((r) => expect(r.status).toBe(403));
    });
    it('writes audit entries for membership changes', async () => {
      await request(app).patch(`/api/organizations/${orgA}/members/erin`).set(bearer('tok-alice')).send({ role: 'manager' });
      expect(repo.audit.some((a) => a.action === 'member.role_change' && a.orgId === orgA && a.actorUid === 'alice')).toBe(true);
    });
  });
});
