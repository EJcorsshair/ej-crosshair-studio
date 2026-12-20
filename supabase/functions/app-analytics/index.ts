import {
  authenticateDiscordUser,
  corsHeaders,
  createServiceClient,
  dashboardGuildId,
  errorResponse,
  HttpError,
  jsonResponse,
  requireDashboardAccess,
} from "../_shared/discord.ts";

type RequestBody = {
  action?: string;
  providerAccessToken?: string;
};

const downloadBucket = "app-downloads";
const downloadObject = "EJCrosshairStudio-Setup.exe";
const analyticsSqlSetupRequired =
  "Usage tracking is not configured yet. Run supabase/app-analytics.sql in the Supabase SQL Editor.";

async function getPrivateUserKey(discordUserId: string): Promise<string> {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) throw new HttpError(503, "The analytics service is not configured.");

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(serviceRoleKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(discordUserId)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function recordMetric(
  service: ReturnType<typeof createServiceClient>,
  procedure: "record_app_login" | "record_app_download",
  userKey: string,
) {
  const { error } = await service.rpc(procedure, { p_user_key: userKey });
  if (error) {
    console.error("Could not save an app usage metric.", error.message);
    throw new HttpError(503, analyticsSqlSetupRequired);
  }
}

async function joinDashboardServer(
  discordUserId: string,
  providerAccessToken: string,
): Promise<"added" | "already_member" | "consent_required" | "unavailable"> {
  const botToken = Deno.env.get("DISCORD_BOT_TOKEN");
  if (!botToken) return "unavailable";

  try {
    const userResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bearer ${providerAccessToken}` },
    });
    if (userResponse.status === 401) return "consent_required";
    if (!userResponse.ok) return "unavailable";
    const discordUser = await userResponse.json() as { id?: string };
    if (discordUser.id !== discordUserId) return "unavailable";

    const response = await fetch(
      `https://discord.com/api/v10/guilds/${dashboardGuildId}/members/${discordUserId}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bot ${botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ access_token: providerAccessToken }),
      },
    );
    if (response.status === 201) return "added";
    if (response.status === 204) return "already_member";
    console.warn("Discord automatic server join failed.", response.status);
    return "unavailable";
  } catch (error) {
    console.warn("Discord automatic server join request failed.", error);
    return "unavailable";
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const { discordUserId } = await authenticateDiscordUser(request);
    const body = await request.json() as RequestBody;
    const service = createServiceClient();
    const userKey = await getPrivateUserKey(discordUserId);

    if (body.action === "login") {
      await recordMetric(service, "record_app_login", userKey);
      if (
        typeof body.providerAccessToken !== "string" ||
        body.providerAccessToken.length < 20 ||
        body.providerAccessToken.length > 5000
      ) {
        return jsonResponse({ ok: true, joinStatus: "consent_required" });
      }

      const joinStatus = await joinDashboardServer(
        discordUserId,
        body.providerAccessToken,
      );
      return jsonResponse({ ok: true, joinStatus });
    }

    if (body.action === "download") {
      const { data, error } = await service.storage
        .from(downloadBucket)
        .createSignedUrl(downloadObject, 60, { download: downloadObject });
      if (error || !data?.signedUrl) {
        console.error("Could not create the private installer link.", error?.message);
        throw new HttpError(503, "The secure installer download is unavailable.");
      }
      await recordMetric(service, "record_app_download", userKey);
      return jsonResponse({ ok: true, signedUrl: data.signedUrl });
    }

    if (body.action === "metrics") {
      await requireDashboardAccess(
        getDiscordBotToken(),
        dashboardGuildId,
        discordUserId,
      );
      const { data, error } = await service.rpc("get_app_usage_metrics");
      if (error) {
        console.error("Could not load app usage metrics.", error.message);
        throw new HttpError(503, analyticsSqlSetupRequired);
      }
      return jsonResponse({ ok: true, metrics: data });
    }

    throw new HttpError(400, "Choose a valid analytics action.");
  } catch (error) {
    return errorResponse(error);
  }
});
