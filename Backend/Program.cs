using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Feedback;
using FinancialPlanner.Backend.Hosting;
using FinancialPlanner.Backend.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using NLog.Extensions.Logging;
using System.Text;

var builder = WebApplication.CreateBuilder(args);
// One additional NLog provider next to the existing ones; console stays for local runs and smoke checks.
builder.Logging.AddNLog();
var hostsPlanner = builder.Configuration.GetValue<bool>("PlannerHosting:SingleSite");
if (hostsPlanner && !builder.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists)
    throw new InvalidOperationException("The single-site host requires the staged planner webroot.");
var jwtKey = builder.Configuration["Jwt:Key"];

// Add services to the container.
builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new OpenApiInfo { Title = "FinancialPlanner API", Version = "v1" });
    c.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Description = "Please enter JWT with Bearer into field. Example: Bearer {token}",
        Name = "Authorization",
        Type = SecuritySchemeType.ApiKey,
        Scheme = "Bearer"
    });
    c.AddSecurityRequirement(new OpenApiSecurityRequirement {
        {
            new OpenApiSecurityScheme {
                Reference = new OpenApiReference {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            new string[] {}
        }
    });
});

// Add DbContext
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// Add JwtService
builder.Services.AddScoped<JwtService>();

// Add FinancialCalculationService
builder.Services.AddScoped<FinancialCalculationService>();

// Configure JWT Authentication
builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = builder.Configuration["Jwt:Issuer"] ?? "FinancialPlannerAPI",
        ValidAudience = builder.Configuration["Jwt:Audience"] ?? "FinancialPlannerClient",
        IssuerSigningKey = string.IsNullOrEmpty(jwtKey) ? null
            : new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
    };
});

var useLoopbackForwardedFor = bool.TryParse(builder.Configuration["Feedback:UseLoopbackForwardedFor"], out var forwardFromLoopback)
    && forwardFromLoopback;
builder.AddFeedback(useLoopbackForwardedFor);

var app = builder.Build();

if (useLoopbackForwardedFor) app.UseForwardedHeaders();
app.Use(FeedbackFeature.ApplyPrivacyHeaders);

// The site is behind the existing HTTPS edge. Redirect locally only for the standalone API.
if (hostsPlanner)
{
    app.UsePlannerSite();
}
else
{
    if (app.Environment.IsDevelopment())
    {
        app.UseSwagger();
        app.UseSwaggerUI(c =>
        {
            c.SwaggerEndpoint("/swagger/v1/swagger.json", "FinancialPlanner API V1");
            c.RoutePrefix = string.Empty;
        });
    }
    app.UseHttpsRedirection();
}

app.UseRouting();
app.UseRateLimiter();

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
