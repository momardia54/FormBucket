import { type RouteConfig, index, layout, route } from "@react-router/dev/routes"

export default [
  index("routes/home.tsx"),
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.tsx"),

  // /forms and /email (0.4.0 addresses) go to the current website; POST /sites creates one.
  route("forms", "routes/to-site.tsx", { id: "to-site-forms" }),
  route("email", "routes/to-site.tsx", { id: "to-site-email" }),
  route("sites", "routes/to-site.tsx", { id: "to-site-sites" }),

  layout("routes/dashboard.tsx", [
    route("sites/:siteId", "routes/site.tsx"),
    route("sites/:siteId/settings", "routes/site.settings.tsx"),
    route("keys", "routes/keys.tsx"),
    route("blocked-ips", "routes/blocked-ips.tsx"),

    route("forms/:formId", "routes/form.tsx", [
      route("submissions", "routes/form.submissions.tsx"),
      route("analytics", "routes/form.analytics.tsx"),
      route("fields", "routes/form.fields.tsx"),
      route("connect", "routes/form.connect.tsx"),
      route("webhook", "routes/form.webhook.tsx"),
      route("email", "routes/form.email.tsx"),
      route("api", "routes/form.api.tsx"),
      route("protection", "routes/form.protection.tsx"),
      route("settings", "routes/form.settings.tsx"),
    ]),
  ]),

  // Resource routes (data only, no page): loaded by sheets and downloads.
  route("forms/:formId/submissions/:submissionId", "routes/form.submission.tsx"),
  route("forms/:formId/export", "routes/form.export.tsx"),
  route("forms/:formId/analytics/:kind", "routes/form.analytics-breakdown.tsx"),
  route("forms/:formId/fields/:field", "routes/form.field-insights.tsx"),

  // Addresses used before 0.4.0.
  route("setup", "routes/legacy.tsx", { id: "legacy-setup" }),
  route("forms/keys", "routes/legacy.tsx", { id: "legacy-keys" }),
  route("forms/blocked-ips", "routes/legacy.tsx", { id: "legacy-blocked-ips" }),
  route("forms/:formId/integration", "routes/legacy.tsx", { id: "legacy-integration" }),
] satisfies RouteConfig
