import {
  authenticateDiscordUser,
  createServiceClient,
  discordApi,
  DiscordApiError,
  errorResponse,
  getDiscordBotToken,
  HttpError,
  jsonResponse,
  corsHeaders,
} from "../_shared/discord.ts";

type RequestBody = { message?: string };
type DiscordMember = { roles: string[] };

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
    if (!message || message.length > 1800) {
      throw new HttpError(400, "Write a message up to 1,800 characters long.");
    }

    const service = createServiceClient();
    const { data: config, error: configError } = await service
      .from("discord_server_config")
      .select("guild_id,role_id,channel_id")
      .eq("id", 1)
      .maybeSingle();
    if (configError) throw new HttpError(500, "Could not load Discord settings.");
    if (!config) throw new HttpError(503, "The Discord server has not been configured yet.");

    const botToken = getDiscordBotToken();
    let member: DiscordMember;
    try {
      member = await discordApi<DiscordMember>(
        botToken,
        `/guilds/${config.guild_id}/members/${discordUserId}`,
      );
    } catch (error) {
      if (error instanceof DiscordApiError && error.status === 404) {
        throw new HttpError(403, "Join the Discord server before sending a message.");
      }
      throw error;
    }
    if (!member.roles.includes(config.role_id)) {
      throw new HttpError(403, "You need the required Discord role to send messages.");
    }

    const { data: rateLimitClaimed, error: rateLimitError } = await service.rpc(
      "claim_discord_post",
      { p_discord_user_id: discordUserId },
    );
    if (rateLimitError) throw new HttpError(500, "Could not check the message rate limit.");
    if (!rateLimitClaimed) {
      throw new HttpError(429, "Please wait 30 seconds before sending another message.");
    }

    await discordApi(botToken, `/channels/${config.channel_id}/messages`, {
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
