require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  ModalBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
  RoleSelectMenuBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const commandGuildId = process.env.GUILD_ID;
const ownerId = process.env.OWNER_ID;
const botAdminIds = new Set(
  (process.env.BOT_ADMIN_IDS || process.env.ADMIN_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);
const botControlIds = new Set([ownerId, ...botAdminIds].filter(Boolean));
const allowedGuildIds = new Set(
  (process.env.ALLOWED_GUILD_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);

if (!token || !clientId) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID environment variable.');
  process.exit(1);
}

const dataDir = path.join(__dirname, '..', 'data');
const settingsPath = path.join(dataDir, 'welcome-settings.json');
fs.mkdirSync(dataDir, { recursive: true });

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch {
    return {};
  }
}

let settings = loadSettings();
if (!settings.giveaways) settings.giveaways = {};
if (!settings.giveawayMessages) settings.giveawayMessages = {};
if (!settings.messageStats) settings.messageStats = {};
if (!settings.giveawayTemplates) settings.giveawayTemplates = {};
if (!settings.stickies) settings.stickies = {};
if (!settings.partnerships) settings.partnerships = {};
if (!settings.partnerApplications) settings.partnerApplications = {};
if (!settings.partnerTickets) settings.partnerTickets = {};
if (!settings.sponsorGiveaways) settings.sponsorGiveaways = {};
if (!settings.guessNumberGames) settings.guessNumberGames = {};
if (!settings.autoReactions) settings.autoReactions = {};
if (!settings.globalBlacklist) settings.globalBlacklist = {};
if (!settings.botInvites) settings.botInvites = {};

function saveSettings() {
  const tempPath = `${settingsPath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tempPath, settingsPath);
}

// Discord 讯息大多由固定的简体中文文案组成；使用轻量转换层，避免改变成员自行填写的内容。
const traditionalPhrases = {
  '管理员': '管理員', '服务器': '伺服器', '成员': '成員', '用户': '使用者', '机器人': '機器人', '频道': '頻道',
  '身份组': '身分組', '身份': '身分', '下线': '離線', '在线': '線上', '总人数': '總人數', '总数': '總數', '人数': '人數', '数量': '數量',
  '消息': '訊息', '信息': '資訊', '帐号': '帳號', '账号': '帳號', '名称': '名稱', '编号': '編號', '等级': '等級',
  '设置': '設定', '开启': '開啟', '关闭': '關閉', '保存': '儲存', '刷新': '重新整理', '更新': '更新', '新增': '新增',
  '欢迎': '歡迎', '离开': '離開', '内容': '內容', '图片': '圖片', '惩罚': '處罰', '实行': '執行', '对象': '對象', '人员': '人員',
  '时间': '時間', '合作': '合作', '审核': '審核', '发布': '發布', '申请': '申請', '赞助': '贊助', '抽奖': '抽獎', '参加': '參加',
  '条件': '條件', '获奖': '獲獎', '选择': '選擇', '当前': '目前', '没有': '沒有', '已经': '已經', '请输入': '請輸入', '可用': '可用',
  '指令': '指令', '切换': '切換', '查看': '查看', '系统': '系統', '说明': '說明', '详细': '詳細', '统计': '統計', '状态': '狀態',
  '频道名称': '頻道名稱', '频道数量': '頻道數量', '成员数量': '成員數量', '加成数量': '加成數量', '正确数字': '正確數字',
  '时长': '時長', '分钟': '分鐘', '小时': '小時', '天数': '天數', '成功': '成功', '失败': '失敗', '原因': '原因', '目前': '目前',
  '全部': '全部', '真人': '真人', '频道 ID': '頻道 ID', '服务器 ID': '伺服器 ID', '管理消息': '管理訊息', '管理频道': '管理頻道',
};

function traditionalize(text) {
  let result = String(text ?? '');
  for (const [from, to] of Object.entries(traditionalPhrases)) result = result.replaceAll(from, to);
  return result;
}

function guildText(guildOrId, text) {
  const guildId = typeof guildOrId === 'string' ? guildOrId : guildOrId?.id;
  return getGuildSettings(guildId)?.language === 'zh-TW' ? traditionalize(text) : text;
}

function localizeResponseValue(guild, value) {
  if (!value || getGuildSettings(guild.id).language !== 'zh-TW') return value;
  if (typeof value === 'string') return traditionalize(value);
  if (Array.isArray(value)) return value.map((item) => localizeResponseValue(guild, item));
  if (value instanceof EmbedBuilder) {
    const embed = new EmbedBuilder(value.toJSON());
    for (const key of ['title', 'description', 'footer', 'author', 'fields']) {
      if (key === 'fields' && embed.data.fields) embed.data.fields = embed.data.fields.map((field) => ({ ...field, name: traditionalize(field.name), value: traditionalize(field.value) }));
      else if (key === 'footer' && embed.data.footer?.text) embed.data.footer.text = traditionalize(embed.data.footer.text);
      else if (key === 'author' && embed.data.author?.name) embed.data.author.name = traditionalize(embed.data.author.name);
      else if (typeof embed.data[key] === 'string') embed.data[key] = traditionalize(embed.data[key]);
    }
    return embed;
  }
  if (typeof value === 'object') {
    const result = { ...value };
    if (Object.prototype.hasOwnProperty.call(result, 'content')) result.content = traditionalize(result.content);
    if (result.embeds) result.embeds = result.embeds.map((embed) => localizeResponseValue(guild, embed));
    return result;
  }
  return value;
}

function localizeComponentJson(guild, component) {
  if (!component || getGuildSettings(guild.id).language !== 'zh-TW') return component;
  const result = { ...component };
  for (const key of ['label', 'placeholder', 'description', 'title']) {
    if (typeof result[key] === 'string') result[key] = traditionalize(result[key]);
  }
  if (Array.isArray(result.options)) result.options = result.options.map((option) => localizeComponentJson(guild, option));
  if (Array.isArray(result.components)) result.components = result.components.map((item) => localizeComponentJson(guild, item));
  return result;
}

function localizeInteractionPayload(interaction, payload) {
  if (!interaction.guild) return payload;
  if (typeof payload === 'string') return guildText(interaction.guild, payload);
  if (!payload || typeof payload !== 'object') return payload;
  const result = localizeResponseValue(interaction.guild, { ...payload });
  if (Array.isArray(result.components)) {
    result.components = result.components.map((component) => localizeComponentJson(interaction.guild, component.toJSON ? component.toJSON() : component));
  }
  return result;
}

function localizeInteractionResponses(interaction) {
  if (!interaction.guild || interaction.__localizedResponses) return;
  interaction.__localizedResponses = true;
  for (const method of ['reply', 'followUp', 'editReply', 'update']) {
    if (typeof interaction[method] !== 'function') continue;
    const original = interaction[method].bind(interaction);
    interaction[method] = (payload, ...args) => original(localizeInteractionPayload(interaction, payload), ...args);
  }
  if (typeof interaction.showModal === 'function') {
    const originalShowModal = interaction.showModal.bind(interaction);
    interaction.showModal = (modal, ...args) => originalShowModal(localizeComponentJson(interaction.guild, modal.toJSON ? modal.toJSON() : modal), ...args);
  }
}

function getGlobalBlacklistEntry(userId) {
  return settings.globalBlacklist[userId] || null;
}

function isGlobalBlacklisted(userId) {
  return Boolean(userId && getGlobalBlacklistEntry(userId));
}

function getStickySettings(guildId) {
  if (!settings.stickies[guildId]) settings.stickies[guildId] = { global: '', globalMessages: {}, channels: {}, refreshSeconds: 5 };
  settings.stickies[guildId].globalMessages ||= {};
  settings.stickies[guildId].channels ||= {};
  if (!Number.isInteger(settings.stickies[guildId].refreshSeconds)) settings.stickies[guildId].refreshSeconds = 5;
  return settings.stickies[guildId];
}

const stickyLocks = new Set();
const stickyRefreshTimers = new Map();

async function deleteStickyMessage(channel, messageId) {
  if (!messageId || !channel?.messages) return;
  const oldMessage = await channel.messages.fetch(messageId).catch(() => null);
  if (oldMessage) await oldMessage.delete().catch(() => {});
}

async function publishStickyToChannel(guild, channel, content) {
  if (!channel?.isTextBased?.() || !content) return null;
  const config = getStickySettings(guild.id);
  const channelConfig = config.channels[channel.id] || {};
  const oldMessageId = config.global ? config.globalMessages[channel.id] : channelConfig.messageId;
  await deleteStickyMessage(channel, oldMessageId);
  const sent = await channel.send({
    content: `__**置底内容：**__\n${content}`,
    allowedMentions: { parse: ['users', 'roles', 'everyone'] },
  }).catch((error) => { console.error('Could not send sticky message:', error); return null; });
  if (!sent) return null;
  if (config.global) config.globalMessages[channel.id] = sent.id;
  else config.channels[channel.id] = { content, messageId: sent.id };
  saveSettings();
  return sent;
}

async function refreshStickyForMessage(message) {
  if (!message.guild || message.author.bot || !message.channel?.isTextBased?.()) return;
  const config = getStickySettings(message.guild.id);
  const channelConfig = config.channels[message.channel.id];
  const content = config.global || channelConfig?.content;
  if (!content) return;
  if (stickyRefreshTimers.has(message.channel.id)) clearTimeout(stickyRefreshTimers.get(message.channel.id));
  const delay = Math.max(0, Number(config.refreshSeconds || 0)) * 1000;
  stickyRefreshTimers.set(message.channel.id, setTimeout(async () => {
    stickyRefreshTimers.delete(message.channel.id);
    if (stickyLocks.has(message.channel.id)) return;
    stickyLocks.add(message.channel.id);
    try { await publishStickyToChannel(message.guild, message.channel, content); }
    catch (error) { console.error('Sticky timer error:', error); }
    finally { stickyLocks.delete(message.channel.id); }
  }, delay));
}

async function setSticky(guild, channel, content, scope = 'current', refreshSeconds = 5) {
  const config = getStickySettings(guild.id);
  config.refreshSeconds = Math.max(0, Math.min(300, Number(refreshSeconds) || 0));
  if (scope === 'all') {
    config.global = content;
    config.globalMessages = {};
    const channels = guild.channels.cache.filter((item) => [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(item.type));
    for (const target of channels.values()) await publishStickyToChannel(guild, target, content);
  } else {
    for (const [channelId, messageId] of Object.entries(config.globalMessages)) {
      const target = await guild.channels.fetch(channelId).catch(() => null);
      await deleteStickyMessage(target, messageId);
    }
    config.global = '';
    config.globalMessages = {};
    config.channels[channel.id] = { content, messageId: '' };
    await publishStickyToChannel(guild, channel, content);
  }
  saveSettings();
}

async function cancelSticky(guild, channel, scope = 'current') {
  const config = getStickySettings(guild.id);
  if (scope === 'all') {
    for (const timer of stickyRefreshTimers.values()) clearTimeout(timer);
    stickyRefreshTimers.clear();
    for (const [channelId, messageId] of Object.entries(config.globalMessages)) {
      const target = await guild.channels.fetch(channelId).catch(() => null);
      await deleteStickyMessage(target, messageId);
    }
    config.global = '';
    config.globalMessages = {};
  } else {
    if (stickyRefreshTimers.has(channel.id)) clearTimeout(stickyRefreshTimers.get(channel.id));
    stickyRefreshTimers.delete(channel.id);
    const channelConfig = config.channels[channel.id];
    await deleteStickyMessage(channel, channelConfig?.messageId);
    delete config.channels[channel.id];
  }
  saveSettings();
}

function shanghaiDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(date);
}

function messageStatsFor(guildId, userId) {
  return settings.messageStats?.[guildId]?.[userId] || {};
}

function getMessageSummary(guildId, userId) {
  const daily = messageStatsFor(guildId, userId);
  const today = shanghaiDateKey();
  const now = new Date(`${today}T12:00:00+08:00`);
  const day = now.getUTCDay() || 7;
  const weekStart = new Date(now);
  weekStart.setUTCDate(now.getUTCDate() - day + 1);
  const monthPrefix = `${today.slice(0, 7)}-`;
  const weekKeys = new Set();
  for (let index = 0; index < 7; index += 1) {
    const current = new Date(weekStart);
    current.setUTCDate(weekStart.getUTCDate() + index);
    weekKeys.add(current.toISOString().slice(0, 10));
  }
  const entries = Object.entries(daily);
  return {
    today: Number(daily[today] || 0),
    week: entries.filter(([key]) => weekKeys.has(key)).reduce((sum, [, value]) => sum + Number(value || 0), 0),
    month: entries.filter(([key]) => key.startsWith(monthPrefix)).reduce((sum, [, value]) => sum + Number(value || 0), 0),
    total: Number(settings.giveawayMessages?.[guildId]?.[userId] || entries.reduce((sum, [, value]) => sum + Number(value || 0), 0)),
  };
}

const giveawayTimers = new Map();
const giveawayClaimTimers = new Map();
const giveawayCleanupTimers = new Map();
const pendingGiveawayDrafts = new Map();
const guessHintTimers = new Map();
const guessExpiryTimers = new Map();
const REROLL_WINDOW_MS = 7 * 86_400_000;
const GUESS_NUMBER_EXPIRY_MS = 24 * 60 * 60 * 1000;
let giveawayMessageSaveCounter = 0;

function getGuildSettings(guildId) {
  if (!settings[guildId]) {
    settings[guildId] = {
      language: 'zh-CN',
      setupChannelId: '',
      welcomeChannelId: '',
      leaveChannelId: '',
      welcomeMessage: '欢迎 {user} 加入 **{server}**！',
      leaveMessage: '{user} 已离开 **{server}**。',
      welcomeImage: '',
      leaveImage: '',
      dmWelcome: false,
      dmWelcomeMessage: '欢迎你加入 **{server}**！',
      autoRoleId: '',
      autoRoleIds: [],
      autoHumanRoleIds: [],
      autoBotRoleIds: [],
      rolePanel: {
        title: '身份组领取面板',
        description: '点击下方按钮领取或取消对应身份组。',
        roles: [],
        mode: 'buttons',
      },
      moderationLogChannelId: '',
      botLogChannelId: '',
      moderationPrefix: '!',
    serverStats: {
      enabled: false,
      showRoles: false,
      showChannels: false,
      showBoosts: false,
      showBoosters: false,
      showOffline: false,
      showBoostLevel: false,
      totalChannelId: '',
      onlineChannelId: '',
      botChannelId: '',
      totalName: '👥 成员：{count}',
      onlineName: '🟢 在线：{count}',
      botName: '🤖 机器人：{count}',
      roleChannelId: '',
      channelChannelId: '',
      boostChannelId: '',
      boosterChannelId: '',
      roleName: '🎭 身份组：{count}',
      channelName: '📚 频道：{count}',
      boostName: '🚀 加成：{count}',
      boosterName: '💎 加成人数：{count}',
      offlineChannelId: '',
      boostLevelChannelId: '',
      offlineName: '⚫ 下线人数：{count}',
      boostLevelName: '⭐ 加成等级：{count}',
    },
    };
  }
  if (!['zh-CN', 'zh-TW'].includes(settings[guildId].language)) settings[guildId].language = 'zh-CN';
  if (!Object.prototype.hasOwnProperty.call(settings[guildId], 'setupChannelId')) settings[guildId].setupChannelId = '';
  if (!Object.prototype.hasOwnProperty.call(settings[guildId], 'autoRoleId')) settings[guildId].autoRoleId = '';
  if (!Array.isArray(settings[guildId].autoRoleIds)) {
    settings[guildId].autoRoleIds = settings[guildId].autoRoleId ? [settings[guildId].autoRoleId] : [];
  }
  if (!Array.isArray(settings[guildId].autoHumanRoleIds)) settings[guildId].autoHumanRoleIds = [...settings[guildId].autoRoleIds];
  if (!Array.isArray(settings[guildId].autoBotRoleIds)) settings[guildId].autoBotRoleIds = [...settings[guildId].autoRoleIds];
  if (!settings[guildId].rolePanel) {
    settings[guildId].rolePanel = {
      title: '身份组领取面板',
      description: '点击下方按钮领取或取消对应身份组。',
      roles: [],
      mode: 'buttons',
    };
  }
  if (!['buttons', 'select'].includes(settings[guildId].rolePanel.mode)) settings[guildId].rolePanel.mode = 'buttons';
  if (!Object.prototype.hasOwnProperty.call(settings[guildId], 'moderationLogChannelId')) {
    settings[guildId].moderationLogChannelId = '';
  }
  if (!Object.prototype.hasOwnProperty.call(settings[guildId], 'botLogChannelId')) {
    settings[guildId].botLogChannelId = '';
  }
  if (!Object.prototype.hasOwnProperty.call(settings[guildId], 'moderationPrefix')) {
    settings[guildId].moderationPrefix = '!';
  }
  if (!settings[guildId].warns || typeof settings[guildId].warns !== 'object') settings[guildId].warns = {};
  if (!settings[guildId].serverStats) settings[guildId].serverStats = {};
  settings[guildId].serverStats = {
    enabled: false,
    categoryId: '',
    showTotal: true,
    showHumans: true,
    showOnline: true,
    showBots: true,
    showRoles: false,
    showChannels: false,
    showBoosts: false,
    showBoosters: false,
    showOffline: false,
    showBoostLevel: false,
    totalChannelId: '',
    humanChannelId: '',
    onlineChannelId: '',
    botChannelId: '',
    totalName: '👥 总人数：{count}',
    humanName: '👤 真人：{count}',
    onlineName: '🟢 在线：{count}',
    botName: '🤖 机器人：{count}',
    roleChannelId: '',
    channelChannelId: '',
    boostChannelId: '',
    boosterChannelId: '',
    roleName: '🎭 身份组：{count}',
    channelName: '📚 频道：{count}',
    boostName: '🚀 加成：{count}',
    boosterName: '💎 加成人数：{count}',
    offlineChannelId: '',
    boostLevelChannelId: '',
    offlineName: '⚫ 下线人数：{count}',
    boostLevelName: '⭐ 加成等级：{count}',
    ...settings[guildId].serverStats,
  };
  if (!settings[guildId].partnership) settings[guildId].partnership = {};
  settings[guildId].partnership = {
    reviewChannelId: '',
    forumChannelId: '',
    textChannelId: '',
    partnerCategoryId: '',
    ticketCategoryId: '',
    ...settings[guildId].partnership,
  };
  if (!settings[guildId].sponsorGiveaway) settings[guildId].sponsorGiveaway = {};
  settings[guildId].sponsorGiveaway = {
    reviewChannelId: '',
    publishChannelId: '',
    ...settings[guildId].sponsorGiveaway,
  };
  if (settings[guildId].serverStats.totalName === '👥 成员：{count}') settings[guildId].serverStats.totalName = '👥 总人数：{count}';
  return settings[guildId];
}

function isGuildAllowed(guildId) {
  return allowedGuildIds.size === 0 || allowedGuildIds.has(guildId);
}

function getWarnRecords(guildId, userId) {
  const config = getGuildSettings(guildId);
  if (!Array.isArray(config.warns[userId])) config.warns[userId] = [];
  return config.warns[userId];
}

function addWarnRecord(guildId, userId, reason, executorId) {
  const records = getWarnRecords(guildId, userId);
  records.push({ reason, executorId, createdAt: Date.now() });
  saveSettings();
  return records.length;
}

function removeLatestWarn(guildId, userId) {
  const records = getWarnRecords(guildId, userId);
  if (!records.length) return null;
  const removed = records.pop();
  saveSettings();
  return { removed, remaining: records.length };
}

function clearWarnRecords(guildId, userId) {
  const records = getWarnRecords(guildId, userId);
  const count = records.length;
  records.length = 0;
  saveSettings();
  return count;
}

function isBotOwner(userId) {
  return Boolean(userId && botControlIds.has(userId));
}

async function fetchBotMember(guild) {
  return guild.members.me || await guild.members.fetchMe().catch(() => null);
}

async function isGuildUsable(guild) {
  return Boolean(guild);
}

async function canManage(interaction) {
  if (!interaction.guild) return false;
  if (isBotOwner(interaction.user?.id)) return true;
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return false;
  return true;
}

function replacePlaceholders(text, member) {
  const guild = member.guild;
  const humanCount = guild.members.cache.filter((item) => !item.user.bot).size;
  const botCount = guild.members.cache.filter((item) => item.user.bot).size;
  const onlineCount = guild.members.cache.filter((item) => item.presence && item.presence.status !== 'offline').size;
  const offlineCount = Math.max(0, guild.memberCount - onlineCount);
  const joinedAt = member.joinedAt ? new Date(member.joinedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '未知';
  const createdAt = member.user.createdAt ? new Date(member.user.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '未知';
  return text
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{mention}', `<@${member.id}>`)
    .replaceAll('{username}', member.user.username)
    .replaceAll('{tag}', member.user.tag)
    .replaceAll('{userId}', member.id)
    .replaceAll('{server}', guild.name)
    .replaceAll('{serverId}', guild.id)
    .replaceAll('{count}', String(guild.memberCount))
    .replaceAll('{memberCount}', String(guild.memberCount))
    .replaceAll('{memberNumber}', String(guild.memberCount))
    .replaceAll('{joinPosition}', String(guild.memberCount))
    .replaceAll('{humanCount}', String(humanCount))
    .replaceAll('{botCount}', String(botCount))
    .replaceAll('{onlineCount}', String(onlineCount))
    .replaceAll('{offlineCount}', String(offlineCount))
    .replaceAll('{joinedAt}', joinedAt)
    .replaceAll('{createdAt}', createdAt);
}

function panelEmbed(guild, config) {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('欢迎 / 离开系统设置')
    .setDescription(
      `欢迎频道：${config.welcomeChannelId ? `<#${config.welcomeChannelId}>` : '未设置'}\n` +
      `离开频道：${config.leaveChannelId ? `<#${config.leaveChannelId}>` : '未设置'}\n` +
      `欢迎图片：${config.welcomeImage ? '已设置' : '未设置'}\n` +
      `离开图片：${config.leaveImage ? '已设置' : '未设置'}\n` +
      `私讯欢迎：${config.dmWelcome ? '开启' : '关闭'}\n\n` +
      '可用变数：`{user}` `{username}` `{tag}` `{userId}` `{server}` `{serverId}`\n' +
      '**变数用途：**\n' +
      '`{user}`：提及成员 · `{username}`：用户名 · `{tag}`：用户名#标签\n' +
      '`{userId}`：成员 ID · `{server}`：服务器名称 · `{serverId}`：服务器 ID\n' +
      '`{count}` / `{memberCount}` / `{memberNumber}`：当前服务器总人数\n' +
      '`{joinPosition}`：成员加入时的当前人数（可当作入群序号显示）\n' +
      '`{humanCount}`：真人数量 · `{botCount}`：机器人数量\n' +
      '`{onlineCount}`：在线数量 · `{offlineCount}`：离线数量\n' +
      '`{joinedAt}`：成员加入时间 · `{createdAt}`：成员账号创建时间',
    )
    .setFooter({ text: `${guild.name} · 只有授权用户可以操作` });
}

function panelComponents(config) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('welcome_channel').setLabel('设置欢迎频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('leave_channel').setLabel('设置离开频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('welcome_message').setLabel('设置欢迎内容').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('leave_message').setLabel('设置离开内容').setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('welcome_image').setLabel('设置欢迎图片').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('leave_image').setLabel('设置离开图片').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('dm_welcome').setLabel(config.dmWelcome ? '关闭私讯欢迎' : '开启私讯欢迎').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('dm_message').setLabel('设置私讯内容').setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('welcome_refresh').setLabel('刷新面板').setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function rolePanelEmbed(guild, roleConfig) {
  const roleLines = roleConfig.roles.length
    ? roleConfig.roles.map((item) => `• ${guild.roles.cache.has(item.roleId) ? `<@&${item.roleId}>` : `已删除身份组（ID：${item.roleId}）`} — ${item.label}`).join('\n')
    : '目前还没有设置身份组。';
  return new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle(roleConfig.title)
    .setDescription(`${roleConfig.description}\n\n${roleLines}`)
    .setFooter({ text: `${guild.name} · ${roleConfig.mode === 'select' ? '使用下拉选单领取或取消身份组' : '点击按钮领取或取消身份组'}` });
}

async function pruneDeletedRolePanelEntries(guild, roleConfig = getGuildSettings(guild.id).rolePanel) {
  const roles = await guild.roles.fetch().catch(() => guild.roles.cache);
  const before = roleConfig.roles.length;
  roleConfig.roles = roleConfig.roles.filter((item) => item?.roleId && roles.has(item.roleId));
  const removed = before - roleConfig.roles.length;
  if (removed > 0) saveSettings();
  return removed;
}

function rolePanelButtons(roleConfig) {
  const buttons = roleConfig.roles.slice(0, 25).map((item) =>
    new ButtonBuilder()
      .setCustomId(`role_toggle:${item.roleId}`)
      .setLabel(item.label.slice(0, 80))
      .setStyle(ButtonStyle.Primary),
  );
  const rows = [];
  for (let index = 0; index < buttons.length; index += 5) {
    rows.push(new ActionRowBuilder().addComponents(buttons.slice(index, index + 5)));
  }
  return rows;
}

function rolePanelSelect(roleConfig) {
  if (!roleConfig.roles.length) return [];
  const menu = new StringSelectMenuBuilder()
    .setCustomId('role_select')
    .setPlaceholder('选择身份组以领取或取消')
    .setMinValues(1)
    .setMaxValues(Math.min(roleConfig.roles.length, 25))
    .addOptions(roleConfig.roles.slice(0, 25).map((item) => new StringSelectMenuOptionBuilder()
      .setLabel(item.label.slice(0, 100))
      .setValue(item.roleId)
      .setDescription('点击领取或取消这个身份组')));
  return [new ActionRowBuilder().addComponents(menu)];
}

function rolePanelPublicComponents(roleConfig) {
  return roleConfig.mode === 'select' ? rolePanelSelect(roleConfig) : rolePanelButtons(roleConfig);
}

function roleConfigComponents(roleConfig) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('role_title').setLabel('设置面板标题').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('role_description').setLabel('设置面板文字').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('role_add').setLabel('添加身份组').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('role_remove').setLabel('移除身份组').setStyle(ButtonStyle.Danger),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('role_mode').setLabel(roleConfig.mode === 'select' ? '切换为按钮模式' : '切换为下拉选单').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('role_refresh').setLabel('刷新').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('role_publish').setLabel('发布到当前频道').setStyle(ButtonStyle.Success),
    ),
  ];
}

function moderationPanelEmbed(guild, config) {
  return new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle('管理员惩罚系统设置')
    .setDescription(`惩罚日志频道：${config.moderationLogChannelId ? `<#${config.moderationLogChannelId}>` : '未设置'}\nPrefix 指令符号：\`${config.moderationPrefix}\`（使用 /prefix 修改）\n\n每次 warn、unwarn、clearwarn、mute、unmute、kick、ban、unban 操作都会记录到这个频道。`)
    .setFooter({ text: `${guild.name} · 只有拥有管理服务器权限者可以操作` });
}

function moderationPanelComponents() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('moderation_log_channel').setLabel('设置惩罚日志频道').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('moderation_refresh').setLabel('刷新').setStyle(ButtonStyle.Secondary),
  )];
}

function serverStatsEmbed(guild, config) {
  const stats = config.serverStats;
  const statLines = [
    ['showTotal', '总人数', 'totalChannelId'],
    ['showHumans', '真人成员', 'humanChannelId'],
    ['showOnline', '在线人数', 'onlineChannelId'],
    ['showBots', '机器人数量', 'botChannelId'],
    ['showRoles', '身份组数量', 'roleChannelId'],
    ['showChannels', '频道数量', 'channelChannelId'],
    ['showBoosts', '服务器加成数量', 'boostChannelId'],
    ['showBoosters', '加成人数', 'boosterChannelId'],
    ['showOffline', '下线人数', 'offlineChannelId'],
    ['showBoostLevel', '加成等级', 'boostLevelChannelId'],
  ].filter(([showKey]) => stats[showKey]).map(([, label, channelKey]) => `${label}：${stats[channelKey] ? `<#${stats[channelKey]}>` : '待创建'}`);
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('服务器统计设置')
    .setDescription(`状态：${stats.enabled ? '开启' : '关闭'}\n统计类别：${stats.categoryId ? `<#${stats.categoryId}>` : '尚未创建'}\n\n` +
      `${statLines.length ? statLines.join('\n') : '尚未选择统计项目。'}\n\n` +
      '支持变量：`{count}`。频道名称可以自由加入表情符号；统计语音频道禁止成员加入连接。')
    .setFooter({ text: `${guild.name} · 统计频道会自动更新` });
}

function serverStatsComponents(stats) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('serverstats_menu')
    .setPlaceholder('选择要显示的统计项目（可多选）')
    .setMinValues(0)
    .setMaxValues(10)
    .addOptions(
      { label: '总人数', value: 'total', description: '显示服务器真人与机器人总人数', default: stats.showTotal },
      { label: '真人成员', value: 'humans', description: '显示排除机器人的成员数量', default: stats.showHumans },
      { label: '在线人数', value: 'online', description: '显示当前在线人数', default: stats.showOnline },
      { label: '机器人数量', value: 'bots', description: '显示服务器中的机器人数量', default: stats.showBots },
      { label: '身份组数量', value: 'roles', description: '显示服务器身份组数量', default: stats.showRoles },
      { label: '频道数量', value: 'channels', description: '显示服务器频道数量', default: stats.showChannels },
      { label: '服务器加成数量', value: 'boosts', description: '显示服务器目前获得的加成数量', default: stats.showBoosts },
      { label: '加成人数', value: 'boosters', description: '显示目前提供服务器加成的成员数量', default: stats.showBoosters },
      { label: '下线人数', value: 'offline', description: '显示目前离线成员数量', default: stats.showOffline },
      { label: '加成等级', value: 'boostLevel', description: '显示服务器目前的加成等级', default: stats.showBoostLevel },
    );
  return [
    new ActionRowBuilder().addComponents(menu),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('serverstats_names_setup').setLabel('设置所有频道名称').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('serverstats_update').setLabel('刷新').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('serverstats_toggle').setLabel(stats.enabled ? '关闭统计' : '开启统计').setStyle(stats.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
    ),
  ];
}

function serverStatsModal(stats) {
  const fields = [
    ['total_name', '总人数频道名称', stats.totalName, '例如：👥 总人数：{count}'],
    ['human_name', '真人成员频道名称', stats.humanName, '例如：👤 真人：{count}'],
    ['online_name', '在线统计频道名称', stats.onlineName, '例如：🟢 在线：{count}'],
    ['bot_name', '机器人统计频道名称', stats.botName, '例如：🤖 机器人：{count}'],
  ];
  return new ModalBuilder().setCustomId('serverstats_modal').setTitle('设置服务器统计频道').addComponents(
    ...fields.map(([id, label, value, placeholder]) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setValue(value).setPlaceholder(placeholder).setMaxLength(100))),
  );
}

function serverStatsMoreModal(stats) {
  const fields = [
    ['role_name', '身份组数量频道名称', stats.roleName, '例如：🎭 身份组：{count}'],
    ['channel_name', '频道数量频道名称', stats.channelName, '例如：📚 频道：{count}'],
    ['boost_name', '加成数量频道名称', stats.boostName, '例如：🚀 加成：{count}'],
    ['booster_name', '加成人数频道名称', stats.boosterName, '例如：💎 加成人数：{count}'],
  ];
  return new ModalBuilder().setCustomId('serverstats_more_modal').setTitle('设置更多统计频道').addComponents(
    ...fields.map(([id, label, value, placeholder]) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setValue(value).setPlaceholder(placeholder).setMaxLength(100))),
  );
}

function serverStatsExtraModal(stats) {
  const fields = [
    ['offline_name', '下线人数频道名称', stats.offlineName, '例如：⚫ 下线人数：{count}'],
    ['boost_level_name', '加成等级频道名称', stats.boostLevelName, '例如：⭐ 加成等级：{count}'],
  ];
  return new ModalBuilder().setCustomId('serverstats_extra_modal').setTitle('设置新增统计名称').addComponents(
    ...fields.map(([id, label, value, placeholder]) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setValue(value).setPlaceholder(placeholder).setMaxLength(100))),
  );
}

const serverStatsInFlight = new Set();
const serverStatsMemberSync = new Set();

async function updateServerStats(guild) {
  if (!guild || serverStatsInFlight.has(guild.id)) return;
  const initialStats = getGuildSettings(guild.id).serverStats;
  if (!initialStats.enabled) return;
  serverStatsInFlight.add(guild.id);
  try {
    await performServerStatsUpdate(guild);
  } finally {
    serverStatsInFlight.delete(guild.id);
  }
}

async function performServerStatsUpdate(guild) {
  const config = getGuildSettings(guild.id);
  const stats = config.serverStats;
  if (!stats.enabled) return;
  if (!serverStatsMemberSync.has(guild.id)) {
    await guild.members.fetch().catch((error) => console.error(`Could not load members for server stats in ${guild.id}:`, error.message));
    serverStatsMemberSync.add(guild.id);
  }
  const members = guild.members.cache;
  let category = stats.categoryId ? await guild.channels.fetch(stats.categoryId).catch(() => null) : null;
  if (!category || category.type !== ChannelType.GuildCategory) {
    category = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && channel.name === '服务器统计') || null;
  }
  if (!category || category.type !== ChannelType.GuildCategory) {
    category = await guild.channels.create({
      name: '服务器统计',
      type: ChannelType.GuildCategory,
      permissionOverwrites: [{ id: guild.id, deny: [PermissionFlagsBits.Connect] }],
      reason: '创建服务器统计类别',
    }).catch((error) => { console.error('Could not create stats category:', error); return null; });
    if (!category) return;
  }
  if (stats.categoryId !== category.id) {
    stats.categoryId = category.id;
    saveSettings();
  }
  await category.permissionOverwrites.edit(guild.id, { Connect: false }).catch(() => {});
  const botMember = await fetchBotMember(guild);
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels | PermissionFlagsBits.ViewChannel)) {
    console.error(`Cannot update server stats in ${guild.id}: Bot needs ViewChannel and ManageChannels permissions.`);
    return;
  }
  await category.permissionOverwrites.edit(botMember.id, {
    ViewChannel: true,
    Connect: true,
    ManageChannels: true,
  }).catch(() => {});
  const values = {
    total: members.size || guild.memberCount,
    humans: members.filter((member) => !member.user.bot).size,
    online: members.filter((member) => member.presence && member.presence.status !== 'offline').size,
    bots: members.filter((member) => member.user.bot).size,
    roles: guild.roles.cache.filter((role) => role.id !== guild.id).size,
    channels: guild.channels.cache.filter((channel) => channel.type !== ChannelType.GuildCategory).size,
    boosts: guild.premiumSubscriptionCount || 0,
    boosters: guild.members.cache.filter((member) => member.premiumSince).size,
    offline: members.filter((member) => !member.presence || member.presence.status === 'offline').size,
    boostLevel: ({ NONE: 0, TIER_1: 1, TIER_2: 2, TIER_3: 3 }[guild.premiumTier] ?? (Number.isFinite(Number(guild.premiumTier)) ? Number(guild.premiumTier) : 0)),
  };
  const definitions = [
    ['totalChannelId', 'totalName', 'showTotal', values.total],
    ['humanChannelId', 'humanName', 'showHumans', values.humans],
    ['onlineChannelId', 'onlineName', 'showOnline', values.online],
    ['botChannelId', 'botName', 'showBots', values.bots],
    ['roleChannelId', 'roleName', 'showRoles', values.roles],
    ['channelChannelId', 'channelName', 'showChannels', values.channels],
    ['boostChannelId', 'boostName', 'showBoosts', values.boosts],
    ['boosterChannelId', 'boosterName', 'showBoosters', values.boosters],
    ['offlineChannelId', 'offlineName', 'showOffline', values.offline],
    ['boostLevelChannelId', 'boostLevelName', 'showBoostLevel', values.boostLevel],
  ];
  for (const [channelKey, nameKey, showKey, count] of definitions) {
    let channel = stats[channelKey] ? guild.channels.cache.get(stats[channelKey]) || null : null;
    if (stats[channelKey] && !channel) {
      channel = await guild.channels.fetch(stats[channelKey]).catch((error) => {
        if (error.code !== 10003) console.error(`Could not fetch stats channel ${stats[channelKey]} in ${guild.id}:`, error.message);
        return error.code === 10003 ? null : undefined;
      });
      if (channel === undefined) continue;
    }
    if (!stats[showKey]) {
      if (channel) await channel.delete('关闭服务器统计项目').catch(() => {});
      stats[channelKey] = '';
      continue;
    }
    const desiredName = stats[nameKey].replaceAll('{count}', String(count)).slice(0, 100);
    if (!channel || channel.type !== ChannelType.GuildVoice) {
      const desiredPrefix = desiredName.split(/[：:]/)[0];
      const existingChannel = guild.channels.cache.find((candidate) => candidate.type === ChannelType.GuildVoice
        && candidate.parentId === category.id
        && (candidate.name === desiredName || (desiredPrefix && candidate.name.startsWith(desiredPrefix))));
      channel = existingChannel || null;
    }
    if (!channel) {
      channel = await guild.channels.create({
        name: desiredName,
        type: ChannelType.GuildVoice,
        parent: category.id,
        permissionOverwrites: [
          { id: guild.id, deny: [PermissionFlagsBits.Connect] },
          { id: botMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] },
        ],
        reason: '创建服务器统计频道',
      }).catch((error) => { console.error('Could not create stats channel:', error); return null; });
      if (!channel) continue;
    }
    if (stats[channelKey] !== channel.id) {
      stats[channelKey] = channel.id;
      saveSettings();
    }
    if (channel.parentId !== category.id) await channel.setParent(category.id).catch(() => {});
    await channel.permissionOverwrites.edit(botMember.id, {
      ViewChannel: true,
      Connect: true,
      ManageChannels: true,
    }).catch(() => {});
    await channel.permissionOverwrites.edit(guild.id, { Connect: false }).catch(() => {});
    await channel.setName(desiredName).catch(console.error);
  }
  saveSettings();
}

const serverStatsTimers = new Map();
function scheduleServerStatsUpdate(guild) {
  if (!guild || !getGuildSettings(guild.id).serverStats.enabled) return;
  if (serverStatsTimers.has(guild.id)) clearTimeout(serverStatsTimers.get(guild.id));
  serverStatsTimers.set(guild.id, setTimeout(() => {
    serverStatsTimers.delete(guild.id);
    updateServerStats(guild).catch((error) => console.error('Could not refresh server stats:', error));
  }, 1500));
}

// 使用单一全局定时器进行低频兜底刷新，避免为每个服务器创建常驻 interval。
const serverStatsRefreshInterval = setInterval(() => {
  for (const guild of client.guilds.cache.values()) {
    if (getGuildSettings(guild.id).serverStats.enabled) {
      updateServerStats(guild).catch((error) => console.error('Could not refresh server stats:', error));
    }
  }
}, 60_000);
serverStatsRefreshInterval.unref?.();

function parseDuration(value, maxDays = 28) {
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*(seconds?|secs?|sec|s|minutes?|mins?|min|m|hours?|hrs?|hr|h|days?|d|weeks?|w)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const units = {
    s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
    m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
    h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000,
    d: 86_400_000, day: 86_400_000, days: 86_400_000,
    w: 604_800_000, week: 604_800_000, weeks: 604_800_000,
  };
  const milliseconds = amount * units[match[2].toLowerCase()];
  return milliseconds > 0 && milliseconds <= maxDays * 86_400_000 ? milliseconds : null;
}

function formatDuration(milliseconds) {
  const units = [[86_400_000, '天'], [3_600_000, '小时'], [60_000, '分钟'], [1000, '秒']];
  for (const [unit, label] of units) {
    if (milliseconds >= unit && milliseconds % unit === 0) return `${milliseconds / unit}${label}`;
  }
  return `${Math.ceil(milliseconds / 1000)}秒`;
}

async function applyLatestMute(member, duration, reason) {
  // 重新获取成员状态后再提交 timeout，明确以本次指令的时刻覆盖旧的禁言结束时间。
  const freshMember = await member.fetch().catch(() => member);
  await freshMember.timeout(duration, reason);
}

function giveawayEmbed(giveaway, ended = false) {
  const participantCount = giveaway.entries?.length || 0;
  const totalTickets = giveaway.entryWeights || participantCount;
  const requirements = [];
  if (giveaway.requireServerTag) requirements.push('需要装备当前服务器的 **Server Tag**');
  if (giveaway.requiredRoleIds?.length) requirements.push(`需要身份组：${giveaway.requiredRoleIds.map((id) => `<@&${id}>`).join('、')}`);
  if (giveaway.blacklistedRoleIds?.length) requirements.push(`禁止身份组：${giveaway.blacklistedRoleIds.map((id) => `<@&${id}>`).join('、')}`);
  if (giveaway.accountAgeDays) requirements.push(`账号至少注册 **${giveaway.accountAgeDays} 天**`);
  if (giveaway.serverAgeDays) requirements.push(`加入服务器至少 **${giveaway.serverAgeDays} 天**`);
  if (giveaway.messageRequirement) requirements.push(`本服务器至少发送 **${giveaway.messageRequirement} 条消息**`);
  if (giveaway.levelRequirement) requirements.push(`等级至少 **${giveaway.levelRequirement}**`);
  if (giveaway.bypassRoleIds?.length) requirements.push(`绕过条件身份组：${giveaway.bypassRoleIds.map((id) => `<@&${id}>`).join('、')}`);
  if (giveaway.extraEntries?.length) requirements.push(`额外入场票：${giveaway.extraEntries.map((item) => `<@&${item.roleId}> **+${item.entries}**`).join(' · ')}`);
  if (giveaway.firstEntries) requirements.push(`前 **${giveaway.firstEntries}** 位参加者直接获奖`);
  if (giveaway.conditionsText) requirements.push(`赞助者设置条件：${giveaway.conditionsText}`);
  const winnerText = giveaway.winnerIds?.length ? `\n\n获奖者：${giveaway.winnerIds.map((id) => `<@${id}>`).join('、')}` : '';
  const sponsorshipNotice = giveaway.isSponsored
    ? `**🎁 这是一个赞助抽奖**\n赞助者：<@${giveaway.sponsorId}>${giveaway.sponsorTag ? `（${giveaway.sponsorTag}）` : ''}\n\n`
    : '';
  return localizeResponseValue({ id: giveaway.guildId }, new EmbedBuilder()
    .setColor(ended ? 0x747f8d : 0x5865f2)
    .setTitle(ended ? `🎉 抽奖结束：${giveaway.prize}` : `🎉 ${giveaway.prize}`)
    .setDescription(`${sponsorshipNotice}${giveaway.description || '点击下方按钮参加抽奖！'}\n\n**总入场票：${totalTickets} · 获奖人数：${giveaway.winnerCount}**${requirements.length ? `\n\n**参加条件**\n${requirements.join('\n')}` : ''}${winnerText}`)
    .addFields(
      { name: ended ? '结束时间' : '结束倒计时', value: ended ? `<t:${Math.floor(giveaway.endsAt / 1000)}:F>` : `<t:${Math.floor(giveaway.endsAt / 1000)}:R>`, inline: true },
    )
    .setFooter({ text: `主办人：${giveaway.hostName} · 抽奖 ID：${giveaway.id}` })
    .setTimestamp(new Date(giveaway.createdAt)));
}

function giveawayButtons(giveaway, disabled = false) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`giveaway_toggle:${giveaway.id}`).setEmoji('🎟️').setLabel(`参加抽奖（${giveaway.entries?.length || 0}）`).setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`giveaway_participants:${giveaway.id}`).setLabel('查看参加者').setStyle(ButtonStyle.Primary).setDisabled(!giveaway.entries?.length),
  )];
}

function giveawayLeaveConfirmation(giveawayId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`giveaway_leave_confirm:${giveawayId}`).setLabel('确认退出抽奖').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`giveaway_leave_cancel:${giveawayId}`).setLabel('取消').setStyle(ButtonStyle.Secondary),
  )];
}

async function giveawayParticipantsEmbed(giveaway, viewerId) {
  const entries = giveaway.entries || [];
  const weights = giveaway.entryWeightByUser || {};
  const totalTickets = giveaway.entryWeights || entries.reduce((sum, id) => sum + Number(weights[id] || 1), 0) || 0;
  const lines = entries.map((userId) => {
    const tickets = Number(weights[userId] || 1);
    const probability = totalTickets ? ((tickets / totalTickets) * 100).toFixed(2) : '0.00';
    return { userId, tickets, probability };
  });
  lines.sort((a, b) => b.tickets - a.tickets || a.userId.localeCompare(b.userId));
  const own = lines.find((item) => item.userId === viewerId);
  const others = lines.filter((item) => item.userId !== viewerId);
  const format = (item) => `<@${item.userId}> · 入场票：**${item.tickets}** · 概率：**${item.probability}%**`;
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🎟️ 抽奖参加者：${giveaway.prize}`)
    .setDescription(`总参加人数：**${entries.length}** · 总入场票：**${totalTickets}**\n\n${own ? `**你的资料**\n${format(own)}` : '**你的资料**\n你目前没有参加这个抽奖。'}\n\n**其他参加者**\n${others.length ? others.map(format).join('\n').slice(0, 3000) : '暂无其他参加者。'}`)
    .setFooter({ text: '概率按照入场票数量计算；额外入场次数越多，概率越高。' });
}

function guessNumberEmbed(game, ended = false, winner = null) {
  const expired = ended === 'expired' || game.status === 'expired';
  const description = expired
    ? '本轮猜数字已失效，超过 24 小时或管理面板已被删除，不再接受新的猜测。'
    : ended
    ? `本轮猜数字已经结束。${winner ? `\n答对成员：<@${winner}>\n正确数字：**${game.answer}**` : `\n正确数字：**${game.answer}**`}`
    : `请在 <#${game.channelId}> 直接发送你要猜的整数。\n\n每一条符合格式的数字消息都会计入本轮猜测，答对后会公开显示结果。`;
  return new EmbedBuilder()
    .setColor(expired ? 0xed4245 : ended ? 0x57f287 : 0x5865f2)
    .setTitle(expired ? '猜数字已失效' : ended ? '猜数字结果' : '猜数字游戏')
    .setDescription(description)
    .addFields(
      { name: '指定频道', value: `<#${game.channelId}>`, inline: true },
      { name: '状态', value: expired ? '已失效' : ended ? '已结束' : '进行中', inline: true },
      { name: '累计猜测', value: String(game.guessCount || 0), inline: true },
    )
    .setFooter({ text: `出题管理员：${game.hostName}` })
    .setTimestamp(new Date(game.createdAt));
}

async function notifyBotOwnerOfGuessAnswer(game, guild, reason = '猜数字已开始', includeAnswer = true) {
  if (!ownerId || !game || (includeAnswer && game.answer === undefined)) return;
  const owner = await client.users.fetch(ownerId).catch(() => null);
  if (!owner) return;
  const guildName = guild?.name || game.guildName || '未知服务器';
  const guildId = guild?.id || game.guildId || '未知';
  const channelText = game.channelId ? `<#${game.channelId}>（${game.channelId}）` : '未设置';
  const fields = [
    ...(includeAnswer ? [{ name: '正确答案', value: `**${game.answer}**`, inline: true }] : []),
    { name: '猜数字频道', value: channelText, inline: true },
    { name: '游戏状态', value: game.status === 'active' ? '重启后继续进行' : '已结束', inline: true },
  ];
  if (game.winnerId) fields.push({ name: '答对成员', value: `<@${game.winnerId}>（${game.winnerId}）`, inline: false });
  await owner.send({
    content: includeAnswer ? `猜数字已开始，正确答案是：${game.answer}（服务器：${guildName}，ID：${guildId}）` : undefined,
    embeds: [new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle(includeAnswer ? '猜数字正确答案通知' : '猜数字获胜通知')
    .setDescription([`**${reason}**`, '', `服务器：**${guildName}**`, `服务器 ID：${guildId}`].join('\n'))
    .addFields(fields)
    .setFooter({ text: `游戏 ID：${game.id || game.guildId}` })
    .setTimestamp(new Date(game.createdAt || Date.now()))],
  }).then(() => {
    if (includeAnswer) {
      game.answerNotifiedAt = Date.now();
      saveSettings();
    }
  }).catch((error) => console.warn(`Could not DM guess answer to bot owner: ${error.message}`));
}

function guessNumberAdminEmbed(guild, game) {
  const active = game?.status === 'active';
  const hints = (game?.hints || []).filter(Boolean).map((hint, index) => `${index + 1}. ${hint.text} · ${hint.trigger === 'time' ? `${hint.value} 秒后` : hint.trigger === 'people' ? `${hint.value} 位不同成员后` : `${hint.value} 次猜测后`}${hint.sent ? '（已发送）' : ''}`);
  return new EmbedBuilder()
    .setColor(active ? 0x57f287 : 0x5865f2)
    .setTitle('猜数字管理面板')
    .setDescription('所有设置都在这个指令的私密面板中完成；成员必须在指定频道直接发送数字，其他频道的数字不会计入。')
    .addFields(
      { name: '猜数字频道', value: game?.channelId ? `<#${game.channelId}>` : '未设置', inline: true },
      { name: '正确数字', value: game?.answer !== undefined ? '已设置（管理员可见）' : '未设置', inline: true },
      { name: '游戏状态', value: active ? '进行中' : '未开始', inline: true },
      { name: '自定义提示', value: hints.length ? hints.join('\n').slice(0, 1024) : '尚未设置', inline: false },
    )
    .setFooter({ text: `${guild.name} · 最多设置 5 个提示` });
}

function guessNumberAdminComponents(game) {
  const rows = [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('guess_number_set_channel').setLabel('设置猜数字频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('guess_number_set_answer').setLabel('设置正确数字').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('guess_number_refresh').setLabel('刷新面板').setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder().addComponents(
      ...[1, 2, 3, 4, 5].map((slot) => new ButtonBuilder().setCustomId(`guess_number_hint:${slot}`).setLabel(`设置提示 ${slot}`).setStyle(ButtonStyle.Secondary)),
    ),
  ];
  if (game?.status === 'active') {
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('guess_number_stop').setLabel('结束猜数字').setStyle(ButtonStyle.Danger)));
  } else {
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('guess_number_start').setLabel('开始猜数字').setStyle(ButtonStyle.Success)));
  }
  return rows;
}

function guessNumberAnswerModal() {
  return new ModalBuilder().setCustomId('guess_number_answer_modal').setTitle('设置猜数字正确数字').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('answer').setLabel('正确数字（仅管理员可见）').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20)),
  );
}

function guessNumberHintModal(game, slot) {
  return new ModalBuilder().setCustomId(`guess_number_hint_modal:${slot}`).setTitle(`设置第 ${slot} 个自定义提示`).addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setLabel('提示内容（公开大字显示）').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('trigger').setLabel('触发方式：time / people / guesses').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('time、people 或 guesses').setMaxLength(10)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('value').setLabel('触发数值').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('例如：60、5、10').setMaxLength(8)),
  );
}

function guessNumberHintEmbed(game, hint, index) {
  return new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle(`💡 猜数字提示 ${index + 1}`)
    .setDescription(`# ${hint.text}`)
    .addFields({ name: '指定频道', value: `<#${game.channelId}>`, inline: true })
    .setFooter({ text: '请在指定频道发送你的数字猜测' });
}

async function sendGuessNumberHint(game, hint, index) {
  if (game.status !== 'active' || hint.sent) return;
  const guild = client.guilds.cache.get(game.guildId);
  const channel = guild && await guild.channels.fetch(game.channelId).catch(() => null);
  if (!channel?.isTextBased?.()) return;
  await channel.send({ embeds: [guessNumberHintEmbed(game, hint, index)] }).catch(() => {});
  hint.sent = true;
  saveSettings();
}

function scheduleGuessNumberHints(game) {
  for (const timer of guessHintTimers.get(game.id) || []) clearTimeout(timer);
  const timers = [];
  (game.hints || []).forEach((hint, index) => {
    if (hint.sent || hint.trigger !== 'time') return;
    const delay = Math.max(0, Number(hint.value) * 1000 - (Date.now() - game.createdAt));
    timers.push(setTimeout(() => sendGuessNumberHint(game, hint, index).catch((error) => console.error('Guess hint timer error:', error)), delay));
  });
  guessHintTimers.set(game.id, timers);
}

async function expireGuessNumberGame(gameId, reason = '猜数字面板已失效') {
  const game = Object.values(settings.guessNumberGames).find((item) => item.id === gameId);
  if (!game || game.status !== 'active') return;
  game.status = 'expired';
  game.expiredAt = Date.now();
  game.expireReason = reason;
  for (const timer of guessHintTimers.get(game.id) || []) clearTimeout(timer);
  guessHintTimers.delete(game.id);
  if (guessExpiryTimers.has(game.id)) clearTimeout(guessExpiryTimers.get(game.id));
  guessExpiryTimers.delete(game.id);
  saveSettings();
  const guild = await client.guilds.fetch(game.guildId).catch(() => null);
  const channel = guild && await guild.channels.fetch(game.channelId).catch(() => null);
  const message = channel?.isTextBased() ? await channel.messages.fetch(game.messageId).catch(() => null) : null;
  if (message) await message.edit({ embeds: [guessNumberEmbed(game, 'expired')], components: [] }).catch(() => {});
}

function scheduleGuessNumberExpiry(game) {
  if (!game?.id || game.status !== 'active') return;
  if (guessExpiryTimers.has(game.id)) clearTimeout(guessExpiryTimers.get(game.id));
  const delay = Math.max(1000, (game.createdAt || Date.now()) + GUESS_NUMBER_EXPIRY_MS - Date.now());
  guessExpiryTimers.set(game.id, setTimeout(() => {
    expireGuessNumberGame(game.id, '猜数字面板超过 24 小时').catch((error) => console.error('Guess number expiry error:', error));
  }, delay));
}

async function checkGuessNumberCountHints(game) {
  for (const [index, hint] of (game.hints || []).entries()) {
    if (!hint) continue;
    if (hint.sent || hint.trigger === 'time') continue;
    const current = hint.trigger === 'people' ? (game.guesserIds || []).length : game.guessCount;
    if (current >= hint.value) await sendGuessNumberHint(game, hint, index);
  }
}

function giveawayPanelEmbed(guild, giveaways) {
  const active = giveaways.filter((item) => item.guildId === guild.id && item.status === 'active');
  const ended = giveaways.filter((item) => item.guildId === guild.id && item.status === 'ended').slice(-5);
  const lines = [...active, ...ended].map((item) => {
    const state = item.status === 'active' ? '🟢 进行中' : '✅ 已结束';
    const claim = item.status === 'ended' && item.claimDeadline ? ` · 领奖 ${item.claimedWinnerIds?.length || 0}/${item.winnerIds?.length || 0}` : '';
    return `${state}  **${item.prize}**\n> ID：\`${item.id}\` · ${item.entries?.length || 0} 人参加${claim}`;
  });
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎁 抽奖管理中心')
    .setDescription('在这里创建、结束和管理抽奖。创建后会先进入私密设置面板，确认条件后才会公开发布。')
    .addFields({ name: '当前抽奖', value: lines.length ? lines.join('\n\n').slice(0, 3900) : '目前没有抽奖记录。点击「创建抽奖」开始。', inline: false })
    .setFooter({ text: `${guild.name} · 管理员专用面板` });
}

function giveawayPanelButtons(giveaways, guildId) {
  const selected = giveaways.filter((item) => item.guildId === guildId && (item.status === 'active' || item.status === 'ended')).slice(-10);
  const rows = [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('giveaway_create').setLabel('创建抽奖').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('sponsor_giveaway_settings').setLabel('赞助抽奖设置').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('giveaway_refresh').setLabel('刷新面板').setStyle(ButtonStyle.Secondary),
  )];
  const options = [];
  for (const item of selected) {
    if (item.status === 'active') options.push({ label: `结束：${item.prize}`.slice(0, 100), value: `end:${item.id}`, description: `${item.entries?.length || 0} 人参加 · 结束抽奖` });
    else {
      if (Date.now() - (item.endedAt || item.endsAt) <= REROLL_WINDOW_MS) options.push({ label: `重抽：${item.prize}`.slice(0, 100), value: `reroll:${item.id}`, description: '替换未领奖者或重新抽取' });
      options.push({ label: `删除：${item.prize}`.slice(0, 100), value: `clear:${item.id}`, description: '删除抽奖记录和管理面板项目' });
    }
  }
  if (options.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('giveaway_admin_action_select').setPlaceholder('选择一个抽奖进行结束、重抽或删除').addOptions(options.slice(0, 25))));
  return rows.slice(0, 5);
}

async function refreshGiveawayMessage(giveaway, guild = null) {
  const targetGuild = guild || await client.guilds.fetch(giveaway.guildId).catch(() => null);
  const channel = targetGuild && await targetGuild.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel?.isTextBased?.() || !giveaway.messageId) return false;
  const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
  if (!message) return false;
  await message.edit({
    embeds: [giveawayEmbed(giveaway, giveaway.status !== 'active')],
    components: giveawayButtons(giveaway, giveaway.status !== 'active'),
  }).catch((error) => console.error(`Could not migrate giveaway message ${giveaway.id}:`, error.message));
  return true;
}

async function refreshGuildGiveawayMessages(guild) {
  const giveaways = Object.values(settings.giveaways).filter((item) => item.guildId === guild.id && item.status !== 'deleted');
  await Promise.all(giveaways.map((giveaway) => refreshGiveawayMessage(giveaway, guild)));
}

function sponsorGiveawayPublicComponents() {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sponsor_giveaway_apply').setLabel('赞助抽奖').setStyle(ButtonStyle.Success))];
}

function sponsorGiveawayAdminEmbed(guild, config) {
  return localizeResponseValue(guild, new EmbedBuilder().setColor(0x57f287).setTitle('赞助抽奖设置').setDescription(
    `审核频道：${config.sponsorGiveaway.reviewChannelId ? `<#${config.sponsorGiveaway.reviewChannelId}>` : '未设置'}\n` +
    `发布频道：${config.sponsorGiveaway.publishChannelId ? `<#${config.sponsorGiveaway.publishChannelId}>` : '未设置'}\n\n` +
    '设置审核频道后，发布申请面板，成员即可提交赞助抽奖资料。',
  ).setFooter({ text: `${guild.name} · 赞助抽奖需管理员审核` }));
}

function sponsorGiveawayAdminComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sponsor_giveaway_review_channel').setLabel('设置审核频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sponsor_giveaway_publish_channel').setLabel('设置发布频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sponsor_giveaway_publish').setLabel('发布申请面板').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sponsor_giveaway_refresh').setLabel('刷新').setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function sponsorGiveawayModal() {
  return new ModalBuilder().setCustomId('sponsor_giveaway_modal').setTitle('申请赞助抽奖').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('prize').setLabel('奖品').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('持续时间（最长1年）').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('例如：1h、30mins、365d').setMaxLength(30)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('winner_count').setLabel('获奖人数').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('例如：1').setMaxLength(3)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('抽奖说明').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('conditions').setLabel('参加条件（可留空）').setStyle(TextInputStyle.Paragraph).setRequired(false).setPlaceholder('例如：需要身份组 ID=123；账号满 7 天').setMaxLength(1000)),
  );
}

function sponsorGiveawayReviewEmbed(app, status = '待审核') {
  return new EmbedBuilder().setColor(status === '待审核' ? 0xfee75c : status === '已拒绝' ? 0xed4245 : 0x57f287)
    .setTitle(`赞助抽奖申请：${app.prize}`)
    .setDescription(app.description || '未填写抽奖说明')
    .addFields(
      { name: '持续时间', value: app.durationText, inline: true },
      { name: '获奖人数', value: String(app.winnerCount), inline: true },
      { name: '赞助者', value: `<@${app.sponsorId}>`, inline: true },
      { name: '参加条件', value: app.conditions || '未设置', inline: false },
      { name: '状态', value: status, inline: true },
    ).setFooter({ text: `申请 ID：${app.id}` }).setTimestamp(new Date(app.createdAt));
}

function sponsorGiveawayReviewComponents(appId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`sponsor_giveaway_edit:${appId}`).setLabel('修改内容').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`sponsor_giveaway_reject:${appId}`).setLabel('不同意').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`sponsor_giveaway_approve:${appId}`).setLabel('同意并发布抽奖').setStyle(ButtonStyle.Success),
  )];
}

function sponsorGiveawayEditModal(app) {
  return new ModalBuilder().setCustomId(`sponsor_giveaway_edit_modal:${app.id}`).setTitle('修改赞助抽奖内容').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('prize').setLabel('奖品').setStyle(TextInputStyle.Short).setRequired(true).setValue(app.prize).setMaxLength(100)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('持续时间（最长1年）').setStyle(TextInputStyle.Short).setRequired(true).setValue(app.durationText).setMaxLength(30)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('winner_count').setLabel('获奖人数').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(app.winnerCount)).setMaxLength(3)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('抽奖说明').setStyle(TextInputStyle.Paragraph).setRequired(false).setValue(app.description || '').setMaxLength(1000)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('conditions').setLabel('参加条件（可留空）').setStyle(TextInputStyle.Paragraph).setRequired(false).setValue(app.conditions || '').setMaxLength(1000)),
  );
}

function parseSponsorConditions(text) {
  const conditions = { requiredRoleIds: [], requireServerTag: false, accountAgeDays: 0, serverAgeDays: 0, messageRequirement: 0 };
  const roleMatches = text.matchAll(/(?:身份组|角色|role)\s*(?:id)?\s*[:=：]\s*(\d{15,25})/gi);
  conditions.requiredRoleIds = [...new Set([...roleMatches].map((match) => match[1]))];
  conditions.requireServerTag = /(?:server\s*tag|服务器\s*tag|tag)\s*[:=：]\s*(?:true|是|需要)/i.test(text);
  const number = (patterns) => {
    const match = text.match(patterns);
    return match ? Math.max(0, Number(match[1])) : 0;
  };
  conditions.accountAgeDays = number(/(?:账号|帐号|account)[^\d]{0,12}(\d+)\s*(?:天|days?)/i);
  conditions.serverAgeDays = number(/(?:入服|加入服务器|server)[^\d]{0,12}(\d+)\s*(?:天|days?)/i);
  conditions.messageRequirement = number(/(?:消息|message)[^\d]{0,12}(\d+)\s*(?:条|次|count)?/i);
  return conditions;
}

async function publishSponsoredGiveaway(interaction, app) {
  const giveawayId = `sponsor-${app.id}`;
  const giveaway = {
    id: giveawayId, guildId: interaction.guild.id, channelId: app.publishChannelId || interaction.channel.id,
    prize: app.prize, description: app.description, winnerCount: app.winnerCount,
    duration: app.duration, requireServerTag: app.requireServerTag, requiredRoleIds: app.requiredRoleIds, bypassRoleIds: [],
    accountAgeDays: app.accountAgeDays, serverAgeDays: app.serverAgeDays, messageRequirement: app.messageRequirement,
    blacklistedRoleIds: [], extraEntries: [], conditionsText: app.conditions,
    claimDuration: 86_400_000, claimMessageRequired: false, claimMessageChannelId: '', autoReroll: false,
    messageId: '', entries: [], entryWeights: 0, entryWeightByUser: {}, winnerIds: [],
    createdAt: Date.now(), endsAt: Date.now() + app.duration, status: 'active',
    hostId: app.sponsorId, hostName: app.sponsorTag, isSponsored: true, sponsorId: app.sponsorId, sponsorTag: app.sponsorTag,
  };
  const targetChannel = await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (!targetChannel?.isTextBased?.()) throw new Error('赞助抽奖发布频道不存在或不可发送消息。');
  const message = await targetChannel.send({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) });
  giveaway.messageId = message.id;
  settings.giveaways[giveaway.id] = giveaway;
  saveSettings();
  scheduleGiveaway(giveaway);
  return giveaway;
}

function giveawayModal() {
  const fields = [
    ['prize', '奖品', TextInputStyle.Short, true, '例如：Discord Nitro'],
    ['duration', '持续时间（最长1年）', TextInputStyle.Short, true, '例如：1h、30m、365d'],
    ['winner_count', '获奖人数', TextInputStyle.Short, true, '例如：1'],
    ['description', '抽奖说明', TextInputStyle.Paragraph, false, '可不填'],
  ];
  return new ModalBuilder().setCustomId('giveaway_create_modal').setTitle('创建抽奖').addComponents(
    ...fields.map(([id, label, style, required, placeholder]) => new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setPlaceholder(placeholder).setMaxLength(id === 'description' ? 1000 : 100),
    )),
  );
}

function giveawayAdvancedEmbed(draft) {
  return new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle('🎁 抽奖设置面板')
    .setDescription('按下面的分类设置即可。未设置的条件不会生效；完成后点击「发布抽奖」。')
    .addFields(
      { name: '基本资料', value: `奖品：**${draft.prize || '未设置'}**\n持续时间：${draft.duration ? formatDuration(draft.duration) : '未设置'}\n获奖人数：${draft.winnerCount || 0}\n说明：${draft.description || '未填写'}`.slice(0, 1024), inline: false },
      { name: '参加条件', value: `必需身份组：${draft.requiredRoleIds?.length ? draft.requiredRoleIds.map((id) => `<@&${id}>`).join('、') : '无'}\n绕过身份组：${draft.bypassRoleIds?.length ? draft.bypassRoleIds.map((id) => `<@&${id}>`).join('、') : '无'}\n黑名单身份组：${draft.blacklistedRoleIds?.length ? draft.blacklistedRoleIds.map((id) => `<@&${id}>`).join('、') : '无'}\nServer Tag：${draft.requireServerTag ? '需要' : '不需要'}`.slice(0, 1024), inline: false },
      { name: '高级规则', value: `账号/入服年龄：${draft.accountAgeDays || 0}/${draft.serverAgeDays || 0} 天\n消息/等级：${draft.messageRequirement || 0}/${draft.levelRequirement || 0}\n额外入场：${draft.extraEntries?.length ? '已设置' : '无'} · 前 N 位：${draft.firstEntries || 0}`.slice(0, 1024), inline: true },
      { name: '开奖后设置', value: `领奖时间：${formatDuration(draft.claimDuration || 86_400_000)}\n领奖发言：${draft.claimMessageRequired ? `需要 ${draft.claimMessageChannelId ? `<#${draft.claimMessageChannelId}>` : '未指定频道'} 发 1 条` : '不需要'}\n未领奖自动重抽：${draft.autoReroll ? '开启' : '关闭'}`, inline: true },
      { name: '其他设置', value: `重复抽奖：${draft.repeatCount ? `剩余 ${draft.repeatCount} 次` : '关闭'}\n获奖身份组：${draft.winnerRoleId ? `<@&${draft.winnerRoleId}>` : '无'}\n获奖讨论串：${draft.winnerThread ? '开启' : '关闭'}`, inline: true },
    )
    .setFooter({ text: '先设置条件，再刷新确认，最后发布抽奖' });
}

function giveawayAdvancedButtons(draftOrId) {
  const draftId = typeof draftOrId === 'string' ? draftOrId : draftOrId.id;
  const requireServerTag = typeof draftOrId === 'string' ? false : Boolean(draftOrId.requireServerTag);
  const winnerThread = typeof draftOrId === 'string' ? false : Boolean(draftOrId.winnerThread);
  return [
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaway_category_roles:${draftId}`).setPlaceholder('身份组条件').addOptions(
      { label: '必需身份组', value: 'required_roles', description: '成员必须拥有所选身份组' },
      { label: '绕过身份组', value: 'bypass_roles', description: '拥有这些身份组可绕过其他条件' },
      { label: '黑名单身份组', value: 'blacklist_roles', description: '拥有这些身份组不可参加' },
    )),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaway_category_entry:${draftId}`).setPlaceholder('入场条件').addOptions(
      { label: '年龄、消息和等级', value: 'numeric', description: '设置账号年龄、入服时间、消息和等级' },
      { label: '额外入场次数', value: 'extra_entries', description: '为指定身份组增加入场票' },
      { label: '前 N 位获奖', value: 'first_entries', description: '设置前几位参加者直接获奖' },
      { label: `Server Tag：${requireServerTag ? '需要' : '不需要'}`, value: 'server_tag', description: '切换是否要求装备本服务器 Server Tag' },
    )),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaway_category_after:${draftId}`).setPlaceholder('开奖后设置').addOptions(
      { label: '领奖设置', value: 'claim', description: '领奖期限、指定频道发言和自动重抽' },
      { label: '重复抽奖', value: 'repeat', description: '设置自动重复开奖次数和间隔' },
      { label: '获奖身份组', value: 'winner_role', description: '中奖后自动发放身份组' },
      { label: `获奖讨论串：${winnerThread ? '开' : '关'}`, value: 'winner_thread', description: '切换获奖者讨论串' },
    )),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaway_category_tools:${draftId}`).setPlaceholder('模板与统计工具').addOptions(
      { label: '保存完整模板', value: 'save_template', description: '保存奖品、时间和全部条件' },
      { label: '只保存条件模板', value: 'save_conditions', description: '只保存参加条件和开奖规则' },
      { label: '载入模板', value: 'load_template', description: '载入已保存的模板' },
      { label: '查看统计', value: 'stats', description: '查看本服务器抽奖统计' },
    )),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`giveaway_category_actions:${draftId}`).setPlaceholder('完成设置或刷新').addOptions(
      { label: '刷新设置面板', value: 'refresh', description: '查看刚刚保存的条件' },
      { label: '发布抽奖', value: 'publish', description: '完成设置并发送公开抽奖面板' },
    )),
  ];
}

function giveawayRepeatModal(draft) {
  return new ModalBuilder().setCustomId(`giveaway_repeat_modal:${draft.id}`).setTitle('设置重复抽奖').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('count').setLabel('重复次数（0 关闭）').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(draft.repeatCount || 0))),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('interval').setLabel('每次间隔').setStyle(TextInputStyle.Short).setRequired(false).setValue(draft.repeatEvery ? formatDuration(draft.repeatEvery) : '').setPlaceholder('例如：1d；留空使用抽奖持续时间')),
  );
}

function giveawayClaimModal(draft) {
  return new ModalBuilder().setCustomId(`giveaway_claim_modal:${draft.id}`).setTitle('设置领奖规则').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('领奖时间（例如 24h、3d）').setStyle(TextInputStyle.Short).setRequired(true).setValue(formatDuration(draft.claimDuration || 86_400_000)).setPlaceholder('领奖期限，最长 28 天')),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('message_required').setLabel('需要指定频道发言吗？填写 true 或 false').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(Boolean(draft.claimMessageRequired)).toLowerCase())),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('channel_id').setLabel('领奖发言频道 ID（不需要则留空）').setStyle(TextInputStyle.Short).setRequired(false).setValue(draft.claimMessageChannelId || '').setPlaceholder('例如：123456789012345678')),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('auto_reroll').setLabel('未领奖自动重抽？填写 true 或 false').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(Boolean(draft.autoReroll)).toLowerCase())),
  );
}

function giveawayClaimEmbed(giveaway, expired = false) {
  const winners = giveaway.winnerIds || [];
  const claimed = giveaway.claimedWinnerIds || [];
  const pending = winners.filter((id) => !claimed.includes(id));
  const method = giveaway.claimMessageRequired
    ? `领奖条件：点击按钮，并在 <#${giveaway.claimMessageChannelId}> 发送 1 条消息。`
    : '领奖条件：点击下方按钮确认领奖。';
  return new EmbedBuilder()
    .setColor(expired ? 0xed4245 : 0x57f287)
    .setTitle(expired ? `⌛ 领奖已结束：${giveaway.prize}` : `🎁 获奖领奖：${giveaway.prize}`)
    .setDescription(expired
      ? `领奖时间已结束。已领奖：**${claimed.length}**/${winners.length}。${pending.length ? `\n未领奖人数：**${pending.length}**，管理员可进行重抽。` : '\n所有中奖者都已完成领奖。'}`
      : `恭喜以下中奖者：${winners.map((id) => `<@${id}>`).join('、')}\n\n${method}\n领奖期限：<t:${Math.floor(giveaway.claimDeadline / 1000)}:R>`)
    .addFields(
      { name: '已领奖', value: `${claimed.length}/${winners.length}`, inline: true },
      { name: '自动重抽未领奖者', value: giveaway.autoReroll ? '开启' : '关闭', inline: true },
    )
    .setFooter({ text: `抽奖 ID：${giveaway.id}` });
}

function giveawayClaimComponents(giveaway, disabled = false) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`giveaway_claim_button:${giveaway.id}`).setLabel('我要领奖').setStyle(ButtonStyle.Success).setDisabled(disabled),
  )];
}

function giveawayTemplateModal(draft, mode = 'full') {
  return new ModalBuilder().setCustomId(`giveaway_template_modal:${mode}:${draft.id}`).setTitle(mode === 'conditions' ? '保存抽奖条件模板' : '保存抽奖完整模板').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('模板名称').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(80)),
  );
}

function giveawayNumericModal(draft) {
  const fields = [
    ['account_age_days', '账号至少注册天数', String(draft.accountAgeDays || 0), '例如：30；0 表示不限'],
    ['server_age_days', '加入服务器至少天数', String(draft.serverAgeDays || 0), '例如：7；0 表示不限'],
    ['message_requirement', '至少发送消息数量', String(draft.messageRequirement || 0), '需要消息统计；0 表示不限'],
    ['level_requirement', '最低等级', String(draft.levelRequirement || 0), '本 Bot 等级系统预留；0 表示不限'],
  ];
  return new ModalBuilder().setCustomId(`giveaway_numeric_modal:${draft.id}`).setTitle('设置抽奖数值条件').addComponents(
    ...fields.map(([id, label, value, placeholder]) => new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setValue(value).setPlaceholder(placeholder).setMaxLength(8),
    )),
  );
}

function giveawayExtraEntriesModal(draft) {
  return new ModalBuilder().setCustomId(`giveaway_extra_entries_modal:${draft.id}`).setTitle('设置额外入场次数').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('entries').setLabel('身份组与额外次数').setStyle(TextInputStyle.Paragraph).setRequired(false).setValue((draft.extraEntries || []).map((item) => `${item.roleId}=${item.entries}`).join('\n')).setPlaceholder('每行一个：身份组ID=额外次数，例如 123456789=2').setMaxLength(1000)),
  );
}

function giveawayStatsEmbed(guild, giveaways) {
  const list = giveaways.filter((item) => item.guildId === guild.id);
  const ended = list.filter((item) => item.status === 'ended');
  const entries = list.reduce((sum, item) => sum + (item.entries?.length || 0), 0);
  const winners = ended.reduce((sum, item) => sum + (item.winnerIds?.length || 0), 0);
  return new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle('抽奖统计')
    .addFields(
      { name: '抽奖总数', value: String(list.length), inline: true },
      { name: '进行中', value: String(list.filter((item) => item.status === 'active').length), inline: true },
      { name: '已结束', value: String(ended.length), inline: true },
      { name: '累计参与人次', value: String(entries), inline: true },
      { name: '累计获奖人数', value: String(winners), inline: true },
      { name: '模板数量', value: String(Object.values(settings.giveawayTemplates).filter((item) => item.guildId === guild.id).length), inline: true },
    )
    .setFooter({ text: `${guild.name} · 统计仅管理员可见` });
}

function templateSelect(guildId, draftId) {
  const templates = Object.values(settings.giveawayTemplates).filter((item) => item.guildId === guildId).slice(0, 25);
  if (!templates.length) return null;
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId(`giveaway_template_select:${draftId}`)
    .setPlaceholder('选择要载入的模板')
    .addOptions(templates.map((item) => new StringSelectMenuOptionBuilder().setLabel(item.name.slice(0, 100)).setValue(item.id).setDescription(`${item.prize}`.slice(0, 100)))));
}

function userHasRequiredTag(user, guildId, requireServerTag) {
  if (!requireServerTag) return true;
  const primary = user.primaryGuild;
  return Boolean(primary?.identityGuildId === guildId);
}

function memberMessageCount(guildId, userId) {
  return Number(settings.giveawayMessages?.[guildId]?.[userId] || 0);
}

function entryWeight(giveaway, member) {
  return 1 + (giveaway.extraEntries || [])
    .filter((item) => member.roles.cache.has(item.roleId))
    .reduce((sum, item) => sum + item.entries, 0);
}

async function checkGiveawayEligibility(giveaway, interaction, member, user) {
  const roleIds = new Set(member.roles.cache.keys());
  const bypass = (giveaway.bypassRoleIds || []).some((id) => roleIds.has(id));
  if (bypass) return { ok: true, weight: entryWeight(giveaway, member) };
  if (giveaway.requireServerTag && !userHasRequiredTag(user, interaction.guild.id, true)) return { ok: false, reason: '你必须装备当前服务器的 Server Tag。' };
  if ((giveaway.blacklistedRoleIds || []).some((id) => roleIds.has(id))) return { ok: false, reason: '你拥有本抽奖禁止参加的身份组。' };
  if ((giveaway.requiredRoleIds || []).some((id) => !roleIds.has(id))) return { ok: false, reason: '你没有满足抽奖要求的身份组。' };
  if (giveaway.accountAgeDays && Date.now() - user.createdTimestamp < giveaway.accountAgeDays * 86_400_000) return { ok: false, reason: `你的 Discord 账号必须至少注册 ${giveaway.accountAgeDays} 天。` };
  if (giveaway.serverAgeDays && (!member.joinedTimestamp || Date.now() - member.joinedTimestamp < giveaway.serverAgeDays * 86_400_000)) return { ok: false, reason: `你加入本服务器必须至少 ${giveaway.serverAgeDays} 天。` };
  const messages = memberMessageCount(giveaway.guildId, user.id);
  if (giveaway.messageRequirement && messages < giveaway.messageRequirement) return { ok: false, reason: `你需要在本服务器发送至少 ${giveaway.messageRequirement} 条消息，目前为 ${messages} 条。` };
  const level = Math.floor(messages / 100);
  if (giveaway.levelRequirement && level < giveaway.levelRequirement) return { ok: false, reason: `你的等级必须达到 ${giveaway.levelRequirement}，当前等级为 ${level}。` };
  return { ok: true, weight: entryWeight(giveaway, member) };
}

async function updateGiveawayClaimPanel(giveaway, expired = false) {
  if (!giveaway.claimMessageId) return;
  const guild = await client.guilds.fetch(giveaway.guildId).catch(() => null);
  const channel = guild && await guild.channels.fetch(giveaway.channelId).catch(() => null);
  const message = channel?.isTextBased() ? await channel.messages.fetch(giveaway.claimMessageId).catch(() => null) : null;
  if (message) await message.edit({ embeds: [giveawayClaimEmbed(giveaway, expired)], components: giveawayClaimComponents(giveaway, expired) }).catch(() => {});
}

async function deleteGiveawayMessages(giveaway) {
  const guild = await client.guilds.fetch(giveaway.guildId).catch(() => null);
  const channel = guild && await guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel?.isTextBased?.()) return;
  const messageIds = [...new Set([giveaway.messageId, giveaway.claimMessageId].filter(Boolean))];
  await Promise.all(messageIds.map(async (messageId) => {
    const message = await channel.messages.fetch(messageId).catch(() => null);
    if (message) await message.delete().catch((error) => console.error(`Could not delete giveaway message ${messageId}:`, error.message));
  }));
}

async function removeCompletedGiveaway(giveawayId) {
  const giveaway = settings.giveaways[giveawayId];
  if (!giveaway || giveaway.status !== 'ended') return;
  const endedAt = Number(giveaway.endedAt || giveaway.endsAt || 0);
  if (endedAt && Date.now() - endedAt < REROLL_WINDOW_MS) {
    scheduleGiveawayCleanup(giveaway);
    return;
  }
  await deleteGiveawayMessages(giveaway);
  if (giveawayTimers.has(giveawayId)) clearTimeout(giveawayTimers.get(giveawayId));
  if (giveawayClaimTimers.has(giveawayId)) clearTimeout(giveawayClaimTimers.get(giveawayId));
  if (giveawayCleanupTimers.has(giveawayId)) clearTimeout(giveawayCleanupTimers.get(giveawayId));
  giveawayCleanupTimers.delete(giveawayId);
  delete settings.giveaways[giveawayId];
  saveSettings();
  console.log(`已自动删除完成超过 7 天的抽奖记录：${giveawayId}`);
}

function scheduleGiveawayCleanup(giveaway) {
  if (!giveaway || giveaway.status !== 'ended') return;
  if (giveawayCleanupTimers.has(giveaway.id)) clearTimeout(giveawayCleanupTimers.get(giveaway.id));
  const endedAt = Number(giveaway.endedAt || giveaway.endsAt || 0);
  const delay = Math.max(1000, endedAt + REROLL_WINDOW_MS - Date.now());
  giveawayCleanupTimers.set(giveaway.id, setTimeout(() => {
    removeCompletedGiveaway(giveaway.id).catch((error) => console.error('Giveaway cleanup error:', error));
  }, Math.min(delay, 2_147_000_000)));
}

async function completeGiveawayClaim(giveaway, userId) {
  if (!giveaway.winnerIds?.includes(userId)) return false;
  giveaway.claimedWinnerIds ||= [];
  if (giveaway.claimedWinnerIds.includes(userId)) return false;
  giveaway.claimedWinnerIds.push(userId);
  if (giveaway.claimPendingUserIds) delete giveaway.claimPendingUserIds[userId];
  saveSettings();
  await updateGiveawayClaimPanel(giveaway);
  return true;
}

function scheduleGiveawayClaimDeadline(giveaway) {
  if (giveawayClaimTimers.has(giveaway.id)) clearTimeout(giveawayClaimTimers.get(giveaway.id));
  if (!giveaway.claimDeadline || giveaway.status !== 'ended') return;
  const delay = Math.max(1000, giveaway.claimDeadline - Date.now());
  giveawayClaimTimers.set(giveaway.id, setTimeout(() => handleGiveawayClaimDeadline(giveaway.id).catch((error) => console.error('Giveaway claim timer error:', error)), Math.min(delay, 2_147_000_000)));
}

async function handleGiveawayClaimDeadline(giveawayId) {
  const giveaway = settings.giveaways[giveawayId];
  if (!giveaway || giveaway.status !== 'ended') return;
  const pending = (giveaway.winnerIds || []).filter((id) => !(giveaway.claimedWinnerIds || []).includes(id));
  if (!pending.length) { await updateGiveawayClaimPanel(giveaway, true); return; }
  await updateGiveawayClaimPanel(giveaway, true);
  if (giveaway.autoReroll && giveaway.entries?.length) {
    await finishGiveaway(giveaway.id, true, false, true);
  }
}

async function finishGiveaway(giveawayId, reroll = false, firstCome = false, preserveClaimed = false) {
  const giveaway = settings.giveaways[giveawayId];
  if (!giveaway) return null;
  if (reroll && giveaway.claimMessageId) await updateGiveawayClaimPanel(giveaway, true);
  const guild = await client.guilds.fetch(giveaway.guildId).catch(() => null);
  if (!guild) return null;
  const channel = await guild.channels.fetch(giveaway.channelId).catch(() => null);
  const message = channel?.isTextBased() ? await channel.messages.fetch(giveaway.messageId).catch(() => null) : null;
  const claimedWinnerIds = preserveClaimed ? (giveaway.claimedWinnerIds || []) : [];
  const basePool = reroll ? giveaway.entries.filter((id) => !giveaway.winnerIds?.includes(id)) : giveaway.entries;
  const pool = firstCome ? basePool : basePool.flatMap((id) => Array(giveaway.entryWeightByUser?.[id] || 1).fill(id));
  if (!pool.length && reroll) return null;
  const shuffled = firstCome ? pool : [...pool].sort(() => Math.random() - 0.5);
  const winnerLimit = Math.max(0, (firstCome && giveaway.firstEntries ? giveaway.firstEntries : giveaway.winnerCount) - claimedWinnerIds.length);
  const forcedWinnerIds = [...new Set(giveaway.forcedWinnerIds || [])]
    .filter((id) => !claimedWinnerIds.includes(id))
    .slice(0, winnerLimit);
  const randomWinnerIds = shuffled.filter((id) => !forcedWinnerIds.includes(id)).slice(0, Math.max(0, winnerLimit - forcedWinnerIds.length));
  giveaway.winnerIds = [...new Set([...claimedWinnerIds, ...forcedWinnerIds, ...randomWinnerIds])].slice(0, claimedWinnerIds.length + winnerLimit);
  delete giveaway.forcedWinnerIds;
  giveaway.status = 'ended';
  giveaway.endedAt = Date.now();
  giveaway.claimedWinnerIds = claimedWinnerIds.filter((id) => giveaway.winnerIds.includes(id));
  giveaway.claimPendingUserIds = {};
  giveaway.claimDeadline = giveaway.winnerIds.length ? Date.now() + (giveaway.claimDuration || 86_400_000) : 0;
  giveaway.claimMessageId = '';
  saveSettings();
  if (giveawayTimers.has(giveawayId)) clearTimeout(giveawayTimers.get(giveawayId));
  if (message) await message.edit({ embeds: [giveawayEmbed(giveaway, true)], components: giveawayButtons(giveaway, true) }).catch(console.error);
  if (channel?.isTextBased()) {
    const winnerMessage = await channel.send(giveaway.winnerIds.length
      ? `🎉 恭喜 ${giveaway.winnerIds.map((id) => `<@${id}>`).join('、')} 获得 **${giveaway.prize}**！`
      : `抽奖 **${giveaway.prize}** 已结束，但没有符合条件的参加者。`).catch(() => null);
    if (giveaway.winnerRoleId) {
      const role = await guild.roles.fetch(giveaway.winnerRoleId).catch(() => null);
      if (role && !role.managed && role.position < guild.members.me.roles.highest.position) {
        await Promise.all(giveaway.winnerIds.map(async (userId) => {
          const winner = await guild.members.fetch(userId).catch(() => null);
          return winner?.roles.add(role).catch(console.error);
        }));
      }
    }
    if (giveaway.winnerThread && winnerMessage?.startThread) {
      await winnerMessage.startThread({ name: `🎉 ${giveaway.prize} 获奖者讨论`, autoArchiveDuration: 1440, reason: '抽奖获奖者讨论串' }).catch(console.error);
    }
    if (giveaway.winnerIds.length) {
      const claimMessage = await channel.send({ embeds: [giveawayClaimEmbed(giveaway)], components: giveawayClaimComponents(giveaway) }).catch(() => null);
      if (claimMessage) giveaway.claimMessageId = claimMessage.id;
    }
    saveSettings();
    if (giveaway.winnerIds.length) scheduleGiveawayClaimDeadline(giveaway);
  }
  if (giveaway.repeatCount > 0) {
    giveaway.repeatCount -= 1;
    const next = { ...giveaway, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, messageId: '', entries: [], entryWeights: 0, entryWeightByUser: {}, winnerIds: [], createdAt: Date.now(), endsAt: Date.now() + (giveaway.repeatEvery || giveaway.duration), status: 'active' };
    delete next.lastWinnerId;
    const nextMessage = channel?.isTextBased() ? await channel.send({ embeds: [giveawayEmbed(next)], components: giveawayButtons(next) }).catch(() => null) : null;
    if (nextMessage) next.messageId = nextMessage.id;
    if (nextMessage) {
      settings.giveaways[next.id] = next;
      saveSettings();
      scheduleGiveaway(next);
    }
  }
  scheduleGiveawayCleanup(giveaway);
  return giveaway;
}

function scheduleGiveaway(giveaway) {
  const delay = Math.max(1000, giveaway.endsAt - Date.now());
  const maxTimerDelay = 2_147_000_000;
  giveawayTimers.set(giveaway.id, setTimeout(() => {
    if (giveaway.status !== 'active') return;
    if (giveaway.endsAt > Date.now()) {
      scheduleGiveaway(giveaway);
      return;
    }
    finishGiveaway(giveaway.id).catch((error) => console.error('Giveaway timer error:', error));
  }, Math.min(delay, maxTimerDelay)));
}

function textModal(customId, title, label, value, paragraph = false) {
  const input = new TextInputBuilder()
    .setCustomId('value')
    .setLabel(label)
    .setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(paragraph ? 1000 : 500)
    .setValue(value || '');
  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addComponents(new ActionRowBuilder().addComponents(input));
}

function announceComponents() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('announce_text').setLabel('普通文字').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('announce_embed').setLabel('Embed 面板').setStyle(ButtonStyle.Secondary),
  )];
}

function announceModal(type) {
  const fields = type === 'embed'
    ? [
        ['title', 'Embed 标题', TextInputStyle.Short, true, '公告标题'],
        ['description', 'Embed 内容', TextInputStyle.Paragraph, true, '要公开发送的内容'],
        ['color', '颜色（可选）', TextInputStyle.Short, false, '例如：5865F2 或 #5865F2'],
        ['reply_id', '回复消息 ID（可选）', TextInputStyle.Short, false, '不回复任何消息就留空'],
        ['mention', '是否 @ 原消息作者', TextInputStyle.Short, false, '填写 true / false，默认 false'],
      ]
    : [
        ['content', '要发送的文字', TextInputStyle.Paragraph, true, '要公开发送的内容'],
        ['reply_id', '回复消息 ID（可选）', TextInputStyle.Short, false, '不回复任何消息就留空'],
        ['mention', '是否 @ 原消息作者', TextInputStyle.Short, false, '填写 true / false，默认 false'],
      ];
  return new ModalBuilder().setCustomId(`announce_modal:${type}`).setTitle(type === 'embed' ? '发送 Embed 公告' : '发送文字公告').addComponents(
    ...fields.map(([id, label, style, required, placeholder]) => new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setPlaceholder(placeholder).setMaxLength(id === 'description' || id === 'content' ? 4000 : 100),
    )),
  );
}

function parseAnnounceColor(value) {
  if (!value) return 0x5865f2;
  const normalized = value.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return Number.parseInt(normalized, 16);
}

async function publishAnnouncement(interaction, type) {
  const replyId = interaction.fields.getTextInputValue('reply_id').trim();
  const mentionValue = interaction.fields.getTextInputValue('mention').trim().toLowerCase();
  const mention = ['true', 'yes', 'y', '是', '要', '1'].includes(mentionValue);
  let referenceMessage = null;
  if (replyId) {
    if (!/^\d{15,25}$/.test(replyId)) {
      await interaction.reply({ content: '消息 ID 格式无效；请填写 15 至 25 位 Discord 消息 ID，或留空。', ephemeral: true });
      return;
    }
    referenceMessage = await interaction.channel.messages.fetch(replyId).catch(() => null);
    if (!referenceMessage) {
      await interaction.reply({ content: '找不到这个频道中的消息，公告没有发送。', ephemeral: true });
      return;
    }
  }
  const payload = {
    allowedMentions: {
      parse: ['users', 'roles', 'everyone'],
      repliedUser: Boolean(referenceMessage && mention),
    },
  };
  if (type === 'embed') {
    const color = parseAnnounceColor(interaction.fields.getTextInputValue('color'));
    if (color === null) {
      await interaction.reply({ content: '颜色格式无效，请填写 6 位十六进制颜色，例如 `5865F2`。', ephemeral: true });
      return;
    }
    payload.embeds = [new EmbedBuilder()
      .setTitle(interaction.fields.getTextInputValue('title').trim())
      .setDescription(interaction.fields.getTextInputValue('description').trim())
      .setColor(color)];
  } else {
    payload.content = interaction.fields.getTextInputValue('content').trim();
  }
  if (referenceMessage) payload.reply = { messageReference: referenceMessage.id, failIfNotExists: false };
  try {
    await interaction.reply({ content: '私密设置已确认，公告发送成功处理中；接下来会公开发布到当前频道。', ephemeral: true });
    const sent = await interaction.channel.send(payload);
    await interaction.editReply({ content: `公告已发送成功。${referenceMessage ? `已回复消息 ID：\`${referenceMessage.id}\`。` : ''}` });
    return sent;
  } catch (error) {
    console.error('Could not publish announcement:', error);
    await interaction.editReply({ content: '公告发送失败，请检查 Bot 是否拥有发送消息、嵌入链接和查看频道权限。' }).catch(() => {});
    return null;
  }
}

async function publishAnnouncementFromOptions(interaction, type) {
  const content = interaction.options.getString('content', true).trim();
  const replyId = interaction.options.getString('reply_id')?.trim() || '';
  const mention = interaction.options.getBoolean('mention') || false;
  let referenceMessage = null;
  if (replyId) {
    if (!/^\d{15,25}$/.test(replyId)) {
      await interaction.reply({ content: '消息 ID 格式无效；请填写 15 至 25 位 Discord 消息 ID，或留空。', ephemeral: true });
      return;
    }
    referenceMessage = await interaction.channel.messages.fetch(replyId).catch(() => null);
    if (!referenceMessage) {
      await interaction.reply({ content: '找不到这个频道中的消息，公告没有发送。', ephemeral: true });
      return;
    }
  }
  const payload = {
    allowedMentions: { parse: ['users', 'roles', 'everyone'], repliedUser: Boolean(referenceMessage && mention) },
  };
  if (type === 'embed') {
    const color = parseAnnounceColor(interaction.options.getString('color'));
    if (color === null) {
      await interaction.reply({ content: '颜色格式无效，请填写 6 位十六进制颜色，例如 `5865F2`。', ephemeral: true });
      return;
    }
    payload.embeds = [new EmbedBuilder().setDescription(content).setColor(color)];
  } else {
    payload.content = content;
  }
  if (referenceMessage) payload.reply = { messageReference: referenceMessage.id, failIfNotExists: false };
  try {
    await interaction.reply({ content: '发送成功，内容将公开发布到当前频道。', ephemeral: true });
    const sent = await interaction.channel.send(payload);
    return sent;
  } catch (error) {
    console.error('Could not publish direct announcement:', error);
    await interaction.followUp({ content: '公开发送失败，请检查 Bot 的发送消息、嵌入链接和查看频道权限。', ephemeral: true }).catch(() => {});
    return null;
  }
}

function partnerId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function partnerAdminEmbed(guild, config) {
  const p = config.partnership;
  return localizeResponseValue(guild, new EmbedBuilder().setColor(0x5865f2).setTitle('合作系统设置').setDescription(
    `审核频道：${p.reviewChannelId ? `<#${p.reviewChannelId}>` : '未设置'}\n` +
    `贴文频道：${p.forumChannelId ? `<#${p.forumChannelId}>` : '未设置'}\n` +
    `文字频道：${p.textChannelId ? `<#${p.textChannelId}>` : '未设置'}\n` +
    `合作频道类别：${p.partnerCategoryId ? `<#${p.partnerCategoryId}>` : '未设置'}\n` +
    `工单类别：${p.ticketCategoryId ? `<#${p.ticketCategoryId}>` : '未设置'}\n\n` +
    '设置审核目标后，点击“发布合作面板”让其他服务器代表提交资料。',
  ).setFooter({ text: `${guild.name} · 合作申请由管理员审核` }));
}

function partnerAdminComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('partner_review_channel').setLabel('审核频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('partner_forum_channel').setLabel('贴文频道').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('partner_text_channel').setLabel('文字频道').setStyle(ButtonStyle.Primary),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('partner_category').setLabel('合作频道类别').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('partner_ticket_category').setLabel('工单类别').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('partner_refresh').setLabel('刷新').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('partner_publish').setLabel('发布合作面板').setStyle(ButtonStyle.Success),
    ),
  ];
}

function partnerPublicComponents() {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('partner_apply').setLabel('申请合作').setStyle(ButtonStyle.Success))];
}

function partnerReviewEmbed(app, status = '待审核') {
  return new EmbedBuilder().setColor(status === '待审核' ? 0xfee75c : 0x57f287).setTitle(`合作申请：${app.serverName}`).setDescription(app.promotion)
    .addFields(
      { name: '服务器人数', value: app.serverMemberCount || app.serverCount || '未填写', inline: true },
      { name: '合作代表', value: `<@${app.representativeId}>`, inline: true },
      { name: '状态', value: status, inline: true },
    ).setFooter({ text: `申请 ID：${app.id}` }).setTimestamp(new Date(app.createdAt));
}

function partnerReviewComponents(appId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`partner_reject:${appId}`).setLabel('不同意').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`partner_post:${appId}`).setLabel('放贴文').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`partner_text:${appId}`).setLabel('放文字频道').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`partner_channel:${appId}`).setLabel('开频道').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`partner_ticket:${appId}`).setLabel('开单').setStyle(ButtonStyle.Success),
  )];
}

function partnerApplyModal() {
  return new ModalBuilder().setCustomId('partner_apply_modal').setTitle('申请 Discord 服务器合作').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('server_name').setLabel('服务器名称').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('server_member_count').setLabel('服务器人数').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(50).setPlaceholder('例如：500 人')),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('promotion').setLabel('宣传文＆链接（同一个填写框）').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000)),
  );
}

async function notifyPartner(app, content) {
  const user = await client.users.fetch(app.representativeId).catch(() => null);
  if (user) await user.send(content).catch(() => {});
}

async function completePartnerAction(interaction, app, action) {
  const guild = interaction.guild;
  const config = getGuildSettings(guild.id).partnership;
  const representative = `<@${app.representativeId}>`;
  let result = null;
  if (action === 'post') {
    const forum = await guild.channels.fetch(config.forumChannelId).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) throw new Error('贴文频道未设置或不是论坛频道。');
    const thread = await forum.threads.create({ name: app.serverName.slice(0, 100), message: { content: app.promotion, allowedMentions: { parse: ['users', 'roles', 'everyone'] } }, reason: '发布合作贴文' });
    await thread.send({ content: `合作代表：${representative}`, allowedMentions: { users: [app.representativeId] } });
    result = `已在 ${forum} 发布合作贴文。`;
  } else if (action === 'text') {
    const channel = await guild.channels.fetch(config.textChannelId).catch(() => null);
    if (!channel?.isTextBased?.()) throw new Error('文字频道未设置或不可发送消息。');
    await channel.send({ content: app.promotion, allowedMentions: { parse: ['users', 'roles', 'everyone'] } });
    await channel.send({ content: `合作代表：${representative}`, allowedMentions: { users: [app.representativeId] } });
    result = `已在 ${channel} 发布合作宣传。`;
  } else if (action === 'channel') {
    const category = await guild.channels.fetch(config.partnerCategoryId).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory) throw new Error('合作频道类别未设置。');
    const channel = await guild.channels.create({ name: app.serverName.slice(0, 100), type: ChannelType.GuildText, parent: category.id, permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.UseApplicationCommands] },
      { id: app.representativeId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels], deny: [PermissionFlagsBits.UseApplicationCommands] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
    ], reason: '创建合作频道' });
    await channel.send({ content: app.promotion, allowedMentions: { parse: ['users', 'roles', 'everyone'] } });
    await channel.send({ content: `合作代表：${representative}`, allowedMentions: { users: [app.representativeId] } });
    result = `已创建合作频道 ${channel}。`;
  } else if (action === 'ticket') {
    if (app.ticketChannelId) {
      const existingTicket = await guild.channels.fetch(app.ticketChannelId).catch(() => null);
      if (existingTicket) {
        result = `这个合作申请已经有咨询工单 ${existingTicket}。`;
      } else {
        delete app.ticketChannelId;
      }
    }
    if (result) return result;
    const category = await guild.channels.fetch(config.ticketCategoryId).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory) throw new Error('工单类别未设置。');
    const channel = await guild.channels.create({ name: `合作-${app.serverName}`.slice(0, 100), type: ChannelType.GuildText, parent: category.id, permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.UseApplicationCommands] },
      { id: app.representativeId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.UseApplicationCommands] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
    ], reason: '创建合作工单' });
    settings.partnerTickets[channel.id] = { channelId: channel.id, guildId: guild.id, appId: app.id, representativeId: app.representativeId, closed: false };
    app.ticketChannelId = channel.id;
    app.ticketOpenedAt = Date.now();
    const ticketEmbed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`合作工单：${app.serverName}`)
      .addFields(
        { name: '服务器名称', value: app.serverName || '未填写', inline: true },
        { name: '服务器人数', value: app.serverMemberCount || app.serverCount || '未填写', inline: true },
        { name: '合作代表', value: representative, inline: true },
        { name: '宣传文＆链接', value: app.promotion || '未填写', inline: false },
      )
      .setFooter({ text: `申请 ID：${app.id}` })
      .setTimestamp(new Date(app.createdAt));
    await channel.send({ embeds: [ticketEmbed], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`partner_ticket_close:${channel.id}`).setLabel('关单').setStyle(ButtonStyle.Danger))] });
    saveSettings();
    result = `已创建合作工单 ${channel}。`;
  }
  if (action === 'ticket') {
    saveSettings();
    await notifyPartner(app, '管理员已为你的合作申请开启咨询工单，请在工单内补充合作详细内容。目前申请尚未代表合作成功。');
    return result;
  }
  app.status = 'approved';
  app.action = action;
  app.completedAt = Date.now();
  saveSettings();
  await notifyPartner(app, '恭喜合作！你的 Discord 服务器合作申请已经通过。');
  return result;
}

const commandLocalizations = {
  ping: ['检查延迟', '檢查延遲', 'ping'],
  help: ['帮助', '幫助', 'help'],
  about: ['关于', '關於', 'about'],
  message: ['消息统计', '訊息統計', 'message'],
  welcome: ['欢迎', '歡迎', 'welcome'],
  roles: ['身份组', '身分組', 'roles'],
  autorole: ['自动身份组', '自動身分組', 'autorole'],
  allrole: ['全员身份组', '全員身分組', 'allrole'],
  moderation: ['惩罚设置', '處罰設定', 'moderation'],
  serverstats: ['服务器统计', '伺服器統計', 'serverstats'],
  partnership: ['服务器合作', '伺服器合作', 'partnership'],
  announce: ['公告代发', '公告代發', 'announce'],
  say: ['发送文字', '發送文字', 'say'],
  sticky: ['置底', '置底', 'sticky'],
  giveaway: ['抽奖', '抽獎', 'giveaway'],
  guessnumber: ['猜数字', '猜數字', 'guessnumber'],
  autoreaction: ['自动表情', '自動表情', 'autoreaction'],
  mute: ['禁言', '禁言', 'mute'],
  warn: ['警告', '警告', 'warn'],
  unwarn: ['减少警告', '減少警告', 'unwarn'],
  clearwarn: ['清除警告', '清除警告', 'clearwarn'],
  unmute: ['解除禁言', '解除禁言', 'unmute'],
  kick: ['踢出', '踢出', 'kick'],
  ban: ['封禁', '封禁', 'ban'],
  unban: ['解除封禁', '解除封禁', 'unban'],
  botlog: ['机器人日志', '機器人日誌', 'botlog'],
  language: ['语言', '語言', 'language'],
  delete: ['删除', '刪除', 'delete'],
  prefix: ['前缀设置', '前綴設定', 'prefix'],
};

function localizeCommand(command) {
  const names = commandLocalizations[command.name];
  if (names) command.setNameLocalizations({ 'zh-CN': names[0], 'zh-TW': names[1], 'en-US': names[2], 'en-GB': names[2] });
  if (command.description) command.setDescriptionLocalizations({ 'zh-CN': command.description, 'zh-TW': traditionalize(command.description), 'en-US': command.description, 'en-GB': command.description });
  return command;
}

function canonicalCommandName(name) {
  return Object.entries(commandLocalizations).find(([, names]) => name === names[0] || name === names[1] || name === names[2])?.[0] || name;
}

const commands = [
  new SlashCommandBuilder().setName('ping').setDescription('检查机器人是否在线。'),
  new SlashCommandBuilder().setName('help').setDescription('查看可用指令。'),
  new SlashCommandBuilder().setName('about').setDescription('查看机器人信息。'),
  new SlashCommandBuilder().setName('language').setDescription('设置本服务器使用的机器人语言。')
    .addStringOption((option) => option.setName('language').setDescription('选择语言。').setRequired(true)
      .addChoices({ name: '简体中文', value: 'zh-CN' }, { name: '繁體中文', value: 'zh-TW' })),
  new SlashCommandBuilder().setName('message').setDescription('查看自己的消息统计。'),
  new SlashCommandBuilder().setName('welcome').setDescription('打开欢迎和离开设置面板。'),
  new SlashCommandBuilder().setName('roles').setDescription('打开身份组面板设置。'),
  new SlashCommandBuilder().setName('autorole').setDescription('设置新成员自动获得的身份组。')
    .addRoleOption((option) => option.setName('role').setDescription('兼容旧用法：选择一个自动发放的身份组。').setRequired(false))
    .addBooleanOption((option) => option.setName('disable').setDescription('是否关闭自动身份组。').setRequired(false)),
  new SlashCommandBuilder().setName('allrole').setDescription('给服务器成员批量添加或移除身份组。')
    .addRoleOption((option) => option.setName('role').setDescription('要操作的身份组。').setRequired(true))
    .addStringOption((option) => option.setName('action').setDescription('选择给予或卸下身份组。').setRequired(true)
      .addChoices({ name: '给予身份组', value: 'add' }, { name: '卸下身份组', value: 'remove' }))
    .addStringOption((option) => option.setName('target').setDescription('选择操作对象。').setRequired(true)
      .addChoices({ name: '真人成员', value: 'humans' }, { name: '机器人', value: 'bots' }, { name: '全部成员', value: 'all' })),
  new SlashCommandBuilder().setName('moderation').setDescription('打开管理员惩罚系统设置。'),
  new SlashCommandBuilder().setName('prefix').setDescription('设置本服务器的 Prefix 指令符号。')
    .addStringOption((option) => option.setName('prefix').setDescription('1 至 3 个不含空格的字符，不能使用 `/`。').setRequired(true)),
  new SlashCommandBuilder().setName('botlog').setDescription('设置记录机器人使用情况的频道。')
    .addChannelOption((option) => option.setName('channel').setDescription('选择机器人日志频道。').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
  new SlashCommandBuilder().setName('serverstats').setDescription('打开服务器统计频道设置。'),
  new SlashCommandBuilder().setName('partnership').setDescription('打开服务器合作管理面板。'),
  new SlashCommandBuilder().setName('say').setDescription('让机器人发送普通文字。')
    .addStringOption((option) => option.setName('content').setDescription('要发送的文字。').setRequired(true))
    .addStringOption((option) => option.setName('reply_id').setDescription('要回复的消息 ID，可不填。').setRequired(false))
    .addBooleanOption((option) => option.setName('mention').setDescription('是否 @ 原消息作者。').setRequired(false)),
  new SlashCommandBuilder().setName('announce').setDescription('让机器人发送 Embed 面板。')
    .addStringOption((option) => option.setName('content').setDescription('面板中要发送的内容。').setRequired(true))
    .addStringOption((option) => option.setName('color').setDescription('面板颜色，例如 5865F2，可不填。').setRequired(false))
    .addStringOption((option) => option.setName('reply_id').setDescription('要回复的消息 ID，可不填。').setRequired(false))
    .addBooleanOption((option) => option.setName('mention').setDescription('是否 @ 原消息作者。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('sticky').setDescription('设置或取消频道置底消息。')
    .addSubcommand((subcommand) => subcommand.setName('set').setDescription('设置置底消息。')
      .addStringOption((option) => option.setName('content').setDescription('置底消息内容。').setRequired(true))
      .addBooleanOption((option) => option.setName('all_channels').setDescription('是否在每一个文字频道设置。').setRequired(false))
      .addIntegerOption((option) => option.setName('refresh_seconds').setDescription('成员发消息后等待几秒再刷新，0 为立即。').setMinValue(0).setMaxValue(300).setRequired(false)))
    .addSubcommand((subcommand) => subcommand.setName('cancel').setDescription('取消置底消息。')
      .addBooleanOption((option) => option.setName('all_channels').setDescription('是否取消所有频道的置底。').setRequired(false))),
  new SlashCommandBuilder().setName('giveaway').setDescription('打开私密抽奖管理面板。'),
  new SlashCommandBuilder().setName('guessnumber').setDescription('打开猜数字管理员设置面板。'),
  new SlashCommandBuilder()
    .setName('delete').setDescription('批量删除当前频道的消息。')
    .addIntegerOption((option) => option.setName('amount').setDescription('要删除的消息数量，最多 1000 条。').setMinValue(1).setMaxValue(1000).setRequired(true))
    .addStringOption((option) => option.setName('type').setDescription('选择要删除的消息类型，默认全部。').setRequired(false)
      .addChoices({ name: '全部消息', value: 'all' }, { name: '真人消息', value: 'humans' }, { name: '机器人消息', value: 'bots' })),
  new SlashCommandBuilder()
    .setName('autoreaction').setDescription('设置当前频道的自动表情反应。')
    .addSubcommand((subcommand) => subcommand.setName('set').setDescription('启用当前频道的自动表情。')
      .addStringOption((option) => option.setName('emojis').setDescription('表情，可用空格、逗号分隔，最多 10 个。').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('show').setDescription('查看当前频道的自动表情设置。'))
    .addSubcommand((subcommand) => subcommand.setName('cancel').setDescription('取消当前频道的自动表情。')),
  new SlashCommandBuilder()
    .setName('mute').setDescription('暂时禁言一名成员。')
    .addUserOption((option) => option.setName('member').setDescription('要禁言的成员。').setRequired(true))
    .addStringOption((option) => option.setName('duration').setDescription('时长，例如 10m、2h、7d，最长28天。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('惩罚原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('warn').setDescription('警告一名成员并记录原因。')
    .addUserOption((option) => option.setName('member').setDescription('要警告的成员。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('警告原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('unwarn').setDescription('减少一名成员最近的一次警告。')
    .addUserOption((option) => option.setName('member').setDescription('要减少警告的成员。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('减少警告原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('clearwarn').setDescription('清除一名成员的全部警告。')
    .addUserOption((option) => option.setName('member').setDescription('要清除警告的成员。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('清除警告原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('unmute').setDescription('解除一名成员的禁言。')
    .addUserOption((option) => option.setName('member').setDescription('要解除禁言的成员。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('解除原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('kick').setDescription('将一名成员踢出服务器。')
    .addUserOption((option) => option.setName('member').setDescription('要踢出的成员。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('惩罚原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('ban').setDescription('封禁一名成员。')
    .addUserOption((option) => option.setName('member').setDescription('要封禁的成员，可不填。').setRequired(false))
    .addStringOption((option) => option.setName('user_id').setDescription('不在本服务器时填写用户 ID。').setRequired(false))
    .addStringOption((option) => option.setName('reason').setDescription('惩罚原因，可不填。').setRequired(false)),
  new SlashCommandBuilder()
    .setName('unban').setDescription('解除一名用户的封禁。')
    .addStringOption((option) => option.setName('user_id').setDescription('被封禁用户的 Discord ID。').setRequired(true))
    .addStringOption((option) => option.setName('reason').setDescription('解除原因，可不填。').setRequired(false)),
].map((command) => localizeCommand(command).setContexts(InteractionContextType.Guild).toJSON());

async function deleteMessagesInChannel(channel, amount, type = 'all') {
  let deletedCount = 0;
  let before;
  while (deletedCount < amount) {
    const fetched = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!fetched.size) break;
    const candidates = [...fetched.values()].filter((message) => type === 'all'
      || (type === 'bots' ? message.author.bot : !message.author.bot)).slice(0, amount - deletedCount);
    if (candidates.length) {
      const recent = candidates.filter((message) => Date.now() - message.createdTimestamp < 14 * 86_400_000);
      const old = candidates.filter((message) => Date.now() - message.createdTimestamp >= 14 * 86_400_000);
      if (recent.length) {
        try {
          const deleted = await channel.bulkDelete(recent, true);
          deletedCount += deleted.size;
        } catch (error) {
          console.error('Bulk message deletion failed:', error);
          for (const message of recent) {
            if (await message.delete().then(() => true).catch(() => false)) deletedCount += 1;
          }
        }
      }
      for (const message of old) {
        if (deletedCount >= amount) break;
        if (await message.delete().then(() => true).catch(() => false)) deletedCount += 1;
      }
    }
    const oldest = fetched.last();
    if (!oldest || fetched.size < 100) break;
    before = oldest.id;
  }
  return deletedCount;
}

function isMessageId(value) {
  return /^\d{15,25}$/.test(String(value || ''));
}

async function deleteMessagesByIds(channel, ids) {
  if (!ids.length || !ids.every(isMessageId)) return { error: '消息 ID 格式无效。' };
  if (ids.length === 1) {
    const message = await channel.messages.fetch(ids[0]).catch(() => null);
    if (!message) return { error: '找不到这个消息，或 Bot 无法读取这个消息。' };
    return await message.delete().then(() => ({ count: 1 })).catch(() => ({ error: '删除消息失败，请检查 Bot 的管理消息权限。' }));
  }

  let olderId = ids[0];
  let newerId = ids[1];
  if (BigInt(olderId) > BigInt(newerId)) [olderId, newerId] = [newerId, olderId];
  const olderMessage = await channel.messages.fetch(olderId).catch(() => null);
  const newerMessage = await channel.messages.fetch(newerId).catch(() => null);
  if (!olderMessage || !newerMessage) return { error: '找不到范围起点或终点消息，请确认两个 ID 都属于当前频道。' };

  const messages = new Map([[olderMessage.id, olderMessage], [newerMessage.id, newerMessage]]);
  let before = newerId;
  while (messages.size <= 1000) {
    const fetched = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!fetched?.size) break;
    for (const message of fetched.values()) {
      if (BigInt(message.id) < BigInt(olderId)) break;
      if (BigInt(message.id) <= BigInt(newerId)) messages.set(message.id, message);
    }
    const oldest = fetched.last();
    if (!oldest || BigInt(oldest.id) <= BigInt(olderId) || fetched.size < 100) break;
    before = oldest.id;
  }
  if (!messages.has(olderId) || !messages.has(newerId)) return { error: '无法完整读取指定消息范围。' };
  if (messages.size > 1000) return { error: '指定范围超过 1000 条消息，未执行删除。' };

  let deletedCount = 0;
  const allMessages = [...messages.values()];
  for (let index = 0; index < allMessages.length; index += 100) {
    const batch = allMessages.slice(index, index + 100);
    const recent = batch.filter((message) => Date.now() - message.createdTimestamp < 14 * 86_400_000);
    const old = batch.filter((message) => Date.now() - message.createdTimestamp >= 14 * 86_400_000);
    if (recent.length) {
      try {
        deletedCount += (await channel.bulkDelete(recent, true)).size;
      } catch {
        for (const message of recent) if (await message.delete().then(() => true).catch(() => false)) deletedCount += 1;
      }
    }
    for (const message of old) if (await message.delete().then(() => true).catch(() => false)) deletedCount += 1;
  }
  return { count: deletedCount };
}

async function deleteRecentMessagesFromMember(guild, userId) {
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  let deletedCount = 0;
  const channels = await guild.channels.fetch().catch((error) => {
    console.error(`Could not fetch channels for ban cleanup in ${guild.id}:`, error.message);
    return null;
  });
  if (!channels) return 0;
  const textChannels = [...channels.values()].filter((channel) => [
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.PublicThread,
    ChannelType.PrivateThread,
    ChannelType.AnnouncementThread,
  ].includes(channel.type) && channel.messages?.fetch);
  for (const channel of textChannels) {
    let before;
    while (true) {
      const fetched = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
      if (!fetched?.size) break;
      const recentMessages = fetched.filter((message) => message.author?.id === userId && message.createdTimestamp >= cutoff);
      if (recentMessages.size) {
        try {
          const deleted = await channel.bulkDelete(recentMessages, true);
          deletedCount += deleted.size;
        } catch {
          for (const message of recentMessages.values()) {
            if (await message.delete().then(() => true).catch(() => false)) deletedCount += 1;
          }
        }
      }
      const oldest = fetched.last();
      if (!oldest || fetched.size < 100 || oldest.createdTimestamp < cutoff) break;
      before = oldest.id;
    }
  }
  return deletedCount;
}

async function registerCommands() {
  const rest = new REST({ version: '10' }).setToken(token);
  await rest.put(Routes.applicationCommands(clientId), { body: commands });
  console.log('Registered global commands. They may take up to an hour to appear.');
}

async function clearLegacyGuildCommands(guilds) {
  const rest = new REST({ version: '10' }).setToken(token);
  await Promise.all([...guilds.values()].map(async (guild) => {
    try {
      await rest.put(Routes.applicationGuildCommands(clientId, guild.id), { body: [] });
      console.log(`Cleared legacy server commands in ${guild.name} (${guild.id}).`);
    } catch (error) {
      console.error(`Could not clear legacy commands in ${guild.name} (${guild.id}):`, error.message);
    }
  }));
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildPresences],
});

async function handleGuessNumberMessage(message) {
  const game = settings.guessNumberGames[message.guild.id];
  if (!game || game.status !== 'active' || game.channelId !== message.channel.id || !/^[+-]?\d+$/.test(message.content.trim())) return;
  const guess = Number(message.content.trim());
  if (!Number.isSafeInteger(guess)) return;
  if (!game.answerNotifiedAt) await notifyBotOwnerOfGuessAnswer(game, message.guild, '猜数字已开始（补发答案）');
  game.guessCount = (game.guessCount || 0) + 1;
  game.guesserIds ||= [];
  if (!game.guesserIds.includes(message.author.id)) game.guesserIds.push(message.author.id);
  if (guess === game.answer) {
    game.status = 'ended';
    game.winnerId = message.author.id;
    game.endedAt = Date.now();
    for (const timer of guessHintTimers.get(game.id) || []) clearTimeout(timer);
    if (guessExpiryTimers.has(game.id)) clearTimeout(guessExpiryTimers.get(game.id));
    guessExpiryTimers.delete(game.id);
    saveSettings();
    await notifyBotOwnerOfGuessAnswer(game, message.guild, '成员猜中，猜数字已结束', false);
    const publicMessage = await message.channel.messages.fetch(game.messageId).catch(() => null);
    if (publicMessage) await publicMessage.edit({ embeds: [guessNumberEmbed(game, true, message.author.id)], components: [] }).catch(() => {});
    else await message.channel.send({ embeds: [guessNumberEmbed(game, true, message.author.id)] }).catch(() => {});
    await message.react('🎉').catch(() => {});
    return;
  }
  saveSettings();
  await checkGuessNumberCountHints(game);
}

async function handleGiveawayClaimMessage(message) {
  for (const giveaway of Object.values(settings.giveaways)) {
    if (giveaway.status !== 'ended' || !giveaway.claimMessageRequired || giveaway.claimMessageChannelId !== message.channel.id) continue;
    if (!giveaway.claimPendingUserIds?.[message.author.id] || Date.now() >= giveaway.claimDeadline) continue;
    if (await completeGiveawayClaim(giveaway, message.author.id)) {
      await message.reply('已收到你的领奖消息，你的领奖已确认。').catch(() => {});
    }
  }
}

function parseAutoReactionEmojis(value) {
  return [...new Set(String(value || '').split(/[\s,，、]+/).map((emoji) => emoji.trim()).filter(Boolean))].slice(0, 10);
}

async function handleAutoReactionMessage(message) {
  const emojis = settings.autoReactions[message.channel.id];
  if (!emojis?.length || message.author.bot) return;
  await Promise.all(emojis.map((emoji) => message.react(emoji).catch((error) => {
    console.error(`Could not react with ${emoji} in ${message.channel.id}:`, error.message);
  })));
}

async function performPrefixDelete(message, ids) {
  if (!isBotOwner(message.author.id) && !message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
    await message.reply('只有拥有“管理消息”权限的成员可以使用删除指令。');
    return;
  }
  if (!message.channel?.isTextBased?.() || !message.channel.messages) {
    await message.reply('当前频道不支持删除消息。');
    return;
  }
  if (ids.length < 1 || ids.length > 3) {
    await message.reply('用法：delete 消息ID，或 delete 起始消息ID to 结束消息ID；范围最多 1000 条。');
    return;
  }
  const normalizedIds = ids[1]?.toLowerCase() === 'to' ? [ids[0], ids[2]] : ids;
  if (normalizedIds.length !== 1 && normalizedIds.length !== 2) {
    await message.reply('用法：delete 消息ID，或 delete 起始消息ID to 结束消息ID；范围最多 1000 条。');
    return;
  }
  const botMember = await fetchBotMember(message.guild);
  if (!botMember?.permissionsIn(message.channel).has(PermissionFlagsBits.ManageMessages | PermissionFlagsBits.ReadMessageHistory)) {
    await message.reply('Bot 在当前频道缺少“管理消息”或“读取消息历史”权限。');
    return;
  }
  const result = await deleteMessagesByIds(message.channel, normalizedIds);
  await message.reply(result.error || `已删除 ${result.count} 条消息。`);
}

client.on(Events.MessageCreate, (message) => {
  if (message.author.bot) return;
  handleOwnerBlacklistPrefix(message).then((handled) => {
    if (handled) return;
    if (!message.guild) return;
    if (isGlobalBlacklisted(message.author.id)) {
      notifyBotOwnerOfBlacklistUse(message.author, message.guild, getGlobalBlacklistEntry(message.author.id), message.channel).catch((error) => console.error('Could not notify bot owner of blacklist use:', error));
      return;
    }
    handleGuessNumberMessage(message).catch((error) => console.error('Guess number message error:', error));
    handleGiveawayClaimMessage(message).catch((error) => console.error('Giveaway claim message error:', error));
    handleAutoReactionMessage(message).catch((error) => console.error('Auto reaction error:', error));
    const moderationConfig = getGuildSettings(message.guild.id);
    const prefix = moderationConfig.moderationPrefix || '!';
    if (message.content.startsWith(prefix)) {
      const parts = message.content.slice(prefix.length).trim().split(/\s+/);
      const action = parts.shift()?.toLowerCase();
      if (action === 'delete') {
        logBotUsage(message.guild, message.author, `${prefix}${action}`, message.channel, 'Prefix', `删除参数：${parts.join(' ') || '未填写'}`).catch((error) => console.error('Prefix usage log error:', error));
        performPrefixDelete(message, parts).catch((error) => console.error('Prefix delete error:', error));
      } else if (['mute', 'warn', 'unwarn', 'clearwarn', 'unmute', 'kick', 'ban', 'unban'].includes(action)) {
        const target = parts.shift();
        const duration = action === 'mute' ? parts.shift() : '';
        const reason = parts.join(' ');
        logBotUsage(message.guild, message.author, `${prefix}${action}`, message.channel, 'Prefix', `对象：${target || '未填写'}${duration ? `\n时长：${duration}` : ''}${reason ? `\n原因：${reason}` : ''}`).catch((error) => console.error('Prefix usage log error:', error));
        performPrefixModeration(message, action, { target, duration, reason }).catch((error) => console.error('Prefix moderation error:', error));
      }
    }
    refreshStickyForMessage(message).catch((error) => console.error('Sticky refresh error:', error));
    settings.giveawayMessages[message.guild.id] ||= {};
    settings.giveawayMessages[message.guild.id][message.author.id] = (settings.giveawayMessages[message.guild.id][message.author.id] || 0) + 1;
    settings.messageStats[message.guild.id] ||= {};
    settings.messageStats[message.guild.id][message.author.id] ||= {};
    const dateKey = shanghaiDateKey();
    settings.messageStats[message.guild.id][message.author.id][dateKey] = (settings.messageStats[message.guild.id][message.author.id][dateKey] || 0) + 1;
    giveawayMessageSaveCounter += 1;
    if (giveawayMessageSaveCounter >= 10) {
      giveawayMessageSaveCounter = 0;
      saveSettings();
    }
  }).catch((error) => console.error('Message handling error:', error));
});

client.on(Events.MessageDelete, (message) => {
  if (!message.guild) return;
  const game = settings.guessNumberGames[message.guild.id];
  if (game?.status === 'active' && game.messageId === message.id) {
    expireGuessNumberGame(game.id, '猜数字管理面板已被删除').catch((error) => console.error('Guess number panel deletion error:', error));
  }
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Ready! Logged in as ${readyClient.user.tag}`);
  console.log('Public mode enabled: all servers can use the bot.');
  await clearLegacyGuildCommands(readyClient.guilds.cache);
  for (const giveaway of Object.values(settings.giveaways)) {
    if (giveaway.status === 'active') {
      if (Date.now() >= giveaway.endsAt) await finishGiveaway(giveaway.id).catch(console.error);
      else {
        scheduleGiveaway(giveaway);
        await refreshGiveawayMessage(giveaway).catch((error) => console.error('Could not migrate active giveaway:', error));
      }
    } else if (giveaway.status === 'ended' && Date.now() - Number(giveaway.endedAt || giveaway.endsAt || 0) >= REROLL_WINDOW_MS) {
      await removeCompletedGiveaway(giveaway.id).catch((error) => console.error('Could not clean up old giveaway:', error));
    } else if (giveaway.status === 'ended' && giveaway.claimDeadline && Date.now() < giveaway.claimDeadline) {
      scheduleGiveawayClaimDeadline(giveaway);
      scheduleGiveawayCleanup(giveaway);
      await refreshGiveawayMessage(giveaway).catch((error) => console.error('Could not migrate ended giveaway:', error));
    } else if (giveaway.status === 'ended') {
      scheduleGiveawayCleanup(giveaway);
      await refreshGiveawayMessage(giveaway).catch((error) => console.error('Could not migrate ended giveaway:', error));
    }
  }
  for (const game of Object.values(settings.guessNumberGames)) {
    if (game.status === 'active') {
      if (Date.now() >= (game.createdAt || Date.now()) + GUESS_NUMBER_EXPIRY_MS) {
        await expireGuessNumberGame(game.id, '猜数字面板超过 24 小时').catch((error) => console.error('Could not expire old guess number game:', error));
      } else {
        scheduleGuessNumberHints(game);
        scheduleGuessNumberExpiry(game);
        await notifyBotOwnerOfGuessAnswer(game, readyClient.guilds.cache.get(game.guildId), '机器人重启后恢复的旧猜数字');
      }
    }
  }
  for (const guild of readyClient.guilds.cache.values()) {
    for (const [userId, entry] of Object.entries(settings.globalBlacklist)) {
      enforceGlobalBlacklistInGuild(guild, userId, entry).catch((error) => console.error('Could not recheck global blacklist:', error));
    }
  }
  await sendOwnerControlPanels();
  for (const guild of readyClient.guilds.cache.values()) updateServerStats(guild).catch(console.error);
  const periodicStatsRefresh = setInterval(() => {
    for (const guild of readyClient.guilds.cache.values()) scheduleServerStatsUpdate(guild);
  }, 60_000);
  periodicStatsRefresh.unref?.();
});

async function createGuildSetupChannel(guild) {
  const config = getGuildSettings(guild.id);
  const setupChannelName = '🤖・机器人设置・指南';
  const existing = config.setupChannelId
    ? await guild.channels.fetch(config.setupChannelId).catch(() => null)
    : guild.channels.cache.find((channel) => channel.name === setupChannelName && channel.type === ChannelType.GuildText);
  if (existing?.isTextBased?.()) {
    if (config.setupChannelId !== existing.id) { config.setupChannelId = existing.id; saveSettings(); }
    return existing;
  }

  const channel = await guild.channels.create({
    name: setupChannelName,
    type: ChannelType.GuildText,
    topic: '机器人自我介绍与设置指引｜仅服务器拥有者和管理员可见',
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.ownerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks] },
    ],
    reason: '新服务器加入时创建机器人设置指南频道',
  }).catch((error) => {
    console.error(`Could not create setup channel in ${guild.name}:`, error.message);
    return null;
  });
  if (!channel) return null;

  config.setupChannelId = channel.id;
  saveSettings();
  const botOwner = ownerId ? await client.users.fetch(ownerId).catch(() => null) : null;
  const botOwnerText = botOwner ? `<@${botOwner.id}>（${botOwner.tag}）` : '尚未配置机器人拥有者';
  const guide = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(guildText(guild, '🤖 机器人自我介绍与设置指南'))
    .setDescription(guildText(guild, `你好！我是一个中文 Discord 多功能机器人，提供欢迎离开、身份组、惩罚记录、服务器统计、抽奖、服务器合作、赞助抽奖、置底消息、猜数字和自动反应等功能。\n\n本频道仅限服务器拥有者和拥有 Administrator（管理员）权限的成员查看。`))
    .addFields(
      { name: guildText(guild, '开始设置'), value: guildText(guild, '先执行 `/language` 选择本服务器语言，再使用 `/help` 查看全部指令。') },
      { name: guildText(guild, '机器人拥有者'), value: guildText(guild, botOwnerText) },
      { name: guildText(guild, '常用功能'), value: guildText(guild, '`/welcome` 欢迎离开\n`/roles` 身份组面板\n`/autorole` 自动身份组\n`/allrole` 全员身份组\n`/say` 发送普通文字\n`/announce` 发送 Embed 面板\n`/moderation` 惩罚日志\n`/serverstats` 服务器统计\n`/giveaway` 抽奖管理\n`/partnership` 服务器合作') },
      { name: guildText(guild, '权限提醒'), value: guildText(guild, '管理功能需要使用者拥有“管理服务器”权限；Bot 需要按照功能拥有发送消息、管理频道、管理身份组、管理消息和禁言成员等权限。') },
      { name: guildText(guild, '遇到问题'), value: guildText(guild, '如果 Slash 指令没有出现，请先重启 Bot 并等待 Discord 全局指令同步；如果频道没有创建，请检查 Bot 是否拥有管理频道权限。') },
    )
    .setFooter({ text: guildText(guild, `${guild.name} · 机器人设置指南`) })
    .setTimestamp();
  await channel.send({ embeds: [guide] }).catch((error) => console.error('Could not send setup guide:', error.message));
  const owner = await client.users.fetch(guild.ownerId).catch(() => null);
  if (owner) {
    const ownerNotice = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(guildText(guild, '🤖 Bot 已加入你的服务器'))
      .setDescription(guildText(guild, `我已经在 **${guild.name}** 创建了专属设置指南频道：<#${channel.id}>\n\n该频道只有服务器拥有者和拥有 Administrator（管理员）权限的成员可以查看。请进入频道阅读自我介绍、权限需求和常用指令设置说明。`))
      .addFields(
        { name: guildText(guild, '机器人拥有者'), value: guildText(guild, botOwnerText), inline: true },
        { name: guildText(guild, '建议先执行'), value: guildText(guild, '`/language` 选择语言，然后使用 `/help` 查看全部功能。'), inline: true },
      )
      .setTimestamp();
    await owner.send({ embeds: [ownerNotice] }).catch((error) => console.warn(`Could not DM owner of ${guild.name}:`, error.message));
  }
  return channel;
}

async function createGuildBotLogChannel(guild) {
  const config = getGuildSettings(guild.id);
  const channelName = '📋・机器人日志';
  const existing = config.botLogChannelId
    ? await guild.channels.fetch(config.botLogChannelId).catch(() => null)
    : guild.channels.cache.find((channel) => channel.name === channelName && channel.type === ChannelType.GuildText);
  if (existing?.isTextBased?.()) {
    if (config.botLogChannelId !== existing.id) { config.botLogChannelId = existing.id; saveSettings(); }
    return existing;
  }
  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    topic: '机器人指令使用记录｜仅管理员可见',
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks] },
    ],
    reason: '创建机器人使用日志频道',
  }).catch((error) => {
    console.error(`Could not create bot log channel in ${guild.name}:`, error.message);
    return null;
  });
  if (!channel) return null;
  config.botLogChannelId = channel.id;
  saveSettings();
  await channel.send({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('机器人使用日志').setDescription('此频道记录成员使用机器人 Slash 和 Prefix 指令的情况。此频道仅服务器管理员可见。').setTimestamp()] }).catch(() => {});
  return channel;
}

client.on(Events.GuildCreate, async (guild) => {
  await createGuildSetupChannel(guild);
  await createGuildBotLogChannel(guild);
  for (const [userId, entry] of Object.entries(settings.globalBlacklist)) {
    await enforceGlobalBlacklistInGuild(guild, userId, entry).catch((error) => console.error('Could not enforce global blacklist:', error));
  }
});

client.on(Events.GuildDelete, (guild) => {
  if (serverStatsTimers.has(guild.id)) clearTimeout(serverStatsTimers.get(guild.id));
  serverStatsTimers.delete(guild.id);
  serverStatsInFlight.delete(guild.id);
  serverStatsMemberSync.delete(guild.id);
});

async function sendWelcome(member) {
  if (!(await isGuildUsable(member.guild)) || member.user.bot) return;
  const config = getGuildSettings(member.guild.id);
  const content = replacePlaceholders(config.welcomeMessage, member);
  const embed = new EmbedBuilder().setColor(0x57f287).setDescription(content);
  if (config.welcomeImage) embed.setImage(config.welcomeImage);
  const channel = config.welcomeChannelId && await member.guild.channels.fetch(config.welcomeChannelId).catch(() => null);
  if (channel?.isTextBased()) await channel.send({ embeds: [embed] }).catch(console.error);
  if (config.dmWelcome) {
    const dmEmbed = new EmbedBuilder().setColor(0x57f287).setDescription(replacePlaceholders(config.dmWelcomeMessage, member));
    if (config.welcomeImage) dmEmbed.setImage(config.welcomeImage);
    await member.send({ embeds: [dmEmbed] }).catch(() => console.warn(`Could not DM ${member.user.tag}.`));
  }
}

async function applyAutoRole(member) {
  if (!(await isGuildUsable(member.guild))) return;
  const config = getGuildSettings(member.guild.id);
  const roleIds = [...new Set(member.user.bot ? config.autoBotRoleIds : config.autoHumanRoleIds)];
  if (!roleIds.length) return;
  const botMember = await fetchBotMember(member.guild);
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    console.warn(`Could not apply auto roles ${roleIds.join(', ')} in ${member.guild.id}: bot lacks ManageRoles.`);
    return;
  }
  const roles = [];
  for (const roleId of roleIds) {
    const role = await member.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.managed || role.position >= botMember.roles.highest.position) {
      console.warn(`Could not apply auto role ${roleId} in ${member.guild.id}: role is missing or not manageable.`);
      continue;
    }
    roles.push(role);
  }
  if (roles.length) await member.roles.add(roles).catch((error) => console.error(`Could not apply auto roles to ${member.id}:`, error.message));
}

async function sendLeave(member) {
  if (!(await isGuildUsable(member.guild)) || member.user.bot) return;
  const config = getGuildSettings(member.guild.id);
  const channel = config.leaveChannelId && await member.guild.channels.fetch(config.leaveChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const embed = new EmbedBuilder().setColor(0xed4245).setDescription(replacePlaceholders(config.leaveMessage, member));
  if (config.leaveImage) embed.setImage(config.leaveImage);
  await channel.send({ embeds: [embed] }).catch(console.error);
}

client.on(Events.GuildMemberAdd, (member) => enforceGlobalBlacklistMember(member).catch((error) => console.error('Could not enforce global blacklist on join:', error)));
client.on(Events.GuildMemberAdd, (member) => applyAutoRole(member).catch((error) => console.error('Could not apply auto role:', error)));
client.on(Events.GuildMemberAdd, sendWelcome);
client.on(Events.GuildMemberRemove, sendLeave);
client.on(Events.GuildMemberAdd, (member) => scheduleServerStatsUpdate(member.guild));
client.on(Events.GuildMemberRemove, (member) => scheduleServerStatsUpdate(member.guild));
client.on(Events.GuildMemberUpdate, (_oldMember, member) => scheduleServerStatsUpdate(member.guild));
client.on(Events.GuildRoleCreate, (role) => scheduleServerStatsUpdate(role.guild));
client.on(Events.GuildRoleDelete, (role) => scheduleServerStatsUpdate(role.guild));
client.on(Events.GuildRoleUpdate, (_oldRole, role) => scheduleServerStatsUpdate(role.guild));
client.on(Events.ChannelCreate, (channel) => channel.guild && scheduleServerStatsUpdate(channel.guild));
client.on(Events.ChannelDelete, (channel) => channel.guild && scheduleServerStatsUpdate(channel.guild));
client.on(Events.ChannelUpdate, (_oldChannel, channel) => channel.guild && scheduleServerStatsUpdate(channel.guild));
client.on(Events.GuildUpdate, (guild) => scheduleServerStatsUpdate(guild));
client.on(Events.PresenceUpdate, (_oldPresence, presence) => scheduleServerStatsUpdate(presence.guild));

function moderationEmbed(guild, action, target, duration, reason, executor, actionChannel, directMessage = false) {
  const targetId = target.id || target.user?.id;
  const targetName = target.user?.tag || target.tag || target.username || targetId;
  const targetUser = target.user || target;
  const executorAvatar = executor.displayAvatarURL?.({ extension: 'png', size: 128 });
  const targetAvatar = targetUser.displayAvatarURL?.({ extension: 'png', size: 256 });
  const embed = new EmbedBuilder()
    .setColor(['unwarn', 'clearwarn', 'unmute', 'unban'].includes(action) ? 0x57f287 : 0xed4245)
    .setTitle(directMessage ? `你在「${guild.name}」的处罚通知` : '管理员惩罚记录')
    .setAuthor({ name: `${executor.tag} 执行了此操作`, iconURL: executorAvatar })
    .addFields(
      { name: '实行', value: `\`/${action}\``, inline: true },
      { name: '实行对象', value: `<@${targetId}>\n**${targetName}**\nID：${targetId}`, inline: true },
      { name: '实行原因', value: reason || '未填写', inline: false },
      { name: '实行人员', value: `<@${executor.id}>\n${executor.tag}`, inline: true },
      { name: '实行频道', value: actionChannel ? `<#${actionChannel.id}>` : '私讯 / 无频道', inline: true },
      { name: '实行时间', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
    )
    .setTimestamp();
  if (action === 'mute') embed.spliceFields(2, 0, { name: '禁言时长', value: duration, inline: true });
  if (targetAvatar) embed.setThumbnail(targetAvatar);
  if (!directMessage) embed.setFooter({ text: `${guild.name} · Discord 管理员惩罚记录`, iconURL: guild.iconURL?.({ extension: 'png', size: 64 }) || undefined });
  return localizeResponseValue(guild, embed);
}

async function logModeration(guild, config, action, target, duration, reason, executor, actionChannel) {
  if (!config.moderationLogChannelId) return;
  const logChannel = await guild.channels.fetch(config.moderationLogChannelId).catch(() => null);
  if (!logChannel?.isTextBased()) return;
  const embed = moderationEmbed(guild, action, target, duration, reason, executor, actionChannel);
  await logChannel.send({ embeds: [embed] }).catch((error) => console.error('Could not write moderation log:', error));
}

async function notifyModeratedUser(guild, action, target, duration, reason, executor, actionChannel) {
  const user = target.user || target;
  if (user?.bot) return;
  if (!user?.send) return;
  const embed = moderationEmbed(guild, action, target, duration, reason, executor, actionChannel, true);
  await user.send({ embeds: [embed] }).catch(() => console.warn(`Could not DM ${user.tag || user.id}.`));
}

async function notifyGuildOwnerOfBlacklist(guild, user, entry, result) {
  const recipients = (await Promise.all([...botControlIds].map((id) => client.users.fetch(id).catch(() => null)))).filter(Boolean);
  if (!recipients.length) return;
  const content = `全局黑名单通知：服务器 **${guild.name}**（ID：${guild.id}）\n用户 **${user.tag || user.id}**（ID：${user.id}）${result === 'banned' ? '已被机器人自动封禁' : '无法被机器人封禁，已禁止使用本机器人'}。\n原因：${entry.reason}`;
  await Promise.all(recipients.map((recipient) => recipient.send(content).catch(() => {})));
}

async function logBotUsage(guild, user, commandName, channel, commandType = 'Slash', details = '') {
  const config = getGuildSettings(guild.id);
  if (!config.botLogChannelId) return;
  const logChannel = await guild.channels.fetch(config.botLogChannelId).catch(() => null);
  if (!logChannel?.isTextBased()) return;
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('机器人使用记录')
    .addFields(
      { name: '使用者', value: `${user.tag || user.username || user.id}\nID：${user.id}`, inline: true },
      { name: '指令', value: `\`${commandName}\``, inline: true },
      { name: '类型', value: commandType, inline: true },
      ...(details ? [{ name: '具体操作', value: details.slice(0, 1024), inline: false }] : []),
      { name: '使用频道', value: channel ? `<#${channel.id}>\nID：${channel.id}` : '无频道', inline: true },
      { name: '服务器', value: `${guild.name}\nID：${guild.id}`, inline: true },
      { name: '使用时间', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
    )
    .setTimestamp();
  await logChannel.send({ embeds: [localizeResponseValue(guild, embed)], allowedMentions: { parse: [] } }).catch((error) => console.error('Could not write bot usage log:', error.message));
}

function interactionCommandDetails(interaction, commandName) {
  if (commandName === 'autorole') {
    if (interaction.options.getBoolean('disable') === true) return '关闭全部自动身份组';
    const role = interaction.options.getRole('role');
    return role ? `兼容模式：真人和机器人自动身份组均设置为 ${role}（ID：${role.id}）` : '打开真人/机器人自动身份组设置面板';
  }
  if (commandName === 'autoreaction') {
    const subcommand = interaction.options.data.find((option) => option.type === 1)?.name || '未知操作';
    const emojis = interaction.options.getString('emojis');
    return emojis ? `${subcommand === 'set' ? '设置' : subcommand} 当前频道自动表情：${emojis}` : `${subcommand} 当前频道自动表情`;
  }
  const optionLabels = { amount: '数量', type: '类型', prefix: 'Prefix', channel: '频道', language: '语言', action: '操作', target: '对象', role: '身份组', content: '内容', refresh_seconds: '刷新秒数', all_channels: '所有频道' };
  const values = [];
  const visit = (option) => {
    if (option.options) option.options.forEach(visit);
    if (option.name && option.value !== undefined) {
      let value = option.value;
      if (option.type === 8) value = `<@&${value}>`;
      else if (option.type === 7) value = `<#${value}>`;
      else if (option.type === 6) value = `<@${value}>`;
      values.push(`${optionLabels[option.name] || option.name}：${value}`);
    }
  };
  (interaction.options.data || []).forEach(visit);
  return values.join('\n') || '无额外参数';
}

const blacklistUseNoticeCooldown = new Map();

async function notifyBotOwnerOfBlacklistUse(user, guild, entry, channel) {
  if (!botControlIds.size) return;
  const key = `${guild.id}:${user.id}`;
  if (blacklistUseNoticeCooldown.has(key)) return;
  blacklistUseNoticeCooldown.set(key, Date.now());
  setTimeout(() => blacklistUseNoticeCooldown.delete(key), 60_000).unref?.();
  const recipients = (await Promise.all([...botControlIds].map((id) => client.users.fetch(id).catch(() => null)))).filter(Boolean);
  if (!recipients.length) return;
  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle('⛔ 全局黑名单用户尝试使用机器人')
    .addFields(
      { name: '用户', value: `${user.tag || user.username || user.id}\nID：${user.id}`, inline: true },
      { name: '服务器', value: `${guild.name}\nID：${guild.id}`, inline: true },
      { name: '频道', value: channel ? `<#${channel.id}>` : '无频道', inline: true },
      { name: '列入黑名单原因', value: entry.reason || '未填写', inline: false },
    )
    .setTimestamp();
  await Promise.all(recipients.map((recipient) => recipient.send({ embeds: [embed] }).catch(() => {})));
}

async function ensureGuildInvite(guild) {
  const saved = settings.botInvites[guild.id];
  if (saved?.url) {
    const existing = await client.fetchInvite(saved.url).catch(() => null);
    const belongsToGuild = !existing?.guild?.id || existing.guild.id === guild.id;
    const permanent = existing?.maxAge === undefined || existing.maxAge === null || existing.maxAge === 0;
    const unlimited = existing?.maxUses === undefined || existing.maxUses === null || existing.maxUses === 0;
    if (existing && belongsToGuild && permanent && unlimited) return saved.url;
  }
  const botMember = await fetchBotMember(guild);
  if (!botMember) return null;
  const channels = [guild.systemChannel, ...guild.channels.cache.values()]
    .filter((channel, index, list) => channel && list.indexOf(channel) === index)
    .filter((channel) => channel.isTextBased?.() && channel.permissionsFor(botMember)?.has(PermissionFlagsBits.CreateInstantInvite));
  const channel = channels[0];
  if (!channel) return null;
  const invite = await channel.createInvite({ maxAge: 0, maxUses: 0, unique: true, reason: '生成机器人永久服务器邀请链接' }).catch((error) => {
    console.warn(`Could not create invite in ${guild.name}:`, error.message);
    return null;
  });
  if (!invite) return null;
  settings.botInvites[guild.id] = { url: invite.url, code: invite.code, channelId: channel.id, createdAt: Date.now() };
  saveSettings();
  return invite.url;
}

async function sendOwnerControlPanels(notice = 'Bot 已重启，以下是服务器 Prefix、邀请链接和全局黑名单面板。') {
  if (!botControlIds.size) return;
  const recipients = (await Promise.all([...botControlIds].map((id) => client.users.fetch(id).catch(() => null)))).filter(Boolean);
  if (!recipients.length) return;
  const totalMembers = [...client.guilds.cache.values()].reduce((sum, guild) => sum + (guild.memberCount || 0), 0);
  const serverGroups = [];
  for (const guild of client.guilds.cache.values()) {
    const prefix = getGuildSettings(guild.id).moderationPrefix || '!';
    const url = await ensureGuildInvite(guild);
    serverGroups.push(`**${guild.name}**（${guild.id}）\n服务器成员数：**${guild.memberCount || 0}**\n使用 Prefix：\`${prefix}\`\n邀请链接：${url || '无法生成，请检查 Bot 的“创建邀请”权限'}`);
  }
  const chunks = [];
  let currentChunk = '';
  for (const serverGroup of serverGroups) {
    const nextChunk = currentChunk ? `${currentChunk}\n\n${serverGroup}` : serverGroup;
    if (currentChunk && nextChunk.length > 3900) {
      chunks.push(currentChunk);
      currentChunk = serverGroup;
    } else {
      currentChunk = nextChunk;
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  if (!chunks.length) chunks.push('目前没有服务器。');
  const serverEmbeds = chunks.map((chunk, index) => new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🛠️ 服务器 Prefix 与邀请链接${chunks.length > 1 ? `（${index + 1}/${chunks.length}）` : ''}`)
    .setDescription(`${index === 0 ? `目前共有 **${client.guilds.cache.size} 个服务器** 使用机器人，共 **${totalMembers} 名成员**。\n\n` : ''}${chunk}`.slice(0, 4096))
    .setTimestamp());
  const blacklistEntries = Object.entries(settings.globalBlacklist);
  const blacklistLines = await Promise.all(blacklistEntries.slice(0, 24).map(async ([userId, entry]) => {
    const user = await client.users.fetch(userId).catch(() => null);
    return `• **${user?.tag || userId}**（${userId}）\n  原因：${entry.reason || '未填写'}`;
  }));
  const blacklistEmbed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle('⛔ 全局黑名单面板')
    .setDescription(blacklistLines.length ? blacklistLines.join('\n').slice(0, 4096) : '目前没有全局黑名单用户。')
    .setFooter({ text: blacklistEntries.length > 24 ? `仅显示前 24 项，共 ${blacklistEntries.length} 项` : `共 ${blacklistEntries.length} 项` })
    .setTimestamp();
  const allEmbeds = [...serverEmbeds, blacklistEmbed];
  for (let index = 0; index < allEmbeds.length; index += 10) {
    const embedBatch = allEmbeds.slice(index, index + 10);
    await Promise.all(recipients.map((recipient) => recipient.send({ content: index === 0 ? notice : undefined, embeds: embedBatch }).catch((error) => console.warn(`Could not DM bot administrator ${recipient.id}:`, error.message))));
  }
}

async function handleOwnerBlacklistPrefix(message) {
  if (!message.content.startsWith('.')) return false;
  const parts = message.content.slice(1).trim().split(/\s+/);
  const action = parts.shift()?.toLowerCase();
  if (!['blacklist', 'unblacklist', 'resend', 'win'].includes(action)) return false;
  const isDirectMessage = !message.guild;
  if (!isDirectMessage) await message.delete().catch(() => {});
  if (action === 'win') {
    if (message.author.id !== ownerId) return true;
    const messageId = parts.shift();
    const users = [...message.mentions.users.values()];
    const giveaway = Object.values(settings.giveaways).find((item) => item.messageId === messageId);
    const sendRecord = (content) => client.users.fetch(ownerId).then((owner) => owner.send(content)).catch(() => {});
    if (!/^\d{15,25}$/.test(messageId || '') || !users.length) {
      await sendRecord('`.win` 执行失败：用法为 `.win 抽奖面板消息ID @用户`，可以一次提及多名用户。');
      return true;
    }
    if (!giveaway) {
      await sendRecord(`\`.win\` 执行失败：找不到消息 ID 为 ${messageId} 的抽奖面板。`);
      return true;
    }
    if (giveaway.status !== 'active') {
      await sendRecord(`\`.win\` 执行失败：抽奖「${giveaway.prize}」已经结束，不能再指定中奖者。`);
      return true;
    }
    const uniqueUsers = [...new Map(users.map((user) => [user.id, user])).values()];
    const participantIds = new Set(giveaway.entries || []);
    const absentUsers = uniqueUsers.filter((user) => !participantIds.has(user.id));
    if (absentUsers.length) {
      await sendRecord(`\`.win\` 执行失败：以下用户没有参加抽奖，无法指定为中奖者：${absentUsers.map((user) => `${user.tag || user.username}（${user.id}）`).join('、')}。请先让他们参加抽奖。`);
      return true;
    }
    if (uniqueUsers.length > giveaway.winnerCount) {
      await sendRecord(`\`.win\` 执行失败：本抽奖最多抽出 ${giveaway.winnerCount} 人，但你指定了 ${uniqueUsers.length} 人。`);
      return true;
    }
    giveaway.forcedWinnerIds = uniqueUsers.map((user) => user.id);
    saveSettings();
    await sendRecord(`\`.win\` 已记录：抽奖「${giveaway.prize}」（服务器 ${giveaway.guildId}，面板消息 ID：${messageId}）将在结束时确保以下用户中奖：${uniqueUsers.map((user) => `${user.tag || user.username}（${user.id}）`).join('、')}。此记录仅发送给机器人拥有者。`);
    return true;
  }
  if (!isBotOwner(message.author.id) || (isDirectMessage && message.author.id !== ownerId)) return true;
  if (action === 'resend') {
    await sendOwnerControlPanels('已重新发送服务器 Prefix、邀请链接和全局黑名单面板。');
    await message.channel.send('已重新发送控制面板。').catch(() => {});
    return true;
  }
  const userId = parts.shift();
  if (!/^\d{15,25}$/.test(userId || '')) {
    await message.channel.send('用法：`.blacklist 用户ID 原因` 或 `.unblacklist 用户ID`').then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
    return true;
  }
  if (isBotOwner(userId)) {
    await message.channel.send('不能将机器人拥有者列入全局黑名单。').then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
    return true;
  }
  if (action === 'unblacklist') {
    if (!settings.globalBlacklist[userId]) {
      await message.channel.send('这个用户不在全局黑名单中。').then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
      return true;
    }
    delete settings.globalBlacklist[userId];
    saveSettings();
    await message.channel.send(`已将用户 ${userId} 移出全局黑名单。`).then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
    return true;
  }
  const reason = parts.join(' ').trim().slice(0, 450);
  if (!reason) {
    await message.channel.send('必须填写列入全局黑名单的原因。用法：`.blacklist 用户ID 原因`').then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
    return true;
  }
  settings.globalBlacklist[userId] = { reason, addedAt: Date.now(), addedBy: message.author.id };
  saveSettings();
  await Promise.all(client.guilds.cache.map((guild) => enforceGlobalBlacklistInGuild(guild, userId, settings.globalBlacklist[userId])));
  await message.channel.send(`已将用户 ${userId} 加入全局黑名单，原因：${reason}`).then((sent) => setTimeout(() => sent.delete().catch(() => {}), 8_000)).catch(() => {});
  return true;
}

async function enforceGlobalBlacklistMember(member) {
  const entry = getGlobalBlacklistEntry(member.user.id);
  if (!entry || !member.guild) return;
  const reason = `全局黑名单：${entry.reason}`.slice(0, 512);
  const botMember = await fetchBotMember(member.guild);
  const canBan = Boolean(botMember?.permissions.has(PermissionFlagsBits.BanMembers) && member.bannable);
  if (canBan) {
    await member.ban({ reason, deleteMessageSeconds: 0 }).then(async () => {
      await deleteRecentMessagesFromMember(member.guild, member.user.id).catch((error) => console.error('Could not clean up blacklisted member messages:', error));
      await notifyGuildOwnerOfBlacklist(member.guild, member.user, entry, 'banned');
      await logModeration(member.guild, getGuildSettings(member.guild.id), 'global-blacklist-ban', member, '', reason, client.user, null);
    }).catch(async (error) => {
      console.error(`Could not auto-ban blacklisted user ${member.user.id}:`, error);
      await notifyGuildOwnerOfBlacklist(member.guild, member.user, entry, 'blocked');
      await logModeration(member.guild, getGuildSettings(member.guild.id), 'global-blacklist-blocked', member, '', `${reason}（自动封禁失败：${error.message}）`, client.user, null);
    });
  } else {
    await notifyGuildOwnerOfBlacklist(member.guild, member.user, entry, 'blocked');
    await logModeration(member.guild, getGuildSettings(member.guild.id), 'global-blacklist-blocked', member, '', reason, client.user, null);
  }
}

async function enforceGlobalBlacklistInGuild(guild, userId, entry) {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member) await enforceGlobalBlacklistMember(member);
}

async function performModeration(interaction, action) {
  await interaction.deferReply();
  const config = getGuildSettings(interaction.guild.id);
  const reason = (interaction.options.getString('reason') || '未填写').slice(0, 512);
  const user = interaction.options.getUser('member');

  if (action === 'unban') {
    const userId = interaction.options.getString('user_id').trim();
    if (!/^\d{15,25}$/.test(userId)) {
      await interaction.editReply({ content: '请输入有效的 Discord 用户 ID。' });
      return;
    }
    if (isBotOwner(userId)) {
      await interaction.editReply({ content: '这个用户无法执行惩罚操作。' });
      return;
    }
    const target = await client.users.fetch(userId).catch(() => null);
    if (!target) {
      await interaction.editReply({ content: '找不到这个用户。' });
      return;
    }
    const ban = await interaction.guild.bans.fetch(userId).catch(() => null);
    if (!ban) {
      await interaction.editReply({ content: '这个用户目前没有被本服务器封禁。' });
      return;
    }
    try {
      await interaction.guild.members.unban(userId, reason);
      await interaction.editReply({ content: `已解除 **${target.tag}** 的封禁。` });
      Promise.all([
        logModeration(interaction.guild, config, 'unban', target, '', reason, interaction.user, interaction.channel),
        notifyModeratedUser(interaction.guild, 'unban', target, '', reason, interaction.user, interaction.channel),
      ]).catch((error) => console.error('Could not finish unban notifications:', error));
    } catch (error) {
      console.error('Unban failed:', error);
      await interaction.editReply({ content: '解除封禁失败，请检查 Bot 是否拥有封禁成员权限。' });
    }
    return;
  }

  const requestedUserId = user?.id || interaction.options.getString('user_id')?.trim();
  if (action === 'ban' && !user && !/^\d{15,25}$/.test(requestedUserId || '')) {
    await interaction.editReply({ content: '请填写要封禁的成员，或在 `user_id` 填写有效的 Discord 用户 ID。' });
    return;
  }
  const targetUser = user || (action === 'ban' ? await client.users.fetch(requestedUserId).catch(() => null) : null);
  if (action === 'ban' && !targetUser) {
    await interaction.editReply({ content: '找不到这个 Discord 用户，请确认 ID 正确。' });
    return;
  }
  const member = targetUser && await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  if (!member) {
    if (action === 'ban' && targetUser) {
      if (isBotOwner(targetUser.id)) { await interaction.editReply({ content: '这个用户无法执行惩罚操作。' }); return; }
      try {
        await interaction.guild.members.ban(targetUser.id, { reason, deleteMessageSeconds: 0 });
        await interaction.editReply({ content: `已封禁不在本服务器的用户 **${targetUser.tag}**。如果该用户尝试加入本服务器，将无法进入。` });
        logModeration(interaction.guild, config, 'ban', targetUser, '', reason, interaction.user, interaction.channel)
          .catch((error) => console.error('Could not finish absent-user ban log:', error));
      } catch (error) {
        console.error('Ban absent user failed:', error);
        await interaction.editReply({ content: '封禁失败，请检查 Bot 是否拥有封禁成员权限。' });
      }
      return;
    }
    await interaction.editReply({ content: '找不到这个服务器成员。' });
    return;
  }
  if (isBotOwner(member.id)) {
    await interaction.editReply({ content: '这个成员无法执行惩罚操作。' });
    return;
  }
  if (member.id === interaction.user.id) {
    await interaction.editReply({ content: '不能对自己执行这个操作。' });
    return;
  }
  if (!member.moderatable && !['ban', 'kick', 'warn', 'unwarn', 'clearwarn'].includes(action)) {
    await interaction.editReply({ content: 'Bot 无法管理这个成员，请检查身份组层级和权限。' });
    return;
  }
  if ((action === 'kick' || action === 'ban') && !member.kickable && action === 'kick') {
    await interaction.editReply({ content: 'Bot 无法踢出这个成员，请检查身份组层级和权限。' });
    return;
  }
  if (action === 'ban' && !member.bannable) {
    await interaction.editReply({ content: 'Bot 无法封禁这个成员，请检查身份组层级和权限。' });
    return;
  }

  try {
    let durationText = '';
    let resultText = `已对 **${targetUser.tag}** 执行 \/${action}。`;
    let logReason = reason;
    if (action === 'mute') {
      const duration = parseDuration(interaction.options.getString('duration'));
      if (!duration) {
        await interaction.editReply({ content: '时长格式无效，请使用例如 `10m`、`2h`、`7d`，最长 28 天。' });
        return;
      }
      durationText = formatDuration(duration);
      await applyLatestMute(member, duration, reason);
    } else if (action === 'warn') {
      const count = addWarnRecord(interaction.guild.id, member.id, reason, interaction.user.id);
      resultText = `已对 **${targetUser.tag}** 执行 \/warn，目前共有 **${count}** 次警告。`;
    } else if (action === 'unwarn') {
      const result = removeLatestWarn(interaction.guild.id, member.id);
      if (!result) {
        await interaction.editReply({ content: `**${targetUser.tag}** 目前没有警告记录。` });
        return;
      }
      logReason = `${reason}（减少一条警告，目前剩余 ${result.remaining} 条）`;
      resultText = `已减少 **${targetUser.tag}** 的一次警告，目前剩余 **${result.remaining}** 次。`;
    } else if (action === 'clearwarn') {
      const count = clearWarnRecords(interaction.guild.id, member.id);
      if (!count) {
        await interaction.editReply({ content: `**${targetUser.tag}** 目前没有警告记录。` });
        return;
      }
      logReason = `${reason}（清除 ${count} 条警告）`;
      resultText = `已清除 **${targetUser.tag}** 的全部警告，共清除 **${count}** 次。`;
    } else if (action === 'unmute') {
      await member.timeout(null, reason);
    } else if (action === 'kick') {
      await member.kick(reason);
    } else if (action === 'ban') {
      await member.ban({ reason, deleteMessageSeconds: 0 });
      await deleteRecentMessagesFromMember(interaction.guild, member.user.id).catch((error) => console.error('Could not clean up banned member messages:', error));
    }
    if (action === 'mute') resultText = `已对 **${targetUser.tag}** 执行 \/mute（${durationText}）。`;
    await interaction.editReply({ content: resultText });
    Promise.all([
      logModeration(interaction.guild, config, action, member, durationText, logReason, interaction.user, interaction.channel),
      notifyModeratedUser(interaction.guild, action, member, durationText, logReason, interaction.user, interaction.channel),
    ]).catch((error) => console.error('Could not finish moderation notifications:', error));
  } catch (error) {
    console.error(`${action} failed:`, error);
    await interaction.editReply({ content: `执行 /${action} 失败，请检查 Bot 权限、身份组层级和目标成员状态。` }).catch(() => {});
  }
}

async function performPrefixModeration(message, action, args) {
  if (!isBotOwner(message.author.id) && !message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    await message.reply('只有拥有“管理服务器”权限的管理员可以使用惩罚指令。');
    return;
  }
  const config = getGuildSettings(message.guild.id);
  const reason = (args.reason || '未填写').slice(0, 512);
  if (action === 'unban') {
    const userId = args.target;
    if (!/^\d{15,25}$/.test(userId || '')) { await message.reply('用法：unban 用户ID 原因'); return; }
    if (isBotOwner(userId)) { await message.reply('这个用户无法执行惩罚操作。'); return; }
    const target = await client.users.fetch(userId).catch(() => null);
    const ban = await message.guild.bans.fetch(userId).catch(() => null);
    if (!target || !ban) { await message.reply('找不到这个用户，或这个用户目前没有被本服务器封禁。'); return; }
    try {
      await message.guild.members.unban(userId, reason);
      await message.reply(`已解除 **${target.tag}** 的封禁。`);
      Promise.all([
        logModeration(message.guild, config, 'unban', target, '', reason, message.author, message.channel),
        notifyModeratedUser(message.guild, 'unban', target, '', reason, message.author, message.channel),
      ]).catch(console.error);
    } catch (error) { console.error('Prefix unban failed:', error); await message.reply('解除封禁失败，请检查 Bot 权限。'); }
    return;
  }
  const targetId = (args.target || '').match(/^<@!?([0-9]{15,25})>$/)?.[1] || args.target;
  const member = await message.guild.members.fetch(targetId).catch(() => null);
  if (!member && action === 'ban' && /^\d{15,25}$/.test(targetId || '')) {
    const target = await client.users.fetch(targetId).catch(() => null);
    if (!target) { await message.reply('找不到这个 Discord 用户。'); return; }
    if (isBotOwner(target.id)) { await message.reply('这个用户无法执行惩罚操作。'); return; }
    try {
      await message.guild.members.ban(target.id, { reason, deleteMessageSeconds: 0 });
      await message.reply(`已封禁不在本服务器的用户 **${target.tag}**。`);
      logModeration(message.guild, config, 'ban', target, '', reason, message.author, message.channel).catch(console.error);
    } catch (error) { console.error('Prefix ban absent user failed:', error); await message.reply('封禁失败，请检查 Bot 权限。'); }
    return;
  }
  if (!member) { await message.reply('找不到这个服务器成员。用法：mute @成员 10m 原因；ban 可直接填写用户 ID。'); return; }
  if (isBotOwner(member.id)) { await message.reply('这个成员无法执行惩罚操作。'); return; }
  if (member.id === message.author.id) { await message.reply('不能对自己执行这个操作。'); return; }
  if ((action === 'mute' || action === 'unmute') && !member.moderatable) { await message.reply('Bot 无法管理这个成员，请检查身份组层级和权限。'); return; }
  if (action === 'kick' && !member.kickable) { await message.reply('Bot 无法踢出这个成员，请检查身份组层级和权限。'); return; }
  if (action === 'ban' && !member.bannable) { await message.reply('Bot 无法封禁这个成员，请检查身份组层级和权限。'); return; }
  let durationText = '';
  let resultText = `已对 **${member.user.tag}** 执行 ${config.moderationPrefix}${action}。`;
  let logReason = reason;
  try {
    if (action === 'mute') {
      const duration = parseDuration(args.duration);
      if (!duration) { await message.reply('用法：mute @成员 10m 原因；时长最长 28 天。'); return; }
      durationText = formatDuration(duration);
      await applyLatestMute(member, duration, reason);
      resultText = `已对 **${member.user.tag}** 执行 ${config.moderationPrefix}mute（${durationText}）。`;
    } else if (action === 'warn') {
      const count = addWarnRecord(message.guild.id, member.id, reason, message.author.id);
      resultText = `已对 **${member.user.tag}** 执行 ${config.moderationPrefix}warn，目前共有 **${count}** 次警告。`;
    } else if (action === 'unwarn') {
      const result = removeLatestWarn(message.guild.id, member.id);
      if (!result) { await message.reply(`**${member.user.tag}** 目前没有警告记录。`); return; }
      logReason = `${reason}（减少一条警告，目前剩余 ${result.remaining} 条）`;
      resultText = `已减少 **${member.user.tag}** 的一次警告，目前剩余 **${result.remaining}** 次。`;
    } else if (action === 'clearwarn') {
      const count = clearWarnRecords(message.guild.id, member.id);
      if (!count) { await message.reply(`**${member.user.tag}** 目前没有警告记录。`); return; }
      logReason = `${reason}（清除 ${count} 条警告）`;
      resultText = `已清除 **${member.user.tag}** 的全部警告，共清除 **${count}** 次。`;
    } else if (action === 'unmute') await member.timeout(null, reason);
    else if (action === 'kick') await member.kick(reason);
    else if (action === 'ban') {
      await member.ban({ reason, deleteMessageSeconds: 0 });
      await deleteRecentMessagesFromMember(message.guild, member.user.id).catch((error) => console.error('Could not clean up banned member messages:', error));
    }
    await message.reply(resultText);
    Promise.all([
      logModeration(message.guild, config, action, member, durationText, logReason, message.author, message.channel),
      notifyModeratedUser(message.guild, action, member, durationText, logReason, message.author, message.channel),
    ]).catch(console.error);
  } catch (error) { console.error(`Prefix ${action} failed:`, error); await message.reply(`执行 ${config.moderationPrefix}${action} 失败，请检查 Bot 权限和身份组层级。`); }
}

client.on(Events.Error, (error) => console.error('Discord client error:', error));
client.on(Events.Warn, (message) => console.warn('Discord client warning:', message));

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.warn(`Received ${signal}; saving data before shutdown.`);
  try { saveSettings(); } catch (error) { console.error('Could not save data during shutdown:', error); }
  await client.destroy().catch((error) => console.error('Could not close Discord client:', error));
  process.exit(0);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception; the host should restart the bot:', error);
  try { saveSettings(); } catch (saveError) { console.error('Could not save after uncaught exception:', saveError); }
  setTimeout(() => process.exit(1), 1000).unref?.();
});
process.on('SIGTERM', () => shutdown('SIGTERM').catch((error) => { console.error('Shutdown error:', error); process.exit(1); }));
process.on('SIGINT', () => shutdown('SIGINT').catch((error) => { console.error('Shutdown error:', error); process.exit(1); }));

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    const commandName = interaction.isChatInputCommand() ? canonicalCommandName(interaction.commandName) : '';
    localizeInteractionResponses(interaction);
    if (isGlobalBlacklisted(interaction.user?.id)) {
      notifyBotOwnerOfBlacklistUse(interaction.user, interaction.guild, getGlobalBlacklistEntry(interaction.user.id), interaction.channel).catch((error) => console.error('Could not notify bot owner of blacklist interaction:', error));
      await interaction.reply({ content: '你无法使用此机器人。', ephemeral: true }).catch(() => {});
      return;
    }
    if (!interaction.guild || !(await isGuildUsable(interaction.guild))) {
      await interaction.reply({ content: '这个服务器没有启用此机器人。', ephemeral: true }).catch(() => {});
      return;
    }
    if (interaction.isChatInputCommand()) {
      const details = interactionCommandDetails(interaction, commandName);
      logBotUsage(interaction.guild, interaction.user, `/${commandName}`, interaction.channel, 'Slash', details).catch((error) => console.error('Slash usage log error:', error));
    }
  if (interaction.isChatInputCommand()) {
    if (commandName === 'ping') {
      await interaction.reply(`Pong！当前延迟：${client.ws.ping}ms`);
    } else if (commandName === 'help') {
      await interaction.reply({ content: guildText(interaction.guild, '**可用指令**\n`/language` — 切换本服务器语言\n`/ping` — 检查机器人延迟\n`/help` — 查看帮助\n`/about` — 查看机器人信息\n`/message` — 查看消息统计\n`/welcome` — 设置欢迎离开\n`/roles` — 设置身份组面板\n`/autorole` — 设置自动身份组\n`/allrole` — 批量给予或卸下身份组\n`/say` — 发送普通文字\n`/announce` — 发送 Embed 面板\n`/moderation` — 设置惩罚日志\n`/prefix` — 设置服务器 Prefix\n`/botlog` — 设置机器人使用日志频道\n`/serverstats` — 设置服务器统计\n`/partnership` — 设置服务器合作\n`/giveaway` — 设置抽奖\n`/warn` `/unwarn` `/clearwarn` `/mute` `/unmute` `/kick` `/ban` `/unban` — 管理成员'), ephemeral: true });
    } else if (commandName === 'language') {
      if (!(await canManage(interaction))) { await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以更改语言。', ephemeral: true }); return; }
      const selectedLanguage = interaction.options.getString('language', true);
      const config = getGuildSettings(interaction.guild.id);
      config.language = selectedLanguage;
      saveSettings();
      await interaction.reply({ content: selectedLanguage === 'zh-TW' ? '已切換本伺服器語言為繁體中文。新的面板、記錄與系統訊息會使用繁體中文。' : '已切换本服务器语言为简体中文。', ephemeral: true });
    } else if (commandName === 'about') {
      await interaction.reply('这是一个使用 discord.js 构建的中文 Discord 机器人。');
    } else if (commandName === 'message') {
      const summary = getMessageSummary(interaction.guild.id, interaction.user.id);
      await interaction.reply({ content: `**${interaction.user.username} 的消息统计**\n\n今天：**${summary.today}** 条\n本周：**${summary.week}** 条\n本月：**${summary.month}** 条\n总数：**${summary.total}** 条\n\n统计时区：Asia/Shanghai`, ephemeral: true });
    } else if (commandName === 'delete') {
      if (!isBotOwner(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        await interaction.reply({ content: '只有拥有“管理消息”权限的成员可以使用这个指令。', ephemeral: true });
        return;
      }
      const channel = interaction.channel;
      const botMember = await fetchBotMember(interaction.guild);
      if (!channel?.isTextBased?.() || !channel.messages || !botMember?.permissions.has(PermissionFlagsBits.ManageMessages | PermissionFlagsBits.ReadMessageHistory)) {
        await interaction.reply({ content: 'Bot 在当前频道缺少“管理消息”或“读取消息历史”权限。', ephemeral: true });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const amount = interaction.options.getInteger('amount', true);
      const type = interaction.options.getString('type') || 'all';
      const deletedCount = await deleteMessagesInChannel(channel, amount, type);
      const typeLabel = { all: '全部', humans: '真人', bots: '机器人' }[type] || '全部';
      await interaction.editReply({ content: deletedCount ? `已删除 ${deletedCount} 条消息（范围：${typeLabel}）。` : `当前频道没有符合条件的${typeLabel}消息可删除。` });
    } else if (commandName === 'welcome') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限，且服务器有机器人拥有者或在允许服务器列表中的成员可以使用。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      await interaction.reply({ embeds: [panelEmbed(interaction.guild, config)], components: panelComponents(config), ephemeral: true });
    } else if (commandName === 'roles') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限，且服务器有机器人拥有者或在允许服务器列表中的成员可以使用。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id).rolePanel;
      await pruneDeletedRolePanelEntries(interaction.guild, config);
      await interaction.reply({ embeds: [rolePanelEmbed(interaction.guild, config)], components: roleConfigComponents(config), ephemeral: true });
    } else if (commandName === 'autorole') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置自动身份组。', ephemeral: true });
        return;
      }
      const role = interaction.options.getRole('role');
      const disable = interaction.options.getBoolean('disable') === true;
      const config = getGuildSettings(interaction.guild.id);
      if (disable) {
        config.autoRoleIds = [];
        config.autoHumanRoleIds = [];
        config.autoBotRoleIds = [];
        config.autoRoleId = '';
        saveSettings();
        await interaction.reply({ content: '已关闭自动身份组。之后加入的新成员不会自动获得身份组。', ephemeral: true });
        return;
      }
      if (!role) {
        const humanCurrent = config.autoHumanRoleIds.map((id) => `<@&${id}>`).join('、') || '未设置';
        const botCurrent = config.autoBotRoleIds.map((id) => `<@&${id}>`).join('、') || '未设置';
        const humanMenu = new RoleSelectMenuBuilder()
          .setCustomId('autorole_human_select')
          .setPlaceholder('选择真人成员自动身份组（可多选）')
          .setMinValues(1)
          .setMaxValues(25);
        const botMenu = new RoleSelectMenuBuilder()
          .setCustomId('autorole_bot_select')
          .setPlaceholder('选择机器人自动身份组（可多选）')
          .setMinValues(1)
          .setMaxValues(25);
        const clearButton = new ButtonBuilder().setCustomId('autorole_clear').setLabel('关闭自动身份组').setStyle(ButtonStyle.Danger);
        await interaction.reply({
          content: `真人成员自动身份组：${humanCurrent}\n机器人自动身份组：${botCurrent}\n请选择对应类别的身份组；每次选择完成后会立即保存。`,
          components: [new ActionRowBuilder().addComponents(humanMenu), new ActionRowBuilder().addComponents(botMenu), new ActionRowBuilder().addComponents(clearButton)],
          ephemeral: true,
        });
        return;
      }
      const botMember = await fetchBotMember(interaction.guild);
      if (role.managed || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
        await interaction.reply({ content: '这个身份组无法由 Bot 发放，请选择 Bot 身份组以下的普通身份组，并确认 Bot 拥有管理身份组权限。', ephemeral: true });
        return;
      }
      config.autoRoleIds = [role.id];
      config.autoHumanRoleIds = [role.id];
      config.autoBotRoleIds = [role.id];
      config.autoRoleId = role.id;
      saveSettings();
      await interaction.reply({ content: `已开启自动身份组。新加入成员会自动获得 ${role}。`, ephemeral: true });
    } else if (commandName === 'allrole') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以使用全员身份组。', ephemeral: true });
        return;
      }
      const role = interaction.options.getRole('role', true);
      const action = interaction.options.getString('action', true);
      const target = interaction.options.getString('target', true);
      const botMember = await fetchBotMember(interaction.guild);
      if (role.managed || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
        await interaction.reply({ content: '这个身份组无法由 Bot 操作，请选择 Bot 身份组以下的普通身份组，并确认 Bot 拥有管理身份组权限。', ephemeral: true });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const members = await interaction.guild.members.fetch();
      const targets = [...members.values()].filter((member) => target === 'all' || (target === 'bots' ? member.user.bot : !member.user.bot));
      const results = await Promise.allSettled(targets.map((member) => action === 'add' ? member.roles.add(role) : member.roles.remove(role)));
      const success = results.filter((result) => result.status === 'fulfilled').length;
      const failed = results.length - success;
      const targetLabel = { humans: '真人成员', bots: '机器人', all: '全部成员' }[target];
      const resultText = `已对 ${targetLabel} 执行${action === 'add' ? '给予' : '卸下'}身份组 ${role}。\n成功：${success} 人${failed ? `\n失败：${failed} 人（可能是身份组层级或成员状态限制）` : ''}`;
      await interaction.editReply({ content: resultText });
    } else if (commandName === 'moderation') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限，且服务器有机器人拥有者或在允许服务器列表中的成员可以使用。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      await interaction.reply({ embeds: [moderationPanelEmbed(interaction.guild, config)], components: moderationPanelComponents(), ephemeral: true });
    } else if (commandName === 'prefix') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置 Prefix。', ephemeral: true });
        return;
      }
      const prefix = interaction.options.getString('prefix', true).trim();
      if (!prefix || prefix.length > 3 || /\s/.test(prefix) || prefix.startsWith('/')) {
        await interaction.reply({ content: 'Prefix 必须是 1 至 3 个不含空格的字符，不能使用 `/`。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      config.moderationPrefix = prefix;
      saveSettings();
      await interaction.reply({ content: `Prefix 已设置为：\`${prefix}\`。例如：\`${prefix}delete 消息ID\``, ephemeral: true });
    } else if (commandName === 'botlog') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置机器人日志频道。', ephemeral: true });
        return;
      }
      const channel = interaction.options.getChannel('channel', true);
      if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) {
        await interaction.reply({ content: '请选择文字频道或公告频道。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      config.botLogChannelId = channel.id;
      saveSettings();
      await interaction.reply({ content: `机器人使用日志已设置到 ${channel}。之后的 Slash 和 Prefix 指令都会记录在这里。`, ephemeral: true });
    } else if (commandName === 'serverstats') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置服务器统计。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      await interaction.reply({ embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats), ephemeral: true });
    } else if (commandName === 'partnership') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置合作系统。', ephemeral: true });
        return;
      }
      const config = getGuildSettings(interaction.guild.id);
      await interaction.reply({ embeds: [partnerAdminEmbed(interaction.guild, config)], components: partnerAdminComponents(), ephemeral: true });
    } else if (commandName === 'say' || commandName === 'announce') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以使用公告代发功能。', ephemeral: true });
        return;
      }
      await publishAnnouncementFromOptions(interaction, commandName === 'announce' ? 'embed' : 'text');
    } else if (commandName === 'sticky') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以使用置底功能。', ephemeral: true });
        return;
      }
      const subcommand = interaction.options.getSubcommand();
      const allChannels = interaction.options.getBoolean('all_channels') || false;
      if (subcommand === 'set') {
        const content = interaction.options.getString('content').trim();
        const refreshSeconds = interaction.options.getInteger('refresh_seconds') ?? 5;
        if (!content) { await interaction.reply({ content: '置底内容不能为空。', ephemeral: true }); return; }
        await setSticky(interaction.guild, interaction.channel, content, allChannels ? 'all' : 'current', refreshSeconds);
        await interaction.reply({ content: `已设置${allChannels ? '所有文字频道' : '当前频道'}的置底消息，刷新时间：${refreshSeconds} 秒。`, ephemeral: true });
      } else {
        await cancelSticky(interaction.guild, interaction.channel, allChannels ? 'all' : 'current');
        await interaction.reply({ content: `已取消${allChannels ? '所有文字频道' : '当前频道'}的置底消息。`, ephemeral: true });
      }
    } else if (commandName === 'giveaway') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以创建和管理抽奖。', ephemeral: true });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      await refreshGuildGiveawayMessages(interaction.guild);
      const active = Object.values(settings.giveaways);
      await interaction.editReply({ embeds: [giveawayPanelEmbed(interaction.guild, active)], components: giveawayPanelButtons(active, interaction.guild.id) });
    } else if (commandName === 'guessnumber') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置猜数字。', ephemeral: true });
        return;
      }
      const game = settings.guessNumberGames[interaction.guild.id];
      await interaction.reply({ embeds: [guessNumberAdminEmbed(interaction.guild, game)], components: guessNumberAdminComponents(game), ephemeral: true });
    } else if (commandName === 'autoreaction') {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置频道自动表情。', ephemeral: true });
        return;
      }
      const subcommand = interaction.options.getSubcommand();
      const channelId = interaction.channel.id;
      if (subcommand === 'set') {
        const emojis = parseAutoReactionEmojis(interaction.options.getString('emojis'));
        if (!emojis.length) {
          await interaction.reply({ content: '至少要设置一个表情，例如 `😀 ❤️ 👍`。', ephemeral: true });
          return;
        }
        settings.autoReactions[channelId] = emojis;
        saveSettings();
        await interaction.reply({ content: `已开启当前频道的自动表情。每条成员消息都会尝试添加：${emojis.join(' ')}`, ephemeral: true });
      } else if (subcommand === 'show') {
        const emojis = settings.autoReactions[channelId] || [];
        await interaction.reply({ content: emojis.length ? `当前频道自动表情：${emojis.join(' ')}` : '当前频道尚未设置自动表情。', ephemeral: true });
      } else {
        delete settings.autoReactions[channelId];
        saveSettings();
        await interaction.reply({ content: '已取消当前频道的自动表情。', ephemeral: true });
      }
    } else if (['mute', 'warn', 'unwarn', 'clearwarn', 'unmute', 'kick', 'ban', 'unban'].includes(commandName)) {
      if (!(await canManage(interaction))) {
        await interaction.reply({ content: '只有拥有“管理服务器”权限，且服务器有机器人拥有者或在允许服务器列表中的成员可以使用。' });
        return;
      }
      await performModeration(interaction, commandName);
    }
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('guess_number_')) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以设置猜数字。', ephemeral: true }); return; }
    const guildId = interaction.guild.id;
    const game = settings.guessNumberGames[guildId];
    if (interaction.customId === 'guess_number_set_channel') {
      const menu = new ChannelSelectMenuBuilder().setCustomId('guess_number_channel_select').setPlaceholder('选择成员发送数字的专用频道').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
      await interaction.reply({ content: '请选择猜数字专用频道，只有该频道中发送的整数才会计入。', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
      return;
    }
    if (interaction.customId === 'guess_number_set_answer') {
      await interaction.showModal(guessNumberAnswerModal());
      return;
    }
    if (interaction.customId.startsWith('guess_number_hint:')) {
      await interaction.showModal(guessNumberHintModal(game, Number(interaction.customId.split(':')[1])));
      return;
    }
    if (interaction.customId === 'guess_number_refresh') {
      await interaction.update({ embeds: [guessNumberAdminEmbed(interaction.guild, game)], components: guessNumberAdminComponents(game) });
      return;
    }
    if (interaction.customId === 'guess_number_stop') {
      if (!game || game.status !== 'active') { await interaction.reply({ content: '当前没有进行中的猜数字。', ephemeral: true }); return; }
      game.status = 'cancelled';
      for (const timer of guessHintTimers.get(game.id) || []) clearTimeout(timer);
      if (guessExpiryTimers.has(game.id)) clearTimeout(guessExpiryTimers.get(game.id));
      guessExpiryTimers.delete(game.id);
      const publicMessage = await interaction.guild.channels.fetch(game.channelId).then((channel) => channel?.messages.fetch(game.messageId)).catch(() => null);
      if (publicMessage) await publicMessage.edit({ embeds: [guessNumberEmbed(game, true)], components: [] }).catch(() => {});
      saveSettings();
      await interaction.update({ embeds: [guessNumberAdminEmbed(interaction.guild, game)], components: guessNumberAdminComponents(game) });
      return;
    }
    if (interaction.customId === 'guess_number_start') {
      if (!game?.channelId || !Number.isSafeInteger(game.answer)) { await interaction.reply({ content: '请先设置猜数字频道和正确数字。', ephemeral: true }); return; }
      if (game.status === 'active') { await interaction.reply({ content: '当前已经有一轮猜数字进行中。', ephemeral: true }); return; }
      const channel = await interaction.guild.channels.fetch(game.channelId).catch(() => null);
      if (!channel?.isTextBased?.()) { await interaction.reply({ content: '指定频道不存在或无法发送消息。', ephemeral: true }); return; }
      Object.assign(game, { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, guildId, hostId: interaction.user.id, hostName: interaction.user.tag, status: 'active', createdAt: Date.now(), messageId: '', guessCount: 0, guesserIds: [], hints: (game.hints || []).filter(Boolean).map((hint) => ({ ...hint, sent: false })) });
      saveSettings();
      await notifyBotOwnerOfGuessAnswer(game, interaction.guild, '猜数字已开始');
      const publicMessage = await channel.send({ embeds: [guessNumberEmbed(game)] });
      game.messageId = publicMessage.id;
      saveSettings();
      scheduleGuessNumberHints(game);
      scheduleGuessNumberExpiry(game);
      await interaction.update({ embeds: [guessNumberAdminEmbed(interaction.guild, game)], components: guessNumberAdminComponents(game) });
      return;
    }
  }

  if (interaction.isButton() && interaction.customId.startsWith('role_toggle:')) {
    const roleId = interaction.customId.split(':')[1];
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.managed) {
      const roleConfig = getGuildSettings(interaction.guild.id).rolePanel;
      await pruneDeletedRolePanelEntries(interaction.guild, roleConfig);
      if (interaction.message?.editable) {
        await interaction.message.edit({ embeds: [rolePanelEmbed(interaction.guild, roleConfig)], components: rolePanelPublicComponents(roleConfig) }).catch(() => {});
      }
      await interaction.reply({ content: '这个身份组不存在或无法由机器人管理。', ephemeral: true });
      return;
    }
    const botMember = await fetchBotMember(interaction.guild);
    if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
      await interaction.reply({ content: '机器人无法管理这个身份组，请把 Bot 的身份组拖到它上面。', ephemeral: true });
      return;
    }
    try {
      const member = await interaction.guild.members.fetch(interaction.user.id);
      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(role);
        await interaction.reply({ content: `已移除身份组：${role.name}`, ephemeral: true });
      } else {
        await member.roles.add(role);
        await interaction.reply({ content: `已领取身份组：${role.name}`, ephemeral: true });
      }
    } catch (error) {
      console.error('Could not toggle role:', error);
      await interaction.reply({ content: '身份组操作失败，请检查 Bot 是否拥有管理身份组权限。', ephemeral: true });
    }
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('giveaway_toggle:')) {
    const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
    if (!giveaway || giveaway.status !== 'active') {
      await interaction.reply({ content: '这个抽奖已经结束或不存在。', ephemeral: true });
      return;
    }
    if (Date.now() >= giveaway.endsAt) {
      await finishGiveaway(giveaway.id);
      await interaction.reply({ content: '这个抽奖刚刚结束了。', ephemeral: true });
      return;
    }
    if (giveaway.entries?.includes(interaction.user.id)) {
      await interaction.reply({ content: '你已经参加这个抽奖。确定要退出吗？', components: giveawayLeaveConfirmation(giveaway.id), ephemeral: true });
      return;
    }
    const currentUser = await interaction.user.fetch(true).catch(() => interaction.user);
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) { await interaction.reply({ content: '找不到你的服务器成员资料。', ephemeral: true }); return; }
    const eligibility = await checkGiveawayEligibility(giveaway, interaction, member, currentUser);
    if (!eligibility.ok) { await interaction.reply({ content: eligibility.reason, ephemeral: true }); return; }
    giveaway.entries ||= [];
    giveaway.entries.push(interaction.user.id);
    giveaway.entryWeightByUser ||= {};
    giveaway.entryWeightByUser[interaction.user.id] = eligibility.weight;
    giveaway.entryWeights = Object.values(giveaway.entryWeightByUser).reduce((sum, value) => sum + value, 0);
    saveSettings();
    await interaction.reply({ content: '你已成功参加抽奖，祝你好运！', ephemeral: true });
    if (giveaway.firstEntries && giveaway.entries.length >= giveaway.firstEntries) {
      await finishGiveaway(giveaway.id, false, true);
      return;
    }
    const message = await interaction.channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (message) await message.edit({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) }).catch(console.error);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('giveaway_leave_confirm:')) {
    const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
    if (!giveaway || giveaway.status !== 'active') { await interaction.update({ content: '这个抽奖已经结束或不存在。', components: [] }); return; }
    if (!giveaway.entries?.includes(interaction.user.id)) { await interaction.update({ content: '你目前没有参加这个抽奖。', components: [] }); return; }
    giveaway.entries = giveaway.entries.filter((id) => id !== interaction.user.id);
    if (giveaway.entryWeightByUser) delete giveaway.entryWeightByUser[interaction.user.id];
    giveaway.entryWeights = Object.values(giveaway.entryWeightByUser || {}).reduce((sum, value) => sum + value, 0);
    saveSettings();
    await interaction.update({ content: '你已退出这个抽奖。', components: [] });
    const message = await interaction.channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (message) await message.edit({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) }).catch(console.error);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('giveaway_leave_cancel:')) {
    await interaction.update({ content: '已取消退出抽奖，你仍然保留参加资格。', components: [] });
    return;
  }

  // 兼容旧抽奖面板上的独立“参加抽奖”和“退出抽奖”按钮。
  if (interaction.isButton() && (interaction.customId.startsWith('giveaway_join:') || interaction.customId.startsWith('giveaway_leave:'))) {
    const [action, giveawayId] = interaction.customId.split(':');
    const giveaway = settings.giveaways[giveawayId];
    if (!giveaway || giveaway.status !== 'active') {
      await interaction.reply({ content: '这个抽奖已经结束或不存在。', ephemeral: true });
      return;
    }
    if (Date.now() >= giveaway.endsAt) {
      await finishGiveaway(giveaway.id);
      await interaction.reply({ content: '这个抽奖刚刚结束了。', ephemeral: true });
      return;
    }
    if (action === 'giveaway_join') {
      const currentUser = await interaction.user.fetch(true).catch(() => interaction.user);
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member) { await interaction.reply({ content: '找不到你的服务器成员资料。', ephemeral: true }); return; }
      const eligibility = await checkGiveawayEligibility(giveaway, interaction, member, currentUser);
      if (!eligibility.ok) {
        await interaction.reply({ content: eligibility.reason, ephemeral: true });
        return;
      }
      if (giveaway.entries.includes(interaction.user.id)) {
        await interaction.reply({ content: '你已经参加这个抽奖了。', ephemeral: true });
        return;
      }
      giveaway.entries.push(interaction.user.id);
      giveaway.entryWeightByUser ||= {};
      giveaway.entryWeightByUser[interaction.user.id] = eligibility.weight;
      giveaway.entryWeights = Object.values(giveaway.entryWeightByUser).reduce((sum, value) => sum + value, 0);
      await interaction.reply({ content: '你已成功参加抽奖，祝你好运！', ephemeral: true });
      if (giveaway.firstEntries && giveaway.entries.length >= giveaway.firstEntries) {
        await finishGiveaway(giveaway.id, false, true);
        return;
      }
    } else {
      giveaway.entries = giveaway.entries.filter((id) => id !== interaction.user.id);
      if (giveaway.entryWeightByUser) delete giveaway.entryWeightByUser[interaction.user.id];
      giveaway.entryWeights = Object.values(giveaway.entryWeightByUser || {}).reduce((sum, value) => sum + value, 0);
      await interaction.reply({ content: '你已退出这个抽奖。', ephemeral: true });
    }
    saveSettings();
    const message = await interaction.channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (message) await message.edit({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) }).catch(console.error);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('giveaway_participants:')) {
    const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
    if (!giveaway) { await interaction.reply({ content: '这个抽奖已经不存在。', ephemeral: true }); return; }
    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply({ embeds: [await giveawayParticipantsEmbed(giveaway, interaction.user.id)] });
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('giveaway_claim_button:')) {
    const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
    if (!giveaway || giveaway.status !== 'ended' || !giveaway.winnerIds?.includes(interaction.user.id)) {
      await interaction.reply({ content: '只有本次抽奖的中奖者可以领奖。', ephemeral: true });
      return;
    }
    if (Date.now() >= giveaway.claimDeadline) {
      await interaction.reply({ content: '领奖时间已经结束，请等待管理员处理未领奖名额。', ephemeral: true });
      return;
    }
    if (giveaway.claimedWinnerIds?.includes(interaction.user.id)) {
      await interaction.reply({ content: '你已经完成领奖，不需要重复操作。', ephemeral: true });
      return;
    }
    if (giveaway.claimMessageRequired) {
      giveaway.claimPendingUserIds ||= {};
      giveaway.claimPendingUserIds[interaction.user.id] = true;
      saveSettings();
      await interaction.reply({ content: `请在 <#${giveaway.claimMessageChannelId}> 发送 1 条消息，发送后才会完成领奖。请在领奖期限内完成。`, ephemeral: true });
    } else {
      const completed = await completeGiveawayClaim(giveaway, interaction.user.id);
      await interaction.reply({ content: completed ? '领奖成功！管理员会按设置联系或发放奖品。' : '领奖状态没有变化，请勿重复操作。', ephemeral: true });
    }
    return;
  }

  if (interaction.isButton() && (interaction.customId === 'announce_text' || interaction.customId === 'announce_embed')) {
    if (!(await canManage(interaction))) {
      await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以使用公告代发功能。', ephemeral: true });
      return;
    }
    await interaction.showModal(announceModal(interaction.customId === 'announce_embed' ? 'embed' : 'text'));
    return;
  }

  if (interaction.isButton() && interaction.customId === 'partner_apply') {
    await interaction.showModal(partnerApplyModal());
    return;
  }

  if (interaction.isButton() && interaction.customId === 'sponsor_giveaway_apply') {
    await interaction.showModal(sponsorGiveawayModal());
    return;
  }

  if (interaction.isButton() && /^sponsor_giveaway_(edit|reject|approve):/.test(interaction.customId)) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以审核赞助抽奖。', ephemeral: true }); return; }
    const [action, appId] = interaction.customId.split(':');
    const app = settings.sponsorGiveaways[appId];
    if (!app || app.guildId !== interaction.guild.id || app.status !== 'pending') { await interaction.reply({ content: '这个赞助抽奖申请已经处理过或不存在。', ephemeral: true }); return; }
    if (action === 'sponsor_giveaway_edit') {
      await interaction.showModal(sponsorGiveawayEditModal(app));
      return;
    }
    if (action === 'sponsor_giveaway_reject') {
      await interaction.showModal(new ModalBuilder().setCustomId(`sponsor_giveaway_reject_modal:${appId}`).setTitle('拒绝赞助抽奖').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('拒绝原因（可留空）').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000))));
      return;
    }
    await interaction.deferUpdate();
    try {
      const sponsorConfig = getGuildSettings(interaction.guild.id).sponsorGiveaway;
      if (!sponsorConfig.publishChannelId) throw new Error('管理员尚未设置赞助抽奖发布频道。');
      app.publishChannelId = sponsorConfig.publishChannelId;
      await publishSponsoredGiveaway(interaction, app);
      app.status = 'approved';
      app.approvedAt = Date.now();
      saveSettings();
      await interaction.message.edit({ embeds: [sponsorGiveawayReviewEmbed(app, '已同意并发布')], components: [] }).catch(() => {});
      await client.users.fetch(app.sponsorId).then((user) => user.send('你的赞助抽奖申请已通过，抽奖已经发布。感谢你的赞助！')).catch(() => {});
    } catch (error) {
      console.error('Sponsored giveaway publish failed:', error);
      await interaction.editReply({ content: `赞助抽奖发布失败：${error.message}`, embeds: [sponsorGiveawayReviewEmbed(app, '发布失败')], components: sponsorGiveawayReviewComponents(app.id) });
    }
    return;
  }

  if (interaction.isButton() && /^partner_(reject|post|text|channel|ticket):/.test(interaction.customId)) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以审核合作申请。', ephemeral: true }); return; }
    const [kind, appId] = interaction.customId.split(':');
    const app = settings.partnerApplications[appId];
    if (!app || app.guildId !== interaction.guild.id) { await interaction.reply({ content: '找不到这个合作申请。', ephemeral: true }); return; }
    if (app.status && app.status !== 'pending') { await interaction.reply({ content: `这个申请已经处理过了（${app.status}）。`, ephemeral: true }); return; }
    if (kind === 'partner_reject') {
      await interaction.showModal(new ModalBuilder().setCustomId(`partner_reject_modal:${appId}`).setTitle('拒绝合作申请').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('拒绝原因（可留空）').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000))));
      return;
    }
    await interaction.deferUpdate();
    try {
      const result = await completePartnerAction(interaction, app, kind.replace('partner_', ''));
      if (kind === 'partner_ticket') {
        await interaction.editReply({ embeds: [partnerReviewEmbed(app, '已开启咨询工单，待进一步审核')], components: partnerReviewComponents(app.id) });
      } else {
        await interaction.editReply({ embeds: [partnerReviewEmbed(app, '已通过 · ' + kind.replace('partner_', ''))], components: [] });
      }
      console.log(result);
    } catch (error) {
      console.error('Partner action failed:', error);
      await interaction.editReply({ content: `合作动作失败：${error.message}`, embeds: [partnerReviewEmbed(app, '处理失败')], components: partnerReviewComponents(app.id) });
    }
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('partner_ticket_close:')) {
    const ticket = settings.partnerTickets[interaction.customId.split(':')[1]];
    if (!ticket || ticket.guildId !== interaction.guild.id) { await interaction.reply({ content: '这个工单不存在。', ephemeral: true }); return; }
    const admin = await canManage(interaction);
    if (interaction.user.id !== ticket.representativeId && !admin) { await interaction.reply({ content: '只有合作代表或管理员可以关单。', ephemeral: true }); return; }
    if (ticket.closed) { await interaction.reply({ content: '这个工单已经关闭。', ephemeral: true }); return; }
    await interaction.reply({ content: '确定要关闭这个工单吗？关闭后合作代表将无法看见工单。', components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`partner_ticket_confirm:${ticket.channelId}`).setLabel('确认关单').setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId(`partner_ticket_cancel:${ticket.channelId}`).setLabel('取消').setStyle(ButtonStyle.Secondary))], ephemeral: true });
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('partner_ticket_cancel:')) {
    await interaction.update({ content: '已取消关单。', components: [] });
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith('partner_ticket_confirm:')) {
    const ticket = settings.partnerTickets[interaction.customId.split(':')[1]];
    if (!ticket || ticket.guildId !== interaction.guild.id) { await interaction.update({ content: '这个工单不存在。', components: [] }); return; }
    const admin = await canManage(interaction);
    if (interaction.user.id !== ticket.representativeId && !admin) { await interaction.update({ content: '你没有权限关闭这个工单。', components: [] }); return; }
    const channel = await interaction.guild.channels.fetch(ticket.channelId).catch(() => null);
    if (!channel) { await interaction.update({ content: '工单频道已经不存在。', components: [] }); return; }
    await interaction.update({ content: '正在关闭工单……', components: [] });
    await channel.permissionOverwrites.edit(ticket.representativeId, { ViewChannel: false, SendMessages: false, UseApplicationCommands: false }).catch(console.error);
    ticket.closed = true;
    ticket.closedAt = Date.now();
    saveSettings();
    await channel.send({ content: '工单已关闭。管理员可以选择再次开启或直接删除。', components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`partner_ticket_reopen:${ticket.channelId}`).setLabel('再次开启').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(`partner_ticket_delete:${ticket.channelId}`).setLabel('直接删除').setStyle(ButtonStyle.Danger))] });
    await notifyPartner({ representativeId: ticket.representativeId }, '你的合作工单已经关闭。');
    return;
  }

  if (interaction.isButton() && /^partner_ticket_(reopen|delete):/.test(interaction.customId)) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以管理已关闭工单。', ephemeral: true }); return; }
    const ticket = settings.partnerTickets[interaction.customId.split(':')[1]];
    if (!ticket || ticket.guildId !== interaction.guild.id) { await interaction.reply({ content: '这个工单不存在。', ephemeral: true }); return; }
    const channel = await interaction.guild.channels.fetch(ticket.channelId).catch(() => null);
    if (!channel) { delete settings.partnerTickets[ticket.channelId]; saveSettings(); await interaction.reply({ content: '工单频道已经不存在。', ephemeral: true }); return; }
    if (interaction.customId.startsWith('partner_ticket_delete:')) {
      await interaction.reply({ content: '工单即将删除。', ephemeral: true });
      delete settings.partnerTickets[ticket.channelId];
      saveSettings();
      await channel.delete('管理员删除合作工单').catch(console.error);
      return;
    }
    await interaction.update({ content: '这个关闭工单的管理面板已失效。', components: [] });
    await channel.permissionOverwrites.edit(ticket.representativeId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, UseApplicationCommands: false }).catch(console.error);
    ticket.closed = false;
    saveSettings();
    await channel.send({ content: '工单已再次开启，合作代表可以继续查看和发言。', components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`partner_ticket_close:${ticket.channelId}`).setLabel('关单').setStyle(ButtonStyle.Danger))] });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === 'guess_number_answer_modal') {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以设置猜数字。', ephemeral: true }); return; }
    const game = settings.guessNumberGames[interaction.guild.id] || { guildId: interaction.guild.id, status: 'draft', hints: [] };
    if (game.status === 'active') { await interaction.reply({ content: '当前猜数字正在进行中，请先结束本轮再修改正确数字。', ephemeral: true }); return; }
    const answerText = interaction.fields.getTextInputValue('answer').trim();
    const answer = Number(answerText);
    if (!/^[+-]?\d+$/.test(answerText) || !Number.isSafeInteger(answer)) { await interaction.reply({ content: '正确数字必须是有效整数。', ephemeral: true }); return; }
    game.answer = answer;
    game.guildId = interaction.guild.id;
    game.status = 'draft';
    game.hints ||= [];
    settings.guessNumberGames[interaction.guild.id] = game;
    saveSettings();
    await interaction.reply({ content: '正确数字已保存，只有机器人和管理员面板可见。请设置频道后点击“开始猜数字”。', ephemeral: true });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('guess_number_hint_modal:')) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以设置猜数字提示。', ephemeral: true }); return; }
    const slot = Number(interaction.customId.split(':')[1]);
    const game = settings.guessNumberGames[interaction.guild.id] || { guildId: interaction.guild.id, status: 'draft', hints: [] };
    if (game.status === 'active') { await interaction.reply({ content: '当前猜数字正在进行中，请先结束本轮再修改提示。', ephemeral: true }); return; }
    const text = interaction.fields.getTextInputValue('text').trim();
    const rawTrigger = interaction.fields.getTextInputValue('trigger').trim().toLowerCase();
    const trigger = ({ 秒: 'time', 时间: 'time', time: 'time', 人数: 'people', 成员: 'people', people: 'people', 次数: 'guesses', 猜测: 'guesses', guesses: 'guesses' })[rawTrigger];
    const value = Number(interaction.fields.getTextInputValue('value').trim());
    const maxValue = trigger === 'time' ? 604800 : 100000;
    if (!text || !trigger || !Number.isInteger(value) || value < 1 || value > maxValue) { await interaction.reply({ content: '提示内容、触发方式或数值无效。触发方式请填写 `time`、`people` 或 `guesses`，数值必须是有效正整数。', ephemeral: true }); return; }
    game.guildId = interaction.guild.id;
    game.status = 'draft';
    game.hints ||= [];
    game.hints[slot - 1] = { text, trigger, value, sent: false };
    settings.guessNumberGames[interaction.guild.id] = game;
    saveSettings();
    await interaction.reply({ content: `第 ${slot} 个自定义提示已保存。开始游戏后会按设定条件公开发送。`, ephemeral: true });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === 'partner_apply_modal') {
    const config = getGuildSettings(interaction.guild.id).partnership;
    const reviewChannel = config.reviewChannelId && await interaction.guild.channels.fetch(config.reviewChannelId).catch(() => null);
    if (!reviewChannel?.isTextBased?.()) { await interaction.reply({ content: '管理员还没有设置合作审核频道，暂时无法提交申请。', ephemeral: true }); return; }
    await interaction.deferReply({ ephemeral: true });
    const app = {
      id: partnerId(), guildId: interaction.guild.id, representativeId: interaction.user.id,
      serverName: interaction.fields.getTextInputValue('server_name').trim(),
      serverMemberCount: interaction.fields.getTextInputValue('server_member_count').trim(),
      promotion: interaction.fields.getTextInputValue('promotion').trim(), status: 'pending', createdAt: Date.now(), reviewMessageId: '',
    };
    settings.partnerApplications[app.id] = app;
    const message = await reviewChannel.send({ embeds: [partnerReviewEmbed(app)], components: partnerReviewComponents(app.id) }).catch((error) => { console.error('Could not send partner review:', error); return null; });
    if (!message) { delete settings.partnerApplications[app.id]; await interaction.editReply({ content: '合作申请发送失败，请通知管理员检查审核频道权限。' }); return; }
    app.reviewMessageId = message.id;
    saveSettings();
    await interaction.editReply({ content: '合作资料已提交，等待管理员审核。审核结果会私讯通知你。' });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === 'sponsor_giveaway_modal') {
    const sponsorConfig = getGuildSettings(interaction.guild.id).sponsorGiveaway;
    const reviewChannel = sponsorConfig.reviewChannelId && await interaction.guild.channels.fetch(sponsorConfig.reviewChannelId).catch(() => null);
    if (!reviewChannel?.isTextBased?.()) { await interaction.reply({ content: '管理员还没有设置赞助抽奖审核频道，暂时无法提交申请。', ephemeral: true }); return; }
    const prize = interaction.fields.getTextInputValue('prize').trim();
    const durationText = interaction.fields.getTextInputValue('duration').trim();
    const duration = parseDuration(durationText, 365);
    const winnerCount = Number(interaction.fields.getTextInputValue('winner_count'));
    const description = interaction.fields.getTextInputValue('description').trim();
    const conditions = interaction.fields.getTextInputValue('conditions').trim();
    if (!prize || !duration || duration < 10_000 || !Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) {
      await interaction.reply({ content: '赞助抽奖资料无效：时长至少 10 秒，获奖人数必须是 1 至 100 的整数。', ephemeral: true });
      return;
    }
    const parsed = parseSponsorConditions(conditions);
    const appId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const app = {
      id: appId, guildId: interaction.guild.id, publishChannelId: interaction.channel.id,
      sponsorId: interaction.user.id, sponsorTag: interaction.user.tag, prize, duration, durationText,
      winnerCount, description, conditions, ...parsed, status: 'pending', createdAt: Date.now(), reviewMessageId: '',
    };
    settings.sponsorGiveaways[appId] = app;
    const reviewMessage = await reviewChannel.send({ embeds: [sponsorGiveawayReviewEmbed(app)], components: sponsorGiveawayReviewComponents(appId) }).catch((error) => { console.error('Could not send sponsored giveaway review:', error); return null; });
    if (!reviewMessage) { delete settings.sponsorGiveaways[appId]; await interaction.reply({ content: '赞助抽奖申请发送失败，请通知管理员检查审核频道权限。', ephemeral: true }); return; }
    app.reviewMessageId = reviewMessage.id;
    saveSettings();
    await interaction.reply({ content: '赞助抽奖申请已提交，等待管理员审核。审核结果会私讯通知你。', ephemeral: true });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('sponsor_giveaway_reject_modal:')) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以拒绝赞助抽奖。', ephemeral: true }); return; }
    const appId = interaction.customId.split(':')[1];
    const app = settings.sponsorGiveaways[appId];
    if (!app || app.status !== 'pending') { await interaction.reply({ content: '这个赞助抽奖申请已经处理过了。', ephemeral: true }); return; }
    const reason = interaction.fields.getTextInputValue('reason').trim();
    app.status = 'rejected'; app.rejectionReason = reason; app.rejectedAt = Date.now();
    saveSettings();
    const reviewMessage = await interaction.channel.messages.fetch(app.reviewMessageId).catch(() => null);
    if (reviewMessage) await reviewMessage.edit({ embeds: [sponsorGiveawayReviewEmbed(app, '已拒绝')], components: [] }).catch(() => {});
    await client.users.fetch(app.sponsorId).then((user) => user.send(`你的赞助抽奖申请未通过。${reason ? `\n原因：${reason}` : ''}`)).catch(() => {});
    await interaction.reply({ content: '已拒绝赞助抽奖申请，并私讯通知赞助者。', ephemeral: true });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('sponsor_giveaway_edit_modal:')) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以修改赞助抽奖。', ephemeral: true }); return; }
    const appId = interaction.customId.split(':')[1];
    const app = settings.sponsorGiveaways[appId];
    if (!app || app.status !== 'pending') { await interaction.reply({ content: '这个赞助抽奖申请已经处理过了。', ephemeral: true }); return; }
    const durationText = interaction.fields.getTextInputValue('duration').trim();
    const duration = parseDuration(durationText, 365);
    const winnerCount = Number(interaction.fields.getTextInputValue('winner_count'));
    if (!duration || duration < 10_000 || !Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) {
      await interaction.reply({ content: '修改失败：时长至少 10 秒，获奖人数必须是 1 至 100 的整数。', ephemeral: true }); return;
    }
    app.prize = interaction.fields.getTextInputValue('prize').trim();
    app.durationText = durationText;
    app.duration = duration;
    app.winnerCount = winnerCount;
    app.description = interaction.fields.getTextInputValue('description').trim();
    app.conditions = interaction.fields.getTextInputValue('conditions').trim();
    Object.assign(app, parseSponsorConditions(app.conditions));
    saveSettings();
    const reviewMessage = await interaction.channel.messages.fetch(app.reviewMessageId).catch(() => null);
    if (reviewMessage) await reviewMessage.edit({ embeds: [sponsorGiveawayReviewEmbed(app)], components: sponsorGiveawayReviewComponents(app.id) }).catch(() => {});
    await interaction.reply({ content: '赞助抽奖内容已修改，管理员可以继续审核。', ephemeral: true });
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('partner_reject_modal:')) {
    if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以拒绝合作申请。', ephemeral: true }); return; }
    const app = settings.partnerApplications[interaction.customId.split(':')[1]];
    if (!app || app.status !== 'pending') { await interaction.reply({ content: '这个合作申请已经处理过了。', ephemeral: true }); return; }
    const reason = interaction.fields.getTextInputValue('reason').trim();
    app.status = 'rejected';
    app.rejectionReason = reason;
    app.rejectedAt = Date.now();
    saveSettings();
    const reviewChannel = await interaction.guild.channels.fetch(getGuildSettings(interaction.guild.id).partnership.reviewChannelId).catch(() => null);
    const reviewMessage = reviewChannel?.isTextBased() ? await reviewChannel.messages.fetch(app.reviewMessageId).catch(() => null) : null;
    if (reviewMessage) await reviewMessage.edit({ embeds: [partnerReviewEmbed(app, '已拒绝')], components: [] }).catch(() => {});
    await notifyPartner(app, `你的合作申请未通过。${reason ? `\n原因：${reason}` : ''}`);
    await interaction.reply({ content: '已拒绝合作申请，并私讯通知合作代表。', ephemeral: true });
    return;
  }

  const isPublicRoleInteraction = (interaction.isButton() && interaction.customId.startsWith('role_toggle:'))
    || (interaction.isStringSelectMenu() && interaction.customId === 'role_select');
  if (!(await canManage(interaction)) && !isPublicRoleInteraction) {
    await interaction.reply({ content: '只有授权用户可以操作这个设置面板。', ephemeral: true }).catch(() => {});
    return;
  }

  const config = getGuildSettings(interaction.guild.id);

  if (interaction.isButton()) {
    if (interaction.customId === 'autorole_clear') {
      if (!(await canManage(interaction))) { await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置自动身份组。', ephemeral: true }); return; }
      config.autoRoleIds = [];
      config.autoHumanRoleIds = [];
      config.autoBotRoleIds = [];
      config.autoRoleId = '';
      saveSettings();
      logBotUsage(interaction.guild, interaction.user, 'autorole：关闭全部自动身份组', interaction.channel, '面板', '真人成员和机器人自动身份组均已清除').catch((error) => console.error('Autorole usage log error:', error));
      await interaction.update({ content: '已关闭自动身份组。之后加入的新成员不会自动获得身份组。', components: [] });
      return;
    }
    if (interaction.customId.startsWith('giveaway_tag_toggle:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft || draft.guildId !== interaction.guild.id || draft.hostId !== interaction.user.id) {
        await interaction.reply({ content: '这个抽奖设置已过期，请重新执行 `/giveaway`。', ephemeral: true });
        return;
      }
      draft.requireServerTag = !draft.requireServerTag;
      await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) });
    } else if (interaction.customId.startsWith('giveaway_tag:')) {
      const [, tagValue, draftId] = interaction.customId.split(':');
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft || draft.guildId !== interaction.guild.id || draft.hostId !== interaction.user.id) {
        await interaction.reply({ content: '这个抽奖设置已过期，请重新执行 `/giveaway`。', ephemeral: true });
        return;
      }
      draft.id = draftId;
      draft.requireServerTag = tagValue === 'true';
      draft.requiredRoleIds ||= [];
      draft.bypassRoleIds ||= [];
      draft.blacklistedRoleIds ||= [];
      draft.extraEntries ||= [];
      await interaction.update({ content: '服务器 Tag 条件已保存。请继续设置第二阶段条件，或直接点击“发布抽奖”。', embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draftId) });
    } else if (/^giveaway_(required_roles|bypass_roles|blacklist_roles):/.test(interaction.customId)) {
      const [kind, draftId] = interaction.customId.split(':');
      const menu = new RoleSelectMenuBuilder().setCustomId(`${kind}_select:${draftId}`).setPlaceholder('选择身份组（可多选）').setMinValues(1).setMaxValues(10);
      await interaction.reply({ content: '请选择身份组；这个提示仅你可见。', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId.startsWith('giveaway_numeric:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayNumericModal(draft));
    } else if (interaction.customId.startsWith('giveaway_extra_entries:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayExtraEntriesModal(draft));
    } else if (interaction.customId.startsWith('giveaway_first_entries:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(new ModalBuilder().setCustomId(`giveaway_first_entries_modal:${draftId}`).setTitle('设置前 N 位获奖').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('count').setLabel('前几位参加者直接获奖').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(draft.firstEntries || 0)).setPlaceholder('填写 0 表示关闭'))));
    } else if (interaction.customId.startsWith('giveaway_repeat:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayRepeatModal(draft));
    } else if (interaction.customId.startsWith('giveaway_claim:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayClaimModal(draft));
    } else if (interaction.customId.startsWith('giveaway_winner_role:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      await interaction.reply({ content: '请选择获奖后自动发放的身份组；此提示仅你可见。', components: [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(`giveaway_winner_role_select:${draftId}`).setPlaceholder('选择获奖身份组').setMinValues(1).setMaxValues(1))], ephemeral: true });
    } else if (interaction.customId.startsWith('giveaway_winner_thread:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.winnerThread = !draft.winnerThread;
      await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) });
    } else if (interaction.customId.startsWith('giveaway_template_save:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayTemplateModal(draft));
    } else if (interaction.customId.startsWith('giveaway_template_save_conditions:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.id = draftId;
      await interaction.showModal(giveawayTemplateModal(draft, 'conditions'));
    } else if (interaction.customId.startsWith('giveaway_template_load:')) {
      const draftId = interaction.customId.split(':')[1];
      const select = templateSelect(interaction.guild.id, draftId);
      if (!select) await interaction.reply({ content: '这个服务器还没有保存的抽奖模板。', ephemeral: true });
      else await interaction.reply({ content: '请选择要载入的模板；此提示仅你可见。', components: [select], ephemeral: true });
    } else if (interaction.customId === 'sponsor_giveaway_settings') {
      await interaction.reply({ embeds: [sponsorGiveawayAdminEmbed(interaction.guild, config)], components: sponsorGiveawayAdminComponents(), ephemeral: true });
    } else if (interaction.customId === 'sponsor_giveaway_review_channel') {
      const menu = new ChannelSelectMenuBuilder().setCustomId('sponsor_giveaway_review_channel_select').setPlaceholder('选择赞助抽奖审核频道').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
      await interaction.reply({ content: '请选择赞助抽奖申请要发送到的审核频道：', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'sponsor_giveaway_publish_channel') {
      const menu = new ChannelSelectMenuBuilder().setCustomId('sponsor_giveaway_publish_channel_select').setPlaceholder('选择赞助抽奖发布频道').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
      await interaction.reply({ content: '请选择管理员同意后，赞助抽奖要发布到的指定频道：', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'sponsor_giveaway_publish') {
      await interaction.deferReply({ ephemeral: true });
      const message = await interaction.channel.send({ embeds: [new EmbedBuilder().setColor(0x57f287).setTitle('赞助抽奖申请').setDescription('想赞助一个抽奖吗？点击下方按钮填写奖品、时间和参加条件，提交后由管理员审核。')], components: sponsorGiveawayPublicComponents() });
      await interaction.editReply({ content: `赞助抽奖申请面板已发布：[点击查看](https://discord.com/channels/${interaction.guild.id}/${message.channel.id}/${message.id})` });
    } else if (interaction.customId === 'sponsor_giveaway_refresh') {
      await interaction.update({ embeds: [sponsorGiveawayAdminEmbed(interaction.guild, config)], components: sponsorGiveawayAdminComponents() });
    } else if (interaction.customId.startsWith('giveaway_stats:')) {
      await interaction.reply({ embeds: [giveawayStatsEmbed(interaction.guild, Object.values(settings.giveaways))], ephemeral: true });
    } else if (interaction.customId.startsWith('giveaway_publish:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      const giveaway = { id: draftId, ...draft, messageId: '', entries: [], entryWeights: 0, entryWeightByUser: {}, winnerIds: [], createdAt: Date.now(), endsAt: Date.now() + draft.duration, status: 'active' };
      const message = await interaction.channel.send({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) });
      giveaway.messageId = message.id;
      settings.giveaways[giveaway.id] = giveaway;
      pendingGiveawayDrafts.delete(draftId);
      saveSettings();
      scheduleGiveaway(giveaway);
      await interaction.update({ content: `抽奖已发布到当前频道，抽奖 ID：\`${giveaway.id}\``, embeds: [], components: [] });
    } else if (interaction.customId.startsWith('giveaway_advanced_refresh:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true });
      else await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) });
    } else if (interaction.customId === 'giveaway_create') {
      await interaction.showModal(giveawayModal());
    } else if (interaction.customId === 'giveaway_refresh') {
      const active = Object.values(settings.giveaways);
      await interaction.update({ embeds: [giveawayPanelEmbed(interaction.guild, active)], components: giveawayPanelButtons(active, interaction.guild.id) });
    } else if (interaction.customId.startsWith('giveaway_end:')) {
      const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
      if (!giveaway || giveaway.status !== 'active') await interaction.reply({ content: '这个抽奖已经结束或不存在。', ephemeral: true });
      else {
        await interaction.deferUpdate();
        await finishGiveaway(giveaway.id);
        await interaction.editReply({ embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) }).catch(() => {});
      }
    } else if (interaction.customId.startsWith('giveaway_reroll:')) {
      const giveaway = settings.giveaways[interaction.customId.split(':')[1]];
      if (!giveaway || giveaway.status !== 'ended') await interaction.reply({ content: '只有已经结束的抽奖才能重抽。', ephemeral: true });
      else if (Date.now() - (giveaway.endedAt || giveaway.endsAt) > REROLL_WINDOW_MS) await interaction.reply({ content: '这个抽奖结束已超过 7 天，重抽功能已自动关闭。', ephemeral: true });
      else {
        await interaction.deferUpdate();
        const result = await finishGiveaway(giveaway.id, true);
        await interaction.editReply({ content: result ? '重抽已完成。' : '重抽失败：没有可替换的参加者。请先确认有其他成员参加，或增加参加者后再重抽。', embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) }).catch(() => {});
      }
    } else if (interaction.customId.startsWith('giveaway_clear:')) {
      const giveawayId = interaction.customId.split(':')[1];
      const giveaway = settings.giveaways[giveawayId];
      if (!giveaway) await interaction.reply({ content: '这个抽奖记录不存在。', ephemeral: true });
      else {
        await interaction.deferUpdate();
        await deleteGiveawayMessages(giveaway);
        if (giveawayTimers.has(giveawayId)) clearTimeout(giveawayTimers.get(giveawayId));
        if (giveawayClaimTimers.has(giveawayId)) clearTimeout(giveawayClaimTimers.get(giveawayId));
        delete settings.giveaways[giveawayId];
        saveSettings();
        await interaction.editReply({ embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) });
      }
    } else if (interaction.customId === 'serverstats_names_setup' || interaction.customId === 'serverstats_setup') {
      const menu = new StringSelectMenuBuilder()
        .setCustomId('serverstats_names_menu')
        .setPlaceholder('选择要设置的频道名称类别')
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
          { label: '基础统计名称', value: 'basic', description: '总人数、真人、在线、机器人' },
          { label: '扩展统计名称', value: 'more', description: '身份组、频道、加成、加成人数' },
          { label: '新增统计名称', value: 'extra', description: '下线人数、加成等级' },
        );
      await interaction.reply({ content: '请选择要设置的统计频道名称类别：', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'serverstats_update') {
      config.serverStats.enabled = true;
      await interaction.deferUpdate();
      await updateServerStats(interaction.guild);
      await interaction.editReply({ embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) });
    } else if (['serverstats_total', 'serverstats_humans', 'serverstats_online', 'serverstats_bots'].includes(interaction.customId)) {
      const key = {
        serverstats_total: 'showTotal',
        serverstats_humans: 'showHumans',
        serverstats_online: 'showOnline',
        serverstats_bots: 'showBots',
      }[interaction.customId];
      config.serverStats[key] = !config.serverStats[key];
      config.serverStats.enabled = true;
      await interaction.deferUpdate();
      await updateServerStats(interaction.guild);
      await interaction.editReply({ embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) });
    } else if (interaction.customId === 'serverstats_toggle') {
      config.serverStats.enabled = !config.serverStats.enabled;
      saveSettings();
      if (config.serverStats.enabled) {
        await interaction.deferUpdate();
        try {
          await updateServerStats(interaction.guild);
          await interaction.editReply({ embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) });
        } catch (error) {
          console.error('Could not enable server stats:', error);
          config.serverStats.enabled = false;
          saveSettings();
          await interaction.editReply({ content: '统计开启失败，请检查 Bot 是否拥有管理频道、管理身份组和查看成员的权限。', embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) }).catch(() => {});
        }
      } else {
        if (serverStatsTimers.has(interaction.guild.id)) clearTimeout(serverStatsTimers.get(interaction.guild.id));
        serverStatsTimers.delete(interaction.guild.id);
        await interaction.update({ embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) });
      }
    } else if (interaction.customId.startsWith('partner_')) {
      const channelTypes = {
        partner_review_channel: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        partner_forum_channel: [ChannelType.GuildForum],
        partner_text_channel: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        partner_category: [ChannelType.GuildCategory],
        partner_ticket_category: [ChannelType.GuildCategory],
      }[interaction.customId];
      if (interaction.customId === 'partner_refresh') {
        await interaction.update({ embeds: [partnerAdminEmbed(interaction.guild, config)], components: partnerAdminComponents() });
      } else if (interaction.customId === 'partner_publish') {
        await interaction.deferReply({ ephemeral: true });
        const message = await interaction.channel.send({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('服务器合作').setDescription('如果你想与本服务器进行合作，请点击下方“申请合作”按钮填写资料。')], components: partnerPublicComponents() });
        await interaction.editReply({ content: `合作公开面板已发布：[点击查看](https://discord.com/channels/${interaction.guild.id}/${message.channel.id}/${message.id})` });
      } else if (channelTypes) {
        const menu = new ChannelSelectMenuBuilder().setCustomId(`${interaction.customId}_select`).setPlaceholder('选择目标频道或类别').setMinValues(1).setMaxValues(1).setChannelTypes(...channelTypes);
        await interaction.reply({ content: '请选择合作系统目标；这个提示仅你可见。', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
      }
    } else if (interaction.customId === 'moderation_log_channel') {
      const menu = new ChannelSelectMenuBuilder()
        .setCustomId('moderation_log_channel_select')
        .setPlaceholder('选择惩罚日志频道')
        .setChannelTypes(ChannelType.GuildText)
        .setMinValues(1)
        .setMaxValues(1);
      await interaction.reply({ content: '请选择查看 warn、mute、unmute、kick、ban、unban 记录的频道：', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'moderation_prefix') {
      await interaction.showModal(textModal('moderation_prefix_modal', '设置 Prefix 指令符号', '符号（1至3个字符）', config.moderationPrefix));
    } else if (interaction.customId === 'moderation_refresh') {
      await interaction.update({ embeds: [moderationPanelEmbed(interaction.guild, config)], components: moderationPanelComponents() });
    } else if (interaction.customId === 'role_title') {
      await interaction.showModal(textModal('role_title_modal', '设置身份组面板标题', '面板标题', config.rolePanel.title));
    } else if (interaction.customId === 'role_description') {
      await interaction.showModal(textModal('role_description_modal', '设置身份组面板文字', '面板文字', config.rolePanel.description, true));
    } else if (interaction.customId === 'role_add') {
      const menu = new RoleSelectMenuBuilder()
        .setCustomId('role_add_select')
        .setPlaceholder('选择要加入面板的身份组')
        .setMinValues(1)
        .setMaxValues(1);
      await interaction.reply({ content: '请选择身份组，下一步再输入按钮文字：', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'role_remove') {
      await pruneDeletedRolePanelEntries(interaction.guild, config.rolePanel);
      const menu = new RoleSelectMenuBuilder()
        .setCustomId('role_remove_select')
        .setPlaceholder('选择要从面板移除的身份组')
        .setMinValues(1)
        .setMaxValues(25);
      await interaction.reply({ content: '请选择要移除的身份组，可多选；不会删除服务器身份组。', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'role_mode') {
      await pruneDeletedRolePanelEntries(interaction.guild, config.rolePanel);
      config.rolePanel.mode = config.rolePanel.mode === 'select' ? 'buttons' : 'select';
      saveSettings();
      await interaction.update({ embeds: [rolePanelEmbed(interaction.guild, config.rolePanel)], components: roleConfigComponents(config.rolePanel) });
    } else if (interaction.customId === 'role_refresh') {
      await pruneDeletedRolePanelEntries(interaction.guild, config.rolePanel);
      await interaction.update({ embeds: [rolePanelEmbed(interaction.guild, config.rolePanel)], components: roleConfigComponents(config.rolePanel) });
    } else if (interaction.customId === 'role_publish') {
      await pruneDeletedRolePanelEntries(interaction.guild, config.rolePanel);
      const message = await interaction.channel.send({ embeds: [rolePanelEmbed(interaction.guild, config.rolePanel)], components: rolePanelPublicComponents(config.rolePanel) });
      await interaction.reply({ content: `身份组面板已发布：[点击查看](https://discord.com/channels/${interaction.guild.id}/${message.channel.id}/${message.id})`, ephemeral: true });
    } else if (interaction.customId === 'welcome_channel' || interaction.customId === 'leave_channel') {
      const type = interaction.customId === 'welcome_channel' ? 'welcome' : 'leave';
      const menu = new ChannelSelectMenuBuilder()
        .setCustomId(`${type}_channel_select`)
        .setPlaceholder(`选择${type === 'welcome' ? '欢迎' : '离开'}频道`)
        .setChannelTypes(ChannelType.GuildText)
        .setMinValues(1)
        .setMaxValues(1);
      await interaction.reply({ content: `请选择${type === 'welcome' ? '欢迎' : '离开'}消息要发送的文字频道：`, components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (interaction.customId === 'welcome_message') {
      await interaction.showModal(textModal('welcome_message_modal', '设置欢迎内容', '欢迎内容', config.welcomeMessage, true));
    } else if (interaction.customId === 'leave_message') {
      await interaction.showModal(textModal('leave_message_modal', '设置离开内容', '离开内容', config.leaveMessage, true));
    } else if (interaction.customId === 'welcome_image') {
      await interaction.showModal(textModal('welcome_image_modal', '设置欢迎图片', '图片 URL（留空可清除）', config.welcomeImage));
    } else if (interaction.customId === 'leave_image') {
      await interaction.showModal(textModal('leave_image_modal', '设置离开图片', '图片 URL（留空可清除）', config.leaveImage));
    } else if (interaction.customId === 'dm_message') {
      await interaction.showModal(textModal('dm_message_modal', '设置私讯欢迎内容', '私讯内容', config.dmWelcomeMessage, true));
    } else if (interaction.customId === 'dm_welcome') {
      config.dmWelcome = !config.dmWelcome;
      saveSettings();
      await interaction.update({ embeds: [panelEmbed(interaction.guild, config)], components: panelComponents(config) });
    } else if (interaction.customId === 'welcome_refresh') {
      await interaction.update({ embeds: [panelEmbed(interaction.guild, config)], components: panelComponents(config) });
    }
    return;
  }

  if (interaction.isChannelSelectMenu()) {
    if (interaction.customId === 'guess_number_channel_select') {
      if (!(await canManage(interaction))) { await interaction.reply({ content: '只有管理员可以设置猜数字频道。', ephemeral: true }); return; }
      const game = settings.guessNumberGames[interaction.guild.id] || { guildId: interaction.guild.id, status: 'draft', hints: [] };
      if (game.status === 'active') { await interaction.update({ content: '当前猜数字正在进行中，请先结束本轮再更换专用频道。', components: [] }); return; }
      game.guildId = interaction.guild.id;
      game.channelId = interaction.values[0];
      settings.guessNumberGames[interaction.guild.id] = game;
      saveSettings();
      await interaction.update({ content: `猜数字专用频道已设置为 <#${interaction.values[0]}>。请回到猜数字管理面板并点击刷新。`, components: [] });
      return;
    }
    if (interaction.customId === 'sponsor_giveaway_review_channel_select') {
      config.sponsorGiveaway.reviewChannelId = interaction.values[0];
      saveSettings();
      await interaction.update({ content: `赞助抽奖审核频道已设置为 <#${interaction.values[0]}>。请回到抽奖管理面板并点击刷新。`, components: [] });
      return;
    }
    if (interaction.customId === 'sponsor_giveaway_publish_channel_select') {
      config.sponsorGiveaway.publishChannelId = interaction.values[0];
      saveSettings();
      await interaction.update({ content: `赞助抽奖发布频道已设置为 <#${interaction.values[0]}>。管理员同意后会发送到这个频道。`, components: [] });
      return;
    }
    if (interaction.customId.startsWith('partner_')) {
      const key = {
        partner_review_channel_select: 'reviewChannelId',
        partner_forum_channel_select: 'forumChannelId',
        partner_text_channel_select: 'textChannelId',
        partner_category_select: 'partnerCategoryId',
        partner_ticket_category_select: 'ticketCategoryId',
      }[interaction.customId];
      if (key) {
        config.partnership[key] = interaction.values[0];
        saveSettings();
        await interaction.update({ content: '合作系统目标已保存，请回到原来的私密面板并点击“刷新”。', components: [] });
        return;
      }
    }
    if (interaction.customId === 'moderation_log_channel_select') {
      config.moderationLogChannelId = interaction.values[0];
      saveSettings();
      await interaction.update({ content: `惩罚日志频道已设置为 <#${interaction.values[0]}>。请回到原来的私密面板并点击“刷新”。`, components: [] });
      return;
    }
    if (interaction.customId === 'welcome_channel_select') config.welcomeChannelId = interaction.values[0];
    if (interaction.customId === 'leave_channel_select') config.leaveChannelId = interaction.values[0];
    saveSettings();
    await interaction.update({ content: `已设置为 <#${interaction.values[0]}>。请回到原来的私密面板并点击“刷新面板”。`, components: [] });
    return;
  }

  if (interaction.isRoleSelectMenu()) {
    if (['autorole_human_select', 'autorole_bot_select'].includes(interaction.customId)) {
      if (!(await canManage(interaction))) { await interaction.reply({ content: '只有拥有“管理服务器”权限的管理员可以设置自动身份组。', ephemeral: true }); return; }
      const botMember = await fetchBotMember(interaction.guild);
      if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) { await interaction.reply({ content: 'Bot 没有管理身份组权限。', ephemeral: true }); return; }
      const roles = [];
      for (const roleId of interaction.values) {
        const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.managed || role.position >= botMember.roles.highest.position) continue;
        roles.push(role);
      }
      if (!roles.length) { await interaction.reply({ content: '选择的身份组不存在或无法由机器人管理，请重新选择。', ephemeral: true }); return; }
      const config = getGuildSettings(interaction.guild.id);
      const selectedIds = roles.map((item) => item.id);
      if (interaction.customId === 'autorole_bot_select') config.autoBotRoleIds = selectedIds;
      else config.autoHumanRoleIds = selectedIds;
      config.autoRoleIds = [...new Set([...config.autoHumanRoleIds, ...config.autoBotRoleIds])];
      config.autoRoleId = config.autoRoleIds[0] || '';
      saveSettings();
      const category = interaction.customId === 'autorole_bot_select' ? '机器人' : '真人成员';
      logBotUsage(interaction.guild, interaction.user, `autorole：设置${category}自动身份组`, interaction.channel, '面板', `${roles.length} 个身份组：${roles.map((item) => `${item}（ID：${item.id}）`).join('、')}`).catch((error) => console.error('Autorole usage log error:', error));
      await interaction.update({ content: `已保存 ${roles.length} 个${category}自动身份组：${roles.join('、')}。`, components: [] });
      return;
    }
    if (interaction.customId.startsWith('giveaway_winner_role_select:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft || draft.hostId !== interaction.user.id) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      const role = await interaction.guild.roles.fetch(interaction.values[0]).catch(() => null);
      if (!role || role.managed || role.position >= interaction.guild.members.me.roles.highest.position) { await interaction.update({ content: '这个身份组无法由 Bot 发放，请选择 Bot 身份组以下的普通身份组。', components: [] }); return; }
      draft.winnerRoleId = role.id;
      await interaction.update({ content: `获奖身份组已设置为 ${role}。请回到抽奖进阶面板并点击“刷新条件”。`, components: [] });
      return;
    }
    if (/^giveaway_(required_roles|bypass_roles|blacklist_roles)_select:/.test(interaction.customId)) {
      const [kind, draftId] = interaction.customId.split(':');
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft || draft.hostId !== interaction.user.id) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      const key = kind === 'giveaway_required_roles_select' ? 'requiredRoleIds' : kind === 'giveaway_bypass_roles_select' ? 'bypassRoleIds' : 'blacklistedRoleIds';
      draft[key] = [...new Set(interaction.values)];
      await interaction.update({ content: '身份组条件已保存，请回到抽奖进阶条件面板继续设置。', components: [] });
      return;
    }
    if (interaction.customId === 'role_remove_select') {
      const before = config.rolePanel.roles.length;
      config.rolePanel.roles = config.rolePanel.roles.filter((item) => !interaction.values.includes(item.roleId));
      saveSettings();
      await interaction.update({ content: before === config.rolePanel.roles.length ? '这些身份组目前没有加入身份组面板。' : `已从面板移除 ${before - config.rolePanel.roles.length} 个身份组。请回到原来的私密面板并点击“刷新”。`, components: [] });
      return;
    }
    if (interaction.customId !== 'role_add_select') return;
    const roleId = interaction.values[0];
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    const botMember = await fetchBotMember(interaction.guild);
    if (!role || role.managed || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
      await interaction.reply({ content: '这个身份组不存在或无法由机器人管理。', ephemeral: true });
      return;
    }
    await interaction.showModal(textModal(`role_label_modal:${roleId}`, '设置身份组按钮文字', '按钮名称（留空使用身份组名称）', role.name, false));
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('giveaway_category_')) {
    const [category, draftId] = interaction.customId.split(':');
    const draft = pendingGiveawayDrafts.get(draftId);
    if (!draft || draft.guildId !== interaction.guild.id || draft.hostId !== interaction.user.id) {
      await interaction.reply({ content: '这个抽奖设置已过期，请重新执行 `/giveaway`。', ephemeral: true });
      return;
    }
    const value = interaction.values[0];
    draft.id = draftId;
    if (category === 'giveaway_category_roles') {
      const kind = value === 'required_roles' ? 'giveaway_required_roles' : value === 'bypass_roles' ? 'giveaway_bypass_roles' : 'giveaway_blacklist_roles';
      const menu = new RoleSelectMenuBuilder().setCustomId(`${kind}_select:${draftId}`).setPlaceholder('选择身份组（可多选）').setMinValues(1).setMaxValues(10);
      await interaction.reply({ content: '请选择身份组；这个提示仅你可见。', components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    } else if (category === 'giveaway_category_entry') {
      if (value === 'numeric') await interaction.showModal(giveawayNumericModal(draft));
      else if (value === 'extra_entries') await interaction.showModal(giveawayExtraEntriesModal(draft));
      else if (value === 'first_entries') await interaction.showModal(new ModalBuilder().setCustomId(`giveaway_first_entries_modal:${draftId}`).setTitle('设置前 N 位获奖').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('count').setLabel('前几位参加者直接获奖').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(draft.firstEntries || 0)).setPlaceholder('填写 0 表示关闭'))));
      else if (value === 'server_tag') { draft.requireServerTag = !draft.requireServerTag; await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) }); }
    } else if (category === 'giveaway_category_after') {
      if (value === 'claim') await interaction.showModal(giveawayClaimModal(draft));
      else if (value === 'repeat') await interaction.showModal(giveawayRepeatModal(draft));
      else if (value === 'winner_role') await interaction.reply({ content: '请选择获奖后自动发放的身份组；此提示仅你可见。', components: [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(`giveaway_winner_role_select:${draftId}`).setPlaceholder('选择获奖身份组').setMinValues(1).setMaxValues(1))], ephemeral: true });
      else if (value === 'winner_thread') { draft.winnerThread = !draft.winnerThread; await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) }); }
    } else if (category === 'giveaway_category_tools') {
      if (value === 'save_template') await interaction.showModal(giveawayTemplateModal(draft));
      else if (value === 'save_conditions') await interaction.showModal(giveawayTemplateModal(draft, 'conditions'));
      else if (value === 'load_template') {
        const select = templateSelect(interaction.guild.id, draftId);
        if (!select) await interaction.reply({ content: '这个服务器还没有保存的抽奖模板。', ephemeral: true });
        else await interaction.reply({ content: '请选择要载入的模板；此提示仅你可见。', components: [select], ephemeral: true });
      } else if (value === 'stats') await interaction.reply({ embeds: [giveawayStatsEmbed(interaction.guild, Object.values(settings.giveaways))], ephemeral: true });
    } else if (category === 'giveaway_category_actions') {
      if (value === 'refresh') await interaction.update({ embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft) });
      else if (value === 'publish') {
        const giveaway = { id: draftId, ...draft, messageId: '', entries: [], entryWeights: 0, entryWeightByUser: {}, winnerIds: [], createdAt: Date.now(), endsAt: Date.now() + draft.duration, status: 'active' };
        const message = await interaction.channel.send({ embeds: [giveawayEmbed(giveaway)], components: giveawayButtons(giveaway) });
        giveaway.messageId = message.id;
        settings.giveaways[giveaway.id] = giveaway;
        pendingGiveawayDrafts.delete(draftId);
        saveSettings();
        scheduleGiveaway(giveaway);
        await interaction.update({ content: `抽奖已发布到当前频道，抽奖 ID：\`${giveaway.id}\``, embeds: [], components: [] });
      }
    }
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'giveaway_admin_action_select') {
    const [action, giveawayId] = interaction.values[0].split(':');
    const giveaway = settings.giveaways[giveawayId];
    if (action === 'end') {
      if (!giveaway || giveaway.status !== 'active') { await interaction.reply({ content: '这个抽奖已经结束或不存在。', ephemeral: true }); return; }
      await interaction.deferUpdate();
      await finishGiveaway(giveaway.id);
    } else if (action === 'reroll') {
      if (!giveaway || giveaway.status !== 'ended') { await interaction.reply({ content: '只有已经结束的抽奖才能重抽。', ephemeral: true }); return; }
      if (Date.now() - (giveaway.endedAt || giveaway.endsAt) > REROLL_WINDOW_MS) { await interaction.reply({ content: '这个抽奖结束已超过 7 天，重抽功能已自动关闭。', ephemeral: true }); return; }
      await interaction.deferUpdate();
      const result = await finishGiveaway(giveaway.id, true);
      await interaction.editReply({ content: result ? '重抽已完成。' : '重抽失败：没有可替换的参加者。请先确认有其他成员参加，或增加参加者后再重抽。', embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) }).catch(() => {});
    } else if (action === 'clear') {
      if (!giveaway) { await interaction.reply({ content: '这个抽奖记录不存在。', ephemeral: true }); return; }
      await interaction.deferUpdate();
      await deleteGiveawayMessages(giveaway);
      if (giveawayTimers.has(giveawayId)) clearTimeout(giveawayTimers.get(giveawayId));
      if (giveawayClaimTimers.has(giveawayId)) clearTimeout(giveawayClaimTimers.get(giveawayId));
      delete settings.giveaways[giveawayId];
      saveSettings();
      await interaction.editReply({ embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) });
    }
    if (action === 'end') await interaction.editReply({ content: '抽奖已结束。', embeds: [giveawayPanelEmbed(interaction.guild, Object.values(settings.giveaways))], components: giveawayPanelButtons(Object.values(settings.giveaways), interaction.guild.id) }).catch(() => {});
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'role_select') {
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) { await interaction.reply({ content: '找不到你的服务器成员资料。', ephemeral: true }); return; }
    const roleConfig = getGuildSettings(interaction.guild.id).rolePanel;
    await pruneDeletedRolePanelEntries(interaction.guild, roleConfig);
    const configuredRoles = new Map(roleConfig.roles.map((item) => [item.roleId, item]));
    const results = [];
    for (const roleId of interaction.values) {
      if (!configuredRoles.has(roleId)) continue;
      const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
      const botMember = await fetchBotMember(interaction.guild);
      if (!role || role.managed || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
        results.push(`无法管理 <@&${roleId}>`);
        continue;
      }
      try {
        if (member.roles.cache.has(roleId)) {
          await member.roles.remove(role);
          results.push(`已移除 ${role.name}`);
        } else {
          await member.roles.add(role);
          results.push(`已领取 ${role.name}`);
        }
      } catch (error) {
        console.error('Could not toggle select role:', error);
        results.push(`${role.name} 操作失败`);
      }
    }
    await interaction.reply({ content: results.length ? results.join('\n') : '没有找到可操作的身份组。', ephemeral: true });
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'serverstats_names_menu') {
    const modal = {
      basic: serverStatsModal,
      more: serverStatsMoreModal,
      extra: serverStatsExtraModal,
    }[interaction.values[0]];
    if (modal) await interaction.showModal(modal(config.serverStats));
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'serverstats_menu') {
    const selected = new Set(interaction.values);
    config.serverStats.showTotal = selected.has('total');
    config.serverStats.showHumans = selected.has('humans');
    config.serverStats.showOnline = selected.has('online');
    config.serverStats.showBots = selected.has('bots');
    config.serverStats.showRoles = selected.has('roles');
    config.serverStats.showChannels = selected.has('channels');
    config.serverStats.showBoosts = selected.has('boosts');
    config.serverStats.showBoosters = selected.has('boosters');
    config.serverStats.showOffline = selected.has('offline');
    config.serverStats.showBoostLevel = selected.has('boostLevel');
    saveSettings();
    await interaction.update({ content: '已保存要显示的统计项目。点击“刷新”后更新频道；“开启/关闭统计”按钮控制系统状态。', embeds: [serverStatsEmbed(interaction.guild, config)], components: serverStatsComponents(config.serverStats) });
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('giveaway_template_select:')) {
    const template = settings.giveawayTemplates[interaction.values[0]];
    if (!template) { await interaction.reply({ content: '找不到这个模板。', ephemeral: true }); return; }
    const draft = pendingGiveawayDrafts.get(interaction.customId.split(':')[1]);
    if (draft && draft.hostId === interaction.user.id) {
      Object.assign(draft, template.data);
      await interaction.update({ content: '模板已载入，请回到进阶条件面板并点击“刷新条件”。', components: [] });
    } else {
      await interaction.reply({ content: '模板已保存；请重新创建抽奖后载入模板。', ephemeral: true });
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === 'announce_modal:text' || interaction.customId === 'announce_modal:embed') {
      await publishAnnouncement(interaction, interaction.customId.endsWith(':embed') ? 'embed' : 'text');
      return;
    }
    if (interaction.customId === 'serverstats_modal') {
      const stats = config.serverStats;
      stats.totalName = interaction.fields.getTextInputValue('total_name').trim() || '👥 总人数：{count}';
      stats.humanName = interaction.fields.getTextInputValue('human_name').trim() || '👤 真人：{count}';
      stats.onlineName = interaction.fields.getTextInputValue('online_name').trim() || '🟢 在线：{count}';
      stats.botName = interaction.fields.getTextInputValue('bot_name').trim() || '🤖 机器人：{count}';
      stats.enabled = true;
      await interaction.deferReply({ ephemeral: true });
      await updateServerStats(interaction.guild);
      await interaction.editReply({ content: '服务器统计频道已开启并更新。频道名称支持 `{count}` 和表情符号。统计类别和频道均已设置为成员不可加入。' });
      return;
    }
    if (interaction.customId === 'serverstats_more_modal') {
      const stats = config.serverStats;
      stats.roleName = interaction.fields.getTextInputValue('role_name').trim() || '🎭 身份组：{count}';
      stats.channelName = interaction.fields.getTextInputValue('channel_name').trim() || '📚 频道：{count}';
      stats.boostName = interaction.fields.getTextInputValue('boost_name').trim() || '🚀 加成：{count}';
      stats.boosterName = interaction.fields.getTextInputValue('booster_name').trim() || '💎 加成人数：{count}';
      stats.enabled = true;
      await interaction.deferReply({ ephemeral: true });
      await updateServerStats(interaction.guild);
      await interaction.editReply({ content: '更多统计频道名称已保存并更新。' });
      return;
    }
    if (interaction.customId === 'serverstats_extra_modal') {
      const stats = config.serverStats;
      stats.offlineName = interaction.fields.getTextInputValue('offline_name').trim() || '⚫ 下线人数：{count}';
      stats.boostLevelName = interaction.fields.getTextInputValue('boost_level_name').trim() || '⭐ 加成等级：{count}';
      stats.enabled = true;
      await interaction.deferReply({ ephemeral: true });
      await updateServerStats(interaction.guild);
      await interaction.editReply({ content: '新增统计频道名称已保存并更新。' });
      return;
    }
    if (interaction.customId === 'moderation_prefix_modal') {
      const prefix = interaction.fields.getTextInputValue('value').trim();
      if (!prefix || prefix.length > 3 || /\s/.test(prefix) || prefix.startsWith('/')) {
        await interaction.reply({ content: 'Prefix 必须是 1 至 3 个不含空格的字符，不能使用 `/`。', ephemeral: true });
        return;
      }
      config.moderationPrefix = prefix;
      saveSettings();
      await interaction.reply({ content: `Prefix 已设置为：\`${prefix}\`。例如：\`${prefix}mute @成员 10m 原因\``, ephemeral: true });
      return;
    }
    if (interaction.customId.startsWith('giveaway_claim_modal:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const claimDuration = parseDuration(interaction.fields.getTextInputValue('duration').trim());
      const messageRequiredText = interaction.fields.getTextInputValue('message_required').trim().toLowerCase();
      const channelId = interaction.fields.getTextInputValue('channel_id').trim();
      const autoRerollText = interaction.fields.getTextInputValue('auto_reroll').trim().toLowerCase();
      const messageRequired = messageRequiredText === 'true';
      const autoReroll = autoRerollText === 'true';
      if (!draft || !claimDuration || claimDuration < 10_000 || !['true', 'false'].includes(messageRequiredText) || !['true', 'false'].includes(autoRerollText) || (messageRequired && !/^\d{15,25}$/.test(channelId))) {
        await interaction.reply({ content: '领奖设置无效：时间至少 10 秒；两个 true/false 必须正确填写；开启发言领奖时必须填写频道 ID。', ephemeral: true });
        return;
      }
      if (messageRequired) {
        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (!channel?.isTextBased?.()) { await interaction.reply({ content: '领奖发言频道不存在或不是文字频道。', ephemeral: true }); return; }
      }
      draft.claimDuration = claimDuration;
      draft.claimMessageRequired = messageRequired;
      draft.claimMessageChannelId = messageRequired ? channelId : '';
      draft.autoReroll = autoReroll;
      await interaction.reply({ content: '领奖规则已保存。请回到抽奖设置面板并点击「刷新设置」查看。', ephemeral: true });
      return;
    }
    if (interaction.customId.startsWith('giveaway_repeat_modal:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const count = Number(interaction.fields.getTextInputValue('count'));
      const intervalText = interaction.fields.getTextInputValue('interval').trim();
      const interval = intervalText ? parseDuration(intervalText, 365) : draft?.duration;
      if (!draft || !Number.isInteger(count) || count < 0 || count > 100 || !interval) { await interaction.reply({ content: '重复设置无效：次数必须是 0 至 100，间隔需使用例如 `1d`。', ephemeral: true }); return; }
      draft.repeatCount = count;
      draft.repeatEvery = interval;
      await interaction.reply({ content: '重复抽奖设置已保存。请回到进阶面板并点击“刷新条件”。', ephemeral: true });
      return;
    }
    if (interaction.customId.startsWith('giveaway_template_modal:')) {
      const templateParts = interaction.customId.split(':');
      const mode = templateParts[1] === 'conditions' ? 'conditions' : 'full';
      const draftId = templateParts.at(-1);
      const draft = pendingGiveawayDrafts.get(draftId);
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      const templateId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const name = interaction.fields.getTextInputValue('name').trim();
      const { id, messageId, entries, entryWeights, entryWeightByUser, winnerIds, createdAt, endsAt, status, ...draftData } = draft;
      const data = { ...draftData };
      if (mode === 'conditions') {
        delete data.prize;
        delete data.description;
        delete data.duration;
        delete data.winnerCount;
        delete data.guildId;
        delete data.channelId;
        delete data.hostId;
        delete data.hostName;
      }
      settings.giveawayTemplates[templateId] = { id: templateId, guildId: interaction.guild.id, name, mode, prize: mode === 'full' ? draft.prize : '', data };
      saveSettings();
      await interaction.reply({ content: `模板「${name}」已保存（${mode === 'conditions' ? '只保存条件' : '保存完整资料'}）。`, ephemeral: true });
      return;
    }
    if (interaction.customId.startsWith('giveaway_first_entries_modal:')) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const count = Number(interaction.fields.getTextInputValue('count'));
      if (!draft || !Number.isInteger(count) || count < 0 || count > 100) { await interaction.reply({ content: '前 N 位必须是 0 至 100 的整数。', ephemeral: true }); return; }
      draft.firstEntries = count;
      await interaction.reply({ content: '前 N 位获奖设置已保存。请回到原来的私密面板继续设置。', ephemeral: true });
      return;
    }
    if (/^giveaway_numeric_modal:/.test(interaction.customId)) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const values = ['account_age_days', 'server_age_days', 'message_requirement', 'level_requirement'].map((id) => Number(interaction.fields.getTextInputValue(id)));
      if (!draft || values.some((value) => !Number.isInteger(value) || value < 0)) { await interaction.reply({ content: '请输入不小于 0 的整数。', ephemeral: true }); return; }
      [draft.accountAgeDays, draft.serverAgeDays, draft.messageRequirement, draft.levelRequirement] = values;
      await interaction.reply({ content: '年龄、入服时间、消息数量和等级条件已保存。请回到原来的私密面板继续设置。', ephemeral: true });
      return;
    }
    if (/^giveaway_extra_entries_modal:/.test(interaction.customId)) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const lines = interaction.fields.getTextInputValue('entries').split('\n').map((line) => line.trim()).filter(Boolean);
      const extraEntries = [];
      for (const line of lines) {
        const [roleId, amount] = line.split('=').map((value) => value.trim());
        if (!/^\d{15,25}$/.test(roleId) || !Number.isInteger(Number(amount)) || Number(amount) < 1 || Number(amount) > 100) { await interaction.reply({ content: '格式错误。每行请填写：身份组ID=额外次数，例如 `123456789=2`。', ephemeral: true }); return; }
        extraEntries.push({ roleId, entries: Number(amount) });
      }
      if (!draft) { await interaction.reply({ content: '这个抽奖设置已过期。', ephemeral: true }); return; }
      draft.extraEntries = extraEntries;
      await interaction.reply({ content: '额外入场次数已保存。请回到原来的私密面板继续设置。', ephemeral: true });
      return;
    }
    if (/^giveaway_first_entries_modal:/.test(interaction.customId)) {
      const draftId = interaction.customId.split(':')[1];
      const draft = pendingGiveawayDrafts.get(draftId);
      const count = Number(interaction.fields.getTextInputValue('count'));
      if (!draft || !Number.isInteger(count) || count < 0 || count > 100) { await interaction.reply({ content: '前 N 位必须是 0 至 100 的整数。', ephemeral: true }); return; }
      draft.firstEntries = count;
      await interaction.reply({ content: '前 N 位获奖设置已保存。请回到原来的私密面板继续设置。', ephemeral: true });
      return;
    }
    if (interaction.customId === 'giveaway_create_modal') {
      const prize = interaction.fields.getTextInputValue('prize').trim();
      const duration = parseDuration(interaction.fields.getTextInputValue('duration'), 365);
      const winnerCount = Number(interaction.fields.getTextInputValue('winner_count'));
      const description = interaction.fields.getTextInputValue('description').trim();
      if (!duration || duration < 10_000 || !Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) {
        await interaction.reply({ content: '抽奖设置无效：时长至少 10 秒，获奖人数必须是 1 至 100 的整数。', ephemeral: true });
        return;
      }
      const draftId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      pendingGiveawayDrafts.set(draftId, {
        guildId: interaction.guild.id,
        channelId: interaction.channel.id,
        prize,
        description,
        winnerCount,
        requireServerTag: false,
        requiredRoleIds: [],
        bypassRoleIds: [],
        blacklistedRoleIds: [],
        extraEntries: [],
        winnerRoleId: '',
        winnerThread: false,
        repeatCount: 0,
        repeatEvery: 0,
        claimDuration: 86_400_000,
        claimMessageRequired: false,
        claimMessageChannelId: '',
        autoReroll: false,
        hostId: interaction.user.id,
        hostName: interaction.user.tag,
        duration,
      });
      const draft = pendingGiveawayDrafts.get(draftId);
      draft.id = draftId;
      await interaction.reply({ content: '请在同一个私密面板设置所有抽奖条件，完成后点击“发布抽奖”。', embeds: [giveawayAdvancedEmbed(draft)], components: giveawayAdvancedButtons(draft), ephemeral: true });
      return;
    }
    const value = interaction.fields.getTextInputValue('value').trim();
    if (interaction.customId === 'welcome_message_modal') config.welcomeMessage = value || '欢迎 {user} 加入 **{server}**！';
    if (interaction.customId === 'leave_message_modal') config.leaveMessage = value || '{user} 已离开 **{server}**。';
    if (interaction.customId === 'welcome_image_modal') config.welcomeImage = value;
    if (interaction.customId === 'leave_image_modal') config.leaveImage = value;
    if (interaction.customId === 'dm_message_modal') config.dmWelcomeMessage = value || '欢迎你加入 **{server}**！';
    if (interaction.customId === 'role_title_modal') config.rolePanel.title = value || '身份组领取面板';
    if (interaction.customId === 'role_description_modal') config.rolePanel.description = value || '点击下方按钮领取或取消对应身份组。';
    if (interaction.customId.startsWith('role_label_modal:')) {
      const roleId = interaction.customId.split(':')[1];
      const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
      if (!role || role.managed) {
        await interaction.reply({ content: '这个身份组不存在或无法由机器人管理。', ephemeral: true });
        return;
      }
      if (role.position >= interaction.guild.members.me.roles.highest.position) {
        await interaction.reply({ content: '机器人无法管理这个身份组，请把 Bot 的身份组拖到它上面。', ephemeral: true });
        return;
      }
      const existing = config.rolePanel.roles.find((item) => item.roleId === roleId);
      if (existing) existing.label = value || role.name;
      else config.rolePanel.roles.push({ roleId, label: value || role.name });
    }
    saveSettings();
    await interaction.reply({ content: '已保存设置。请回到原来的私密面板并点击“刷新面板”。', ephemeral: true });
  }
  } catch (error) {
    console.error('Unhandled interaction error:', error);
    const fallback = '机器人处理这个操作时遇到异常，请稍后重试；如果持续发生，请联系管理员。';
    if (interaction.deferred || interaction.replied) await interaction.followUp({ content: fallback, ephemeral: true }).catch(() => {});
    else await interaction.reply({ content: fallback, ephemeral: true }).catch(() => {});
  }
});

(async () => {
  try {
    await registerCommands();
    await client.login(token);
  } catch (error) {
    console.error('Failed to start bot:', error);
    process.exit(1);
  }
})();
