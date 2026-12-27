using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Feedback;
using FinancialPlanner.Backend.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using System.Text;

var builder = WebApplication.CreateBuilder(args);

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
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(
            builder.Configuration["Jwt:Key"] ?? "ThisIsAVeryLongSecretKeyThatIsAtLeast256BitsLongForHS256Algorithm"))
    };
});

var feedbackEnabled = builder.Configuration.GetValue<bool>("Feedback:Enabled");
if (feedbackEnabled) builder.AddFeedback();

var app = builder.Build();

if (feedbackEnabled)
{
    if (builder.Configuration.GetValue<bool>("Feedback:UseLoopbackForwardedFor")) app.UseForwardedHeaders();
    app.Use(FeedbackEndpoints.ApplyPrivacyHeaders);
}

// Configure the HTTP request pipeline.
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

if (feedbackEnabled)
{
    app.UseRouting();
    app.UseRateLimiter();
    app.MapFeedback();
}

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
