const http = require('http');
http.createServer((req, res) => {
  res.writeHead(200);
  res.end('Bot is running');
}).listen(process.env.PORT || 10000);

require('dotenv').config();
const { Telegraf, session } = require('telegraf');
const fs = require('fs');

const bot = new Telegraf(process.env.BOT_TOKEN);

// ===== CONFIG: FORCE JOIN & SUPPORT =====
const FORCE_CHANNEL = '@BDFIRESQUAD1';
const FORCE_CHANNEL_URL = 'https://t.me/BDFIRESQUAD1';
const SUPPORT_USERNAME = '@EarnKingBD0';
const SUPPORT_URL = 'https://t.me/EarnKingBD0';

// ===== SESSION & CREATE TIMING CONFIG =====
const NEW_GMAIL_SESSION_MS = 10 * 60 * 1000; // ১০ মিনিট
const MIN_CREATE_WAIT_MS = 15 * 1000;       // ক্রিয়েট করার জন্য ন্যূনতম ১৫ সেকেন্ড সময়

// ===== PROFILE TOP FIX - একদম উপরে, সবার আগে =====
bot.use(async (ctx, next) => {
  try {
    const txt = ctx.message && ctx.message.text ? ctx.message.text.trim() : '';
    if (txt === '👤 প্রোফাইল') {
      console.log('PROFILE PRESSED by', ctx.from.id);
      await showProfile(ctx);
      return;
    }
  } catch (e) {
    console.log('Profile top error:', e.message);
  }
  return next();
});

bot.use(session());

// GROUP BLOCK - গ্রুপে বট কাজ করবো না, শুধু প্রাইভেটে
bot.use(async (ctx, next) => {
  try {
    if (ctx.chat && ctx.chat.type !== 'private') {
      return;
    }
  } catch (e) {}
  return next();
});

const ADMIN_ID = 8994879243;

const CATS = [
  '📢 চ্যানেল জয়েন',
  '👍 ফেসবুক ফলো',
  '❤️ ফেসবুক লাইক',
  '💬 ফেসবুক কমেন্ট',
  '📺 ইউটিউব ফলো',
  '👍 ইউটিউব লাইক',
  '💬 ইউটিউব কমেন্ট',
  '➕ টিকটক ফলো',
  '❤️ টিকটক লাইক',
  '💼 মাইক্রো জব',
  '📝 নিউ জব পোস্ট',
  '🆕 নিউ জিমেইল সেল'
];

// প্রমোশন বাটন হিসেবে যে ক্যাটাগরিগুলো দেখানো হবে
const PROMO_CATS = [
  '📢 চ্যানেল জয়েন',
  '💼 মাইক্রো জব',
  '👍 ফেসবুক ফলো',
  '❤️ ফেসবুক লাইক',
  '💬 ফেসবুক কমেন্ট',
  '📺 ইউটিউব ফলো',
  '👍 ইউটিউব লাইক',
  '💬 ইউটিউব কমেন্ট',
  '➕ টিকটক ফলো',
  '❤️ টিকটক লাইক'
];

const LIMIT_EXCLUDED_CATS = ['💼 মাইক্রো জব', '📝 নিউ জব পোস্ট', '🆕 নিউ জিমেইল সেল'];
const MIN_LIMITED_PRICE = 0.1;  // সর্বনিম্ন ১০ পয়সা (0.10 টাকা)
const MIN_TASK_LIMIT = 0;       // সর্বনিম্ন লিমিট 0
const MAX_TASK_LIMIT = 100000;  // সর্বোচ্চ লিমিট 100,000 (এক লক্ষ)

function hasLimitSystem(cat) {
  return !LIMIT_EXCLUDED_CATS.includes(cat);
}

function roundMoney(val) {
  const num = Number(val);
  if (isNaN(num)) return 0;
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

// ===== TWO-COLUMN (দুই সাইডে) BUTTON PAIR HELPER =====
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
function catOf(code) { return CATS[parseInt(code.replace('c', '')) - 1] || code; }
function load(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function save(f, d) { fs.writeFileSync(f, JSON.stringify(d, null, 2)); }

let users = load('users.json', {});
let tasks = load('tasks.json', []);
let ads = load('ads.json', []);
let withdraws = load('withdraws.json', []);
let proofs = load('proofs.json', []);
let newGmails = load('new_gmails.json', []);
let promoOrders = load('promo_orders.json', []);

// ===== SETTINGS: REFER BONUS, NEW GMAIL RATE, JOB POST & PROMO CONFIG =====
let settings = load('settings.json', {
  referBonus: 5,
  newGmailRate: 12,
  jobPostNumber: '01700000000',
  bkashNumber: '01700000000',
  nagadNumber: '01800000000',
  userTaskRewardRate: 0.5, // ইউজারকে প্রতি কাজ সম্পন্ন করলে কত টাকা পাবে
  promoRates: {
    '📢 চ্যানেল জয়েন': 1,
    '💼 মাইক্রো জব': 2,
    '👍 ফেসবুক ফলো': 0.5,
    '❤️ ফেসবুক লাইক': 0.3,
    '💬 ফেসবুক কমেন্ট': 0.5,
    '📺 ইউটিউব ফলো': 0.8,
    '👍 ইউটিউব লাইক': 0.4,
    '💬 ইউটিউব কমেন্ট': 0.6,
    '➕ টিকটক ফলো': 0.6,
    '❤️ টিকটক লাইক': 0.3
  },
  microJob: {
    jobId: 1,
    description: 'নিচের লিংকে গিয়ে নির্দেশনা অনুযায়ী কাজটি সম্পন্ন করুন এবং একটি পরিষ্কার স্ক্রিনশট তুলে প্রুফ জমা দিন।',
    link: 'https://t.me/BDFIRESQUAD1',
    rate: 5
  }
});

if (typeof settings.referBonus !== 'number' || isNaN(settings.referBonus)) settings.referBonus = 5;
if (typeof settings.newGmailRate !== 'number' || isNaN(settings.newGmailRate)) settings.newGmailRate = 12;
if (!settings.jobPostNumber) settings.jobPostNumber = '01700000000';
if (!settings.bkashNumber) settings.bkashNumber = '01700000000';
if (!settings.nagadNumber) settings.nagadNumber = '01800000000';
if (typeof settings.userTaskRewardRate !== 'number' || isNaN(settings.userTaskRewardRate)) settings.userTaskRewardRate = 0.5;
if (!settings.promoRates || typeof settings.promoRates !== 'object') {
  settings.promoRates = {};
}
PROMO_CATS.forEach(c => {
  if (typeof settings.promoRates[c] !== 'number' || isNaN(settings.promoRates[c])) {
    settings.promoRates[c] = 1;
  }
});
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

  let email = '';
  let attempts = 0;
  do {
    const randNum = Math.floor(1000 + Math.random() * 9000);
    email = `ihbd.${cleanName}${uidTail}${randNum}@gmail.com`;
    attempts++;
  } while (
    attempts < 25 &&
    newGmails.some(x => String(x.email).toLowerCase() === email)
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

  return { email, password: pass };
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

// ===== HELPER: USER COMPLETED / SUBMITTED TASKS =====
function ensureUserObj(uid, firstName) {
  const id = String(uid);
  if (!users[id]) {
    users[id] = {
      balance: 0,
      totalEarned: 0,
      referCount: 0,
      name: firstName || 'User',
      referredBy: null,
      completedTasks: []
    };
  }
  if (!Array.isArray(users[id].completedTasks)) {
    users[id].completedTasks = [];
  }
  return users[id];
}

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
        [{ text: '👥 রেফার' }, { text: '🛠 সাপোর্ট' }],
        [{ text: '💰 ব্যালেন্স' }, { text: '💸 উইথড্র' }],
        [{ text: '🎬 অ্যাড দেখুন' }, { text: '🆕 নিউ জিমেইল সেল' }]
      ],
      resize_keyboard: true
    }
  };
}

// ===== BUILD USER NEW JOB POST BUTTONS (সব প্রমোশন ক্যাটাগরির বাটন) =====
function buildUserJobPostKeyboard() {
  const btns = PROMO_CATS.map((cat, idx) => {
    const rate = formatTk(settings.promoRates[cat] || 1);
    return {
      text: cat + ' (' + rate + ' Tk)',
      callback_data: 'promo_cat_' + idx
    };
  });
  return { inline_keyboard: toTwoColumns(btns) };
}

// ===== OPEN USER NEW JOB POST VIEW =====
async function openNewJobPostView(ctx) {
  const num = settings.jobPostNumber || '01700000000';
  let rateLines = '';
  PROMO_CATS.forEach(c => {
    rateLines += '• ' + c + ': *' + formatTk(settings.promoRates[c] || 1) + ' টাকা* / কাজ\n';
  });

  return ctx.reply(
    '📝 *নিউ জব পোস্ট — প্রমোশন অর্ডার*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '📞 *অ্যাডমিন নম্বর:* `' + num + '`\n' +
    '📲 *বিকাশ:* `' + settings.bkashNumber + '`\n' +
    '📲 *নগদ:* `' + settings.nagadNumber + '`\n\n' +
    '💰 *বর্তমান প্রমোশন রেট তালিকা:*\n' + rateLines +
    '\n👇 নিজের চ্যানেল বা কাজ প্রমোশন করতে নিচের যেকোনো বাটনে চাপ দিন:',
    {
      parse_mode: 'Markdown',
      reply_markup: buildUserJobPostKeyboard()
    }
  );
}

// ===== ADMIN: NEW JOB POST CONTROL PANEL =====
function showNewJobPostAdminPanel(ctx, isEdit = false) {
  const pendingPromoCount = promoOrders.filter(x => x.status === 'pending').length;
  let rateSummary = '';
  PROMO_CATS.forEach(c => {
    rateSummary += '• ' + c + ': *' + formatTk(settings.promoRates[c] || 1) + ' Tk*\n';
  });

  const text =
    '📝 *নিউ জব পোস্ট — অ্যাডমিন কন্ট্রোল*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '📞 *যোগাযোগ নম্বর:* `' + settings.jobPostNumber + '`\n' +
    '💗 *বিকাশ নম্বর:* `' + settings.bkashNumber + '`\n' +
    '📲 *নগদ নম্বর:* `' + settings.nagadNumber + '`\n' +
    '🎁 *কাজ করলে ইউজার রেট:* `' + formatTk(settings.userTaskRewardRate) + ' Tk`\n' +
    '⏳ *পেন্ডিং প্রমোশন অর্ডার:* `' + pendingPromoCount + 'টি`\n\n' +
    '💰 *প্রমোশন ব্যালেন্স/রেট সেটিংস:*\n' + rateSummary +
    '\n👇 নিচ থেকে যেকোনো বাটন দিয়ে কন্ট্রোল করুন:';

  const catRateBtns = PROMO_CATS.map((cat, idx) => ({
    text: '💰 ' + cat + ' (' + formatTk(settings.promoRates[cat] || 1) + ')',
    callback_data: 'adm_prate_' + idx
  }));

  const rows = [
    [
      { text: '📞 নম্বর সেট', callback_data: 'adm_set_jpnum' },
      { text: '📥 পেন্ডিং অর্ডার (' + pendingPromoCount + ')', callback_data: 'adm_promo_list' }
    ],
    [
      { text: '💗 বিকাশ নম্বর', callback_data: 'adm_set_bkash' },
      { text: '📲 নগদ নম্বর', callback_data: 'adm_set_nagad' }
    ],
    [
      { text: '🎁 ইউজার টাস্ক রেট (' + formatTk(settings.userTaskRewardRate) + ')', callback_data: 'adm_set_ureward' },
      { text: '👁 ইউজার ভিউ', callback_data: 'jp_preview_user' }
    ],
    ...toTwoColumns(catRateBtns),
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

// ===== CHECK CHANNEL MEMBERSHIP (FORCE JOIN & AUTO TASK) =====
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
    '👇 শুরু করতে নিচের বাটন থেকে চ্যানেলে জয়েন করুন বা সাপোর্টে প্রশ্ন করুন:',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '📢 চ্যানেল (' + FORCE_CHANNEL + ')', url: FORCE_CHANNEL_URL },
            { text: '💬 সাপোর্ট (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL }
          ],
          [
            { text: '✅ জয়েন করেছি', callback_data: 'check_join' }
          ]
        ]
      }
    }
  );
}

// ===== REGISTER USER & PROCESS REFERRAL BONUS =====
async function completeUserStart(ctx, userId, firstName, refId) {
  const id = String(userId);
  const isNewUser = !users[id];

  if (isNewUser) {
    ensureUserObj(id, firstName);

    if (refId && String(refId) !== id && users[String(refId)]) {
      const rId = String(refId);
      ensureUserObj(rId);
      const bonus = roundMoney(settings.referBonus || 0);
      users[id].referredBy = rId;
      users[rId].balance = roundMoney(Number(users[rId].balance || 0) + bonus);
      users[rId].totalEarned = roundMoney(Number(users[rId].totalEarned || 0) + bonus);
      users[rId].referCount = Number(users[rId].referCount || 0) + 1;

      try {
        await ctx.telegram.sendMessage(
          rId,
          '🎉 নতুন রেফার সফল হয়েছে!\n\n👤 নতুন ইউজার: ' + (firstName || 'User') +
          '\n🎁 রেফার বোনাস: ' + formatTk(bonus) + ' টাকা' +
          '\n💰 বর্তমান ব্যালেন্স: ' + formatTk(users[rId].balance) + ' টাকা'
        );
      } catch (e) {
        console.log('Refer notify error:', e.message);
      }
    }

    save('users.json', users);
  } else {
    ensureUserObj(id, firstName);
    if (firstName && !users[id].name) {
      users[id].name = firstName;
      save('users.json', users);
    }
  }

  return ctx.reply(
    '👑 *স্বাগতম Income House BD তে!*\n' +
    '💰 বর্তমান ব্যালেন্স: *' + formatTk(users[id].balance || 0) + ' Tk*\n' +
    '📢 চ্যানেল: `' + FORCE_CHANNEL + '` | 🛠 সাপোর্ট: `' + SUPPORT_USERNAME + '`\n\n' +
    '👇 নিচ থেকে বাছো:',
    { parse_mode: 'Markdown', ...mainKb() }
  );
}

// ===== START COMMAND WITH PREMIUM WELCOME & FORCE JOIN =====
bot.start(async (ctx) => {
  if (!ctx.session) ctx.session = {};

  const id = String(ctx.from.id);

  let refId = null;
  if (ctx.startPayload) {
    refId = String(ctx.startPayload).trim();
  } else if (ctx.message && ctx.message.text) {
    const parts = ctx.message.text.trim().split(/\s+/);
    if (parts.length > 1) refId = String(parts[1]).trim();
  }

  const joined = await isJoinedChannel(ctx, id);
  if (!joined) {
    ctx.session.pendingRefId = refId || null;
    return sendPremiumWelcomeAndJoinPrompt(ctx, ctx.from.first_name);
  }

  const finalRef = refId || ctx.session.pendingRefId || null;
  ctx.session.pendingRefId = null;
  return completeUserStart(ctx, id, ctx.from.first_name, finalRef);
});

// ===== VERIFY JOIN BUTTON =====
bot.action('check_join', async (ctx) => {
  try { await ctx.answerCbQuery('চেক করা হচ্ছে...'); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  const id = String(ctx.from.id);
  const joined = await isJoinedChannel(ctx, id);

  if (!joined) {
    return ctx.reply(
      '❌ এখনো ' + FORCE_CHANNEL + ' চ্যানেলে জয়েন দেখাচ্ছে না!\nআগে চ্যানেলে জয়েন করে আবার "✅ জয়েন করেছি" বাটনে চাপ দাও।\n\n🛠 কোনো প্রশ্ন থাকলে সাপোর্টে যোগাযোগ করো: ' + SUPPORT_USERNAME,
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '📢 চ্যানেল (' + FORCE_CHANNEL + ')', url: FORCE_CHANNEL_URL },
              { text: '💬 সাপোর্ট (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL }
            ],
            [{ text: '✅ জয়েন করেছি', callback_data: 'check_join' }]
          ]
        }
      }
    );
  }

  const pendingRef = ctx.session.pendingRefId || null;
  ctx.session.pendingRefId = null;
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return completeUserStart(ctx, id, ctx.from.first_name, pendingRef);
});

// ===== OPEN NEW GMAIL CREATOR FLOW (10 MIN SESSION + AUTO CLEANUP) =====
async function openNewGmailCreator(ctx, forceNew = false) {
  if (!ctx.session) ctx.session = {};

  const now = Date.now();
  const rate = formatTk(settings.newGmailRate || 12);
  let draft = ctx.session.generatedNewGmail;

  if (draft && draft.createdAt && (now - draft.createdAt > NEW_GMAIL_SESSION_MS)) {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, draft.messageId);
    ctx.session.generatedNewGmail = null;
    draft = null;
    await ctx.reply('⏰ ১০ মিনিট সময় শেষ হয়ে যাওয়ায় আগের জিমেইল সেশনটি মুছে ফেলা হয়েছে। নতুন জিমেইল তৈরি করা হচ্ছে...');
  }

  if (forceNew && draft && draft.messageId) {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, draft.messageId);
  }

  if (!draft || forceNew) {
    const creds = generateNewGmailCredentials(ctx.from.first_name, ctx.from.id);
    draft = {
      name: ctx.from.first_name || 'User',
      email: creds.email,
      password: creds.password,
      createdAt: now,
      expiresAt: now + NEW_GMAIL_SESSION_MS,
      messageId: null
    };
  }

  const sentMsg = await ctx.reply(
    '🆕 *নিউ জিমেইল সেল*\n\n' +
    '👤 নাম: *' + draft.name + '*\n' +
    '📧 ইউজারনেম: `' + draft.email + '`\n' +
    '🔑 পাসওয়ার্ড: `' + draft.password + '`\n' +
    '💰 রেট: *' + rate + ' টাকা*\n' +
    '⏳ সময়: *১০ মিনিট*\n\n' +
    'উপরের ইউজারনেম ও পাসওয়ার্ড দিয়ে জিমেইল খুলে নিচে *"আমি ক্রিয়েট করছি"* বাটনে চাপ দিন।',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ আমি ক্রিয়েট করছি', callback_data: 'confirm_new_gmail_created' },
            { text: '🔄 পরিবর্তন করুন', callback_data: 'regen_new_gmail' }
          ],
          [
            { text: '❌ বাতিল করুন', callback_data: 'cancel_new_gmail' }
          ]
        ]
      }
    }
  );

  draft.messageId = sentMsg.message_id;
  ctx.session.generatedNewGmail = draft;
  return sentMsg;
}

bot.hears('🆕 নিউ জিমেইল সেল', (ctx) => openNewGmailCreator(ctx, false));

bot.action('regen_new_gmail', async (ctx) => {
  try { await ctx.answerCbQuery('পরিবর্তন হচ্ছে...'); } catch (e) {}
  return openNewGmailCreator(ctx, true);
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
  return ctx.reply('❌ নিউ জিমেইল সেল বাতিল করা হয়েছে।', mainKb());
});

bot.action('confirm_new_gmail_created', async (ctx) => {
  try { await ctx.answerCbQuery('যাচাই করা হচ্ছে...'); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  const draft = ctx.session.generatedNewGmail;
  const now = Date.now();

  if (!draft || !draft.email || !draft.password) {
    return ctx.reply('❌ আগে "🆕 নিউ জিমেইল সেল" থেকে ইউজারনেম ও পাসওয়ার্ড নিন।', mainKb());
  }

  if (draft.createdAt && (now - draft.createdAt > NEW_GMAIL_SESSION_MS)) {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, draft.messageId);
    ctx.session.generatedNewGmail = null;
    return ctx.reply('⏰ ১০ মিনিট সময় পার হয়ে গেছে! আবার "🆕 নিউ জিমেইল সেল" চাপ দিয়ে নতুন করে শুরু করুন।', mainKb());
  }

  if (draft.createdAt && (now - draft.createdAt < MIN_CREATE_WAIT_MS)) {
    const remSec = Math.ceil((MIN_CREATE_WAIT_MS - (now - draft.createdAt)) / 1000);
    return ctx.reply('⚠️ আপনি এখনো জিমেইল ক্রিয়েট করার মতো সময় নেননি! কমপক্ষে ' + remSec + ' সেকেন্ড পরে ক্রিয়েট করে চাপ দিন।');
  }

  const rate = roundMoney(settings.newGmailRate || 12);
  const gid = Date.now();
  const serialNo = getNextNewGmailSerial();
  const timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

  const entry = {
    serialNo: serialNo,
    id: gid,
    userId: ctx.from.id,
    name: ctx.from.first_name || 'User',
    email: draft.email,
    password: draft.password,
    rate: rate,
    status: 'pending',
    time: timeStr
  };

  newGmails.push(entry);
  save('new_gmails.json', newGmails);

  await safeDeleteMessage(
    ctx,
    ctx.chat && ctx.chat.id,
    draft.messageId || (ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id)
  );
  ctx.session.generatedNewGmail = null;

  try {
    await ctx.telegram.sendMessage(
      ADMIN_ID,
      '🔢 সিরিয়াল #' + serialNo + '\n🆕 *নতুন জিমেইল রিকোয়েস্ট*\n\n' +
      '👤 নাম: ' + entry.name + ' (`' + entry.userId + '`)\n' +
      '📧 ইউজারনেম: `' + entry.email + '`\n' +
      '🔑 পাসওয়ার্ড: `' + entry.password + '`\n' +
      '💰 রেট: *' + formatTk(rate) + ' টাকা*\n' +
      '🕒 সময়: ' + timeStr + '\n🆔 ID: ' + gid,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve (' + formatTk(rate) + ' Tk)', callback_data: 'ngok_' + gid },
              { text: '❌ Reject', callback_data: 'ngrj_' + gid }
            ]
          ]
        }
      }
    );
  } catch (e) {
    console.log('Admin new gmail notify error:', e.message);
  }

  return ctx.reply(
    '✅ আপনার জিমেইল রিকোয়েস্ট অ্যাডমিনের কাছে পাঠানো হয়েছে! (সিরিয়াল #' + serialNo + ')\n⏳ অ্যাডমিন Approve করলে ব্যালেন্সে টাকা যোগ হবে।',
    mainKb()
  );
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

// ===== SUPPORT BUTTON (@EarnKingBD0) =====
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
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const bal = roundMoney(u.balance || 0);
  if (bal < 30) {
    return ctx.reply('❌ ব্যালেন্স: ' + formatTk(bal) + ' টাকা\nসর্বনিম্ন: ৩০ টাকা\n৩০ টাকায় পাবা ২৬ টাকা (১৫% চার্জ)');
  }
  return ctx.reply('💸 উইথড্র\n💰 ব্যালেন্স: ' + formatTk(bal) + ' টাকা\n👇 মেথড বাছো:', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '📲 নগদ', callback_data: 'wd_nagad' }, { text: '💗 বিকাশ', callback_data: 'wd_bkash' }]
      ]
    }
  });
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
    { text: '🆕 নিউ জিমেইল লিস্ট', callback_data: 'new_gmail_list' },
    { text: '💸 উইথড্র লিস্ট', callback_data: 'awd' }
  ]);
  rows.push([
    { text: '🎁 Refer Bonus', callback_data: 'arefer' },
    { text: '🎬 অ্যাড লিস্ট', callback_data: 'aad' }
  ]);
  rows.push([
    { text: '📊 রিপোর্ট', callback_data: 'arep' }
  ]);
  return { inline_keyboard: rows };
}

bot.command('admin', (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.reply('❌ তুমি অ্যাডমিন না!');
  return ctx.reply('🛠 অ্যাডমিন প্যানেল\n👇 ক্যাটাগরি বাছো:', { reply_markup: buildAdminMainKeyboard() });
});

bot.command('addad', (ctx) => {
  let parts = ctx.message.text.replace('/addad', '').trim().split('|');
  if (parts.length < 3) return ctx.reply('এইভাবে: /addad নাম | টাকা | লিংক');
  let nid = ads.length ? Math.max(...ads.map(x => x.id)) + 1 : 1;
  ads.push({ id: nid, title: parts[0].trim(), reward: roundMoney(parts[1]), link: parts[2].trim() });
  save('ads.json', ads);
  return ctx.reply('✅ অ্যাড যোগ হইছে');
});

// ===== USER: PROMOTION ORDER FLOW (লিংক -> সংখ্যা -> নগদ/বিকাশ -> স্ক্রিনশট) =====
bot.action(/^promo_cat_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const idx = parseInt(ctx.match[1], 10);
  const cat = PROMO_CATS[idx];
  if (!cat) return;

  const unitRate = roundMoney(settings.promoRates[cat] || 1);
  if (!ctx.session) ctx.session = {};
  ctx.session.promoFlow = {
    cat,
    unitRate,
    step: 'ask_link',
    link: null,
    qty: null,
    totalAmount: null,
    method: null
  };

  return ctx.reply(
    '📌 *' + cat + '* প্রমোশন অর্ডার\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '💰 নির্ধারিত রেট: *' + formatTk(unitRate) + ' টাকা* / কাজ\n' +
    '📞 অ্যাডমিন নম্বর: `' + settings.jobPostNumber + '`\n\n' +
    '🔗 যে চ্যানেল বা কাজটি প্রমোশন করাতে চান, তার **লিংক** লিখে পাঠান:',
    { parse_mode: 'Markdown' }
  );
});

bot.action(/^promo_pay_(nagad|bkash)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session || !ctx.session.promoFlow || ctx.session.promoFlow.step !== 'ask_method') {
    return ctx.reply('❌ প্রমোশন অর্ডার সেশন পাওয়া যায়নি। আবার "📝 নিউ জব পোস্ট" থেকে শুরু করুন।');
  }

  const method = ctx.match[1] === 'nagad' ? 'নগদ' : 'বিকাশ';
  const payNum = method === 'নগদ' ? settings.nagadNumber : settings.bkashNumber;
  const pf = ctx.session.promoFlow;
  pf.method = method;
  pf.step = 'ask_screenshot';

  return ctx.reply(
    '💳 *পেমেন্ট তথ্য (' + method + ')*\n' +
    '━━━━━━━━━━━━━━━━━━━━━━\n' +
    '📌 ক্যাটাগরি: *' + pf.cat + '*\n' +
    '🔗 লিংক: `' + pf.link + '`\n' +
    '🔢 সংখ্যা: *' + pf.qty + 'টি*\n' +
    '💰 মোট পরিশোধযোগ্য টাকা: *' + formatTk(pf.totalAmount) + ' টাকা*\n\n' +
    '📲 *' + method + ' নাম্বার:* `' + payNum + '`\n\n' +
    '✅ উপরের নাম্বারে *' + formatTk(pf.totalAmount) + ' টাকা* পাঠিয়ে **টাকা পাঠানোর স্ক্রিনশট** এখানে পাঠান:',
    { parse_mode: 'Markdown' }
  );
});

// ===== ADMIN: NEW GMAIL CONTROL PANEL =====
function showNewGmailAdminPanel(ctx, isEdit = false) {
  const rate = formatTk(settings.newGmailRate || 12);
  const pendingCount = newGmails.filter(x => x.status === 'pending').length;
  const text =
    '🆕 নিউ জিমেইল সেল - অ্যাডমিন কন্ট্রোল\n\n' +
    '💰 বর্তমান নিউ জিমেইল রেট: ' + rate + ' টাকা\n' +
    '⏳ পেন্ডিং নিউ জিমেইল: ' + pendingCount + 'টি\n\n' +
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
          { text: '📥 নিউ জিমেইল লিস্ট (' + pendingCount + ')', callback_data: 'new_gmail_list' }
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

// ===== USER: ক্যাটাগরি বাটন u1-u12 =====
bot.action(/^u([1-9]|10|11|12)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  if (cat === '🆕 নিউ জিমেইল সেল') {
    return openNewGmailCreator(ctx, false);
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
  return ctx.reply('📂 ' + cat + '\n👇 টাস্ক বাছো (প্রতিটি কাজ একবারই করা যাবে):', {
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
      '\n\n⚠️ চ্যানেলে জয়েন না করলে ব্যালেন্স অ্যাড হবে না।',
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

// ===== AUTO VERIFY CHANNEL JOIN & LIMIT AUTO DELETE =====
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
    '\n💰 তোমার বর্তমান ব্যালেন্স: ' + formatTk(u.balance) + ' টাকা',
    mainKb()
  );
});

bot.action(/^p([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const taskId = parseInt(ctx.match[1]);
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
          { text: '📸 প্রুফ (' + pendingCount + ')', callback_data: 'proof_c10' }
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

// ===== ADMIN: ক্যাটাগরি বাটন a1-a12 =====
bot.action(/^a([1-9]|10|11|12)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  if (cat === '🆕 নিউ জিমেইল সেল') {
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

// ===== ADMIN: NEW JOB POST CONTROLS & PROMO APPROVAL =====
bot.action('adm_set_jpnum', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'jpnum';
  return ctx.reply('📞 নতুন যোগাযোগ নম্বর লিখে পাঠান (বর্তমান: `' + settings.jobPostNumber + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_set_bkash', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'bkash';
  return ctx.reply('💗 নতুন বিকাশ নম্বর লিখে পাঠান (বর্তমান: `' + settings.bkashNumber + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_set_nagad', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'nagad';
  return ctx.reply('📲 নতুন নগদ নম্বর লিখে পাঠান (বর্তমান: `' + settings.nagadNumber + '`)', { parse_mode: 'Markdown' });
});

bot.action('adm_set_ureward', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'ureward';
  return ctx.reply('🎁 কাজ করলে ইউজার প্রতি কাজে কত টাকা পাবে? সংখ্যা লিখে পাঠান (বর্তমান: `' + formatTk(settings.userTaskRewardRate) + '`)', { parse_mode: 'Markdown' });
});

bot.action(/^adm_prate_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  const idx = parseInt(ctx.match[1], 10);
  const cat = PROMO_CATS[idx];
  if (!cat) return;
  if (!ctx.session) ctx.session = {};
  ctx.session.adminInputMode = 'prate_' + idx;
  return ctx.reply(
    '💰 *' + cat + '* প্রমোশনের নতুন রেট (টাকা) লিখে পাঠান:\nবর্তমান রেট: *' + formatTk(settings.promoRates[cat] || 1) + ' টাকা*',
    { parse_mode: 'Markdown' }
  );
});

bot.action('jp_preview_user', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  return openNewJobPostView(ctx);
});

bot.action('adm_promo_list', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (ctx.from.id !== ADMIN_ID) return;
  const list = promoOrders.filter(x => x.status === 'pending');
  if (!list.length) return ctx.reply('📥 এখন কোনো পেন্ডিং প্রমোশন অর্ডার নেই।');
  for (const po of list.slice(0, 10)) {
    await ctx.telegram.sendPhoto(ctx.from.id, po.photo, {
      caption:
        '📌 *নতুন প্রমোশন অর্ডার*\n' +
        '━━━━━━━━━━━━━━━━━━━━━━\n' +
        '👤 ইউজার: ' + po.userName + ' (`' + po.userId + '`)\n' +
        '📂 ক্যাটাগরি: *' + po.cat + '*\n' +
        '🔗 লিংক: `' + po.link + '`\n' +
        '🔢 সংখ্যা: *' + po.qty + 'টি*\n' +
        '💳 মেথড: *' + po.method + '*\n' +
        '💰 মোট টাকা: *' + formatTk(po.totalAmount) + ' টাকা*\n' +
        '🕒 সময়: ' + po.time + '\n🆔 ID: ' + po.id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Approve & Live', callback_data: 'pmok_' + po.id },
            { text: '❌ Reject', callback_data: 'pmrj_' + po.id }
          ]
        ]
      }
    });
  }
});

bot.action(/^pmok_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  const oid = ctx.match[1];
  const po = promoOrders.find(x => String(x.id) === String(oid));
  if (!po || po.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  po.status = 'approved';
  save('promo_orders.json', promoOrders);

  // অ্যাপ্রুভ হলে ইউজারদের জন্য টাস্ক লিস্টে লাইভ যুক্ত হবে
  const nid = tasks.length ? Math.max(...tasks.map(x => x.id)) + 1 : 1;
  const userReward = roundMoney(settings.userTaskRewardRate || 0.5);
  tasks.push({
    id: nid,
    cat: po.cat,
    name: po.cat + ' #' + nid,
    price: userReward,
    link: po.link,
    limit: clampLimit(po.qty),
    completedCount: 0
  });
  save('tasks.json', tasks);

  try {
    await ctx.telegram.sendMessage(
      po.userId,
      '✅ আপনার প্রমোশন অর্ডারটি অ্যাপ্রুভ হয়েছে এবং বটে লাইভ চালু করা হয়েছে!\n\n' +
      '📂 ক্যাটাগরি: ' + po.cat + '\n' +
      '🔗 লিংক: ' + po.link + '\n' +
      '🔢 লিমিট: ' + po.qty + 'টি'
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('✅ প্রমোশন অর্ডার অ্যাপ্রুভ হয়ে টাস্ক লিস্টে যুক্ত হয়েছে!');
});

bot.action(/^pmrj_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  const oid = ctx.match[1];
  const po = promoOrders.find(x => String(x.id) === String(oid));
  if (!po || po.status !== 'pending') {
    await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
    return;
  }

  po.status = 'rejected';
  save('promo_orders.json', promoOrders);

  try {
    await ctx.telegram.sendMessage(
      po.userId,
      '❌ আপনার প্রমোশন অর্ডারটি রিজেক্ট করা হয়েছে!\n\n📂 ক্যাটাগরি: ' + po.cat + '\n🔗 লিংক: ' + po.link
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('❌ প্রমোশন অর্ডার রিজেক্ট করা হয়েছে।');
});

// ===== ADMIN: NEW GMAIL RATE +/-, CUSTOM & QUEUE LIST & APPROVE/REJECT =====
bot.action(/^ng_rate_([mp])(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2], 10);
  settings.newGmailRate = Math.max(0, roundMoney(Number(settings.newGmailRate || 0) + sign * val));
  saveSettings();
  return showNewGmailAdminPanel(ctx, true);
});

bot.action('set_new_gmail_rate', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingNewGmailRate = true;
  return ctx.reply('💰 নিউ জিমেইলের নতুন রেট কত টাকা করবা?\n\nশুধু সংখ্যাটা পাঠাও (যেমন: 15)\nবর্তমান রেট: ' + formatTk(settings.newGmailRate || 12) + ' টাকা');
});

bot.action('new_gmail_list', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const list = newGmails
    .filter(x => x.status === 'pending')
    .sort((a, b) => (a.serialNo || a.id) - (b.serialNo || b.id));
  if (!list.length) return ctx.reply('📥 এখন কোনো পেন্ডিং নিউ জিমেইল রিকোয়েস্ট নেই।');
  await ctx.reply('📥 পেন্ডিং নিউ জিমেইল লিস্ট (' + list.length + 'টি):');
  for (let g of list.slice(0, 10)) {
    const sl = g.serialNo || '?';
    await ctx.telegram.sendMessage(
      ctx.from.id,
      '🔢 সিরিয়াল #' + sl + '\n🆕 *নতুন জিমেইল রিকোয়েস্ট*\n\n' +
      '👤 নাম: ' + g.name + ' (`' + g.userId + '`)\n' +
      '📧 ইউজারনেম: `' + g.email + '`\n' +
      '🔑 পাসওয়ার্ড: `' + g.password + '`\n' +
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
      '✅ আপনার নিউ জিমেইল কাজটি অ্যাপ্রুভ হয়েছে!\n\n📧 ইউজারনেম: `' + g.email + '`' +
      '\n💰 যোগ হয়েছে: ' + formatTk(reward) + ' টাকা' +
      '\n💰 বর্তমান ব্যালেন্স: ' + formatTk(u.balance) + ' টাকা',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

bot.action(/^ngrj_(\d+)$/, async (ctx) => {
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
      '❌ আপনার নিউ জিমেইল কাজটি রিজেক্ট হয়েছে!\n\n📧 ইউজারনেম: `' + g.email + '`',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}

  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

// ===== ADMIN: MICRO JOB ACTIONS =====
bot.action('mj_edit_desc', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjDesc = true;
  return ctx.reply('📝 মাইক্রো জবে ইউজারদের কী কাজ করতে হবে তা লিখে পাঠাও:');
});

bot.action('mj_edit_link', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjLink = true;
  return ctx.reply('🔗 মাইক্রো জবের নতুন লিংকটি পাঠাও (যেমন: https://example.com):');
});

bot.action('mj_edit_rate', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingMjRate = true;
  return ctx.reply('💰 মাইক্রো জবের নতুন রেট কত টাকা করবা? শুধু সংখ্যাটা পাঠাও (যেমন: 10):');
});

bot.action(/^mj_rate_([mp])(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const sign = ctx.match[1] === 'p' ? 1 : -1;
  const val = parseInt(ctx.match[2]);
  settings.microJob.rate = Math.max(0, roundMoney(Number(settings.microJob.rate || 0) + sign * val));
  saveSettings();
  return showMicroJobAdminPanel(ctx, true);
});

bot.action('mj_reset_job', async (ctx) => {
  try { await ctx.answerCbQuery('নতুন জব চালু হয়েছে'); } catch (e) {}
  settings.microJob.jobId = Number(settings.microJob.jobId || 1) + 1;
  saveSettings();
  await ctx.reply('✅ মাইক্রো জব নতুন কাজ হিসেবে রিসেট করা হয়েছে! এখন ইউজাররা নতুনভাবে এই কাজটি করতে পারবে।');
  return showMicroJobAdminPanel(ctx, false);
});

// ===== ADMIN: PROOF QUEUE BY CATEGORY =====
bot.action(/^proof_(c[1-9]|c10|c11|c12)$/, async (ctx) => {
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  return ctx.reply('🛠 অ্যাডমিন প্যানেল', { reply_markup: buildAdminMainKeyboard() });
});

bot.action(/^add_(c[1-9]|c10|c11|c12)$/, async (ctx) => {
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

bot.action(/^lnk_(c[1-9]|c10|c11|c12)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_link = catOf(ctx.match[1]);
  return ctx.reply('✏️ লিংক চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন লিংক');
});

bot.action(/^prc_(c[1-9]|c10|c11|c12)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  const cat = catOf(ctx.match[1]);
  ctx.session.admin_price = cat;
  if (hasLimitSystem(cat)) {
    return ctx.reply('💰 টাকা চেঞ্জ করো (সর্বনিম্ন 0.10 টাকা / ১০ পয়সা)\nএইভাবে পাঠাও:\nনাম | নতুন টাকা\nযেমন:\nচ্যানেল ১ | 0.10');
  }
  return ctx.reply('💰 টাকা চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন টাকা');
});

bot.action(/^lim_(c[1-9]|c10|c11|c12)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_limit = catOf(ctx.match[1]);
  return ctx.reply('📊 লিমিট চেঞ্জ করো (0 থেকে 100000 / এক লক্ষ পর্যন্ত)\nএইভাবে পাঠাও:\nনাম | নতুন লিমিট\nযেমন:\nচ্যানেল ১ | 100000');
});

bot.action('awd', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let list = withdraws.filter(x => (x._status || x.status) === 'pending');
  if (!list.length) return ctx.reply('💸 উইথড্র লিস্ট\n\nএখনো কোনো পেন্ডিং উইথড্র নাই।');
  await ctx.reply('💸 উইথড্র লিস্ট\n\nমোট পেন্ডিং: ' + list.length + 'টা\n👇 নিচে একটা একটা করে আসতেছে');
  for (let w of list.slice(0, 10)) {
    let nm = w._name || w.name || w._username || 'Unknown';
    let num = w._number || w.number || w._num || 'নাই';
    let amt = w._amount || w.amount || 0;
    let net = w._get || w.net || w._payout || Math.floor(amt * 0.85);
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  let msg = '🎬 অ্যাড লিস্ট:\n';
  ads.forEach(a => { msg += '\n' + a.title + ' - ' + formatTk(a.reward) + ' Tk - ' + a.link; });
  return ctx.reply(msg + '\n\nনতুন অ্যাড: /addad নাম | টাকা | লিংক');
});

bot.action('arep', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let total = Object.values(users).reduce((a, b) => roundMoney(a + (b.balance || 0)), 0);
  return ctx.reply(
    '📊 রিপোর্ট\n👥 ইউজার: ' + Object.keys(users).length + ' জন' +
    '\n💰 মোট ব্যালেন্স: ' + formatTk(total) + ' টাকা' +
    '\n📋 টাস্ক: ' + tasks.length + 'টা' +
    '\n📌 প্রমোশন অর্ডার: ' + promoOrders.length + 'টা' +
    '\n🆕 নিউ জিমেইল: ' + newGmails.length + 'টা' +
    '\n💸 উইথড্র: ' + withdraws.length + 'টা'
  );
});

// ===== AD APPROVE / REJECT =====
bot.action(/^adok_([0-9]+)_([0-9.]+)$/, async (ctx) => {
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  try { await ctx.telegram.sendMessage(ctx.match[1], '❌ আপনার কাজটি রিজেক্ট হয়েছে!'); } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
});

// ===== WITHDRAW =====
bot.action(['wd_nagad', 'wd_bkash'], async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.step = 'wd_num';
  ctx.session.method = ctx.callbackQuery.data === 'wd_nagad' ? 'নগদ' : 'বিকাশ';
  return ctx.reply('✅ ' + ctx.session.method + ' সিলেক্ট করছো\n\n📋 সর্বনিম্ন: ৩০ টাকা\n📉 ১৫% চার্জ কাটা হবে\n৩০ টাকায় পাবা ২৬ টাকা\n\n📱 এখন তোমার ' + ctx.session.method + ' নাম্বারটা পাঠাও');
});

// ===== PHOTO =====
bot.on('photo', async (ctx) => {
  if (!ctx.session) ctx.session = {};

  // প্রমোশন পেমেন্ট স্ক্রিনশট সাবমিশন
  if (ctx.session.promoFlow && ctx.session.promoFlow.step === 'ask_screenshot') {
    const pf = ctx.session.promoFlow;
    const photo = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    const oid = Date.now();
    const timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

    const orderObj = {
      id: oid,
      userId: ctx.from.id,
      userName: ctx.from.first_name || 'User',
      cat: pf.cat,
      link: pf.link,
      qty: pf.qty,
      unitRate: pf.unitRate,
      totalAmount: pf.totalAmount,
      method: pf.method,
      photo,
      status: 'pending',
      time: timeStr
    };

    promoOrders.push(orderObj);
    save('promo_orders.json', promoOrders);
    ctx.session.promoFlow = null;

    try {
      await ctx.telegram.sendPhoto(ADMIN_ID, photo, {
        caption:
          '📌 *নতুন প্রমোশন অর্ডার (স্ক্রিনশটসহ)*\n' +
          '━━━━━━━━━━━━━━━━━━━━━━\n' +
          '👤 ইউজার: ' + orderObj.userName + ' (`' + orderObj.userId + '`)\n' +
          '📂 ক্যাটাগরি: *' + orderObj.cat + '*\n' +
          '🔗 লিংক: `' + orderObj.link + '`\n' +
          '🔢 সংখ্যা: *' + orderObj.qty + 'টি*\n' +
          '💳 মেথড: *' + orderObj.method + '*\n' +
          '💰 মোট টাকা: *' + formatTk(orderObj.totalAmount) + ' টাকা*\n' +
          '🕒 সময়: ' + timeStr + '\n🆔 ID: ' + oid,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve & Live', callback_data: 'pmok_' + oid },
              { text: '❌ Reject', callback_data: 'pmrj_' + oid }
            ]
          ]
        }
      });
    } catch (e) {}

    return ctx.reply(
      '✅ আপনার প্রমোশন পেমেন্ট স্ক্রিনশট অ্যাডমিনের কাছে পাঠানো হয়েছে!\n⏳ অ্যাডমিন চেক করে Approve করলে কাজটি লাইভ চালু হয়ে যাবে।',
      mainKb()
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

  // অ্যাডমিন ইনপুট হ্যান্ডলার
  if (ctx.session.adminInputMode && ctx.from.id === ADMIN_ID) {
    const mode = ctx.session.adminInputMode;
    ctx.session.adminInputMode = null;

    if (mode === 'jpnum') {
      settings.jobPostNumber = txt;
      saveSettings();
      await ctx.reply('✅ যোগাযোগ নম্বর আপডেট হয়েছে: `' + txt + '`', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }
    if (mode === 'bkash') {
      settings.bkashNumber = txt;
      saveSettings();
      await ctx.reply('✅ বিকাশ নম্বর আপডেট হয়েছে: `' + txt + '`', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }
    if (mode === 'nagad') {
      settings.nagadNumber = txt;
      saveSettings();
      await ctx.reply('✅ নগদ নম্বর আপডেট হয়েছে: `' + txt + '`', { parse_mode: 'Markdown' });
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
    if (mode.startsWith('prate_')) {
      const idx = parseInt(mode.replace('prate_', ''), 10);
      const cat = PROMO_CATS[idx];
      const val = roundMoney(txt);
      if (!cat || isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠান।');
      settings.promoRates[cat] = val;
      saveSettings();
      await ctx.reply('✅ *' + cat + '* প্রমোশন রেট সেট হয়েছে: *' + formatTk(val) + ' টাকা*', { parse_mode: 'Markdown' });
      return showNewJobPostAdminPanel(ctx, false);
    }
  }

  // ইউজার প্রমোশন ফ্লো: লিংক -> সংখ্যা -> মেথড বাটন
  if (ctx.session.promoFlow) {
    const pf = ctx.session.promoFlow;

    if (pf.step === 'ask_link') {
      if (!txt.startsWith('http://') && !txt.startsWith('https://') && !txt.startsWith('@')) {
        return ctx.reply('❌ সঠিক লিংক বা @username পাঠান (যেমন: https://t.me/mychannel):');
      }
      pf.link = txt;
      pf.step = 'ask_qty';
      return ctx.reply(
        '✅ লিংক গ্রহণ করা হয়েছে: `' + txt + '`\n' +
        '💰 প্রতিটির রেট: *' + formatTk(pf.unitRate) + ' টাকা*\n\n' +
        '🔢 কতটি কাজ/জয়েন/লাইক/ফলো করাতে চান, সেই **সংখ্যা** লিখে পাঠান (যেমন: 50):',
        { parse_mode: 'Markdown' }
      );
    }

    if (pf.step === 'ask_qty') {
      const qty = parseInt(txt, 10);
      if (isNaN(qty) || qty <= 0) {
        return ctx.reply('❌ দয়া করে ১-এর বেশি সঠিক সংখ্যা পাঠান (যেমন: 50):');
      }
      const totalAmount = roundMoney(qty * pf.unitRate);
      pf.qty = qty;
      pf.totalAmount = totalAmount;
      pf.step = 'ask_method';

      return ctx.reply(
        '📊 *অর্ডার সারসংক্ষেপ*\n' +
        '━━━━━━━━━━━━━━━━━━━━━━\n' +
        '📂 ক্যাটাগরি: *' + pf.cat + '*\n' +
        '🔗 লিংক: `' + pf.link + '`\n' +
        '🔢 সংখ্যা: *' + qty + 'টি*\n' +
        '💵 প্রতিটির রেট: *' + formatTk(pf.unitRate) + ' টাকা*\n' +
        '💰 মোট টাকা: *' + formatTk(totalAmount) + ' টাকা*\n\n' +
        '👇 টাকা পাঠানোর জন্য মেথড সিলেক্ট করুন:',
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '📲 নগদ', callback_data: 'promo_pay_nagad' },
                { text: '💗 বিকাশ', callback_data: 'promo_pay_bkash' }
              ]
            ]
          }
        }
      );
    }
  }

  if (ctx.session.waitingMjDesc) {
    settings.microJob.description = txt;
    saveSettings();
    ctx.session.waitingMjDesc = false;
    await ctx.reply('✅ মাইক্রো জবের কাজের বিবরণ আপডেট হয়েছে!');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingMjLink) {
    if (!txt.startsWith('http://') && !txt.startsWith('https://')) {
      return ctx.reply('❌ সঠিক লিংক দাও (শুরুতে https:// বা http:// থাকতে হবে):');
    }
    settings.microJob.link = txt;
    saveSettings();
    ctx.session.waitingMjLink = false;
    await ctx.reply('✅ মাইক্রো জবের লিংক আপডেট হয়েছে!');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingMjRate) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও (যেমন: 10):');
    settings.microJob.rate = val;
    saveSettings();
    ctx.session.waitingMjRate = false;
    await ctx.reply('✅ মাইক্রো জবের রেট আপডেট হয়েছে: ' + formatTk(val) + ' টাকা');
    return showMicroJobAdminPanel(ctx, false);
  }

  if (ctx.session.waitingNewGmailRate) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 15');
    settings.newGmailRate = val;
    saveSettings();
    ctx.session.waitingNewGmailRate = false;
    await ctx.reply('✅ নতুন নিউ জিমেইল রেট সেট হয়েছে: ' + formatTk(settings.newGmailRate) + ' টাকা / পিস');
    return showNewGmailAdminPanel(ctx, false);
  }

  if (ctx.session.waitingReferBonus) {
    let val = roundMoney(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 10');
    settings.referBonus = val;
    saveSettings();
    ctx.session.waitingReferBonus = false;
    return ctx.reply('✅ নতুন Refer Bonus সেট হইছে: ' + formatTk(settings.referBonus) + ' টাকা');
  }

  if (ctx.session.admin_add) {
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

  if (ctx.session.admin_link) {
    let parts = txt.split('|');
    let task = tasks.find(x => x.name === parts[0].trim());
    if (!task) return ctx.reply('❌ এই নামে টাস্ক পাই নাই!');
    task.link = parts[1].trim();
    save('tasks.json', tasks);
    ctx.session.admin_link = null;
    return ctx.reply('✅ লিংক চেঞ্জ হইছে!\n📌 ' + task.name + '\n🔗 ' + task.link);
  }

  if (ctx.session.admin_price) {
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

  if (ctx.session.admin_limit) {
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
    return ctx.reply('✅ নাম্বার নিছি: ' + txt + '\n\n💰 এখন কত টাকা তুলবা লিখে পাঠাও (সর্বনিম্ন ৩০)');
  }

  if (ctx.session.step === 'wd_amount') {
    let amt = roundMoney(txt);
    let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
    const bal = roundMoney(u.balance || 0);
    if (isNaN(amt) || amt < 30) return ctx.reply('❌ সর্বনিম্ন ৩০ টাকা দাও!');
    if (amt > bal) return ctx.reply('❌ ব্যালেন্স ' + formatTk(bal) + ' টাকা, ' + formatTk(amt) + ' নাই!');
    ctx.session.wd_amount = amt;
    let charge = roundMoney(amt * 0.15);
    let get = roundMoney(amt - charge);
    ctx.session.step = 'wd_confirm';
    return ctx.reply('💸 কনফার্ম করো\n\n💳 ' + ctx.session.method + '\n📱 ' + ctx.session.wd_number + '\n💰 তুলবা: ' + formatTk(amt) + ' Tk\n📉 চার্জ: ' + formatTk(charge) + ' Tk\n✅ পাবা: ' + formatTk(get) + ' Tk', {
      reply_markup: { inline_keyboard: [[{ text: '✅ সাবমিট করুন', callback_data: 'wd_submit' }]] }
    });
  }
});

// ===== PROOF APPROVE / REJECT - QUEUE, LIMIT AUTO DELETE & AUTO DELETE FROM ADMIN =====
bot.action(/^pok_(\d+)$/, async (ctx) => {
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  let s = ctx.session || {};
  let amt = roundMoney(s.wd_amount);
  let method = s.wd_method || s.withdrawMethod || 'বিকাশ';
  let number = s.wd_number || s.withdrawNumber;
  if (!amt || !number) return ctx.reply('❌ তথ্য পাই নাই! আবার /start দিয়ে উইথড্র করো।');
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  const bal = roundMoney(u.balance || 0);
  if (amt > bal) return ctx.reply('❌ ব্যালেন্সে এত টাকা নাই!');
  let net = roundMoney(amt * 0.85);
  let wid = Date.now();
  withdraws.push({
    id: wid,
    userId: ctx.from.id,
    name: ctx.from.first_name,
    method: method,
    number: number,
    amount: amt,
    net: net,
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
      '💸 নতুন উইথড্র!\n\n👤 ' + ctx.from.first_name + '\n📱 ' + method + ': ' + number + '\n💰 তুলছে: ' + formatTk(amt) + ' টাকা\n💸 পাঠাইতে হবে: ' + formatTk(net) + ' টাকা\n🆔 ID: ' + wid,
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
  return ctx.reply('✅ উইথড্র রিকোয়েস্ট পাঠাই দেওয়া হইছে!\n📱 ' + method + ': ' + number + '\n💰 তুলছো: ' + formatTk(amt) + ' টাকা\n💸 পাবা: ' + formatTk(net) + ' টাকা (১৫% চার্জ কাটা)');
});

// ===== FINAL APPROVE/REJECT for awd =====
bot.action(/^wap_([0-9]+)$/, async (ctx) => {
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
  let net = roundMoney(w._get || w.net || w._payout || amt * 0.85);
  let method = w._method || w.method || 'বিকাশ';
  try {
    await ctx.telegram.sendMessage(uid, '✅ আপনার withdraw টি সফল হয়েছে!\n\n📱 মেথড: ' + method + '\n📞 নাম্বার: ' + num + '\n💰 উইথড্র: ' + formatTk(amt) + ' Tk\n💸 পাইছেন: ' + formatTk(net) + ' Tk\n📤 টাকা পাঠাই দেওয়া হইছে, চেক করো।');
  } catch (e) {}
  await safeDeleteMessage(ctx, ctx.chat && ctx.chat.id, ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.message_id);
  return ctx.reply('✅ Approve Done!\n👤 ' + nm + ' কে ' + formatTk(net) + ' Tk পাঠাই দাও\n📱 ' + method + ': ' + num + '\n🗑️ রিকোয়েস্টটা ডিলিট হইছে।');
});

bot.action(/^wrj_([0-9]+)$/, async (ctx) => {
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  return showReferPanel(ctx);
});

bot.command('referbonus', async (ctx) => {
  if (String(ctx.from.id) !== String(ADMIN_ID)) return ctx.reply('❌ তুমি অ্যাডমিন না!');
  return showReferPanel(ctx);
});

bot.action(/^ref_([mp])(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let sign = ctx.match[1] === 'p' ? 1 : -1;
  let val = parseInt(ctx.match[2]);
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
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingReferBonus = true;
  return ctx.reply('✏️ নতুন Refer Bonus কত করবা?\n\nশুধু সংখ্যাটা পাঠাও, যেমন: 10\nবর্তমান: ' + formatTk(settings.referBonus) + ' টাকা');
});

bot.action('admin_back', async (ctx) => {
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

  let referCount = 0;
  try {
    for (let k in users) {
      let uu = users[k];
      if (String(uu.referredBy || uu.refBy || uu.referrer || '') === uid) referCount++;
    }
    if (u.referCount) referCount = Math.max(referCount, u.referCount);
    if (u.referrals) referCount = Math.max(referCount, u.referrals.length || u.referrals);
  } catch (e) {}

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

bot.catch((err, ctx) => {
  console.log('Bot error, but NOT crashing:', err.message);
  try { if (ctx && ctx.reply) ctx.reply('❌ একটা সমস্যা হইছে, আবার চেষ্টা করো।'); } catch (e) {}
});

process.on('unhandledRejection', (e) => { console.log('Unhandled, but NOT crashing:', e.message); });
process.on('uncaughtException', (e) => { console.log('Uncaught, but NOT crashing:', e.message); });

bot.launch();
console.log('Server is running on port 3000');
