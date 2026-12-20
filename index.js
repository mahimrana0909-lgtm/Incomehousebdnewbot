// Required environment: BOT_TOKEN, ADMIN_PASSWORD. Optional: ADMIN_ID.
const http = require('http');
const crypto = require('crypto');
const PORT = process.env.PORT || 10000;

require('dotenv').config();
const { Telegraf, session } = require('telegraf');
const fs = require('fs');

if (!process.env.BOT_TOKEN) {
  console.error('❌ BOT_TOKEN missing in environment variables');
  process.exit(1);
}

const bot = new Telegraf(process.env.BOT_TOKEN);

// Telegram Bot API 9.4 native button colors. Apply styles centrally so every
// reply/inline keyboard (user and admin menus, task actions, verification) gets
// consistent colors without changing its callback_data or button text.
function styleTelegramKeyboard(markup) {
  if (!markup || typeof markup !== 'object') return markup;
  const palette = ['primary', 'success', 'success', 'primary', 'danger', 'primary', 'success', 'primary'];
  const clone = { ...markup };
  for (const key of ['keyboard', 'inline_keyboard']) {
    if (!Array.isArray(clone[key])) continue;
    let index = 0;
    clone[key] = clone[key].map(row => Array.isArray(row) ? row.map(button => {
      const style = palette[index++ % palette.length];
      if (typeof button === 'string') return { text: button, style };
      if (!button || typeof button !== 'object') return button;
      return { ...button, style: button.style || style };
    }) : row);
  }
  return clone;
}

const originalCallApi = bot.telegram.callApi.bind(bot.telegram);
bot.telegram.callApi = (method, payload, options) => {
  if (payload && payload.reply_markup) {
    payload = { ...payload, reply_markup: styleTelegramKeyboard(payload.reply_markup) };
  }
  return originalCallApi(method, payload, options);
};

// ===== CONFIG: FORCE JOIN, SUPPORT & WITHDRAW LIMIT =====
const FORCE_CHANNEL = '@BDFIRESQUAD1';
const FORCE_CHANNEL_URL = 'https://t.me/BDFIRESQUAD1';
const SUPPORT_USERNAME = '@EarnKingBD0';
const SUPPORT_URL = 'https://t.me/EarnKingBD0';

const DAILY_WITHDRAW_LIMIT = 1;
const WITHDRAW_TZ = 'Asia/Dhaka';

const CHANNEL_LEAVE_CHECK_MS = 3 * 60 * 1000; // প্রতি ৩ মিনিটে চ্যানেল লিভ চেক
const ADMIN_ID = Number(process.env.ADMIN_ID || 8994879243);
const ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function load(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function save(f, d) {
  try {
    const tmp = f + '.tmp.' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
    fs.renameSync(tmp, f);
  } catch (e) {
    fs.writeFileSync(f, JSON.stringify(d, null, 2));
  }
}

let adminSessions = load('admin-sessions.json', {});
function isPasswordAdmin(userId) {
  const uid = String(userId || '');
  const expiresAt = Number(adminSessions[uid] || 0);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) { delete adminSessions[uid]; save('admin-sessions.json', adminSessions); return false; }
  return true;
}
function isAdmin(ctx) {
  return Boolean(ctx && ctx.from && (Number(ctx.from.id) === ADMIN_ID || isPasswordAdmin(ctx.from.id)));
}

async function ensureAdminAction(ctx) {
  if (!isAdmin(ctx)) {
    try { await ctx.answerCbQuery('❌ শুধুমাত্র অ্যাডমিন ব্যবহার করতে পারবে!', { show_alert: true }); } catch (e) {}
    return false;
  }
  return true;
}

// ===== CATEGORY ORDER =====
const CATS = [
  '💼 মাইক্রো জব',
  '📢 চ্যানেল জয়েন',
  '👍 ফেসবুক ফলো',
  '❤️ ফেসবুক লাইক',
  '💬 ফেসবুক কমেন্ট',
  '📺 ইউটিউব ফলো',
  '👍 ইউটিউব লাইক',
  '💬 ইউটিউব কমেন্ট',
  '➕ টিকটক ফলো',
  '❤️ টিকটক লাইক',
  '💬 টিকটক কমেন্ট',
  '📝 নিউ জব পোস্ট'
];
const CAT_REGEX_SUFFIX = '(1[0-2]|[1-9])';

const POSTABLE_CATS = CATS.filter(c => c !== '📝 নিউ জব পোস্ট');
const LIMIT_EXCLUDED_CATS = ['💼 মাইক্রো জব', '📝 নিউ জব পোস্ট'];
const MIN_LIMITED_PRICE = 0.1;
const MIN_TASK_LIMIT = 0;
const MAX_TASK_LIMIT = 100000;

function hasLimitSystem(cat) { return !LIMIT_EXCLUDED_CATS.includes(cat); }
function roundMoney(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}
function formatTk(val) {
  const r = roundMoney(val);
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}
function clampLimit(val) {
  const n = parseInt(val, 10);
  if (isNaN(n)) return MAX_TASK_LIMIT;
  if (n < MIN_TASK_LIMIT) return MIN_TASK_LIMIT;
  if (n > MAX_TASK_LIMIT) return MAX_TASK_LIMIT;
  return n;
}
function toTwoColumns(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(i + 1 < buttons.length ? [buttons[i], buttons[i + 1]] : [buttons[i]]);
  }
  return rows;
}
function codeOf(cat) { return 'c' + (CATS.indexOf(cat) + 1); }
function catOf(code) { return CATS[parseInt(String(code).replace('c', ''), 10) - 1] || code; }

let users = load('users.json', {});
let tasks = load('tasks.json', []);
let ads = load('ads.json', []);
let withdraws = load('withdraws.json', []);
let proofs = load('proofs.json', []);
let newGmails = load('new_gmails.json', []);
let jobPostSubmissions = load('job_post_submissions.json', []);
let giftCodes = load('giftcodes.json', []);
let phoneIndex = load('phone-index.json', {});
let bannedUsers = load('banned-users.json', {});

function buildDefaultCategoryPackages() {
  const map = {};
  for (const cat of POSTABLE_CATS) {
    map[cat] = cat === '💼 মাইক্রো জব'
      ? [{ label: '50 টাকার 25 টা', amount: 50, qty: 25 }, { label: '100 টাকার 50 টা', amount: 100, qty: 50 }]
      : [{ label: '10 টাকার 50 টা', amount: 10, qty: 50 }, { label: '100 টাকার 100 টা', amount: 100, qty: 100 }];
  }
  return map;
}

let settings = load('settings.json', {
  referBonus: 5,
  taskWinnerBonus: 0,
  referWinnerBonus: 0,
  botName: 'Premium Earn BD',
  welcomeMessage: 'স্বাগতম! নিচের মেনু থেকে কাজ বেছে নিন।',
  newGmailRate: 12,
  minWithdraw: 30,
  withdrawFeePercent: 15,
  withdrawEnabled: true,
  withdrawRequirePhone: false,
  withdrawRequireReferrals: false,
  withdrawMinReferrals: 0,
  withdrawMethods: { nagad: true, bkash: true, recharge: true },
  bkashNumber: '01700000000',
  nagadNumber: '01800000000',
  userTaskRewardRate: 0.5,
  categoryPackages: buildDefaultCategoryPackages(),
  microJob: {
    jobId: 1,
    description: 'নিচের লিংকে গিয়ে নির্দেশনা অনুযায়ী কাজটি সম্পন্ন করুন এবং একটি পরিষ্কার স্ক্রিনশট তুলে প্রুফ জমা দিন।',
    link: 'https://t.me/BDFIRESQUAD1',
    rate: 5
  }
});

if (typeof settings.referBonus !== 'number' || isNaN(settings.referBonus)) settings.referBonus = 5;
if (typeof settings.taskWinnerBonus !== 'number' || !Number.isFinite(settings.taskWinnerBonus)) settings.taskWinnerBonus = 0;
if (typeof settings.referWinnerBonus !== 'number' || !Number.isFinite(settings.referWinnerBonus)) settings.referWinnerBonus = 0;
if (!settings.leaderBonusAwards || typeof settings.leaderBonusAwards !== 'object') settings.leaderBonusAwards = {};
if (!settings.botName) settings.botName = 'Premium Earn BD';
if (!settings.welcomeMessage) settings.welcomeMessage = 'স্বাগতম! নিচের মেনু থেকে কাজ বেছে নিন।';
if (typeof settings.newGmailRate !== 'number' || isNaN(settings.newGmailRate)) settings.newGmailRate = 12;
if (typeof settings.minWithdraw !== 'number' || isNaN(settings.minWithdraw) || settings.minWithdraw < 1) settings.minWithdraw = 30;
if (typeof settings.withdrawFeePercent !== 'number' || isNaN(settings.withdrawFeePercent) || settings.withdrawFeePercent < 0 || settings.withdrawFeePercent > 99) settings.withdrawFeePercent = 15;
if (typeof settings.withdrawEnabled !== 'boolean') settings.withdrawEnabled = true;
if (typeof settings.withdrawRequirePhone !== 'boolean') settings.withdrawRequirePhone = false;
if (typeof settings.withdrawRequireReferrals !== 'boolean') settings.withdrawRequireReferrals = false;
if (!Number.isInteger(Number(settings.withdrawMinReferrals)) || Number(settings.withdrawMinReferrals) < 0) settings.withdrawMinReferrals = 0;
if (!settings.withdrawMethods || typeof settings.withdrawMethods !== 'object') settings.withdrawMethods = { nagad: true, bkash: true, recharge: true };
if (!settings.bkashNumber) settings.bkashNumber = '01700000000';
if (!settings.nagadNumber) settings.nagadNumber = '01800000000';
if (typeof settings.userTaskRewardRate !== 'number' || isNaN(settings.userTaskRewardRate)) settings.userTaskRewardRate = 0.5;
if (!settings.categoryPackages || typeof settings.categoryPackages !== 'object') settings.categoryPackages = buildDefaultCategoryPackages();
if (!settings.microJob || typeof settings.microJob !== 'object') {
  settings.microJob = { jobId: 1, description: 'কাজটি সম্পন্ন করুন।', link: 'https://t.me/BDFIRESQUAD1', rate: 5 };
}
if (!settings.microJob.jobId) settings.microJob.jobId = 1;

function saveSettings() { save('settings.json', settings); }
function getWithdrawFeeRate() {
  const pct = Number(settings.withdrawFeePercent);
  if (!Number.isFinite(pct) || pct < 0) return 0.15;
  return Math.min(0.99, pct / 100);
}
function calcNetWithdraw(amount) {
  const amt = roundMoney(amount);
  const feeRate = getWithdrawFeeRate();
  const fee = roundMoney(amt * feeRate);
  const net = roundMoney(Math.max(0, amt - fee));
  return { fee, net, feePct: formatTk(feeRate * 100) };
}
function isMethodEnabled(key) { return Boolean(settings.withdrawEnabled && settings.withdrawMethods && settings.withdrawMethods[key]); }
function getPackagesForCat(cat) {
  const list = settings.categoryPackages && settings.categoryPackages[cat];
  return Array.isArray(list) && list.length ? list : [{ label: '10 টাকার 50 টা', amount: 10, qty: 50 }];
}

// ===== DAILY WITHDRAW LIMIT (ASIA/DHAKA) =====
function getDhakaDayKey(ts = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WITHDRAW_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(ts));
}
function getWithdrawTimestamp(w) {
  if (w && typeof w.createdAt === 'number' && Number.isFinite(w.createdAt)) return w.createdAt;
  const rawId = Number(w && (w.id || w._id));
  return Number.isFinite(rawId) && rawId > 1e11 ? rawId : 0;
}
function getTodayWithdrawCount(uid) {
  const id = String(uid);
  const todayKey = getDhakaDayKey();
  return (withdraws || []).filter(w => {
    const wUid = String((w && (w.userId || w._userId)) || '');
    const status = String((w && (w.status || w._status)) || 'pending').toLowerCase();
    if (wUid !== id || status === 'rejected') return false;
    const ts = getWithdrawTimestamp(w);
    return ts > 0 && getDhakaDayKey(ts) === todayKey;
  }).length;
}

async function safeDeleteMessage(ctx, chatId, messageId) {
  try { if (chatId && messageId) await ctx.telegram.deleteMessage(chatId, messageId); } catch (e) {}
}

function incrementTaskLimitCount(taskId) {
  const idx = tasks.findIndex(x => String(x.id) === String(taskId));
  if (idx === -1) return { deleted: false, task: null };
  const t = tasks[idx];
  if (!hasLimitSystem(t.cat)) return { deleted: false, task: t };
  const maxLimit = clampLimit(t.limit !== undefined ? t.limit : MAX_TASK_LIMIT);
  const currentDone = Number(t.completedCount || 0) + 1;
  t.completedCount = currentDone;
  t.limit = maxLimit;
  if (currentDone >= maxLimit) {
    const removedTask = { ...t };
    tasks.splice(idx, 1);
    save('tasks.json', tasks);
    return { deleted: true, task: removedTask };
  }
  tasks[idx] = t;
  save('tasks.json', tasks);
  return { deleted: false, task: t };
}

function extractChannelChatId(link) {
  if (!link) return null;
  const trimmed = String(link).trim();
  if (trimmed.startsWith('@')) return trimmed;
  if (/^-100\d+$/.test(trimmed)) return Number(trimmed);
  const match = trimmed.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]+)(?:\/|$|\?)/i);
  if (match && match[1] && match[1].toLowerCase() !== 'joinchat' && !match[1].startsWith('+')) {
    return '@' + match[1];
  }
  return null;
}

function ensureUserObj(uid, firstName) {
  const id = String(uid);
  if (!users[id]) {
    users[id] = {
      balance: 0, totalEarned: 0, referCount: 0,
      name: firstName || 'User', referredBy: null,
      verified: false, phone: null,
      completedTasks: [], joinedChannelTasks: []
    };
  }
  if (!Array.isArray(users[id].completedTasks)) users[id].completedTasks = [];
  if (!Array.isArray(users[id].joinedChannelTasks)) users[id].joinedChannelTasks = [];
  return users[id];
}

function recordJoinedChannelTask(uid, task, rewardAmount, channelChatId, firstName) {
  const u = ensureUserObj(uid, firstName);
  const tid = String(task.id);
  const exists = u.joinedChannelTasks.find(item => String(item.taskId) === tid);
  if (exists) {
    exists.reward = roundMoney(rewardAmount);
    exists.deducted = false;
    exists.channelChatId = channelChatId;
    exists.link = task.link;
    exists.taskName = task.name;
  } else {
    u.joinedChannelTasks.push({
      taskId: tid, taskName: task.name, channelChatId, link: task.link,
      reward: roundMoney(rewardAmount), deducted: false, joinedAt: Date.now()
    });
  }
  save('users.json', users);
}

async function processChannelLeaveDeduction(uid, entry) {
  const u = ensureUserObj(uid);
  if (!entry || entry.deducted) return false;
  const penalty = roundMoney(entry.reward || 0);
  if (penalty <= 0) { entry.deducted = true; save('users.json', users); return false; }
  const currentBal = roundMoney(u.balance || 0);
  const deductedAmount = roundMoney(Math.min(currentBal, penalty));
  u.balance = roundMoney(currentBal - deductedAmount);
  u.totalEarned = roundMoney(Math.max(0, roundMoney(u.totalEarned || 0) - penalty));
  entry.deducted = true;
  entry.deductedAt = Date.now();
  save('users.json', users);
  try {
    await bot.telegram.sendMessage(uid,
      '⚠️ *চ্যানেল লিভ নেওয়ায় টাকা কেটে নেওয়া হয়েছে!*\n\n📌 কাজ: *' + entry.taskName +
      '*\n💸 কাটা হয়েছে: *' + formatTk(deductedAmount) + ' টাকা*\n💰 বর্তমান ব্যালেন্স: *' + formatTk(u.balance) + ' টাকা*',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}
  return true;
}

async function checkAllJoinedChannelsForLeaves() {
  try {
    for (const uid of Object.keys(users || {})) {
      const u = users[uid];
      if (!u || !Array.isArray(u.joinedChannelTasks) || !u.joinedChannelTasks.length) continue;
      for (const item of u.joinedChannelTasks) {
        if (item.deducted) continue;
        const chatId = item.channelChatId || extractChannelChatId(item.link);
        if (!chatId) continue;
        try {
          const member = await bot.telegram.getChatMember(chatId, Number(uid));
          if (!['member', 'administrator', 'creator'].includes(member.status)) {
            await processChannelLeaveDeduction(uid, item);
          }
        } catch (e) {}
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    }
  } catch (e) {}
}

bot.on('chat_member', async (ctx) => {
  try {
    const cm = ctx.chatMember;
    if (!cm || !cm.from || !cm.chat) return;
    const uid = String(cm.from.id);
    const u = users[uid];
    if (!u || !Array.isArray(u.joinedChannelTasks)) return;
    const newStatus = cm.new_chat_member && cm.new_chat_member.status;
    if (newStatus === 'left' || newStatus === 'kicked') {
      const chatId = cm.chat.id;
      const chatUsername = cm.chat.username ? ('@' + cm.chat.username.toLowerCase()) : null;
      for (const item of u.joinedChannelTasks) {
        if (item.deducted) continue;
        const targetId = item.channelChatId || extractChannelChatId(item.link);
        if ((targetId && String(targetId).toLowerCase() === String(chatId).toLowerCase()) ||
            (chatUsername && targetId && String(targetId).toLowerCase() === chatUsername)) {
          await processChannelLeaveDeduction(uid, item);
        }
      }
    }
  } catch (e) {}
});

function hasUserDoneTask(uid, taskId) {
  const u = ensureUserObj(uid);
  const tid = String(taskId);
  if (u.completedTasks.map(String).includes(tid)) return true;
  return proofs.some(p => String(p.userId) === String(uid) && String(p.taskId) === tid && p.status !== 'rejected');
}

function markTaskDone(uid, taskId, firstName) {
  const u = ensureUserObj(uid, firstName);
  const tid = String(taskId);
  if (!u.completedTasks.map(String).includes(tid)) u.completedTasks.push(tid);
  save('users.json', users);
}

function getNextProofSerial() { return proofs.length + 1; }
async function getBotUsername(ctx) {
  try {
    if (ctx.botInfo && ctx.botInfo.username) return ctx.botInfo.username;
    const me = await ctx.telegram.getMe();
    if (me && me.username) return me.username;
  } catch (e) {}
  return 'YourNewBotUsername';
}

function mainKb() {
  return {
    reply_markup: {
      keyboard: [
        [{ text: '📋 মাইক্রো টাস্ক' }, { text: '👤 প্রোফাইল' }],
        [{ text: '💰 ব্যালেন্স' }, { text: '👥 রেফার' }],
        [{ text: '🏆 লিডারবোর্ড' }, { text: '🎬 অ্যাড দেখুন' }],
        [{ text: '💸 উইথড্র' }, { text: '🎁 গিফট কোড' }],
        [{ text: '📱 ফোন ভেরিফাই' }, { text: '🛠 সাপোর্ট' }]
      ],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: 'নিচের মেনু থেকে একটি অপশন বাছুন'
    }
  };
}

function taskMenuKb() {
  const catButtons = CATS.map(c => ({ text: c }));
  const rows = toTwoColumns(catButtons);
  rows.push([{ text: '⬅️ মূল মেনু' }]);
  return {
    reply_markup: {
      keyboard: rows,
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: 'নিচের মেনু থেকে টাস্ক ক্যাটাগরি বাছুন'
    }
  };
}

function verifyGateKb() {
  return {
    reply_markup: {
      keyboard: [
        [{ text: '📱 নিজের ফোন নম্বর শেয়ার করুন', request_contact: true }],
        [{ text: '🔐 আবার যাচাই করুন' }]
      ],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  };
}

function buildJobPostAdminCaption(sub) {
  return (
    '📝 *নতুন জব পোস্ট রিকোয়েস্ট*\n━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👤 ইউজার: ' + sub.userName + ' (`' + sub.userId + '`)\n' +
    '📂 ক্যাটাগরি: *' + sub.cat + '*\n' +
    '📦 প্যাকেজ: *' + sub.packageLabel + '*\n' +
    '💰 পাঠানো টাকা: *' + formatTk(sub.amount) + ' টাকা* | সংখ্যা: *' + sub.qty + 'টি*\n' +
    '🕒 সময়: ' + sub.time + '\n🆔 ID: `' + sub.id + '`\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n🔗 *কাজের লিংক:*\n' + sub.link
  );
}

async function openNewJobPostView(ctx) {
  if (!ctx.session) ctx.session = {};
  ctx.session.jobPostFlow = { step: 'wait_cat_select', cat: null, pkg: null, photo: null, link: null };
  const catBtns = POSTABLE_CATS.map(c => ({ text: c, callback_data: 'jp_cat_' + (CATS.indexOf(c) + 1) }));
  return ctx.reply('📝 *নিউ জব পোস্ট*\n👇 ক্যাটাগরি বাটন সিলেক্ট করুন:', {
    parse_mode: 'Markdown',
    reply_markup: { inline_keyboard: toTwoColumns(catBtns) }
  });
}

function getActualReferralCount(uid) {
  const id = String(uid);
  return Object.values(users || {}).filter(u =>
    u && u.verified === true && String(u.referredBy || u.refBy || u.referrer || '') === id
  ).length;
}

function getWithdrawRequirementMessage(uid, user) {
  const parts = [];
  if (settings.withdrawRequirePhone && !(user && user.phone)) parts.push('📱 আগে নিজের ফোন নম্বর যুক্ত করুন।');
  const actualRefs = getActualReferralCount(uid);
  if (settings.withdrawRequireReferrals && actualRefs < Number(settings.withdrawMinReferrals || 0)) {
    parts.push('👥 কমপক্ষে ' + Number(settings.withdrawMinReferrals || 0) + ' জন রেফার লাগবে। আপনার আছে ' + actualRefs + ' জন।');
  }
  return parts.join('\n');
}

// ===== SESSION FIRST =====
bot.use(session());

// GROUP BLOCK
bot.use(async (ctx, next) => {
  if (ctx.updateType === 'chat_member') return next();
  if (ctx.chat && ctx.chat.type !== 'private') return;
  return next();
});

// BAN CHECK
bot.use(async (ctx, next) => {
  if (ctx.from && bannedUsers[String(ctx.from.id)] && !isAdmin(ctx)) {
    if (ctx.callbackQuery) { try { await ctx.answerCbQuery('আপনার অ্যাকাউন্টটি বন্ধ করা হয়েছে।', { show_alert: true }); } catch (e) {} }
    else if (ctx.chat) await ctx.reply('⛔ আপনার অ্যাকাউন্টটি অ্যাডমিন দ্বারা বন্ধ করা হয়েছে।');
    return;
  }
  return next();
});

async function checkMemberInChannel(ctx, channelChatId, userId) {
  try {
    if (!channelChatId) return false;
    const member = await ctx.telegram.getChatMember(channelChatId, Number(userId));
    return ['member', 'administrator', 'creator'].includes(member.status);
  } catch (e) { return false; }
}
async function isJoinedChannel(ctx, userId) { return checkMemberInChannel(ctx, FORCE_CHANNEL, userId); }

// STRICT VERIFICATION GATE
bot.use(async (ctx, next) => {
  try {
    if (ctx.updateType === 'chat_member') return next();
    if (!ctx.from || isAdmin(ctx)) return next();

    const uid = String(ctx.from.id);
    const text = ctx.message && ctx.message.text ? ctx.message.text.trim() : '';
    const isStart = /^\/start(\s|$)/i.test(text);
    const isRecheckText = text === '🔐 আবার যাচাই করুন';
    const isCheckJoinCb = ctx.callbackQuery && ctx.callbackQuery.data === 'check_join';
    const isOwnContact = ctx.message && ctx.message.contact && String(ctx.message.contact.user_id || '') === uid;
    if (isStart || isRecheckText || isCheckJoinCb || isOwnContact) return next();

    const u = users[uid];
    const joined = await isJoinedChannel(ctx, uid);
    if (!joined || !u || u.verified !== true || !u.phone) {
      if (ctx.callbackQuery) {
        try { await ctx.answerCbQuery('আগে চ্যানেল ও ফোন ভেরিফাই করুন!', { show_alert: true }); } catch (e) {}
      }
      await sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
      return;
    }
  } catch (e) {
    return;
  }
  return next();
});

async function sendPremiumWelcomeAndJoinPrompt(ctx, firstName) {
  const safeName = firstName || 'সম্মানিত ইউজার';
  await ctx.reply(
    '👑✨ *INCOME HOUSE BD — PREMIUM BOT* ✨👑\n━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👋 স্বাগতম *' + safeName + '*!\n' +
    '🔒 ভেরিফাই না করলে বটে ঢুকতে বা কোনো বাটন ব্যবহার করতে পারবেন না।\n\n' +
    '১. নিচের চ্যানেলে জয়েন করে *🔐 যাচাই করুন* চাপুন।\n' +
    '২. এরপর নিচের কিবোর্ড থেকে *📱 নিজের ফোন নম্বর শেয়ার করুন* চাপুন।',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '📢 চ্যানেল (' + FORCE_CHANNEL + ')', url: FORCE_CHANNEL_URL },
            { text: '💬 সাপোর্ট (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL }
          ],
          [{ text: '🔐 যাচাই করুন', callback_data: 'check_join' }]
        ]
      }
    }
  );
  return ctx.reply('👇 ভেরিফিকেশন কিবোর্ড:', verifyGateKb());
}

async function completeUserStart(ctx, userId, firstName, refId) {
  const id = String(userId);
  const u = ensureUserObj(id, firstName);
  u.verified = true;
  if (firstName) u.name = firstName;

  const candidateRef = refId || u.pendingReferrer || null;
  if (!u.referredBy && candidateRef && String(candidateRef) !== id && users[String(candidateRef)]) {
    const rId = String(candidateRef);
    const referrer = ensureUserObj(rId);
    const bonus = roundMoney(settings.referBonus || 0);
    u.referredBy = rId;
    u.pendingReferrer = null;
    referrer.balance = roundMoney(Number(referrer.balance || 0) + bonus);
    referrer.totalEarned = roundMoney(Number(referrer.totalEarned || 0) + bonus);
    referrer.referCount = getActualReferralCount(rId);
    try {
      await ctx.telegram.sendMessage(rId,
        '🎉 নতুন রেফার ভেরিফাই সম্পন্ন করেছে!\n🎁 বোনাস: ' + formatTk(bonus) + ' টাকা\n💰 ব্যালেন্স: ' + formatTk(referrer.balance) + ' টাকা'
      );
    } catch (e) {}
  }

  save('users.json', users);
  return ctx.reply(
    '✅ *ভেরিফিকেশন সফল!*\n👑 *' + settings.botName + '*\n' + settings.welcomeMessage +
    '\n\n💰 ব্যালেন্স: *' + formatTk(u.balance || 0) + ' Tk*',
    { parse_mode: 'Markdown', ...mainKb() }
  );
}

bot.start(async (ctx) => {
  if (!ctx.session) ctx.session = {};
  const id = String(ctx.from.id);
  let refId = ctx.startPayload ? String(ctx.startPayload).trim() : null;
  if (!refId && ctx.message && ctx.message.text) {
    const parts = ctx.message.text.trim().split(/\s+/);
    if (parts.length > 1) refId = String(parts[1]).trim();
  }
  if (isAdmin(ctx)) return completeUserStart(ctx, id, ctx.from.first_name, refId);

  const u = ensureUserObj(id, ctx.from.first_name);
  u.verified = false;
  if (!u.referredBy && refId && refId !== id && users[refId]) u.pendingReferrer = refId;
  save('users.json', users);
  return sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
});

async function handleCheckJoin(ctx) {
  const id = String(ctx.from.id);
  const joined = await isJoinedChannel(ctx, id);
  if (!joined) {
    return ctx.reply('❌ এখনো ' + FORCE_CHANNEL + ' চ্যানেলে জয়েন পাওয়া যায়নি।', verifyGateKb());
  }
  return ctx.reply('✅ চ্যানেল ভেরিফাই হয়েছে। এখন নিচের বাটনে চাপ দিয়ে নিজের Telegram ফোন নম্বর শেয়ার করুন।', verifyGateKb());
}

bot.action('check_join', async (ctx) => {
  try { await ctx.answerCbQuery('চ্যানেল যাচাই করা হচ্ছে...'); } catch (e) {}
  return handleCheckJoin(ctx);
});

bot.hears('🔐 আবার যাচাই করুন', (ctx) => handleCheckJoin(ctx));

bot.on('contact', async (ctx) => {
  const contact = ctx.message && ctx.message.contact;
  const uid = String(ctx.from.id);
  if (!contact || String(contact.user_id || '') !== uid) {
    return ctx.reply('❌ দয়া করে নিজের Telegram ফোন নম্বর শেয়ার করুন।', verifyGateKb());
  }
  const normalizedPhone = String(contact.phone_number || '').replace(/[^0-9+]/g, '');
  if (!normalizedPhone) return ctx.reply('❌ ফোন নম্বর পাওয়া যায়নি।', verifyGateKb());
  const existingOwner = phoneIndex[normalizedPhone];
  if (existingOwner && String(existingOwner) !== uid && !isAdmin(ctx)) {
    return ctx.reply('❌ এই ফোন নম্বরটি ইতিমধ্যে অন্য অ্যাকাউন্টে ব্যবহৃত হয়েছে।', verifyGateKb());
  }
  const u = ensureUserObj(uid, ctx.from.first_name);
  u.phone = normalizedPhone;
  phoneIndex[normalizedPhone] = uid;
  save('phone-index.json', phoneIndex);

  const joined = await isJoinedChannel(ctx, uid);
  if (!joined) {
    save('users.json', users);
    return sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
  }
  return completeUserStart(ctx, uid, ctx.from.first_name, u.pendingReferrer || null);
});

bot.hears('📱 ফোন ভেরিফাই', async (ctx) => {
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  if (u.phone) return ctx.reply('✅ আপনার ফোন নম্বর ভেরিফাইড: `' + u.phone + '`', { parse_mode: 'Markdown', ...mainKb() });
  return ctx.reply('📱 নিজের ফোন নম্বর শেয়ার করুন:', verifyGateKb());
});

// ===== MAIN MENU & REPLY-KEYBOARD MICRO TASK =====
bot.hears('📋 মাইক্রো টাস্ক', (ctx) => {
  return ctx.reply('✨ প্রিমিয়াম টাস্ক ✨\n👇 নিচের মেনু থেকে ক্যাটাগরি বাছো:', taskMenuKb());
});

bot.hears('⬅️ মূল মেনু', (ctx) => {
  return ctx.reply('🏠 মূল মেনু', mainKb());
});

bot.hears(CATS, async (ctx) => {
  const cat = ctx.message.text.trim();
  if (cat === '📝 নিউ জব পোস্ট') return openNewJobPostView(ctx);

  if (cat === '💼 মাইক্রো জব') {
    const mj = settings.microJob;
    const mjTaskId = 'mj_' + mj.jobId;
    if (hasUserDoneTask(ctx.from.id, mjTaskId)) {
      return ctx.reply('✅ তুমি বর্তমান মাইক্রো জবটি ইতিমধ্যে করে ফেলেছো!', taskMenuKb());
    }
    if (!ctx.session) ctx.session = {};
    ctx.session.waitingProof = mjTaskId;
    return ctx.reply(
      '💼 মাইক্রো জব\n\n📋 ' + mj.description + '\n💰 রেট: ' + formatTk(mj.rate) + ' টাকা',
      {
        reply_markup: {
          inline_keyboard: [[
            { text: '🔗 কাজের লিংক', url: mj.link },
            { text: '📸 প্রুফ জমা দাও', callback_data: 'mj_submit_proof' }
          ]]
        }
      }
    );
  }

  const available = tasks.filter(x => x.cat === cat && !hasUserDoneTask(ctx.from.id, x.id));
  if (!available.length) return ctx.reply('এই ক্যাটাগরিতে এখন কোনো নতুন টাস্ক নেই।', taskMenuKb());

  const rawBtns = available.map(x => ({
    text: x.name + ' - ' + formatTk(x.price) + ' টাকা',
    callback_data: 't' + x.id
  }));
  return ctx.reply('📂 ' + cat + '\n👇 টাস্ক বাছো:', {
    reply_markup: { inline_keyboard: toTwoColumns(rawBtns) }
  });
});

bot.hears('💰 ব্যালেন্স', (ctx) => {
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  return ctx.reply('💰 ব্যালেন্স: ' + formatTk(u.balance || 0) + ' টাকা', mainKb());
});

bot.hears('👥 রেফার', async (ctx) => {
  const botUsername = await getBotUsername(ctx);
  return ctx.reply('👥 রেফার লিংক:\nhttps://t.me/' + botUsername + '?start=' + ctx.from.id + '\n\n🎁 প্রতি রেফারে ' + formatTk(settings.referBonus || 0) + ' টাকা', mainKb());
});

bot.hears('🛠 সাপোর্ট', (ctx) => {
  return ctx.reply('🛠 সাপোর্ট: ' + SUPPORT_USERNAME + '\n📢 চ্যানেল: ' + FORCE_CHANNEL, mainKb());
});

bot.hears('💸 উইথড্র', (ctx) => {
  if (!settings.withdrawEnabled) return ctx.reply('⛔ বর্তমানে উইথড্র বন্ধ আছে।', mainKb());
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const reqMsg = getWithdrawRequirementMessage(ctx.from.id, u);
  if (reqMsg) return ctx.reply('⚠️ উইথড্র শর্ত পূরণ হয়নি:\n' + reqMsg, mainKb());

  if (getTodayWithdrawCount(ctx.from.id) >= DAILY_WITHDRAW_LIMIT) {
    return ctx.reply('⛔ আপনি আজ ইতিমধ্যে ১ বার উইথড্র রিকোয়েস্ট দিয়েছেন। দিনে ১ বারের বেশি উইথড্র করা যাবে না, আগামীকাল আবার চেষ্টা করুন।', mainKb());
  }

  const bal = roundMoney(u.balance || 0);
  const minWd = roundMoney(settings.minWithdraw || 30);
  const sample = calcNetWithdraw(minWd);
  if (bal < minWd) {
    return ctx.reply('❌ ব্যালেন্স: ' + formatTk(bal) + ' টাকা\nসর্বনিম্ন: ' + formatTk(minWd) + ' টাকা', mainKb());
  }

  const activeMethodBtns = [];
  if (isMethodEnabled('nagad')) activeMethodBtns.push({ text: '📲 নগদ', callback_data: 'wd_nagad' });
  if (isMethodEnabled('bkash')) activeMethodBtns.push({ text: '💗 বিকাশ', callback_data: 'wd_bkash' });
  const rows = [];
  if (activeMethodBtns.length) rows.push(activeMethodBtns);
  if (isMethodEnabled('recharge')) rows.push([{ text: '📱 মোবাইল রিচার্জ', callback_data: 'wd_recharge' }]);
  if (!rows.length) return ctx.reply('⛔ কোনো উইথড্র মেথড চালু নেই।', mainKb());

  return ctx.reply('💸 ব্যালেন্স: ' + formatTk(bal) + ' টাকা | চার্জ: ' + sample.feePct + '%\n👇 মেথড বাছো:', {
    reply_markup: { inline_keyboard: rows }
  });
});

bot.hears('🎬 অ্যাড দেখুন', (ctx) => {
  if (!ads.length) return ctx.reply('এখন কোনো অ্যাড নেই।', mainKb());
  const ad = ads[0];
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingAd = ad.id;
  return ctx.reply('🎬 ' + ad.title + '\n💰 ' + formatTk(ad.reward) + ' টাকা', {
    reply_markup: { inline_keyboard: [[{ text: '🔗 অ্যাড দেখো', url: ad.link }]] }
  });
});

// ===== ADMIN PANEL =====
function buildAdminMainKeyboard() {
  const catBtns = CATS.map((c, i) => ({ text: c, callback_data: 'a' + (i + 1) }));
  const rows = toTwoColumns(catBtns);
  rows.push([
    { text: '➕ নতুন টাস্ক তৈরি', callback_data: 'quick_task_add' },
    { text: '💸 উইথড্র লিস্ট', callback_data: 'awd' }
  ]);
  rows.push([{ text: '🚪 অ্যাডমিন লগআউট', callback_data: 'admin_logout' }]);
  return { inline_keyboard: rows };
}

bot.command('adminlogin', async (ctx) => {
  if (!ctx.session) ctx.session = {};
  if (!process.env.ADMIN_PASSWORD) return ctx.reply('ADMIN_PASSWORD সেট করা নেই।');
  ctx.session.waitingAdminPassword = true;
  return ctx.reply('🔐 অ্যাডমিন পাসওয়ার্ড পাঠান।');
});

bot.command('admin', (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('🔐 আগে /adminlogin দিন।');
  return ctx.reply('🛠 অ্যাডমিন প্যানেল', { reply_markup: buildAdminMainKeyboard() });
});

bot.action('admin_logout', async (ctx) => {
  if (!isAdmin(ctx)) return;
  delete adminSessions[String(ctx.from.id)];
  save('admin-sessions.json', adminSessions);
  try { await ctx.answerCbQuery('লগআউট হয়েছে'); } catch (e) {}
  return ctx.reply('✅ লগআউট সম্পন্ন।');
});

bot.action(new RegExp('^a' + CAT_REGEX_SUFFIX + '$'), async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const cat = catOf('c' + ctx.match[1]);
  const list = tasks.filter(x => x.cat === cat);
  let msg = '📂 ' + cat + ' (' + list.length + ')\n\n';
  list.forEach((x, i) => { msg += (i + 1) + '. ' + x.name + ' - ' + formatTk(x.price) + ' Tk\n'; });
  return ctx.reply(msg, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '➕ নতুন যোগ করো', callback_data: 'add_c' + ctx.match[1] }],
        [{ text: '🔙 ব্যাক', callback_data: 'aback' }]
      ]
    }
  });
});

bot.action('aback', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('🛠 অ্যাডমিন প্যানেল', { reply_markup: buildAdminMainKeyboard() });
});

bot.action('quick_task_add', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_quick_task = true;
  return ctx.reply('ফরম্যাট: ক্যাটাগরি | নাম | টাকা | লিংক');
});

bot.action(new RegExp('^add_c' + CAT_REGEX_SUFFIX + '$'), async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_add = catOf('c' + ctx.match[1]);
  return ctx.reply('ফরম্যাট: নাম | টাকা | লিংক | লিমিট');
});

// ===== TASK / CHANNEL VERIFY / WITHDRAW CALLBACKS =====
bot.action(/^t([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const task = tasks.find(x => String(x.id) === String(ctx.match[1]));
  if (!task) return ctx.reply('❌ টাস্কটি নেই।');
  if (hasUserDoneTask(ctx.from.id, task.id)) return ctx.reply('⚠️ এই কাজটি আগেই করেছেন।');

  if (task.cat === '📢 চ্যানেল জয়েন') {
    return ctx.reply('📢 ' + task.name + '\n💰 ' + formatTk(task.price) + ' Tk', {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔗 চ্যানেল লিংক', url: task.link }],
          [{ text: '✅ জয়েন করেছি (অটো ব্যালেন্স)', callback_data: 'auto_ch_' + task.id }]
        ]
      }
    });
  }
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = task.id;
  return ctx.reply('📌 ' + task.name + '\n💰 ' + formatTk(task.price) + ' Tk', {
    reply_markup: {
      inline_keyboard: [[{ text: '🔗 কাজের লিংক', url: task.link }, { text: '📸 প্রুফ জমা দাও', callback_data: 'p' + task.id }]]
    }
  });
});

bot.action(/^auto_ch_([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('যাচাই হচ্ছে...'); } catch (e) {}
  const task = tasks.find(x => String(x.id) === String(ctx.match[1]));
  if (!task) return ctx.reply('❌ টাস্কটি নেই।');
  if (hasUserDoneTask(ctx.from.id, task.id)) return ctx.reply('⚠️ বোনাস আগেই নেওয়া হয়েছে।');
  const chatId = extractChannelChatId(task.link);
  if (!chatId) return ctx.reply('❌ পাবলিক চ্যানেল লিংক প্রয়োজন।');
  const joined = await checkMemberInChannel(ctx, chatId, ctx.from.id);
  if (!joined) return ctx.reply('❌ এখনো চ্যানেলে জয়েন পাওয়া যায়নি।');

  const reward = roundMoney(task.price || 0);
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  u.balance = roundMoney((u.balance || 0) + reward);
  u.totalEarned = roundMoney((u.totalEarned || 0) + reward);
  markTaskDone(ctx.from.id, task.id, ctx.from.first_name);
  recordJoinedChannelTask(ctx.from.id, task, reward, chatId, ctx.from.first_name);
  incrementTaskLimitCount(task.id);
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('✅ +' + formatTk(reward) + ' Tk যোগ হয়েছে। ব্যালেন্স: ' + formatTk(u.balance) + ' Tk', mainKb());
});

bot.action(/^p([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = ctx.match[1];
  return ctx.reply('📸 স্ক্রিনশট পাঠান।');
});

bot.action('mj_submit_proof', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = 'mj_' + settings.microJob.jobId;
  return ctx.reply('📸 মাইক্রো জবের স্ক্রিনশট পাঠান।');
});

bot.action(['wd_nagad', 'wd_bkash', 'wd_recharge'], async (ctx) => {
  if (!settings.withdrawEnabled) return ctx.reply('⛔ উইথড্র বন্ধ আছে।');
  if (getTodayWithdrawCount(ctx.from.id) >= DAILY_WITHDRAW_LIMIT) {
    return ctx.reply('⛔ দিনে ১ বারের বেশি উইথড্র দেওয়া যাবে না।');
  }
  const map = { wd_nagad: ['নগদ', 'nagad'], wd_bkash: ['বিকাশ', 'bkash'], wd_recharge: ['মোবাইল রিচার্জ', 'recharge'] };
  const [label, key] = map[ctx.callbackQuery.data];
  if (!isMethodEnabled(key)) return ctx.reply('⛔ ' + label + ' বন্ধ আছে।');
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.step = 'wd_num';
  ctx.session.method = label;
  return ctx.reply('📱 আপনার ' + label + ' নাম্বার পাঠান:');
});

bot.action('wd_submit', async (ctx) => {
  if (!settings.withdrawEnabled) return ctx.reply('⛔ উইথড্র বন্ধ আছে।');
  if (getTodayWithdrawCount(ctx.from.id) >= DAILY_WITHDRAW_LIMIT) {
    if (ctx.session) ctx.session = {};
    return ctx.reply('⛔ দিনে ১ বারের বেশি উইথড্র দেওয়া যাবে না। আপনার আজকের কোটা পূর্ণ হয়েছে।', mainKb());
  }
  try { await ctx.answerCbQuery(); } catch (e) {}
  const s = ctx.session || {};
  const amt = roundMoney(s.wd_amount);
  const method = s.method || 'বিকাশ';
  const number = s.wd_number;
  const minWd = roundMoney(settings.minWithdraw || 30);
  if (!amt || !number || amt < minWd) return ctx.reply('❌ তথ্য সঠিক নয়।');

  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const bal = roundMoney(u.balance || 0);
  if (amt > bal) return ctx.reply('❌ ব্যালেন্স কম।');

  const calc = calcNetWithdraw(amt);
  const now = Date.now();
  withdraws.push({
    id: now, createdAt: now, userId: ctx.from.id, name: ctx.from.first_name,
    method, number, amount: amt, feePercent: settings.withdrawFeePercent,
    fee: calc.fee, net: calc.net, status: 'pending',
    time: new Date(now).toLocaleString('en-GB', { timeZone: WITHDRAW_TZ })
  });
  save('withdraws.json', withdraws);
  u.balance = roundMoney(bal - amt);
  save('users.json', users);
  ctx.session = {};

  try {
    await ctx.telegram.sendMessage(ADMIN_ID,
      '💸 নতুন উইথড্র!\n👤 ' + ctx.from.first_name + ' (' + ctx.from.id + ')\n📱 ' + method + ': ' + number + '\n💰 ' + formatTk(amt) + ' Tk (নেট ' + formatTk(calc.net) + ' Tk)\n🆔 ' + now,
      { reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: 'wap_' + now }, { text: '❌ Reject', callback_data: 'wrj_' + now }]] } }
    );
  } catch (e) {}
  return ctx.reply('✅ উইথড্র রিকোয়েস্ট জমা হয়েছে।', mainKb());
});

bot.action('awd', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const list = withdraws.filter(x => (x.status || x._status) === 'pending').slice(0, 10);
  if (!list.length) return ctx.reply('কোনো পেন্ডিং উইথড্র নেই।');
  for (const w of list) {
    const wid = w.id || w._id;
    await ctx.reply('💸 ' + (w.name || 'User') + ' | ' + w.method + ' | ' + w.number + ' | ' + formatTk(w.amount) + ' Tk', {
      reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: 'wap_' + wid }, { text: '❌ Reject', callback_data: 'wrj_' + wid }]] }
    });
  }
});

bot.action(/^wap_([0-9]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const w = withdraws.find(x => String(x.id || x._id) === String(ctx.match[1]));
  if (!w || (w.status || w._status) !== 'pending') return;
  w.status = 'approved'; w._status = 'approved';
  save('withdraws.json', withdraws);
  try { await ctx.telegram.sendMessage(w.userId || w._userId, '✅ আপনার উইথড্র অ্যাপ্রুভ হয়েছে!'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  try { await ctx.answerCbQuery('Approved'); } catch (e) {}
});

bot.action(/^wrj_([0-9]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const w = withdraws.find(x => String(x.id || x._id) === String(ctx.match[1]));
  if (!w || (w.status || w._status) !== 'pending') return;
  w.status = 'rejected'; w._status = 'rejected';
  save('withdraws.json', withdraws);
  const uid = w.userId || w._userId;
  const u = ensureUserObj(uid);
  u.balance = roundMoney((u.balance || 0) + roundMoney(w.amount || w._amount || 0));
  save('users.json', users);
  try { await ctx.telegram.sendMessage(uid, '❌ আপনার উইথড্র রিজেক্ট হয়ে ব্যালেন্স ফেরত দেওয়া হয়েছে।'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  try { await ctx.answerCbQuery('Rejected'); } catch (e) {}
});

// ===== PHOTO =====
bot.on('photo', async (ctx) => {
  if (!ctx.session) ctx.session = {};
  if (ctx.session.waitingProof) {
    const wp = ctx.session.waitingProof;
    const isMj = String(wp).startsWith('mj_');
    const found = isMj ? null : tasks.find(x => String(x.id) === String(wp));
    if (!isMj && !found) { ctx.session.waitingProof = null; return ctx.reply('❌ টাস্ক নেই।'); }
    const taskObj = isMj
      ? { id: 'mj_' + settings.microJob.jobId, cat: '💼 মাইক্রো জব', name: 'মাইক্রো জব', price: settings.microJob.rate }
      : found;
    if (hasUserDoneTask(ctx.from.id, taskObj.id)) { ctx.session.waitingProof = null; return ctx.reply('⚠️ আগে করেছেন।'); }
    const photo = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    const pid = Date.now();
    const serialNo = getNextProofSerial();
    proofs.push({
      serialNo, id: pid, userId: ctx.from.id, name: ctx.from.first_name || 'User',
      cat: taskObj.cat, taskId: taskObj.id, taskName: taskObj.name, price: roundMoney(taskObj.price),
      photo, status: 'pending', time: new Date().toLocaleString('en-GB', { timeZone: WITHDRAW_TZ })
    });
    save('proofs.json', proofs);
    markTaskDone(ctx.from.id, taskObj.id, ctx.from.first_name);
    try {
      await ctx.telegram.sendPhoto(ADMIN_ID, photo, {
        caption: '📥 প্রুফ #' + serialNo + ' | ' + taskObj.name + ' | ' + ctx.from.id,
        reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: 'pok_' + pid }, { text: '❌ Reject', callback_data: 'prj_' + pid }]] }
      });
    } catch (e) {}
    ctx.session.waitingProof = null;
    return ctx.reply('✅ প্রুফ জমা হয়েছে।', taskMenuKb());
  }
});

bot.action(/^pok_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const pr = proofs.find(x => String(x.id) === String(ctx.match[1]));
  if (!pr || pr.status !== 'pending') return;
  pr.status = 'approved'; save('proofs.json', proofs);
  const u = ensureUserObj(pr.userId, pr.name);
  u.balance = roundMoney((u.balance || 0) + roundMoney(pr.price || 0));
  u.totalEarned = roundMoney((u.totalEarned || 0) + roundMoney(pr.price || 0));
  save('users.json', users);
  incrementTaskLimitCount(pr.taskId);
  try { await ctx.telegram.sendMessage(pr.userId, '✅ আপনার কাজ অ্যাপ্রুভ হয়েছে! +' + formatTk(pr.price) + ' Tk'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  try { await ctx.answerCbQuery('Approved'); } catch (e) {}
});

bot.action(/^prj_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const pr = proofs.find(x => String(x.id) === String(ctx.match[1]));
  if (!pr || pr.status !== 'pending') return;
  pr.status = 'rejected'; save('proofs.json', proofs);
  try { await ctx.telegram.sendMessage(pr.userId, '❌ আপনার কাজ রিজেক্ট হয়েছে।'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  try { await ctx.answerCbQuery('Rejected'); } catch (e) {}
});

// ===== TEXT =====
bot.on('text', async (ctx) => {
  if (!ctx.session) ctx.session = {};
  const txt = ctx.message.text.trim();
  if (txt.startsWith('/')) return;

  if (ctx.session.waitingAdminPassword) {
    ctx.session.waitingAdminPassword = false;
    const expected = String(process.env.ADMIN_PASSWORD || '');
    const a = Buffer.from(txt), b = Buffer.from(expected);
    if (a.length !== b.length || !a.length || !crypto.timingSafeEqual(a, b)) return ctx.reply('❌ পাসওয়ার্ড ভুল।');
    adminSessions[String(ctx.from.id)] = Date.now() + ADMIN_SESSION_TTL_MS;
    save('admin-sessions.json', adminSessions);
    return ctx.reply('✅ অ্যাডমিন লগইন সফল।', { reply_markup: buildAdminMainKeyboard() });
  }

  if (ctx.session.admin_quick_task && isAdmin(ctx)) {
    ctx.session.admin_quick_task = false;
    const [cat, name, rawPrice, link] = txt.split('|').map(x => x.trim());
    if (!CATS.includes(cat) || !name || !link) return ctx.reply('❌ ফরম্যাট ভুল।');
    const id = tasks.length ? Math.max(...tasks.map(x => Number(x.id) || 0)) + 1 : 1;
    tasks.push({ id, cat, name, price: roundMoney(rawPrice), link, limit: MAX_TASK_LIMIT, completedCount: 0 });
    save('tasks.json', tasks);
    return ctx.reply('✅ টাস্ক যোগ হয়েছে।');
  }

  if (ctx.session.admin_add && isAdmin(ctx)) {
    const cat = ctx.session.admin_add;
    ctx.session.admin_add = null;
    const parts = txt.split('|').map(x => x.trim());
    if (parts.length < 3) return ctx.reply('❌ ফরম্যাট ভুল।');
    const id = tasks.length ? Math.max(...tasks.map(x => Number(x.id) || 0)) + 1 : 1;
    tasks.push({ id, cat, name: parts[0], price: roundMoney(parts[1]), link: parts[2], limit: clampLimit(parts[3] || MAX_TASK_LIMIT), completedCount: 0 });
    save('tasks.json', tasks);
    return ctx.reply('✅ যোগ হয়েছে।');
  }

  if (ctx.session.step === 'wd_num') {
    ctx.session.wd_number = txt;
    ctx.session.step = 'wd_amount';
    return ctx.reply('💰 কত টাকা তুলবেন? (সর্বনিম্ন ' + formatTk(settings.minWithdraw) + ' Tk)');
  }

  if (ctx.session.step === 'wd_amount') {
    const amt = roundMoney(txt);
    const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
    const minWd = roundMoney(settings.minWithdraw);
    if (isNaN(amt) || amt < minWd || amt > roundMoney(u.balance || 0)) return ctx.reply('❌ সঠিক পরিমাণ দিন।');
    ctx.session.wd_amount = amt;
    ctx.session.step = 'wd_confirm';
    const calc = calcNetWithdraw(amt);
    return ctx.reply('💳 ' + ctx.session.method + '\n📱 ' + ctx.session.wd_number + '\n💰 ' + formatTk(amt) + ' Tk (পাবেন ' + formatTk(calc.net) + ' Tk)', {
      reply_markup: { inline_keyboard: [[{ text: '✅ সাবমিট করুন', callback_data: 'wd_submit' }]] }
    });
  }
});

// ===== ERROR, SERVER & GRACEFUL SHUTDOWN =====
bot.catch((err) => console.error('Bot error:', err && err.message ? err.message : err));

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Bot is running');
});
server.listen(PORT, () => console.log('🌐 HTTP server listening on port', PORT));

const leaveCheckTimer = setInterval(checkAllJoinedChannelsForLeaves, CHANNEL_LEAVE_CHECK_MS);

let isShuttingDown = false;
function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  clearInterval(leaveCheckTimer);
  try { bot.stop(signal); } catch (e) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

bot.launch({ allowedUpdates: ['message', 'callback_query', 'chat_member'] })
  .then(() => console.log('✅ Telegram bot launched'))
  .catch((err) => {
    console.error('❌ Bot launch failed:', err);
    shutdown('LAUNCH_ERROR');
  });
