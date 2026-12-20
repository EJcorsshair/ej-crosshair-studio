import {
  authenticateDiscordUser,
  corsHeaders,
  createServiceClient,
  dashboardGuildId,
  discordApi,
  releaseAnnouncementChannelId,
  errorResponse,
  getDiscordBotToken,
  HttpError,
  jsonResponse,
  requireDashboardDeveloperRole,
} from "../_shared/discord.ts";
import type { DiscordChannel } from "../_shared/discord.ts";

type RequestBody = {
  action?: string;
  version?: string;
  notes?: string;
  language?: string;
};

const installerBucket = "app-downloads";
const installerObject = "EJCrosshairStudio-Setup.exe";
const websiteUrl = "https://ejcorsshair.github.io/ej-crosshair-studio/";

function getReleaseDetails(body: RequestBody) {
  const version = typeof body.version === "string" ? body.version.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (!version || version.length > 50 || /[\r\n]/.test(version)) {
    throw new HttpError(400, "Enter a release version up to 50 characters long.");
  }
  if (!notes || notes.length > 1400) {
    throw new HttpError(400, "Enter release notes up to 1,400 characters long.");
  }
  if (body.language !== "da" && body.language !== "en") {
    throw new HttpError(400, "Choose Danish or English for the release announcement.");
  }
  return { version, notes, language: body.language };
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
    const botToken = getDiscordBotToken();
    await requireDashboardDeveloperRole(botToken, discordUserId);

    if (body.action === "prepare-upload") {
      const service = createServiceClient();
      const { data, error } = await service.storage
        .from(installerBucket)
        .createSignedUploadUrl(installerObject, { upsert: true });
      if (error || !data?.token) {
        throw new HttpError(503, "Could not prepare the secure installer upload.");
      }
      return jsonResponse({ path: installerObject, token: data.token });
    }

    if (body.action === "publish") {
      const { version, notes, language } = getReleaseDetails(body);
      const service = createServiceClient();
      const { data: config, error } = await service
        .from("discord_server_config")
        .select("guild_id")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new HttpError(500, "Could not load Discord settings.");
      if (!config) throw new HttpError(503, "The Discord server has not been configured yet.");
      if (config.guild_id !== dashboardGuildId) {
        throw new HttpError(503, "The configured Discord server does not match the dashboard server.");
      }
      const channels = await discordApi<DiscordChannel[]>(
        botToken,
        `/guilds/${dashboardGuildId}/channels`,
      );
      const releaseChannel = channels.find((channel) =>
        channel.id === releaseAnnouncementChannelId && (channel.type === 0 || channel.type === 5)
      );
      if (!releaseChannel) {
        throw new HttpError(503, "The configured release announcement channel is unavailable.");
      }

      const content = language === "en"
        ? `🚀 **EJ Crosshair Studio ${version} is here!**\n\n${notes}\n\nDownload the update: ${websiteUrl}`
        : `🚀 **EJ Crosshair Studio ${version} er klar!**\n\n${notes}\n\nHent opdateringen: ${websiteUrl}`;
      await discordApi(botToken, `/channels/${releaseChannel.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content,
          allowed_mentions: { parse: [] },
        }),
      });
      return jsonResponse({ ok: true });
    }

    throw new HttpError(400, "Choose a valid release action.");
  } catch (error) {
    return errorResponse(error);
  }
});
