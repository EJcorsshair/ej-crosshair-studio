import {
  authenticateDiscordUser,
  corsHeaders,
  createServiceClient,
  discordApi,
  DiscordApiError,
  errorResponse,
  getDiscordBotToken,
  HttpError,
  jsonResponse,
  requireDashboardAccess,
  developerRoleId,
  requireDashboardRole,
  dashboardGuildId,
  dashboardRoleId,
} from "../_shared/discord.ts";
import type { DiscordChannel } from "../_shared/discord.ts";

type RequestBody = {
  action?: string;
  guildId?: string;
  channelId?: string;
  confirmed?: boolean;
};

const isSnowflake = (value: string | undefined): value is string =>
  typeof value === "string" && /^\d{17,20}$/.test(value);

const setupPlanVersion = 3;
type PlannedChannel = { name: string; type: 0 | 2; topic?: string; readOnly?: boolean };
type PlannedCategory = { name: string; channels: PlannedChannel[] };

const viewChannelPermission = 1n << 10n;
const sendMessagesPermission = 1n << 11n;
const connectPermission = 1n << 20n;
const speakPermission = 1n << 21n;

const professionalSetupPlan: PlannedCategory[] = [
  {
    name: "EJ Crosshair Studio",
    channels: [
      { name: "welcome", type: 0, readOnly: true, topic: "Start here for information about the EJ Crosshair Studio community." },
      { name: "announcements", type: 0, readOnly: true, topic: "Official EJ Crosshair Studio news and updates." },
      { name: "community", type: 0, topic: "Discuss EJ Crosshair Studio and share your crosshair setups." },
      { name: "support", type: 0, topic: "Ask for help with EJ Crosshair Studio." },
    ],
  },
  {
    name: "INFORMATION",
    channels: [
      { name: "rules", type: 0, readOnly: true, topic: "Community guidelines and expectations." },
      { name: "server-guide", type: 0, readOnly: true, topic: "How to use the server and find the right channels." },
      { name: "release-notes", type: 0, readOnly: true, topic: "Updates and changes to EJ Crosshair Studio." },
      { name: "status-updates", type: 0, readOnly: true, topic: "Service availability and important operational updates." },
    ],
  },
  {
    name: "COMMUNITY",
    channels: [
      { name: "general-chat", type: 0, topic: "General conversation with the EJ Crosshair Studio community." },
      { name: "crosshair-showcase", type: 0, topic: "Share crosshair designs, presets, and screenshots." },
      { name: "cs2-crosshairs", type: 0, topic: "Discuss and share crosshair setups for Counter-Strike 2." },
      { name: "valorant-crosshairs", type: 0, topic: "Discuss and share crosshair setups for VALORANT." },
      { name: "clips-and-screenshots", type: 0, topic: "Share gameplay clips and screenshots." },
      { name: "off-topic", type: 0, topic: "Conversations that do not fit elsewhere." },
    ],
  },
  {
    name: "SUPPORT",
    channels: [
      { name: "bug-reports", type: 0, topic: "Report reproducible issues with the app or website." },
      { name: "feature-requests", type: 0, topic: "Suggest improvements and vote on ideas." },
      { name: "known-issues", type: 0, readOnly: true, topic: "Track acknowledged issues and workarounds." },
      { name: "help-desk", type: 0, topic: "Get help with setup, profiles, and using the app." },
    ],
  },
  {
    name: "VOICE LOUNGE",
    channels: [
      { name: "Community Lounge", type: 2 },
      { name: "CS2 Squad 1", type: 2 },
      { name: "VALORANT Squad 1", type: 2 },
    ],
  },
];

const publicSetupPlan = professionalSetupPlan.map((category) => ({
  name: category.name,
  channels: category.channels.map(({ name, type }) => ({ name, type })),
}));

function getCategoryPermissionOverwrites(guildId: string) {
  return [{
    id: guildId,
    type: 0,
    allow: viewChannelPermission.toString(),
    deny: "0",
  }];
}

function getChannelPermissionOverwrites(guildId: string, channel: PlannedChannel) {
  if (channel.type === 2) {
    return [{
      id: guildId,
      type: 0,
      allow: (viewChannelPermission | connectPermission | speakPermission).toString(),
      deny: "0",
    }];
  }

  const everyoneAllow = viewChannelPermission |
    (channel.readOnly ? 0n : sendMessagesPermission);
  const everyoneDeny = channel.readOnly ? sendMessagesPermission : 0n;
  const overwrites = [{
    id: guildId,
    type: 0,
    allow: everyoneAllow.toString(),
    deny: everyoneDeny.toString(),
  }];

  if (channel.readOnly) {
    overwrites.push({
      id: dashboardRoleId,
      type: 0,
      allow: (viewChannelPermission | sendMessagesPermission).toString(),
      deny: "0",
    });
  }
  return overwrites;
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

    if (body.action === "current") {
      const { data, error } = await service
        .from("discord_server_config")
        .select("guild_id,guild_name,channel_id,channel_name")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new HttpError(500, "Could not load Discord settings.");
      const botToken = getDiscordBotToken();
      const { roles, member } = await requireDashboardRole(botToken, discordUserId);
      const currentConfig = data?.guild_id === dashboardGuildId ? data : null;
      return jsonResponse({
        clientId: Deno.env.get("DISCORD_CLIENT_ID") || "",
        dashboardGuildId,
        setupPlanVersion,
        canManageReleases: roles.some((role) => role.id === developerRoleId) &&
          member.roles.includes(developerRoleId),
        config: currentConfig ? {
          guildId: currentConfig.guild_id,
          guildName: currentConfig.guild_name,
          channelId: currentConfig.channel_id,
          channelName: currentConfig.channel_name,
        } : null,
      });
    }

    if (!isSnowflake(body.guildId)) throw new HttpError(400, "Enter a valid Discord server ID.");
    const botToken = getDiscordBotToken();
    const { guild } = await requireDashboardAccess(botToken, body.guildId, discordUserId);
    const channels = await discordApi<DiscordChannel[]>(botToken, `/guilds/${body.guildId}/channels`);

    if (body.action === "options") {
      return jsonResponse({
        guild: { id: guild.id, name: guild.name },
        channels: channels
          .filter((channel) => channel.type === 0 || channel.type === 5)
          .map(({ id, name }) => ({ id, name })),
        setupPlanVersion,
        setupPlan: publicSetupPlan,
        setupExisting: channels.map(({ name, type }) => ({ name, type })),
      });
    }

    if (body.action === "setup") {
      if (body.confirmed !== true) {
        throw new HttpError(400, "Confirm the professional server setup before creating channels.");
      }

      const created: string[] = [];
      const existing: string[] = [];
      let createdCategoryCount = 0;
      let createdChannelCount = 0;
      let rateLimited = false;

      setupCategories: for (const plannedCategory of professionalSetupPlan) {
        let categoryId = channels.find((channel) =>
          channel.type === 4 && channel.name.toLowerCase() === plannedCategory.name.toLowerCase()
        )?.id;
        if (!categoryId) {
          try {
            const category = await discordApi<DiscordChannel>(botToken, `/guilds/${body.guildId}/channels`, {
              method: "POST",
              body: JSON.stringify({
                name: plannedCategory.name,
                type: 4,
                permission_overwrites: getCategoryPermissionOverwrites(body.guildId),
              }),
            });
            categoryId = category.id;
          } catch (error) {
            if (error instanceof DiscordApiError && error.status === 429) {
              rateLimited = true;
              break;
            }
            throw error;
          }
          created.push(`Category: ${plannedCategory.name}`);
          createdCategoryCount += 1;
        } else {
          existing.push(`Category: ${plannedCategory.name}`);
        }
        if (!categoryId) throw new HttpError(500, "Discord did not return the created category ID.");

        for (const plannedChannel of plannedCategory.channels) {
          const found = channels.find((channel) =>
            (channel.type === plannedChannel.type || (plannedChannel.type === 0 && channel.type === 5)) &&
            channel.name.toLowerCase() === plannedChannel.name.toLowerCase()
          );
          if (found) {
            existing.push(plannedChannel.type === 2
              ? `Voice: ${plannedChannel.name}`
              : `#${plannedChannel.name}`);
            continue;
          }

          try {
            await discordApi<DiscordChannel>(botToken, `/guilds/${body.guildId}/channels`, {
              method: "POST",
              body: JSON.stringify({
                name: plannedChannel.name,
                type: plannedChannel.type,
                ...(plannedChannel.topic ? { topic: plannedChannel.topic } : {}),
                parent_id: categoryId,
                permission_overwrites: getChannelPermissionOverwrites(body.guildId, plannedChannel),
              }),
            });
          } catch (error) {
            if (error instanceof DiscordApiError && error.status === 429) {
              rateLimited = true;
              break setupCategories;
            }
            throw error;
          }
          created.push(plannedChannel.type === 2
            ? `Voice: ${plannedChannel.name}`
            : `#${plannedChannel.name}`);
          createdChannelCount += 1;
        }
      }

      return jsonResponse({
        guild: { id: guild.id, name: guild.name },
        setupPlanVersion,
        complete: !rateLimited,
        rateLimited,
        created,
        existing,
        createdCategoryCount,
        createdChannelCount,
      });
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
