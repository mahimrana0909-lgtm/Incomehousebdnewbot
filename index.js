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

// Telegraf forwards unknown Bot API fields unchanged; style is supported by
// Telegram Bot API 9.4 for both KeyboardButton and InlineKeyboardButton.
const originalCallApi = bot.telegram.callApi.bind(bot.telegram);
bot.telegram.callApi = (method, payload, options) => {
  if (payload && payload.reply_markup) {
    payload = { ...payload, reply_markup: styleTelegramKeyboard(payload.reply_markup) };
  }
  return originalCallApi(method, payload, options);
};

// ===== CONFIG: FORCE JOIN & SUPPORT =====
const FORCE_CHANNEL = '@BDFIRESQUAD1';
const FORCE_CHANNEL_URL = 'https://t.me/BDFIRESQUAD1';
const SUPPORT_USERNAME = '@EarnKingBD0';
const SUPPORT_URL = 'https://t.me/EarnKingBD0';

// ===== SESSION & CREATE TIMING CONFIG =====
const NEW_GMAIL_SESSION_MS = 10 * 60 * 1000; // ১০ মিনিট
const MIN_CREATE_WAIT_MS = 15 * 1000;       // ক্রিয়েট করার জন্য ন্যূনতম ১৫ সেকেন্ড সময়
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

// ===== CATEGORY ORDER: TOP 3 FIRST, REST BELOW =====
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

// ইউজার যেসব কাজ করতে পারে (ইমেইল টাস্ক সেল ও নিউ জব পোস্ট বাদে সব ক্যাটাগরি)
const POSTABLE_CATS = CATS.filter(
  c => c !== '📝 নিউ জব পোস্ট'
);

const LIMIT_EXCLUDED_CATS = ['💼 মাইক্রো জব', '📝 নিউ জব পোস্ট'];
const MIN_LIMITED_PRICE = 0.1;  // সর্বনিম্ন ১০ পয়সা (0.10 টাকা)
const MIN_TASK_LIMIT = 0;       // সর্বনিম্ন লিমিট 0
const MAX_TASK_LIMIT = 100000;  // সর্বোচ্চ লিমিট 100,000 (এক লক্ষ)

function hasLimitSystem(cat) {
  return !LIMIT_EXCLUDED_CATS.includes(cat);
}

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
    if (i + 1 < buttons.length) {
      rows.push([buttons[i], buttons[i + 1]]);
    } else {
      rows.push([buttons[i]]);
    }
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
    if (cat === '💼 মাইক্রো জব') {
      map[cat] = [
        { label: '50 টাকার 25 টা', amount: 50, qty: 25 },
        { label: '100 টাকার 50 টা', amount: 100, qty: 50 }
      ];
    } else {
      map[cat] = [
        { label: '10 টাকার 50 টা', amount: 10, qty: 50 },
        { label: '100 টাকার 100 টা', amount: 100, qty: 100 }
      ];
    }
  }
  return map;
}

// ===== SETTINGS =====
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
  withdrawMethods: {
    nagad: true,
    bkash: true,
    recharge: true
  },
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
if (typeof settings.withdrawFeePercent !== 'number' || isNaN(settings.withdrawFeePercent) || settings.withdrawFeePercent < 0 || settings.withdrawFeePercent > 99) {
  settings.withdrawFeePercent = 15;
}
if (typeof settings.withdrawEnabled !== 'boolean') settings.withdrawEnabled = true;
if (typeof settings.withdrawRequirePhone !== 'boolean') settings.withdrawRequirePhone = false;
if (typeof settings.withdrawRequireReferrals !== 'boolean') settings.withdrawRequireReferrals = false;
if (!Number.isInteger(Number(settings.withdrawMinReferrals)) || Number(settings.withdrawMinReferrals) < 0) settings.withdrawMinReferrals = 0;
if (!settings.withdrawMethods || typeof settings.withdrawMethods !== 'object') {
  settings.withdrawMethods = { nagad: true, bkash: true, recharge: true };
} else {
  if (typeof settings.withdrawMethods.nagad !== 'boolean') settings.withdrawMethods.nagad = true;
  if (typeof settings.withdrawMethods.bkash !== 'boolean') settings.withdrawMethods.bkash = true;
  if (typeof settings.withdrawMethods.recharge !== 'boolean') settings.withdrawMethods.recharge = true;
}
if (!settings.bkashNumber) settings.bkashNumber = '01700000000';
if (!settings.nagadNumber) settings.nagadNumber = '01800000000';
if (typeof settings.userTaskRewardRate !== 'number' || isNaN(settings.userTaskRewardRate)) settings.userTaskRewardRate = 0.5;

if (!settings.categoryPackages || typeof settings.categoryPackages !== 'object') {
  settings.categoryPackages = buildDefaultCategoryPackages();
} else {
  const defaults = buildDefaultCategoryPackages();
  for (const cat of POSTABLE_CATS) {
    if (!Array.isArray(settings.categoryPackages[cat]) || !settings.categoryPackages[cat].length) {
      settings.categoryPackages[cat] = defaults[cat];
    }
  }
}

if (!settings.microJob || typeof settings.microJob !== 'object') {
  settings.microJob = {
    jobId: 1,
    description: 'নিচের লিংকে গিয়ে নির্দেশনা অনুযায়ী কাজটি সম্পন্ন করুন এবং একটি পরিষ্কার স্ক্রিনশট তুলে প্রুফ জমা দিন।',
    link: 'https://t.me/BDFIRESQUAD1',
    rate: 5
  };
}
if (!settings.microJob.jobId) settings.microJob.jobId = 1;

function saveSettings() {
  save('settings.json', settings);
}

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

function isMethodEnabled(key) {
  return Boolean(settings.withdrawEnabled && settings.withdrawMethods && settings.withdrawMethods[key]);
}

function getPackagesForCat(cat) {
  const list = settings.categoryPackages && settings.categoryPackages[cat];
  if (Array.isArray(list) && list.length) return list;
  return [
    { label: '10 টাকার 50 টা', amount: 10, qty: 50 },
    { label: '100 টাকার 100 টা', amount: 100, qty: 100 }
  ];
}

// ===== SAFE MESSAGE DELETE HELPER =====
async function safeDeleteMessage(ctx, chatId, messageId) {
  try {
    if (chatId && messageId) {
      await ctx.telegram.deleteMessage(chatId, messageId);
    }
  } catch (e) {}
}

// ===== AUTO GENERATE NEW GMAIL USERNAME & PASSWORD =====
function generateNewGmailCredentials(firstName, userId) {
  const cleanName = String(firstName || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8) || 'user';
  const uidTail = String(userId).slice(-3);

  let localPart = '';
  let email = '';
  let attempts = 0;
  do {
    const randNum = Math.floor(1000 + Math.random() * 9000);
    localPart = `ihbd.${cleanName}${uidTail}${randNum}`;
    email = `${localPart}@gmail.com`;
    attempts++;
  } while (
    attempts < 25 &&
    newGmails.some(x =>
      String(x.email || '').toLowerCase() === email ||
      String(x.localPart || '').toLowerCase() === localPart
    )
  );

  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#';

  let pass = '';
  pass += upper[Math.floor(Math.random() * upper.length)];
  pass += lower[Math.floor(Math.random() * lower.length)];
  for (let i = 0; i < 6; i++) {
    pass += digits[Math.floor(Math.random() * digits.length)];
  }
  pass += special[Math.floor(Math.random() * special.length)];
  pass += lower[Math.floor(Math.random() * lower.length)];

  return { localPart, email, password: pass };
}

// ===== HELPER: LIMIT & AUTO DELETE FOR LIMITED TASKS =====
function incrementTaskLimitCount(taskId) {
  const idx = tasks.findIndex(x => String(x.id) === String(taskId));
  if (idx === -1) return { deleted: false, task: null };

  const t = tasks[idx];
  if (!hasLimitSystem(t.cat)) {
    return { deleted: false, task: t };
  }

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

// ===== HELPER: EXTRACT CHAT IDENTIFIER FROM LINK =====
function extractChannelChatId(link) {
  if (!link) return null;
  const trimmed = String(link).trim();
  if (trimmed.startsWith('@')) return trimmed;
  if (/^-100\d+$/.test(trimmed)) return Number(trimmed);

  const match = trimmed.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]+)(?:\/|$|\?)/i);
  if (match && match[1]) {
    const slug = match[1];
    if (slug.toLowerCase() === 'joinchat' || slug.startsWith('+')) {
      return null;
    }
    return '@' + slug;
  }
  return null;
}

// ===== HELPER: USER COMPLETED / SUBMITTED TASKS & CHANNEL JOIN TRACKING =====
function ensureUserObj(uid, firstName) {
  const id = String(uid);
  if (!users[id]) {
    users[id] = {
      balance: 0,
      totalEarned: 0,
      referCount: 0,
      name: firstName || 'User',
      referredBy: null,
      verified: false,
      phone: null,
      completedTasks: [],
      joinedChannelTasks: []
    };
  }
  if (!Array.isArray(users[id].completedTasks)) {
    users[id].completedTasks = [];
  }
  if (!Array.isArray(users[id].joinedChannelTasks)) {
    users[id].joinedChannelTasks = [];
  }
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
      taskId: tid,
      taskName: task.name,
      channelChatId: channelChatId,
      link: task.link,
      reward: roundMoney(rewardAmount),
      deducted: false,
      joinedAt: Date.now()
    });
  }
  save('users.json', users);
}

async function processChannelLeaveDeduction(uid, entry) {
  const u = ensureUserObj(uid);
  if (!entry || entry.deducted) return false;

  const penalty = roundMoney(entry.reward || 0);
  if (penalty <= 0) {
    entry.deducted = true;
    save('users.json', users);
    return false;
  }

  const currentBal = roundMoney(u.balance || 0);
  const deductedAmount = roundMoney(Math.min(currentBal, penalty));
  const shortfall = roundMoney(Math.max(0, penalty - currentBal));

  u.balance = roundMoney(currentBal - deductedAmount);
  u.totalEarned = roundMoney(Math.max(0, roundMoney(u.totalEarned || 0) - penalty));
  entry.deducted = true;
  entry.deductedAt = Date.now();
  save('users.json', users);

  try {
    let userMsg =
      '⚠️ *চ্যানেল লিভ নেওয়ায় টাকা কেটে নেওয়া হয়েছে!*\n\n' +
      '📌 কাজ: *' + entry.taskName + '*\n' +
      '💸 কাটা হয়েছে: *' + formatTk(deductedAmount) + ' টাকা*' +
      (shortfall > 0 ? ' (মোট বোনাস ' + formatTk(penalty) + ' টাকা; ব্যালেন্সে ' + formatTk(shortfall) + ' টাকা কম ছিল)' : '') +
      '\n💰 বর্তমান ব্যালেন্স: *' + formatTk(u.balance) + ' টাকা*';

    await bot.telegram.sendMessage(uid, userMsg, { parse_mode: 'Markdown' });
  } catch (e) {}

  try {
    await bot.telegram.sendMessage(
      ADMIN_ID,
      '🚪 *চ্যানেল লিভ ডিটেক্টেড*\n\n' +
      '👤 ইউজার ID: `' + uid + '`\n' +
      '📌 কাজ: ' + entry.taskName + '\n' +
      '💸 কাটা হয়েছে: *' + formatTk(deductedAmount) + ' Tk* (বোনাস ছিল ' + formatTk(penalty) + ' Tk)\n' +
      '💰 ইউজারের নতুন ব্যালেন্স: *' + formatTk(u.balance) + ' Tk*',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}

  return true;
}

async function checkAllJoinedChannelsForLeaves() {
  try {
    const uids = Object.keys(users || {});
    for (const uid of uids) {
      const u = users[uid];
      if (!u || !Array.isArray(u.joinedChannelTasks) || !u.joinedChannelTasks.length) continue;

      for (const item of u.joinedChannelTasks) {
        if (item.deducted) continue;
        const chatId = item.channelChatId || extractChannelChatId(item.link);
        if (!chatId) continue;

        try {
          const member = await bot.telegram.getChatMember(chatId, Number(uid));
          const stillInside = ['member', 'administrator', 'creator'].includes(member.status);
          if (!stillInside) {
            await processChannelLeaveDeduction(uid, item);
          }
        } catch (e) {}
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    }
  } catch (e) {
    console.log('Periodic channel leave check error:', e.message);
  }
}

bot.on('chat_member', async (ctx) => {
  try {
    const cm = ctx.chatMember;
    if (!cm || !cm.from || !cm.chat) return;
    const uid = String(cm.from.id);
    const u = users[uid];
    if (!u || !Array.isArray(u.joinedChannelTasks) || !u.joinedChannelTasks.length) return;

    const newStatus = cm.new_chat_member && cm.new_chat_member.status;
    if (newStatus === 'left' || newStatus === 'kicked') {
      const chatId = cm.chat.id;
      const chatUsername = cm.chat.username ? ('@' + cm.chat.username.toLowerCase()) : null;

      for (const item of u.joinedChannelTasks) {
        if (item.deducted) continue;
        const targetId = item.channelChatId || extractChannelChatId(item.link);
        const matchById = targetId && String(targetId).toLowerCase() === String(chatId).toLowerCase();
        const matchByUsername = chatUsername && targetId && String(targetId).toLowerCase() === chatUsername;
        if (matchById || matchByUsername) {
          await processChannelLeaveDeduction(uid, item);
        }
      }
    }
  } catch (e) {
    console.log('chat_member event error:', e.message);
  }
});

function hasUserDoneTask(uid, taskId) {
  const u = ensureUserObj(uid);
  const tid = String(taskId);
  if (u.completedTasks.map(String).includes(tid)) return true;
  const alreadyInProofs = proofs.some(
    p => String(p.userId) === String(uid) && String(p.taskId) === tid && p.status !== 'rejected'
  );
  return alreadyInProofs;
}

function markTaskDone(uid, taskId, firstName) {
  const u = ensureUserObj(uid, firstName);
  const tid = String(taskId);
  if (!u.completedTasks.map(String).includes(tid)) {
    u.completedTasks.push(tid);
  }
  save('users.json', users);
}

function getNextProofSerial() {
  return proofs.length + 1;
}

function getNextNewGmailSerial() {
  return newGmails.length + 1;
}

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
        [{ text: '📱 ফোন ভেরিফাই' }, { text: '🛠 সাপোর্ট' }],
      ],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: 'নিচের মেনু থেকে একটি অপশন বাছুন'
    }
  };
}

// ===== FORMAT ADMIN JOB POST CAPTION =====
function buildJobPostAdminCaption(sub) {
  return (
    '📝 *নতুন জব পোস্ট রিকোয়েস্ট*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👤 ইউজার: ' + sub.userName + ' (`' + sub.userId + '`)\n' +
    '📂 ক্যাটাগরি: *' + sub.cat + '*\n' +
    '📦 প্যাকেজ: *' + sub.packageLabel + '*\n' +
    '💰 পাঠানো টাকা: *' + formatTk(sub.amount) + ' টাকা* | সংখ্যা: *' + sub.qty + 'টি*\n' +
    '🕒 সময়: ' + sub.time + '\n' +
    '🆔 ID: `' + sub.id + '`\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '🔗 *কাজের লিংক:*\n' + sub.link
  );
}

// ===== USER: NEW JOB POST =====
async function openNewJobPostView(ctx) {
  if (!ctx.session) ctx.session = {};
  ctx.session.jobPostFlow = {
    step: 'wait_cat_select',
    cat: null,
    pkg: null,
    photo: null,
    link: null
  };

  const catBtns = POSTABLE_CATS.map((c) => {
    const catIdx = CATS.indexOf(c) + 1;
    return {
      text: c,
      callback_data: 'jp_cat_' + catIdx
    };
  });

  return ctx.reply(
    '📝 *নিউ জব পোস্ট*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👇 আপনি কোন কাজের পোস্ট করতে চান? বাটন সিলেক্ট করুন:',
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: toTwoColumns(catBtns) }
    }
  );
}

// ===== ADMIN: NEW JOB POST MAIN PANEL =====
function showNewJobPostAdminPanel(ctx, isEdit = false) {
  const pendingCount = jobPostSubmissions.filter(x => x.status === 'pending').length;

  const text =
    '📝 *নিউ জব পোস্ট — অ্যাডমিন কন্ট্রোল*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '💗 *বিকাশ নাম্বার:* `' + settings.bkashNumber + '`\n' +
    '📲 *নগদ নাম্বার:* `' + settings.nagadNumber + '`\n' +
    '🎁 *কাজ করলে ইউজার রেট:* `' + formatTk(settings.userTaskRewardRate) + ' Tk`\n' +
    '⏳ *পেন্ডিং জব পোস্ট:* `' + pendingCount + 'টি`\n\n' +
    '👇 যে বাটনের রেট/প্যাকেজ ফিক্স করতে চান, সেই বাটনে চাপ দিন:';

  const catBtns = POSTABLE_CATS.map((c) => {
    const catIdx = CATS.indexOf(c) + 1;
    const pkgs = getPackagesForCat(c);
    const preview = pkgs.map(p => p.label).join(', ');
    return {
      text: c + ' (' + preview + ')',
      callback_data: 'adm_jp_cat_' + catIdx
    };
  });

  const rows = [
    [
      { text: '💗 বিকাশ নাম্বার', callback_data: 'adm_set_bkash' },
      { text: '📲 নগদ নাম্বার', callback_data: 'adm_set_nagad' }
    ],
    [
      { text: '📥 পেন্ডিং পোস্ট (' + pendingCount + ')', callback_data: 'adm_jp_list' },
      { text: '🎁 ইউজার রেট (' + formatTk(settings.userTaskRewardRate) + ')', callback_data: 'adm_set_ureward' }
    ],
    ...toTwoColumns(catBtns),
    [
      { text: '🔙 ব্যাক', callback_data: 'aback' }
    ]
  ];

  if (isEdit) {
    return ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } })
      .catch(() => ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } }));
  }
  return ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } });
}

// ===== ADMIN: SPECIFIC CATEGORY PACKAGE PANEL =====
function showSpecificCategoryPackagePanel(ctx, catIdx, isEdit = false) {
  const cat = CATS[catIdx - 1];
  if (!cat || !POSTABLE_CATS.includes(cat)) return;

  const pkgs = getPackagesForCat(cat);
  let pkgLines = '';
  pkgs.forEach((p, idx) => {
    pkgLines += (idx + 1) + '. *' + p.label + '* — টাকা: *' + formatTk(p.amount) + ' Tk*, সংখ্যা: *' + p.qty + 'টি*\n';
  });

  const text =
    '⚙️ *' + cat + ' — রেট ও প্যাকেজ সেটিং*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    'এই সেটিংস শুধুমাত্র *' + cat + '* বাটনের জন্য প্রযোজ্য হবে।\n\n' +
    '📦 *বর্তমান প্যাকেজসমূহ:*\n' + pkgLines +
    '\n👇 নিচ থেকে প্যাকেজ যোগ করুন বা বিদ্যমান প্যাকেজ এডিট/মুছুন:';

  const editBtns = pkgs.map((p, i) => ({
    text: '✏️ ' + p.label,
    callback_data: 'adm_cp_edit_' + catIdx + '_' + i
  }));

  const rows = [
    [
      { text: '➕ প্যাকেজ যোগ করুন', callback_data: 'adm_cp_add_' + catIdx },
      { text: '🗑️ শেষ প্যাকেজ মুছুন', callback_data: 'adm_cp_del_' + catIdx }
    ],
    ...toTwoColumns(editBtns),
    [
      { text: '🔙 সব ক্যাটাগরি', callback_data: 'adm_jp_panel_back' }
    ]
  ];

  if (isEdit) {
    return ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } })
      .catch(() => ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } }));
  }
  return ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } });
}

function getActualReferralCount(uid) {
  const id = String(uid);
  return Object.values(users || {}).filter(u =>
    !!(u && u.verified === true) &&
    String((u && (u.referredBy || u.refBy || u.referrer)) || '') === id
  ).length;
}

function getWithdrawRequirementMessage(uid, user) {
  const parts = [];
  if (settings.withdrawRequirePhone && !(user && user.phone)) {
    parts.push('📱 আগে নিজের ফোন নম্বর যুক্ত করুন।');
  }
  const actualRefs = getActualReferralCount(uid);
  if (settings.withdrawRequireReferrals && actualRefs < Number(settings.withdrawMinReferrals || 0)) {
    parts.push('👥 উইথড্র করতে কমপক্ষে ' + Number(settings.withdrawMinReferrals || 0) +
      ' জন রেফার লাগবে। আপনার আছে ' + actualRefs + ' জন।');
  }
  return parts.join('\n');
}

// ===== ADMIN: WITHDRAW SETTINGS PANEL (ON/OFF + METHODS + MIN + FEE) =====
function showWithdrawSettingsPanel(ctx, isEdit = false) {
  const minWd = formatTk(settings.minWithdraw);
  const feePct = formatTk(settings.withdrawFeePercent);
  const sample = calcNetWithdraw(settings.minWithdraw);
  const wdStatusText = settings.withdrawEnabled ? '🟢 চালু (ON)' : '🔴 বন্ধ (OFF)';
  const nagadOn = Boolean(settings.withdrawMethods && settings.withdrawMethods.nagad);
  const bkashOn = Boolean(settings.withdrawMethods && settings.withdrawMethods.bkash);
  const rechargeOn = Boolean(settings.withdrawMethods && settings.withdrawMethods.recharge);

  const text =
    '⚙️ *উইথড্র সেটিংস — অ্যাডমিন কন্ট্রোল*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '🎛 *উইথড্র সিস্টেম:* *' + wdStatusText + '*\n' +
    '📲 *নগদ:* ' + (nagadOn ? '✅ চালু' : '❌ বন্ধ') +
    ' | 💗 *বিকাশ:* ' + (bkashOn ? '✅ চালু' : '❌ বন্ধ') +
    ' | 📱 *রিচার্জ:* ' + (rechargeOn ? '✅ চালু' : '❌ বন্ধ') + '\n' +
    '💵 *সর্বনিম্ন উইথড্র:* *' + minWd + ' টাকা*\n' +
    '📉 *উইথড্র ও রিচার্জ চার্জ হার:* *' + feePct + '%*\n' +
    '📊 *উদাহরণ:* ' + minWd + ' টাকা তুললে চার্জ ' + formatTk(sample.fee) + ' Tk, পাবে *' + formatTk(sample.net) + ' Tk*\n\n' +
    '👇 নিচ থেকে উইথড্র বা মেথড চালু/বন্ধ ও রেট/চার্জ সেট করুন:';

  const rows = [
    [
      {
        text: settings.withdrawEnabled ? '🔴 পুরো উইথড্র বন্ধ করুন' : '🟢 পুরো উইথড্র চালু করুন',
        callback_data: 'adm_wd_toggle_all'
      }
    ],
    [
      {
        text: (nagadOn ? '✅ নগদ চালু' : '❌ নগদ বন্ধ'),
        callback_data: 'adm_wd_m_nagad'
      },
      {
        text: (bkashOn ? '✅ বিকাশ চালু' : '❌ বিকাশ বন্ধ'),
        callback_data: 'adm_wd_m_bkash'
      }
    ],
    [
      {
        text: (rechargeOn ? '✅ রিচার্জ চালু' : '❌ রিচার্জ বন্ধ'),
        callback_data: 'adm_wd_m_recharge'
      },
      {
        text: '🎯 শুধু একটি মেথড চালু',
        callback_data: 'adm_wd_only_menu'
      }
    ],
    [
      { text: '💵 সর্বনিম্ন উইথড্র সেট', callback_data: 'adm_set_min_wd' },
      { text: '📉 চার্জ % সেট', callback_data: 'adm_set_wd_fee' }
    ],
    [
      { text: '💵 মিনিমাম -10 Tk', callback_data: 'adm_minwd_m10' },
      { text: '💵 মিনিমাম +10 Tk', callback_data: 'adm_minwd_p10' }
    ],
    [
      { text: '📉 চার্জ -1%', callback_data: 'adm_wdfee_m1' },
      { text: '📉 চার্জ +1%', callback_data: 'adm_wdfee_p1' }
    ],
    [
      { text: '📱 ফোন শর্ত: ' + (settings.withdrawRequirePhone ? 'চালু' : 'বন্ধ'), callback_data: 'adm_wd_phone_toggle' },
      { text: '👥 রেফার শর্ত: ' + (settings.withdrawRequireReferrals ? 'চালু' : 'বন্ধ'), callback_data: 'adm_wd_ref_toggle' }
    ],
    [
      { text: '🔢 মিনিমাম রেফার (' + Number(settings.withdrawMinReferrals || 0) + ')', callback_data: 'adm_wd_ref_min' },
      { text: '🔙 ব্যাক', callback_data: 'aback' }
    ]
  ];

  if (isEdit) {
    return ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } })
      .catch(() => ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } }));
  }
  return ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } });
}

function showSingleMethodOnlyPanel(ctx, isEdit = false) {
  const text =
    '🎯 *শুধু একটি মেথড চালু করুন*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    'নিচের যেকোনো একটি বাটনে চাপ দিলে উইথড্র চালু হবে এবং শুধু ওই মেথডটিই সক্রিয় থাকবে:';

  const rows = [
    [{ text: '📲 শুধু নগদ চালু', callback_data: 'adm_wd_only_nagad' }],
    [{ text: '💗 শুধু বিকাশ চালু', callback_data: 'adm_wd_only_bkash' }],
    [{ text: '📱 শুধু মোবাইল রিচার্জ চালু', callback_data: 'adm_wd_only_recharge' }],
    [{ text: '🔙 উইথড্র সেটিংসে ফিরুন', callback_data: 'adm_wd_settings_edit' }]
  ];

  if (isEdit) {
    return ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } })
      .catch(() => ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } }));
  }
  return ctx.reply(text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: rows } });
}

bot.action('adm_wd_phone_toggle', async ctx => {
  if (!(await ensureAdminAction(ctx))) return;
  settings.withdrawRequirePhone = !settings.withdrawRequirePhone;
  saveSettings();
  try { await ctx.answerCbQuery('ফোন শর্ত আপডেট হয়েছে'); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});
bot.action('adm_wd_ref_toggle', async ctx => {
  if (!(await ensureAdminAction(ctx))) return;
  settings.withdrawRequireReferrals = !settings.withdrawRequireReferrals;
  saveSettings();
  try { await ctx.answerCbQuery('রেফার শর্ত আপডেট হয়েছে'); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});
bot.action('adm_wd_ref_min', async ctx => {
  if (!(await ensureAdminAction(ctx))) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'withdraw_min_referrals';
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('উইথড্র করতে ন্যূনতম কতজন রেফার লাগবে? শুধু পূর্ণ সংখ্যা লিখুন।');
});

// ===== SESSION MUST COME FIRST =====
bot.use(session());

// ===== PROFILE TOP FIX =====
bot.use(async (ctx, next) => {
  try {
    const txt = ctx.message && ctx.message.text ? ctx.message.text.trim() : '';
    if (txt === '👤 প্রোফাইল') {
      const uid = String(ctx.from && ctx.from.id ? ctx.from.id : '');
      if (uid && (Number(uid) === Number(ADMIN_ID) || users[uid])) {
        await showProfile(ctx);
        return;
      }
    }
  } catch (e) {
    console.log('Profile top error:', e.message);
  }
  return next();
});

bot.use(async (ctx, next) => {
  if (ctx.from && bannedUsers[String(ctx.from.id)] && !isAdmin(ctx)) {
    if (ctx.callbackQuery) { try { await ctx.answerCbQuery('আপনার অ্যাকাউন্টটি বন্ধ করা হয়েছে।', { show_alert: true }); } catch (e) {} }
    else if (ctx.chat) await ctx.reply('⛔ আপনার অ্যাকাউন্টটি অ্যাডমিন দ্বারা বন্ধ করা হয়েছে।');
    return;
  }
  return next();
});

// GROUP BLOCK - গ্রুপে বট কাজ করবে না, শুধু প্রাইভেটে (chat_member ইভেন্ট বাদে)
bot.use(async (ctx, next) => {
  try {
    if (ctx.updateType === 'chat_member') return next();
    if (ctx.chat && ctx.chat.type !== 'private') {
      return;
    }
  } catch (e) {}
  return next();
});

// ===== CHECK CHANNEL MEMBERSHIP =====
async function checkMemberInChannel(ctx, channelChatId, userId) {
  try {
    if (!channelChatId) return false;
    const member = await ctx.telegram.getChatMember(channelChatId, Number(userId));
    return ['member', 'administrator', 'creator'].includes(member.status);
  } catch (e) {
    console.log('Channel membership check error:', channelChatId, e.message);
    return false;
  }
}

async function isJoinedChannel(ctx, userId) {
  return checkMemberInChannel(ctx, FORCE_CHANNEL, userId);
}

// ENFORCE MANDATORY CHANNEL VERIFICATION BEFORE ANY USER FEATURE
bot.use(async (ctx, next) => {
  try {
    if (ctx.updateType === 'chat_member') return next();
    if (!ctx.from || isAdmin(ctx)) return next();

    const uid = String(ctx.from.id);
    const isStartCmd = ctx.message && ctx.message.text && /^\/start(\s|$)/i.test(ctx.message.text.trim());
    const isCheckJoinCb = ctx.callbackQuery && ctx.callbackQuery.data === 'check_join';
    const isOwnContact = ctx.message && ctx.message.contact && String(ctx.message.contact.user_id || '') === uid;
    if (isStartCmd || isCheckJoinCb || isOwnContact) return next();

    const u = users[uid];
    const joined = await isJoinedChannel(ctx, uid);
    if (!joined || !u || u.verified !== true || !u.phone) {
      if (ctx.callbackQuery) {
        try { await ctx.answerCbQuery('আগে ভেরিফিকেশন সম্পন্ন করুন!', { show_alert: true }); } catch (e) {}
      }
      return sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
    }
  } catch (e) {
    console.log('Mandatory verification middleware error:', e.message);
    return;
  }
  return next();
});

async function sendPremiumWelcomeAndJoinPrompt(ctx, firstName) {
  const safeName = firstName || 'সম্মানিত ইউজার';
  return ctx.reply(
    '👑✨ *INCOME HOUSE BD — PREMIUM BOT* ✨👑\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👋 স্বাগতম *' + safeName + '*! আপনাকে আমাদের বটে আন্তরিক স্বাগতম।\n\n' +
    '💎 এখানে আপনি সহজেই মাইক্রো টাস্ক, রেফার ও জিমেইল কাজের মাধ্যমে আয় করতে পারবেন।\n\n' +
    '📢 *অফিশিয়াল চ্যানেল:* `' + FORCE_CHANNEL + '`\n' +
    '🛠 *অফিশিয়াল সাপোর্ট:* `' + SUPPORT_USERNAME + '`\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '🔒 প্রতিবার /start করার পর আগে চ্যানেল জয়েন ও নিজের ফোন নম্বর ভেরিফাই করতে হবে। দুটো ধাপ শেষ না হওয়া পর্যন্ত বটের কোনো কাজ বা রেফার গণনা চালু হবে না।\n\n👇 প্রথমে চ্যানেলে জয়েন করে যাচাই করুন, এরপর নিজের Telegram contact শেয়ার করুন:',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '📢 চ্যানেল (' + FORCE_CHANNEL + ')', url: FORCE_CHANNEL_URL },
            { text: '💬 সাপোর্ট (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL }
          ],
          [
            { text: '🔐 যাচাই করুন', callback_data: 'check_join' }
          ]
        ]
      }
    }
  );
}

// ===== REGISTER USER ONLY AFTER CHANNEL + PHONE VERIFICATION =====
async function completeUserStart(ctx, userId, firstName, refId) {
  const id = String(userId);
  const u = ensureUserObj(id, firstName);
  u.verified = true;
  if (firstName) u.name = firstName;

  // Referral is credited exactly once, only after the invited user has completed verification.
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
        '🎉 নতুন রেফার ভেরিফাই সম্পন্ন করেছে!\n\n👤 নতুন ইউজার: ' + (firstName || 'User') +
        '\n🎁 রেফার বোনাস: ' + formatTk(bonus) + ' টাকা' +
        '\n💰 বর্তমান ব্যালেন্স: ' + formatTk(referrer.balance) + ' টাকা');
    } catch (e) { console.log('Refer notify error:', e.message); }
  }

  save('users.json', users);
  return ctx.reply(
    '✅ *ভেরিফিকেশন সফল!*\n━━━━━━━━━━━━━━━━━━━━\n👑 *' + (settings.botName || 'Premium Earn BD') + '*\n' +
    (settings.welcomeMessage || 'স্বাগতম! নিচের মেনু থেকে কাজ বেছে নিন।') + '\n\n💰 বর্তমান ব্যালেন্স: *' +
    formatTk(u.balance || 0) + ' Tk*\n👇 নিচের মেনু থেকে বেছে নিন:',
    { parse_mode: 'Markdown', ...mainKb() }
  );
}

// ===== START: EVERY START REQUIRES FRESH CHANNEL + PHONE CHECK =====
bot.start(async (ctx) => {
  if (!ctx.session) ctx.session = {};
  const id = String(ctx.from.id);
  let refId = null;
  if (ctx.startPayload) refId = String(ctx.startPayload).trim();
  else if (ctx.message && ctx.message.text) {
    const parts = ctx.message.text.trim().split(/\s+/);
    if (parts.length > 1) refId = String(parts[1]).trim();
  }
  if (isAdmin(ctx)) return completeUserStart(ctx, id, ctx.from.first_name, refId);

  const u = ensureUserObj(id, ctx.from.first_name);
  // Every /start deliberately re-opens the verification gate.
  u.verified = false;
  if (!u.referredBy && refId && refId !== id && users[refId]) u.pendingReferrer = refId;
  save('users.json', users);
  return sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
});

// ===== STEP 1: CHANNEL MEMBERSHIP =====
bot.action('check_join', async (ctx) => {
  try { await ctx.answerCbQuery('চ্যানেল যাচাই করা হচ্ছে...'); } catch (e) {}
  const id = String(ctx.from.id);
  const joined = await isJoinedChannel(ctx, id);
  if (!joined) {
    return ctx.reply('❌ এখনো ' + FORCE_CHANNEL + ' চ্যানেলে জয়েন পাওয়া যায়নি। আগে চ্যানেলে জয়েন করে আবার যাচাই করুন।', {
      reply_markup: { inline_keyboard: [
        [{ text: '📢 চ্যানেলে জয়েন করুন', url: FORCE_CHANNEL_URL }],
        [{ text: '🔐 আবার যাচাই করুন', callback_data: 'check_join' }]
      ] }
    });
  }
  return ctx.reply('✅ চ্যানেল ভেরিফাই হয়েছে। এখন নিচের বাটনে চাপ দিয়ে নিজের Telegram ফোন নম্বর শেয়ার করুন।', {
    reply_markup: { keyboard: [
      [{ text: '📱 নিজের ফোন নম্বর শেয়ার করুন', request_contact: true }]
    ], resize_keyboard: true, one_time_keyboard: true }
  });
});

// ===== STEP 2: CONTACT / PHONE VERIFICATION =====
bot.on('contact', async (ctx) => {
  const contact = ctx.message && ctx.message.contact;
  const uid = String(ctx.from.id);
  if (!contact || String(contact.user_id || '') !== uid) {
    return ctx.reply('❌ দয়া করে নিজের Telegram ফোন নম্বর শেয়ার করুন।');
  }

  const normalizedPhone = String(contact.phone_number || '').replace(/[^0-9+]/g, '');
  if (!normalizedPhone) {
    return ctx.reply('❌ ফোন নম্বর সঠিকভাবে পাওয়া যায়নি।');
  }

  const existingOwner = phoneIndex[normalizedPhone];
  if (existingOwner && String(existingOwner) !== uid && !isAdmin(ctx)) {
    return ctx.reply('❌ এই ফোন নম্বরটি ইতিমধ্যে অন্য অ্যাকাউন্টে ব্যবহৃত হয়েছে।');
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
  if (u.phone) {
    return ctx.reply('✅ আপনার ফোন নম্বর ইতিমধ্যে ভেরিফাইড: `' + u.phone + '`', { parse_mode: 'Markdown', ...mainKb() });
  }
  return ctx.reply('📱 নিজের Telegram ফোন নম্বর শেয়ার করতে নিচের বাটনে চাপ দিন:', {
    reply_markup: {
      keyboard: [[{ text: '📱 নিজের ফোন নম্বর শেয়ার করুন', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  });
});

// ===== OPEN NEW GMAIL CREATOR FLOW (@gmail.com বাদে ইউজারনেম কপি) =====
async function openNewGmailCreator(ctx) {
  return ctx.reply(
    '📧 *ইমেইল টাস্ক*\n\nঅ্যাডমিনের দেওয়া বৈধ ইমেইল-সম্পর্কিত নির্দেশনা থাকলে সেটি অনুসরণ করে শুধু কাজের প্রুফ জমা দিন।\n\n⚠️ কোনো ইমেইল পাসওয়ার্ড, OTP বা ব্যক্তিগত লগইন তথ্য এখানে পাঠাবেন না।',
    { parse_mode: 'Markdown', ...mainKb() }
  );
}

bot.hears('📧 ইমেইল টাস্ক', (ctx) => openNewGmailCreator(ctx));

bot.action('regen_new_gmail', async (ctx) => {
  try { await ctx.answerCbQuery('পরিবর্তন হচ্ছে...'); } catch (e) {}
  return openNewGmailCreator(ctx);
});

bot.action('cancel_new_gmail', async (ctx) => {
  try { await ctx.answerCbQuery('বাতিল করা হয়েছে'); } catch (e) {}
  const draft = ctx.session && ctx.session.generatedNewGmail;
  await safeDeleteMessage(
    ctx,
    ctx.chat && ctx.chat.id,
    (draft && draft.messageId) || (ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id)
  );
  if (ctx.session) ctx.session.generatedNewGmail = null;
  return ctx.reply('❌ ইমেইল টাস্ক সেল বাতিল করা হয়েছে।', mainKb());
});

bot.action('confirm_new_gmail_created', async (ctx) => {
  try { await ctx.answerCbQuery('এই পুরোনো ফ্লো বন্ধ আছে।', { show_alert: true }); } catch (e) {}
  return ctx.reply('📧 ইমেইল টাস্কে কোনো পাসওয়ার্ড বা লগইন তথ্য সংগ্রহ করা হয় না।', mainKb());
});

bot.hears('📋 মাইক্রো টাস্ক', (ctx) => {
  const rawBtns = CATS.map((c, i) => ({ text: c, callback_data: 'u' + (i + 1) }));
  return ctx.reply('✨ প্রিমিয়াম টাস্ক ✨\n👇 ক্যাটাগরি বাছো:', {
    reply_markup: { inline_keyboard: toTwoColumns(rawBtns) }
  });
});

bot.hears('💰 ব্যালেন্স', (ctx) => {
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  return ctx.reply('💰 ব্যালেন্স: ' + formatTk(u.balance || 0) + ' টাকা');
});

bot.hears('👥 রেফার', async (ctx) => {
  const botUsername = await getBotUsername(ctx);
  const bonus = formatTk(settings.referBonus || 0);
  const link = 'https://t.me/' + botUsername + '?start=' + ctx.from.id;
  return ctx.reply(
    '👥 রেফার লিংক:\n' + link + '\n\n🎁 প্রতি রেফারে ' + bonus + ' টাকা'
  );
});

bot.hears('🛠 সাপোর্ট', (ctx) => {
  return ctx.reply(
    '🛠 সাপোর্ট\n\nযেকোনো প্রশ্ন, সমস্যা বা সাহায্যের জন্য যোগাযোগ করো:\n📢 চ্যানেল: ' + FORCE_CHANNEL + '\n👉 সাপোর্ট: ' + SUPPORT_USERNAME + '\n\nনিচের বাটনে চাপ দিয়ে সরাসরি মেসেজ পাঠাও অথবা প্রশ্নটা লিখে পাঠাও।',
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: '💬 সাপোর্ট (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL },
            { text: '📢 চ্যানেল (' + FORCE_CHANNEL + ')', url: FORCE_CHANNEL_URL }
          ]
        ]
      }
    }
  );
});

bot.hears('💸 উইথড্র', (ctx) => {
  if (!settings.withdrawEnabled) {
    return ctx.reply('⛔ বর্তমানে উইথড্র অপশন সাময়িকভাবে বন্ধ আছে। পরে আবার চেষ্টা করুন।');
  }

  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const reqMsg = getWithdrawRequirementMessage(ctx.from.id, u);
  if (reqMsg) {
    return ctx.reply('⚠️ উইথড্র শর্ত পূরণ হয়নি:\n' + reqMsg);
  }

  const activeMethodBtns = [];
  if (isMethodEnabled('nagad')) {
    activeMethodBtns.push({ text: '📲 নগদ', callback_data: 'wd_nagad' });
  }
  if (isMethodEnabled('bkash')) {
    activeMethodBtns.push({ text: '💗 বিকাশ', callback_data: 'wd_bkash' });
  }
  if (!activeMethodBtns.length && !isMethodEnabled('recharge')) {
    return ctx.reply('⛔ বর্তমানে কোনো উইথড্র মেথড চালু নেই। পরে আবার চেষ্টা করুন।');
  }

  const bal = roundMoney(u.balance || 0);
  const minWd = roundMoney(settings.minWithdraw || 30);
  const sample = calcNetWithdraw(minWd);

  if (bal < minWd) {
    return ctx.reply(
      '❌ ব্যালেন্স: ' + formatTk(bal) + ' টাকা\n' +
      'সর্বনিম্ন: ' + formatTk(minWd) + ' টাকা\n' +
      formatTk(minWd) + ' টাকায় পাবা ' + formatTk(sample.net) + ' টাকা (' + sample.feePct + '% চার্জ)'
    );
  }

  const rows = [];
  if (activeMethodBtns.length) rows.push(activeMethodBtns);
  if (isMethodEnabled('recharge')) {
    rows.push([{ text: '📱 মোবাইল রিচার্জ', callback_data: 'wd_recharge' }]);
  }

  return ctx.reply(
    '💸 উইথড্র\n💰 ব্যালেন্স: ' + formatTk(bal) + ' টাকা\n' +
    '📋 সর্বনিম্ন: ' + formatTk(minWd) + ' টাকা | 📉 চার্জ: ' + sample.feePct + '%\n👇 মেথড বাছো:',
    {
      reply_markup: {
        inline_keyboard: rows
      }
    }
  );
});

bot.hears('🎬 অ্যাড দেখুন', (ctx) => {
  if (!ads.length) return ctx.reply('এখন কোনো অ্যাড নাই।');
  let ad = ads[0];
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingAd = ad.id;
  return ctx.reply('🎬 ' + ad.title + '\n💰 পাবা: ' + formatTk(ad.reward) + ' টাকা\n\nলিংকে গিয়ে দেখো, স্ক্রিনশট পাঠাও', {
    reply_markup: { inline_keyboard: [[{ text: '🔗 অ্যাড দেখো', url: ad.link }]] }
  });
});

function buildAdminMainKeyboard() {
  const catBtns = CATS.map((c, i) => ({ text: c, callback_data: 'a' + (i + 1) }));
  const rows = toTwoColumns(catBtns);
  rows.push([
    { text: '➕ নতুন টাস্ক তৈরি', callback_data: 'quick_task_add' },
    { text: '💸 উইথড্র লিস্ট', callback_data: 'awd' }
  ]);
  rows.push([
    { text: '⚙️ উইথড্র সেটিংস', callback_data: 'adm_wd_settings' },
    { text: '📢 সব ইউজারকে SMS', callback_data: 'adm_broadcast_sms' }
  ]);
  rows.push([
    { text: '🎁 Refer Bonus', callback_data: 'arefer' },
    { text: '🎬 অ্যাড লিস্ট', callback_data: 'aad' }
  ]);
  rows.push([
    { text: '📊 রিপোর্ট', callback_data: 'arep' },
    { text: '🏆 লিডারবোর্ড বোনাস', callback_data: 'leader_bonus_panel' }
  ]);
  rows.push([
    { text: '🎟 গিফট কোড', callback_data: 'gift_admin' },
    { text: '👤 ইউজার নিয়ন্ত্রণ', callback_data: 'user_admin' }
  ]);
  rows.push([{ text: '✏️ বট নাম/স্বাগতম', callback_data: 'bot_text_settings' }]);
  rows.push([{ text: '🚪 অ্যাডমিন লগআউট', callback_data: 'admin_logout' }]);
  return { inline_keyboard: rows };
}

bot.command('adminlogin', async (ctx) => {
  if (!ctx.session) ctx.session = {};
  if (!process.env.ADMIN_PASSWORD) return ctx.reply('ADMIN_PASSWORD .env ফাইলে সেট করা নেই।');
  ctx.session.waitingAdminPassword = true;
  return ctx.reply('🔐 অ্যাডমিন পাসওয়ার্ড পাঠান।');
});

bot.command('admin', (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('🔐 আগে /adminlogin দিয়ে পাসওয়ার্ড যাচাই করুন।');
  return ctx.reply('🛠 অ্যাডমিন প্যানেল\n👇 ক্যাটাগরি বা অপশন বাছো:', { reply_markup: buildAdminMainKeyboard() });
});

bot.action('admin_logout', async ctx => {
  if (!isAdmin(ctx)) return;
  delete adminSessions[String(ctx.from.id)];
  save('admin-sessions.json', adminSessions);
  if (ctx.session) ctx.session.passwordAdmin = false;
  try { await ctx.answerCbQuery('লগআউট হয়েছে'); } catch (e) {}
  return ctx.reply('✅ অ্যাডমিন লগআউট সম্পন্ন।');
});

bot.command('adminlogout', async (ctx) => {
  delete adminSessions[String(ctx.from.id)];
  save('admin-sessions.json', adminSessions);
  if (ctx.session) ctx.session.passwordAdmin = false;
  return ctx.reply('✅ অ্যাডমিন লগআউট সম্পন্ন।');
});

bot.command('addad', (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('❌ তুমি অ্যাডমিন না!');
  let parts = ctx.message.text.replace('/addad', '').trim().split('|');
  if (parts.length < 3) return ctx.reply('এইভাবে: /addad নাম | টাকা | লিংক');
  let nid = ads.length ? Math.max(...ads.map(x => x.id)) + 1 : 1;
  ads.push({ id: nid, title: parts[0].trim(), reward: roundMoney(parts[1]), link: parts[2].trim() });
  save('ads.json', ads);
  return ctx.reply('✅ অ্যাড যোগ হইছে');
});

// ===== BROADCAST SMS TO ALL USERS =====
async function sendBroadcastToAllUsers(ctx, messageText) {
  const userIds = Object.keys(users || {});
  if (!userIds.length) {
    return ctx.reply('❌ বটে এখনো কোনো ইউজার নেই।');
  }

  const statusMsg = await ctx.reply('📢 মোট ' + userIds.length + ' জন ইউজারকে SMS পাঠানো শুরু হয়েছে...');
  let sentCount = 0;
  let failedCount = 0;

  for (const uid of userIds) {
    try {
      await ctx.telegram.sendMessage(
        uid,
        '📢 *অ্যাডমিন বার্তা*\n━━━━━━━━━━━━━━━━━━━━━━\n' + messageText,
        { parse_mode: 'Markdown' }
      );
      sentCount++;
    } catch (e) {
      failedCount++;
    }
    await new Promise(resolve => setTimeout(resolve, 45));
  }

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, statusMsg && statusMsg.message_id);
  return ctx.reply(
    '✅ SMS ব্রডকাস্ট সম্পন্ন হয়েছে!\n\n' +
    '📤 সফলভাবে পৌঁছেছে: *' + sentCount + '* জনকে\n' +
    '⚠️ ব্যর্থ/ব্লকড: *' + failedCount + '* জন',
    { parse_mode: 'Markdown' }
  );
}

// ===== USER PICKS CATEGORY IN NEW JOB POST =====
bot.action(/^jp_cat_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10) - 1;
  const cat = CATS[catIdx];
  if (!cat || !POSTABLE_CATS.includes(cat)) return;

  if (!ctx.session) ctx.session = {};
  ctx.session.jobPostFlow = {
    step: 'wait_package_select',
    cat: cat,
    pkg: null,
    photo: null,
    link: null
  };

  const catPkgs = getPackagesForCat(cat);
  const pkgBtns = catPkgs.map((p, i) => ({
    text: p.label,
    callback_data: 'jp_pick_' + (catIdx + 1) + '_' + i
  }));

  return ctx.reply(
    '📝 *নিউ জব পোস্ট — ' + cat + '*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '👇 কত টাকার কয়টা নিতে চান, বাটন সিলেক্ট করুন:',
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: toTwoColumns(pkgBtns) }
    }
  );
});

// ===== USER PICKS PACKAGE =====
bot.action(/^jp_pick_(\d+)_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10);
  const pkgIdx = parseInt(ctx.match[2], 10);
  const cat = CATS[catIdx - 1] || (ctx.session && ctx.session.jobPostFlow && ctx.session.jobPostFlow.cat) || '📢 চ্যানেল জয়েন';
  const catPkgs = getPackagesForCat(cat);
  const pkg = catPkgs[pkgIdx];
  if (!pkg) return;

  if (!ctx.session) ctx.session = {};
  ctx.session.jobPostFlow = {
    step: 'wait_payment_screenshot',
    cat: cat,
    pkg: pkg,
    photo: null,
    link: null
  };

  return ctx.reply(
    '✅ ক্যাটাগরি: *' + cat + '*\n' +
    '📦 প্যাকেজ: *' + pkg.label + '*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '💗 *বিকাশ (সেন্ড মানি — ট্যাপ করে কপি করুন):*\n`' + settings.bkashNumber + '`\n\n' +
    '📲 *নগদ (সেন্ড মানি — ট্যাপ করে কপি করুন):*\n`' + settings.nagadNumber + '`\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '১. উপরের নাম্বারে *' + formatTk(pkg.amount) + ' টাকা* সেন্ড মানি করুন।\n' +
    '২. পেমেন্টের **স্ক্রিনশট** এখানে পাঠান।\n' +
    '৩. এরপর আপনার কাজের লিংক (যেমন চ্যানেল/ফেসবুক লিংক) দিন।',
    { parse_mode: 'Markdown' }
  );
});

// ===== ADMIN: WITHDRAW SETTINGS ACTIONS =====
bot.action('adm_wd_settings', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, false);
});

bot.action('adm_wd_settings_edit', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});

bot.action('adm_wd_toggle_all', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  settings.withdrawEnabled = !settings.withdrawEnabled;
  saveSettings();
  try { await ctx.answerCbQuery(settings.withdrawEnabled ? 'উইথড্র চালু করা হয়েছে' : 'উইথড্র বন্ধ করা হয়েছে'); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});

bot.action(/^adm_wd_m_(nagad|bkash|recharge)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const key = ctx.match[1];
  if (!settings.withdrawMethods || typeof settings.withdrawMethods !== 'object') {
    settings.withdrawMethods = { nagad: true, bkash: true, recharge: true };
  }
  settings.withdrawMethods[key] = !settings.withdrawMethods[key];
  saveSettings();
  try { await ctx.answerCbQuery('মেথড স্ট্যাটাস আপডেট হয়েছে'); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});

bot.action('adm_wd_only_menu', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showSingleMethodOnlyPanel(ctx, true);
});

bot.action(/^adm_wd_only_(nagad|bkash|recharge)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  const target = ctx.match[1];
  settings.withdrawEnabled = true;
  settings.withdrawMethods = {
    nagad: target === 'nagad',
    bkash: target === 'bkash',
    recharge: target === 'recharge'
  };
  saveSettings();
  const labelMap = { nagad: 'শুধু নগদ', bkash: 'শুধু বিকাশ', recharge: 'শুধু মোবাইল রিচার্জ' };
  try { await ctx.answerCbQuery(labelMap[target] + ' চালু হয়েছে'); } catch (e) {}
  return showWithdrawSettingsPanel(ctx, true);
});

bot.action('adm_set_min_wd', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'min_withdraw';
  return ctx.reply(
    '💵 নতুন সর্বনিম্ন উইথড্র পরিমাণ কত টাকা সেট করতে চান?\n\n' +
    'শুধু সংখ্যা লিখুন (যেমন: 30, 50, 60, 70)\nবর্তমান: *' + formatTk(settings.minWithdraw) + ' টাকা*',
    { parse_mode: 'Markdown' }
  );
});

bot.action('adm_set_wd_fee', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'withdraw_fee_pct';
  return ctx.reply(
    '📉 নতুন উইথড্র ও রিচার্জ চার্জ হার কত % সেট করতে চান?\n\n' +
    'শুধু সংখ্যা লিখুন (যেমন: 15 বা 10 বা 5)\nবর্তমান: *' + formatTk(settings.withdrawFeePercent) + '%*',
    { parse_mode: 'Markdown' }
  );
});

bot.action(/^adm_minwd_([mp])(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2], 10);
  settings.minWithdraw = Math.max(1, roundMoney(Number(settings.minWithdraw || 30) + sign * val));
  saveSettings();
  return showWithdrawSettingsPanel(ctx, true);
});

bot.action(/^adm_wdfee_([mp])(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2], 10);
  const nextPct = Number(settings.withdrawFeePercent || 15) + sign * val;
  settings.withdrawFeePercent = Math.min(99, Math.max(0, roundMoney(nextPct)));
  saveSettings();
  return showWithdrawSettingsPanel(ctx, true);
});

// ===== ADMIN: BROADCAST SMS TRIGGER =====
bot.action('adm_broadcast_sms', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'broadcast_sms';
  const totalUsers = Object.keys(users || {}).length;
  return ctx.reply(
    '📢 *সব ইউজারকে SMS পাঠান*\n━━━━━━━━━━━━━━━━━━━━━━\n' +
    'মোট ইউজার: *' + totalUsers + '* জন\n\n' +
    'যে মেসেজটি সবাইকে পাঠাতে চান তা লিখে পাঠান:',
    { parse_mode: 'Markdown' }
  );
});

// ===== ADMIN: NEW JOB POST CONTROLS & PER-CATEGORY PACKAGES =====
bot.action('adm_jp_panel_back', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showNewJobPostAdminPanel(ctx, true);
});

bot.action(/^adm_jp_cat_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10);
  return showSpecificCategoryPackagePanel(ctx, catIdx, false);
});

bot.action(/^adm_cp_add_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10);
  const cat = CATS[catIdx - 1];
  if (!cat) return;

  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'cp_add_' + catIdx;
  return ctx.reply(
    '➕ *' + cat + '* বাটনে নতুন প্যাকেজ যোগ করুন:\n\n' +
    'এইভাবে পাঠান:\n`বাটনের লেখা | টাকা | কাজের সংখ্যা`\n\n' +
    'যেমন:\n`100 টাকার 180 টা | 100 | 180`',
    { parse_mode: 'Markdown' }
  );
});

bot.action(/^adm_cp_edit_(\d+)_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10);
  const pkgIdx = parseInt(ctx.match[2], 10);
  const cat = CATS[catIdx - 1];
  const pkgs = getPackagesForCat(cat);
  const p = pkgs[pkgIdx];
  if (!cat || !p) return;

  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'cp_edit_' + catIdx + '_' + pkgIdx;
  return ctx.reply(
    '✏️ *' + cat + '* — প্যাকেজ এডিট করুন (বর্তমান: *' + p.label + '*):\n\n' +
    'এইভাবে পাঠান:\n`বাটনের লেখা | টাকা | কাজের সংখ্যা`\n\n' +
    'যেমন:\n`100 টাকার 120 টা | 100 | 120`',
    { parse_mode: 'Markdown' }
  );
});

bot.action(/^adm_cp_del_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const catIdx = parseInt(ctx.match[1], 10);
  const cat = CATS[catIdx - 1];
  if (!cat) return;

  const pkgs = getPackagesForCat(cat);
  if (pkgs.length <= 1) {
    return ctx.reply('❌ *' + cat + '* বাটনে অন্তত ১টি প্যাকেজ থাকতে হবে।', { parse_mode: 'Markdown' });
  }
  pkgs.pop();
  settings.categoryPackages[cat] = pkgs;
  saveSettings();
  await ctx.reply('🗑️ *' + cat + '* থেকে শেষ প্যাকেজটি মুছে ফেলা হয়েছে।', { parse_mode: 'Markdown' });
  return showSpecificCategoryPackagePanel(ctx, catIdx, false);
});

bot.action('adm_set_bkash', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'bkash';
  return ctx.reply('💗 নতুন বিকাশ নাম্বার লিখে পাঠান (বর্তমান: `' + settings.bkashNumber + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_set_nagad', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'nagad';
  return ctx.reply('📲 নতুন নগদ নাম্বার লিখে পাঠান (বর্তমান: `' + settings.nagadNumber + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_set_ureward', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'ureward';
  return ctx.reply('🎁 কাজ করলে ইউজার প্রতি কাজে কত টাকা পাবে? সংখ্যা লিখে পাঠান (বর্তমান: `' + formatTk(settings.userTaskRewardRate) + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_jp_list', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const list = jobPostSubmissions.filter(x => x.status === 'pending');
  if (!list.length) return ctx.reply('📥 এখন কোনো পেন্ডিং নিউ জব পোস্ট রিকোয়েস্ট নেই।');
  for (const sub of list.slice(0, 10)) {
    await ctx.telegram.sendPhoto(ctx.from.id, sub.photo, {
      caption: buildJobPostAdminCaption(sub),
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Approve', callback_data: 'jpok_' + sub.id },
            { text: '❌ Reject', callback_data: 'jprj_' + sub.id }
          ]
        ]
      }
    });
  }
});

bot.action(/^jpok_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  const subId = ctx.match[1];
  const sub = jobPostSubmissions.find(x => String(x.id) === String(subId));
  if (!sub || sub.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  sub.status = 'approved';
  save('job_post_submissions.json', jobPostSubmissions);

  const nid = tasks.length ? Math.max(...tasks.map(x => x.id)) + 1 : 1;
  const userReward = roundMoney(settings.userTaskRewardRate || 0.5);
  const taskLimit = clampLimit(sub.qty || 50);

  tasks.push({
    id: nid,
    cat: sub.cat || '📢 চ্যানেল জয়েন',
    name: sub.cat + ' (' + sub.packageLabel + ') #' + nid,
    price: userReward,
    link: sub.link,
    limit: taskLimit,
    completedCount: 0
  });
  save('tasks.json', tasks);

  try {
    await ctx.telegram.sendMessage(
      sub.userId,
      '✅ আপনার জব পোস্টটি অ্যাপ্রুভ হয়েছে এবং বটে যোগ করা হয়েছে!\n\n' +
      '📂 ক্যাটাগরি: ' + sub.cat + '\n' +
      '📦 প্যাকেজ: ' + sub.packageLabel + '\n' +
      '🔗 লিংক: ' + sub.link + '\n' +
      '🔢 লিমিট: ' + taskLimit + 'টি'
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('✅ Approve হয়েছে! কাজটি বটের টাস্ক লিস্টে যোগ হয়ে গেছে।');
});

bot.action(/^jprj_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  const subId = ctx.match[1];
  const sub = jobPostSubmissions.find(x => String(x.id) === String(subId));
  if (!sub || sub.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  sub.status = 'rejected';
  save('job_post_submissions.json', jobPostSubmissions);

  try {
    await ctx.telegram.sendMessage(
      sub.userId,
      '❌ আপনার জব পোস্ট রিকোয়েস্টটি রিজেক্ট করা হয়েছে (ভুল টাকা বা ভুল তথ্য)।\n\n📂 ক্যাটাগরি: ' + sub.cat + '\n📦 প্যাকেজ: ' + sub.packageLabel + '\n🔗 লিংক: ' + sub.link
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('❌ রিকোয়েস্ট রিজেক্ট করা হয়েছে।');
});

// ===== ADMIN: NEW GMAIL CONTROL PANEL =====
function showNewGmailAdminPanel(ctx, isEdit = false) {
  const rate = formatTk(settings.newGmailRate || 12);
  const pendingCount = newGmails.filter(x => x.status === 'pending').length;
  const text =
    '📧 ইমেইল টাস্ক - অ্যাডমিন কন্ট্রোল\n\n' +
    '💰 বর্তমান ইমেইল টাস্ক রেট: ' + rate + ' টাকা\n' +
    '⏳ পেন্ডিং ইমেইল টাস্ক: ' + pendingCount + 'টি\n\n' +
    '👇 নিচ থেকে রেট কমাতে বা বাড়াতে পারেন:';

  const kb = {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '➖ 1 Tk', callback_data: 'ng_rate_m1' },
          { text: '➕ 1 Tk', callback_data: 'ng_rate_p1' }
        ],
        [
          { text: '➖ 5 Tk', callback_data: 'ng_rate_m5' },
          { text: '➕ 5 Tk', callback_data: 'ng_rate_p5' }
        ],
        [
          { text: '💰 রেট নিজে লিখে সেট', callback_data: 'set_new_gmail_rate' },
          { text: '📥 ইমেইল টাস্ক লিস্ট (' + pendingCount + ')', callback_data: 'new_gmail_list' }
        ],
        [
          { text: '🔙 ব্যাক', callback_data: 'aback' }
        ]
      ]
    }
  };

  if (isEdit) {
    return ctx.editMessageText(text, kb).catch(() => ctx.reply(text, kb));
  }
  return ctx.reply(text, kb);
}

// ===== USER: ক্যাটাগরি বাটন u1-u13 =====
bot.action(/^u([1-9]|10|11|12|13)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  if (cat === '📧 ইমেইল টাস্ক') {
    return openNewGmailCreator(ctx);
  }

  if (cat === '📝 নিউ জব পোস্ট') {
    return openNewJobPostView(ctx);
  }

  if (cat === '💼 মাইক্রো জব') {
    const mj = settings.microJob;
    const mjTaskId = 'mj_' + mj.jobId;

    if (hasUserDoneTask(ctx.from.id, mjTaskId)) {
      return ctx.reply('✅ তুমি বর্তমান মাইক্রো জবটি ইতিমধ্যে করে ফেলেছো!\nএকটি কাজ দ্বিতীয়বার করা যাবে না। নতুন কাজের জন্য অপেক্ষা করো।');
    }

    if (!ctx.session) ctx.session = {};
    ctx.session.waitingProof = mjTaskId;

    return ctx.reply(
      '💼 মাইক্রো জব\n\n📋 কাজের বিবরণ:\n' + mj.description +
      '\n\n💰 কাজের রেট: ' + formatTk(mj.rate) + ' টাকা' +
      '\n\n👇 নিচের লিংকে গিয়ে কাজটি করো এবং স্ক্রিনশট প্রুফ জমা দাও:',
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🔗 কাজের লিংক', url: mj.link },
              { text: '📸 প্রুফ জমা দাও', callback_data: 'mj_submit_proof' }
            ]
          ]
        }
      }
    );
  }

  let list = tasks.filter(x => x.cat === cat);
  if (!list.length) return ctx.reply('এই ক্যাটাগরিতে এখনো টাস্ক নাই। অ্যাডমিনকে বলো।');

  let available = list.filter(x => !hasUserDoneTask(ctx.from.id, x.id));
  if (!available.length) {
    return ctx.reply('✅ তুমি "' + cat + '" ক্যাটাগরির সব কাজ ইতিমধ্যে করে ফেলেছো!\nএকটি কাজ দ্বিতীয়বার করা যাবে না। নতুন কাজের জন্য অপেক্ষা করো।');
  }

  const rawBtns = available.map(x => {
    const lim = clampLimit(x.limit !== undefined ? x.limit : MAX_TASK_LIMIT);
    const label = hasLimitSystem(cat)
      ? x.name + ' - ' + formatTk(x.price) + ' টাকা (' + (x.completedCount || 0) + '/' + lim + ')'
      : x.name + ' - ' + formatTk(x.price) + ' টাকা';
    return { text: label, callback_data: 't' + x.id };
  });
  return ctx.reply('📂 ' + cat + '\n👇 টাস্ক বাছো (প্রতিটি কাজ একবারই করতে পারবে):', {
    reply_markup: { inline_keyboard: toTwoColumns(rawBtns) }
  });
});

bot.action('mj_submit_proof', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const mjTaskId = 'mj_' + settings.microJob.jobId;
  if (hasUserDoneTask(ctx.from.id, mjTaskId)) {
    return ctx.reply('⚠️ তুমি এই মাইক্রো জবের প্রুফ ইতিমধ্যে জমা দিয়েছো! দ্বিতীয়বার জমা দেওয়া যাবে না।');
  }
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = mjTaskId;
  return ctx.reply('📸 এখন মাইক্রো জব কাজের স্ক্রিনশট প্রুফটা পাঠাও:');
});

// ===== USER: টাস্ক বাটন =====
bot.action(/^t([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let task = tasks.find(x => x.id == ctx.match[1]);
  if (!task) return ctx.reply('❌ এই টাস্কটি শেষ হয়ে গেছে বা ডিলিট হয়ে গেছে।');

  if (hasUserDoneTask(ctx.from.id, task.id)) {
    return ctx.reply('⚠️ তুমি এই কাজটি ("' + task.name + '") ইতিমধ্যে করে ফেলেছো!\nএকই কাজ দ্বিতীয়বার করা যাবে না।');
  }

  const lim = clampLimit(task.limit !== undefined ? task.limit : MAX_TASK_LIMIT);

  if (task.cat === '📢 চ্যানেল জয়েন') {
    return ctx.reply(
      '📢 চ্যানেল জয়েন (অটো ব্যালেন্স)\n\n📌 ' + task.name +
      '\n💰 বোনাস: ' + formatTk(task.price) + ' টাকা' +
      '\n📊 লিমিট: ' + (task.completedCount || 0) + '/' + lim +
      '\n\n১. নিচের "🔗 চ্যানেল লিংক" বাটনে চাপ দিয়ে চ্যানেলে জয়েন করো' +
      '\n২. জয়েন করার পর "✅ জয়েন করেছি (অটো ব্যালেন্স)" বাটনে চাপ দাও' +
      '\n\n⚠️ চ্যানেলে জয়েন না করলে ব্যালেন্স অ্যাড হবে না এবং চ্যানেল লিভ নিলে টাকা কেটে নেওয়া হবে।',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔗 চ্যানেল লিংক', url: task.link }],
            [{ text: '✅ জয়েন করেছি (অটো ব্যালেন্স)', callback_data: 'auto_ch_' + task.id }]
          ]
        }
      }
    );
  }

  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = task.id;
  const limitInfo = hasLimitSystem(task.cat)
    ? '\n📊 লিমিট: ' + (task.completedCount || 0) + '/' + lim
    : '';
  return ctx.reply('✨ ' + task.cat + ' ✨\n\n📌 ' + task.name + '\n💰 প্রাইজ: ' + formatTk(task.price) + ' টাকা' + limitInfo + '\n\n1️⃣ লিংকে গিয়ে কাজ করো\n2️⃣ স্ক্রিনশট নাও\n3️⃣ প্রুফ জমা দাও\n\n⚠️ নোট: এই কাজটি একবারই করতে পারবে।', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🔗 কাজের লিংক', url: task.link },
          { text: '📸 প্রুফ জমা দাও', callback_data: 'p' + task.id }
        ]
      ]
    }
  });
});

// ===== AUTO VERIFY CHANNEL JOIN + TRACK FOR LEAVE DEDUCTION + LIMIT AUTO DELETE =====
bot.action(/^auto_ch_([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('চ্যানেল জয়েন চেক করা হচ্ছে...'); } catch (e) {}
  const taskId = ctx.match[1];
  const task = tasks.find(x => String(x.id) === String(taskId));
  if (!task) return ctx.reply('❌ এই চ্যানেল টাস্কটির লিমিট পূর্ণ হয়ে গেছে বা ডিলিট হয়ে গেছে।');

  if (hasUserDoneTask(ctx.from.id, task.id)) {
    return ctx.reply('⚠️ তুমি এই চ্যানেল জয়েনের বোনাস ইতিমধ্যে নিয়ে নিয়েছো! দ্বিতীয়বার ব্যালেন্স অ্যাড হবে না।');
  }

  const channelChatId = extractChannelChatId(task.link);
  if (!channelChatId) {
    return ctx.reply('❌ এই চ্যানেল লিংকটি অটো-চেক করা যাচ্ছে না। অ্যাডমিনকে বলো পাবলিক চ্যানেল লিংক দিতে এবং বটকে চ্যানেলে অ্যাডমিন করতে।');
  }

  const joined = await checkMemberInChannel(ctx, channelChatId, ctx.from.id);
  if (!joined) {
    return ctx.reply(
      '❌ তুমি এখনো চ্যানেলে জয়েন করোনি!\n\nআগে নিচের লিংক থেকে চ্যানেলে জয়েন করো, তারপর "✅ জয়েন করেছি (অটো ব্যালেন্স)" বাটনে চাপ দাও। চ্যানেলে জয়েন না করলে ব্যালেন্স অ্যাড হবে না।',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔗 চ্যানেল লিংক', url: task.link }],
            [{ text: '✅ জয়েন করেছি (অটো ব্যালেন্স)', callback_data: 'auto_ch_' + task.id }]
          ]
        }
      }
    );
  }

  const reward = roundMoney(task.price || 0);
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  u.balance = roundMoney(Number(u.balance || 0) + reward);
  u.totalEarned = roundMoney(Number(u.totalEarned || 0) + reward);
  markTaskDone(ctx.from.id, task.id, ctx.from.first_name);
  recordJoinedChannelTask(ctx.from.id, task, reward, channelChatId, ctx.from.first_name);

  const limitRes = incrementTaskLimitCount(task.id);
  if (limitRes.deleted) {
    const rLim = clampLimit(limitRes.task.limit !== undefined ? limitRes.task.limit : MAX_TASK_LIMIT);
    try {
      await ctx.telegram.sendMessage(
        ADMIN_ID,
        '🗑️ লিমিট পূর্ণ হওয়ায় অটো ডিলিট হয়েছে!\n\n📂 ' + limitRes.task.cat +
        '\n📌 ' + limitRes.task.name +
        '\n🔗 ' + limitRes.task.link +
        '\n✅ লিমিট: ' + rLim + '/' + rLim
      );
    } catch (e) {}
  }

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);

  return ctx.reply(
    '✅ চ্যানেল জয়েন ভেরিফাই সফল হয়েছে!\n\n📌 কাজ: ' + task.name +
    '\n💰 অটোমেটিক যোগ হয়েছে: ' + formatTk(reward) + ' টাকা' +
    '\n💰 তোমার বর্তমান ব্যালেন্স: ' + formatTk(u.balance) + ' টাকা' +
    '\n⚠️ চ্যানেল থেকে লিভ নিলে ' + formatTk(reward) + ' টাকা কেটে নেওয়া হবে।',
    mainKb()
  );
});

bot.action(/^p([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const taskId = parseInt(ctx.match[1], 10);
  const task = tasks.find(x => x.id === taskId);
  if (!task) return ctx.reply('❌ এই টাস্কটি শেষ হয়ে গেছে বা ডিলিট হয়ে গেছে।');
  if (task.cat === '📢 চ্যানেল জয়েন') {
    return ctx.reply('ℹ️ চ্যানেল জয়েনে কোনো প্রুফ লাগে না, চ্যানেলে জয়েন করলেই অটো ব্যালেন্স যোগ হয়।');
  }
  if (hasUserDoneTask(ctx.from.id, taskId)) {
    return ctx.reply('⚠️ তুমি এই কাজের প্রুফ ইতিমধ্যে জমা দিয়েছো বা কাজটি সম্পন্ন করেছো! দ্বিতীয়বার প্রুফ জমা দেওয়া যাবে না।');
  }
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = taskId;
  return ctx.reply('📸 এখন স্ক্রিনশটটা পাঠাও');
});

// ===== ADMIN: MICRO JOB PANEL =====
function showMicroJobAdminPanel(ctx, isEdit = false) {
  const mj = settings.microJob;
  const pendingCount = proofs.filter(x => x.cat === '💼 মাইক্রো জব' && x.status === 'pending').length;
  const text =
    '💼 মাইক্রো জব - অ্যাডমিন কন্ট্রোল\n\n' +
    '📝 বর্তমান কাজের বিবরণ:\n' + mj.description + '\n\n' +
    '🔗 বর্তমান লিংক:\n' + mj.link + '\n\n' +
    '💰 বর্তমান রেট: ' + formatTk(mj.rate) + ' টাকা\n' +
    '⏳ পেন্ডিং প্রুফ: ' + pendingCount + 'টি';

  const kb = {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📝 বিবরণ পরিবর্তন', callback_data: 'mj_edit_desc' },
          { text: '🔗 লিংক পরিবর্তন', callback_data: 'mj_edit_link' }
        ],
        [
          { text: '➖ 1 Tk', callback_data: 'mj_rate_m1' },
          { text: '➕ 1 Tk', callback_data: 'mj_rate_p1' }
        ],
        [
          { text: '➖ 5 Tk', callback_data: 'mj_rate_m5' },
          { text: '➕ 5 Tk', callback_data: 'mj_rate_p5' }
        ],
        [
          { text: '💰 রেট নিজে লিখে সেট', callback_data: 'mj_edit_rate' },
          { text: '📸 প্রুফ (' + pendingCount + ')', callback_data: 'proof_c1' }
        ],
        [
          { text: '🔄 নতুন জব চালু', callback_data: 'mj_reset_job' },
          { text: '🔙 ব্যাক', callback_data: 'aback' }
        ]
      ]
    }
  };

  if (isEdit) {
    return ctx.editMessageText(text, kb).catch(() => ctx.reply(text, kb));
  }
  return ctx.reply(text, kb);
}

// ===== ADMIN: ক্যাটাগরি বাটন a1-a13 =====
bot.action(/^a([1-9]|10|11|12|13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  if (cat === '📧 ইমেইল টাস্ক') {
    return showNewGmailAdminPanel(ctx, false);
  }

  if (cat === '📝 নিউ জব পোস্ট') {
    return showNewJobPostAdminPanel(ctx, false);
  }

  if (cat === '💼 মাইক্রো জব') {
    return showMicroJobAdminPanel(ctx, false);
  }

  let list = tasks.filter(x => x.cat === cat);
  let msg = '📂 ' + cat + ' (মোট ' + list.length + ' লিংক)\n\n';
  if (!list.length) msg += 'এখনো টাস্ক নাই।\n';
  list.forEach((x, idx) => {
    const lim = clampLimit(x.limit !== undefined ? x.limit : MAX_TASK_LIMIT);
    const limStr = hasLimitSystem(cat)
      ? '\n📊 লিমিট: ' + (x.completedCount || 0) + '/' + lim + ' (সর্বোচ্চ ' + MAX_TASK_LIMIT + ')'
      : '';
    msg += (idx + 1) + '. 📌 ' + x.name + '\n💰 ' + formatTk(x.price) + ' টাকা\n🔗 ' + x.link + limStr + '\n\n';
  });
  let code = 'c' + ctx.match[1];

  const adminButtons = [
    [
      { text: '➕ নতুন যোগ করো', callback_data: 'add_' + code },
      { text: '✏️ লিংক চেঞ্জ করো', callback_data: 'lnk_' + code }
    ],
    [
      { text: '💰 টাকা চেঞ্জ করো', callback_data: 'prc_' + code }
    ]
  ];

  if (hasLimitSystem(cat)) {
    adminButtons[1].push({ text: '📊 লিমিট চেঞ্জ করো', callback_data: 'lim_' + code });
  }

  if (cat !== '📢 চ্যানেল জয়েন') {
    adminButtons.push([
      { text: '📸 প্রুফ দেখুন', callback_data: 'proof_' + code },
      { text: '🔙 ব্যাক', callback_data: 'aback' }
    ]);
  } else {
    adminButtons.push([{ text: '🔙 ব্যাক', callback_data: 'aback' }]);
  }

  return ctx.reply(msg, { reply_markup: { inline_keyboard: adminButtons } });
});

// ===== ADMIN: NEW GMAIL RATE +/-, CUSTOM & QUEUE LIST & APPROVE/REJECT =====
bot.action(/^ng_rate_([mp])(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2], 10);
  settings.newGmailRate = Math.max(0, roundMoney(Number(settings.newGmailRate || 0) + sign * val));
  saveSettings();
  return showNewGmailAdminPanel(ctx, true);
});

bot.action('set_new_gmail_rate', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingNewGmailRate = true;
  return ctx.reply('💰 ইমেইল টাস্কের নতুন রেট কত টাকা করবা?\n\nশুধু সংখ্যাটা পাঠাও (যেমন: 15)\nবর্তমান রেট: ' + formatTk(settings.newGmailRate || 12) + ' টাকা');
});

bot.action('new_gmail_list', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const list = newGmails
    .filter(x => x.status === 'pending')
    .sort((a, b) => (a.serialNo || a.id) - (b.serialNo || b.id));
  if (!list.length) return ctx.reply('📥 এখন কোনো পেন্ডিং ইমেইল টাস্ক রিকোয়েস্ট নেই।');
  await ctx.reply('📥 পেন্ডিং ইমেইল টাস্ক লিস্ট (' + list.length + 'টি):');
  for (let g of list.slice(0, 10)) {
    const sl = g.serialNo || '?';
    await ctx.telegram.sendMessage(
      ctx.from.id,
      '🔢 সিরিয়াল #' + sl + '\n🆕 *নতুন ইমেইল টাস্ক রিকোয়েস্ট*\n\n' +
      '👤 নাম: ' + g.name + ' (`' + g.userId + '`)\n' +
      '🔐 পুরোনো লগইন তথ্য প্রদর্শন বন্ধ রাখা হয়েছে।\n' +
      '💰 রেট: ' + formatTk(g.rate) + ' টাকা\n' +
      '🕒 সময়: ' + g.time + '\n🆔 ID: ' + g.id,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve (' + formatTk(g.rate) + ' Tk)', callback_data: 'ngok_' + g.id },
              { text: '❌ Reject', callback_data: 'ngrj_' + g.id }
            ]
          ]
        }
      }
    );
  }
});

bot.action(/^ngok_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  const gid = ctx.match[1];
  const g = newGmails.find(x => String(x.id) === String(gid));
  if (!g || g.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  g.status = 'approved';
  save('new_gmails.json', newGmails);

  const u = ensureUserObj(g.userId, g.name);
  const reward = roundMoney(g.rate || settings.newGmailRate || 12);
  u.balance = roundMoney((u.balance || 0) + reward);
  u.totalEarned = roundMoney((u.totalEarned || 0) + reward);
  save('users.json', users);

  try {
    await ctx.telegram.sendMessage(
      g.userId,
      '✅ আপনার ইমেইল টাস্ক কাজটি অ্যাপ্রুভ হয়েছে!\n\n📧 ইউজারনেম: `' + g.email + '`' +
      '\n💰 যোগ হয়েছে: ' + formatTk(reward) + ' টাকা' +
      '\n💰 বর্তমান ব্যালেন্স: ' + formatTk(u.balance) + ' টাকা',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

bot.action(/^ngrj_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  const gid = ctx.match[1];
  const g = newGmails.find(x => String(x.id) === String(gid));
  if (!g || g.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  g.status = 'rejected';
  save('new_gmails.json', newGmails);

  try {
    await ctx.telegram.sendMessage(
      g.userId,
      '❌ আপনার ইমেইল টাস্ক কাজটি রিজেক্ট হয়েছে!\n\n📧 ইউজারনেম: `' + g.email + '`',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

// ===== ADMIN: MICRO JOB ACTIONS =====
bot.action('mj_edit_desc', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjDesc = true;
  return ctx.reply('📝 মাইক্রো জবে ইউজারদের কী কাজ করতে হবে তা লিখে পাঠাও:');
});

bot.action('mj_edit_link', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjLink = true;
  return ctx.reply('🔗 মাইক্রো জবের নতুন লিংকটি পাঠাও (যেমন: https://example.com):');
});

bot.action('mj_edit_rate', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjRate = true;
  return ctx.reply('💰 মাইক্রো জবের নতুন রেট কত টাকা করবা? শুধু সংখ্যাটা পাঠাও (যেমন: 10):');
});

bot.action(/^mj_rate_([mp])(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2], 10);
  settings.microJob.rate = Math.max(0, roundMoney(Number(settings.microJob.rate || 0) + sign * val));
  saveSettings();
  return showMicroJobAdminPanel(ctx, true);
});

bot.action('mj_reset_job', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('নতুন জব চালু হয়েছে'); } catch (e) {}
  settings.microJob.jobId = Number(settings.microJob.jobId || 1) + 1;
  saveSettings();
  await ctx.reply('✅ মাইক্রো জব নতুন কাজ হিসেবে রিসেট করা হয়েছে! এখন ইউজাররা নতুনভাবে এই কাজটি করতে পারবে।');
  return showMicroJobAdminPanel(ctx, false);
});

// ===== ADMIN: PROOF QUEUE BY CATEGORY =====
bot.action(/^proof_(c[1-9]|c10|c11|c12|c13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf(ctx.match[1]);
  let list = proofs
    .filter(x => x.cat === cat && x.status === 'pending')
    .sort((a, b) => (a.serialNo || a.id) - (b.serialNo || b.id));
  if (!list.length) return ctx.reply('📸 ' + cat + '\n\nএখনো কোনো পেন্ডিং প্রুফ নাই।');
  await ctx.reply('📸 ' + cat + ' - প্রুফ লিস্ট\n\nমোট পেন্ডিং: ' + list.length + 'টা\n👇 সিরিয়াল অনুযায়ী নিচে আসছে, Approve/Reject করলে এখান থেকে মুছে যাবে');
  for (let pr of list.slice(0, 10)) {
    const sl = pr.serialNo || '?';
    await ctx.telegram.sendPhoto(ctx.from.id, pr.photo, {
      caption: '🔢 সিরিয়াল #' + sl + '\n📸 প্রুফ\n\n👤 ' + pr.name + '\n📂 ' + pr.cat + '\n📌 ' + pr.taskName + '\n💰 ' + formatTk(pr.price) + ' টাকা\n🕒 ' + pr.time + '\n🆔 প্রুফ ID: ' + pr.id,
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Approve', callback_data: 'pok_' + pr.id },
            { text: '❌ Reject', callback_data: 'prj_' + pr.id }
          ]
        ]
      }
    });
  }
});

bot.action('aback', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('🛠 অ্যাডমিন প্যানেল', { reply_markup: buildAdminMainKeyboard() });
});

bot.action('quick_task_add', async ctx => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_quick_task = true;
  return ctx.reply('✨ দ্রুত নতুন টাস্ক তৈরি\nএই ফরম্যাটে পাঠান:\nক্যাটাগরি | টাস্কের নাম | পুরস্কার | কাজের লিংক\n\nউদাহরণ: 💼 মাইক্রো জব | অ্যাপ রিভিউ | 2 | https://example.com\n\nক্যাটাগরি হিসেবে বর্তমান টাস্ক মেনুর যেকোনো একটি নাম ব্যবহার করুন।');
});

bot.action(/^add_(c[1-9]|c10|c11|c12|c13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  const cat = catOf(ctx.match[1]);
  ctx.session.admin_add = cat;
  if (hasLimitSystem(cat)) {
    return ctx.reply(
      '➕ ' + cat + ' এ নতুন যোগ করো\n\nএইভাবে পাঠাও:\nনাম | টাকা | লিংক | লিমিট\n\n• সর্বনিম্ন টাকা: 0.10 (১০ পয়সা)\n• লিমিট: 0 থেকে 100000 (এক লক্ষ) পর্যন্ত\nযেমন:\nচ্যানেল ১ | 0.10 | https://t.me/mychannel | 100000'
    );
  }
  return ctx.reply('➕ ' + cat + ' এ নতুন যোগ করো\n\nএইভাবে পাঠাও:\nনাম | টাকা | লিংক');
});

bot.action(/^lnk_(c[1-9]|c10|c11|c12|c13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_link = catOf(ctx.match[1]);
  return ctx.reply('✏️ লিংক চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন লিংক');
});

bot.action(/^prc_(c[1-9]|c10|c11|c12|c13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  const cat = catOf(ctx.match[1]);
  ctx.session.admin_price = cat;
  if (hasLimitSystem(cat)) {
    return ctx.reply('💰 টাকা চেঞ্জ করো (সর্বনিম্ন 0.10 টাকা / ১০ পয়সা)\nএইভাবে পাঠাও:\nনাম | নতুন টাকা\nযেমন:\nচ্যানেল ১ | 0.10');
  }
  return ctx.reply('💰 টাকা চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন টাকা');
});

bot.action(/^lim_(c[1-9]|c10|c11|c12|c13)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_limit = catOf(ctx.match[1]);
  return ctx.reply('📊 লিমিট চেঞ্জ করো (0 থেকে 100000 / এক লক্ষ পর্যন্ত)\nএইভাবে পাঠাও:\nনাম | নতুন লিমিট\nযেমন:\nচ্যানেল ১ | 100000');
});

bot.action('awd', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let list = withdraws.filter(x => (x._status || x.status) === 'pending');
  if (!list.length) return ctx.reply('💸 উইথড্র লিস্ট\n\nএখনো কোনো পেন্ডিং উইথড্র নাই।');
  await ctx.reply('💸 উইথড্র লিস্ট\n\nমোট পেন্ডিং: ' + list.length + 'টা\n👇 নিচে একটা একটা করে আসতেছে');
  for (let w of list.slice(0, 10)) {
    let nm = w._name || w.name || w._username || 'Unknown';
    let num = w._number || w.number || w._num || 'নাই';
    let amt = roundMoney(w._amount || w.amount || 0);
    let calc = calcNetWithdraw(amt);
    let net = w._get !== undefined ? roundMoney(w._get) : (w.net !== undefined ? roundMoney(w.net) : calc.net);
    let method = w._method || w.method || 'বিকাশ';
    let wid = w._id || w.id;
    await ctx.telegram.sendMessage(
      ctx.from.id,
      '💸 উইথড্র রিকোয়েস্ট\n\n👤 নাম: ' + nm + '\n📱 মেথড: ' + method + '\n📞 নাম্বার: `' + num + '`\n💰 উইথড্র করছে: ' + formatTk(amt) + ' Tk\n💸 পাবো: ' + formatTk(net) + ' Tk\n🆔 ID: ' + wid + '\n\n👆 নাম্বারের উপর চাপ দিলেই কপি হবে',
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve', callback_data: 'wap_' + wid },
              { text: '❌ Reject', callback_data: 'wrj_' + wid }
            ]
          ]
        }
      }
    );
  }
});

bot.action('aad', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let msg = '🎬 অ্যাড লিস্ট:\n';
  ads.forEach(a => { msg += '\n' + a.title + ' - ' + formatTk(a.reward) + ' Tk - ' + a.link; });
  return ctx.reply(msg + '\n\nনতুন অ্যাড: /addad নাম | টাকা | লিংক');
});

bot.action('arep', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let total = Object.values(users).reduce((a, b) => roundMoney(a + (b.balance || 0)), 0);
  return ctx.reply(
    '📊 রিপোর্ট\n👥 ইউজার: ' + Object.keys(users).length + ' জন' +
    '\n💰 মোট ব্যালেন্স: ' + formatTk(total) + ' টাকা' +
    '\n📋 টাস্ক: ' + tasks.length + 'টা' +
    '\n📝 জব পোস্ট: ' + jobPostSubmissions.length + 'টা' +
    '\n🆕 ইমেইল টাস্ক: ' + newGmails.length + 'টা' +
    '\n💸 উইথড্র: ' + withdraws.length + 'টা' +
    '\n🎛 উইথড্র স্ট্যাটাস: ' + (settings.withdrawEnabled ? 'চালু' : 'বন্ধ') +
    '\n💵 মিনিমাম উইথড্র: ' + formatTk(settings.minWithdraw) + ' Tk (' + formatTk(settings.withdrawFeePercent) + '% চার্জ)'
  );
});

// ===== AD APPROVE / REJECT =====
bot.action(/^adok_([0-9]+)_([0-9.]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let uid = ctx.match[1], r = roundMoney(ctx.match[2]);
  let u = ensureUserObj(uid);
  u.balance = roundMoney((u.balance || 0) + r);
  u.totalEarned = roundMoney((u.totalEarned || 0) + r);
  save('users.json', users);
  try { await ctx.telegram.sendMessage(uid, '✅ আপনার কাজটি অ্যাপ্রুভ হয়েছে! ' + formatTk(r) + ' টাকা যোগ হইছে।'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

bot.action(/^adrej_([0-9]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  try { await ctx.telegram.sendMessage(ctx.match[1], '❌ আপনার কাজটি রিজেক্ট হয়েছে!'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

// ===== WITHDRAW METHOD SELECT (নগদ / বিকাশ / মোবাইল রিচার্জ) =====
bot.action(['wd_nagad', 'wd_bkash', 'wd_recharge'], async (ctx) => {
  if (!settings.withdrawEnabled) {
    try { await ctx.answerCbQuery('উইথড্র বন্ধ আছে!', { show_alert: true }); } catch (e) {}
    return ctx.reply('⛔ বর্তমানে উইথড্র অপশন সাময়িকভাবে বন্ধ আছে।');
  }

  let chosenMethod = 'বিকাশ';
  let methodKey = 'bkash';
  if (ctx.callbackQuery.data === 'wd_nagad') {
    chosenMethod = 'নগদ';
    methodKey = 'nagad';
  } else if (ctx.callbackQuery.data === 'wd_recharge') {
    chosenMethod = 'মোবাইল রিচার্জ';
    methodKey = 'recharge';
  }

  if (!isMethodEnabled(methodKey)) {
    try { await ctx.answerCbQuery(chosenMethod + ' বর্তমানে বন্ধ আছে!', { show_alert: true }); } catch (e) {}
    return ctx.reply('⛔ বর্তমানে *' + chosenMethod + '* অপশনটি বন্ধ আছে। অন্য মেথড বেছে নিন।', { parse_mode: 'Markdown' });
  }

  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};

  ctx.session.step = 'wd_num';
  ctx.session.method = chosenMethod;
  ctx.session.wd_method = chosenMethod;

  const minWd = formatTk(settings.minWithdraw || 30);
  const sample = calcNetWithdraw(settings.minWithdraw || 30);

  return ctx.reply(
    '✅ ' + chosenMethod + ' সিলেক্ট করছো\n\n' +
    '📋 সর্বনিম্ন: ' + minWd + ' টাকা\n' +
    '📉 ' + sample.feePct + '% চার্জ কাটা হবে\n' +
    minWd + ' টাকায় পাবা ' + formatTk(sample.net) + ' টাকা\n\n' +
    '📱 এখন তোমার ' + chosenMethod + ' নাম্বারটা পাঠাও'
  );
});

// ===== PHOTO =====
bot.on('photo', async (ctx) => {
  if (!ctx.session) ctx.session = {};

  if (ctx.session.jobPostFlow && ctx.session.jobPostFlow.step === 'wait_payment_screenshot') {
    const photo = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    ctx.session.jobPostFlow.photo = photo;
    ctx.session.jobPostFlow.step = 'wait_job_link';

    return ctx.reply(
      '✅ পেমেন্ট স্ক্রিনশট গ্রহণ করা হয়েছে!\n\n' +
      '🔗 এখন আপনার কাজের লিংকটি পাঠান (যেমন চ্যানেল জয়েনের লিংক বা ফেসবুক/ইউটিউব/টিকটক লিংক):',
      { parse_mode: 'Markdown' }
    );
  }

  if (ctx.session.waitingProof) {
    const wp = ctx.session.waitingProof;
    let isMicroJob = String(wp).startsWith('mj_');
    let taskObj = null;

    if (isMicroJob) {
      const mj = settings.microJob;
      taskObj = {
        id: 'mj_' + mj.jobId,
        cat: '💼 মাইক্রো জব',
        name: 'মাইক্রো জব (#' + mj.jobId + ')',
        price: roundMoney(mj.rate || 0)
      };
    } else {
      let found = tasks.find(x => x.id === wp);
      if (!found) {
        ctx.session.waitingProof = null;
        return ctx.reply('❌ এই টাস্কটি শেষ হয়ে গেছে বা ডিলিট হয়ে গেছে।');
      }
      if (found.cat === '📢 চ্যানেল জয়েন') {
        ctx.session.waitingProof = null;
        return ctx.reply('ℹ️ চ্যানেল জয়েনে স্ক্রিনশট প্রুফ লাগে না, চ্যানেলে জয়েন করলেই অটো ব্যালেন্স যোগ হয়।');
      }
      taskObj = found;
    }

    if (hasUserDoneTask(ctx.from.id, taskObj.id)) {
      ctx.session.waitingProof = null;
      return ctx.reply('⚠️ তুমি এই কাজের প্রুফ ইতিমধ্যে জমা দিয়েছো! একই কাজ দ্বিতীয়বার করা যাবে না।');
    }

    let photo = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    let pid = Date.now();
    let serialNo = getNextProofSerial();
    let timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

    proofs.push({
      serialNo: serialNo,
      id: pid,
      userId: ctx.from.id,
      name: ctx.from.first_name || 'User',
      cat: taskObj.cat,
      taskId: taskObj.id,
      taskName: taskObj.name,
      price: roundMoney(taskObj.price),
      photo: photo,
      status: 'pending',
      time: timeStr
    });
    save('proofs.json', proofs);

    markTaskDone(ctx.from.id, taskObj.id, ctx.from.first_name);

    try {
      await ctx.telegram.sendPhoto(ADMIN_ID, photo, {
        caption: '🔢 সিরিয়াল #' + serialNo + '\n📥 নতুন প্রুফ!\n👤 ' + (ctx.from.first_name || 'User') + ' (' + ctx.from.id + ')\n📂 ' + taskObj.cat + '\n📌 ' + taskObj.name + '\n💰 ' + formatTk(taskObj.price) + ' টাকা\n🆔 প্রুফ ID: ' + pid,
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve', callback_data: 'pok_' + pid },
              { text: '❌ Reject', callback_data: 'prj_' + pid }
            ]
          ]
        }
      });
    } catch (e) {
      console.log('Admin proof send error:', e.message);
    }

    await ctx.reply('✅ প্রুফ জমা হইছে! (সিরিয়াল #' + serialNo + ')\nএই কাজটি এখন লক হয়ে গেছে, দ্বিতীয়বার করতে পারবে না।');
    ctx.session.waitingProof = null;
    return;
  }

  if (ctx.session.waitingAd) {
    let ad = ads.find(x => x.id === ctx.session.waitingAd);
    if (!ad) {
      ctx.session.waitingAd = null;
      return ctx.reply('❌ এই অ্যাডটি পাওয়া যায়নি।');
    }
    let photo = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    await ctx.telegram.sendPhoto(ADMIN_ID, photo, {
      caption: '🎬 অ্যাড প্রুফ!\n👤 ' + ctx.from.first_name + '\n📌 ' + ad.title + '\n💰 ' + formatTk(ad.reward) + ' টাকা',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Approve', callback_data: 'adok_' + ctx.from.id + '_' + formatTk(ad.reward) },
            { text: '❌ Reject', callback_data: 'adrej_' + ctx.from.id }
          ]
        ]
      }
    });
    await ctx.reply('✅ অ্যাড প্রুফ জমা হইছে!');
    ctx.session.waitingAd = null;
  }
});

// ===== TEXT =====
bot.on('text', async (ctx) => {
  if (!ctx.session) ctx.session = {};
  let txt = ctx.message.text.trim();
  if (txt.startsWith('/')) return;

  if (ctx.session.waitingAdminPassword) {
    ctx.session.waitingAdminPassword = false;
    const attempts = load('admin-login-attempts.json', {});
    const uid = String(ctx.from.id);
    const attempt = attempts[uid] || { count: 0, until: 0 };
    if (Number(attempt.until || 0) > Date.now()) {
      return ctx.reply('⛔ অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।');
    }
    const expected = String(process.env.ADMIN_PASSWORD || '');
    const supplied = String(txt);
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    const ok = a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
    if (!ok) {
      attempt.count = Number(attempt.count || 0) + 1;
      if (attempt.count >= 5) {
        attempt.until = Date.now() + 15 * 60 * 1000;
        attempt.count = 0;
      }
      attempts[uid] = attempt;
      save('admin-login-attempts.json', attempts);
      return ctx.reply('❌ পাসওয়ার্ড সঠিক নয়।');
    }
    delete attempts[uid];
    save('admin-login-attempts.json', attempts);
    adminSessions[uid] = Date.now() + ADMIN_SESSION_TTL_MS;
    save('admin-sessions.json', adminSessions);
    ctx.session.passwordAdmin = true;
    return ctx.reply('✅ অ্যাডমিন লগইন সফল। ৩০ দিন পর্যন্ত লগইন থাকবে।', { reply_markup: buildAdminMainKeyboard() });
  }

  if (ctx.session.adminInputMode && isAdmin(ctx)) {
    const specialMode = ctx.session.adminInputMode;
    if (specialMode === 'user_action') {
      ctx.session.adminInputMode = null;
      const m = txt.match(/^(BAN|UNBAN)\s+(\d+)$/i);
      if (!m) return ctx.reply('BAN ID অথবা UNBAN ID লিখুন।');
      const id = m[2];
      if (m[1].toUpperCase() === 'BAN') {
        bannedUsers[id] = true;
        save('banned-users.json', bannedUsers);
        return ctx.reply('✅ ইউজার ব্যান হয়েছে।');
      }
      delete bannedUsers[id];
      save('banned-users.json', bannedUsers);
      return ctx.reply('✅ ইউজার আনব্যান হয়েছে।');
    }
    if (specialMode === 'gift_create') {
      ctx.session.adminInputMode = null;
      const parts = txt.split('|').map(x => x.trim());
      const code = (parts[0] || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const amount = Number(parts[1]);
      const uses = Number(parts[2] || 1);
      if (!code || !Number.isFinite(amount) || amount <= 0 || !Number.isInteger(uses) || uses < 1) {
        return ctx.reply('ফরম্যাট: CODE | টাকা | ব্যবহারসংখ্যা\nউদাহরণ: EARN50 | 50 | 100');
      }
      if (giftCodes.some(x => String(x.code).toUpperCase() === code)) return ctx.reply('এই কোড আগে থেকেই আছে।');
      giftCodes.push({ id: String(Date.now()), code, amount: roundMoney(amount), uses, redeemedBy: [], active: true, createdAt: Date.now() });
      save('giftcodes.json', giftCodes);
      return ctx.reply('✅ গিফট কোড তৈরি হয়েছে: ' + code + ' (' + formatTk(amount) + ' টাকা)\nব্যবহারসীমা: ' + uses + ' জন');
    }
    if (specialMode === 'withdraw_min_referrals') {
      ctx.session.adminInputMode = null;
      const n = Number(txt);
      if (!Number.isInteger(n) || n < 0 || n > 1000000) return ctx.reply('০ বা তার বেশি পূর্ণ সংখ্যা লিখুন।');
      settings.withdrawMinReferrals = n;
      saveSettings();
      return ctx.reply('✅ উইথড্রের ন্যূনতম রেফার শর্ত ' + n + ' জন সেট হয়েছে।');
    }
    if (specialMode === 'task_bonus' || specialMode === 'refer_bonus' || specialMode === 'bot_name' || specialMode === 'welcome_message') {
      ctx.session.adminInputMode = null;
      if (specialMode === 'task_bonus' || specialMode === 'refer_bonus') {
        const v = roundMoney(txt);
        if (!Number.isFinite(v) || v < 0) return ctx.reply('সঠিক টাকার পরিমাণ দিন।');
        if (specialMode === 'task_bonus') settings.taskWinnerBonus = v;
        else settings.referWinnerBonus = v;
      } else if (specialMode === 'bot_name') {
        settings.botName = txt.slice(0, 64);
        saveSettings();
        try {
          await bot.telegram.setMyName(settings.botName);
          return ctx.reply('✅ বটের Telegram display name আপডেট হয়েছে। Username পরিবর্তন করতে BotFather ব্যবহার করতে হবে।');
        } catch (e) {
          return ctx.reply('✅ বটের মেসেজে দেখানো নাম আপডেট হয়েছে। Telegram display name API-তে পরিবর্তন করা যায়নি: ' + String(e.message || e).slice(0, 180));
        }
      } else {
        settings.welcomeMessage = txt.slice(0, 500);
      }
      saveSettings();
      return ctx.reply('✅ সেটিংস আপডেট হয়েছে।');
    }
  }

  // অ্যাডমিন ইনপুট হ্যান্ডলার
  if (ctx.session.adminInputMode && isAdmin(ctx)) {
    const mode = ctx.session.adminInputMode;
    ctx.session.adminInputMode = null;

    if (mode === 'broadcast_sms') {
      return sendBroadcastToAllUsers(ctx, txt);
    }

    if (mode === 'min_withdraw') {
      const val = roundMoney(txt);
      if (isNaN(val) || val < 1) {
        return ctx.reply('❌ সঠিক সংখ্যা পাঠান (কমপক্ষে 1 বা তার বেশি, যেমন: 30, 50, 60)।');
      }
      settings.minWithdraw = val;
      saveSettings();
      await ctx.reply('✅ সর্বনিম্ন উইথড্র পরিমাণ সেট হয়েছে: *' + formatTk(val) + ' টাকা*', { parse_mode: 'Markdown' });
      return showWithdrawSettingsPanel(ctx, false);
    }

    if (mode === 'withdraw_fee_pct') {
      const pct = roundMoney(txt);
      if (isNaN(pct) || pct < 0 || pct > 99) {
        return ctx.reply('❌ 0 থেকে 99 এর মধ্যে সঠিক চার্জ % লিখুন (যেমন: 15)।');
      }
      settings.withdrawFeePercent = pct;
      saveSettings();
      await ctx.reply('✅ উইথড্র ও রিচার্জ চার্জ হার সেট হয়েছে: *' + formatTk(pct) + '%*', { parse_mode: 'Markdown' });
      return showWithdrawSettingsPanel(ctx, false);
    }

    if (mode === 'bkash') {
      settings.bkashNumber = txt;
      saveSettings();
      await ctx.reply('✅ বিকাশ নাম্বার আপডেট হয়েছে: `' + txt + '`', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }
    if (mode === 'nagad') {
      settings.nagadNumber = txt;
      saveSettings();
      await ctx.reply('✅ নগদ নাম্বার আপডেট হয়েছে: `' + txt + '`', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }
    if (mode === 'ureward') {
      const val = roundMoney(txt);
      if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠান।');
      settings.userTaskRewardRate = val;
      saveSettings();
      await ctx.reply('✅ ইউজার টাস্ক রেট আপডেট হয়েছে: *' + formatTk(val) + ' টাকা*', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }

    if (mode.startsWith('cp_add_')) {
      const catIdx = parseInt(mode.replace('cp_add_', ''), 10);
      const cat = CATS[catIdx - 1];
      if (!cat) return;

      const parts = txt.split('|').map(s => s.trim());
      if (parts.length < 3) {
        return ctx.reply('❌ সঠিক ফরম্যাটে পাঠান:\n`বাটনের লেখা | টাকা | কাজের সংখ্যা`\n\nযেমন:\n`100 টাকার 180 টা | 100 | 180`', { parse_mode: 'Markdown' });
      }
      const label = parts[0];
      const amount = roundMoney(parts[1]);
      const qty = Math.max(1, parseInt(parts[2], 10) || 1);
      if (!label || isNaN(amount)) {
        return ctx.reply('❌ বাটনের লেখা ও টাকার পরিমাণ সঠিক হতে হবে।');
      }

      const pkgs = getPackagesForCat(cat);
      pkgs.push({ label, amount, qty });
      settings.categoryPackages[cat] = pkgs;
      saveSettings();

      await ctx.reply('✅ *' + cat + '* বাটনে প্যাকেজ সেভ হয়েছে: *' + label + '*', { parse_mode: 'Markdown' });
      return showSpecificCategoryPackagePanel(ctx, catIdx, false);
    }

    if (mode.startsWith('cp_edit_')) {
      const rest = mode.replace('cp_edit_', '');
      const [cStr, pStr] = rest.split('_');
      const catIdx = parseInt(cStr, 10);
      const pkgIdx = parseInt(pStr, 10);
      const cat = CATS[catIdx - 1];
      if (!cat) return;

      const parts = txt.split('|').map(s => s.trim());
      if (parts.length < 3) {
        return ctx.reply('❌ সঠিক ফরম্যাটে পাঠান:\n`বাটনের লেখা | টাকা | কাজের সংখ্যা`\n\nযেমন:\n`100 টাকার 120 টা | 100 | 120`', { parse_mode: 'Markdown' });
      }
      const label = parts[0];
      const amount = roundMoney(parts[1]);
      const qty = Math.max(1, parseInt(parts[2], 10) || 1);
      if (!label || isNaN(amount)) {
        return ctx.reply('❌ বাটনের লেখা ও টাকার পরিমাণ সঠিক হতে হবে।');
      }

      const pkgs = getPackagesForCat(cat);
      pkgs[pkgIdx] = { label, amount, qty };
      settings.categoryPackages[cat] = pkgs;
      saveSettings();

      await ctx.reply('✅ *' + cat + '* বাটনের প্যাকেজ আপডেট হয়েছে: *' + label + '*', { parse_mode: 'Markdown' });
      return showSpecificCategoryPackagePanel(ctx, catIdx, false);
    }
  }

  // কাজের লিংক পাওয়ার পর অ্যাডমিনের কাছে পাঠানো
  if (ctx.session.jobPostFlow && ctx.session.jobPostFlow.step === 'wait_job_link') {
    if (!txt.startsWith('http://') && !txt.startsWith('https://') && !txt.startsWith('@')) {
      return ctx.reply('❌ সঠিক কাজের লিংক বা @username পাঠান (যেমন: https://t.me/mychannel):');
    }

    const jpf = ctx.session.jobPostFlow;
    const cat = jpf.cat || '📢 চ্যানেল জয়েন';
    const pkg = jpf.pkg || { label: '10 টাকার 50 টা', amount: 10, qty: 50 };
    const subId = Date.now();
    const timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

    const subObj = {
      id: subId,
      userId: ctx.from.id,
      userName: ctx.from.first_name || 'User',
      packageLabel: pkg.label,
      amount: pkg.amount,
      qty: pkg.qty,
      cat: cat,
      link: txt,
      photo: jpf.photo,
      status: 'pending',
      time: timeStr
    };

    jobPostSubmissions.push(subObj);
    save('job_post_submissions.json', jobPostSubmissions);
    ctx.session.jobPostFlow = null;

    try {
      await ctx.telegram.sendPhoto(ADMIN_ID, subObj.photo, {
        caption: buildJobPostAdminCaption(subObj),
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve', callback_data: 'jpok_' + subId },
              { text: '❌ Reject', callback_data: 'jprj_' + subId }
            ]
          ]
        }
      });
    } catch (e) {}

    return ctx.reply(
      '✅ আপনার জব পোস্ট রিকোয়েস্ট অ্যাডমিনের কাছে পাঠানো হয়েছে!\n' +
      'অ্যাডমিন চেক করে Approve করলে কাজটি বটে যুক্ত হবে, আর ভুল হলে Reject করা হবে।',
      mainKb()
    );
  }

  if (ctx.session.waitingMjDesc && isAdmin(ctx)) {
    settings.microJob.description = txt;
    saveSettings();
    ctx.session.waitingMjDesc = false;
    await ctx.reply('✅ মাইক্রো জবের কাজের বিবরণ আপডেট হয়েছে!');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingMjLink && isAdmin(ctx)) {
    if (!txt.startsWith('http://') && !txt.startsWith('https://')) {
      return ctx.reply('❌ সঠিক লিংক দাও (শুরুতে https:// বা http:// থাকতে হবে):');
    }
    settings.microJob.link = txt;
    saveSettings();
    ctx.session.waitingMjLink = false;
    await ctx.reply('✅ মাইক্রো জবের লিংক আপডেট হয়েছে!');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingMjRate && isAdmin(ctx)) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও (যেমন: 10):');
    settings.microJob.rate = val;
    saveSettings();
    ctx.session.waitingMjRate = false;
    await ctx.reply('✅ মাইক্রো জবের রেট আপডেট হয়েছে: ' + formatTk(val) + ' টাকা');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingNewGmailRate && isAdmin(ctx)) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 15');
    settings.newGmailRate = val;
    saveSettings();
    ctx.session.waitingNewGmailRate = false;
    await ctx.reply('✅ নতুন ইমেইল টাস্ক রেট সেট হয়েছে: ' + formatTk(settings.newGmailRate) + ' টাকা / পিস');
    return showNewGmailAdminPanel(ctx, false);
  }

  if (ctx.session.waitingReferBonus && isAdmin(ctx)) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 10');
    settings.referBonus = val;
    saveSettings();
    ctx.session.waitingReferBonus = false;
    return ctx.reply('✅ নতুন Refer Bonus সেট হইছে: ' + formatTk(settings.referBonus) + ' টাকা');
  }

  if (ctx.session.admin_quick_task && isAdmin(ctx)) {
    const parts = txt.split('|').map(x => x.trim());
    if (parts.length < 4) return ctx.reply('ফরম্যাট: ক্যাটাগরি | টাস্কের নাম | পুরস্কার | কাজের লিংক');
    const [cat, name, rawPrice, link] = parts;
    if (!CATS.includes(cat) || cat === '📝 নিউ জব পোস্ট') return ctx.reply('ক্যাটাগরি ঠিক হয়নি। মাইক্রো টাস্ক মেনুতে থাকা ক্যাটাগরির নাম দিন।');
    const price = Number(rawPrice);
    if (!name || !Number.isFinite(price) || price < (hasLimitSystem(cat) ? MIN_LIMITED_PRICE : 0) || !/^https?:\/\//i.test(link)) {
      return ctx.reply('নাম, সঠিক পুরস্কার এবং http/https লিংক দিন।');
    }
    const id = tasks.length ? Math.max(...tasks.map(x => Number(x.id) || 0)) + 1 : 1;
    const task = { id, cat, name, price: roundMoney(price), link, limit: MAX_TASK_LIMIT, completedCount: 0 };
    tasks.push(task);
    save('tasks.json', tasks);
    ctx.session.admin_quick_task = false;
    return ctx.reply('✅ নতুন টাস্ক তৈরি হয়েছে!\n📌 ' + name + '\n📂 ' + cat + '\n💰 ' + formatTk(price) + ' টাকা\n🔗 ' + link);
  }

  if (ctx.session.admin_add && isAdmin(ctx)) {
    let cat = ctx.session.admin_add;
    let parts = txt.split('|');
    if (parts.length < 3) {
      return ctx.reply('❌ এইভাবে পাঠাও:\nনাম | টাকা | লিংক | লিমিট');
    }

    let nid = tasks.length ? Math.max(...tasks.map(x => x.id)) + 1 : 1;
    let priceVal = roundMoney(parts[1]);
    if (isNaN(priceVal)) return ctx.reply('❌ সঠিক টাকা পাঠাও।');

    if (hasLimitSystem(cat) && priceVal < MIN_LIMITED_PRICE) {
      return ctx.reply('❌ এই ক্যাটাগরিতে সর্বনিম্ন টাকা হতে হবে 0.10 (১০ পয়সা)!');
    }

    let limitVal = MAX_TASK_LIMIT;
    if (hasLimitSystem(cat) && parts[3] !== undefined && String(parts[3]).trim() !== '') {
      limitVal = clampLimit(parts[3]);
    }

    if (hasLimitSystem(cat) && limitVal <= 0) {
      ctx.session.admin_add = null;
      return ctx.reply('⚠️ লিমিট 0 দেওয়া থাকায় কাজটি চালু হয়নি / ডিলিট হিসেবে ধরা হয়েছে।');
    }

    const newTask = {
      id: nid,
      cat,
      name: parts[0].trim(),
      price: priceVal,
      link: parts[2].trim(),
      limit: limitVal,
      completedCount: 0
    };

    tasks.push(newTask);
    save('tasks.json', tasks);
    ctx.session.admin_add = null;

    const limText = hasLimitSystem(cat) ? '\n📊 লিমিট: 0/' + limitVal + ' (0 থেকে ' + MAX_TASK_LIMIT + ')' : '';
    return ctx.reply('✅ যোগ হইছে!\n📌 ' + newTask.name + '\n💰 ' + formatTk(newTask.price) + ' টাকা\n🔗 ' + newTask.link + limText);
  }

  if (ctx.session.admin_link && isAdmin(ctx)) {
    let parts = txt.split('|');
    let task = tasks.find(x => x.name === parts[0].trim());
    if (!task) return ctx.reply('❌ এই নামে টাস্ক পাই নাই!');
    task.link = parts[1].trim();
    save('tasks.json', tasks);
    ctx.session.admin_link = null;
    return ctx.reply('✅ লিংক চেঞ্জ হইছে!\n📌 ' + task.name + '\n🔗 ' + task.link);
  }

  if (ctx.session.admin_price && isAdmin(ctx)) {
    let parts = txt.split('|');
    if (parts.length < 2) return ctx.reply('❌ এইভাবে পাঠাও: নাম | নতুন টাকা');
    let task = tasks.find(x => x.name === parts[0].trim());
    if (!task) return ctx.reply('❌ এই নামে টাস্ক পাই নাই!');
    let newPrice = roundMoney(parts[1]);
    if (isNaN(newPrice)) return ctx.reply('❌ সঠিক টাকা পাঠাও।');
    if (hasLimitSystem(task.cat) && newPrice < MIN_LIMITED_PRICE) {
      return ctx.reply('❌ এই ক্যাটাগরিতে সর্বনিম্ন টাকা হতে হবে 0.10 (১০ পয়সা)!');
    }
    task.price = newPrice;
    save('tasks.json', tasks);
    ctx.session.admin_price = null;
    return ctx.reply('✅ টাকা চেঞ্জ হইছে!\n📌 ' + task.name + '\n💰 ' + formatTk(task.price) + ' টাকা');
  }

  if (ctx.session.admin_limit && isAdmin(ctx)) {
    let parts = txt.split('|');
    if (parts.length < 2) return ctx.reply('❌ এইভাবে পাঠাও: নাম | নতুন লিমিট (0 থেকে 100000)');
    let task = tasks.find(x => x.name === parts[0].trim());
    if (!task) return ctx.reply('❌ এই নামে টাস্ক পাই নাই!');
    let newLim = clampLimit(parts[1]);
    task.limit = newLim;
    if ((task.completedCount || 0) >= newLim) {
      tasks = tasks.filter(x => x.id !== task.id);
      save('tasks.json', tasks);
      ctx.session.admin_limit = null;
      return ctx.reply('✅ লিমিট ' + newLim + ' সেট করায়/পূর্ণ হয়ে যাওয়ায় "' + task.name + '" অটো ডিলিট হয়ে গেছে!');
    }
    save('tasks.json', tasks);
    ctx.session.admin_limit = null;
    return ctx.reply('✅ লিমিট চেঞ্জ হইছে!\n📌 ' + task.name + '\n📊 লিমিট: ' + (task.completedCount || 0) + '/' + task.limit + ' (0 থেকে ' + MAX_TASK_LIMIT + ')');
  }

  if (ctx.session.step === 'wd_num') {
    ctx.session.wd_number = txt;
    ctx.session.step = 'wd_amount';
    const minWd = formatTk(settings.minWithdraw || 30);
    const labelName = ctx.session.method === 'মোবাইল রিচার্জ' ? 'মোবাইল রিচার্জ নাম্বার' : 'নাম্বার';
    return ctx.reply('✅ ' + labelName + ' নিছি: ' + txt + '\n\n💰 এখন কত টাকা তুলবা লিখে পাঠাও (সর্বনিম্ন ' + minWd + ')');
  }

  if (ctx.session.step === 'wd_amount') {
    let amt = roundMoney(txt);
    let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
    const bal = roundMoney(u.balance || 0);
    const minWd = roundMoney(settings.minWithdraw || 30);

    if (isNaN(amt) || amt < minWd) {
      return ctx.reply('❌ সর্বনিম্ন ' + formatTk(minWd) + ' টাকা দাও!');
    }
    if (amt > bal) {
      return ctx.reply('❌ ব্যালেন্সে এত টাকা নাই!');
    }

    const chosenMethod = ctx.session.method || ctx.session.wd_method || 'বিকাশ';
    ctx.session.method = chosenMethod;
    ctx.session.wd_method = chosenMethod;
    ctx.session.wd_amount = amt;

    const calc = calcNetWithdraw(amt);
    ctx.session.step = 'wd_confirm';

    return ctx.reply(
      '💸 কনফার্ম করো\n\n💳 ' + chosenMethod +
      '\n📱 ' + ctx.session.wd_number +
      '\n💰 তুলবা: ' + formatTk(amt) + ' Tk' +
      '\n📉 চার্জ (' + calc.feePct + '%): ' + formatTk(calc.fee) + ' Tk' +
      '\n✅ পাবা: ' + formatTk(calc.net) + ' Tk',
      {
        reply_markup: { inline_keyboard: [[{ text: '✅ সাবমিট করুন', callback_data: 'wd_submit' }]] }
      }
    );
  }
});

// ===== PROOF APPROVE / REJECT =====
bot.action(/^pok_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  let pid = ctx.match[1];
  let pr = proofs.find(x => String(x.id) === String(pid));
  if (!pr || pr.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  pr.status = 'approved';
  save('proofs.json', proofs);

  const reward = roundMoney(pr.price || 0);
  let u = ensureUserObj(pr.userId, pr.name);
  u.balance = roundMoney((u.balance || 0) + reward);
  u.totalEarned = roundMoney((u.totalEarned || 0) + reward);
  if (!u.completedTasks.map(String).includes(String(pr.taskId))) {
    u.completedTasks.push(String(pr.taskId));
  }
  save('users.json', users);

  const limitRes = incrementTaskLimitCount(pr.taskId);
  if (limitRes.deleted) {
    const rLim = clampLimit(limitRes.task.limit !== undefined ? limitRes.task.limit : MAX_TASK_LIMIT);
    try {
      await ctx.telegram.sendMessage(
        ADMIN_ID,
        '🗑️ লিমিট পূর্ণ হওয়ায় অটো ডিলিট হয়েছে!\n\n📂 ' + limitRes.task.cat +
        '\n📌 ' + limitRes.task.name +
        '\n🔗 ' + limitRes.task.link +
        '\n✅ লিমিট: ' + rLim + '/' + rLim
      );
    } catch (e) {}
  }

  try {
    await ctx.telegram.sendMessage(
      pr.userId,
      '✅ আপনার কাজটি অ্যাপ্রুভ হয়েছে!\n\n📌 কাজ: ' + pr.taskName +
      '\n💰 যোগ হয়েছে: ' + formatTk(reward) + ' টাকা' +
      '\n💰 এখন ব্যালেন্স: ' + formatTk(u.balance) + ' টাকা'
    );
  } catch (e) { console.log('send fail', e.message); }

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

bot.action(/^prj_(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  let pid = ctx.match[1];
  let pr = proofs.find(x => String(x.id) === String(pid));
  if (!pr || pr.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  pr.status = 'rejected';
  save('proofs.json', proofs);

  try {
    await ctx.telegram.sendMessage(
      pr.userId,
      '❌ আপনার কাজটি রিজেক্ট হয়েছে!\n\n📌 কাজ: ' + pr.taskName
    );
  } catch (e) { console.log('send fail', e.message); }

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

// ===== WD_SUBMIT =====
bot.action('wd_submit', async (ctx) => {
  if (!settings.withdrawEnabled) {
    try { await ctx.answerCbQuery('উইথড্র বন্ধ আছে!', { show_alert: true }); } catch (e) {}
    return ctx.reply('⛔ বর্তমানে উইথড্র অপশন সাময়িকভাবে বন্ধ আছে।');
  }

  try { await ctx.answerCbQuery(); } catch (e) {}
  let s = ctx.session || {};
  let amt = roundMoney(s.wd_amount);
  let method = s.method || s.wd_method || s.withdrawMethod || 'বিকাশ';
  let number = s.wd_number || s.withdrawNumber;
  const minWd = roundMoney(settings.minWithdraw || 30);

  if (!amt || !number || amt < minWd) {
    return ctx.reply('❌ তথ্য পাই নাই বা সর্বনিম্ন ' + formatTk(minWd) + ' টাকার কম! আবার উইথড্র করো।');
  }

  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const reqMsg = getWithdrawRequirementMessage(ctx.from.id, u);
  if (reqMsg) {
    return ctx.reply('⚠️ উইথড্র শর্ত পূরণ হয়নি:\n' + reqMsg);
  }

  const bal = roundMoney(u.balance || 0);
  if (amt > bal) return ctx.reply('❌ ব্যালেন্সে এত টাকা নাই!');

  const calc = calcNetWithdraw(amt);
  let wid = Date.now();
  withdraws.push({
    id: wid,
    userId: ctx.from.id,
    name: ctx.from.first_name,
    method: method,
    number: number,
    amount: amt,
    feePercent: roundMoney(settings.withdrawFeePercent || 15),
    fee: calc.fee,
    net: calc.net,
    status: 'pending',
    time: new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })
  });
  save('withdraws.json', withdraws);

  u.balance = roundMoney(bal - amt);
  save('users.json', users);
  ctx.session = {};

  try {
    await ctx.telegram.sendMessage(
      ADMIN_ID,
      '💸 নতুন উইথড্র!\n\n👤 ' + ctx.from.first_name + '\n📱 ' + method + ': ' + number + '\n💰 তুলছে: ' + formatTk(amt) + ' টাকা\n📉 চার্জ (' + calc.feePct + '%): ' + formatTk(calc.fee) + ' টাকা\n💸 পাঠাইতে হবে: ' + formatTk(calc.net) + ' টাকা\n🆔 ID: ' + wid,
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve', callback_data: 'wap_' + wid },
              { text: '❌ Reject', callback_data: 'wrj_' + wid }
            ]
          ]
        }
      }
    );
  } catch (e) {}

  return ctx.reply(
    '✅ উইথড্র রিকোয়েস্ট পাঠাই দেওয়া হইছে!\n📱 ' + method + ': ' + number +
    '\n💰 তুলছো: ' + formatTk(amt) + ' টাকা' +
    '\n💸 পাবা: ' + formatTk(calc.net) + ' টাকা (' + calc.feePct + '% চার্জ কাটা)'
  );
});

// ===== FINAL APPROVE/REJECT FOR AWD =====
bot.action(/^wap_([0-9]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  let w = withdraws.find(x => String(x._id || x.id) === String(ctx.match[1]));
  if (!w) return ctx.reply('এই উইথড্রটা পাই নাই!');
  if ((w._status || w.status) !== 'pending') return ctx.reply('এইটা আগেই ' + (w._status || w.status) + '!');
  w._status = 'approved';
  w.status = 'approved';
  save('withdraws.json', withdraws);
  let uid = w._userId || w.userId;
  let nm = w._name || w.name || 'User';
  let num = w._number || w.number || '';
  let amt = roundMoney(w._amount || w.amount || 0);
  const calc = calcNetWithdraw(amt);
  let net = w._get !== undefined ? roundMoney(w._get) : (w.net !== undefined ? roundMoney(w.net) : calc.net);
  let method = w._method || w.method || 'বিকাশ';
  try {
    await ctx.telegram.sendMessage(uid, '✅ আপনার withdraw টি সফল হয়েছে!\n\n📱 মেথড: ' + method + '\n📞 নাম্বার: ' + num + '\n💰 উইথড্র: ' + formatTk(amt) + ' Tk\n💸 পাইছেন: ' + formatTk(net) + ' Tk\n📤 টাকা পাঠাই দেওয়া হইছে, চেক করো।');
  } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('✅ Approve Done!\n👤 ' + nm + ' কে ' + formatTk(net) + ' Tk পাঠাই দাও\n📱 ' + method + ': ' + num + '\n🗑️ রিকোয়েস্টটা ডিলিট হইছে।');
});

bot.action(/^wrj_([0-9]+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  let w = withdraws.find(x => String(x._id || x.id) === String(ctx.match[1]));
  if (!w) return ctx.reply('এই উইথড্রটা পাই নাই!');
  if ((w._status || w.status) !== 'pending') return ctx.reply('এইটা আগেই ' + (w._status || w.status) + '!');
  w._status = 'rejected';
  w.status = 'rejected';
  save('withdraws.json', withdraws);
  let uid = w._userId || w.userId;
  let amt = roundMoney(w._amount || w.amount || 0);
  let u = ensureUserObj(uid);
  u.balance = roundMoney((u.balance || 0) + amt);
  save('users.json', users);
  try {
    await ctx.telegram.sendMessage(uid, '❌ আপনার withdraw টি reject হয়েছে!\n\n📌 আপনার account এ আপনার balance ফেরত দেওয়া হয়েছে।\n💰 ফেরত: ' + formatTk(amt) + ' Tk\n💰 এখন ব্যালেন্স: ' + formatTk(u.balance) + ' Tk');
  } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('❌ Reject Done!\n👤 ' + (w._name || w.name || 'User') + ' কে ' + formatTk(amt) + ' Tk ফেরত দেওয়া হইছে।\n🗑️ রিকোয়েস্টটা ডিলিট হইছে।');
});

// ===== REFER BONUS PANEL =====
function showReferPanel(ctx) {
  return ctx.reply(
    '🎁 Refer Bonus সেটিং\n\n💰 বর্তমান বোনাস: ' + formatTk(settings.referBonus) + ' টাকা\n\nএকজনকে রেফার করলে ইউজার পাবো ' + formatTk(settings.referBonus) + ' টাকা।\n👇 নিচ থেকে কমাও / বাড়াও',
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: '➖ 1', callback_data: 'ref_m1' }, { text: '➕ 1', callback_data: 'ref_p1' }],
          [{ text: '➖ 5', callback_data: 'ref_m5' }, { text: '➕ 5', callback_data: 'ref_p5' }],
          [{ text: '➖ 10', callback_data: 'ref_m10' }, { text: '➕ 10', callback_data: 'ref_p10' }],
          [{ text: '✏️ নিজে লিখে সেট করো', callback_data: 'ref_custom' }, { text: '⬅️ অ্যাডমিন প্যানেল', callback_data: 'admin_back' }]
        ]
      }
    }
  );
}

bot.action('arefer', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showReferPanel(ctx);
});

bot.command('referbonus', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('❌ তুমি অ্যাডমিন না!');
  return showReferPanel(ctx);
});

bot.action(/^ref_([mp])(\d+)$/, async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  let sign = ctx.match[1] === 'p' ? 1 : -1;
  let val = parseInt(ctx.match[2], 10);
  settings.referBonus = Math.max(0, roundMoney(Number(settings.referBonus || 0) + sign * val));
  saveSettings();
  try {
    await ctx.editMessageText(
      '🎁 Refer Bonus সেটিং\n\n💰 বর্তমান বোনাস: ' + formatTk(settings.referBonus) + ' টাকা\n\nএকজনকে রেফার করলে ইউজার পাবো ' + formatTk(settings.referBonus) + ' টাকা।',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '➖ 1', callback_data: 'ref_m1' }, { text: '➕ 1', callback_data: 'ref_p1' }],
            [{ text: '➖ 5', callback_data: 'ref_m5' }, { text: '➕ 5', callback_data: 'ref_p5' }],
            [{ text: '➖ 10', callback_data: 'ref_m10' }, { text: '➕ 10', callback_data: 'ref_p10' }],
            [{ text: '✏️ নিজে লিখে সেট করো', callback_data: 'ref_custom' }, { text: '⬅️ অ্যাডমিন প্যানেল', callback_data: 'admin_back' }]
          ]
        }
      }
    );
  } catch (e) {
    return showReferPanel(ctx);
  }
});

bot.action('ref_custom', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingReferBonus = true;
  return ctx.reply('✏️ নতুন Refer Bonus কত করবা?\n\nশুধু সংখ্যাটা পাঠাও, যেমন: 10\nবর্তমান: ' + formatTk(settings.referBonus) + ' টাকা');
});

bot.action('admin_back', async (ctx) => {
  if (!(await ensureAdminAction(ctx))) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('⬅️ /admin লিখে অ্যাডমিন প্যানেলে যাও');
});

// ===== PROFILE SYSTEM =====
async function showProfile(ctx) {
  let uid = String(ctx.from.id);
  let u = ensureUserObj(uid, ctx.from.first_name);
  let bal = roundMoney(u.balance || 0);
  let myWd = withdraws.filter(x => String(x._userId || x.userId) === uid && (x._status || x.status) === 'approved');
  let totalWd = myWd.reduce((s, x) => roundMoney(s + ((x._amount || x.amount) || 0)), 0);
  let totalEarn = roundMoney(u.totalEarned || (Number(bal || 0) + Number(totalWd || 0)));

  let referCount = getActualReferralCount(uid);
  let bonus = (typeof settings !== 'undefined' && typeof settings.referBonus === 'number') ? formatTk(settings.referBonus) : '5';
  const botName = await getBotUsername(ctx);
  let link = 'https://t.me/' + botName + '?start=' + uid;

  return ctx.reply(
    '👤 আমার প্রোফাইল\n\n👤 নাম: ' + (ctx.from.first_name || 'User') + '\n🆔 ID: ' + uid +
    '\n\n💰 বর্তমান ব্যালেন্স: ' + formatTk(bal) + ' টাকা\n💸 মোট ইনকাম: ' + formatTk(totalEarn) + ' টাকা\n🏧 মোট উইথড্র: ' + formatTk(totalWd) + ' টাকা\n👥 মোট রেফার: ' + referCount + ' জন' +
    '\n\n🎁 রেফার বোনাস: ' + bonus + ' টাকা / জন\n🔗 রেফার লিংক:\n`' + link + '`\n\n👆 লিংকটা কপি করে বন্ধুকে পাঠাও',
    { parse_mode: 'Markdown', ...mainKb() }
  );
}

bot.hears('👤 প্রোফাইল', showProfile);
bot.action('profile', showProfile);
bot.action('myprofile', showProfile);
bot.action('my_profile', showProfile);
bot.command('profile', async (ctx) => { return showProfile(ctx); });
bot.command('myprofile', async (ctx) => { return showProfile(ctx); });

// ===== EXTRA FEATURES: PHONE UNIQUENESS, GIFTCODES, LEADERBOARDS, ADMIN CONTROL =====
function taskScore(uid) {
  const u = users[String(uid)] || {};
  const approved = proofs.filter(p => String(p.userId) === String(uid) && p.status === 'approved').length;
  return Math.max(approved, Array.isArray(u.completedTasks) ? u.completedTasks.length : 0);
}
function getLeaderboard(kind) {
  return Object.keys(users).map(uid => ({ uid, user: users[uid] || {}, score: kind === 'refer' ? getActualReferralCount(uid) : taskScore(uid) }))
    .sort((a, b) => b.score - a.score).slice(0, 10);
}
const LEADERBOARD_REFRESH_MS = 3 * 24 * 60 * 60 * 1000;
let leaderboardSnapshot = load('leaderboard-snapshot.json', null);
let leaderboardNextUpdate = Number(load('leaderboard-next-update.json', 0) || 0);
function refreshLeaderboardSnapshot() {
  leaderboardSnapshot = { task: getLeaderboard('task'), refer: getLeaderboard('refer'), updatedAt: Date.now() };
  leaderboardNextUpdate = Date.now() + LEADERBOARD_REFRESH_MS;
  save('leaderboard-snapshot.json', leaderboardSnapshot);
  save('leaderboard-next-update.json', leaderboardNextUpdate);
}
if (!leaderboardSnapshot || !leaderboardNextUpdate || Date.now() >= leaderboardNextUpdate) refreshLeaderboardSnapshot();

function leaderboardText(kind) {
  const rows = ((leaderboardSnapshot && leaderboardSnapshot[kind]) || []).filter(x => x.score > 0);
  const label = kind === 'refer' ? 'রেফার' : 'টাস্ক';
  const fmt = ms => new Date(ms).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });
  return '🏆 ' + label + ' লিডারবোর্ড\n━━━━━━━━━━━━━━━━━━\n' +
    (rows.length ? rows.map((x, i) => (i + 1) + '. ' + (x.user.name || 'User') + ' — ' + x.score).join('\n') : 'এখনো তথ্য নেই।') +
    '\n\n🕒 সর্বশেষ আপডেট: ' + fmt(leaderboardSnapshot.updatedAt) +
    '\n🔄 পরবর্তী আপডেট: ' + fmt(leaderboardNextUpdate) + ' (বাংলাদেশ সময়)';
}
bot.hears('🏆 লিডারবোর্ড', async ctx => ctx.reply('🏆 লিডারবোর্ড বাছাই করুন\n🔄 প্রতি ৩ দিন পরপর স্বয়ংক্রিয় আপডেট হয়।', { reply_markup: { inline_keyboard: [[{ text: '📋 টাস্ক র‍্যাঙ্কিং', callback_data: 'lb_task' }, { text: '👥 রেফার র‍্যাঙ্কিং', callback_data: 'lb_refer' }]] } }));
bot.action('lb_task', async ctx => { try { await ctx.answerCbQuery(); } catch (e) {} return ctx.reply(leaderboardText('task')); });
bot.action('lb_refer', async ctx => { try { await ctx.answerCbQuery(); } catch (e) {} return ctx.reply(leaderboardText('refer')); });
bot.hears('🎁 গিফট কোড', ctx => ctx.reply('🎟 গিফট কোড রিডিম করতে /redeem CODE লিখুন।'));
bot.command('redeem', async ctx => {
  const code = String((ctx.message.text.split(/\s+/)[1] || '')).toUpperCase();
  if (!code) return ctx.reply('ব্যবহার: /redeem CODE');
  const g = giftCodes.find(x => String(x.code).toUpperCase() === code && x.active !== false);
  if (!g) return ctx.reply('❌ কোডটি পাওয়া যায়নি বা বন্ধ।');
  if (!Array.isArray(g.redeemedBy)) g.redeemedBy = [];
  if (g.redeemedBy.includes(String(ctx.from.id))) return ctx.reply('এই কোড আপনি আগেই ব্যবহার করেছেন।');
  if (g.redeemedBy.length >= Number(g.uses || 1)) return ctx.reply('এই কোডের ব্যবহারসীমা শেষ।');
  const u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  u.balance = roundMoney((u.balance || 0) + Number(g.amount));
  u.totalEarned = roundMoney((u.totalEarned || 0) + Number(g.amount));
  g.redeemedBy.push(String(ctx.from.id));
  save('giftcodes.json', giftCodes);
  save('users.json', users);
  return ctx.reply('✅ গিফট কোড সফল! আপনার ব্যালেন্সে ' + formatTk(g.amount) + ' টাকা যোগ হয়েছে।');
});
bot.action('gift_admin', async ctx => {
  if (!isAdmin(ctx)) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('🎟 গিফট কোড ম্যানেজমেন্ট', { reply_markup: { inline_keyboard: [
    [{ text: '➕ নতুন কোড তৈরি', callback_data: 'gift_create' }],
    [{ text: '📋 কোডের তালিকা', callback_data: 'gift_list' }]
  ] } });
});
bot.action('gift_create', async ctx => {
  if (!isAdmin(ctx)) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'gift_create';
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('নতুন কোড দিন: CODE | টাকা | ব্যবহারসংখ্যা\nউদাহরণ: EARN50 | 50 | 100');
});
bot.action('gift_list', async ctx => {
  if (!isAdmin(ctx)) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!giftCodes.length) return ctx.reply('এখনো কোনো গিফট কোড তৈরি হয়নি।');
  const rows = giftCodes.slice(-30).reverse().map(g => [{ text: (g.active === false ? '⛔ ' : '🎟 ') + g.code + ' | ' + formatTk(g.amount) + ' টাকা | ' + ((g.redeemedBy || []).length) + '/' + (g.uses || 1), callback_data: 'gift_manage_' + String(g.id || g.code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) }]);
  rows.push([{ text: '🔙 গিফট কোড মেনু', callback_data: 'gift_admin' }]);
  return ctx.reply('📋 গিফট কোড তালিকা (সর্বশেষ ৩০টি):', { reply_markup: { inline_keyboard: rows } });
});
bot.action(/^gift_manage_(.+)$/, async ctx => {
  if (!isAdmin(ctx)) return;
  const key = String(ctx.match[1]);
  const g = giftCodes.find(x => String(x.id || x.code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) === key);
  if (!g) return ctx.reply('কোডটি পাওয়া যায়নি।');
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('কোড: ' + g.code + '\nপরিমাণ: ' + formatTk(g.amount) + ' টাকা\nব্যবহার: ' + ((g.redeemedBy || []).length) + '/' + (g.uses || 1) + '\nঅবস্থা: ' + (g.active === false ? 'বন্ধ' : 'চালু'), { reply_markup: { inline_keyboard: [
    [{ text: g.active === false ? '🟢 চালু করুন' : '🔴 বন্ধ করুন', callback_data: 'gift_toggle_' + key }],
    [{ text: '🗑️ মুছে ফেলুন', callback_data: 'gift_delete_' + key }],
    [{ text: '🔙 তালিকা', callback_data: 'gift_list' }]
  ] } });
});
bot.action(/^gift_toggle_(.+)$/, async ctx => {
  if (!isAdmin(ctx)) return;
  const key = String(ctx.match[1]);
  const g = giftCodes.find(x => String(x.id || x.code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) === key);
  if (!g) return ctx.reply('কোডটি পাওয়া যায়নি।');
  g.active = g.active === false;
  save('giftcodes.json', giftCodes);
  try { await ctx.answerCbQuery(g.active ? 'কোড চালু' : 'কোড বন্ধ'); } catch (e) {}
  return ctx.reply('✅ ' + g.code + ' কোড ' + (g.active ? 'চালু' : 'বন্ধ') + ' করা হয়েছে।');
});
bot.action(/^gift_delete_(.+)$/, async ctx => {
  if (!isAdmin(ctx)) return;
  const key = String(ctx.match[1]);
  const idx = giftCodes.findIndex(x => String(x.id || x.code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) === key);
  if (idx < 0) return ctx.reply('কোডটি পাওয়া যায়নি।');
  const [g] = giftCodes.splice(idx, 1);
  const giftAudit = load('giftcode-audit.json', []);
  giftAudit.push({ action: 'deleted', code: g.code, amount: g.amount, redeemedBy: (g.redeemedBy || []).slice(), at: Date.now(), by: String(ctx.from.id) });
  save('giftcode-audit.json', giftAudit);
  save('giftcodes.json', giftCodes);
  try { await ctx.answerCbQuery('কোড মুছে ফেলা হয়েছে'); } catch (e) {}
  return ctx.reply('🗑️ ' + g.code + ' মুছে ফেলা হয়েছে।');
});
bot.action('leader_bonus_panel', async ctx => {
  if (!isAdmin(ctx)) return;
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('🏆 বর্তমান টাস্ক বিজয়ী বোনাস: ' + formatTk(settings.taskWinnerBonus || 0) + ' টাকা\n👥 রেফার বিজয়ী বোনাস: ' + formatTk(settings.referWinnerBonus || 0) + ' টাকা', { reply_markup: { inline_keyboard: [[{ text: 'টাস্ক বোনাস সেট', callback_data: 'set_task_bonus' }, { text: 'রেফার বোনাস সেট', callback_data: 'set_refer_bonus' }], [{ text: 'বিজয়ীদের বোনাস দিন', callback_data: 'award_leaders' }], [{ text: '♻️ নতুন রাউন্ড শুরু (রিসেট)', callback_data: 'reset_leader_awards' }]] } });
});
bot.action('set_task_bonus', async ctx => { if (!isAdmin(ctx)) return; ctx.session.adminInputMode = 'task_bonus'; return ctx.reply('টাস্ক লিডার বোনাসের টাকা লিখুন।'); });
bot.action('set_refer_bonus', async ctx => { if (!isAdmin(ctx)) return; ctx.session.adminInputMode = 'refer_bonus'; return ctx.reply('রেফার লিডার বোনাসের টাকা লিখুন।'); });
bot.action('award_leaders', async ctx => {
  if (!isAdmin(ctx)) return;
  if (!settings.leaderBonusAwards || typeof settings.leaderBonusAwards !== 'object') settings.leaderBonusAwards = {};
  const winners = [['task', getLeaderboard('task')[0], Number(settings.taskWinnerBonus || 0), 'টাস্ক'], ['refer', getLeaderboard('refer')[0], Number(settings.referWinnerBonus || 0), 'রেফার']];
  const out = [];
  for (const [kind, winner, amount, label] of winners) {
    if (!winner || winner.score <= 0 || amount <= 0) continue;
    const awardKey = kind;
    if (settings.leaderBonusAwards[awardKey]) { out.push(label + ': আগেই দেওয়া হয়েছে (' + winner.uid + ')'); continue; }
    const u = ensureUserObj(winner.uid);
    u.balance = roundMoney((u.balance || 0) + amount);
    u.totalEarned = roundMoney((u.totalEarned || 0) + amount);
    settings.leaderBonusAwards[awardKey] = { uid: winner.uid, amount, score: winner.score, at: Date.now() };
    out.push(label + ': ' + winner.uid + ' +' + formatTk(amount));
  }
  save('users.json', users);
  saveSettings();
  try { await ctx.answerCbQuery('প্রক্রিয়া সম্পন্ন'); } catch (e) {}
  return ctx.reply(out.length ? '🏆 বোনাসের ফলাফল\n' + out.join('\n') : 'বোনাস দেওয়ার মতো পরিমাণ সেট নেই।');
});
bot.action('reset_leader_awards', async ctx => {
  if (!isAdmin(ctx)) return;
  settings.leaderBonusAwards = {};
  saveSettings();
  try { await ctx.answerCbQuery('নতুন রাউন্ড শুরু হয়েছে'); } catch (e) {}
  return ctx.reply('♻️ লিডারবোর্ড বোনাসের পুরোনো রেকর্ড রিসেট হয়েছে। এখন নতুন রাউন্ডে একবার বোনাস দেওয়া যাবে।');
});
bot.action('user_admin', async ctx => { if (!isAdmin(ctx)) return; if (!ctx.session) ctx.session = {}; ctx.session.adminInputMode = 'user_action'; return ctx.reply('ইউজার নিয়ন্ত্রণ: BAN ID অথবা UNBAN ID লিখুন।'); });
bot.action('bot_text_settings', async ctx => { if (!isAdmin(ctx)) return; return ctx.reply('কোনটি পরিবর্তন করবেন?', { reply_markup: { inline_keyboard: [[{ text: 'বটের নাম', callback_data: 'set_bot_name' }, { text: 'স্বাগতম বার্তা', callback_data: 'set_welcome' }]] } }); });
bot.action('set_bot_name', async ctx => { if (!isAdmin(ctx)) return; ctx.session.adminInputMode = 'bot_name'; return ctx.reply('নতুন বটের প্রদর্শিত নাম লিখুন। এটি বটের মেসেজে দেখাবে; Telegram-এর আসল নাম/username BotFather থেকে বদলাতে হয়।'); });
bot.action('set_welcome', async ctx => { if (!isAdmin(ctx)) return; ctx.session.adminInputMode = 'welcome_message'; return ctx.reply('নতুন স্বাগতম বার্তা লিখুন।'); });

// ===== ERROR HANDLING, TIMERS, SERVER & GRACEFUL SHUTDOWN =====
bot.catch((err, ctx) => {
  console.error('Bot error on', ctx && ctx.updateType, err && err.message ? err.message : err);
});

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Bot is running');
});
server.listen(PORT, () => {
  console.log('🌐 HTTP server listening on port', PORT);
});

const leaveCheckTimer = setInterval(() => {
  checkAllJoinedChannelsForLeaves();
}, CHANNEL_LEAVE_CHECK_MS);

const leaderboardTimer = setInterval(() => {
  if (Date.now() >= leaderboardNextUpdate) {
    refreshLeaderboardSnapshot();
  }
}, 60 * 60 * 1000);

let isShuttingDown = false;
function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('🛑 Received ' + signal + ', stopping bot...');

  clearInterval(leaveCheckTimer);
  clearInterval(leaderboardTimer);

  try {
    bot.stop(signal);
  } catch (e) {}

  server.close(() => {
    console.log('✅ HTTP server closed');
    process.exit(0);
  });

  setTimeout(() => {
    process.exit(1);
  }, 5000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

bot.launch({
  allowedUpdates: ['message', 'callback_query', 'chat_member']
}).then(() => {
  console.log('✅ Telegram bot launched');
}).catch((err) => {
  console.error('❌ Bot launch failed:', err);
  shutdown('LAUNCH_ERROR');
});
