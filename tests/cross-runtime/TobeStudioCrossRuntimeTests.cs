using Api.AgentInterface;
using LanguageInstitute.Application.Capabilities.AgentIdentity;
using LanguageInstitute.Application.Capabilities.StudioArticles;
using LanguageInstitute.Application.Capabilities.StudioEducation;
using LanguageInstitute.Application.Features.Articles;
using LanguageInstitute.Domain.Entities;
using LanguageInstitute.Domain.Interfaces;
using LanguageInstitute.Infrastructure.Persistence;
using LanguageInstitute.Infrastructure.Repository;
using MediatR;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using OpenIddict.Abstractions;
using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Xunit;

namespace LanguageInstitute.Tests;

// Copied into the pinned Tobe test project only; no fixture route or credential enters API builds.
public sealed class TobeStudioCrossRuntimeTests
{
    private static string Required(string name) => Environment.GetEnvironmentVariable(name)
        ?? throw new InvalidOperationException("Missing isolated CI setting: " + name);
    private static string Database(string variable, string name)
    {
        var connection = Required(variable);
        var parsed = new NpgsqlConnectionStringBuilder(connection);
        Assert.Equal("127.0.0.1", parsed.Host);
        Assert.Equal(5432, parsed.Port);
        Assert.Equal(name, parsed.Database);
        Assert.Equal("tobe_wire_ci", parsed.Username);
        return connection;
    }

    [Fact]
    public async Task Actual_Studio_worker_and_Tobe_lifecycle_over_TLS()
    {
        Assert.Equal("true", Required("CI"));
        var studio = Required("TOBE_STUDIO_ROOT");
        var dir = Required("TOBE_WIRE_DIR");
        var content = Database("TOBE_WIRE_CONTENT_CONNECTION", "tobe_wire_content_ci");
        var identity = Database("TOBE_WIRE_IDENTITY_CONNECTION", "tobe_wire_identity_ci");
        const string origin = "https://tobe-wire.example.com:18443";
        const string resource = origin + "/mcp/service";
        const string keyId = "tobe-wire-fixture";
        var client = "workload-wire-" + Guid.NewGuid().ToString("N");
        var reader = "workload-read-" + Guid.NewGuid().ToString("N");
        var lifecycle = "workload-revision-" + Guid.NewGuid().ToString("N");
        var education = "workload-edu-" + Guid.NewGuid().ToString("N");
        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        using var approvalKey = RSA.Create(2048);
        var keyPath = Path.Combine(dir, "approval-private.pem");
        await using (var file = new FileStream(keyPath, new FileStreamOptions {
            Mode = FileMode.CreateNew, Access = FileAccess.Write, UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite }))
        await using (var writer = new StreamWriter(file))
            await writer.WriteAsync(approvalKey.ExportPkcs8PrivateKeyPem());
        try
        {
            using var certificate = X509Certificate2.CreateFromPemFile(Path.Combine(dir, "tls.crt"), Path.Combine(dir, "tls.key"));
            AppContext.SetSwitch("Npgsql.EnableLegacyTimestampBehavior", true);
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(content).Options;
            int authorId, educationAuthorId;
            await using (var db = new AppDbContext(options))
            {
                Assert.False(db.Database.HasPendingModelChanges());
                await db.Database.MigrateAsync();
                Assert.Empty(await db.Database.GetPendingMigrationsAsync());
                var role = await db.Roles.SingleOrDefaultAsync(r => r.Name == "Teacher");
                if (role == null)
                {
                    role = Role.Create("Teacher"); db.Roles.Add(role); await db.SaveChangesAsync();
                }
                var author = User.Create(null, "synthetic-hash", "Wire fixture teacher", role.Id,
                    username: "wire." + Guid.NewGuid().ToString("N"), isForeignNational: true);
                db.Users.Add(author); await db.SaveChangesAsync();
                authorId = author.Id;
                var educationAuthor = User.Create(null, "synthetic-hash", "Wire education teacher", role.Id,
                    username: "edu." + Guid.NewGuid().ToString("N"), isForeignNational: true);
                db.Users.Add(educationAuthor); await db.SaveChangesAsync(); educationAuthorId = educationAuthor.Id;
            }
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development", ContentRootPath = dir });
            builder.Configuration.Sources.Clear();
            builder.Logging.ClearProviders();
            builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = content, ["ConnectionStrings:McpIdentity"] = identity,
                ["McpIdentity:Enabled"] = "true", ["McpIdentity:Issuer"] = origin + "/api/mcp-identity/",
                ["AgentInterface:Enabled"] = "true", ["AgentInterface:ServiceEnabled"] = "true",
                ["AgentInterface:PublicOrigin"] = origin + "/", ["AgentInterface:StudioArticlesEnabled"] = "true",
                ["StudioArticles:PublishEnabled"] = "true", ["StudioArticles:PublicOrigin"] = origin + "/",
                [$"McpIdentity:WorkloadClients:{client}"] = "true", [$"McpIdentity:WorkloadClients:{reader}"] = "true",
                [$"McpIdentity:WorkloadClients:{lifecycle}"] = "true",
                [$"StudioArticles:Authors:{client}"] = authorId.ToString(),
                [$"StudioArticles:Authors:{lifecycle}"] = authorId.ToString(),
                [$"StudioArticles:ApprovalKeys:{client}:KeyId"] = keyId,
                [$"StudioArticles:ApprovalKeys:{client}:PublicKeyPem"] = approvalKey.ExportSubjectPublicKeyInfoPem(),
                [$"StudioArticles:ApprovalKeys:{lifecycle}:KeyId"] = keyId,
                [$"StudioArticles:ApprovalKeys:{lifecycle}:PublicKeyPem"] = approvalKey.ExportSubjectPublicKeyInfoPem(),
                [$"StudioArticles:RevisionClients:{lifecycle}"] = "true", [$"StudioArticles:LifecycleClients:{lifecycle}"] = "true",
                ["AgentInterface:StudioEducationEnabled"] = "true", ["StudioEducation:PublishEnabled"] = "true",
                [$"McpIdentity:WorkloadClients:{education}"] = "true", [$"StudioEducation:Clients:{education}"] = "true",
                [$"StudioEducation:Authors:{education}"] = educationAuthorId.ToString(), [$"StudioEducation:PublishClients:{education}"] = "true",
                [$"StudioEducation:ApprovalKeys:{education}:KeyId"] = keyId,
                [$"StudioEducation:ApprovalKeys:{education}:PublicKeyPem"] = approvalKey.ExportSubjectPublicKeyInfoPem()
            });
            builder.WebHost.ConfigureKestrel(o => o.Listen(IPAddress.Loopback, 18443, listen =>
            {
                listen.Protocols = HttpProtocols.Http1;
                listen.UseHttps(certificate);
            }));
            builder.Services.AddAuthentication("Bearer").AddJwtBearer();
            builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(content));
            builder.Services.AddScoped<IUnitOfWork, UnitOfWork>();
            builder.Services.AddScoped<IArticleRepository, ArticleRepository>();
            builder.Services.AddScoped<IUserRepository, UserRepository>();
            builder.Services.AddScoped<IGrammarLessonRepository, GrammarLessonRepository>();
            builder.Services.AddScoped<IVocabularyWordRepository, VocabularyWordRepository>();
            builder.Services.AddScoped<IContentLanguageRepository, ContentLanguageRepository>();
            builder.Services.AddScoped<ICourseRepository, CourseRepository>();
            builder.Services.AddScoped<IAuditLogRepository, AuditLogRepository>();
            builder.Services.AddScoped<IStudioArticleWriteScope, StudioArticleWriteScope>();
            builder.Services.AddMediatR(o =>
            {
                o.TypeEvaluator = type => type == typeof(StudioArticleHandler) || type == typeof(StudioEducationHandler) || type == typeof(GetArticleBySlugQueryHandler);
                o.RegisterServicesFromAssemblyContaining<StudioArticleHandler>();
            });
            Assert.True(McpOAuthHosting.AddWorkload(builder.Services, builder.Configuration, builder.Environment));
            Assert.True(AgentInterfaceHosting.AddPublic(builder.Services, builder.Configuration, builder.Environment, true));
            await using var app = builder.Build();
            McpOAuthHosting.UseIssuerGuard(app);
            AgentInterfaceHosting.UseTransportGuard(app, true);
            app.UseAuthentication();
            app.UseAuthorization();
            app.UseRateLimiter();
            McpOAuthHosting.MapEndpoints(app);
            AgentInterfaceHosting.MapPublic(app);
            AgentInterfaceHosting.MapWorkload(app);
            await using (var scope = app.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<McpIdentityDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
                await db.Database.MigrateAsync();
                Assert.Empty(await db.Database.GetPendingMigrationsAsync());
                var manager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
                string[] scopes = [AgentScopes.ArticlesRead, AgentScopes.ArticlesDraftWrite, AgentScopes.ArticlesPublish];
                await manager.CreateAsync(WorkloadClients.Descriptor(client, secret, scopes, resource));
                await manager.CreateAsync(WorkloadClients.Descriptor(reader, secret, [AgentScopes.ArticlesRead], resource));
                await manager.CreateAsync(WorkloadClients.Descriptor(lifecycle, secret, scopes, resource));
                await manager.CreateAsync(WorkloadClients.Descriptor(education, secret,
                    [AgentScopes.EducationRead, AgentScopes.EducationDraftWrite, AgentScopes.EducationPublish], resource));
            }
            await app.StartAsync();
            try
            {
                var start = new ProcessStartInfo("node") { WorkingDirectory = studio, UseShellExecute = false,
                    RedirectStandardOutput = true, RedirectStandardError = true };
                start.ArgumentList.Add("scripts/run-tests.ts");
                start.ArgumentList.Add("--only");
                start.ArgumentList.Add("tests/cross-runtime/tobe-wire-ci.test.ts");
                start.Environment.Clear();
                foreach (var name in new[] { "PATH", "HOME", "TMPDIR", "CI", "STUDIO_HOME", "STUDIO_PG_PORT", "LANG" })
                    if (Environment.GetEnvironmentVariable(name) is { } value) start.Environment[name] = value;
                start.Environment["TOBE_WIRE_ORIGIN"] = origin;
                start.Environment["TOBE_WIRE_CERT"] = Path.Combine(dir, "tls.crt");
                start.Environment["TOBE_WIRE_KEY"] = keyPath;
                start.Environment["TOBE_WIRE_KEY_ID"] = keyId;
                start.Environment["TOBE_WIRE_CLIENT"] = client;
                start.Environment["TOBE_WIRE_READER"] = reader;
                start.Environment["TOBE_WIRE_LIFECYCLE"] = lifecycle;
                start.Environment["TOBE_WIRE_EDUCATION"] = education;
                start.Environment["TOBE_WIRE_SECRET"] = secret;
                start.Environment["TOBE_WIRE_EVIDENCE"] = Path.Combine(dir, "tobe-wire-evidence.json");
                using var child = Process.Start(start) ?? throw new InvalidOperationException("Node fixture did not start.");
                var stdout = child.StandardOutput.ReadToEndAsync();
                var stderr = child.StandardError.ReadToEndAsync();
                using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(5));
                try { await child.WaitForExitAsync(timeout.Token); }
                catch { if (!child.HasExited) child.Kill(entireProcessTree: true); throw; }
                var output = (await stdout) + "\n" + (await stderr);
                Assert.False(output.Contains(secret, StringComparison.Ordinal), "Fixture output contained credential.");
                Assert.False(output.Contains("-----BEGIN PRIVATE KEY-----", StringComparison.Ordinal), "Fixture output contained key.");
                Assert.True(child.ExitCode == 0, output);
                Assert.Contains("B_MCP_07C_TOBE_STUDIO_WIRE_COMPLETE", output);
                using var evidence = JsonDocument.Parse(await File.ReadAllTextAsync(start.Environment["TOBE_WIRE_EVIDENCE"]!));
                var e = evidence.RootElement;
                await using var verify = new AppDbContext(options);
                var worker = Assert.Single(await verify.Articles.IgnoreQueryFilters().Where(a => a.IntegrationClient == client).ToListAsync());
                Assert.True(worker.IsPublished);
                Assert.Equal(e.GetProperty("workerId").GetString(), worker.Id.ToString());
                Assert.Equal(origin + "/articles/" + e.GetProperty("workerSlug").GetString(), worker.IntegrationPublicUrl);
                Assert.NotNull(worker.IntegrationApprovalId);
                var revisions = await verify.Articles.IgnoreQueryFilters().Where(a => a.IntegrationClient == lifecycle)
                    .OrderBy(a => a.IntegrationRevision).ToListAsync();
                Assert.Equal(2, revisions.Count);
                var first = revisions[0]; var second = revisions[1];
                Assert.False(first.IsPublished); Assert.True(second.IsPublished);
                Assert.Equal(second.Id, first.IntegrationSupersededByArticleId);
                Assert.Equal(first.Id, second.IntegrationReplacesArticleId);
                Assert.Equal(e.GetProperty("publicSlug").GetString(), second.Slug);
                Assert.Equal(e.GetProperty("firstId").GetString(), first.Id.ToString());
                Assert.Equal(e.GetProperty("secondId").GetString(), second.Id.ToString());
                Assert.Equal(first.IntegrationPublicUrl, second.IntegrationPublicUrl);
                Assert.Equal(0, await verify.Articles.IgnoreQueryFilters().CountAsync(a => a.IntegrationClient == reader));
                Assert.Equal(1, e.GetProperty("draftRequests").GetInt32());
                Assert.Equal(1, e.GetProperty("publishRequests").GetInt32());
                Assert.True(e.GetProperty("operationRequests").GetInt32() >= 1);
                Assert.True(e.GetProperty("committedBeforeSend").GetBoolean());
                Assert.True(e.GetProperty("draftHidden").GetBoolean());
                Assert.True(e.GetProperty("lost").GetBoolean());
                Assert.True(e.GetProperty("lifecyclePublished").GetBoolean());
                Console.WriteLine("B_MCP_07C_TOBE_POSTGRES_EVIDENCE_COMPLETE");
            }
            finally { await app.StopAsync(); }
        }
        finally { File.Delete(keyPath); }
    }
}
