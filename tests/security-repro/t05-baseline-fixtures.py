"""Patch ONLY test fixtures in pinned, disposable baseline checkouts.
Never patch runtime code, never run against live resources. Expected positives here
demonstrate the OLD bug, not an accepted production behavior.
"""
from pathlib import Path
import subprocess
import sys

kind, root_arg = sys.argv[1:]
root = Path(root_arg).resolve()
head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
def replace_once(path, old, new):
    p = root / path
    content = p.read_text(encoding="utf-8")
    assert content.count(old) == 1, "Baseline fixture drift: " + path
    p.write_text(content.replace(old, new), encoding="utf-8")

if kind == "studio":
    assert head == "4619b0565ca9035681f17b2207a28667ba249547"
    path = "tests/acceptance/t05-signed-content.test.ts"
    replace_once(path, "import { contentRepo } from '@studio/data';",
                 "import { contentRepo, migrate } from '@studio/data';")
    replace_once(path, "    assert.equal(publications.size, 1);\n  } finally {", """    assert.equal(publications.size, 1);
    if (mcp && !crash) {
      // Keep old production code untouched. Hold the returned SELECT result at
      // the test DB seam while another real connection commits revocation.
      const candidate = await createIntent(); await approve(candidate);
      const db = h.studio.deps.db;
      const user = owner.session!.user.id;
      const actualTenant = db.tenant.bind(db);
      let revoked = false;
      loseResponse = false;
      db.tenant = (context, callback) => actualTenant(context, tx => callback({
        tenant: tx.tenant,
        query: (async (sql: string, params?: readonly unknown[]) => {
          const result = await tx.query(sql, params);
          if (!revoked && sql.includes("FROM memberships m JOIN users u") && sql.includes("u.status = 'active'")) {
            assert.equal(result.rows[0]?.role, 'owner');
            const writer = await db.pool.connect();
            try {
              await writer.query('BEGIN');
              assert.equal((await writer.query("UPDATE users SET status='disabled' WHERE id=$1", [user])).rowCount, 1);
              await writer.query('COMMIT');
              revoked = true;
            } finally { await writer.query('ROLLBACK').catch(() => undefined); writer.release(); }
          }
          return result;
        }) as typeof tx.query,
      }));
      try {
        await tick();
        assert.ok(revoked, 'Expected old authorization SELECT was not intercepted');
        assert.equal(publishCalls, 2, 'Old code sends after committed revocation');
        const row = await actualTenant(scope, async tx => (await tx.query(
          'SELECT target,state FROM action_intents WHERE id=$1', [candidate.id])).rows[0]);
        assert.equal(row?.state, 'succeeded');
        assert.match(String(row?.target.article_receipt_hash), /^[a-f0-9]{64}$/);
        assert.equal((await db.pool.query('SELECT status FROM users WHERE id=$1', [user])).rows[0]?.status, 'disabled');
        console.log('IR01 BASELINE REPRODUCED: real revocation committed before old signer; mock publication sent');
      } finally {
        db.tenant = actualTenant;
        await db.pool.query("UPDATE users SET status='active' WHERE id=$1", [user]);
      }
      // Exercise an actual 0007 -> 0008 upgrade on populated baseline data.
      const migrationDir = process.env['T05_UPGRADE_MIGRATION_DIR'];
      assert.ok(migrationDir);
      const result = await migrate(h.database.ownerUrl, { dir: migrationDir });
      assert.deepEqual(result.applied, ['0008_article_receipt_write_once']);
      assert.equal(result.current, '0008');
      const after = await db.tenant(scope, async tx => (await tx.query(
        'SELECT target FROM action_intents WHERE id=$1', [second.id])).rows[0]!.target);
      assert.deepEqual(after, committed);
      const old = await db.tenant(scope, async tx => (await tx.query(
        'SELECT target FROM action_intents WHERE id=$1', [first.id])).rows[0]!.target);
      assert.equal(Object.hasOwn(old, 'article_receipt_hash'), false);
      await assert.rejects(db.tenant(scope, tx => tx.query(
        "UPDATE action_intents SET target=target-'article_receipt_hash' WHERE id=$1", [second.id])), /article receipt commitment/);
      assert.equal((await db.tenant(scope, tx => tx.query(
        'UPDATE action_intents SET version=version+1 WHERE id=$1', [first.id]))).rowCount, 1);
      console.log('IR03 UPGRADE PASS: populated 0007 to 0008; committed/old rows retained, rewrite denied');
    }
  } finally {""")
elif kind == "luca":
    assert head == "ee1b9183c133d72f1b189411ec43bff3d61c4562"
    path = "BackEnd/Application.Tests/ArticleIntegrationPostgresTests.cs"
    replace_once(path,
        "        Assert.Equal(200, (await handler.Handle(command with { Input = rev with { Approval = signed } }, ct)).StatusCode);",
        """        // OLD behavior: v1 signs no public URL. Change only the isolated
        // server public origin after signing, then observe actual DB publication.
        if (mcp) config["ContentIntegration:PublicBaseUrl"] = "https://different-public-origin.invalid/";
        var drifted = await handler.Handle(command with { Input = rev with { Approval = signed } }, ct);
        Assert.Equal(200, drifted.StatusCode);
        if (mcp)
        {
            var changedUrl = JsonSerializer.SerializeToElement(drifted.Payload).GetProperty("url").GetString();
            Assert.Equal("https://different-public-origin.invalid/fa/blog/" + link.Blog.Slug, changedUrl);
            Assert.True(link.Blog.IsActive);
            Assert.Equal(key, link.PublishKey);
            Assert.Equal(approval.ApprovalId, link.ExternalApprovalId);
            db.ChangeTracker.Clear();
            var persisted = await db.ArticleIntegrationLinks.Include(x => x.Blog).SingleAsync(x => x.BlogId == id);
            Assert.True(persisted.Blog.IsActive);
            Assert.Equal(key, persisted.PublishKey);
            Assert.Equal(approval.ApprovalId, persisted.ExternalApprovalId);
            Console.WriteLine("IR02 BASELINE REPRODUCED: changed public origin accepted, publication committed in disposable DB");
            config["ContentIntegration:PublicBaseUrl"] = "https://example.test/";
        }""")
else:
    raise ValueError("Unexpected baseline fixture")
diff = subprocess.check_output(["git", "-C", str(root), "diff", "--name-only"], text=True).splitlines()
assert diff == [path], diff
