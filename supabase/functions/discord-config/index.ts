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
  requireAnyGuildAdmin,
} from "../_shared/discord.ts";
import type { DiscordChannel } from "../_shared/discord.ts";

type RequestBody = {
  action?: string;
  guildId?: string;
  channelId?: string;
  confirmed?: boolean;
  discordAccessToken?: unknown;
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
        .select("guild_id,guild_name,channel_id,channel_name")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new HttpError(500, "Could not load Discord settings.");
      if (data) {
        await requireGuildAdmin(getDiscordBotToken(), data.guild_id, discordUserId);
      } else {
        await requireAnyGuildAdmin(body.discordAccessToken, discordUserId);
      }
      return jsonResponse({
        clientId: Deno.env.get("DISCORD_CLIENT_ID") || "",
        config: data ? {
          guildId: data.guild_id,
          guildName: data.guild_name,
          channelId: data.channel_id,
          channelName: data.channel_name,
        } : null,
      });
    }

    if (!isSnowflake(body.guildId)) throw new HttpError(400, "Enter a valid Discord server ID.");
    const botToken = getDiscordBotToken();
    const { guild } = await requireGuildAdmin(botToken, body.guildId, discordUserId);
    const channels = await discordApi<DiscordChannel[]>(botToken, `/guilds/${body.guildId}/channels`);

    if (body.action === "options") {
      return jsonResponse({
        guild: { id: guild.id, name: guild.name },
        channels: channels
          .filter((channel) => channel.type === 0 || channel.type === 5)
          .map(({ id, name }) => ({ id, name })),
      });
    }

    if (body.action === "setup") {
      if (body.confirmed !== true) {
        throw new HttpError(400, "Confirm the server setup before creating channels.");
      }

      const created: string[] = [];
      const existing: string[] = [];
      let category = channels.find((channel) =>
        channel.type === 4 && channel.name.toLowerCase() === "ej crosshair studio"
      );
      if (!category) {
        category = await discordApi<DiscordChannel>(botToken, `/guilds/${body.guildId}/channels`, {
          method: "POST",
          body: JSON.stringify({ name: "EJ Crosshair Studio", type: 4 }),
        });
        created.push("EJ Crosshair Studio");
      } else {
        existing.push("EJ Crosshair Studio");
      }

      const baselineChannels = [
        { name: "welcome", topic: "Start here for information about the EJ Crosshair Studio community." },
        { name: "announcements", topic: "Official EJ Crosshair Studio news and updates." },
        { name: "community", topic: "Discuss EJ Crosshair Studio and share your crosshair setups." },
        { name: "support", topic: "Ask for help with EJ Crosshair Studio." },
      ];
      for (const baselineChannel of baselineChannels) {
        const found = channels.find((channel) =>
          channel.type === 0 && channel.name.toLowerCase() === baselineChannel.name
        );
        if (found) {
          existing.push(`#${baselineChannel.name}`);
          continue;
        }
        await discordApi<DiscordChannel>(botToken, `/guilds/${body.guildId}/channels`, {
          method: "POST",
          body: JSON.stringify({
            ...baselineChannel,
            type: 0,
            parent_id: category.id,
          }),
        });
        created.push(`#${baselineChannel.name}`);
      }

      return jsonResponse({ guild: { id: guild.id, name: guild.name }, created, existing });
    }

    if (body.action === "save") {
      if (!isSnowflake(body.channelId)) {
        throw new HttpError(400, "Choose a Discord message channel.");
      }
      const channel = channels.find((item) =>
        item.id === body.channelId && (item.type === 0 || item.type === 5)
      );
      if (!channel) throw new HttpError(400, "The selected channel does not belong to that server.");

      const { error } = await service.from("discord_server_config").upsert({
        id: 1,
        guild_id: guild.id,
        guild_name: guild.name,
        role_id: null,
        role_name: null,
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
