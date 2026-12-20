import {
  authenticateDiscordUser,
  createServiceClient,
  discordApi,
  errorResponse,
  eventsChannelId,
  getDiscordBotToken,
  HttpError,
  jsonResponse,
  corsHeaders,
  newsChannelId,
  requireDashboardAccess,
} from "../_shared/discord.ts";
import type { DiscordChannel } from "../_shared/discord.ts";

type RequestBody = { message?: string; channelId?: string; messageType?: unknown };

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
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const channelId = typeof body.channelId === "string" ? body.channelId.trim() : "";
    const messageType = body.messageType === undefined ? "custom" : body.messageType;
    if (!message || message.length > 1800) {
      throw new HttpError(400, "Write a message up to 1,800 characters long.");
    }
    if (!/^\d{17,20}$/.test(channelId)) {
      throw new HttpError(400, "Enter a valid Discord channel ID.");
    }
    if (
      typeof messageType !== "string" ||
      !["announcement", "event", "update", "custom"].includes(messageType)
    ) {
      throw new HttpError(400, "Choose a valid dashboard message type.");
    }
    const requiredChannelId = messageType === "announcement"
      ? newsChannelId
      : messageType === "event"
        ? eventsChannelId
        : null;
    if (requiredChannelId && channelId !== requiredChannelId) {
      throw new HttpError(400, "News and event messages must use their assigned channels.");
    }

    const service = createServiceClient();
    const { data: config, error: configError } = await service
      .from("discord_server_config")
      .select("guild_id")
      .eq("id", 1)
      .maybeSingle();
    if (configError) throw new HttpError(500, "Could not load Discord settings.");
    if (!config) throw new HttpError(503, "The Discord server has not been configured yet.");

    const botToken = getDiscordBotToken();
    await requireDashboardAccess(botToken, config.guild_id, discordUserId);
    const channels = await discordApi<DiscordChannel[]>(
      botToken,
      `/guilds/${config.guild_id}/channels`,
    );
    const targetChannel = channels.find((channel) =>
      channel.id === channelId && (channel.type === 0 || channel.type === 5)
    );
    if (!targetChannel) {
      throw new HttpError(400, "The channel ID must belong to the dashboard server and be a text or announcement channel.");
    }

    const { data: rateLimitClaimed, error: rateLimitError } = await service.rpc(
      "claim_discord_post",
      { p_discord_user_id: discordUserId },
    );
    if (rateLimitError) throw new HttpError(500, "Could not check the message rate limit.");
    if (!rateLimitClaimed) {
      throw new HttpError(429, "Please wait 30 seconds before sending another message.");
    }

    await discordApi(botToken, `/channels/${targetChannel.id}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content: `${message}\n\n— <@${discordUserId}>`,
        allowed_mentions: { parse: [] },
      }),
    });
    return jsonResponse({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
});
