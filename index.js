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

const ADMIN_ID = 8994879243;
const CATS = [
  '📢 চ্যানেল জয়েন',
  '👍 ফেসবুক ফলো',
  '❤️ ফেসবুক লাইক',
  '💬 ফেসবুক কমেন্ট',
  '👍 ইউটিউব লাইক',
  '💬 ইউটিউব কমেন্ট',
  '➕ টিকটক ফলো',
  '❤️ টিকটক লাইক',
  '💼 মাইক্রো জব',
  '📧 জিমেইল সেল'
];

function codeOf(cat) { return 'c' + (CATS.indexOf(cat) + 1); }
function catOf(code) { return CATS[parseInt(code.replace('c', '')) - 1] || code; }
function load(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function save(f, d) { fs.writeFileSync(f, JSON.stringify(d, null, 2)); }

let users = load('users.json', {});
let tasks = load('tasks.json', []);
let ads = load('ads.json', []);
let withdraws = load('withdraws.json', []);
let proofs = load('proofs.json', []);
let gmails = load('gmails.json', []);

// ===== SETTINGS: REFER BONUS, GMAIL RATE & MICRO JOB CONFIG =====
let settings = load('settings.json', {
  referBonus: 5,
  gmailRate: 10,
  microJob: {
    jobId: 1,
    description: 'নিচের লিংকে গিয়ে নির্দেশনা অনুযায়ী কাজটি সম্পন্ন করুন এবং একটি পরিষ্কার স্ক্রিনশট তুলে প্রুফ জমা দিন।',
    link: 'https://t.me/BDFIRESQUAD1',
    rate: 5
  }
});

if (typeof settings.referBonus !== 'number' || isNaN(settings.referBonus)) settings.referBonus = 5;
if (typeof settings.gmailRate !== 'number' || isNaN(settings.gmailRate)) settings.gmailRate = 10;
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

function getNextGmailSerial() {
  return gmails.length + 1;
}

function isGmailAlreadySubmitted(email) {
  const clean = String(email).trim().toLowerCase();
  return gmails.some(g => String(g.email).trim().toLowerCase() === clean && g.status !== 'rejected');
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
        [{ text: '📋 মাইক্রো টাস্ক' }],
        [{ text: '👥 রেফার' }, { text: '🛠 সাপোর্ট' }],
        [{ text: '💰 ব্যালেন্স' }, { text: '💸 উইথড্র' }],
        [{ text: '👤 প্রোফাইল' }],
        [{ text: '🎬 অ্যাড দেখুন' }]
      ],
      resize_keyboard: true
    }
  };
}

// ===== CHECK CHANNEL MEMBERSHIP (FORCE JOIN) =====
async function isJoinedChannel(ctx, userId) {
  try {
    const member = await ctx.telegram.getChatMember(FORCE_CHANNEL, Number(userId));
    return ['member', 'administrator', 'creator'].includes(member.status);
  } catch (e) {
    console.log('Force join check error:', e.message);
    return false;
  }
}

async function sendForceJoinPrompt(ctx) {
  return ctx.reply(
    '⚠️ বট ব্যবহার করতে হলে আগে আমাদের অফিশিয়াল চ্যানেলে জয়েন করতে হবে!\n\n📢 চ্যানেল: ' + FORCE_CHANNEL + '\n\n১. নিচের বাটনে চাপ দিয়ে চ্যানেলে জয়েন করো\n২. তারপর "✅ জয়েন করেছি" বাটনে চাপ দাও',
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: '📢 চ্যানেলে জয়েন করুন', url: FORCE_CHANNEL_URL }],
          [{ text: '✅ জয়েন করেছি', callback_data: 'check_join' }]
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
      const bonus = Number(settings.referBonus) || 0;
      users[id].referredBy = rId;
      users[rId].balance = Number(users[rId].balance || 0) + bonus;
      users[rId].totalEarned = Number(users[rId].totalEarned || 0) + bonus;
      users[rId].referCount = Number(users[rId].referCount || 0) + 1;

      try {
        await ctx.telegram.sendMessage(
          rId,
          '🎉 নতুন রেফার সফল হয়েছে!\n\n👤 নতুন ইউজার: ' + (firstName || 'User') +
          '\n🎁 রেফার বোনাস: ' + bonus + ' টাকা' +
          '\n💰 বর্তমান ব্যালেন্স: ' + users[rId].balance + ' টাকা'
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
    '👋 স্বাগতম Income House BD তে!\n💰 ব্যালেন্স: ' + (users[id].balance || 0) + ' Tk\n\n👇 নিচ থেকে বাছো:',
    mainKb()
  );
}

// ===== START COMMAND WITH FORCE JOIN =====
bot.start(async (ctx) => {
  if (!ctx.session) ctx.session = {};
  ctx.session.gmailStep = null;
  ctx.session.tempGmail = null;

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
    return sendForceJoinPrompt(ctx);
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
      '❌ এখনো চ্যানেলে জয়েন দেখাচ্ছে না!\nআগে ' + FORCE_CHANNEL + ' চ্যানেলে জয়েন করে আবার "✅ জয়েন করেছি" বাটনে চাপ দাও।',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📢 চ্যানেলে জয়েন করুন', url: FORCE_CHANNEL_URL }],
            [{ text: '✅ জয়েন করেছি', callback_data: 'check_join' }]
          ]
        }
      }
    );
  }

  const pendingRef = ctx.session.pendingRefId || null;
  ctx.session.pendingRefId = null;
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
  return completeUserStart(ctx, id, ctx.from.first_name, pendingRef);
});

bot.hears('📋 মাইক্রো টাস্ক', (ctx) => {
  if (ctx.session) {
    ctx.session.gmailStep = null;
    ctx.session.tempGmail = null;
  }
  let btns = CATS.map((c, i) => [{ text: c, callback_data: 'u' + (i + 1) }]);
  return ctx.reply('✨ প্রিমিয়াম টাস্ক ✨\n👇 ক্যাটাগরি বাছো:', { reply_markup: { inline_keyboard: btns } });
});

bot.hears('💰 ব্যালেন্স', (ctx) => {
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  return ctx.reply('💰 ব্যালেন্স: ' + (u.balance || 0) + ' টাকা');
});

bot.hears('👥 রেফার', async (ctx) => {
  const botUsername = await getBotUsername(ctx);
  const bonus = Number(settings.referBonus) || 0;
  const link = 'https://t.me/' + botUsername + '?start=' + ctx.from.id;
  return ctx.reply(
    '👥 রেফার লিংক:\n' + link + '\n\n🎁 প্রতি রেফারে ' + bonus + ' টাকা'
  );
});

// ===== SUPPORT BUTTON (@EarnKingBD0) =====
bot.hears('🛠 সাপোর্ট', (ctx) => {
  return ctx.reply(
    '🛠 সাপোর্ট\n\nযেকোনো সমস্যা বা সাহায্যের জন্য যোগাযোগ করো:\n👉 ' + SUPPORT_USERNAME + '\n\nনিচের বাটনে চাপ দিয়ে সরাসরি মেসেজ পাঠাও অথবা সমস্যাটা লিখে পাঠাও।',
    {
      reply_markup: {
        inline_keyboard: [[{ text: '💬 সাপোর্টে কথা বলুন (' + SUPPORT_USERNAME + ')', url: SUPPORT_URL }]]
      }
    }
  );
});

bot.hears('💸 উইথড্র', (ctx) => {
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  if ((u.balance || 0) < 30) {
    return ctx.reply('❌ ব্যালেন্স: ' + (u.balance || 0) + ' টাকা\nসর্বনিম্ন: ৩০ টাকা\n৩০ টাকায় পাবা ২৬ টাকা (১৫% চার্জ)');
  }
  return ctx.reply('💸 উইথড্র\n💰 ব্যালেন্স: ' + (u.balance || 0) + ' টাকা\n👇 মেথড বাছো:', {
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
  return ctx.reply('🎬 ' + ad.title + '\n💰 পাবা: ' + ad.reward + ' টাকা\n\nলিংকে গিয়ে দেখো, স্ক্রিনশট পাঠাও', {
    reply_markup: { inline_keyboard: [[{ text: '🔗 অ্যাড দেখো', url: ad.link }]] }
  });
});

bot.command('admin', (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.reply('❌ তুমি অ্যাডমিন না!');
  let btns = CATS.map((c, i) => [{ text: c, callback_data: 'a' + (i + 1) }]);
  btns.push([{ text: '💸 উইথড্র লিস্ট', callback_data: 'awd' }]);
  btns.push([{ text: '🎁 Refer Bonus', callback_data: 'arefer' }]);
  btns.push([{ text: '🎬 অ্যাড লিস্ট', callback_data: 'aad' }]);
  btns.push([{ text: '📊 রিপোর্ট', callback_data: 'arep' }]);
  return ctx.reply('🛠 অ্যাডমিন প্যানেল\n👇 ক্যাটাগরি বাছো:', { reply_markup: { inline_keyboard: btns } });
});

bot.command('addad', (ctx) => {
  let parts = ctx.message.text.replace('/addad', '').trim().split('|');
  if (parts.length < 3) return ctx.reply('এইভাবে: /addad নাম | টাকা | লিংক');
  let nid = ads.length ? Math.max(...ads.map(x => x.id)) + 1 : 1;
  ads.push({ id: nid, title: parts[0].trim(), reward: parseInt(parts[1]), link: parts[2].trim() });
  save('ads.json', ads);
  return ctx.reply('✅ অ্যাড যোগ হইছে');
});

// ===== USER: ক্যাটাগরি বাটন u1-u10 (u9 = মাইক্রো জব, u10 = জিমেইল সেল) =====
bot.action(/^u([1-9]|10)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  // 1. যদি মাইক্রো জব বাটনে চাপ দেয়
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
      '\n\n💰 কাজের রেট: ' + mj.rate + ' টাকা' +
      '\n\n👇 নিচের লিংকে গিয়ে কাজটি করো এবং স্ক্রিনশট প্রুফ জমা দাও:',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔗 কাজের লিংক', url: mj.link }],
            [{ text: '📸 প্রুফ জমা দাও', callback_data: 'mj_submit_proof' }]
          ]
        }
      }
    );
  }

  // 2. যদি জিমেইল সেল বাটনে চাপ দেয়
  if (cat === '📧 জিমেইল সেল') {
    if (!ctx.session) ctx.session = {};
    ctx.session.gmailStep = 'ask_email';
    ctx.session.tempGmail = null;
    const rate = Number(settings.gmailRate) || 10;
    return ctx.reply(
      '📧 জিমেইল সেল\n\n💰 বর্তমান জিমেইল রেট: ' + rate + ' টাকা / পিস\n⚠️ একটি জিমেইল একবারই জমা দেওয়া যাবে, দ্বিতীয়বার জমা নেওয়া হবে না।\n\n✍️ এখন তোমার জিমেইল আইডিটি লিখে পাঠাও:\n(যেমন: example@gmail.com)',
      {
        reply_markup: {
          inline_keyboard: [[{ text: '❌ বাতিল করুন', callback_data: 'cancel_gmail' }]]
        }
      }
    );
  }

  // 3. বাকি ক্যাটাগরিগুলো
  let list = tasks.filter(x => x.cat === cat);
  if (!list.length) return ctx.reply('এই ক্যাটাগরিতে এখনো টাস্ক নাই। অ্যাডমিনকে বলো।');

  let available = list.filter(x => !hasUserDoneTask(ctx.from.id, x.id));
  if (!available.length) {
    return ctx.reply('✅ তুমি "' + cat + '" ক্যাটাগরির সব কাজ ইতিমধ্যে করে ফেলেছো!\nএকটি কাজ দ্বিতীয়বার করা যাবে না। নতুন কাজের জন্য অপেক্ষা করো।');
  }

  let btns = available.map(x => [{ text: x.name + ' - ' + x.price + ' টাকা', callback_data: 't' + x.id }]);
  return ctx.reply('📂 ' + cat + '\n👇 টাস্ক বাছো (প্রতিটি কাজ একবারই করা যাবে):', { reply_markup: { inline_keyboard: btns } });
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

bot.action('cancel_gmail', async (ctx) => {
  try { await ctx.answerCbQuery('বাতিল করা হয়েছে'); } catch (e) {}
  if (ctx.session) {
    ctx.session.gmailStep = null;
    ctx.session.tempGmail = null;
  }
  return ctx.reply('❌ জিমেইল সেল প্রক্রিয়া বাতিল করা হয়েছে।', mainKb());
});

// ===== USER: টাস্ক বাটন =====
bot.action(/^t([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let task = tasks.find(x => x.id == ctx.match[1]);
  if (!task) return;

  if (hasUserDoneTask(ctx.from.id, task.id)) {
    return ctx.reply('⚠️ তুমি এই কাজটি ("' + task.name + '") ইতিমধ্যে করে ফেলেছো!\nএকই কাজ দ্বিতীয়বার করা যাবে না।');
  }

  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = task.id;
  return ctx.reply('✨ ' + task.cat + ' ✨\n\n📌 ' + task.name + '\n💰 প্রাইজ: ' + task.price + ' টাকা\n\n1️⃣ লিংকে গিয়ে কাজ করো\n2️⃣ স্ক্রিনশট নাও\n3️⃣ প্রুফ জমা দাও\n\n⚠️ নোট: এই কাজটি একবারই করতে পারবে।', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔗 কাজের লিংক', url: task.link }],
        [{ text: '📸 প্রুফ জমা দাও', callback_data: 'p' + task.id }]
      ]
    }
  });
});

bot.action(/^p([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const taskId = parseInt(ctx.match[1]);
  if (hasUserDoneTask(ctx.from.id, taskId)) {
    return ctx.reply('⚠️ তুমি এই কাজের প্রুফ ইতিমধ্যে জমা দিয়েছো বা কাজটি সম্পন্ন করেছো! দ্বিতীয়বার প্রুফ জমা দেওয়া যাবে না।');
  }
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingProof = taskId;
  return ctx.reply('📸 এখন স্ক্রিনশটটা পাঠাও');
});

// ===== ADMIN: ক্যাটাগরি বাটন a1-a10 =====
function showMicroJobAdminPanel(ctx, isEdit = false) {
  const mj = settings.microJob;
  const pendingCount = proofs.filter(x => x.cat === '💼 মাইক্রো জব' && x.status === 'pending').length;
  const text =
    '💼 মাইক্রো জব - অ্যাডমিন কন্ট্রোল\n\n' +
    '📝 বর্তমান কাজের বিবরণ:\n' + mj.description + '\n\n' +
    '🔗 বর্তমান লিংক:\n' + mj.link + '\n\n' +
    '💰 বর্তমান রেট: ' + mj.rate + ' টাকা\n' +
    '⏳ পেন্ডিং প্রুফ: ' + pendingCount + 'টি';

  const kb = {
    reply_markup: {
      inline_keyboard: [
        [{ text: '📝 কাজের বিবরণ পরিবর্তন', callback_data: 'mj_edit_desc' }],
        [{ text: '🔗 কাজের লিংক পরিবর্তন', callback_data: 'mj_edit_link' }],
        [{ text: '➖ 1 Tk', callback_data: 'mj_rate_m1' }, { text: '➕ 1 Tk', callback_data: 'mj_rate_p1' }],
        [{ text: '➖ 5 Tk', callback_data: 'mj_rate_m5' }, { text: '➕ 5 Tk', callback_data: 'mj_rate_p5' }],
        [{ text: '💰 রেট নিজে লিখে সেট করুন', callback_data: 'mj_edit_rate' }],
        [{ text: '📸 প্রুফ দেখুন (' + pendingCount + ')', callback_data: 'proof_c9' }],
        [{ text: '🔄 নতুন জব হিসেবে চালু (Reset)', callback_data: 'mj_reset_job' }],
        [{ text: '🔙 ব্যাক', callback_data: 'aback' }]
      ]
    }
  };

  if (isEdit) {
    return ctx.editMessageText(text, kb).catch(() => ctx.reply(text, kb));
  }
  return ctx.reply(text, kb);
}

bot.action(/^a([1-9]|10)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let cat = catOf('c' + ctx.match[1]);

  // অ্যাডমিন প্যানেলে মাইক্রো জব কন্ট্রোল
  if (cat === '💼 মাইক্রো জব') {
    return showMicroJobAdminPanel(ctx, false);
  }

  // অ্যাডমিন প্যানেলে জিমেইল সেল সেটিং ও লিস্ট
  if (cat === '📧 জিমেইল সেল') {
    const rate = Number(settings.gmailRate) || 10;
    const pendingCount = gmails.filter(x => x.status === 'pending').length;
    return ctx.reply(
      '📧 জিমেইল সেল - অ্যাডমিন কন্ট্রোল\n\n💰 বর্তমান জিমেইল রেট: ' + rate + ' টাকা\n⏳ পেন্ডিং জিমেইল: ' + pendingCount + 'টি\n\n👇 নিচ থেকে রেট পরিবর্তন করো বা সিরিয়াল অনুযায়ী পেন্ডিং জিমেইল দেখো:',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '💰 জিমেইল রেট সেট করুন', callback_data: 'set_gmail_rate' }],
            [{ text: '📥 পেন্ডিং জিমেইল লিস্ট (' + pendingCount + ')', callback_data: 'gmail_list' }],
            [{ text: '🔙 ব্যাক', callback_data: 'aback' }]
          ]
        }
      }
    );
  }

  let list = tasks.filter(x => x.cat === cat);
  let msg = '📂 ' + cat + '\n\n';
  if (!list.length) msg += 'এখনো টাস্ক নাই।\n';
  list.forEach(x => {
    msg += '📌 ' + x.name + '\n💰 ' + x.price + ' টাকা\n🔗 ' + x.link + '\n\n';
  });
  let code = 'c' + ctx.match[1];
  return ctx.reply(msg, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '➕ নতুন যোগ করো', callback_data: 'add_' + code }],
        [{ text: '✏️ লিংক চেঞ্জ করো', callback_data: 'lnk_' + code }],
        [{ text: '💰 টাকা চেঞ্জ করো', callback_data: 'prc_' + code }],
        [{ text: '📸 প্রুফ দেখুন', callback_data: 'proof_' + code }],
        [{ text: '🔙 ব্যাক', callback_data: 'aback' }]
      ]
    }
  });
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
  settings.microJob.rate = Math.max(0, Number(settings.microJob.rate || 0) + sign * val);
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

// ===== ADMIN: GMAIL RATE & QUEUE LIST & APPROVE/REJECT =====
bot.action('set_gmail_rate', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.waitingGmailRate = true;
  return ctx.reply('💰 প্রতি জিমেইলের নতুন রেট কত টাকা করবা?\n\nশুধু সংখ্যাটা পাঠাও (যেমন: 12)\nবর্তমান রেট: ' + (Number(settings.gmailRate) || 10) + ' টাকা');
});

bot.action('gmail_list', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  const list = gmails
    .filter(x => x.status === 'pending')
    .sort((a, b) => (a.serialNo || a.id) - (b.serialNo || b.id));
  if (!list.length) return ctx.reply('📥 এখন কোনো পেন্ডিং জিমেইল জমা নেই।');
  await ctx.reply('📥 পেন্ডিং জিমেইল লিস্ট (' + list.length + 'টি):\n👇 সিরিয়াল অনুযায়ী নিচে আসছে, Approve/Reject করলে এখান থেকে মুছে যাবে');
  for (let g of list.slice(0, 10)) {
    const sl = g.serialNo || '?';
    await ctx.telegram.sendMessage(
      ctx.from.id,
      '🔢 সিরিয়াল #' + sl + '\n📧 জিমেইল সেল রিকোয়েস্ট\n\n👤 ইউজার: ' + g.name + ' (`' + g.userId + '`)\n📧 জিমেইল: `' + g.email + '`\n🔑 পাসওয়ার্ড: `' + g.password + '`\n💰 রেট: ' + g.rate + ' টাকা\n🕒 সময়: ' + g.time + '\n🆔 ID: ' + g.id,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '✅ Approve (' + g.rate + ' Tk)', callback_data: 'gmok_' + g.id }, { text: '❌ Reject', callback_data: 'gmrj_' + g.id }]
          ]
        }
      }
    );
  }
});

bot.action(/^gmok_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  const gid = ctx.match[1];
  const g = gmails.find(x => String(x.id) === String(gid));
  if (!g || g.status !== 'pending') {
    try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
    return;
  }

  g.status = 'approved';
  save('gmails.json', gmails);

  const u = ensureUserObj(g.userId, g.name);
  const reward = Number(g.rate) || Number(settings.gmailRate) || 10;
  u.balance = (u.balance || 0) + reward;
  u.totalEarned = (u.totalEarned || 0) + reward;
  save('users.json', users);

  try {
    await ctx.telegram.sendMessage(
      g.userId,
      '✅ আপনার কাজটি অ্যাপ্রুভ হয়েছে!\n\n📧 জিমেইল সেল: ' + g.email +
      '\n💰 যোগ হয়েছে: ' + reward + ' টাকা' +
      '\n💰 বর্তমান ব্যালেন্স: ' + u.balance + ' টাকা'
    );
  } catch (e) {}

  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

bot.action(/^gmrj_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  const gid = ctx.match[1];
  const g = gmails.find(x => String(x.id) === String(gid));
  if (!g || g.status !== 'pending') {
    try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
    return;
  }

  g.status = 'rejected';
  save('gmails.json', gmails);

  try {
    await ctx.telegram.sendMessage(
      g.userId,
      '❌ আপনার কাজটি রিজেক্ট হয়েছে!\n\n📧 জিমেইল সেল: ' + g.email
    );
  } catch (e) {}

  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

// ===== ADMIN: PROOF QUEUE BY CATEGORY =====
bot.action(/^proof_(c[1-9]|c10)$/, async (ctx) => {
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
      caption: '🔢 সিরিয়াল #' + sl + '\n📸 প্রুফ\n\n👤 ' + pr.name + '\n📂 ' + pr.cat + '\n📌 ' + pr.taskName + '\n💰 ' + pr.price + ' টাকা\n🕒 ' + pr.time + '\n🆔 প্রুফ ID: ' + pr.id,
      reply_markup: {
        inline_keyboard: [
          [{ text: '✅ Approve', callback_data: 'pok_' + pr.id }, { text: '❌ Reject', callback_data: 'prj_' + pr.id }]
        ]
      }
    });
  }
});

bot.action('aback', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let btns = CATS.map((c, i) => [{ text: c, callback_data: 'a' + (i + 1) }]);
  btns.push([{ text: '💸 উইথড্র লিস্ট', callback_data: 'awd' }]);
  btns.push([{ text: '🎁 Refer Bonus', callback_data: 'arefer' }]);
  btns.push([{ text: '🎬 অ্যাড লিস্ট', callback_data: 'aad' }]);
  btns.push([{ text: '📊 রিপোর্ট', callback_data: 'arep' }]);
  return ctx.reply('🛠 অ্যাডমিন প্যানেল', { reply_markup: { inline_keyboard: btns } });
});

bot.action(/^add_(c[1-9]|c10)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_add = catOf(ctx.match[1]);
  return ctx.reply('➕ ' + ctx.session.admin_add + ' এ নতুন যোগ করো\n\nএইভাবে পাঠাও:\nনাম | টাকা | লিংক\nযেমন:\nচ্যানেল জয়েন ১ | 1 | https://t.me/BDFIRESQUAD1');
});

bot.action(/^lnk_(c[1-9]|c10)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_link = catOf(ctx.match[1]);
  return ctx.reply('✏️ লিংক চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন লিংক');
});

bot.action(/^prc_(c[1-9]|c10)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.admin_price = catOf(ctx.match[1]);
  return ctx.reply('💰 টাকা চেঞ্জ করো\nএইভাবে পাঠাও:\nনাম | নতুন টাকা');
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
      '💸 উইথড্র রিকোয়েস্ট\n\n👤 নাম: ' + nm + '\n📱 মেথড: ' + method + '\n📞 নাম্বার: `' + num + '`\n💰 উইথড্র করছে: ' + amt + ' Tk\n💸 পাবো: ' + net + ' Tk\n🆔 ID: ' + wid + '\n\n👆 নাম্বারের উপর চাপ দিলেই কপি হবে',
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Approve', callback_data: 'wap_' + wid }, { text: '❌ Reject', callback_data: 'wrj_' + wid }]]
        }
      }
    );
  }
});

bot.action('aad', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let msg = '🎬 অ্যাড লিস্ট:\n';
  ads.forEach(a => { msg += '\n' + a.title + ' - ' + a.reward + ' Tk - ' + a.link; });
  return ctx.reply(msg + '\n\nনতুন অ্যাড: /addad নাম | টাকা | লিংক');
});

bot.action('arep', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let total = Object.values(users).reduce((a, b) => a + (b.balance || 0), 0);
  return ctx.reply(
    '📊 রিপোর্ট\n👥 ইউজার: ' + Object.keys(users).length + ' জন' +
    '\n💰 মোট ব্যালেন্স: ' + total + ' টাকা' +
    '\n📋 টাস্ক: ' + tasks.length + 'টা' +
    '\n📧 জমা হওয়া জিমেইল: ' + gmails.length + 'টা' +
    '\n💸 উইথড্র: ' + withdraws.length + 'টা'
  );
});

// ===== AD APPROVE / REJECT =====
bot.action(/^adok_([0-9]+)_([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let uid = ctx.match[1], r = parseInt(ctx.match[2]);
  let u = ensureUserObj(uid);
  u.balance = (u.balance || 0) + r;
  u.totalEarned = (u.totalEarned || 0) + r;
  save('users.json', users);
  try { await ctx.telegram.sendMessage(uid, '✅ আপনার কাজটি অ্যাপ্রুভ হয়েছে! ' + r + ' টাকা যোগ হইছে।'); } catch (e) {}
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

bot.action(/^adrej_([0-9]+)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  try { await ctx.telegram.sendMessage(ctx.match[1], '❌ আপনার কাজটি রিজেক্ট হয়েছে!'); } catch (e) {}
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

// ===== WITHDRAW =====
bot.action(['wd_nagad', 'wd_bkash'], async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  if (!ctx.session) ctx.session = {};
  ctx.session.step = 'wd_num';
  ctx.session.method = ctx.callbackQuery.data === 'wd_nagad' ? 'নগদ' : 'বিকাশ';
  return ctx.reply('✅ ' + ctx.session.method + ' সিলেক্ট করছো\n\n📋 সর্বনিম্ন: ৩০ টাকা\n📉 ১৫% চার্জ কাটা হবে\n৩০ টাকায় পাবা ২৬ টাকা\n\n📱 এখন তোমার ' + ctx.session.method + ' নাম্বারটা পাঠাও');
});

// ===== PHOTO (মাইক্রো জব + অন্যান্য টাস্কের স্ক্রিনশট প্রুফ জমা) =====
bot.on('photo', async (ctx) => {
  if (!ctx.session) ctx.session = {};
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
        price: Number(mj.rate) || 0
      };
    } else {
      let found = tasks.find(x => x.id === wp);
      if (!found) {
        ctx.session.waitingProof = null;
        return ctx.reply('❌ টাস্কটি খুঁজে পাওয়া যায়নি।');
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
      price: taskObj.price,
      photo: photo,
      status: 'pending',
      time: timeStr
    });
    save('proofs.json', proofs);

    markTaskDone(ctx.from.id, taskObj.id, ctx.from.first_name);

    try {
      await ctx.telegram.sendPhoto(ADMIN_ID, photo, {
        caption: '🔢 সিরিয়াল #' + serialNo + '\n📥 নতুন প্রুফ!\n👤 ' + (ctx.from.first_name || 'User') + ' (' + ctx.from.id + ')\n📂 ' + taskObj.cat + '\n📌 ' + taskObj.name + '\n💰 ' + taskObj.price + ' টাকা\n🆔 প্রুফ ID: ' + pid,
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Approve', callback_data: 'pok_' + pid }, { text: '❌ Reject', callback_data: 'prj_' + pid }]]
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
      caption: '🎬 অ্যাড প্রুফ!\n👤 ' + ctx.from.first_name + '\n📌 ' + ad.title + '\n💰 ' + ad.reward + ' টাকা',
      reply_markup: {
        inline_keyboard: [[{ text: '✅ Approve', callback_data: 'adok_' + ctx.from.id + '_' + ad.reward }, { text: '❌ Reject', callback_data: 'adrej_' + ctx.from.id }]]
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

  // ===== ADMIN: MICRO JOB UPDATES =====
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
    let val = parseInt(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও (যেমন: 10):');
    settings.microJob.rate = val;
    saveSettings();
    ctx.session.waitingMjRate = false;
    await ctx.reply('✅ মাইক্রো জবের রেট আপডেট হয়েছে: ' + val + ' টাকা');
    return showMicroJobAdminPanel(ctx, false);
  }

  // ===== GMAIL SELL STEP 1: EMAIL INPUT =====
  if (ctx.session.gmailStep === 'ask_email') {
    const email = txt.toLowerCase();
    if (!email.includes('@gmail.com') || email.includes(' ') || email.length < 11) {
      return ctx.reply('❌ সঠিক জিমেইল আইডি দাও (শেষে @gmail.com থাকতে হবে), যেমন: example@gmail.com');
    }

    if (isGmailAlreadySubmitted(email)) {
      ctx.session.gmailStep = null;
      ctx.session.tempGmail = null;
      return ctx.reply('⚠️ এই জিমেইলটি (`' + email + '`) ইতিমধ্যে জমা দেওয়া হয়েছে!\nএকই জিমেইল দ্বিতীয়বার জমা দেওয়া যাবে না।', { parse_mode: 'Markdown' });
    }

    ctx.session.tempGmail = email;
    ctx.session.gmailStep = 'ask_password';
    return ctx.reply(
      '✅ জিমেইল নেওয়া হয়েছে: `' + email + '`\n\n🔑 এখন এই জিমেইলের পাসওয়ার্ডটি লিখে পাঠাও:',
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [[{ text: '❌ বাতিল করুন', callback_data: 'cancel_gmail' }]]
        }
      }
    );
  }

  // ===== GMAIL SELL STEP 2: PASSWORD INPUT & QUEUE SAVE =====
  if (ctx.session.gmailStep === 'ask_password') {
    const email = ctx.session.tempGmail;
    const password = txt;

    if (!email) {
      ctx.session.gmailStep = null;
      return ctx.reply('❌ সেশন শেষ হয়ে গেছে! আবার জিমেইল সেল বাটনে চাপ দিয়ে শুরু করো।');
    }

    if (isGmailAlreadySubmitted(email)) {
      ctx.session.gmailStep = null;
      ctx.session.tempGmail = null;
      return ctx.reply('⚠️ এই জিমেইলটি ইতিমধ্যে জমা দেওয়া হয়ে গেছে! দ্বিতীয়বার জমা দেওয়া যাবে না।');
    }

    const rate = Number(settings.gmailRate) || 10;
    const gid = Date.now();
    const serialNo = getNextGmailSerial();
    const timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

    const newGmailEntry = {
      serialNo: serialNo,
      id: gid,
      userId: ctx.from.id,
      name: ctx.from.first_name || 'User',
      email: email,
      password: password,
      rate: rate,
      status: 'pending',
      time: timeStr
    };

    gmails.push(newGmailEntry);
    save('gmails.json', gmails);

    ctx.session.gmailStep = null;
    ctx.session.tempGmail = null;

    try {
      await ctx.telegram.sendMessage(
        ADMIN_ID,
        '🔢 সিরিয়াল #' + serialNo + '\n📧 নতুন জিমেইল সেল জমা হয়েছে!\n\n👤 ইউজার: ' + newGmailEntry.name + ' (`' + newGmailEntry.userId + '`)' +
        '\n📧 জিমেইল: `' + email + '`' +
        '\n🔑 পাসওয়ার্ড: `' + password + '`' +
        '\n💰 রেট: ' + rate + ' টাকা' +
        '\n🕒 সময়: ' + timeStr +
        '\n🆔 ID: ' + gid,
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✅ Approve (' + rate + ' Tk)', callback_data: 'gmok_' + gid }, { text: '❌ Reject', callback_data: 'gmrj_' + gid }]
            ]
          }
        }
      );
    } catch (e) {
      console.log('Admin gmail notify error:', e.message);
    }

    return ctx.reply(
      '✅ তোমার জিমেইল ও পাসওয়ার্ড অ্যাডমিনের কাছে জমা হয়েছে! (সিরিয়াল #' + serialNo + ')\n\n📧 জিমেইল: `' + email + '`' +
      '\n💰 রেট: ' + rate + ' টাকা\n⏳ অ্যাডমিন চেক করে Approve করলে ব্যালেন্সে টাকা যোগ হয়ে যাবে।',
      { parse_mode: 'Markdown', ...mainKb() }
    );
  }

  // ===== ADMIN: SET NEW GMAIL RATE =====
  if (ctx.session.waitingGmailRate) {
    let val = parseInt(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 12');
    settings.gmailRate = val;
    saveSettings();
    ctx.session.waitingGmailRate = false;
    return ctx.reply('✅ নতুন জিমেইল রেট সেট হয়েছে: ' + settings.gmailRate + ' টাকা / পিস');
  }

  if (ctx.session.waitingReferBonus) {
    let val = parseInt(txt);
    if (isNaN(val) || val < 0) return ctx.reply('❌ সঠিক সংখ্যা পাঠাও, যেমন: 10');
    settings.referBonus = val;
    saveSettings();
    ctx.session.waitingReferBonus = false;
    return ctx.reply('✅ নতুন Refer Bonus সেট হইছে: ' + settings.referBonus + ' টাকা');
  }

  if (ctx.session.admin_add) {
    let cat = ctx.session.admin_add;
    let parts = txt.split('|');
    if (parts.length < 3) return ctx.reply('❌ এইভাবে: নাম | টাকা | লিংক');
    let nid = tasks.length ? Math.max(...tasks.map(x => x.id)) + 1 : 1;
    tasks.push({ id: nid, cat, name: parts[0].trim(), price: parseInt(parts[1]), link: parts[2].trim() });
    save('tasks.json', tasks);
    ctx.session.admin_add = null;
    return ctx.reply('✅ যোগ হইছে!\n📌 ' + parts[0].trim() + '\n💰 ' + parts[1].trim() + ' টাকা\n🔗 ' + parts[2].trim());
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
    let task = tasks.find(x => x.name === parts[0].trim());
    if (!task) return ctx.reply('❌ এই নামে টাস্ক পাই নাই!');
    task.price = parseInt(parts[1]);
    save('tasks.json', tasks);
    ctx.session.admin_price = null;
    return ctx.reply('✅ টাকা চেঞ্জ হইছে!\n📌 ' + task.name + '\n💰 ' + task.price + ' টাকা');
  }

  if (ctx.session.step === 'wd_num') {
    ctx.session.wd_number = txt;
    ctx.session.step = 'wd_amount';
    return ctx.reply('✅ নাম্বার নিছি: ' + txt + '\n\n💰 এখন কত টাকা তুলবা লিখে পাঠাও (সর্বনিম্ন ৩০)');
  }

  if (ctx.session.step === 'wd_amount') {
    let amt = parseInt(txt);
    let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
    if (isNaN(amt) || amt < 30) return ctx.reply('❌ সর্বনিম্ন ৩০ টাকা দাও!');
    if (amt > (u.balance || 0)) return ctx.reply('❌ ব্যালেন্স ' + (u.balance || 0) + ' টাকা, ' + amt + ' নাই!');
    ctx.session.wd_amount = amt;
    let charge = Math.floor(amt * 0.15);
    let get = amt - charge;
    ctx.session.step = 'wd_confirm';
    return ctx.reply('💸 কনফার্ম করো\n\n💳 ' + ctx.session.method + '\n📱 ' + ctx.session.wd_number + '\n💰 তুলবা: ' + amt + ' Tk\n📉 চার্জ: ' + charge + ' Tk\n✅ পাবা: ' + get + ' Tk', {
      reply_markup: { inline_keyboard: [[{ text: '✅ সাবমিট করুন', callback_data: 'wd_submit' }]] }
    });
  }
});

// ===== PROOF APPROVE / REJECT - QUEUE & AUTO DELETE FROM ADMIN =====
bot.action(/^pok_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('✅ Approve...'); } catch (e) {}
  let pid = ctx.match[1];
  let pr = proofs.find(x => String(x.id) === String(pid));
  if (!pr || pr.status !== 'pending') {
    try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
    return;
  }

  pr.status = 'approved';
  save('proofs.json', proofs);

  let u = ensureUserObj(pr.userId, pr.name);
  u.balance = (u.balance || 0) + pr.price;
  u.totalEarned = (u.totalEarned || 0) + pr.price;
  if (!u.completedTasks.map(String).includes(String(pr.taskId))) {
    u.completedTasks.push(String(pr.taskId));
  }
  save('users.json', users);

  try {
    await ctx.telegram.sendMessage(
      pr.userId,
      '✅ আপনার কাজটি অ্যাপ্রুভ হয়েছে!\n\n📌 কাজ: ' + pr.taskName +
      '\n💰 যোগ হয়েছে: ' + pr.price + ' টাকা' +
      '\n💰 এখন ব্যালেন্স: ' + u.balance + ' টাকা'
    );
  } catch (e) { console.log('send fail', e.message); }

  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

bot.action(/^prj_(\d+)$/, async (ctx) => {
  try { await ctx.answerCbQuery('❌ Reject...'); } catch (e) {}
  let pid = ctx.match[1];
  let pr = proofs.find(x => String(x.id) === String(pid));
  if (!pr || pr.status !== 'pending') {
    try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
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

  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
});

// ===== WITHDRAW - বিকাশ / নগদ - FINAL =====
bot.action('withdraw', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  if ((u.balance || 0) < 30) return ctx.reply('❌ ব্যালেন্স: ' + (u.balance || 0) + ' টাকা\nসর্বনিম্ন: ৩০ টাকা\n৩০ টাকায় পাবা ২৬ টাকা (১৫% চার্জ)');
  return ctx.reply('💸 উইথড্র\n\n💰 ব্যালেন্স: ' + (u.balance || 0) + ' টাকা\nকোন মাধ্যমে টাকা নিবা?', {
    reply_markup: { inline_keyboard: [[{ text: '📱 বিকাশ', callback_data: 'w_bkash' }, { text: '📱 নগদ', callback_data: 'w_nagad' }]] }
  });
});

bot.action(/^w_(bkash|nagad)$/, async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let method = ctx.match[1] === 'bkash' ? 'বিকাশ' : 'নগদ';
  if (!ctx.session) ctx.session = {};
  ctx.session.withdrawMethod = method;
  ctx.session.waitingWithdrawNumber = true;
  return ctx.reply('📱 ' + method + ' সিলেক্ট করছো।\n\nএখন তোমার ' + method + ' নাম্বারটা পাঠাও\nযেমন: 01XXXXXXXXX');
});

// ===== WD_SUBMIT =====
bot.action('wd_submit', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let s = ctx.session || {};
  let amt = s.wd_amount;
  let method = s.wd_method || s.withdrawMethod || 'বিকাশ';
  let number = s.wd_number || s.withdrawNumber;
  if (!amt || !number) return ctx.reply('❌ তথ্য পাই নাই! আবার /start দিয়ে উইথড্র করো।');
  let u = ensureUserObj(ctx.from.id, ctx.from.first_name);
  if (amt > (u.balance || 0)) return ctx.reply('❌ ব্যালেন্সে এত টাকা নাই!');
  let net = Math.floor(amt * 0.85);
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
  u.balance = (u.balance || 0) - amt;
  save('users.json', users);
  ctx.session = {};
  try {
    await ctx.telegram.sendMessage(
      ADMIN_ID,
      '💸 নতুন উইথড্র!\n\n👤 ' + ctx.from.first_name + '\n📱 ' + method + ': ' + number + '\n💰 তুলছে: ' + amt + ' টাকা\n💸 পাঠাইতে হবে: ' + net + ' টাকা\n🆔 ID: ' + wid,
      { reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: 'wap_' + wid }, { text: '❌ Reject', callback_data: 'wrj_' + wid }]] } }
    );
  } catch (e) {}
  return ctx.reply('✅ উইথড্র রিকোয়েস্ট পাঠাই দেওয়া হইছে!\n📱 ' + method + ': ' + number + '\n💰 তুলছো: ' + amt + ' টাকা\n💸 পাবা: ' + net + ' টাকা (১৫% চার্জ কাটা)');
});

// ===== WITHDRAW LIST =====
bot.action('wlist', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  let list = withdraws.filter(x => x.status === 'pending');
  if (!list.length) return ctx.reply('💸 উইথড্র লিস্ট\n\nএখনো কোনো পেন্ডিং উইথড্র নাই।');
  await ctx.reply('💸 উইথড্র লিস্ট\n\nমোট পেন্ডিং: ' + list.length + 'টা\n👇 নিচে একটা একটা করে আসতেছে');
  for (let w of list.slice(0, 5)) {
    await ctx.telegram.sendMessage(
      ctx.from.id,
      '💸 উইথড্র রিকোয়েস্ট\n\n👤 ' + w.name + '\n📱 মেথড: ' + (w.method || 'বিকাশ') + '\n📞 নাম্বার: `' + w.number + '`\n💰 তুলছে: ' + w.amount + ' টাকা\n💸 পাঠাইতে হবে: ' + w.net + ' টাকা\n🕒 ' + w.time + '\n🆔 ID: ' + w.id + '\n\n👆 নাম্বারের উপর চাপ দিলেই কপি হবে',
      {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: [[{ text: '✅ Approve', callback_data: 'wap_' + w.id }, { text: '❌ Reject', callback_data: 'wrj_' + w.id }]] }
      }
    );
  }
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
  let amt = w._amount || w.amount || 0;
  let net = w._get || w.net || Math.floor(amt * 0.85);
  let method = w._method || w.method || 'বিকাশ';
  try {
    await ctx.telegram.sendMessage(uid, '✅ আপনার withdraw টি সফল হয়েছে!\n\n📱 মেথড: ' + method + '\n📞 নাম্বার: ' + num + '\n💰 উইথড্র: ' + amt + ' Tk\n💸 পাইছেন: ' + net + ' Tk\n📤 টাকা পাঠাই দেওয়া হইছে, চেক করো।');
  } catch (e) {}
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
  return ctx.reply('✅ Approve Done!\n👤 ' + nm + ' কে ' + net + ' Tk পাঠাই দাও\n📱 ' + method + ': ' + num + '\n🗑️ রিকোয়েস্টটা ডিলিট হইছে।');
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
  let amt = w._amount || w.amount || 0;
  let u = ensureUserObj(uid);
  u.balance = (u.balance || 0) + amt;
  save('users.json', users);
  try {
    await ctx.telegram.sendMessage(uid, '❌ আপনার withdraw টি reject হয়েছে!\n\n📌 আপনার account এ আপনার balance ফেরত দেওয়া হয়েছে।\n💰 ফেরত: ' + amt + ' Tk\n💰 এখন ব্যালেন্স: ' + u.balance + ' Tk');
  } catch (e) {}
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
  return ctx.reply('❌ Reject Done!\n👤 ' + (w._name || w.name || 'User') + ' কে ' + amt + ' Tk ফেরত দেওয়া হইছে।\n🗑️ রিকোয়েস্টটা ডিলিট হইছে।');
});

// ===== REFER BONUS PANEL =====
function showReferPanel(ctx) {
  return ctx.reply(
    '🎁 Refer Bonus সেটিং\n\n💰 বর্তমান বোনাস: ' + settings.referBonus + ' টাকা\n\nএকজনকে রেফার করলে ইউজার পাবো ' + settings.referBonus + ' টাকা।\n👇 নিচ থেকে কমাও / বাড়াও',
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: '➖ 1', callback_data: 'ref_m1' }, { text: '➕ 1', callback_data: 'ref_p1' }],
          [{ text: '➖ 5', callback_data: 'ref_m5' }, { text: '➕ 5', callback_data: 'ref_p5' }],
          [{ text: '➖ 10', callback_data: 'ref_m10' }, { text: '➕ 10', callback_data: 'ref_p10' }],
          [{ text: '✏️ নিজে লিখে সেট করো', callback_data: 'ref_custom' }],
          [{ text: '⬅️ অ্যাডমিন প্যানেল', callback_data: 'admin_back' }]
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
  settings.referBonus = Math.max(0, Number(settings.referBonus || 0) + sign * val);
  saveSettings();
  try {
    await ctx.editMessageText(
      '🎁 Refer Bonus সেটিং\n\n💰 বর্তমান বোনাস: ' + settings.referBonus + ' টাকা\n\nএকজনকে রেফার করলে ইউজার পাবো ' + settings.referBonus + ' টাকা।',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '➖ 1', callback_data: 'ref_m1' }, { text: '➕ 1', callback_data: 'ref_p1' }],
            [{ text: '➖ 5', callback_data: 'ref_m5' }, { text: '➕ 5', callback_data: 'ref_p5' }],
            [{ text: '➖ 10', callback_data: 'ref_m10' }, { text: '➕ 10', callback_data: 'ref_p10' }],
            [{ text: '✏️ নিজে লিখে সেট করো', callback_data: 'ref_custom' }],
            [{ text: '⬅️ অ্যাডমিন প্যানেল', callback_data: 'admin_back' }]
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
  return ctx.reply('✏️ নতুন Refer Bonus কত করবা?\n\nশুধু সংখ্যাটা পাঠাও, যেমন: 10\nবর্তমান: ' + settings.referBonus + ' টাকা');
});

bot.action('admin_back', async (ctx) => {
  try { await ctx.answerCbQuery(); } catch (e) {}
  try { await ctx.deleteMessage(ctx.callbackQuery.message.message_id); } catch (e) {}
  return ctx.reply('⬅️ /admin লিখে অ্যাডমিন প্যানেলে যাও');
});

// ===== PROFILE SYSTEM =====
async function showProfile(ctx) {
  let uid = String(ctx.from.id);
  let u = ensureUserObj(uid, ctx.from.first_name);
  let bal = u.balance || 0;
  let myWd = withdraws.filter(x => String(x._userId || x.userId) === uid && (x._status || x.status) === 'approved');
  let totalWd = myWd.reduce((s, x) => s + ((x._amount || x.amount) || 0), 0);
  let totalEarn = u.totalEarned || (Number(bal || 0) + Number(totalWd || 0));

  let referCount = 0;
  try {
    for (let k in users) {
      let uu = users[k];
      if (String(uu.referredBy || uu.refBy || uu.referrer || '') === uid) referCount++;
    }
    if (u.referCount) referCount = Math.max(referCount, u.referCount);
    if (u.referrals) referCount = Math.max(referCount, u.referrals.length || u.referrals);
  } catch (e) {}

  let bonus = (typeof settings !== 'undefined' && typeof settings.referBonus === 'number') ? settings.referBonus : 5;
  const botName = await getBotUsername(ctx);
  let link = 'https://t.me/' + botName + '?start=' + uid;

  return ctx.reply(
    '👤 আমার প্রোফাইল\n\n👤 নাম: ' + (ctx.from.first_name || 'User') + '\n🆔 ID: ' + uid +
    '\n\n💰 বর্তমান ব্যালেন্স: ' + bal + ' টাকা\n💸 মোট ইনকাম: ' + totalEarn + ' টাকা\n🏧 মোট উইথড্র: ' + totalWd + ' টাকা\n👥 মোট রেফার: ' + referCount + ' জন' +
    '\n\n🎁 রেফার বোনাস: ' + bonus + ' টাকা / জন\n🔗 রেফার লিংক:\n`' + link + '`\n\n👆 লিংকটা কপি করে বন্ধুকে পাঠাও',
    mainKb()
  );
}

bot.hears('👤 প্রোফাইল', showProfile);
bot.action('profile', showProfile);
bot.action('myprofile', showProfile);
bot.action('my_profile', showProfile);
bot.command('profile', async (ctx) => { return showProfile(ctx); });
bot.command('myprofile', async (ctx) => { return showProfile(ctx); });

// GROUP BLOCK - গ্রুপে বট কাজ করবো না, শুধু প্রাইভেটে
bot.use(async (ctx, next) => {
  try {
    if (ctx.chat && ctx.chat.type !== 'private') {
      return;
    }
  } catch (e) {}
  return next();
});

bot.catch((err, ctx) => {
  console.log('Bot error, but NOT crashing:', err.message);
  try { if (ctx && ctx.reply) ctx.reply('❌ একটা সমস্যা হইছে, আবার চেষ্টা করো।'); } catch (e) {}
});

function filterGroupId(id) { return String(id).startsWith('-'); }
process.on('unhandledRejection', (e) => { console.log('Unhandled, but NOT crashing:', e.message); });
process.on('uncaughtException', (e) => { console.log('Uncaught, but NOT crashing:', e.message); });

bot.launch();
console.log('Server is running on port 3000');
