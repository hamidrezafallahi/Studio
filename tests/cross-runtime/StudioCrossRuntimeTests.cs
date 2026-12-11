using Api.AgentInterface;
using Api.Security;
using Application.Capabilities.Content;
using Application.Common.Interfaces;
using Infrastructure.Services;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;
using OnlineShop.Domain.Entities;
using OnlineShop.Infrastructure.Persistence;
using OnlineShop.Infrastructure.Repositories;
using OpenIddict.Abstractions;
using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Xunit;

namespace Application.Tests;

// CI-only source copied to the pinned Luca test project, never the API project.
// Real Kestrel, OAuth, MCP SDK, MediatR, ArticleCapabilityHandler and PostgreSQL.
public sealed class StudioCrossRuntimeTests
{
    private static string Required(string name) =>
        Environment.GetEnvironmentVariable(name) ?? throw new InvalidOperationException("Missing CI fixture setting: " + name);

    private static string DisposableConnection(string name, string expectedDb)
    {
        var connection = Required(name);
        var parsed = new NpgsqlConnectionStringBuilder(connection);
        Assert.Equal("127.0.0.1", parsed.Host);
        Assert.Equal(5432, parsed.Port);
        Assert.Equal(expectedDb, parsed.Database);
        Assert.Equal("t05_ci", parsed.Username);
        return connection;
    }

    [Fact]
    public async Task Real_Studio_worker_and_Luca_MCP_publish_once_over_TLS()
    {
        Assert.Equal("true", Required("CI"));
        var studio = Required("T05_STUDIO_ROOT");
        var dir = Required("T05_WIRE_DIR");
        var content = DisposableConnection("T05_CONTENT_TEST_CONNECTION", "studio_content_ci");
        var identity = DisposableConnection("T05_TEST_CONNECTION", "service_identity_ci");
        const string host = "t05-wire.example.invalid";
        const string origin = "https://t05-wire.example.invalid:18443";
        const string resource = origin + "/mcp/service";
        const string keyId = "cross-runtime-fixture";
        var client = "wire-" + Guid.NewGuid().ToString("N");
        var reader = "read-" + Guid.NewGuid().ToString("N");
        var legacy = "rest-" + Guid.NewGuid().ToString("N");
        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        using var approvalKey = RSA.Create(2048);
        var approvalPath = Path.Combine(dir, "approval-private.pem");
        await using (var file = new FileStream(approvalPath, new FileStreamOptions {
            Mode = FileMode.CreateNew, Access = FileAccess.Write, UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite }))
        await using (var writer = new StreamWriter(file))
            await writer.WriteAsync(approvalKey.ExportPkcs8PrivateKeyPem());
        using var certificate = X509Certificate2.CreateFromPemFile(Path.Combine(dir, "tls.crt"), Path.Combine(dir, "tls.key"));

        AppContext.SetSwitch("Npgsql.EnableLegacyTimestampBehavior", true);
        var dbOptions = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(content).Options;
        int authorId;
        await using (var db = new AppDbContext(dbOptions))
        {
            var author = User.Create("Wire Fixture Author", client + "@example.test", "09000000019", "");
            author.SetRole(await db.Roles.SingleAsync(r => r.RoleName == "ContentEditor"), 0);
            author.ChangePassword("fixture-only-not-a-real-password-hash", 0);
            author.SetSlug(client, 0);
            db.Users.Add(author);
            await db.SaveChangesAsync();
            authorId = author.Id;
        }

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions {
            EnvironmentName = Environments.Development, ContentRootPath = dir });
        builder.Configuration.Sources.Clear();
        builder.Logging.ClearProviders();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:DefaultConnection"] = content,
            ["ConnectionStrings:ServiceIdentity"] = identity,
            ["ServiceIdentity:Enabled"] = "true",
            ["ServiceIdentity:Issuer"] = origin + "/api/service-identity/",
            ["ContentIntegration:Enabled"] = "true",
            ["ContentIntegration:PublishEnabled"] = "true",
            ["ContentIntegration:DelegatedApprovalEnabled"] = "true",
            ["ContentIntegration:PublicBaseUrl"] = origin + "/",
            ["AgentInterface:ServiceEnabled"] = "true",
            ["AgentInterface:Enabled"] = "true",
            ["AgentInterface:PublicOrigin"] = origin + "/",
            [$"ServiceIdentity:WorkloadMcpClients:{client}"] = "true",
            [$"ServiceIdentity:WorkloadMcpClients:{reader}"] = "true",
            [$"ContentIntegration:RequiredDelegatedApprovalClients:{client}"] = "true",
            [$"ContentIntegration:Authors:{client}"] = authorId.ToString(),
            [$"ContentIntegration:Authors:{reader}"] = authorId.ToString(),
            [$"ContentIntegration:ApprovalAuthorities:{client}:KeyId"] = keyId,
            [$"ContentIntegration:ApprovalAuthorities:{client}:PublicKeyPem"] = approvalKey.ExportSubjectPublicKeyInfoPem()
        });
        builder.WebHost.ConfigureKestrel(o => o.Listen(IPAddress.Loopback, 18443, listen =>
        {
            listen.Protocols = HttpProtocols.Http1;
            listen.UseHttps(certificate);
        }));
        builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(content));
        builder.Services.AddScoped<IArticleIntegrationStore, ArticleIntegrationStore>();
        builder.Services.AddScoped<IBlogContentQualityService>(sp =>
            new BlogContentQualityService(new BlogRepository(sp.GetRequiredService<AppDbContext>())));
        // The fixture hosts the real workload, not unrelated commerce handlers.
        // Keep DI validation enabled; restrict registration to the actual handler under test.
        builder.Services.AddMediatR(o =>
        {
            o.TypeEvaluator = type => type == typeof(ArticleCapabilityHandler);
            o.RegisterServicesFromAssemblyContaining<ArticleCapabilityHandler>();
        });
        Assert.True(builder.Services.AddServiceIdentity(builder.Configuration, builder.Environment));
        Assert.True(AgentInterfaceHosting.AddPilot(builder.Services, builder.Configuration, builder.Environment));
        await using var app = builder.Build();
        AgentInterfaceHosting.UseTransportGuard(app);
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapServiceIdentityEndpoints();
        AgentInterfaceHosting.MapPilot(app);
        await app.StartAsync();
        try
        {
            await using (var scope = app.Services.CreateAsyncScope())
            {
                var manager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
                await manager.CreateAsync(ServiceClientProvisioning.CreateDescriptor(client, secret,
                    [ServiceIdentityPolicies.ReadScope, ServiceIdentityPolicies.DraftScope, ServiceIdentityPolicies.PublishScope], resource));
                await manager.CreateAsync(ServiceClientProvisioning.CreateDescriptor(reader, secret,
                    [ServiceIdentityPolicies.ReadScope], resource));
                await manager.CreateAsync(ServiceClientProvisioning.CreateDescriptor(legacy, secret,
                    [ServiceIdentityPolicies.ReadScope]));
            }

            var start = new ProcessStartInfo("node") {
                WorkingDirectory = studio, UseShellExecute = false,
                RedirectStandardOutput = true, RedirectStandardError = true };
            start.ArgumentList.Add("scripts/run-tests.ts");
            start.ArgumentList.Add("--only");
            start.ArgumentList.Add("tests/cross-runtime/wire-ci.test.ts");
            start.Environment.Clear();
            foreach (var name in new[] { "PATH", "HOME", "TMPDIR", "CI", "STUDIO_HOME", "STUDIO_PG_PORT", "LANG" })
                if (Environment.GetEnvironmentVariable(name) is { } value) start.Environment[name] = value;
            start.Environment["T05_WIRE_ORIGIN"] = origin;
            start.Environment["T05_WIRE_CERT"] = Path.Combine(dir, "tls.crt");
            start.Environment["T05_WIRE_KEY"] = approvalPath;
            start.Environment["T05_WIRE_KEY_ID"] = keyId;
            start.Environment["T05_WIRE_CLIENT"] = client;
            start.Environment["T05_WIRE_READER"] = reader;
            start.Environment["T05_WIRE_LEGACY"] = legacy;
            start.Environment["T05_WIRE_SECRET"] = secret;
            start.Environment["T05_WIRE_EVIDENCE"] = Path.Combine(dir, "wire-evidence.json");
            using var child = Process.Start(start) ?? throw new InvalidOperationException("Node fixture did not start.");
            var stdout = child.StandardOutput.ReadToEndAsync();
            var stderr = child.StandardError.ReadToEndAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(4));
            try { await child.WaitForExitAsync(timeout.Token); }
            catch { if (!child.HasExited) child.Kill(entireProcessTree: true); throw; }
            // The Node fixture deliberately reports only assertions and redacted counts.
            var output = (await stdout) + "\n" + (await stderr);
            Assert.False(output.Contains(secret, StringComparison.Ordinal), "Fixture output contained credential.");
            Assert.False(output.Contains("-----BEGIN PRIVATE KEY-----", StringComparison.Ordinal), "Fixture output contained key.");
            Assert.True(child.ExitCode == 0, output);
            Assert.Contains("T05 cross-runtime worker PASS", output);

            using var evidence = JsonDocument.Parse(await File.ReadAllTextAsync(start.Environment["T05_WIRE_EVIDENCE"]!));
            var e = evidence.RootElement;
            await using var verify = new AppDbContext(dbOptions);
            var links = await verify.ArticleIntegrationLinks.Include(x => x.Blog)
                .Where(x => x.ClientId == client).ToListAsync();
            Assert.Equal(5, links.Count); // paused + tampered + expired + wrong key + accepted
            var link = Assert.Single(links.Where(x => x.PublishedAt.HasValue));
            Assert.Equal(1, links.Count(x => x.Blog.IsActive));
            Assert.All(links.Where(x => x.Id != link.Id), x =>
            {
                Assert.False(x.Blog.IsActive);
                Assert.Null(x.PublishKey);
                Assert.Null(x.ExternalApprovalId);
            });
            Assert.Equal(e.GetProperty("articleId").GetString(), link.BlogId.ToString());
            Assert.Equal(e.GetProperty("contentId").GetString(), link.ExternalId);
            Assert.Equal(e.GetProperty("intentId").GetString(), link.IntentId);
            Assert.Equal(e.GetProperty("contentHash").GetString(), link.ContentHash);
            Assert.Equal(e.GetProperty("snapshotHash").GetString(), link.SnapshotHash);
            Assert.Equal(e.GetProperty("draftKey").GetString(), link.DraftKey);
            Assert.Equal(e.GetProperty("publishKey").GetString(), link.PublishKey);
            Assert.Equal(e.GetProperty("approvalId").GetString(), link.ExternalApprovalId);
            Assert.Equal(e.GetProperty("approverId").GetString(), link.ExternalApproverId);
            Assert.Equal(e.GetProperty("signatureHash").GetString(), link.ApprovalSignatureHash);
            Assert.Equal(keyId, link.ApprovalKeyId);
            Assert.Null(link.ApprovedBy);
            Assert.Equal(4, e.GetProperty("publishRequests").GetInt32());
            Assert.Equal(3, e.GetProperty("deniedRequests").GetInt32());
            Assert.Equal(1, e.GetProperty("successfulPublishRequests").GetInt32());
            Assert.Equal(5, e.GetProperty("draftRequests").GetInt32());
            var approval = new SignedArticleApproval(keyId, link.ExternalApprovalId, link.ExternalApproverId,
                e.GetProperty("policyRevision").GetInt32(), e.GetProperty("draftVersion").GetString(),
                e.GetProperty("issuedAt").GetInt64(), e.GetProperty("expiresAt").GetInt64(), null);
            var canonical = ArticleApprovalAuthority.Message(resource, link, link.PublishKey!, approval);
            Assert.Equal(e.GetProperty("canonicalHash").GetString(), Convert.ToHexString(SHA256.HashData(canonical)).ToLowerInvariant());
            Assert.Equal(origin + "/fa/blog/" + link.Blog.Slug, e.GetProperty("url").GetString());
            Assert.Equal(0, await verify.ArticleIntegrationLinks.CountAsync(x => x.ClientId == reader || x.ClientId == legacy));
            Console.WriteLine("T05 cross-runtime DB PASS: 5 drafts, 1 active article, 1 published ledger, identical canonical SHA-256");
        }
        finally
        {
            await app.StopAsync();
            File.Delete(approvalPath);
        }
    }
}
