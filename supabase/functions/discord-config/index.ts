import {
  authenticateDiscordUser,
  corsHeaders,
  createServiceClient,
  discordApi,
  errorResponse,
  getDiscordBotToken,
  HttpError,
  jsonResponse,
  requireGuildAdmin,
} from "../_shared/discord.ts";
import type { DiscordChannel, DiscordRole } from "../_shared/discord.ts";

type RequestBody = {
  action?: string;
  guildId?: string;
  roleId?: string;
  channelId?: string;
};

const isSnowflake = (value: string | undefined): value is string =>
  typeof value === "string" && /^\d{17,20}$/.test(value);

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

    if (body.action === "current") {
      const { data, error } = await service
        .from("discord_server_config")
        .select("guild_id,guild_name,role_id,role_name,channel_id,channel_name")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new HttpError(500, "Could not load Discord settings.");
      return jsonResponse({
        clientId: Deno.env.get("DISCORD_CLIENT_ID") || "",
        config: data ? {
          guildId: data.guild_id,
          guildName: data.guild_name,
          roleId: data.role_id,
          roleName: data.role_name,
          channelId: data.channel_id,
          channelName: data.channel_name,
        } : null,
      });
    }

    if (!isSnowflake(body.guildId)) throw new HttpError(400, "Enter a valid Discord server ID.");
    const botToken = getDiscordBotToken();
    const { guild, roles } = await requireGuildAdmin(botToken, body.guildId, discordUserId);
    const channels = await discordApi<DiscordChannel[]>(botToken, `/guilds/${body.guildId}/channels`);

    if (body.action === "options") {
      return jsonResponse({
        guild: { id: guild.id, name: guild.name },
        roles: roles
          .filter((role) => role.id !== guild.id && !role.managed)
          .map(({ id, name }) => ({ id, name })),
        channels: channels
          .filter((channel) => channel.type === 0 || channel.type === 5)
          .map(({ id, name }) => ({ id, name })),
      });
    }

    if (body.action === "save") {
      if (!isSnowflake(body.roleId) || !isSnowflake(body.channelId)) {
        throw new HttpError(400, "Choose a Discord role and channel.");
      }
      const role = roles.find((item) => item.id === body.roleId && !item.managed && item.id !== guild.id);
      const channel = channels.find((item) =>
        item.id === body.channelId && (item.type === 0 || item.type === 5)
      );
      if (!role || !channel) throw new HttpError(400, "The selected role or channel does not belong to that server.");

      const { error } = await service.from("discord_server_config").upsert({
        id: 1,
        guild_id: guild.id,
        guild_name: guild.name,
        role_id: role.id,
        role_name: role.name,
        channel_id: channel.id,
        channel_name: channel.name,
        updated_at: new Date().toISOString(),
        updated_by: discordUserId,
      }, { onConflict: "id" });
      if (error) throw new HttpError(500, "Could not save Discord settings.");
      return jsonResponse({
        config: {
          guildId: guild.id,
          guildName: guild.name,
          roleId: role.id,
          roleName: role.name,
          channelId: channel.id,
          channelName: channel.name,
        },
      });
    }

    throw new HttpError(400, "Unknown Discord configuration action.");
  } catch (error) {
    return errorResponse(error);
  }
});
