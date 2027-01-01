/* דריבית: אפליקציה ללימוד פיננסים שמתקינים למסך הבית (PWA).
   בלי שרת ובלי התחברות: התוכן מגיע מ-data/lessons.json וההתקדמות נשמרת במכשיר (localStorage).
   נתוני שימוש אנונימיים נשלחים ל-PostHog כשיש מפתח ב-config.js. */
(function () {
  'use strict';
  // 0.32: the page is on its way to another address (index.html: progress moving to dribit.app), so the app does not start here
  if (window.DRIBIT_MOVING) return;

  var CFG = window.DRIBIT_CONFIG;
  var P = CFG.points;
  // days off for the streak (config.daysOff): read by migrate(), so it is set before the state loads
  var DO = CFG.daysOff || { enabled: false, maxHeld: 0, perLevel: 0, invite: 0, inviteEveryDays: 7, friendGift: 0, minStreak: 2 };
  // tools that open by level (config.tools, 0.10): read by cleanState(), so it is set before the state loads
  // the lesson battery (config.energy, 0.14): read by freshState(), so it is set before the state loads
  var EN = CFG.energy || { enabled: false };
  // 0.19 (1.11, Daniel's feedback "משימות לבטל לבינתיים"): config.missions.enabled false hides the missions tab, the mission
  // cards and the mission row in the points list. Ticks people already made stay in the state, so turning it back on loses nothing.
  var MISSIONS_ON = !(CFG.missions && CFG.missions.enabled === false);
  var TOOLS = CFG.tools || { enabled: false, list: [] };
  var TOOL_IDS = ['left_at_discharge', 'discharge', 'pikadon_check', 'time_machine', 'fees', 'my_plan'];
  // colors that open by level (config.skins, 0.12): read by cleanState(), so they are set before the state loads.
  // Names live here, not in config. Every name works after "צבע ה" ("צבע הים").
  var SKINS = CFG.skins || { enabled: false, list: [] };
  // friends and groups (config.social, 0.31): read when the state loads (the colors that open through friends)
  var SOC = CFG.social || { enabled: false };
  var SOC_API = String(SOC.api || '').trim().replace(/\/+$/, '');
  var SOC_ALL = Math.max(1, Math.floor(SOC.unlockAllAt || 3));
  var SKIN_IDS = ['forest', 'sea', 'sunset', 'galaxy', 'raspberry', 'neon', 'gold', 'bronze', 'diamond'];
  var SKIN_NAME = { forest: 'יער', sea: 'ים', sunset: 'שקיעה', galaxy: 'גלקסיה', raspberry: 'פטל', neon: 'נאון', gold: 'זהב', bronze: 'ארד', diamond: 'יהלום' }; // 0.31: bronze and diamond open only through friends
  // the phone's status bar (Android) follows the color: its light brand
  var SKIN_META = { forest: '#0E6E58', sea: '#1D5FCC', sunset: '#A84A0C', galaxy: '#6A3DD6', raspberry: '#C2185B', neon: '#0B6F8C', gold: '#1F262B', bronze: '#8A4F1D', diamond: '#1D3D6B' };
  var WISH_IDS = ['studies', 'training', 'driving', 'business', 'marriage', 'home', 'rent', 'car', 'trip', 'other'];
  var GOAL_IDS = ['studies', 'training', 'driving', 'business', 'marriage', 'home', 'wait5', 'unsure'];
  var STORE_KEY = 'dribit.progress.v1';
  var TOUR_IDS = ['home', 'practice', 'tools', 'profile'];
  var QUEUE_KEY = 'dribit.events.v1';
  var PLACE_KEY = 'dribit.place.v1'; // the screen the app was put away on (see placeSave)
  var OPENED_KEY = 'dribit.opened.v1'; // the iPhone app's last opening (see wayBack)
  var HEB_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו'];
  var RESUME_DAYS = 14;
  var RESUME_EXACT_MS = 3 * 3600e3; // a lesson left less than this ago reopens on the exact screen (a pause, not a new visit)
  // back after longer than this away, the app starts on home again. It was 15 seconds from 18.10 to 0.71.3 (Jonathan 25.12: "אני באמצע
  // תרגול ואני יוצא רגע לוואטסאפ, זה יוצא לי מהתרגול לגמרי. לא רק מהתרגול ספציפי, מכל מקום באפליקציה")
  var AWAY_HOME_MS = 30 * 60 * 1000;
  var OPEN_AWAY_MS = 10 * 60 * 1000;  // back after this long counts as a new open for the install and notifications popups (19.10)
  // content v5 reordered unit 5: old lesson id -> new lesson id
  var LESSON_MOVES_V5 = { '5.1': '5.3', '5.2': '5.4', '5.3': '5.1', '5.4': '5.5' };

  // ---------- Icons ----------
  var ICON = {
    flame: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c.6 3.2-1 5-2.4 6.7C8.2 10.4 7 12 7 14.4 7 17.5 9.2 20 12 20s5-2.4 5-5.4c0-1.8-.7-3.2-1.6-4.3-.3 1.3-1 2.2-2 2.6.5-3.5-.4-7.3-1.4-10.9z"/><path d="M12 22c-4 0-7-3.1-7-7.3 0-3.3 1.8-5.5 3.2-7.2C9.5 5.9 10.6 4.6 10.3 2l-.1-.9.9.3C15.7 3 19 7.7 19 14.7 19 18.9 16 22 12 22z" opacity=".35"/></svg>',
    coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="2"/></svg>',
    coins: '<svg viewBox="0 0 24 24" fill="currentColor"><ellipse cx="9" cy="5.5" rx="6" ry="2.5"/><path d="M3 5.5v3c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-3c0 1.4-2.7 2.5-6 2.5S3 6.9 3 5.5z" opacity=".7"/><path d="M3 9.5v3c0 1.4 2.7 2.5 6 2.5.7 0 1.4 0 2-.1v-3c-.6.1-1.3.1-2 .1-3.3 0-6-1.1-6-2.5z" opacity=".55"/><ellipse cx="16" cy="12.5" rx="5.5" ry="2.4"/><path d="M10.5 12.5V16c0 1.3 2.5 2.4 5.5 2.4s5.5-1.1 5.5-2.4v-3.5c0 1.3-2.5 2.4-5.5 2.4s-5.5-1.1-5.5-2.4z" opacity=".7"/><path d="M10.5 17v2.6c0 1.3 2.5 2.4 5.5 2.4s5.5-1.1 5.5-2.4V17c0 1.3-2.5 2.4-5.5 2.4s-5.5-1.1-5.5-2.4z" opacity=".55"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.2l-5.9 3.2 1.3-6.5L2.5 9.3l6.6-.8z"/></svg>',
    touch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11v-1a2 2 0 00-4 0"/><path d="M14 10V9a2 2 0 00-4 0v1"/><path d="M10 9.5V4a2 2 0 00-4 0v10"/><path d="M18 11a2 2 0 114 0v3a8 8 0 01-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 012.83-2.82L7 15"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7a5 5 0 0110 0v3h1a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8a2 2 0 012-2h1zm2 0h6V7a3 3 0 00-6 0v3z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    // in RTL "back" points right
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 4.5A2.5 2.5 0 016.5 2H20v17H6.5a1.5 1.5 0 000 3H20H6.5A2.5 2.5 0 014 19.5z"/></svg>',
    path: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="7" cy="5" r="3"/><circle cx="17" cy="12" r="3"/><circle cx="7" cy="19" r="3"/><path d="M8 7.5l7 3M15 13.5l-7 3" stroke="currentColor" stroke-width="2"/></svg>',
    dumbbell: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="1.5" y="8" width="4" height="8" rx="1.2"/><rect x="5" y="5.5" width="3.5" height="13" rx="1.2"/><rect x="15.5" y="5.5" width="3.5" height="13" rx="1.2"/><rect x="18.5" y="8" width="4" height="8" rx="1.2"/><rect x="8" y="10.8" width="8" height="2.4"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4.5"/><path d="M3 21c.8-4.4 4.4-7 9-7s8.2 2.6 9 7z"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3h12v2h3v3a4 4 0 01-4 4h-.4A5 5 0 0113 15.9V18h3v3H8v-3h3v-2.1A5 5 0 017.4 12H7a4 4 0 01-4-4V5h3zm0 4H5v1a2 2 0 001.2 1.8A5 5 0 016 8zm12 0v1c0 .6 0 1.2-.2 1.8A2 2 0 0019 8V7z"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 2L4 13.5h6.5L9.5 22 20 9.5h-6.6z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.7 11.8 11.8 0 004.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 001.8-1.3 2.2 2.2 0 00.2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.8 7.2l8.2 6 8.2-6"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.4 9.4a2.7 2.7 0 015.2 1c0 1.8-2.6 2.3-2.6 4"/><circle cx="12" cy="17.4" r=".9" fill="currentColor" stroke="none"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3.5h16A2.5 2.5 0 0122.5 6v10a2.5 2.5 0 01-2.5 2.5H9.5L4 22.5v-4A2.5 2.5 0 011.5 16V6A2.5 2.5 0 014 3.5z"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 11v8a2 2 0 002 2h10a2 2 0 002-2v-8"/></svg>',
    addHome: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 1.5h8A2.5 2.5 0 0118.5 4v16a2.5 2.5 0 01-2.5 2.5H8A2.5 2.5 0 015.5 20V4A2.5 2.5 0 018 1.5zm0 3V18h8V4.5zm4 15a1.1 1.1 0 100 2.2 1.1 1.1 0 000-2.2z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
    // 0.42: the skip test (fast forward; in RTL forward points left) and its lives
    swipe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M3 12h18"/></svg>',
    ff: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.5 5.2v13.6L2.8 12zM21.5 5.2v13.6L11.8 12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.2l-1.4-1.3C5.4 15.3 2 12.2 2 8.4 2 5.3 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.3 22 8.4c0 3.8-3.4 6.9-8.6 11.5z"/></svg>',
    rescue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/></svg>',
    jarOne: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10v2l1.5 2.5V19a2 2 0 01-2 2h-9a2 2 0 01-2-2v-7.5L7 9zM8 4h8M9 15h6"/></svg>',
    trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M5 15l4.5-5 3.5 3L19 6M15 6h4v4"/></svg>',
    bankHouse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.5L12 4l8.5 5.5zM6 10v7M10 10v7M14 10v7M18 10v7M3.5 20h17"/></svg>',
    gradCap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5V15"/></svg>',
    coinStack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a1.5 1.5 0 011.5 1.5v.9A6 6 0 0118 10v4.2l1.7 2.3a1 1 0 01-.8 1.6H5.1a1 1 0 01-.8-1.6L6 14.2V10a6 6 0 014.5-5.6v-.9A1.5 1.5 0 0112 2zm-2.5 17.5h5a2.5 2.5 0 01-5 0z"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    // a beach umbrella: a day off for the streak
    dayoff: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5A9.5 9.5 0 002.5 12H11v7.25a1.25 1.25 0 01-2.5 0v-.75h-2v.75a3.25 3.25 0 006.5 0V12h8.5A9.5 9.5 0 0012 2.5z"/></svg>',
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>',
    // 0.10: the tools tab and its tools
    toolbox: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 3h6a2 2 0 012 2v2h3a2 2 0 012 2v3H2V9a2 2 0 012-2h3V5a2 2 0 012-2zm0 2v2h6V5z"/><path d="M2 13.5h8v1.2a1.3 1.3 0 001.3 1.3h1.4a1.3 1.3 0 001.3-1.3v-1.2h8V19a2 2 0 01-2 2H4a2 2 0 01-2-2z"/></svg>',
    shieldCheck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5l7.5 2.8v5.6c0 4.7-3.2 8.7-7.5 10.4-4.3-1.7-7.5-5.7-7.5-10.4V5.3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
    hourglass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2.5h12M6 21.5h12"/><path d="M7.5 2.5v3.2c0 1.6.8 3.1 2.1 4l2.4 1.8 2.4-1.8c1.3-.9 2.1-2.4 2.1-4V2.5M7.5 21.5v-3.2c0-1.6.8-3.1 2.1-4l2.4-1.8 2.4 1.8c1.3.9 2.1 2.4 2.1 4v3.2"/><path d="M9.5 19.5h5l-2.5-2z" fill="currentColor"/></svg>',
    percent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18.5 5.5l-13 13"/><circle cx="7" cy="7" r="2.6"/><circle cx="17" cy="17" r="2.6"/></svg>',
    piggy: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="10.5" cy="3.7" r="2.5" opacity=".55"/><path fill-rule="evenodd" d="M11 7.6c-4.4 0-8 2.7-8 6.2 0 1.9 1.1 3.6 2.8 4.7V21h3v-1.4c.7.1 1.4.2 2.2.2s1.5-.1 2.2-.2V21h3v-2.5c.9-.6 1.6-1.4 2.1-2.3l1.7-.5v-3.4l-1.5-.4c-.3-.8-.8-1.5-1.4-2.1l.4-2.8-2.6 1.3c-1.2-.5-2.5-.7-3.9-.7zm4.6 3.6a1.1 1.1 0 100 2.2 1.1 1.1 0 000-2.2zM8 10.3h4.5v1.4H8z"/></svg>',
    jars: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="2.5" y="9" width="5.4" height="12.5" rx="1.6"/><rect x="9.3" y="5" width="5.4" height="16.5" rx="1.6" opacity=".75"/><rect x="16.1" y="12" width="5.4" height="9.5" rx="1.6" opacity=".55"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7a5 5 0 019.6-2l-1.9.8A3 3 0 009 7v3h9a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8a2 2 0 012-2h1z"/></svg>',
    // 0.12: one emblem per color (inside its swatch)
    sk_forest: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 21v-6.6C6.7 14.1 3.5 11 3.5 5.5c4.6 0 7.7 2.7 8.4 6.4.8-4 3.9-7.4 8.6-7.4 0 5.4-3.3 8.8-7.5 9.4V21z"/></svg>',
    sk_sea: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2.5 9c2.4 0 2.4-2 4.8-2s2.4 2 4.7 2 2.4-2 4.7-2 2.4 2 4.8 2M2.5 16c2.4 0 2.4-2 4.8-2s2.4 2 4.7 2 2.4-2 4.7-2 2.4 2 4.8 2"/></svg>',
    sk_sunset: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 16.5a7 7 0 0114 0z"/><rect x="2" y="18.5" width="20" height="2.4" rx="1.2"/><path d="M12 7.7V4.9M5.8 10.3L4.1 8.6M18.2 10.3l1.7-1.7M20.4 13.8l2-.7M3.6 13.8l-2-.7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    sk_galaxy: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z"/><path d="M18 13l1 2.9 3 1.1-3 1.1-1 2.9-1-2.9-3-1.1 3-1.1z"/></svg>',
    sk_raspberry: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="10.5" r="3"/><circle cx="15" cy="10.5" r="3"/><circle cx="12" cy="14.6" r="3"/><circle cx="8.3" cy="15.6" r="2.6"/><circle cx="15.7" cy="15.6" r="2.6"/><circle cx="12" cy="19.4" r="2.5"/><path d="M12 7.4C11 4.9 8.5 3.9 6 4.4c1.3 2.2 3.5 3.3 6 3zm0 0c1-2.5 3.5-3.5 6-3-1.3 2.2-3.5 3.3-6 3z"/></svg>',
    sk_neon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z"/></svg>',
    sk_gold: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.8 3.5h10.4L22 9.2 12 21 2 9.2z"/><path d="M2 9.2h20M9.2 3.5L7.6 9.2 12 21l4.4-11.8-1.6-5.7" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    // 0.31: the friends' colors (a medal, a cut diamond) and friends / groups
    sk_bronze: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2h4l1.6 4.2L14.2 2h3.8l-3.4 7.2A6.5 6.5 0 1112 8.5c-.5 0-1 .1-1.5.2z" opacity=".75"/><circle cx="12" cy="15.5" r="5"/><path d="M12 12.6l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="rgba(0,0,0,.28)"/></svg>',
    sk_diamond: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 4h8l4.5 5L12 20.5 3.5 9z"/><path d="M3.5 9h17M8 4l1.8 5L12 20.5 14.2 9 16 4" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="1.2" stroke-linejoin="round"/><path d="M19.5 1.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="8" r="3.6"/><path d="M2 20c.6-3.8 3.4-6 7-6s6.4 2.2 7 6z"/><circle cx="17" cy="9" r="2.8" opacity=".7"/><path d="M15.6 14.2c3.3-.4 5.8 1.6 6.4 5.3h-4.4c-.3-2-1-3.8-2-5.3z" opacity=".7"/></svg>',
  };
  // 0.51: the decision simulation's circle on the path
  ICON.wallet = '<svg viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M6 3h11a2 2 0 012 2v1H6a1 1 0 000 2h13a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V6a3 3 0 013-3zm10.5 9.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z"/></svg>';
  var SKIN_ICON = { forest: ICON.sk_forest, sea: ICON.sk_sea, sunset: ICON.sk_sunset, galaxy: ICON.sk_galaxy, raspberry: ICON.sk_raspberry, neon: ICON.sk_neon, gold: ICON.sk_gold, bronze: ICON.sk_bronze, diamond: ICON.sk_diamond };

  // ---------- Utils ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function dayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function daysBetween(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((new Date(+pb[0], pb[1] - 1, +pb[2]) - new Date(+pa[0], pa[1] - 1, +pa[2])) / 864e5);
  }
  function parseDay(k) { var p = k.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }
  function isDayKey(x) { return typeof x === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(x); }
  function fmt(n) { return Number(n).toLocaleString('he-IL'); }
  function plural(n, one, many) { return n === 1 ? one : fmt(n) + ' ' + many; }
  // keeps "+10" and "55 / 100" in the right order inside Hebrew text
  function ltr(s) { return '<bdi dir="ltr">' + s + '</bdi>'; }
  function plus(n) { return ltr('+' + n); }
  function clock(ms) { var s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function hex(n) {
    try {
      var b = new Uint8Array(n); crypto.getRandomValues(b);
      return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    } catch (e) {
      var s = ''; while (s.length < n * 2) s += Math.random().toString(16).slice(2); return s.slice(0, n * 2);
    }
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var h = hex(16);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-' + ((parseInt(h[16], 16) & 3) | 8).toString(16) + h.slice(17, 20) + '-' + h.slice(20, 32);
  }
  function reducedMotion() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  var IN_FRAME = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();
  // 0.29 (Jonathan, 13.11: "המסך הראשון אמור להיות מסך הבית עם המפה של השלבים", like Duolingo): a new person lands on
  // home with the path, and the first lesson's circle says "להתחיל". config.firstScreen 'button' brings back the
  // one-button screen of 0.22. S.onboarded still means "started a first lesson" (onboarding_done), so inApp() is the
  // test for "is on the app's own screens".
  var HOME_FIRST = CFG.firstScreen !== 'button';
  function inApp() { return S.onboarded || HOME_FIRST; }
  // 0.76: "the turn for tomorrow" (config.tomorrow; the code is further down, by the personal step of lesson 1)
  var TM = CFG.tomorrow && CFG.tomorrow.enabled ? CFG.tomorrow : {};
  // 0.30 (the funnel to the trading-account offers, 13.11): a link with ?go=<name> (config.deepLinks, e.g. dribit.app/?go=invest
  // from a TikTok about investing) opens that lesson's card at once, even when it is not the next one on the path. JUMP is
  // that lesson's id for this visit only; GO is the name from the link (it goes with app_opened and the first-screen events).
  var JUMP = null, GO = null;
  var IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var IS_ANDROID = /android/i.test(navigator.userAgent);
  // 0.26.1: which app's built-in browser opened us (TikTok sends most new people since 9.11)
  var IN_APP = (function (ua) {
    return /musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua) ? 'tiktok' : /Instagram/i.test(ua) ? 'instagram'
      : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'facebook' : /WhatsApp/i.test(ua) ? 'whatsapp' : /Snapchat/i.test(ua) ? 'snapchat' : 'none';
  })(navigator.userAgent || '');
  // 0.27: the iPhone app from the App Store shows this same site inside a native shell, which puts `DribitNative` in the
  // page before our code runs (ios/Dribit/bridge.js in the repo). There the app counts as installed, the daily reminder
  // is one the phone plans by itself (no server, no subscription), and right and wrong answers are felt as taps.
  var NATIVE = (function () {
    try { var n = window.DribitNative; return n && n.platform && typeof n.call === 'function' ? n : null; } catch (e) { return null; }
  })();
  var IS_NATIVE = !!NATIVE;
  function nativeCall(cmd, args) {
    try { return NATIVE.call(cmd, args || {}); } catch (e) { return Promise.reject(e); }
  }
  function isStandalone() {
    if (IS_NATIVE) return true;
    try { return !!(window.matchMedia('(display-mode: standalone)').matches || navigator.standalone); } catch (e) { return false; }
  }

  // ---------- Progress (saved on the device) ----------
  function freshState() {
    return {
      v: 3, onboarded: false, status: null, goalXp: CFG.defaultGoal, sound: true, share: true,
      startUnit: null,   // the unit the path opens with (config.startUnit by status); null = the file order
      uid: hex(12), firstDay: dayKey(), contentV: 0,
      // 0.53 the moment of the first open (ms), for "time to first value" and "first lesson within 24 hours". Only for
      // people who start on 0.53+: for everyone before it stays null (unknown is never guessed). Not in transfer codes.
      firstAt: Date.now(),
      met: {},           // 0.79.2: change id (config.changes) -> the day it was first in front of this person. Stays on this device.
      xp: 0, streak: 0, bestStreak: 0, lastDay: null,
      lostStreak: null,  // { value, lastDay } when a long streak broke and can still be rescued
      days: {},          // 'YYYY-MM-DD' -> points that day
      lessons: {},       // lessonId -> { done, best, plays, fastest, skipped (0.42: opened by a skip test), day (0.53: the day it was first finished) }
      missions: {},      // lessonId -> { steps: [bool], done: bool }
      mistakes: {},      // questionId -> times answered wrong (goes down when answered right)
      asked: {},         // 0.64: questionId -> the review round it last came back in (askedN counts the rounds). Stays on this device.
      askedN: 0,
      answered: 0, correct: 0,
      inProgress: null,  // the unfinished lesson, so the app reopens on the same screen
      ratings: {}, intent: {}, amount: {}, installHidden: false,
      installSeen: false, // the installed app was opened at least once (counted as app_installed)
      importedAt: null,   // the day a transfer code was pasted here
      ref: null,          // the ref= of the link this person first opened the app from (an invite link carries ref=share)
      calc: null,         // the discharge calculator's last input: { type, months, training, lone, at }
      reminder: null,    // { on, endpoint, hour, since } while the daily push reminder is on
      reminderNo: null,  // { count, day } after "not now" on the reminder card
      daysOff: 0,        // days off for the streak held now (config.daysOff.maxHeld at most)
      offLevel: 0,       // the highest level index already paid with a day off
      offSince: dayKey(), // days off cover only days missed from this date on
      offUsed: [],       // the days a day off covered (the last 30)
      inviteOffDay: null, // the day the last day off for sharing the link was given
      giftPending: false, // first opened from an invite link with no progress: the friend gift waits for lesson 1
      giftGot: false,    // the friend gift was given
      offIntroSeen: true, // the one-time "חדש" sheet about days off was shown
      offRetro: 0,       // days off given at the update for levels already passed
      // 0.10 tools: which were opened (the tab badge), the one-time intro, and each tool's last inputs.
      // Which tools are open is derived from xp and the status, never stored.
      tools: { seen: [], introSeen: true, check: null, growth: null, fees: null, plan: null, left: null, use: {} },
      // 0.12 colors: the chosen one, the open ones already shown (the "חדש" chip and the tab badge; never forest), and
      // the one-time intro. Which colors are open is derived from xp, never stored.
      skins: { id: 'forest', seen: [], introSeen: true },
      // 0.13 daily checks (config.dailyChecks): start = the day the first lesson was finished (the first check opens the
      // next day; null = open now, for people who finished lessons before 0.13), done = check id -> the day it was done
      checks: { start: null, done: {} },
      // 0.14 battery (config.energy): bars at the time `at` (ms), and whether the one-time note was shown. Never in transfer codes.
      energy: { n: EN.max > 0 ? Math.floor(EN.max) : 5, at: 0, seen: false },
      // 0.28 the first-time walkthrough (Jonathan, 11.11): each screen explained once, the first time it is opened after lesson 1
      tour: { home: false, practice: false, tools: false, profile: false },
      // 0.28.1 a team device (Jonathan and Nehorai, 13.11): marked with ?team=1 or 7 taps on the version line in the profile.
      // Its events carry team: true and the reports leave this person out of every count; 0.29.1: every lesson is open. Never in transfer codes.
      team: false,
      // 0.31 friends and groups (config.social): the server identity (token), my invite code, friends I brought and the
      // ones already rewarded (seen), my groups as last seen, a friend's code (from) or group (group) from a link waiting
      // for lesson 1, and all = every lesson open (3 friends). Travels in transfer codes.
      social: cleanSocial({}),
      // 0.51 the decision simulation (config.simulation): counters only. The sums on its screens are the story's, never the person's.
      sim: cleanSim(null),
      // 0.50 where this person came from (acquisition_source on every event): { s: the source, d: a detail, day, back:
      // true when it was worked out later for someone from before 0.50 }. Travels in transfer codes (the same person).
      acq: null,
      // 0.50 the personal step at the end of lesson 1 (config.practicalAction) and its goal for tomorrow. The amount stays
      // on this device only: it is never sent with the usage data, and a transfer code carries the goal without it.
      pa: null,
      // 0.54 the days with a meaningful action (a finished lesson, practice, simulation, a tool that gave a result, the
      // personal step...: tools/retention-def.js MEANINGFUL), 'YYYY-MM-DD', the last 60. Only days, never what or how much.
      // They open the feedback invitation (config.feedbackInvite) and mark a "recurring user" (recQ = the day it was met).
      mDays: [], recQ: null,
      fbInv: null,       // 0.54 the feedback invitation: { n: times shown, last: the day, yes: agreed (WhatsApp or the form) }
      exitAsk: null,     // 0.54 'why did you stop the lesson?' after the quit button: { n: times shown, last: the day }
      // 0.69.2 iPhone app: the days Apple's rating question was asked for (config.reviewAsk), the last 10; null = not kept
      // yet (rateLog works it out). It belongs to this phone: never in transfer codes.
      revAsks: null,
      // 0.76 the hour picked for tomorrow's reminder (config.tomorrow): { min: the minute of the day as the person saw it,
      // early: how many minutes before it the reminder goes out, pick: which option, day }. It belongs to this phone
      // (the iPhone app plans its own reminders): never in transfer codes.
      remAt: null,
      // 0.76 the first open put this device straight into lesson 1 and nobody tapped anything yet: onboarding_done
      // ("tapped start" in the reports) is still owed, and goes out with the first deliberate start (heldSend, cameIn)
      obHeld: false,
      // 0.79 iPhone app: the one quiet message for a first lesson left in the middle (config.tomorrow.quiet): { at: when it
      // goes out (ms), day: the day it was planned, end: why it was dropped, tap: the day it was tapped }. And the hour
      // asked once more with the streak alive (config.tomorrow.reask): { day, streak }. They belong to this phone.
      quiet: null,
      reask: null,
      // 0.90 the tests this device was already reported in (exp_assigned, exp_exposed): { 'a:calc': 'calc1', 'x:calc': 'calc1' }.
      // Stays on this device: never in transfer codes.
      exp: null,
      // 0.78 the question above the partners' offers (config.partner.stand): { a: the answer, fear / when: the answer to
      // its follow-up, day }. Stays on this device: never in transfer codes.
      stand: null,
      // 0.78 the last tap on a partner's link, for "how did it go?" (config.partner.followup): { id: the partner, place,
      // at: ms of the tap, n: times the question showed, next: ms from which it may show (null = no more), ans, where,
      // re: "not yet" was already asked again }. Stays on this device: never in transfer codes.
      ptap: null,
      // 0.89 the reminder asked for the discharge (config.partner.stand.later.remind): { month: 'YYYY-MM', due: the day it may
      // show from, day: when it was asked for, shown: the day it showed }, or { no: true } when it was turned down. Stays on
      // this device: never in transfer codes.
      disRem: null,
      // 0.81 the plan for the discharge grant (config.calculator.grantAsk): { a: the answer, day }. Stays on this device, never in
      // transfer codes.
      grant: null,
      // 0.88 the calculator path (config.calcPathTest): { day: the day it was started, g / p: the grant and the deposit the
      // calculator showed (for the questions, "נתראה מחר", tomorrow's reminder and tomorrow's lesson 1), done: its three
      // questions were finished }. The sums stay on this device: never in an event, never in transfer codes.
      cp: null
    };
  }
  // what a transfer code carries to another browser or phone. Never the reminder (it belongs to this browser),
  // the open lesson or the event queue.
  var TRANSFER_KEYS = ['v', 'uid', 'status', 'startUnit', 'goalXp', 'sound', 'share', 'firstDay', 'contentV', 'xp', 'streak',
    'bestStreak', 'lastDay', 'lostStreak', 'days', 'lessons', 'missions', 'mistakes', 'answered', 'correct', 'ratings', 'intent', 'amount', 'ref', 'calc',
    'daysOff', 'offLevel', 'offSince', 'offUsed', 'inviteOffDay', 'giftPending', 'giftGot', 'offIntroSeen', 'offRetro', 'tools', 'skins', 'checks', 'tour', 'social',
    'acq', 'pa'];
  function migrate(s) {
    // before 0.9 there were no days off: checked before the defaults below fill offLevel in
    var needsOff = !('offLevel' in s);
    // before 0.10 there were no tools: someone with points meets them once in an intro sheet
    var needsTools = !('tools' in s);
    // before 0.12 there were no colors: someone with points meets them once in an intro sheet
    var needsSkins = !('skins' in s);
    // before 0.28 there was no walkthrough: everyone meets it too (Jonathan, 12.11), each screen at its next visit
    var needsTour = !('tour' in s);
    // before 0.53 the moment of the first open was not kept (and a transfer code never carries it): unknown, not "now"
    var noFirstAt = !('firstAt' in s);
    // before 0.54 meaningful days were not kept: the days with points are the floor (points come from lessons, practice,
    // checks and missions), marked seeded so the qualified event says so
    var noMDays = !('mDays' in s);
    var base = freshState();
    for (var k in base) if (!(k in s)) s[k] = base[k];
    if (noFirstAt) s.firstAt = null;
    if (noMDays) {
      s.mDays = Object.keys(s.days || {}).filter(function (k) { return isDayKey(k) && +s.days[k] > 0; }).sort().slice(-60);
      s.mSeeded = s.mDays.length > 0;
    }
    if (!Array.isArray(s.mDays)) s.mDays = [];
    if (needsTools) s.tools.introSeen = !(+s.xp > 0);
    if (needsSkins) s.skins = { id: 'forest', seen: [], introSeen: !(+s.xp > 0) };
    if (needsTour) s.tour = { home: false, practice: false, tools: false, profile: false };
    if (s.actions) { // v1 kept a single checkbox per lesson
      Object.keys(s.actions).forEach(function (id) { if (s.actions[id]) s.missions[id] = { steps: [], done: true }; });
      delete s.actions;
    }
    var goals = CFG.goals.map(function (g) { return g.xp; });
    if (goals.indexOf(s.goalXp) < 0) s.goalXp = CFG.defaultGoal;
    // 0.8.1 had a discharge timeline (month, calendar file); 0.9 removed it
    delete s.dischargeMonth; delete s.dischargeIcs; delete s.dischargeNo;
    // 0.9: each level passed so far is paid with a day off (up to maxHeld); they cover missed days from today on.
    // The state stays v 3 so older builds and their transfer codes keep working; the check is on the key, not on v.
    if (needsOff) {
      s.offLevel = levelIndex(s.xp || 0);
      s.daysOff = DO.enabled ? Math.min(DO.maxHeld, s.offLevel * DO.perLevel) : 0;
      s.offRetro = s.daysOff;
      s.offSince = dayKey();
      s.offIntroSeen = !(s.xp > 0);
    }
    var top = levelIndex(+s.xp || 0);
    if (!(s.offLevel >= 0) || s.offLevel > top) s.offLevel = top;
    s.offLevel = Math.floor(s.offLevel);
    s.daysOff = Math.max(0, Math.min(Math.floor(+s.daysOff || 0), DO.maxHeld || 0));
    if (!Array.isArray(s.offUsed)) s.offUsed = [];
    s.offUsed = s.offUsed.filter(isDayKey).slice(-30);
    if (!isDayKey(s.offSince)) s.offSince = dayKey();
    if (s.inviteOffDay != null && !isDayKey(s.inviteOffDay)) s.inviteOffDay = null;
    if (s.offSince > dayKey()) s.offSince = dayKey();
    cleanState(s);
    s.v = 3;
    return s;
  }
  // stored and imported progress is untrusted: every field keeps only values of the right shape, so nothing odd reaches
  // the page or a date function (review of 0.9, 18.10)
  function num0(x) { return typeof x === 'number' && isFinite(x) && x >= 0 ? x : 0; }
  function okKey(k) { return typeof k === 'string' && /^[\w.-]{1,40}$/.test(k); }
  function okWord(x) { return typeof x === 'string' && /^[\w-]{1,20}$/.test(x); }
  function cleanMap(m, fix, keyOk) {
    var out = {};
    if (m && typeof m === 'object' && !Array.isArray(m)) {
      Object.keys(m).forEach(function (k) { if ((keyOk || okKey)(k)) { var v = fix(m[k]); if (v != null) out[k] = v; } });
    }
    return out;
  }
  function isRec(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function cleanState(s) {
    ['xp', 'streak', 'bestStreak', 'answered', 'correct'].forEach(function (k) { s[k] = num0(s[k]); });
    s.contentV = Math.floor(num0(s.contentV));
    if (typeof s.uid !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(s.uid)) s.uid = hex(12);
    if (!CFG.statuses.some(function (st) { return st.id === s.status; })) s.status = null;
    if (s.startUnit != null && !(typeof s.startUnit === 'number' && isFinite(s.startUnit)) && !okKey(s.startUnit)) s.startUnit = null;
    if (typeof s.sound !== 'boolean') s.sound = true;
    if (typeof s.share !== 'boolean') s.share = true;
    if (typeof s.team !== 'boolean') s.team = false;
    // 0.41 usage-data counters (visits, days the app was open, lessons today)
    ['opens', 'seenDays', 'lessonsDayN'].forEach(function (k) { s[k] = Math.floor(num0(s[k])); });
    if (!isDayKey(s.seenLast)) s.seenLast = null;
    s.met = cleanMap(s.met, function (d) { return isDayKey(d) ? d : null; }); // 0.79.2
    if (!isDayKey(s.lessonsDay)) s.lessonsDay = null;
    s.lessonStartedOnce = s.lessonStartedOnce === true;
    s.obHeld = s.obHeld === true;
    if (!isDayKey(s.firstDay)) s.firstDay = dayKey();
    s.firstAt = typeof s.firstAt === 'number' && isFinite(s.firstAt) && s.firstAt > 1.7e12 && s.firstAt <= Date.now() + 864e5 ? s.firstAt : null;
    s.revAsks = Array.isArray(s.revAsks) ? s.revAsks.filter(isDayKey).slice(-10) : null; // 0.69.2
    if (s.lastDay != null && !isDayKey(s.lastDay)) { s.lastDay = null; s.streak = 0; }
    s.lostStreak = isRec(s.lostStreak) && isDayKey(s.lostStreak.lastDay) && num0(s.lostStreak.value) > 0
      ? { value: num0(s.lostStreak.value), lastDay: s.lostStreak.lastDay } : null;
    if (s.ref != null && !(typeof s.ref === 'string' && /^[\w-]{1,40}$/.test(s.ref))) s.ref = null;
    // calcState checks the type against config later (config is not read yet when the saved state loads)
    s.calc = isRec(s.calc) ? { type: okWord(s.calc.type) ? s.calc.type : null, months: num0(s.calc.months), training: num0(s.calc.training),
      trainingEdited: s.calc.trainingEdited === true, lone: s.calc.lone === true, at: num0(s.calc.at) } : null;
    s.days = cleanMap(s.days, function (v) { return num0(v); }, isDayKey);
    s.lessons = cleanMap(s.lessons, function (r) {
      if (!isRec(r)) return null;
      var c = { done: r.done === true, best: num0(r.best), plays: num0(r.plays), fastest: num0(r.fastest) || null };
      if (r.skipped === true && c.done) c.skipped = true; // 0.42: opened by a skip test, not learned here
      if (isDayKey(r.day) && c.done) c.day = r.day; // 0.53: the day it was first finished (how old the material is when a question comes back)
      return c;
    });
    s.missions = cleanMap(s.missions, function (m) {
      return isRec(m) ? { steps: Array.isArray(m.steps) ? m.steps.slice(0, 20).map(function (x) { return x === true; }) : [], done: m.done === true } : null;
    });
    s.mistakes = cleanMap(s.mistakes, function (v) { return Math.floor(num0(v)); });
    s.asked = cleanMap(s.asked, function (v) { var n = Math.floor(num0(v)); return n > 0 ? n : null; });
    s.askedN = Math.floor(num0(s.askedN));
    ['ratings', 'intent', 'amount'].forEach(function (k) { s[k] = cleanMap(s[k], function (v) { return okWord(v) ? v : null; }); });
    s.tools = cleanTools(s.tools);
    s.skins = cleanSkins(s.skins);
    s.social = cleanSocial(s.social);
    s.sim = cleanSim(s.sim);
    s.checks = isRec(s.checks) ? { start: isDayKey(s.checks.start) ? s.checks.start : null,
      done: cleanMap(s.checks.done, function (v) { return isDayKey(v) ? v : null; }) } : { start: null, done: {} };
    var en = isRec(s.energy) ? s.energy : {}, enCap = EN.max > 0 ? Math.floor(EN.max) : 5;
    var tr = isRec(s.tour) ? s.tour : {};
    s.tour = {};
    TOUR_IDS.forEach(function (k) { s.tour[k] = tr[k] === true; });
    s.energy = { n: typeof en.n === 'number' && isFinite(en.n) ? Math.max(0, Math.min(enCap, Math.floor(en.n))) : enCap,
      at: num0(en.at) <= Date.now() + 864e5 ? num0(en.at) : 0, seen: en.seen === true, shareDay: isDayKey(en.shareDay) ? en.shareDay : null };
    s.acq = isRec(s.acq) && okWord(s.acq.s) ? { s: s.acq.s, d: typeof s.acq.d === 'string' && /^[\w./-]{1,60}$/.test(s.acq.d) ? s.acq.d : null,
      day: isDayKey(s.acq.day) ? s.acq.day : null, back: s.acq.back === true } : null;
    s.pa = cleanPa(s.pa);
    // 0.76 the hour picked for the reminder
    var ra = s.remAt;
    s.remAt = isRec(ra) && typeof ra.min === 'number' && ra.min >= 0 && ra.min < 1440 ? { min: Math.round(ra.min), early: Math.min(120, Math.round(num0(ra.early))),
      pick: okWord(ra.pick) ? ra.pick : 'same', day: isDayKey(ra.day) ? ra.day : null } : null;
    // 0.79 the quiet message, and the second ask for the hour
    var qm = s.quiet;
    s.quiet = isRec(qm) && typeof qm.at === 'number' && isFinite(qm.at) ? { at: qm.at, day: isDayKey(qm.day) ? qm.day : null,
      end: okWord(qm.end) ? qm.end : undefined, tap: isDayKey(qm.tap) ? qm.tap : undefined } : null;
    s.reask = isRec(s.reask) ? { day: isDayKey(s.reask.day) ? s.reask.day : null, streak: Math.round(num0(s.reask.streak)) } : null;
    var ex = s.exp, exo = {}; // 0.90 the tests already reported
    if (isRec(ex)) Object.keys(ex).slice(0, 60).forEach(function (k) { if (typeof ex[k] === 'string' && ex[k].length < 24) exo[k] = ex[k]; });
    s.exp = exo;
    // 0.78 the answer above the offers, and the last tap on a partner's link
    var sd = s.stand, pt = s.ptap;
    s.stand = isRec(sd) && okWord(sd.a) ? { a: sd.a, fear: okWord(sd.fear) ? sd.fear : null, when: okWord(sd.when) ? sd.when : null,
      day: isDayKey(sd.day) ? sd.day : null } : null;
    s.ptap = isRec(pt) && okWord(pt.id) && num0(pt.at) > 1.7e12 && pt.at <= Date.now() + 864e5 ? { id: pt.id, place: okWord(pt.place) ? pt.place : null,
      at: pt.at, n: Math.floor(num0(pt.n)), next: num0(pt.next) > 1.7e12 ? pt.next : null, ans: okWord(pt.ans) ? pt.ans : null,
      where: okWord(pt.where) ? pt.where : null, re: pt.re === true } : null;
    var dr = s.disRem;
    s.disRem = !isRec(dr) ? null : dr.no === true ? { no: true } : /^\d{4}-(0[1-9]|1[0-2])$/.test(dr.month || '') && isDayKey(dr.due)
      ? { month: dr.month, due: dr.due, day: isDayKey(dr.day) ? dr.day : null, shown: isDayKey(dr.shown) ? dr.shown : null } : null;
    // 0.81 the plan for the grant
    var gr = s.grant;
    s.grant = isRec(gr) && (gr.a == null || okWord(gr.a)) ? { a: gr.a || null, day: isDayKey(gr.day) ? gr.day : null } : null;
    // 0.88 the calculator path
    var cp = s.cp, cpSum = function (v) { v = Math.round(num0(v)); return v > 0 && v < 1e6 ? v : 0; };
    s.cp = isRec(cp) && isDayKey(cp.day) && cpSum(cp.g) ? { day: cp.day, g: cpSum(cp.g), p: cpSum(cp.p), done: cp.done === true } : null;
  }
  // 0.50 the personal step: id = which step (config.practicalAction.id), day = the day it was shown, amount = the ₪ a day
  // the person tapped (null = skipped), goal = the goal they picked (null = none), goalDay = the day the goal was set (it
  // is checked from the next day on), checked = { day, ok } once they answered how it went, n = how many goals so far
  function cleanPa(p) {
    if (!isRec(p) || !okWord(p.id) || !isDayKey(p.day)) return null;
    var c = isRec(p.checked) && isDayKey(p.checked.day) ? { day: p.checked.day, ok: p.checked.ok === true } : null;
    // 0.67: the "0 ₪" answer (0.62) is kept as 0 (before, a reload turned it into "no answer")
    var a = p.amount === 0 ? 0 : num0(p.amount) > 0 && p.amount <= 100000 ? Math.round(p.amount) : null;
    // 0.67: the money metric's days (moneyMetric): { d: the day, k: ₪ that stayed in the pocket, ok: the goal was kept }, one per day
    var byDay = {};
    (Array.isArray(p.log) ? p.log : []).forEach(function (e) {
      if (isRec(e) && isDayKey(e.d) && !(e.k > 100000)) byDay[e.d] = { d: e.d, k: Math.round(num0(e.k)), ok: e.ok === true }; // the last answer of a day wins
    });
    var log = Object.keys(byDay).sort().map(function (d) { return byDay[d]; });
    return { id: p.id, day: p.day, amount: a, goal: okWord(p.goal) ? p.goal : null,
      goalDay: isDayKey(p.goalDay) ? p.goalDay : null, checked: c, n: Math.floor(num0(p.n)), log: log.slice(-60),
      wk: isRec(p.wk) && isDayKey(p.wk.day) ? { day: p.wk.day, x: p.wk.x === true } : null, // 0.74.1: the day the four-weeks card showed, x = closed
      lk: p.lk === true }; // 0.76: the four-weeks number was shown locked on "נתראה מחר"
  }
  // S.skins also arrives in transfer codes: an unknown color becomes forest, seen keeps known ids only
  function cleanSkins(k) {
    k = isRec(k) ? k : {};
    return {
      id: SKIN_IDS.indexOf(k.id) >= 0 ? k.id : 'forest',
      seen: Array.isArray(k.seen) ? k.seen.filter(function (x, i, a) { return x !== 'forest' && SKIN_IDS.indexOf(x) >= 0 && a.indexOf(x) === i; }) : [],
      introSeen: k.introSeen !== false
    };
  }
  // S.tools also arrives in transfer codes: every field is rebuilt from allow-lists and plain numbers (the tool screens
  // clamp the numbers to the config lists again when they read them)
  function toolNum(x, max) { return typeof x === 'number' && isFinite(x) && x >= 0 && x <= max ? x : null; }
  function cleanAmountPart(p, keys) {
    if (!isRec(p)) return null;
    var out = { src: ['grant', 'preset', 'custom'].indexOf(p.src) >= 0 ? p.src : null, amount: toolNum(p.amount, 1e6) };
    keys.forEach(function (k) { out[k] = toolNum(p[k], k === 'monthly' ? 1e5 : 100); });
    return out;
  }
  function cleanTools(t) {
    t = isRec(t) ? t : {};
    var p = isRec(t.plan) ? t.plan : null, lf = isRec(t.left) ? t.left : null;
    return {
      // 0.49 "כמה יישאר לך בשחרור?": enlistment month and year, service months (or months ahead), ₪ a day, ₪ off a day, an optional goal
      left: lf ? { ed: toolNum(lf.ed, 31), em: toolNum(lf.em, 12), ey: toolNum(lf.ey, 2100), service: toolNum(lf.service, 120), months: toolNum(lf.months, 120), daily: toolNum(lf.daily, 1e4), cut: toolNum(lf.cut, 1e4),
        goal: toolNum(lf.goal, 1e6), done: lf.done === true } : null,
      seen: Array.isArray(t.seen) ? t.seen.filter(function (x, i, a) { return TOOL_IDS.indexOf(x) >= 0 && a.indexOf(x) === i; }) : [],
      // 0.53 per tool: times opened, the first and the last day, and on how many days (tool_returned)
      use: (function (u) {
        var o = {};
        if (isRec(u)) TOOL_IDS.forEach(function (id) {
          var x = u[id];
          if (isRec(x) && isDayKey(x.first) && isDayKey(x.last)) o[id] = { n: Math.max(1, Math.floor(num0(x.n))), first: x.first, last: x.last, days: Math.max(1, Math.floor(num0(x.days))) };
        });
        return o;
      })(t.use),
      introSeen: t.introSeen !== false,
      check: isRec(t.check) && WISH_IDS.indexOf(t.check.wish) >= 0 ? { wish: t.check.wish } : null,
      growth: cleanAmountPart(t.growth, ['years', 'monthly']),
      fees: cleanAmountPart(t.fees, ['years', 'monthly', 'gap']),
      plan: p ? { g: toolNum(p.g, 1e6), expenses: toolNum(p.expenses, 1e6), buffer: toolNum(p.buffer, 100), treat: toolNum(p.treat, 1e6),
        goal: GOAL_IDS.indexOf(p.goal) >= 0 ? p.goal : null, transfer: toolNum(p.transfer, 1e6), savedAt: toolNum(p.savedAt, 1e13), done: p.done === true } : null
    };
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) return migrate(JSON.parse(raw));
    } catch (e) { /* storage blocked: progress lives only for this visit */ }
    FRESH_LOAD = true; // nothing was saved in this browser before this open
    return freshState();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
    carrySoon();
    phoneSoon();
  }
  var FRESH_LOAD = false;
  var S = load();
  applySkin(); // before the first render, so the page never flashes green

  function currentStreak() {
    if (!S.lastDay) return 0;
    var today = dayKey(), yday = dayKey(addDays(new Date(), -1));
    return (S.lastDay === today || S.lastDay === yday) ? S.streak : 0;
  }
  // a missed day breaks the streak, unless there are enough days off to cover every missed day; a long streak that
  // breaks is kept aside so it can be rescued
  var offToast = null;
  function checkStreakBreak() {
    if (!S.lastDay || !S.streak || !isDayKey(S.lastDay)) return;
    var today = dayKey(), yday = dayKey(addDays(new Date(), -1));
    if (S.lastDay === today || S.lastDay === yday) return;
    var missed = daysBetween(S.lastDay, today) - 1;
    if (missed > 0 && useDaysOff(missed)) return;
    if (S.streak >= CFG.streakRepair.minStreak) {
      S.lostStreak = { value: S.streak, lastDay: S.lastDay };
      track('streak_lost', { value: S.streak, gap_days: missed, days_off_held: S.daysOff });
    }
    S.streak = 0;
    save();
  }
  // all or nothing: only past days, only from offSince on, only from a streak of minStreak. The streak is kept, not grown.
  function useDaysOff(missed) {
    if (!DO.enabled || S.streak < DO.minStreak || S.daysOff < missed) return false;
    var first = dayKey(addDays(parseDay(S.lastDay), 1));
    if (first < S.offSince) return false;
    for (var i = 1; i <= missed; i++) S.offUsed.push(dayKey(addDays(parseDay(S.lastDay), i)));
    S.offUsed = S.offUsed.slice(-30);
    S.daysOff -= missed;
    S.lastDay = dayKey(addDays(new Date(), -1));
    offToast = { used: missed, left: S.daysOff, streak: S.streak };
    track('day_off_used', { count: missed, streak: S.streak, held_after: S.daysOff });
    save();
    return true;
  }
  function repairInfo() {
    var L = S.lostStreak;
    if (!L || !isDayKey(L.lastDay)) return null;
    var missed = daysBetween(L.lastDay, dayKey()) - 1;
    if (missed > CFG.streakRepair.withinDays) { S.lostStreak = null; save(); return null; }
    if (!doneCount()) return null;
    return { value: L.value, daysLeft: CFG.streakRepair.withinDays - missed };
  }
  function todayXp() { return Number(S.days[dayKey()]) || 0; }
  // 0.41: lessons finished today (counted on the device; the first one also sets S.lessonsDay)
  function lessonsToday() {
    var t = dayKey();
    if (S.lessonsDay !== t) { S.lessonsDay = t; S.lessonsDayN = 0; }
    S.lessonsDayN = (S.lessonsDayN || 0) + 1; save();
    return S.lessonsDayN;
  }
  function awardXp(n) {
    checkStreakBreak();
    var today = dayKey();
    S.xp += n;
    if (paintedSkin() !== activeSkin()) applySkin(true); // 0.12: a kept color comes back at its level (no skin_set)
    S.days[today] = (S.days[today] || 0) + n;
    if (S.lastDay !== today) {
      S.streak = (S.lastDay === dayKey(addDays(new Date(), -1))) ? S.streak + 1 : 1;
      S.lastDay = today;
      S.bestStreak = Math.max(S.bestStreak, S.streak);
    }
    return grantLevelDaysOff();
  }
  // every new level pays one day off for the streak (up to maxHeld); returns what was added, for the level-up sheet
  function grantLevelDaysOff() {
    var lvl = levelIndex(S.xp), gained = lvl - S.offLevel;
    if (gained <= 0) return null;
    S.offLevel = lvl;
    if (!DO.enabled) return null;
    var want = gained * DO.perLevel, before = S.daysOff;
    S.daysOff = Math.min(DO.maxHeld, before + want);
    var g = { added: S.daysOff - before, held: S.daysOff, atCap: S.daysOff - before < want };
    track('day_off_earned', { source: 'level', added: g.added, held: g.held, at_cap: g.atCap, level: lvl + 1 });
    return g;
  }

  // levels: points turn into levels ("שלב N מתוך 11"); each new level pays a day off for the streak
  // days off cover a streak only from minStreak days on: said wherever the app promises them
  function minStreakNote() { return DO.minStreak > 1 ? ' (מרצף של ' + DO.minStreak + ' ימים ומעלה)' : ''; }
  function levelIndex(xp) {
    var L = CFG.levels, i = 0;
    while (i + 1 < L.length && xp >= L[i + 1].min) i++;
    return i;
  }
  function levelInfo(xp) {
    var L = CFG.levels, i = levelIndex(xp), cur = L[i], next = L[i + 1];
    return {
      i: i, n: i + 1, total: L.length, name: cur.name || '', last: !next,
      toNext: next ? next.min - xp : 0,
      pct: next ? (xp - cur.min) / (next.min - cur.min) : 1
    };
  }
  function levelLabel(r) { return 'שלב ' + r.n + ' מתוך ' + r.total + (r.name ? ' · ' + r.name : ''); }
  // the line under a level: what the next level brings, first (tester interviews 20.10: "what do points give me?").
  // Every new level pays a day off, unless the days off are full; a level that opens a tool says which (0.10), and
  // a level that opens a color says so (0.12).
  function nextLevelLine(r) {
    if (r.last) return 'השלב האחרון. כל הכבוד';
    var nt = toolsAtLevel(r.n + 1)[0], ns = skinsAtLevel(r.n + 1)[0], pts = 'עוד ' + plural(r.toNext, 'נקודה אחת', 'נקודות');
    if (nextLevelDayOff()) return pts + ' ליום חופש לרצף' + (nt && ns ? ', ' + toolTo(nt.id) + ' ולצבע חדש' : nt ? ' ו' + toolTo(nt.id) : ns ? ' ולצבע חדש' : '');
    return pts + ' לשלב ' + (r.n + 1) + (nt ? ', שפותח את ' + toolShort(nt.id) + (ns ? ' וצבע חדש' : '') : ns ? ', שפותח צבע חדש' : '');
  }
  function nextLevelDayOff() { return DO.enabled && DO.perLevel > 0 && S.daysOff < DO.maxHeld; }

  // 0.11: the streak multiplies points: x1.5 from a 3-day streak, x2 from 7 (config streakBonus). The streak counts today,
  // so the lesson that makes it 3 days already pays x1.5. Lessons and practice only (not the rescue test, not missions).
  var SB = CFG.streakBonus || {};
  function sbTiers() { return SB.enabled ? (SB.tiers || []).filter(function (t) { return t.days > 0 && t.times > 1; }).sort(function (a, b) { return a.days - b.days; }) : []; }
  function streakTimes(days) {
    var x = 1;
    sbTiers().forEach(function (t) { if (days >= t.days && t.times > x) x = t.times; });
    return x;
  }
  // the streak a lesson or practice finished now would make (today included)
  function streakIfLearnToday() {
    var today = dayKey(), yday = dayKey(addDays(new Date(), -1));
    if (S.lastDay === today) return S.streak || 1;
    return S.lastDay === yday && S.streak ? S.streak + 1 : 1;
  }
  function nextTier(days) { return sbTiers().filter(function (t) { return t.days > days; })[0] || null; }
  function timesText(x) { return 'פי ' + x; }
  // the streak sheet's line: what the next lesson pays, or how far the multiplier is
  function streakBonusLine() {
    var d = streakIfLearnToday(), x = streakTimes(d), nt = nextTier(d), learned = S.lastDay === dayKey();
    if (x > 1) return (learned ? 'כל שיעור ותרגול היום שווים ' : 'השיעור של היום שווה ') + timesText(x) + ' נקודות.' +
      (nt ? ' מרצף של ' + nt.days + ' ימים: ' + timesText(nt.times) + '.' : '');
    if (!nt) return '';
    var wait = nt.days - d;
    return (learned ? 'עוד ' : 'השיעור של היום ועוד ') + plural(wait, 'יום אחד', 'ימים') + ' ברצף, ומשם כל שיעור שווה ' + timesText(nt.times) + ' נקודות.';
  }
  // "יום חופש אחד" / "2 ימי חופש"
  function daysOffText(n) { return n === 1 ? 'יום חופש אחד לרצף' : fmt(n) + ' ימי חופש לרצף'; }

  // ---------- Battery (0.14, config.energy) ----------
  // Like Duolingo (Jonathan, 29.10): each finished lesson uses one bar, a bar comes back every refillMinutes, and at zero
  // a new lesson waits. A started lesson can always be finished; mistakes cost nothing; practice, missions, the daily
  // check, the streak rescue and the tools never use it. New people are never stopped: the first day in the app and the
  // first freeLessons lessons are free. S.energy = { n: bars at the time `at`, at: when the refill clock started (ms) }.
  function enOn() { return !!(EN.enabled && EN.max > 0 && EN.refillMinutes > 0); }
  function enMax() { return Math.max(1, Math.floor(EN.max || 5)); }
  function enRefillMs() { return Math.max(1, EN.refillMinutes || 180) * 60000; }
  // free for now: the first day in the app, or before the first freeLessons lessons are done
  function enFree() {
    if (!enOn() || S.team) return true; // 0.37.1: a team device never waits for the battery
    return (EN.freeFirstDay && S.firstDay === dayKey()) || doneCount() < (EN.freeLessons || 0);
  }
  // the bars now, and the stored state moved up to now (keeps the time already charged toward the next bar)
  function enSync(now) {
    now = now || Date.now();
    var e = S.energy, max = enMax(), R = enRefillMs();
    if (e.n >= max) { e.n = max; e.at = now; return max; }
    if (!(e.at > 0) || e.at > now) e.at = now; // a clock moved back starts the bar again, never a free refill
    var k = Math.floor((now - e.at) / R);
    if (k > 0) { e.n = Math.min(max, e.n + k); e.at = e.n >= max ? now : e.at + k * R; }
    return e.n;
  }
  function enNow() { return enOn() ? enSync() : enMax(); }
  // ms until the next bar (0 when full)
  function enNextMs() {
    if (!enOn() || enSync() >= enMax()) return 0;
    return Math.max(0, enRefillMs() - (Date.now() - S.energy.at));
  }
  function enFullMs() {
    var n = enNow(), max = enMax();
    return n >= max ? 0 : enNextMs() + (max - n - 1) * enRefillMs();
  }
  // a new lesson can start now (resuming a started lesson never asks)
  function enCanStart() { return enFree() || enNow() > 0; }
  // 0.36 (Jonathan 17.11: "שאם הוא ישלח לחבר הוא יקבל עוד בטרייה"): sending the link to a friend fills the battery at once,
  // once a day. Offered only when it helps (not free, not full) and not used today.
  function enShareReady() { return enOn() && !!EN.shareRefill && !enFree() && enNow() < enMax() && S.energy.shareDay !== dayKey(); }
  // called with the invite reward (share sheet finished or WhatsApp opened); true when the battery was filled
  function enShareRefill(method) {
    if (!enShareReady()) return false;
    var before = enNow();
    S.energy.n = enMax(); S.energy.at = Date.now(); S.energy.shareDay = dayKey();
    save();
    track('energy_refill', { source: 'share', method: method, before: before });
    return true;
  }
  // 0.39 (Jonathan 21.11: "אי אפשר להוסיף כסף כדי לקנות עוד סוללה, או אפילו לצפות בפרסומת... תשפר בכל מה שאתה יכול"):
  // with nothing to buy, an empty battery was a dead end once the daily share was used. Now a finished practice gives a
  // bar back (config.energy.practiceRefill bars, 0 = off), like practising for hearts in Duolingo: the way out is more
  // learning. Only a real practice counts (enPracticeMin questions), never while lessons are free or the battery is full.
  function enPracticeOn() { return enOn() && EN.practiceRefill > 0; }
  function enPracticeMin() { return Math.min(5, CFG.practiceSize || 5); }
  // worth offering now: the battery counts, is not full, and there is something to practise
  function enPracticeReady() { return enPracticeOn() && !enFree() && enNow() < enMax() && doneCount() > 0; }
  // called when a practice ends; returns the bars given (0 = none)
  function enPracticeRefill(steps) {
    if (!enPracticeOn() || enFree() || !(steps >= enPracticeMin())) return 0;
    var n = enSync(), max = enMax();
    if (n >= max) return 0;
    var add = Math.max(1, Math.min(max - n, Math.floor(EN.practiceRefill)));
    S.energy.n = n + add;
    if (S.energy.n >= max) S.energy.at = Date.now(); // otherwise the time already charged toward the next bar is kept
    track('energy_refill', { source: 'practice', before: n, added: add });
    return add;
  }
  // the battery's main button while it is empty or low: send to a friend, get a full battery
  function enShareBtn(from) {
    if (!enShareReady()) return '';
    return '<button class="btn gold" data-act="invite" data-from="' + from + '">' + ICON.share + 'לשלוח לחבר ולקבל סוללה מלאה</button>';
  }
  // the lesson just finished uses a bar; returns what happened, for the done screen and the data
  function enSpend() {
    if (!enOn()) return null;
    if (enFree()) return { free: true, left: enMax() };
    var n = enSync(), max = enMax();
    if (n >= max) S.energy.at = Date.now();
    S.energy.n = Math.max(0, n - 1);
    return { free: false, left: S.energy.n };
  }
  // "2:41:07" / "41:07", always left to right
  function enClock(ms) {
    var s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + ('0' + m).slice(-2) : m) + ':' + ('0' + x).slice(-2);
  }
  // "שעתיים ו-41 דקות" style words, for sentences
  function enWords(ms) {
    var min = Math.max(1, Math.ceil(ms / 60000)), h = Math.floor(min / 60), m = min % 60;
    var hw = h === 0 ? '' : h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : h + ' שעות';
    var mw = m === 0 ? '' : m === 1 ? 'דקה' : m + ' דקות';
    return hw && mw ? hw + ' ו-' + mw : hw || mw;
  }
  // a live countdown: the ticker below rewrites it every second. kind 'next' = the next bar, 'full' = a full battery
  function enTimer(kind) {
    var ms = kind === 'full' ? enFullMs() : enNextMs();
    return '<bdi dir="ltr" class="etimer" data-etimer="' + kind + '">' + enClock(ms) + '</bdi>';
  }
  function enLevel(n) { return n <= 0 ? 'empty' : n === 1 ? 'low' : 'ok'; }
  // a standing battery (fills from the bottom, so it reads the same in Hebrew and English)
  function batteryIcon(n, max, inf) {
    var segs = '', h = 15 / max;
    for (var i = 0; i < max; i++) {
      var y = 21 - (i + 1) * h;
      if (inf || i < n) segs += '<rect x="7.4" y="' + (y + 0.6).toFixed(2) + '" width="9.2" height="' + Math.max(0.8, h - 1.2).toFixed(2) + '" rx=".8" fill="currentColor"/>';
    }
    return '<svg class="batt" viewBox="0 0 24 24" aria-hidden="true"><rect x="9.5" y="1.6" width="5" height="2.4" rx=".9" fill="currentColor" opacity=".7"/>' +
      '<rect x="5.6" y="4.2" width="12.8" height="18.6" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.9" opacity="' + (n > 0 || inf ? '.6' : '.95') + '"/>' + segs + '</svg>';
  }
  // 0.39: while lessons are free (the first day, the first freeLessons lessons) the battery says nothing: no ∞ in the
  // top bar and no chip on the lesson card, so a new person sees one thing less. It shows up when it starts to count,
  // with the one-time "חדש" note on the done screen. A team device keeps its ∞ (config.energy.hideWhileFree).
  function enHidden() { return !!EN.hideWhileFree && !S.team && enFree(); }
  // the top bar's battery
  function energyStat() {
    if (!enOn() || enHidden()) return '';
    var free = enFree(), n = enNow(), max = enMax();
    var label = free ? 'סוללה: בלי הגבלה כרגע' : 'סוללה: ' + n + ' מתוך ' + max;
    return '<button class="stat energy ' + (free ? 'free' : enLevel(n)) + '" data-act="explain" data-what="energy" aria-label="' + label + '">' +
      batteryIcon(n, max, free) + '<span data-enum>' + (free ? '∞' : n) + '</span></button>';
  }
  // what to do while the battery is empty: practice is free (and the daily check, if one is waiting)
  function enMeanwhile(from) {
    var b = enShareBtn(from);
    if (doneCount()) b += '<button class="btn ' + (b ? 'ghost' : 'gold') + '" data-act="practice" data-from="' + from + '">' + ICON.dumbbell + (enPracticeReady() ? 'לתרגל ולקבל פס' : 'לתרגל בינתיים (בלי סוללה)') + '</button>';
    var t = checkToday();
    if (t && t.state === 'open') b += '<button class="btn ghost" data-act="dcheck" data-id="' + esc(t.check.id) + '" data-from="' + from + '">' + ICON.shieldCheck + 'הבדיקה של היום (' + checkMins(t.check) + ')</button>';
    return b;
  }
  function energyEmptySheet(from, lessonId) {
    track('energy_empty', { from: from || null, lesson_id: lessonId || null, next_in_min: Math.ceil(enNextMs() / 60000), lessons_done: doneCount(), share_ready: enShareReady() });
    openSheet('<div class="energy-hero empty">' + batteryIcon(0, enMax()) + '</div>' +
      '<h3>הסוללה ריקה</h3>' +
      '<p class="lead">עבדת יפה. ככה בונים הרגל: קצת כל יום, והידע נשאר בראש יותר מאשר בחרישה של ערב אחד.</p>' +
      '<div class="card tight energy-next"><span>' + ICON.clock + 'פס חדש בעוד</span>' + enTimer('next') + '</div>' +
      '<p class="fine center">' + (enPracticeReady() ? 'לא רוצה לחכות? תרגול של ' + CFG.practiceSize + ' שאלות מחזיר פס עכשיו.' : 'סוללה מלאה בעוד ' + enWords(enFullMs()) + '. שיעור שכבר התחלת תמיד אפשר לסיים.') + '</p>' +
      enMeanwhile('energy_empty') +
      '<button class="btn text" data-act="close-sheet">סגירה</button>', 'energy-sheet');
  }
  function energyExplain() {
    var free = enFree(), n = enNow(), max = enMax(), hrs = enWords(enRefillMs());
    var top = free
      ? '<h3>סוללה: בלי הגבלה כרגע</h3><p class="lead">' + (EN.freeFirstDay && S.firstDay === dayKey()
          ? 'היום הראשון שלך כאן, אז אין הגבלה. מחר ' : 'עד שיעור ' + (EN.freeLessons + 1) + ' אין הגבלה. משם ') +
        'יש סוללה של ' + max + ' שיעורים, ופס חוזר כל ' + hrs + '.</p>'
      : '<h3>סוללה: ' + n + ' מתוך ' + max + '</h3>' +
        (n < max ? '<div class="card tight energy-next"><span>' + ICON.clock + 'פס חדש בעוד</span>' + enTimer('next') + '</div>' +
          '<p class="fine center">סוללה מלאה בעוד ' + enWords(enFullMs()) + '.</p>' : '<p class="lead">הסוללה מלאה. יאללה לשיעור.</p>');
    // 0.39: with an empty battery the ways out come first (they were under the rules, below the fold)
    var empty = !free && n === 0, acts = empty ? enMeanwhile('energy_sheet') : enShareBtn('energy_sheet');
    openSheet('<div class="energy-hero ' + (free ? 'free' : enLevel(n)) + '">' + batteryIcon(n, max, free) + '</div>' + top +
      (empty ? acts : '') +
      '<ul class="rules">' +
        '<li><span>כל שיעור שמסיימים, חדש או חוזר</span><b>פס אחד</b></li>' +
        '<li><span>פס חוזר לבד</span><b>כל ' + hrs + '</b></li>' +
        (enPracticeOn() ? '<li><span>מסיימים תרגול מהיר</span><b>פס אחד חוזר</b></li>' : '') +
        '<li><span>טעויות, תיקון טעויות' + (MISSIONS_ON ? ', משימות' : '') + ' וכלים</span><b>חינם</b></li>' +
        (EN.shareRefill ? '<li><span>שולחים את ' + esc(CFG.appName) + ' לחבר</span><b>סוללה מלאה, פעם ביום</b></li>' : '') +
        (SOC.perFriend && SOC.perFriend.battery && socOn() ? '<li><span>חבר שמסיים שיעור ראשון מהקישור שלך</span><b>סוללה מלאה</b></li>' : '') +
      '</ul>' +
      '<p class="fine">למה סוללה? כי כסף לומדים כמו כושר: קצת כל יום עדיף על הכל ביום אחד. שיעור שכבר התחלת תמיד אפשר לסיים.</p>' +
      (empty ? '' : acts) +
      '<button class="btn' + (acts ? ' text' : '') + '" data-act="close-sheet">הבנתי</button>', 'energy-sheet');
  }
  // the home card while the battery is empty (only when a new lesson is waiting, never over a lesson to resume)
  // 0.50: the battery stopped this person from starting a lesson. The battery check of 2.12 found that energy_empty (the
  // sheet below) had never been sent: with an empty battery the start button is replaced by a timer, so the sheet is
  // almost never reached. This event is sent where the wall is really met: the lesson card that opens with a timer
  // instead of "התחל שיעור" (place 'preview'), and any other way a start is refused. The home card has its own event,
  // energy_empty_seen, and the lesson that used the last bar sends energy_depleted.
  function enBlocked(l, place) {
    track('lesson_blocked_by_energy', { lesson_id: l ? l.id : null, lesson_order: l ? LESSONS.indexOf(l) + 1 : null, place: place, next_in_min: Math.ceil(enNextMs() / 60000),
      lessons_today: S.lessonsDay === dayKey() ? S.lessonsDayN || 0 : 0, lessons_done: doneCount(), share_ready: enShareReady(), practice_ready: enPracticeReady() });
  }
  var enWallDay = null;
  function energyHomeCard() {
    if (!enOn() || enCanStart() || !currentLesson() && !doneCount()) return '';
    // 0.50: the empty-battery card was on the home screen (once a day): people it stops without a tap on a lesson
    if (enWallDay !== dayKey()) { enWallDay = dayKey(); track('energy_empty_seen', { place: 'home', next_in_min: Math.ceil(enNextMs() / 60000), has_next_lesson: !!currentLesson(), share_ready: enShareReady(), practice_ready: enPracticeReady() }); }
    return '<div class="card energy-card"><div class="rc-head"><span class="rc-ic">' + batteryIcon(0, enMax()) + '</span><div>' +
      '<b>הסוללה ריקה</b><span>' + (enShareReady() ? 'שליחה לחבר ממלאת אותה עכשיו' + (enPracticeReady() ? ', ותרגול קצר מחזיר פס' : '') + '. או מחכים: השיעור הבא בעוד ' + enTimer('next') + '.'
        : enPracticeReady() ? 'תרגול קצר מחזיר פס עכשיו. או מחכים: השיעור הבא בעוד ' + enTimer('next') + '.'
        : 'השיעור הבא בעוד ' + enTimer('next') + '. תרגול לא צורך סוללה.') + '</span></div></div>' + enShareBtn('energy_home') +
      (doneCount() ? '<div class="row"><button class="btn ' + (enShareReady() ? 'ghost' : 'gold') + '" data-act="practice" data-from="energy_home">' + (enPracticeReady() ? 'לתרגל ולקבל פס' : 'לתרגל בינתיים') + '</button>' +
        '<button class="btn text" data-act="explain" data-what="energy">איך זה עובד</button></div>' : '') + '</div>';
  }
  // the done screen's battery line, and a one-time "new" note the first time the battery counts
  function energyDoneCard(s) {
    if (!s.energy) return '';
    var free = enFree(), n = enNow(), max = enMax();
    // the first lesson the battery counts (or the one after which it starts) shows a one-time "new" note
    if (s.enIntro == null) {
      s.enIntro = !S.energy.seen && !free;
      if (s.enIntro) { S.energy.seen = true; save(); }
    }
    if (free) {
      return ''; // 0.19: nothing to say while lessons are free (the top bar shows ∞)
      return '<div class="card tight energy-done free"><span class="ed-ic">' + batteryIcon(max, max, true) + '</span><span><b>בלי הגבלה ' + (EN.freeFirstDay && S.firstDay === dayKey() ? 'היום' : 'בינתיים') + '</b>' +
        '<span>בהמשך יש סוללה של ' + max + ' שיעורים, ופס חוזר לבד כל ' + enWords(enRefillMs()) + '.</span></span></div>';
    }
    if (!s.enIntro && n > 1) return ''; // 0.19: the top bar shows the bars; the card only when they run low
    return '<div class="card tight energy-done ' + enLevel(n) + '"><span class="ed-ic">' + batteryIcon(n, max) + '</span><span>' +
      (s.enIntro ? '<b><i class="chip-new">חדש</i>סוללה: ' + n + ' מתוך ' + max + '</b><span>מעכשיו כל שיעור צורך פס אחד. פס חוזר לבד כל ' + enWords(enRefillMs()) + (enPracticeOn() ? ', או מיד אחרי תרגול' : '') + '. טעויות חינם.</span>'
        : n === 0 ? '<b>הסוללה התרוקנה</b><span>' + (enPracticeReady() ? 'תרגול קצר מחזיר פס עכשיו. פס חוזר גם לבד בעוד ' + enTimer('next') + '.' : 'פס חדש בעוד ' + enTimer('next') + '. בינתיים אפשר לתרגל בלי סוללה.') + '</span>'
        : '<b>סוללה: ' + n + ' מתוך ' + max + '</b><span>' + (n < max ? 'פס חדש בעוד ' + enTimer('next') + '.' : 'מלאה.') + '</span>') +
      '</span></div>' + (n <= 1 ? enShareBtn('energy_done') : '') +
      (n === 0 && enPracticeReady() ? '<button class="btn ghost" data-act="practice" data-from="energy_done">' + ICON.dumbbell + 'לתרגל ולקבל פס</button>' : '');
  }
  // 0.39: the done screen of a practice that gave a bar back
  function energyGainCard(s) {
    if (!s.enGain) return '';
    var n = enNow(), max = enMax();
    return '<div class="card tight energy-done ok gain"><span class="ed-ic">' + batteryIcon(n, max) + '</span><span>' +
      '<b><i class="chip-new" dir="ltr">+' + s.enGain + '</i>התרגול החזיר לך פס</b><span>סוללה: ' + n + ' מתוך ' + max + '.' + (s.enBefore === 0 ? ' השיעור הבא פתוח.' : '') + '</span></span></div>';
  }
  // one ticker for every countdown on screen; when a bar comes back, the screen redraws (never inside a lesson)
  var enLast = null;
  function enTick() {
    if (!enOn() || document.hidden) return;
    var timers = document.querySelectorAll('[data-etimer]');
    for (var i = 0; i < timers.length; i++) {
      var k = timers[i].getAttribute('data-etimer');
      timers[i].textContent = enClock(k === 'full' ? enFullMs() : enNextMs());
    }
    var n = enFree() ? -1 : enNow();
    if (enLast !== null && n !== enLast) {
      if (n > enLast) save();
      var sh = document.querySelector('#sheet .energy-sheet');
      if (sh && enLast === 0 && n > 0) closeSheet();
      if (view !== 'lesson' && view !== 'done' && !sheetOpen && inApp()) render();
    }
    enLast = n;
  }

  // ---------- 0.60: three more A/B tests (config.returnLandTest, valueFirstTest, lessonShortTest) ----------
  // Jonathan, 10.12 ("תוסיף את מה שאמרת, 1, 2 ו-3. כמו שאמרת"). Each test splits people 50/50 by their anonymous id and a
  // salt of its own, so the groups of one test say nothing about another's (and nothing about the reminder-ask test).
  // abArm(name) = the test's B arm name, 'base', or null when this device is not in the test (the test is off, or it
  // takes only devices whose first day is on or after its "from" day). null behaves like 'base' and is not counted.
  // Every event carries ret / val / short for the tests this device is in. ?ret=focus|base, ?val=value|base and
  // ?short=short|base pin a device (for checking); team devices see the B arm unless pinned.
  var AB = { ret: { cfg: 'returnLandTest', b: 'focus', salt: 'ret1' }, val: { cfg: 'valueFirstTest', b: 'value', salt: 'val1' },
    short: { cfg: 'lessonShortTest', b: 'short', salt: 'short1' },
    // 0.67: the returners' screens (focusDone, moneyMetric, echo) as an A/B test, config.returnBackTest, ?back=new|base
    back: { cfg: 'returnBackTest', b: 'new', salt: 'back1' },
    // 0.68.1: the reminder wording test (config.reminderCopyTest): 'new' = the 0.68 lines, 'base' = the lines before them
    copy: { cfg: 'reminderCopyTest', b: 'new', salt: 'copy1' },
    // 0.89: the offer card after a lesson only from a number of active days (config.teaserDaysTest), ?tease=late|base
    tease: { cfg: 'teaserDaysTest', b: 'late', salt: 'tease1' },
    // 0.70: lessons with almost no reading (config.lessonFlow2), ?flow=new|base
    flow: { cfg: 'lessonFlow2', b: 'new', salt: 'flow1' },
    // 0.87: one ready offer for tomorrow's reminder instead of three hours (config.oneOfferTest), ?ask1=one|base
    ask1: { cfg: 'oneOfferTest', b: 'one', salt: 'ask1' },
    // 0.88: the calculator path (config.calcPathTest), ?calc=path|base
    calc: { cfg: 'calcPathTest', b: 'path', salt: 'calc1' } };
  // 0.90: the tests that keep the split their people already have (see abArm). A new test is NOT added here.
  var AB_OLD = { ret: 1, val: 1, back: 1, copy: 1, tease: 1, flow: 1, ask1: 1, calc: 1 };
  var abCache = {};
  function abArm(name) {
    if (abCache.hasOwnProperty(name)) return abCache[name];
    var t = AB[name], c = CFG[t.cfg] || {}, pin = null;
    try {
      var m = new RegExp('[?&]' + name + '=(' + t.b + '|base)\\b').exec(location.search || '');
      if (m) localStorage.setItem('dribit-ab-' + name, m[1]);
      pin = localStorage.getItem('dribit-ab-' + name);
    } catch (e) { /* private mode */ }
    if (pin === t.b || pin === 'base') return (abCache[name] = pin);
    if (!c.enabled) return (abCache[name] = null);
    if (c.from && !(isDayKey(S.firstDay) && S.firstDay >= c.from)) return (abCache[name] = null);
    if (S.team) return t.b; // not cached: the team mark can be switched off
    if (!S.uid) return null;
    var k = String(S.uid) + ':' + (c.key || t.salt), h = 2166136261;
    for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    // 0.90: every test added from now on gets one more mixing step, so that two tests with look-alike keys are split
    // independently (back1 and copy1 were not: the same people fell together 56% of the time instead of 50%). The tests
    // in AB_OLD keep the split their people already have.
    if (!AB_OLD.hasOwnProperty(name)) { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h = (h ^ (h >>> 16)) >>> 0; }
    return (abCache[name] = (h % 1000) / 1000 < (c.share != null ? +c.share : 0.5) ? t.b : 'base');
  }
  // ---------- 0.90: one pair of events for every test (Jonathan, 1.1.2027: "את שני הדברים ותבנה עכשיו") ----------
  // Until now every report built its own "who was in the test". Two events, the same for every test:
  //   exp_assigned  once per device and test: this device was drawn into a group (sent at the first open after the draw)
  //   exp_exposed   once per device and test: the person reached the screen the test changes (abSeen(name) is called there,
  //                 for BOTH groups, at the same place)
  // Both carry exp (the test's name in AB), exp_key (config key: a new key is a new draw), arm and day_n. Only real tests
  // are reported (a share between 0 and 1); team devices and devices pinned by a link are not.
  function abReport(kind, name) {
    try {
      var t = AB[name], c = (t && CFG[t.cfg]) || {}, sh = c.share != null ? +c.share : 0.5, key = String(c.key || (t && t.salt) || ''), pin = null;
      if (!t || !c.enabled || !(sh > 0 && sh < 1) || S.team || !S.uid || !key) return;
      try { pin = localStorage.getItem('dribit-ab-' + name); } catch (e) { /* private mode */ }
      if (pin) return;
      var arm = abArm(name), mark = (kind === 'exp_exposed' ? 'x:' : 'a:') + name;
      if (!arm) return;
      if (!isRec(S.exp)) S.exp = {};
      if (S.exp[mark] === key) return;
      S.exp[mark] = key; save();
      track(kind, { exp: name, exp_key: key, arm: arm, share: sh, day_n: isDayKey(S.firstDay) ? daysBetween(S.firstDay, dayKey()) : null });
    } catch (e) { /* a report never stops the screen */ }
  }
  function abSeen(name) { abReport('exp_assigned', name); abReport('exp_exposed', name); }
  function abAssigned() { Object.keys(AB).forEach(function (n) { abReport('exp_assigned', n); }); }

  // ---------- 0.70: lessons with almost no reading (config.lessonFlow2) ----------
  // Jonathan, 19.12 ("אין להם כוח לקרוא... תעבוד עכשיו בלילה לשנות את כל השיעורים"). In this flow a question marked "pre"
  // comes BEFORE its card. A right answer earns its points and one line of why, and the card is skipped. A wrong one gets
  // a soft answer (gold, not a mistake), then the card, and the question comes back once at the end (two such at most).
  // After two soft misses in a row the next card comes before its question. Cards show their short text ("mini"); the full
  // text opens under "עוד הסבר". Questions and screens marked f2 exist only here, those marked f1 only in the old flow.
  // F2 is decided when the content is indexed. Day 0 keeps the old flow unless config.lessonFlow2.day0 (the start of the
  // path is frozen until 11.1, plan 3.1); a device pinned with ?flow=new always gets the new one (for checking).
  var F2C = CFG.lessonFlow2 || {}, F2 = false;
  function flow2Now() {
    if (abArm('flow') !== 'new') return false;
    var pin = null;
    try { pin = localStorage.getItem('dribit-ab-flow'); } catch (e) { /* private mode */ }
    if (pin === 'new' || F2C.day0) return true;
    return isDayKey(S.firstDay) && S.firstDay !== dayKey() &&
      Object.keys(S.lessons || {}).some(function (k) { return S.lessons[k] && S.lessons[k].done; });
  }
  // config.lessonFlow2.lessons: only these lessons get the new flow (null or missing = every lesson). The mark f2on is set
  // on a lesson, its screens and its questions when the content is indexed; everything below asks the mark, never F2.
  function f2Lesson(l) { return F2 && (!Array.isArray(F2C.lessons) || F2C.lessons.indexOf(l.id) >= 0); }
  function f2Has(x) { return x.f2on ? !x.f1 : !x.f2; }

  // ---------- Content ----------
  var DATA = null, UNITS = [], LESSONS = [], BY_ID = {}, QUESTIONS = {}, SOURCES = Object.create(null);
  // official pages behind fact questions (lessons.json "sources", a question's "src"): https only, on these sites only
  var SOURCE_HOST = /^https:\/\/([a-z0-9-]+\.)*(kolzchut\.org\.il|gov\.il|boi\.org\.il|tase\.co\.il)\//i;
  function cleanSources(raw) {
    var out = Object.create(null);
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (k) {
      var x = raw[k];
      if (k !== '__proto__' && x && typeof x.url === 'string' && SOURCE_HOST.test(x.url) && typeof x.site === 'string' && typeof x.title === 'string') out[k] = x;
    });
    return out;
  }
  function srcOf(q) { return q && typeof q.src === 'string' && Object.prototype.hasOwnProperty.call(SOURCES, q.src) ? SOURCES[q.src] : null; }
  // audience: which statuses see a lesson, screen or question (missing = everyone)
  function visible(x) { return !x.audience || !S.status || x.audience.indexOf(S.status) >= 0; }
  // the calculator screen exists only while the calculator is switched on in config
  function screenShown(s) { return visible(s) && (s.type !== 'calculator' || calcEnabled()); }
  // the units in path order: the start unit (by status) first, then the file order; an unknown id changes nothing
  function orderedUnits(startId) {
    var units = DATA.units.slice();
    if (startId != null) {
      for (var i = 1; i < units.length; i++) if (String(units[i].id) === String(startId)) { units.unshift(units.splice(i, 1)[0]); break; }
    }
    // 0.13: a unit marked pinFirst opens the path for everyone, before the start unit ("איפה הכסף בורח", 25.10)
    var pinned = units.filter(function (u) { return u.pinFirst === true; });
    return pinned.concat(units.filter(function (u) { return u.pinFirst !== true; }));
  }
  // the first lesson a status would get, with its length, without touching the live index (the welcome screen)
  function firstLessonFor(status) {
    var aud = function (x) { return !x.audience || x.audience.indexOf(status) >= 0; };
    var units = orderedUnits(CFG.startUnit && CFG.startUnit[status] != null ? CFG.startUnit[status] : null);
    for (var i = 0; i < units.length; i++) {
      var ls = units[i].lessons.filter(aud).filter(function (x) { return !x.side; });
      if (!ls.length) continue;
      var l = ls[0];
      var scr = l.screens.filter(function (s) { return aud(s) && f2Has(s) && (s.type !== 'calculator' || calcEnabled()); });
      return { lesson: l, minutes: Math.max(3, Math.round((scr.length * 45 + l.questions.filter(aud).filter(f2Has).length * 30) / 60)) };
    }
    return null;
  }
  // ---------- 0.64: the review bank (data/review.json) ----------
  // A friend of Jonathan's who did every review round (18.12): "השאלות חוזרות על עצמן וקצת קלות מדי". A review used to be
  // the lesson's own questions again, word for word, picked with no memory of the round before. Now:
  // - questions: lesson id -> questions that come back ONLY in review rounds (practice, the review question that closes
  //   a lesson, the streak rescue, a skip test), never inside the lesson: the same idea in a new story with new numbers,
  //   one step harder. They earn review points and count as mistakes like any other question.
  // - skip: lesson questions that are too easy to come back (they stay in their lesson).
  // - topics: questions that ask about the same idea ("קודם קרן חירום" was asked in nine lessons): one per round.
  // The file is optional: without it (or with a broken one) reviews work as before, from the lessons' questions.
  var RB = { questions: Object.create(null), skip: Object.create(null), topic: Object.create(null) };
  function reviewInit(raw) {
    RB = { questions: Object.create(null), skip: Object.create(null), topic: Object.create(null) };
    if (!isRec(raw)) return;
    (Array.isArray(raw.skip) ? raw.skip : []).forEach(function (id) { if (typeof id === 'string') RB.skip[id] = true; });
    if (isRec(raw.topics)) Object.keys(raw.topics).forEach(function (t) {
      (Array.isArray(raw.topics[t]) ? raw.topics[t] : []).forEach(function (id) { if (typeof id === 'string') RB.topic[id] = t; });
    });
    if (isRec(raw.questions)) Object.keys(raw.questions).forEach(function (lid) {
      RB.questions[lid] = (Array.isArray(raw.questions[lid]) ? raw.questions[lid] : []).filter(function (q) {
        return isRec(q) && typeof q.id === 'string' && typeof q.prompt === 'string' && (q.type === 'multipleChoice' || q.type === 'trueFalse') &&
          Array.isArray(q.options) && q.options.length >= 2 && q.options.every(function (o) { return typeof o === 'string'; }) &&
          q.correctIndex === Math.floor(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length &&
          (!q.audience || Array.isArray(q.audience)) && (!q.feedback || Array.isArray(q.feedback));
      });
    });
  }
  // what can come back from a lesson: its own questions (not a match, a guess or a too-easy one) and its bank questions
  function reviewPool(l) { return l.vQuestions.filter(reviewable).filter(function (q) { return !RB.skip[q.id]; }).concat(l.rQuestions || []); }
  // Picks n questions for a review round. First the open mistakes (in a round of several, at most `mistakes` of them,
  // so a round is never only the same mistakes again: "תיקון טעויות" is the place for all of them), then bank questions
  // that never came back, then lesson questions that never came back, then whatever came back longest ago. What came
  // back in the last two rounds waits for the end of the line. In one round: one question per topic (and not a topic of
  // the round before), at most `perLesson`
  // from one lesson and at most `tf` true/false ones (a coin toss). When the pool is too small the limits are dropped.
  function pickReview(pool, n, opt) {
    opt = opt || {};
    var A = S.asked || (S.asked = {}), N = S.askedN || 0;
    var fresh = function (q) { return A[q.id] > 0 && N - A[q.id] < 2; };
    var rank = function (q) { return fresh(q) ? 9 : S.mistakes[q.id] > 0 ? 0 : !A[q.id] ? (q.bank ? 1 : 2) : 3; };
    var list = shuffle(pool.slice()).sort(function (a, b) {
      var ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) return (S.mistakes[b.id] || 0) - (S.mistakes[a.id] || 0);
      return (A[a.id] || 0) - (A[b.id] || 0);
    });
    var lessons = {}; pool.forEach(function (q) { lessons[q.lessonId] = 1; });
    var perLesson = Math.max(1, Math.ceil(n / Math.max(1, Object.keys(lessons).length)));
    var maxMistakes = opt.mistakes != null ? opt.mistakes : n, maxTf = opt.tf != null ? opt.tf : n;
    var out = [], byLesson = {}, topics = {}, prev = {}, tf = 0, mis = 0;
    // a topic that was in the last round sits this one out (an open mistake still comes back)
    if (N) Object.keys(A).forEach(function (id) { if (A[id] === N && RB.topic[id]) prev[RB.topic[id]] = 1; });
    list.forEach(function (q) {
      if (out.length >= n) return;
      var t = RB.topic[q.id], isTf = q.type === 'trueFalse', open = S.mistakes[q.id] > 0 && !fresh(q);
      if ((t && (topics[t] || (prev[t] && !open))) || (byLesson[q.lessonId] || 0) >= perLesson || (isTf && tf >= maxTf) || (open && mis >= maxMistakes)) return;
      out.push(q); byLesson[q.lessonId] = (byLesson[q.lessonId] || 0) + 1;
      if (t) topics[t] = 1; if (isTf) tf++; if (open) mis++;
    });
    list.forEach(function (q) { if (out.length < n && out.indexOf(q) < 0) out.push(q); });
    return out;
  }
  // the questions of a round that was really started: remembered, so the next round brings others
  function reviewAsked(qs) {
    if (!qs.length) return;
    var A = S.asked || (S.asked = {});
    S.askedN = (S.askedN || 0) + 1;
    qs.forEach(function (q) { A[q.id] = S.askedN; });
    save();
  }
  function indexContent() {
    UNITS = []; LESSONS = []; BY_ID = {}; QUESTIONS = {}; SOURCES = cleanSources(DATA.sources);
    try { F2 = flow2Now(); } catch (e) { F2 = false; }
    glossInit(DATA.glossary);
    reviewInit(DATA.review);
    orderedUnits(S.startUnit).forEach(function (u) {
      u.lessons.forEach(function (l) {
        l.unit = u;
        if (!l.mission) l.mission = { title: l.action, why: '', minutes: 10, steps: [], done: '' };
        l.f2on = f2Lesson(l);
        l.screens.forEach(function (sc) { sc.f2on = l.f2on; });
        l.questions.forEach(function (q) {
          q.lessonId = l.id; q.f2on = l.f2on; QUESTIONS[q.id] = q;
          // 0.71: the short answers and replies of the new flow (same order, so correctIndex and option_index keep their meaning)
          if (q.f2on && isRec(q.mini) && Array.isArray(q.options)) ['options', 'feedback'].forEach(function (k) {
            if (Array.isArray(q.mini[k]) && q.mini[k].length === q.options.length) q[k] = q.mini[k];
          });
        });
        BY_ID[l.id] = l;
      });
      var vis = u.lessons.filter(visible).filter(function (l) { return !l.side; });
      if (!vis.length) return;
      u.vis = vis;
      u.n = UNITS.length + 1;
      UNITS.push(u);
      vis.forEach(function (l, i) { l.n = i + 1; addLesson(l); });
    });
    // 0.81: a side lesson ("side": true in lessons.json) is not a circle on the path and never "the next lesson". It opens
    // only from the place that offers it (2.4: the grant calculator, "להשקיע"). It comes last here, so nothing on the path
    // moves; its points, its review questions and "done" work like in any other lesson.
    UNITS.forEach(function (u) { u.lessons.filter(visible).forEach(function (l) { if (l.side) { l.n = 0; addLesson(l); } }); });
    function addLesson(l) {
        l.order = LESSONS.length;
        l.vScreens = l.screens.filter(screenShown).filter(f2Has);
        // 0.80: before the status question a card written once per status (2.1 "now": in service / discharged) showed twice.
        // The first one stays: someone with no status counts as a soldier, like in the tools (toolShows).
        if (!S.status) l.vScreens = l.vScreens.filter(function (sc, i, all) { return !sc.id || !all.slice(0, i).some(function (x) { return x.id === sc.id; }); });
        l.vQuestions = l.questions.filter(visible).filter(f2Has);
        // 0.60 (E22): the short first lesson. The dropped cards and their questions are gone everywhere for this person
        // (the lesson, its points and minutes, practice, reviews), so nothing is ever asked that they were not shown.
        var SH = CFG.lessonShortTest || {};
        if (SH.lesson === l.id && abArm('short') === 'short') {
          l.vScreens = l.vScreens.filter(function (sc) { return (SH.dropScreens || []).indexOf(sc.id) < 0; });
          l.vQuestions = l.vQuestions.filter(function (q) { return (SH.dropQuestions || []).indexOf(q.id) < 0; });
        }
        // 0.64: this lesson's bank questions. One whose card this person does not see (audience, the short lesson) is left out.
        var cards = {}; l.vScreens.forEach(function (sc) { if (sc.id) cards[sc.id] = 1; });
        l.rQuestions = (RB.questions[l.id] || []).filter(function (q) { return !QUESTIONS[q.id] && visible(q) && (!q.at || cards[q.at]); });
        l.rQuestions.forEach(function (q) { q.lessonId = l.id; q.bank = true; });
        LESSONS.push(l);
        l.cpMine = false; // 0.88: lesson 1 the day after the calculator path (cpPersonal, once every lesson is in place)
    }
    LESSONS.forEach(function (l) {
      l.rQuestions = l.rQuestions.filter(function (q) { if (QUESTIONS[q.id]) return false; QUESTIONS[q.id] = q; return true; });
    });
    try { cpPersonal(cpL1()); } catch (e) { /* 0.88: the lesson stays as it is */ }
  }
  function shown(l) { return !!l && LESSONS.indexOf(l) >= 0; }
  function pathLessons() { return LESSONS.filter(function (l) { return !l.side; }); }
  // "יחידה 2 · שיעור 1"; a side lesson has no number on the path
  function lessonWhere(l) { return l.side ? 'שיעור קצר' : 'יחידה ' + l.unit.n + ' · שיעור ' + l.n; }

  // ---------- Glossary (0.19) ----------
  // Daniel (1.11): "בשאלות הוא ישר קופץ לקרן כספית, אשראי מתגלגל... אבל לא מסביר מה זה". Every term in lessons.json
  // "glossary" turns into a dotted word the first time it shows up in a lesson (a card or a question); a tap opens its meaning.
  // A word may carry ו/ה/ב/ל/מ/ש/כ in front ("בעו"ש", "והמינוס"). The longest spelling wins ("ריבית דריבית" before "ריבית").
  var GL = [], GL_RE = null, GL_FORM = Object.create(null);
  function glossInit(list) {
    GL = []; GL_FORM = Object.create(null); GL_RE = null;
    var forms = [];
    (Array.isArray(list) ? list : []).forEach(function (g) {
      if (!isRec(g) || typeof g.t !== 'string' || typeof g.d !== 'string' || !Array.isArray(g.forms)) return;
      var i = GL.length;
      GL.push({ t: g.t, d: g.d });
      g.forms.forEach(function (f) { if (typeof f === 'string' && f && !(f in GL_FORM)) { GL_FORM[f] = i; forms.push(f); } });
    });
    if (!forms.length) return;
    forms.sort(function (a, b) { return b.length - a.length; });
    var alt = forms.map(function (f) { return f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|');
    GL_RE = new RegExp('(^|[^\u05D0-\u05EAA-Za-z0-9])([\u05D5\u05D4\u05D1\u05DC\u05DE\u05E9\u05DB]{0,3})(' + alt + ')(?![\u05D0-\u05EAA-Za-z0-9])', 'g');
  }
  // marks every term in the text as already explained (a card title, or an earlier step of the lesson)
  function glossScan(text, seen) {
    if (!GL_RE || !text) return;
    GL_RE.lastIndex = 0;
    var m;
    while ((m = GL_RE.exec(String(text)))) seen[GL_FORM[m[3]]] = true;
  }
  // the text, escaped, with each term not seen yet as a tap target. seen: null = plain text
  function gl(text, seen) {
    text = String(text == null ? '' : text);
    if (!GL_RE || !seen) return esc(text);
    var out = '', last = 0, m;
    GL_RE.lastIndex = 0;
    while ((m = GL_RE.exec(text))) {
      var i = GL_FORM[m[3]];
      if (seen[i]) continue;
      seen[i] = true;
      var start = m.index + m[1].length, word = m[2] + m[3];
      out += esc(text.slice(last, start)) + '<button type="button" class="term" data-act="term" data-i="' + i + '">' + esc(word) + '</button>';
      last = start + word.length;
    }
    return out + esc(text.slice(last));
  }
  function stepTexts(x) {
    if (!x) return [];
    return x.kind === 'screen' ? [x.s.title, x.s.lead, x.s.body, x.s.example] : x.q ? [qStem(x.q).scenario, qStem(x.q).prompt] : [];
  }
  // the terms the lesson already showed before the current step: those are plain text now
  function glossSeen() {
    var seen = Object.create(null);
    if (!GL_RE || !session) return seen;
    for (var i = 0; i < session.idx; i++) stepTexts(session.steps[i]).forEach(function (t) { glossScan(t, seen); });
    return seen;
  }
  function termSheet(i) {
    var g = GL[i];
    if (!g) return;
    track('term_opened', { term: g.t, view: view, lesson_id: session && session.lesson ? session.lesson.id : null });
    openSheet('<div class="eyebrow term-eyebrow">' + ICON.book + 'מילון</div><h3>' + esc(g.t) + '</h3><p class="lead">' + esc(g.d) + '</p>' +
      '<button class="btn" data-act="close-sheet">הבנתי</button>', 'term-sheet');
  }
  // 0.19 (Daniel: "להוסיף תמונות"): each card names a picture in assets/pics (Fluent Emoji, MIT). The one-file preview
  // carries them inline in window.DRIBIT_PICS.
  function picHtml(s) {
    var p = s && s.pic;
    if (typeof p !== 'string' || !/^[a-z0-9-]{1,40}$/.test(p)) return '';
    return '<div class="pic" aria-hidden="true"><img src="' + esc(picSrc(p)) + '" alt="" draggable="false"></div>';
  }

  function migrateContent() {
    var v = DATA.version || 0;
    if ((S.contentV || 0) < 5 && v >= 5) {
      ['lessons', 'missions'].forEach(function (key) {
        var out = {};
        Object.keys(S[key]).forEach(function (id) { out[LESSON_MOVES_V5[id] || id] = S[key][id]; });
        S[key] = out;
      });
      S.inProgress = null;
    }
    if ((S.contentV || 0) < 6 && v >= 6) S.inProgress = null;
    // v9 replaced every mission with a short one (18.10): ticks on an unfinished mission belonged to the old steps
    if ((S.contentV || 0) < 9 && v >= 9) {
      Object.keys(S.missions).forEach(function (id) { var m = S.missions[id]; if (isRec(m) && !m.done) m.steps = []; });
    }
    // v10 reordered the lessons (19.10: stock and bond before index). An unfinished lesson that now sits
    // after the next lesson in the path is dropped, so "להמשיך" never skips ahead of the path.
    if ((S.contentV || 0) < 10 && v >= 10 && S.inProgress) {
      var ipl = BY_ID[S.inProgress.lessonId], cur = currentLesson();
      if (ipl && cur && !isDone(ipl.id) && shown(ipl) && ipl.order > cur.order) S.inProgress = null;
    }
    // v11 (19.10, Shahar's feedback): question Q10 in 2.1 turned from true/false into four options, so a saved answer
    // to it no longer fits. A saved session that holds it (2.1 itself, or a later lesson that picked it as its review
    // question) starts over. 2.1 also gained a screen for soldiers, so its saved screen numbers point elsewhere.
    if ((S.contentV || 0) < 11 && v >= 11 && S.inProgress && (S.inProgress.lessonId === '2.1' ||
        (S.inProgress.steps || []).some(function (x) { return x && x.k === 'q' && x.id === 'Q10'; }))) S.inProgress = null;
    // v13 (21.10, a friend who did not get going): the first lessons of each path got one simple explanation screen.
    // A saved session in one of them gets the new screen slotted in, so the person resumes where they were.
    if ((S.contentV || 0) < 13 && v >= 13 && S.inProgress) addScreenV13(S.inProgress);
    // v16 (29.10, Jonathan: "הכי קל שזה יכול להיות"): 2.1, 3.1 and 4.4 were rewritten as short cards with a question
    // after each one. A saved session in them (or holding one of their old questions as a review) starts over.
    if ((S.contentV || 0) < 16 && v >= 16 && S.inProgress && (['2.1', '3.1', '4.4'].indexOf(S.inProgress.lessonId) >= 0 ||
        (S.inProgress.steps || []).some(function (x) { return x && x.k === 'q' && !QUESTIONS[x.id]; }))) S.inProgress = null;
    // v17 (29.10, "תמשיך על כל הפרויקט"): every other lesson got the same rewrite, so any saved session starts over
    if ((S.contentV || 0) < 17 && v >= 17) S.inProgress = null;
    // v18 (29.10, "לך על זה"): three new lessons (1.5 card types, unit 10 trip and home). Like v10: an unfinished lesson
    // that now sits after the next lesson in the path is dropped, so "להמשיך" never skips ahead of the path.
    if ((S.contentV || 0) < 18 && v >= 18 && S.inProgress) {
      var ip18 = BY_ID[S.inProgress.lessonId], cur18 = currentLesson();
      if (ip18 && cur18 && !isDone(ip18.id) && shown(ip18) && ip18.order > cur18.order) S.inProgress = null;
    }
    // v19 (30.10, Jonathan: "קודם כל ליצור הוק"): the path was re-ordered so personal lessons (gambling, scams, installments,
    // the trip) come before the market. Like v10 and v18: an unfinished lesson that now sits after the next lesson is dropped.
    if ((S.contentV || 0) < 19 && v >= 19 && S.inProgress) {
      var ip19 = BY_ID[S.inProgress.lessonId], cur19 = currentLesson();
      if (ip19 && cur19 && !isDone(ip19.id) && shown(ip19) && ip19.order > cur19.order) S.inProgress = null;
    }
    // v20 (1.11, Jonathan: "הרבה חיילים משאירים את הכסף בעו"ש... זה אמור להיות השיעור הראשון"): a new opening lesson 0.2
    // for everyone. Anyone who has not done it gets it next. Like v19: an unfinished lesson that now sits after it is dropped.
    if ((S.contentV || 0) < 20 && v >= 20 && S.inProgress) {
      var ip20 = BY_ID[S.inProgress.lessonId], cur20 = currentLesson();
      if (ip20 && cur20 && !isDone(ip20.id) && shown(ip20) && ip20.order > cur20.order) S.inProgress = null;
    }
    // v21 (1.11, Daniel's feedback): the guess question that opened each lesson is gone. A saved session drops it and keeps its
    // place; anything else that no longer fits (6.4 lost a card) makes restoreSession start the lesson over.
    if ((S.contentV || 0) < 21 && v >= 21 && S.inProgress && Array.isArray(S.inProgress.steps)) {
      var ip21 = S.inProgress, idx21 = ip21.idx || 0, kept21 = [];
      ip21.steps.forEach(function (x, i) {
        if (x && x.k === 'q' && !QUESTIONS[x.id] && (x.id === 'Q32' || /-g$/.test(String(x.id)))) { if (i < (ip21.idx || 0)) idx21--; return; }
        kept21.push(x);
      });
      ip21.steps = kept21;
      ip21.idx = Math.max(0, idx21);
    }
    // v22 (3.11, Kfir's feedback): two new lessons in the opening unit, 0.3 (checking vs deposit vs index, investing only part)
    // and 0.4 (חיסכון לכל ילד). Like v20: an unfinished lesson that now sits after the next lesson in the path is dropped.
    if ((S.contentV || 0) < 22 && v >= 22 && S.inProgress) {
      var ip22 = BY_ID[S.inProgress.lessonId], cur22 = currentLesson();
      if (ip22 && cur22 && !isDone(ip22.id) && shown(ip22) && ip22.order > cur22.order) S.inProgress = null;
    }
    // v24 (3.11, the soldier test: "תשפר את ממצא 1234"): true/false answers flipped and wrong answers rewritten, the first
    // three lessons lost questions, and 1.4 and 3.3 moved in between the market lessons. A saved session starts over.
    if ((S.contentV || 0) < 24 && v >= 24) S.inProgress = null;
    // v25 (13.11, Jonathan: "לא הבנתי את השאלה... בכללי השיעור לא כזה ברור"): lesson 7.4 (עבודה מועדפת) was rewritten with
    // five cards and new questions. A saved session in it, or one holding a question that is gone, starts over.
    if ((S.contentV || 0) < 25 && v >= 25 && S.inProgress && (S.inProgress.lessonId === '7.4' ||
        (S.inProgress.steps || []).some(function (x) { return x && x.k === 'q' && !QUESTIONS[x.id]; }))) S.inProgress = null;
    // v26 (13.11, the funnel to the trading-account offers): a short investing lesson 0.5 among the first three lessons
    // ("100 ₪ בחודש"). Like v22: an unfinished lesson that now sits after the next lesson in the path is dropped.
    if ((S.contentV || 0) < 26 && v >= 26 && S.inProgress) {
      var ip26 = BY_ID[S.inProgress.lessonId], cur26 = currentLesson();
      if (ip26 && cur26 && !isDone(ip26.id) && shown(ip26) && ip26.order > cur26.order) S.inProgress = null;
    }
    S.contentV = v;
    save();
  }
  var NEW_SCREEN_V13 = { '2.1': 'הכסף יוצא בשתי דרכים', '2.2': 'קרן חירום מחוץ לעו"ש', '2.3': 'מה זה מס, תלוש וביטוח לאומי',
    '3.1': 'על מה מחשבים את הריבית?', '3.2': 'הפקדות מול רווח', '1.3': 'שקלים מול כוח קנייה' };
  function addScreenV13(ip) {
    var l = BY_ID[ip.lessonId], title = NEW_SCREEN_V13[ip.lessonId];
    if (!title || !shown(l) || !Array.isArray(ip.steps)) return;
    var at = -1;
    l.vScreens.forEach(function (sc, i) { if (sc.title === title) at = i; });
    var saved = ip.steps.filter(function (x) { return x && x.k === 's'; });
    if (at < 0 || saved.length !== l.vScreens.length - 1) return; // anything unexpected: restoreSession starts the lesson over
    var pos = -1;
    ip.steps.forEach(function (x, i) {
      if (x && x.k === 's' && x.n >= at) { if (pos < 0) pos = i; x.n++; }
    });
    if (pos < 0) ip.steps.forEach(function (x, i) { if (x && x.k === 's') pos = i + 1; }); // after the last saved screen
    if (pos < 0) return;
    ip.steps.splice(pos, 0, { k: 's', n: at });
    if ((ip.idx || 0) >= pos) ip.idx = (ip.idx || 0) + 1;
  }
  function isDone(id) { return !!(S.lessons[id] && S.lessons[id].done); }
  function currentLesson() {
    for (var i = 0; i < LESSONS.length; i++) if (!LESSONS[i].side && !isDone(LESSONS[i].id)) return LESSONS[i];
    return null;
  }
  function isUnlocked(l) {
    if (allOpen()) return true; // 0.29.1: on a team device (Jonathan and Nehorai, 13.11) every lesson is open; 0.31: also after 3 friends
    if (JUMP && l.id === JUMP) return true; // 0.30: the lesson a ?go= link opened
    if (S.inProgress && S.inProgress.lessonId === l.id) return true; // 0.80: started from the grant calculator, ahead of the path
    var cur = currentLesson();
    return isDone(l.id) || (cur && cur.id === l.id);
  }
  function doneCount() { return LESSONS.filter(function (l) { return isDone(l.id); }).length; }
  // 0.45 (the plan of 26.11): on the first day the goal is config.firstDayGoal.lessons lessons, not points. Everything
  // finished so far was finished today, so the count is the finished lessons.
  var FDG = CFG.firstDayGoal || {};
  function firstDayGoal() { return FDG.enabled && FDG.lessons > 0 && S.firstDay === dayKey() ? +FDG.lessons : 0; }
  function missionState(id) { return S.missions[id] || { steps: [], done: false }; }
  function openMissions() { return MISSIONS_ON ? LESSONS.filter(function (l) { return isDone(l.id) && !S.lessons[l.id].skipped && !missionState(l.id).done; }) : []; }
  function maxLessonPoints(l) {
    return l.vQuestions.filter(scored).length * P.correct + (hasReviewQuestion(l) ? P.review : 0) + P.lessonDone + P.perfect + P.speed;
  }
  // startLesson adds one review question from an earlier finished lesson (not a match question): the same test
  function hasReviewQuestion(l) {
    return LESSONS.some(function (x) { return x.order < l.order && isDone(x.id) && reviewPool(x).length > 0; });
  }
  // 0.15: a "guess" question opens a lesson before anything was explained. It earns no points, never counts as a mistake
  // and never comes back in practice, reviews or the streak rescue test.
  function scored(q) { return !q.guess; }
  function reviewable(q) { return q.type !== 'match' && !q.guess; }
  // 0.15 lessons with "flow": each question sits right after the card it is about ("at" = that card's id, "start" = before
  // the first card, none = after the last). Older lessons keep every card first and then every question.
  function lessonSteps(l) {
    var screenStep = function (sc) { return { kind: 'screen', s: sc, n: l.vScreens.indexOf(sc), of: l.vScreens.length }; };
    if (!l.flow) return l.vScreens.map(screenStep).concat(l.vQuestions.map(function (q) { return buildQuestionStep(q); }));
    if (l.f2on) return lessonSteps2(l);
    var at = {}, steps = [];
    l.vQuestions.forEach(function (q) { var k = q.at || '_end'; (at[k] = at[k] || []).push(q); });
    var add = function (k) { (at[k] || []).forEach(function (q) { steps.push(buildQuestionStep(q)); }); delete at[k]; };
    add('start');
    // a card shown to one status only (2.1: soldiers vs. the discharged) can share its id with the other status's card
    l.screens.forEach(function (sc) { if (l.vScreens.indexOf(sc) < 0) return; steps.push(screenStep(sc)); if (sc.id) add(sc.id); });
    Object.keys(at).forEach(add); // "_end", or a card id that does not exist
    return steps;
  }
  // 0.70: the new flow. A card with a "pre" question waits behind it (shown only after a soft miss, or on "עוד הסבר").
  function screenStep2(l, sc) { return { kind: 'screen', s: sc, n: l.vScreens.indexOf(sc), of: l.vScreens.length, f2: true }; }
  function lessonSteps2(l) {
    var at = {}, steps = [];
    // "at2": the card a question follows in this flow only (0.5: the fund question moved behind the fund card)
    l.vQuestions.forEach(function (q) { var k = q.at2 || q.at || '_end'; (at[k] = at[k] || []).push(q); });
    var add = function (list) { (list || []).forEach(function (q) { steps.push(buildQuestionStep(q)); }); };
    add(at.start); delete at.start;
    l.vScreens.forEach(function (sc) {
      var qs = (sc.id && at[sc.id]) || [];
      if (sc.id) delete at[sc.id];
      var pre = qs.filter(function (q) { return q.pre; });
      add(pre);
      if (!pre.length) steps.push(screenStep2(l, sc));
      add(qs.filter(function (q) { return !q.pre; }));
    });
    Object.keys(at).forEach(function (k) { add(at[k]); });
    return steps;
  }
  function teachCard(q) {
    var l = session && session.lesson, out = null;
    var cid = l && ((q.f2on && q.at2) || q.at);
    if (cid) l.vScreens.forEach(function (sc) { if (!out && sc.id === cid) out = sc; });
    return out;
  }
  function cardInSteps(sc) { return session.steps.some(function (x) { return x.kind === 'screen' && x.s === sc; }); }
  // a "pre" question that still stands before its card: this lesson, first time, nothing shown yet
  function preOpen(st) { return !!st.q && !!st.q.f2on && lessonLike() && st.kind === 'q' && !!st.q.pre && !st.retry && !st.review && !st.taught; }

  // 0.29: the time on the lesson card is what people really take. Lesson 0.2, first time: half finish in under
  // 3 minutes (median 174 s over 5 cards and 5 questions), so about 20 s a card and 15 s a question.
  function lessonMinutes(l) {
    // 0.70: in the new flow most cards are skipped or short, so a card counts 8 s and the floor is 2 minutes
    if (l.f2on && l.flow) return Math.max(2, Math.round((l.vScreens.length * 8 + l.vQuestions.length * 15) / 60));
    return Math.max(3, Math.round((l.vScreens.length * 20 + l.vQuestions.length * 15) / 60));
  }
  // The speed bonus keeps its roomier clock from before 0.29 (45 s a card, 30 s a question), so the shorter
  // estimate on the card takes points from nobody. The done screen shows this clock ("2:54 מתוך 6:00").
  function speedMinutes(l) {
    return Math.max(3, Math.round((l.vScreens.length * 45 + l.vQuestions.length * 30) / 60));
  }

  // ---------- Usage data (PostHog) ----------
  // Events wait in a queue on the device and are sent in batches, so nothing is lost offline
  // or before an analytics key exists. Each event has a uuid, so a resend is not counted twice.
  var EQ = (function () { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { return []; } })();
  var flushTimer = null, flushing = false;
  function saveQueue() { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(EQ)); } catch (e) { /* ignore */ } }
  function track(event, props) {
    // 0.76: an answer or a step forward in a lesson that opened by itself (also by the keyboard): it has started (heldSend)
    if (session && session.held && (event === 'question_answered' || event === 'lesson_completed' || (event === 'step_viewed' && props && props.step_index > 0))) heldSend('act');
    widgetAskNote(event, props);
    var mean = !!(MEAN_EV && MEAN_EV.hasOwnProperty(event)); // counted on the device even when usage data is off (it never leaves it)
    if (!S.share) { if (mean) noteMeaningful(); return; }
    var p = {
      distinct_id: S.uid, app_version: CFG.version, content_version: DATA ? DATA.version : null,
      status: S.status, standalone: isStandalone(), platform: IS_IOS ? 'ios' : IS_ANDROID ? 'android' : 'other', in_app: IN_APP
    };
    if (IS_NATIVE) { p.native = NATIVE.platform; p.native_version = NATIVE.appVersion; }
    if (S.team) p.team = true;
    try { superProps(p); } catch (e) { /* the extra context never stops an event */ }
    for (var k in props || {}) p[k] = props[k];
    EQ.push({ uuid: uuid(), event: event, properties: p, timestamp: new Date().toISOString() });
    if (EQ.length > 600) EQ = EQ.slice(-600);
    saveQueue();
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 2000);
    if (mean) noteMeaningful();
    try { changeNote(event, props || {}); } catch (e) { /* measurement never stops the app */ }
  }
  // ---------- 0.79.2: is it the new changes? (Jonathan, 28.12: "תוסיף נתונים בפוסטהוג כדי לבדוק אם זה קשור לשינויים החדשים") ----------
  // The versions of 25.12 and 27.12 went to everyone, so there is no test group to compare with. Three things make the
  // comparison possible in PostHog itself (config.changes; measurement only, nothing on the screen changes):
  //   join_wave    on every event and on the person: which group of versions was live at the person's first open.
  //   change_met   once per change on this device: the first time that change was really in front of them. The person
  //                keeps met_<change> = the day_n it happened on (0 = the first day).
  //   came_back    once on every later day: what brought them (a reminder, the quiet message, the widget, the icon's
  //                menu, a link, or by themselves) and which changes they had met on the days before.
  var CHG = CFG.changes && CFG.changes.enabled ? CFG.changes : null;
  function joinWave() {
    if (!CHG || !Array.isArray(CHG.waves)) return null;
    var w = CHG.before || 'before';
    // known to the minute for people from 0.53 (3.12) and later; anyone older joined before every wave
    if (S.firstAt) CHG.waves.forEach(function (x) { if (S.firstAt >= Date.parse(x.at)) w = x.id; });
    return w;
  }
  function changeOf(ev, p) {
    if (ev === 'first_open_lesson') return 'first_lesson';
    if (ev === 'time_pick_shown') return p.reask ? 'reask' : 'tomorrow';
    if (ev === 'see_you_shown' || ev === 'land_shown') return 'tomorrow';
    if (ev === 'practical_goal_shown') return /^land_/.test(p.card || '') ? null : 'return_card';
    if (ev === 'four_weeks_shown') return p.place === 'land' ? null : 'return_card';
    if (ev === 'push_popup_shown') return p.placement === 'lesson_exit' ? 'exit_offer' : null;
    if (ev === 'vip_popup_shown') return 'benefits';
    if (ev === 'quiet_planned') return 'quiet';
    if (ev === 'calc_lesson_shown') return 'calc_lesson';
    if (ev === 'grant_ask_shown') return 'grant_ask';
    if (ev === 'widget_ask_shown') return 'widget_ask';
    if (ev === 'lesson_started') return BY_ID[p.lesson_id] && BY_ID[p.lesson_id].f2on ? 'short_lessons' : null;
    // home is drawn for a moment also under the day-after screen or a popup: it counts once it stayed
    if (ev === '$screen' && p.$screen_name === 'home' && calm()) setTimeout(function () { if (view === 'home' && !sheetOpen && !document.hidden && calm()) changeMet('calm_path'); }, 1500);
    return null;
  }
  function changeNote(ev, p) {
    if (!CHG) return;
    if (cameBackT && (ev === 'push_clicked' || ev === 'widget_opened' || ev === 'shortcut_opened')) {
      cameBackBy = ev === 'push_clicked' ? (p.kind === 'quiet' ? 'quiet' : 'reminder') : ev === 'widget_opened' ? 'widget' : 'icon_menu';
      cameBackSend();
    }
    var id = changeOf(ev, p);
    if (id) changeMet(id);
  }
  function changeMet(id) {
    var m = S.met = isRec(S.met) ? S.met : {};
    if (m[id]) return;
    m[id] = dayKey(); save();
    var dn = isDayKey(S.firstDay) ? daysBetween(S.firstDay, m[id]) : null, set = { changes_met: Object.keys(m).sort().join(',') };
    set['met_' + id] = dn;
    track('change_met', { change: id, met_n: Object.keys(m).length, $set: set });
  }
  // The phone tells which reminder or widget was tapped a moment after the app opens, so came_back waits a few seconds
  // (or until the app is put away, whichever comes first).
  var cameBackT = null, cameBackBy = null, cameBackP = null;
  function cameBackStart(gap, source) {
    if (!CHG) return;
    var today = dayKey(), m = isRec(S.met) ? S.met : {};
    cameBackP = { gap_days: gap, source: source, changes_before: Object.keys(m).filter(function (k) { return m[k] < today; }).sort().join(',') || 'none',
      lessons_done_before: DATA ? doneCount() : null, reminder_was_on: !!(S.reminder && S.reminder.on) };
    cameBackBy = source === 'push' ? 'reminder' : OPEN.r || OPEN.g || OPEN.go ? 'link' : 'self';
    clearTimeout(cameBackT);
    cameBackT = setTimeout(cameBackSend, 6000);
  }
  function cameBackSend() {
    if (!cameBackT) return;
    clearTimeout(cameBackT); cameBackT = null;
    var p = cameBackP; cameBackP = null;
    p.by = cameBackBy;
    p.$set = { last_back_by: cameBackBy };
    track('came_back', p);
  }
  // ---------- 0.54 meaningful days, the recurring user and the feedback invitation ----------
  // Jonathan, 3.12: find 20 people who choose to come back without being asked. The same list as MEANINGFUL in
  // tools/retention-def.js (opening the app, looking at screens or collecting points alone are not on it).
  var MEAN_EV = { lesson_completed: 1, practice_completed: 1, repair_completed: 1, skip_test_passed: 1, tool_completed: 1, tool_used: 1,
    calculator_used: 1, practical_action_completed: 1, practical_goal_checked: 1, simulation_completed: 1, daily_check_done: 1, mission_completed: 1 };
  function noteMeaningful() {
    var today = dayKey();
    if (!Array.isArray(S.mDays)) S.mDays = [];
    if (S.mDays.indexOf(today) >= 0) return;
    S.mDays.push(today); S.mDays = S.mDays.filter(isDayKey).sort().slice(-60);
    save();
    recurringCheck();
  }
  // a recurring user (the experiment's definition): a meaningful action on 3 different days within the first 14 days
  // (day 0 to 13), at least one of them in week 2 (day 7 to 13). Sent once; tools/recurring-users.js is the source of truth.
  function recurringCheck() {
    if (S.recQ || !isDayKey(S.firstDay)) return;
    var ns = S.mDays.map(function (k) { return daysBetween(S.firstDay, k); }).filter(function (n) { return n >= 0 && n <= 13; });
    if (ns.length < 3 || !ns.some(function (n) { return n >= 7; })) return;
    S.recQ = dayKey(); save();
    var dn = daysBetween(S.firstDay, S.recQ);
    track('recurring_user_qualified', { meaningful_days: ns.length, qualified_day_n: dn, seeded: !!S.mSeeded,
      $set: { recurring_user: true }, $set_once: { recurring_qualified_day_n: dn } });
  }
  var FI = CFG.feedbackInvite || {};
  var fbInvOpen = false;
  // on home only (maybeAsk), after a meaningful action today, never with a lesson waiting in the middle
  function fbInviteDue() {
    if (!FI.enabled || !(waNumber() || feedbackMailUrl() || S.share)) return false;
    var st = S.fbInv || {}, today = dayKey();
    if (st.yes || (st.n || 0) >= (FI.maxShows || 2) || widgetAskedToday()) return false;
    if (isDayKey(st.last) && daysBetween(st.last, today) < (FI.everyDays || 30)) return false;
    var md = Array.isArray(S.mDays) ? S.mDays : [];
    return md.length >= (FI.minDays || 3) && md.indexOf(today) >= 0 && !S.inProgress;
  }
  function fbInviteHref() {
    var wa = waNumber();
    return wa ? 'https://wa.me/' + wa + '?text=' + encodeURIComponent(FI.waText || '') : '';
  }
  function fbInviteSheet() {
    if (!fbInviteDue()) return;
    openAsked = true;
    var st = S.fbInv || {};
    S.fbInv = { n: (st.n || 0) + 1, last: dayKey(), yes: false };
    save();
    track('user_feedback_prompt_shown', { n: S.fbInv.n, meaningful_days: S.mDays.length, recurring: !!S.recQ, lessons_done: doneCount(),
      $set: { feedback_invite_shown: S.fbInv.n } });
    flush();
    askOpenedAt = Date.now();
    var wa = fbInviteHref();
    openSheet('<div class="ask-ic" data-fbinv="1">' + ICON.chat + '</div>' +
      '<h3>' + esc(FI.title) + '</h3><p class="lead">' + esc(FI.body) + '</p>' +
      (wa ? '<a class="btn gold" href="' + esc(wa) + '" target="_blank" rel="noopener" data-act="fbinv-yes">' + ICON.whatsapp + esc(FI.yes) + '</a>'
        : '<button class="btn gold" data-act="fbinv-write">' + esc(FI.yes) + '</button>') +
      (wa && FI.writeHere ? '<button class="link fbinv-write" data-act="fbinv-write">' + esc(FI.writeHere) + '</button>' : '') +
      '<button class="btn text" data-act="fbinv-later">' + esc(FI.later) + '</button>', 'ask-fbinv');
    fbInvOpen = true;
  }
  function fbInviteAnswer(how, channel) {
    fbInvOpen = false;
    if (how === 'dismissed') { track('user_feedback_prompt_dismissed', { how: channel, n: (S.fbInv || {}).n || 1 }); flush(); return; }
    S.fbInv = S.fbInv || { n: 1, last: dayKey() };
    S.fbInv.yes = true; save();
    track('user_feedback_prompt_accepted', { channel: channel, n: S.fbInv.n, $set: { feedback_invite_accepted: channel } });
    if (channel === 'whatsapp') track('user_feedback_whatsapp_clicked', { from: 'feedback_invite' });
    flush();
  }
  // ---------- 0.54: "why did you stop the lesson?" (Jonathan, 3.12: understand the people who leave, not only the ones who return) ----------
  // Only after the quit button's "לצאת", on home, never blocking: any answer, "דלג" or closing it goes on. The first time, then at most
  // once in config.exitAsk.everyDays and never more than maxShows; not on a day the feedback invitation showed. People who just close
  // the app never see it, so the answers are a partial sample. No text field: one tap, nothing personal.
  var XA = CFG.exitAsk || {}, exitAskCtx = null;
  function exitAskDue() {
    if (!XA.enabled || !Array.isArray(XA.options) || !XA.options.length) return false;
    var st = S.exitAsk || {}, today = dayKey();
    if ((st.n || 0) >= (XA.maxShows || 3)) return false;
    if (isDayKey(st.last) && daysBetween(st.last, today) < (XA.everyDays || 14)) return false;
    if (S.fbInv && S.fbInv.last === today) return false;
    return view === 'home' && !sheetOpen && !tourActive();
  }
  // 0.74.1 (Jonathan, 25.12): the reminder was offered only after a finished lesson, so most of the people who left had never
  // heard of it. Whoever leaves their first lesson in the middle (the quit button, or the phone's own back) gets one offer,
  // once ever, in place of the question above, which then waits for the next exit.
  var XR_KEY = 'dribit.exitRem.v1';
  function exitCtx() {
    return session && session.mode === 'lesson' ? { lesson_id: session.lesson.id, step_index: session.idx, step_count: stepCount(),
      pct: stepCount() ? Math.round(100 * session.idx / stepCount()) : null, first_time: !isDone(session.lesson.id), lessons_done: doneCount() } : null;
  }
  function exitRemDue(ctx) {
    if (!XA.remind || !ctx || !ctx.first_time || ctx.lessons_done || !(ctx.step_index > 0) || IN_FRAME || IN_APP_BROWSER && !IS_NATIVE) return false;
    try { if (localStorage.getItem(XR_KEY)) return false; } catch (e) { return false; }
    return view === 'home' && !sheetOpen && !tourActive() && !pushBusy && !notifRefused() && pushState() === 'off';
  }
  function exitRemSheet(ctx) {
    if (!exitRemDue(ctx)) return false;
    try { localStorage.setItem(XR_KEY, dayKey()); } catch (e) { /* ignore */ }
    openAsked = true;
    track('push_popup_shown', { state: 'off', placement: 'lesson_exit', n: askCount('notif'), lessons_done: 0, lesson_id: ctx.lesson_id, step_index: ctx.step_index, pct: ctx.pct });
    openSheet('<div class="xr-wrap"><div class="ask-ic">' + ICON.bell + '</div><h3>' + esc(XA.remind.title) + '</h3>' +
      '<p class="lead">' + esc(XA.remind.lead) + ' ' + (IS_NATIVE ? 'הודעה קצרה בבוקר ו' + remEve().w : 'הודעה קצרה בערב') + ', רק בימים שעוד לא עשית שיעור. אפשר לכבות בפרופיל.</p>' +
      (S.share || IS_NATIVE ? '' : '<p class="fine">התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.</p>') +
      '<button class="btn gold" data-act="exit-rem-on">' + ICON.bell + esc(XA.remind.yes) + '</button>' +
      '<button class="btn text" data-act="exit-rem-no">' + esc(XA.remind.no) + '</button></div>', 'ask-exit');
    return true;
  }
  function exitRemNo() {
    S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() }; save();
    track('push_declined', { count: S.reminderNo.count, from: 'lesson_exit', state: 'off' });
    askResult('not_now', 'lesson_exit', { state: 'off' });
    quietEnd('declined'); // 0.79: "לא צריך" covers the quiet message too
    closeSheet();
  }
  function exitAskSheet(ctx) {
    if (exitRemSheet(ctx)) return;
    if (!ctx || !exitAskDue()) return;
    var st = S.exitAsk || {};
    S.exitAsk = { n: (st.n || 0) + 1, last: dayKey() }; save();
    exitAskCtx = ctx; ctx.n = S.exitAsk.n;
    // 0.83.3 (Jonathan, 29.12): three in four answers were the first button, so the answers come in a new random order each time
    // (those marked last stay at the end). order = what the person saw, pos = the place of the tapped answer, 1 = the top one.
    var opts = XA.shuffle ? shuffle(XA.options.filter(function (o) { return !o.last; })).concat(XA.options.filter(function (o) { return o.last; })) : XA.options;
    ctx.order = opts.map(function (o) { return o.id; }).join(',');
    track('lesson_exit_reason_shown', ctx);
    openSheet('<h3>' + esc(XA.title) + '</h3><div class="xa-opts">' + opts.map(function (o) {
      return '<button class="btn ghost xa-opt" data-act="xa-pick" data-v="' + esc(o.id) + '">' + esc(o.label) + '</button>';
    }).join('') + '</div><button class="btn text" data-act="xa-skip">' + esc(XA.skip || 'דלג') + '</button>', 'ask-exit');
  }
  function exitAskAnswer(reason, how) {
    var ctx = exitAskCtx; exitAskCtx = null;
    if (!ctx) return;
    var p = {}; for (var k in ctx) p[k] = ctx[k];
    if (reason) { p.reason = reason; p.pos = String(p.order || '').split(',').indexOf(reason) + 1; track('lesson_exit_reason_answered', p); } else { p.how = how; track('lesson_exit_reason_skipped', p); }
    flush();
  }
  function flush() {
    var key = CFG.analytics && CFG.analytics.posthogKey;
    if (!key || !EQ.length || flushing || navigator.onLine === false) return;
    var batch = EQ.slice(0, 100);
    var body = JSON.stringify({ api_key: key, batch: batch });
    flushing = true;
    try {
      fetch(CFG.analytics.host.replace(/\/$/, '') + '/batch/', {
        // text/plain keeps it a simple request (no CORS preflight), so keepalive also works when the app closes
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: body, keepalive: body.length < 60000
      }).then(function (r) {
        if (!r.ok) return;
        var sent = {};
        batch.forEach(function (e) { sent[e.uuid] = 1; });
        EQ = EQ.filter(function (e) { return !sent[e.uuid]; });
        saveQueue();
        if (EQ.length) setTimeout(flush, 500);
      }).catch(function () { /* offline: try again later */ }).then(function () { flushing = false; });
    } catch (e) { flushing = false; }
  }

  // ---------- More context on every event (0.41, Jonathan 24.11: "תוסיף לי עוד נתונים בפוסט הוג... כמה שאתה יכול") ----------
  // Every event now says where the app runs (surface), which visit it belongs to (session), how old the person is in
  // days (day_n), on how many different days they opened the app (active_days), how far they got, and the local hour.
  // Also PostHog's own $os / $browser / $device_type / $screen_width, which its built-in breakdowns use. No texts,
  // no names, no address with codes in it: only counts, ids of our own content and buckets.
  var BOOT_AT = Date.now();
  var REFERRER = (function () { try { return String(document.referrer || ''); } catch (e) { return ''; } })();
  function refDomain(u) {
    var m = /^[a-z-]+:\/\/([^\/?#:]+)/i.exec(u || '');
    return m ? m[1].toLowerCase().replace(/^www\./, '') : null;
  }
  // the Android app from Google Play (a TWA) opens /dribit/?source=android, and Chrome gives it an android-app:// referrer
  var IS_TWA = (function () {
    var yes = /[?&]source=android(?=&|$)/.test(location.search || '') || /^android-app:\/\/com\.dribit\.app/i.test(REFERRER);
    try { if (yes) sessionStorage.setItem('dribit.twa', '1'); else yes = sessionStorage.getItem('dribit.twa') === '1'; } catch (e) { /* ignore */ }
    return yes;
  })();
  function surface() {
    if (IS_NATIVE) return NATIVE.platform === 'ios' ? 'ios_app' : 'native_app';
    if (IS_TWA) return 'android_app';
    if (isStandalone()) return 'home_screen';
    if (IN_APP !== 'none') return 'in_app_browser';
    return 'browser';
  }
  var UA = (function (ua) {
    var os = /iphone|ipad|ipod/i.test(ua) || IS_IOS ? 'iOS' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows'
      : /mac os x|macintosh/i.test(ua) ? 'Mac OS X' : /cros/i.test(ua) ? 'Chrome OS' : /linux/i.test(ua) ? 'Linux' : 'Other';
    var ov = os === 'iOS' ? /OS (\d+)[_.](\d+)/.exec(ua) : os === 'Android' ? /Android (\d+)(?:\.(\d+))?/.exec(ua) : null;
    var br = IN_APP !== 'none' ? IN_APP.charAt(0).toUpperCase() + IN_APP.slice(1) + ' in-app'
      : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /EdgA?\//i.test(ua) ? 'Microsoft Edge' : /OPR\/|Opera/i.test(ua) ? 'Opera'
      : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : /CriOS|Chrome/i.test(ua) ? (os === 'iOS' ? 'Chrome iOS' : 'Chrome')
      : /Safari/i.test(ua) ? (os === 'iOS' ? 'Mobile Safari' : 'Safari') : IS_NATIVE ? 'Dribit app' : 'Other';
    var tablet = /ipad|tablet/i.test(ua) || (os === 'iOS' && !/iphone|ipod/i.test(ua)) || (os === 'Android' && !/mobile/i.test(ua));
    return { os: os, osv: ov ? ov[1] + (ov[2] ? '.' + ov[2] : '') : null, browser: br,
      device: tablet ? 'Tablet' : os === 'iOS' || os === 'Android' || /mobile/i.test(ua) ? 'Mobile' : 'Desktop' };
  })(navigator.userAgent || '');
  // a session = one visit: a fresh load, or coming back after OPEN_AWAY_MS in the background. Its id is a UUIDv7, so
  // PostHog also builds its own sessions from it ($session_id: session length and pages per session in its web analytics)
  function uuid7() {
    var t = Date.now().toString(16); while (t.length < 12) t = '0' + t;
    var h = hex(10);
    return t.slice(0, 8) + '-' + t.slice(8, 12) + '-7' + h.slice(0, 3) + '-' + ((parseInt(h[3], 16) & 3) | 8).toString(16) + h.slice(4, 7) + '-' + h.slice(7, 19);
  }
  var SESS = null;
  function sessionNew(why) {
    S.opens = (S.opens || 0) + 1;
    SESS = { id: uuid7(), n: S.opens, at: Date.now(), why: why, visibleMs: 0, shownAt: Date.now(), screens: 0, lessons: 0, done: 0, answers: 0, wrong: 0, practice: 0 };
    try { sessionStorage.setItem('dribit.sess', JSON.stringify({ id: SESS.id, n: SESS.n, at: SESS.at, last: Date.now() })); } catch (e) { /* ignore */ }
    save();
  }
  // a reload in the same tab within 10 minutes (pull to refresh, the app updating itself) keeps the session
  function sessionStart() {
    try {
      var o = JSON.parse(sessionStorage.getItem('dribit.sess') || 'null');
      if (o && o.id && Date.now() - (o.last || 0) < OPEN_AWAY_MS) {
        SESS = { id: o.id, n: o.n, at: o.at, why: 'reload', visibleMs: 0, shownAt: Date.now(), screens: 0, lessons: 0, done: 0, answers: 0, wrong: 0, practice: 0 };
        return;
      }
    } catch (e) { /* ignore */ }
    sessionNew('load');
  }
  function sessionTouch() {
    if (!SESS) return;
    try { sessionStorage.setItem('dribit.sess', JSON.stringify({ id: SESS.id, n: SESS.n, at: SESS.at, last: Date.now() })); } catch (e) { /* ignore */ }
  }
  function sessionSec() { return SESS ? Math.round((SESS.visibleMs + (SESS.shownAt ? Date.now() - SESS.shownAt : 0)) / 1000) : 0; }
  function screenName() {
    if (!HOME_FIRST && (!S.onboarded || !(DATA && doneCount()))) return 'start';
    if (view === 'lesson' && session) return session.mode; // lesson, practice or repair
    if (view === 'done' && session) return session.pa ? (session.pa.stage === 'time' ? 'time_pick' : 'practical_action') : seeYouOn(session) || session.mode === 'calc' ? 'see_you' : 'done_' + session.mode;
    if (view === 'sim' && sim) return sim.end ? 'sim_done' : 'sim';
    if (view === 'land' && landS) return 'land_' + landS.state; // 0.76
    if (DATA && doneCount() && !S.status && (view === 'status' || !statusLate())) return 'status_pick';
    return view;
  }
  function bucketW(w) { return w < 360 ? '<360' : w < 400 ? '360-399' : w < 440 ? '400-439' : w < 768 ? '440-767' : w < 1200 ? '768-1199' : '1200+'; }
  // ---------- 0.50: where each person came from (the analysis of 2.12, "Retention לפי Acquisition Source") ----------
  // One word on every event, acquisition_source, worked out once at the first open and kept on the device:
  //   apple_ads          Apple answered that this install came from an Apple Ads ad (iPhone app 1.0.1+)
  //   app_store_organic  the iPhone app, and Apple answered that it did not come from an ad
  //   app_store          the iPhone app, no answer from Apple (yet, or an app build before 1.0.1)
  //   play_store         the Android app from Google Play
  //   friend_invite / group_invite   a friend's link or a group link
  //   tiktok / instagram / facebook / whatsapp / youtube / google / snapchat / telegram
  //                      a link with utm_source, the app's built-in browser, dribit.app (ref lp_...) or the referring site
  //   campaign           a utm_source that is none of the above (the name is in acquisition_detail)
  //   landing            through dribit.app with no known origin
  //   referral / link / direct   another site, a link with another ref, or nothing known
  // On iPhone the App Store sits between the video and the app and passes nothing on, so video viewers, people who
  // searched and friends who were asked to install all arrive as app_store / app_store_organic. Only Apple Ads is known.
  var UTM = (function () {
    var q = location.search || '', o = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (k) {
      var m = new RegExp('[?&]' + k + '=([^&#]{1,80})').exec(q);
      if (!m) return;
      try { o[k] = decodeURIComponent(m[1].replace(/\+/g, ' ')).toLowerCase().replace(/[^\w.-]+/g, '_').slice(0, 40) || null; } catch (e) { /* a broken link: no utm */ }
    });
    return o;
  })();
  function acqName(x) {
    x = String(x || '').toLowerCase();
    return /tiktok|musical|bytedance/.test(x) ? 'tiktok' : /instagram|^ig$/.test(x) ? 'instagram' : /facebook|^fb$|fb\.com|^m\.me$/.test(x) ? 'facebook'
      : /whatsapp|wa\.me/.test(x) ? 'whatsapp' : /youtube|youtu\.be/.test(x) ? 'youtube' : /google/.test(x) ? 'google' : /snapchat/.test(x) ? 'snapchat'
      : /telegram|^t\.me$/.test(x) ? 'telegram' : null;
  }
  // Apple's answer about this install (true / false), or null while there is none
  function adsAnswer() {
    try { var a = JSON.parse(localStorage.getItem('dribit.adsAttribution.v1') || 'null'); return a && typeof a.ads === 'boolean' ? a.ads : null; } catch (e) { return null; }
  }
  // first = this open is the person's first one here (the link and the browser it came through are still known)
  function acqGuess(first) {
    var ref = String(S.ref || '').toLowerCase(), sf = surface(), ads = adsAnswer(), soc = S.social || {};
    if (ads === true) return { s: 'apple_ads', d: null };
    if (/^(lp_)?share_/.test(ref)) return { s: 'friend_invite', d: ref.replace(/^lp_/, '') }; // 0.58: share_left = a friend's calculator card
    if (soc.from || ref === 'share' || /^lp_friend/.test(ref) || S.giftPending || S.giftGot || (first && OPEN.r)) return { s: 'friend_invite', d: null };
    if (first && OPEN.g) return { s: 'group_invite', d: null };
    if (first && UTM.utm_source) return { s: acqName(UTM.utm_source) || 'campaign', d: UTM.utm_source + (UTM.utm_campaign ? '/' + UTM.utm_campaign : '') };
    if (first && acqName(IN_APP)) return { s: acqName(IN_APP), d: ref || null };
    if (/^lp_/.test(ref)) return { s: acqName(ref.slice(3)) || 'landing', d: ref };
    if (sf === 'ios_app') return { s: ads === false ? 'app_store_organic' : 'app_store', d: null };
    if (sf === 'android_app') return { s: 'play_store', d: null };
    var dom = first ? refDomain(REFERRER) || '' : '';
    if (dom && !/(^|\.)dribit\.app$|(^|\.)jonathanriahi\.github\.io$/.test(dom)) return { s: acqName(dom) || 'referral', d: dom };
    if (ref) return { s: 'link', d: ref };
    return { s: 'direct', d: null };
  }
  // called once at every open, before app_opened. Someone from before 0.50 gets what can still be told (back: true).
  function acqInit(first) {
    if (S.acq) return;
    var g = acqGuess(first);
    S.acq = { s: g.s, d: g.d ? String(g.d).replace(/[^\w./-]+/g, '_').slice(0, 60) : null, day: dayKey(), back: !first };
    save();
  }
  // Apple answered after the first open: the source moves from app_store to apple_ads or app_store_organic
  function acqFromAds(yes) {
    if (!S.acq || ['app_store', 'app_store_organic', 'apple_ads', 'direct'].indexOf(S.acq.s) < 0) return;
    S.acq.s = yes ? 'apple_ads' : 'app_store_organic'; save();
  }
  function superProps(p) {
    var today = dayKey();
    p.surface = surface();
    if (S.acq) { p.acquisition_source = S.acq.s; if (S.acq.d) p.acquisition_detail = S.acq.d; if (S.acq.back) p.acquisition_backfilled = true; }
    if (SESS) { p.session_id = SESS.id; p.$session_id = SESS.id; p.session_n = SESS.n; p.session_sec = sessionSec(); }
    p.day_n = isDayKey(S.firstDay) ? daysBetween(S.firstDay, today) : null; // 0 = the first day, 1 = the next day (D1)...
    p.active_days = S.seenDays || 0;
    if (DATA) { p.lessons_done = doneCount(); p.user_level = levelIndex(S.xp) + 1; }
    p.xp_total = S.xp; p.streak = currentStreak();
    // 0.53: the path this person is on (the unit their path opens with), the battery right now (null = it does not
    // count for them now) and whether a daily reminder is on, so every event can be split by them
    p.path_id = S.startUnit != null ? S.startUnit : null;
    if (DATA) p.energy_left = enOn() && !enFree() ? enNow() : null;
    p.reminders_on = !!(S.reminder && S.reminder.on);
    if (CHG) p.join_wave = joinWave(); // 0.79.2: which versions were live at the first open
    p.fx = fxGroup(); // 0.59: the answer-effects test group
    try { p.rem_ask = remAskGroup(); } catch (e) { /* 0.60: the reminder-ask test group; never stops an event */ }
    try { ['ret', 'val', 'short', 'back', 'flow', 'ask1', 'calc'].forEach(function (n) { var a = abArm(n); if (a) p[n] = a; }); } catch (e) { /* 0.60: the other tests' groups */ }
    p.f2 = F2; // 0.70: the lessons this device gets right now (the new flow or the old one)
    try { p.rem_copy = remCopy(); } catch (e) { /* 0.68.1: the reminder wording test group */ }
    try { var ta = abArm('tease'); if (ta) p.tease = ta; } catch (e) { /* 0.89: the offer card's test group */ }
    var d = new Date(); p.local_hour = d.getHours(); p.weekday = d.getDay(); // 0 = Sunday
    if (root) p.view = screenName();
    p.$os = UA.os; if (UA.osv) p.$os_version = UA.osv; p.$browser = UA.browser; p.$device_type = UA.device;
    p.$screen_width = screen.width; p.$screen_height = screen.height; p.$viewport_width = window.innerWidth;
    p.$lib = 'dribit-web'; p.$lib_version = CFG.version;
    // the address without ?query and #hash (those can carry a progress code or a friend's code)
    p.$current_url = location.origin + location.pathname; p.$host = location.host; p.$pathname = location.pathname;
  }
  // ---------- 0.53: more of the analysis's measurement list (Jonathan 3.12: "איזה נתונים עוד אפשר להוסיף ותוסיף") ----------
  // Time to first value and activation within 24 hours: one event, first_value_completed, when the first lesson is
  // finished. min_since_first_open counts from the first open of the app (known only for people who started on 0.53+).
  function firstValue(l, s) {
    var ms = S.firstAt ? Date.now() - S.firstAt : null, min = ms != null && ms >= 0 ? Math.round(ms / 6000) / 10 : null;
    var in24 = min != null ? min <= 24 * 60 : null;
    track('first_value_completed', { value: 'lesson', lesson_id: l.id, min_since_first_open: min, within_24h: in24,
      time_band: min == null ? null : min < 5 ? '<5m' : min < 15 ? '5-15m' : min < 60 ? '15-60m' : min < 24 * 60 ? '1-24h' : '24h+',
      lesson_sec: Math.round((s.time || 0) / 1000), same_session: SESS ? SESS.n === 1 : null, sessions_before: S.opens || 0, active_days: S.seenDays || 0,
      $set_once: { first_value_day_n: daysBetween(S.firstDay, dayKey()), first_value_min: min, activated_within_24h: in24 } });
  }
  // ---------- 0.69.1: the value moment (plan 3.1, page 11 "רגע הערך": the aha = the person's own ₪ number) ----------
  // One event each time a personal ₪ number is on the screen, once per place per day: the lesson-1 personal step,
  // the discharge calculator, the release-grant calculator, and for people who came back the "אצלך" box and the money
  // card. Measurement only (nothing on the screen changes) and never the number itself. The person keeps the first
  // one ($set_once value_first_*), so D1 can be split by "saw a number of their own on day 0" in one query.
  function valueMoment(via, extra) {
    if (!S.share || !via) return;
    var today = dayKey(), v = S.vm && typeof S.vm === 'object' ? S.vm : { n: 0, days: 0 };
    if (v.last !== today) { v.last = today; v.vias = []; v.days = (v.days || 0) + 1; }
    if (!Array.isArray(v.vias)) v.vias = [];
    if (v.vias.indexOf(via) >= 0) return;
    var first = !v.first, dn = isDayKey(S.firstDay) ? daysBetween(S.firstDay, today) : null;
    var ms = S.firstAt ? Date.now() - S.firstAt : null, min = ms != null && ms >= 0 ? Math.round(ms / 6000) / 10 : null;
    v.vias.push(via); v.n = (v.n || 0) + 1;
    if (first) v.first = { via: via, day: today };
    S.vm = v; save();
    var p = { via: via, first_ever: first, first_today: v.vias.length === 1, value_days: v.days, value_n: v.n, min_since_first_open: min,
      $set: { value_last_day_n: dn, value_days: v.days } };
    if (first) p.$set_once = { value_first_via: via, value_first_day_n: dn, value_first_min: min };
    for (var k in extra || {}) p[k] = extra[k];
    track('value_moment', p);
  }
  // How old the material is when a question comes back (a review question in a lesson, a practice, the streak rescue):
  // days since its lesson was first finished. Right answers by this number = what people still know after 3 to 7 days,
  // next to the accuracy inside the lesson itself. Lessons finished before 0.53 have no day: null.
  function learnedAgo(q) {
    var r = q && q.lessonId && S.lessons[q.lessonId], d = r && isDayKey(r.day) ? daysBetween(r.day, dayKey()) : null;
    return { days: d, band: d == null ? null : d < 1 ? 'same_day' : d < 3 ? '1-2' : d < 8 ? '3-7' : '8+' };
  }
  // A tool opened again: S.tools.use keeps, per tool, how many times it was opened, the first and the last day, and on
  // how many days. tool_returned is sent once a day per tool, when the open before it was on an earlier day.
  function toolUse(id, from) {
    var U = S.tools.use = isRec(S.tools.use) ? S.tools.use : {}, today = dayKey();
    var u = U[id] || { n: 0, first: today, last: null, days: 0 };
    var back = isDayKey(u.last) && u.last !== today, since = isDayKey(u.last) ? daysBetween(u.last, today) : null;
    u.n++; if (u.last !== today) u.days++;
    u.last = today; U[id] = u; save();
    if (back) track('tool_returned', { tool_id: id, from: from || 'tools', open_n: u.n, tool_days: u.days, days_since_last: since,
      days_since_first: daysBetween(u.first, today), lessons_done: doneCount(), $set: { tools_returned: true } });
    return { open_n: u.n, tool_days: u.days, days_since_last: since };
  }
  // The lesson card (the sheet with "התחל שיעור") was opened: lesson_viewed. With lesson_started after it, this is how
  // many people who looked at a lesson went into it. state = what the card offered.
  function lessonViewed(l, state, from) {
    var cur = currentLesson();
    track('lesson_viewed', { lesson_id: l.id, unit_id: l.unit ? l.unit.id : null, lesson_order: LESSONS.indexOf(l) + 1, state: state, from: from || null,
      is_next: !!(cur && cur.id === l.id), lessons_done: doneCount(), first_ever: !doneCount() && !S.lessonStartedOnce });
  }
  // A partner's offer was really on the screen (not only drawn somewhere down the page): at least half of the card for
  // a second. Once per partner and place in a visit. partner_profile_viewed is sent when the profile is drawn, so it
  // also counts people who never scrolled down to the card; this one does not.
  var offerSeenKeys = {}, offerWatcher = null, offerTimers = {};
  function offerOnScreen(el) {
    if (!el || !el.isConnected || document.visibilityState === 'hidden') return false;
    if (sheetOpen && !el.closest('#sheet')) return false; // behind a popup
    var r = el.getBoundingClientRect(), vh = window.innerHeight || 0;
    if (!(r.height > 0) || !vh) return false;
    return Math.min(r.bottom, vh) - Math.max(r.top, 0) >= Math.min(r.height, vh) * 0.5;
  }
  function offerEl(id, place) {
    var all = document.querySelectorAll('.offer[data-id][data-place]');
    for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-id') === id && all[i].getAttribute('data-place') === place) return all[i];
    return null;
  }
  // 0.78: the question above the offers (config.partner.stand) by the same rule, once per place in a visit
  var standSeenKeys = {}, standWatcher = null, standTimers = {};
  function standWatch() {
    if (standWatcher) standWatcher.disconnect();
    var els = document.querySelectorAll('.stand[data-place]');
    if (!els.length) return;
    if (!standWatcher) standWatcher = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        var place = en.target.getAttribute('data-place'), key = place + '@' + (SESS ? SESS.n : 0);
        if (!en.isIntersecting || standSeenKeys[key] || standTimers[key] || !offerOnScreen(en.target)) return;
        standTimers[key] = setTimeout(function () {
          delete standTimers[key];
          var on = Array.prototype.some.call(document.querySelectorAll('.stand[data-place]'), function (x) { return x.getAttribute('data-place') === place && offerOnScreen(x); });
          if (standSeenKeys[key] || !on) return;
          standSeenKeys[key] = true;
          track('partner_stand_seen', { place: place, answered: S.stand ? S.stand.a : null, lessons_done: doneCount() });
        }, 1000);
      });
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    Array.prototype.forEach.call(els, function (el) { standWatcher.observe(el); });
  }
  function offersWatch() {
    if (!('IntersectionObserver' in window)) return;
    var els = document.querySelectorAll('.offer[data-id][data-place]');
    if (offerWatcher) offerWatcher.disconnect(); // the screen was redrawn: watch the cards that are there now
    standWatch();
    if (!els.length) return;
    if (!offerWatcher) offerWatcher = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        var id = en.target.getAttribute('data-id'), place = en.target.getAttribute('data-place'), key = id + '@' + place + '@' + (SESS ? SESS.n : 0);
        if (!en.isIntersecting || offerSeenKeys[key] || offerTimers[key] || !offerOnScreen(en.target)) return;
        // a second later the card that is on the page then is checked again (the screen may have been redrawn meanwhile)
        offerTimers[key] = setTimeout(function () {
          delete offerTimers[key];
          var el = offerEl(id, place);
          if (offerSeenKeys[key] || !offerOnScreen(el)) return;
          offerSeenKeys[key] = true;
          var all = Array.prototype.filter.call(document.querySelectorAll('.offer[data-id][data-place]'), function (x) { return x.getAttribute('data-place') === place; });
          track('partner_offer_seen', { partner_id: id, place: place, option_id: el.getAttribute('data-option') || null,
            position: all.indexOf(el) + 1, partners: all.length, lessons_done: doneCount(), $set: { partner_offer_seen: true } });
        }, 1000);
      });
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    Array.prototype.forEach.call(els, function (el) { offerWatcher.observe(el); });
  }
  // Back in the app after a tap on a partner's link: how long the person stayed on the partner's page. A few seconds
  // = looked and left; minutes = read, or started to open an account. Nothing about what they did there is known.
  var partnerOut = null;
  function partnerBack() {
    var o = partnerOut;
    if (!o) return;
    partnerOut = null;
    var sec = Math.round((Date.now() - o.at) / 1000);
    if (sec < 1 || sec > 6 * 3600) return;
    track('partner_link_returned', { partner_id: o.id, place: o.place, away_sec: sec, away_band: sec < 10 ? '<10s' : sec < 60 ? '10-60s' : sec < 300 ? '1-5m' : '5m+' });
  }

  // a new calendar day with the app open: the plainest return signal (day_n 1 = came back the next day)
  function markActiveDay(source) {
    var today = dayKey();
    if (S.seenLast === today) return;
    var gap = isDayKey(S.seenLast) ? daysBetween(S.seenLast, today) : null, seeded = false;
    // someone from before 0.41: start from the days they earned points on (a floor; days they only looked are unknown)
    if (!S.seenDays && isDayKey(S.firstDay) && S.firstDay !== today) {
      S.seenDays = Math.max(1, Object.keys(S.days || {}).filter(function (k) { return k !== today; }).length); seeded = true;
    }
    S.seenDays = (S.seenDays || 0) + 1; S.seenLast = today; save();
    var dn = isDayKey(S.firstDay) ? daysBetween(S.firstDay, today) : null;
    track('day_started', { source: source, gap_days: gap, returned: S.seenDays > 1, seeded: seeded, lessons_done_before: DATA ? doneCount() : null,
      streak_alive: currentStreak() > 0, reminders: !!(S.reminder && S.reminder.on), has_lesson_in_progress: !!S.inProgress,
      goal_due: !!(DATA && paGoalDue()), // 0.53: a goal from the personal step is waiting for its answer today
      $set: { active_days: S.seenDays, last_active_day: today, last_day_n: dn } });
    if (S.seenDays > 1) cameBackStart(gap, source); // 0.79.2
    // 0.60 (E21): the first open of a later day is a "return"; returnLand() picks it up once home is on the screen
    if (S.seenDays > 1) { retPending = { gap: gap, day: today }; try { sessionStorage.setItem(RET_KEY, today); } catch (e) { /* ignore */ } }
  }
  // ---------- 0.60: the screen people come back to, as an A/B test (config.returnLandTest, E21) ----------
  // Home asks nothing of a person who comes back. 'focus': the first open of a later day (for someone with
  // a finished lesson) opens the next lesson's card at once, "טוב שחזרת", one tap from starting, the way a tap on a
  // reminder already lands (reminderLand). A goal from yesterday still comes first, with nothing over it. 'base': home
  // as it was. Both arms send return_open (land: lesson | goal | weeks | base | push | none), so the test reads the share of
  // return days that end with a finished lesson. The flag also survives the reload of a new version (sessionStorage).
  var RET_KEY = 'dribit.retDay.v1', retPending = null;
  function returnLand() {
    var r = retPending;
    if (!r) { try { if (sessionStorage.getItem(RET_KEY) === dayKey()) r = { gap: null, day: dayKey() }; } catch (e) { /* ignore */ } }
    retPending = null;
    try { sessionStorage.removeItem(RET_KEY); } catch (e) { /* ignore */ }
    if (!r || !DATA) return false;
    // 0.88: the day after the calculator path: the app opens on lesson 1, with the person's own sum
    if (cpReturnDue()) {
      track('return_open', { land: 'calc_lesson', eligible: true, gap_days: r.gap, lessons_done_before: doneCount(), has_lesson_in_progress: !!S.inProgress, goal_due: false, status_set: !!S.status });
      if (OPEN_SOURCE === 'push' && !r.resume) return false; // a tap on the reminder: reminderLand opens it
      return cpReturn('return');
    }
    // someone who left before the status question meets it first (it fills home), so they are not part of the test
    // 0.76: the status question waits for the second lesson (statusLate), so home no longer needs it. The day after the
    // goal lands on the question itself, full screen ('full', landOpen), for everyone; the test is closed (share 1).
    var arm = abArm('ret'), cur = currentLesson(), ok = !!(cur && S.onboarded && doneCount() && (S.status || statusLate())), goal = ok && !!paGoalDue();
    var push = OPEN_SOURCE === 'push' && !r.resume;
    // 0.78 'follow': someone who tapped a partner's link two days or more ago is asked how it went, in place of the lesson
    // card of this open. Yesterday's goal and the day-after landing still come first.
    var fu = ok && !push && !goal && !landDue() && followDue();
    var dr = ok && !push && !goal && !landDue() && !fu && disRemDue(); // 0.89: the reminder they asked for
    var land = !ok ? 'none' : push ? 'push' : landDue() ? 'full' : goal ? 'goal' : fu ? 'follow' : dr ? 'discharge' : ok && paWeeksDue() ? 'weeks' : arm === 'focus' ? 'lesson' : 'base'; // weeks (0.74.1): its own button opens the lesson
    track('return_open', { land: land, eligible: ok, gap_days: r.gap, lessons_done_before: doneCount(), has_lesson_in_progress: !!S.inProgress, goal_due: goal, status_set: !!S.status });
    if (land === 'full') return landOpen('return');
    if (land === 'follow') {
      openAsked = true; // nothing else over home in this open
      setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) followSheet(); }, 500);
      return true;
    }
    if (land === 'discharge') {
      openAsked = true;
      setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) disRemSheet('open'); }, 500);
      return true;
    }
    if (land === 'push' || arm !== 'focus' || !ok) return false;
    openAsked = true; // nothing else over home in this open
    if (land === 'lesson') setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) previewSheet(cur.id, 'return'); }, 500);
    return true;
  }
  // 0.60 (E16): a new person in the 'value' arm meets the discharge calculator before the first lesson, once
  function valueFirstDue() {
    var t = toolInfo('left_at_discharge');
    return abArm('val') === 'value' && !hasProgress() && !S.onboarded && !JUMP && !!t && t.open && !toolSeen('left_at_discharge');
  }
  // since the address was opened (performance.now counts from the start of the page load)
  function loadMs() { try { return Math.round(performance.now()); } catch (e) { return Date.now() - BOOT_AT; } }
  // 0.69.1: in the App Store app the phone's answer (read at every open by nativeReminderSync); null until it was read
  function notifPermission() { try { return IS_NATIVE ? (nativePermRead ? nativePerm : S.np || null) : 'Notification' in window ? Notification.permission : 'unsupported'; } catch (e) { return null; } }
  // 0.69.1: the App Store app's permission was null on every event, so "reminders on" could not be told from "allowed
  // by the phone". After the phone answers: an event the first time and whenever the answer changed (Settings).
  var nativePermRead = false;
  function nativePermNoted() {
    nativePermRead = true;
    if (S.np === nativePerm) return;
    var before = S.np || null;
    S.np = nativePerm; save();
    track('notif_permission', { permission: nativePerm, before: before, changed: !!before, reminders_on: !!(S.reminder && S.reminder.on),
      show: nativeShow, quiet_planned: !!S.quiet, via: nativePermVia || 'phone', $set: { push_permission: nativePerm } });
  }
  function darkMode() { try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return null; } }
  function timeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { return null; } }
  // what PostHog keeps on the person: where they are now (for cohorts like "finished 3+ lessons", "home screen users")
  function personNow() {
    var o = { lessons_done: DATA ? doneCount() : null, xp: S.xp, user_level: levelIndex(S.xp) + 1, streak: currentStreak(), best_streak: S.bestStreak || 0,
      active_days: S.seenDays || 0, sessions: S.opens || 0, surface: surface(), app_version: CFG.version, push_permission: notifPermission(),
      reminders: !!(S.reminder && S.reminder.on), days_off: S.daysOff || 0, mistakes_open: Object.keys(S.mistakes || {}).filter(function (k) { return S.mistakes[k] > 0; }).length,
      answered_total: S.answered || 0, accuracy_total: S.answered ? Math.round(100 * (S.correct || 0) / S.answered) : null, sound: !!S.sound };
    if (o.push_permission == null && IS_NATIVE) { if (S.np) o.push_permission = S.np; else delete o.push_permission; } // 0.69.1: not read yet this open: keep the last answer, never wipe it
    return o;
  }
  function openSet() {
    var o = personNow();
    o.status = S.status; o.goal_xp = S.goalXp; o.standalone = isStandalone(); o.start_unit_id = S.startUnit;
    if (S.acq) { o.acquisition_source = S.acq.s; o.acquisition_detail = S.acq.d || null; }
    if (skinList().length) { o.skin = activeSkin(); o.skins_open = skinsOpenCount(); }
    o.dark_mode = darkMode(); o.time_zone = timeZone();
    if (CHG) o.join_wave = joinWave(); // 0.79.2
    return o;
  }
  // screens people move between: PostHog's Paths and "screen views" read $screen and $screen_name
  var lastScreen = null, lastScreenAt = 0;
  function trackScreen() {
    var name = screenName();
    if (name === lastScreen) return;
    var now = Date.now(), prev = lastScreen;
    lastScreen = name;
    if (SESS) SESS.screens++;
    track('$screen', { $screen_name: name, prev_screen: prev, prev_sec: prev ? Math.round((now - lastScreenAt) / 1000) : null,
      lesson_id: session && session.lesson && (view === 'lesson' || view === 'done') ? session.lesson.id : null });
    lastScreenAt = now;
  }
  // popups: which one (the button that opened it, or 'auto' for one the app opened by itself) and how long it stayed
  var lastAct = null, lastActAt = 0, sheetInfo = null;
  function sheetOpened(inner) {
    var m = /class="([\w-]+)/.exec(inner || ''), kind = m ? m[1] : null;
    if (kind === 'eyebrow') { var m2 = /class="eyebrow ([\w-]+)/.exec(inner || ''); kind = m2 ? m2[1] : (/<h3>/.test(inner) ? 'card' : kind); }
    var by = Date.now() - lastActAt < 1200 ? lastAct : 'auto';
    sheetInfo = { by: by, kind: kind, at: Date.now() };
    track('sheet_opened', { sheet: by, kind: kind });
  }
  function sheetClosed() {
    if (!sheetInfo) return;
    var si = sheetInfo; sheetInfo = null;
    track('sheet_closed', { sheet: si.by, kind: si.kind, sec: Math.round((Date.now() - si.at) / 1000), closed_by: Date.now() - lastActAt < 1200 ? lastAct : 'other' });
  }

  // ---------- Team devices (0.28.1) ----------
  // Jonathan and Nehorai use the app too. A device they mark sends team_device { on }, and tools/team.js leaves every
  // person whose last team_device is on (and the dribit.app visits that opened the app there) out of the reports.
  // The mark covers the device's whole history, because the reports drop the person, not only new events.
  function setTeam(on, how) {
    if (S.team === on) return false;
    S.team = on; save();
    track('team_device', { on: on, how: how, $set: { team: on } });
    flush();
    return true;
  }
  var verTaps = [];
  function versionTap() {
    var now = Date.now();
    verTaps = verTaps.filter(function (t) { return now - t < 4000; }).concat(now);
    if (verTaps.length < 7) return;
    verTaps = [];
    setTeam(!S.team, 'version_taps');
    render();
    toast(S.team ? ICON.check + '<b>מכשיר צוות</b><span>לא נספר בנתונים, והכול פתוח: שיעורים, כלים, צבעים, תיק מסחר וסוללה</span>' : '<b>הסימון בוטל</b><span>המכשיר נספר שוב בנתונים</span>', 'info', 3500);
  }

  // ---------- Sound and effects ----------
  var actx = null;
  function audio() {
    if (!S.sound) return null;
    try {
      // 0.59: iPhone (iOS 17+): sounds mix with the person's music instead of stopping it, and the silent switch mutes them
      try { if (navigator.audioSession && navigator.audioSession.type !== 'ambient') navigator.audioSession.type = 'ambient'; } catch (e) { /* older phones */ }
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch (e) { return null; }
  }
  // 0.59 (Jonathan, 10.12: "הסאונד בדיליי"): a sound asked for while the audio is still waking up (the first one after the
  // app opens) is played the moment it is running, timed from then, instead of being queued on a clock that has not
  // started yet and coming out late or in a bunch. If it never wakes up (no tap yet on iPhone) the sound is skipped.
  function whenRunning(a, fn) {
    try { a.resume().then(function () { if (a.state === 'running') fn(); }, function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }
  function note(freq, at, dur, type, vol, slideTo) {
    var a = audio();
    if (!a) return;
    if (a.state !== 'running') { var args = arguments; whenRunning(a, function () { note.apply(null, args); }); return; }
    try {
      var t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) { /* no audio */ }
  }
  // p: the vibration pattern (Android). kind: the matching tap in the iPhone app, where web pages cannot vibrate.
  function buzz(p, kind) {
    try {
      if (!S.sound) return;
      if (IS_NATIVE) nativeCall('haptic', { type: kind || 'light' }).catch(function () { /* ignore */ });
      else if (navigator.vibrate) navigator.vibrate(p);
    } catch (e) { /* ignore */ }
  }
  var sfx = {
    tap: function () { note(640, 0, 0.05, 'sine', 0.05); },
    right: function (combo) {
      if (fxRich()) return fxSfx.right(combo);
      var up = Math.min(combo || 0, 8) * 25;
      note(784 + up, 0, 0.1, 'triangle', 0.16);
      note(1175 + up, 0.08, 0.16, 'triangle', 0.15);
      note(2350 + up, 0.17, 0.12, 'sine', 0.05);
      buzz(18, 'light');
    },
    wrong: function () { if (fxRich()) return fxSfx.wrong(); note(220, 0, 0.14, 'square', 0.05, 180); note(160, 0.12, 0.22, 'square', 0.05, 120); buzz([40, 30, 40], 'error'); },
    // step: which pair of a matching question this is, every pair rings higher than the one before
    pair: function (step) { if (step && fxRich()) return fxSfx.pair(step); note(988, 0, 0.08, 'triangle', 0.12); note(1319, 0.06, 0.1, 'triangle', 0.1); },
    combo: function (n) {
      [523, 659, 784, 1047, 1319, 1568].slice(0, Math.min(6, 2 + Math.floor(n / 2))).forEach(function (f, i) { note(f, i * 0.07, 0.13, 'square', 0.045); });
    },
    coin: function () { note(1568, 0, 0.05, 'square', 0.03); note(2093, 0.035, 0.07, 'square', 0.028); },
    done: function () {
      [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]].forEach(function (x) { note(x[0], x[1], 0.24, 'triangle', 0.15); });
      [1047, 1319, 1568].forEach(function (f) { note(f, 0.5, 0.6, 'sine', 0.05); });
      buzz([30, 40, 30], 'success');
    },
    level: function () {
      [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach(function (f, i) { note(f, i * 0.09, 0.2, 'triangle', 0.14); });
      [1047, 1319, 1568, 2093].forEach(function (f) { note(f, 0.8, 1, 'sine', 0.05); });
      buzz([40, 50, 40, 50, 90], 'success');
    },
    streak: function () { note(300, 0, 0.35, 'sawtooth', 0.035, 900); note(900, 0.3, 0.3, 'triangle', 0.1, 1300); }
  };

  // ---------- 0.59: a fuller "you got it" moment, as an A/B test ----------
  // Jonathan, 10.12 ("צליל או אפקט כשמישהו עונה תשובה נכונה, משהו שנותן תחושה של הצלחה"), first raised by Nehorai on 9.12.
  // Half the people (sticky by their anonymous id, config.answerFx) get 'rich': a bell "ka-ching" that climbs with the
  // run of right answers, a ring and a shine on the right answer, a bigger burst, coins that fly into the progress bar,
  // the iPhone's success tap and a "3 ברצף!" banner. The other half keep the effects of 0.42 ('base'), so the D1 of
  // 0.56.0 can still be read on them. Every event carries fx = 'rich' | 'base'.
  // ?fx=rich or ?fx=base pins this device (for checking); team devices see 'rich' unless pinned.
  var FXC = CFG.answerFx || {};
  var fxCached = null;
  function fxGroup() {
    if (fxCached) return fxCached;
    var pin = null;
    try {
      var m = /[?&]fx=(rich|base)\b/.exec(location.search || '');
      if (m) localStorage.setItem('dribit-fx', m[1]);
      pin = localStorage.getItem('dribit-fx');
    } catch (e) { /* private mode */ }
    if (pin === 'rich' || pin === 'base') return (fxCached = pin);
    if (!FXC.enabled) return (fxCached = 'base');
    if (S.team) return 'rich'; // not cached: the team mark can be switched off
    if (!S.uid) return 'base';
    var k = String(S.uid) + ':' + (FXC.key || 'fx1'), h = 2166136261;
    for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (fxCached = (h % 1000) / 1000 < (FXC.share != null ? +FXC.share : 0.5) ? 'rich' : 'base');
  }
  function fxRich() { return fxGroup() === 'rich'; }

  // a soft echo that makes the bell ring a little (one per audio context)
  var fxOut = null;
  function fxBus(a) {
    if (fxOut && fxOut.ctx === a) return fxOut.node;
    try {
      var dry = a.createGain(), wet = a.createGain(), d = a.createDelay(0.5), fb = a.createGain(), lp = a.createBiquadFilter();
      d.delayTime.value = 0.105; fb.gain.value = 0.24; wet.gain.value = 0.2; lp.type = 'lowpass'; lp.frequency.value = 5200;
      dry.connect(a.destination); dry.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); wet.connect(a.destination);
      fxOut = { ctx: a, node: dry };
      return dry;
    } catch (e) { return a.destination; }
  }
  // a bell: the note, a slightly wide octave that shimmers and a faint metallic partial (like a coin on a counter)
  function bell(freq, at, dur, vol) {
    var a = audio();
    if (!a) return;
    if (a.state !== 'running') { var args = arguments; whenRunning(a, function () { bell.apply(null, args); }); return; }
    try {
      var out = fxBus(a), t = a.currentTime + at;
      [[1, 1, 'sine'], [2.005, 0.32, 'sine'], [3.01, 0.08, 'triangle']].forEach(function (p) {
        var o = a.createOscillator(), g = a.createGain(), d = dur / (p[0] > 1 ? 1.6 : 1);
        o.type = p[2];
        o.frequency.setValueAtTime(freq * p[0], t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol * p[1], t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + d + 0.03);
      });
    } catch (e) { /* no audio */ }
  }
  // a soft, round tone through a low-pass filter (the wrong answer: a gentle "hmm", never a buzzer)
  function soft(freq, at, dur, vol, slideTo) {
    var a = audio();
    if (!a) return;
    if (a.state !== 'running') { var args = arguments; whenRunning(a, function () { soft.apply(null, args); }); return; }
    try {
      var t = a.currentTime + at, o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter();
      o.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 900;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) { /* no audio */ }
  }
  var semi = function (f, n) { return f * Math.pow(2, n / 12); };
  var fxSfx = {
    // two rising bell notes (a fifth); every right answer in a row lifts them a semitone, up to 7
    right: function (combo) {
      var up = Math.max(0, Math.min((combo || 1) - 1, 7)), f = semi(1046.5, up);
      bell(f / 2, 0, 0.18, 0.05);
      bell(f, 0, 0.16, 0.17);
      bell(f * 1.5, 0.085, 0.5, 0.15);
      buzz([12, 60, 22], 'success');
    },
    wrong: function () { soft(311, 0, 0.18, 0.12, 290); soft(233, 0.15, 0.32, 0.11, 208); buzz(45, 'warning'); },
    combo: function (n) {
      var top = n >= 8 ? 5 : n >= 5 ? 4 : 3;
      [0, 4, 7, 12, 16].slice(0, top + 1).forEach(function (s, i) { bell(semi(1046.5, s), i * 0.065, 0.32, 0.1); });
      bell(semi(1046.5, 24), (top + 1) * 0.065, 0.6, 0.05);
      buzz([18, 50, 18, 50, 36], 'heavy');
    },
    pair: function (n) {
      var f = semi(784, [0, 4, 7, 9, 12][Math.min(n, 5) - 1]);
      bell(f, 0, 0.16, 0.14); bell(f * 1.5, 0.07, 0.36, 0.11);
      buzz([10, 40, 14], 'light');
    },
    // all the pairs are found: a run up the chord, also after a miss on the way (the last tap was a right one)
    pairsDone: function () { [0, 4, 7, 12].forEach(function (s, i) { bell(semi(784, s), i * 0.07, 0.34, 0.11); }); buzz([14, 50, 20], 'success'); },
    coin: function (i) { bell(semi(2637, (i || 0) * 2), 0, 0.09, 0.035); }
  };

  // a ring that spreads out from the right answer and a light that sweeps across it
  function fxRing(el) {
    var r = el.getBoundingClientRect(), cs = getComputedStyle(el), rad = cs.borderTopLeftRadius || '16px';
    var box = function (cls) {
      var d = document.createElement('div');
      d.className = cls;
      d.style.left = r.left + 'px'; d.style.top = r.top + 'px'; d.style.width = r.width + 'px'; d.style.height = r.height + 'px'; d.style.borderRadius = rad;
      document.body.appendChild(d);
      return d;
    };
    var ring = box('fx-ring'), shine = box('fx-shine');
    shine.innerHTML = '<i></i>';
    setTimeout(function () { ring.remove(); shine.remove(); }, 900);
  }
  // a burst of coins, stars and confetti that flies out and falls a little
  function fxBurst(x, y, n, colors, spread) {
    var w = document.createElement('div');
    w.className = 'fx-burst';
    w.style.left = x + 'px'; w.style.top = y + 'px';
    document.body.appendChild(w);
    for (var i = 0; i < n; i++) {
      var p = document.createElement('i'), shape = ['coin', 'star', 'bit'][i % 3];
      p.className = shape;
      p.style.setProperty('--c', 'var(' + colors[i % colors.length] + ')');
      w.appendChild(p);
      var a = (i / n) * Math.PI * 2 + Math.random() * 0.5, d = (spread || 70) * (0.65 + Math.random() * 0.6);
      var dx = Math.cos(a) * d, dy = Math.sin(a) * d * 0.8, rot = (Math.random() - 0.5) * 540;
      if (p.animate) {
        p.animate([
          { transform: 'translate(-50%,-50%) translate(0,0) rotate(0deg) scale(.4)', opacity: 1 },
          { transform: 'translate(-50%,-50%) translate(' + dx + 'px,' + dy + 'px) rotate(' + rot / 2 + 'deg) scale(1)', opacity: 1, offset: 0.55 },
          { transform: 'translate(-50%,-50%) translate(' + dx * 1.15 + 'px,' + (dy + 36) + 'px) rotate(' + rot + 'deg) scale(.5)', opacity: 0 }
        ], { duration: 760 + Math.random() * 260, easing: 'cubic-bezier(.15,.75,.35,1)', fill: 'forwards' });
      }
    }
    setTimeout(function () { w.remove(); }, 1150);
  }
  // coins fly from the right answer into the end of the progress bar, which gulps each one
  function fxCoins(from, gain) {
    var bar = root.querySelector('.player-top .progress'), fill = bar && bar.querySelector('i');
    if (!bar || !fill) return;
    var s = center(from), br = bar.getBoundingClientRect(), fr = fill.getBoundingClientRect();
    var rtl = getComputedStyle(bar).direction === 'rtl';
    var tx = fr.width > 4 ? (rtl ? fr.left + 6 : fr.right - 6) : (rtl ? br.right - 8 : br.left + 8), ty = br.top + br.height / 2;
    var count = 3;
    for (var i = 0; i < count; i++) {
      (function (i) {
        var c = document.createElement('div');
        c.className = 'fx-coin';
        c.innerHTML = ICON.coin;
        document.body.appendChild(c);
        var sx = s.x + (i - 1) * 26, sy = s.y, mx = (sx + tx) / 2 + (i - 1) * 30, my = Math.min(sy, ty) - 40 - i * 10;
        var anim = c.animate ? c.animate([
          { transform: 'translate(' + sx + 'px,' + sy + 'px) translate(-50%,-50%) scale(.3)', opacity: 0 },
          { transform: 'translate(' + sx + 'px,' + (sy - 26) + 'px) translate(-50%,-50%) scale(1.15)', opacity: 1, offset: 0.22 },
          { transform: 'translate(' + mx + 'px,' + my + 'px) translate(-50%,-50%) scale(.95)', opacity: 1, offset: 0.62 },
          { transform: 'translate(' + tx + 'px,' + ty + 'px) translate(-50%,-50%) scale(.45)', opacity: 0.9 }
        ], { duration: 540, delay: 60 + i * 70, easing: 'cubic-bezier(.45,0,.55,1)', fill: 'both' }) : null;
        var land = function () {
          c.remove();
          if (!bar.isConnected) return;
          fxSfx.coin(i);
          bar.classList.remove('gulp'); void bar.offsetWidth; bar.classList.add('gulp');
          if (i === count - 1 && gain) {
            var f = document.createElement('div');
            f.className = 'float-pts fx-pts'; f.textContent = '+' + gain;
            f.style.left = tx + 'px'; f.style.top = (ty + 22) + 'px';
            document.body.appendChild(f);
            setTimeout(function () { f.remove(); }, 1100);
          }
        };
        if (anim) anim.onfinish = land; else setTimeout(land, 620);
      })(i);
    }
  }
  // matching (Jonathan 23.12, "תעשה את זה יותר אפקטים"): a line of light joins the two tiles, and both of them pop
  function fxPair(i) {
    var a = root.querySelector('.tile-btn[data-side="a"][data-i="' + i + '"]'), b = root.querySelector('.tile-btn[data-side="b"][data-i="' + i + '"]');
    if (!a || !b || reducedMotion() || !fxRich()) return;
    [a, b].forEach(function (el) { el.classList.add('pop'); fxRing(el); });
    var p = center(a), q = center(b), w = document.createElement('div'), d = 'M' + p.x + ' ' + p.y + ' Q' + (p.x + q.x) / 2 + ' ' + (Math.min(p.y, q.y) - 26) + ' ' + q.x + ' ' + q.y;
    w.className = 'fx-link';
    w.innerHTML = '<svg><path class="glow" pathLength="1" d="' + d + '"/><path pathLength="1" d="' + d + '"/></svg>';
    document.body.appendChild(w);
    setTimeout(function () { fxBurst(q.x, q.y, 10, ['--gold', '--ok', '--flame'], 58); }, 170);
    setTimeout(function () { w.remove(); }, 800);
  }
  // the whole board is done: the pairs jump one after the other, each with its own sparks
  function fxBoard(st) {
    if (reducedMotion() || !fxRich()) return;
    var near = st.near;
    root.querySelectorAll('.match .col:first-child .tile-btn').forEach(function (el, i) {
      setTimeout(function () {
        if (!el.isConnected) return;
        var c = center(el.closest('.match')), y = center(el).y;
        fxBurst(c.x, y, near ? 9 : 14, near ? ['--gold', '--flame', '--gold'] : ['--gold', '--ok', '--flame', '--q-accent'], near ? 80 : 120);
      }, 120 + i * 130);
    });
  }
  function fxComboBanner(n) {
    var old = document.querySelector('.fx-combo');
    if (old) old.remove();
    var b = document.createElement('div'), sub = n >= 8 ? 'בלתי ניתן לעצירה' : n >= 5 ? 'על הגל' : 'ממשיכים ככה';
    b.className = 'fx-combo' + (n >= 5 ? ' hot' : '');
    b.setAttribute('role', 'status');
    b.innerHTML = '<span class="fl">' + ICON.flame + '</span><b>' + n + ' ברצף!</b><span class="sub">' + sub + '</span>';
    document.body.appendChild(b);
    var g = document.createElement('div');
    g.className = 'fx-glow';
    document.body.appendChild(g);
    setTimeout(function () {
      if (!reducedMotion()) { var c = center(b); fxBurst(c.x, c.y, 14, ['--flame', '--gold', '--flame'], 90); }
    }, 120);
    setTimeout(function () { b.classList.add('out'); }, 1500);
    setTimeout(function () { b.remove(); g.remove(); }, 1900);
  }
  function celebrateRich(st) {
    if (st.q.type === 'match' && (st.right || st.near)) fxBoard(st);
    if (!st.right) return;
    var target = root.querySelector('.opt.right') || root.querySelector('.num-wrap.right') || root.querySelector('.order-slots') ||
      root.querySelector('.match') || root.querySelector('.verdict .badge');
    var milestone = [3, 5, 8, 12, 20].indexOf(session.combo) >= 0, comboNow = session.combo;
    if (target && !reducedMotion()) {
      var c = center(target);
      if (st.q.type !== 'match') fxRing(target); // a matching board has its own sparks, row by row
      if (st.q.type !== 'match') fxBurst(c.x, c.y, 18, ['--gold', '--ok', '--flame', '--q-accent', '--gold'], Math.min(110, target.getBoundingClientRect().width / 3));
      if (st.gain) fxCoins(target, st.gain);
    } else if (st.gain) floatText(target, '+' + st.gain);
    if (milestone) {
      setTimeout(function () { fxSfx.combo(comboNow); }, 420);
      setTimeout(function () { fxComboBanner(comboNow); }, 380);
    }
  }
  // which answers count for the test: the first one a person answers in each group, with the group as a person property
  function fxNoteFirst() {
    try {
      if (localStorage.getItem('dribit-fx-sent')) return;
      localStorage.setItem('dribit-fx-sent', '1');
    } catch (e) { return; }
    track('fx_assigned', { fx_share: FXC.share != null ? +FXC.share : 0.5, $set_once: { fx_group: fxGroup() } });
  }

  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function floatText(el, text) {
    if (!el) return;
    var c = center(el), s = document.createElement('div');
    s.className = 'float-pts';
    s.textContent = text;
    s.style.left = c.x + 'px'; s.style.top = c.y + 'px';
    document.body.appendChild(s);
    setTimeout(function () { s.remove(); }, 1100);
    return s;
  }
  function burst(el) {
    if (!el || reducedMotion()) return;
    var c = center(el), w = document.createElement('div');
    w.className = 'burst';
    w.style.left = c.x + 'px'; w.style.top = c.y + 'px';
    var html = '';
    for (var i = 0; i < 14; i++) {
      html += '<i style="--a:' + Math.round(i * 360 / 14 + Math.random() * 12) + 'deg;--d:' + Math.round(48 + Math.random() * 46) + 'px;--c:var(' + ['--gold', '--ok', '--flame', '--q-accent'][i % 4] + ')"></i>';
    }
    w.innerHTML = html;
    document.body.appendChild(w);
    setTimeout(function () { w.remove(); }, 900);
  }
  function toast(html, cls, ms) {
    ms = ms || 1700;
    var old = document.querySelector('.toast');
    if (old) old.remove();
    var t = document.createElement('div');
    t.className = 'toast' + (cls ? ' ' + cls : '');
    t.setAttribute('role', 'status');
    t.innerHTML = String(html).replace(/<\/b><span>/g, '</b> <span>');
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('out'); }, ms);
    setTimeout(function () { t.remove(); }, ms + 400);
  }

  // ---------- Rendering ----------
  var root, view = 'home', session = null, sheetOpen = false, notesId = null;
  var deferredInstall = null, pendingReload = false, pushBusy = false;
  // how the app was opened: source 'homescreen' (the installed icon), 'push' (a tap on the reminder), 'ics' (a calendar
  // reminder) or 'link'; ref (an invite link carries ref=share); kind (which reminder, when a message says)
  function openParams() {
    var q = location.search || '';
    var get = function (k) { var m = new RegExp('[?&]' + k + '=([\\w-]+)').exec(q); return m ? m[1] : null; };
    var ref = get('ref');
    var lp = get('lp'); // 0.24: the dribit.app visit that opened the app (landing-5), so the two can be matched
    var go = get('go');
    // 0.31: r = a friend's personal invite code, g = a group code (both 4 to 8 letters and digits)
    var code = function (k) { var v = (get(k) || '').toUpperCase(); return /^[A-Z0-9]{4,8}$/.test(v) ? v : null; };
    return { source: get('source') || 'link', ref: ref && ref.length <= 40 ? ref : null, kind: get('kind'), lp: lp && lp.length <= 64 ? lp : null, go: go && go.length <= 20 ? go : null, r: code('r'), g: code('g') };
  }
  // the same address loaded again in the same tab is not a new open: source 'update' (a reload the app made for a new
  // version) or 'reload' (pull to refresh, the phone reloading the app), with no ref or kind. The address itself keeps
  // its parameters: a friend who moves from WhatsApp's browser to Safari still brings ?ref=share.
  var RELOAD_KIND = (function () {
    try {
      var here = String(location.href).split('#')[0];
      var upd = sessionStorage.getItem('dribit.reload'), seen = sessionStorage.getItem('dribit.opened');
      sessionStorage.removeItem('dribit.reload');
      sessionStorage.setItem('dribit.opened', here);
      return upd === '1' ? 'update' : seen === here ? 'reload' : null;
    } catch (e) { return null; }
  })();
  var OPEN = RELOAD_KIND ? { source: RELOAD_KIND, ref: null, kind: null, lp: null, go: null, r: null, g: null } : openParams(), OPEN_SOURCE = OPEN.source, OPEN_REF = OPEN.ref, OPEN_KIND = OPEN.kind;
  function reloadForUpdate() {
    try {
      sessionStorage.setItem('dribit.reload', '1');
      if (openAsked) sessionStorage.setItem('dribit.asked', '1'); // the popup of this open already showed
    } catch (e) { /* ignore */ }
    location.reload();
  }

  // ---------- Browser history ----------
  // Home is the root entry. Any other view, and any open sheet, is one entry above it, so the phone's
  // back button (or the browser's) returns to home or closes the sheet, and forward re-enters the view.
  var HIST = (function () { try { return !!(window.history && history.pushState); } catch (e) { return false; } })();
  var histDepth = 0, topIsSheet = false, ignorePops = 0;
  function histPush(state) {
    if (!HIST) return;
    state.depth = histDepth + 1;
    try { history.pushState(state, ''); histDepth++; } catch (e) { /* ignore */ }
  }
  function histReplace(state) {
    if (!HIST) return;
    state.depth = histDepth;
    try { history.replaceState(state, ''); } catch (e) { /* ignore */ }
  }
  function histBack(n) {
    if (!HIST || n <= 0) return;
    histDepth -= n;
    ignorePops++;
    try { history.go(-n); } catch (e) { ignorePops--; }
  }
  function histEnter(state) {
    // a view sits one entry above home (a second view replaces the first, and a view opened from a sheet
    // takes the sheet's entry); a sheet always gets an entry of its own, so back closes just the sheet
    if (state.sheet || histDepth === 0) histPush(state); else histReplace(state);
    topIsSheet = !!state.sheet;
  }
  // ---------- 0.50: a lesson left in the middle (lesson_abandoned, with the screen it stopped on) ----------
  // Sent once for each time a lesson is left: at once when the person leaves it by a button (reason 'quit', 'back'...), or at the
  // next open when a lesson from an earlier visit is still waiting (reason 'left': the app was closed or put away in the
  // middle). Someone who leaves and never opens the app again cannot send it, so tools/users-check.js also reads the
  // last step_viewed of every lesson that was started and not finished.
  function abandonedCheck(reason) {
    var ip = S.inProgress;
    if (!ip || ip.ab || ip.held || !ip.lessonId || !Array.isArray(ip.steps)) return; // held (0.76): never started, so never abandoned
    if (!reason && view === 'lesson' && session) return; // on the screen right now: not left
    var l = BY_ID[ip.lessonId], st = ip.steps[ip.idx] || {}, n = ip.steps.length;
    var hrs = ip.savedAt ? Math.max(0, Math.round((Date.now() - ip.savedAt) / 36e5 * 10) / 10) : null;
    ip.ab = true; save();
    track('lesson_abandoned', { lesson_id: ip.lessonId, lesson_order: l ? LESSONS.indexOf(l) + 1 : null, unit_id: l && l.unit ? l.unit.id : null,
      step_index: ip.idx, step_count: n, step_kind: st.k === 's' ? 'screen' : 'question', question_id: st.k === 'q' ? st.id || null : null,
      pct: n ? Math.round(100 * ip.idx / n) : null, reason: reason || 'left', hours_since: reason ? 0 : hrs,
      same_day: ip.savedAt ? dayKey(new Date(ip.savedAt)) === dayKey() : null, first_time: !isDone(ip.lessonId), lesson_sec: Math.round((ip.activeMs || 0) / 1000) });
  }
  function leaveSession(reason) {
    if (!session) return;
    if (session.mode === 'lesson' && session.held) snapshot(); // 0.76: opened by itself and never touched: not a lesson that was left
    else if (session.mode === 'lesson') {
      snapshot();
      abandonedCheck(reason || 'quit');
      track('lesson_exited', { lesson_id: session.lesson.id, step_index: session.idx, step_count: stepCount(), step_kind: step().kind === 'screen' ? 'screen' : 'question', reason: reason,
        question_id: step().q ? step().q.id : null, screen_id: step().kind === 'screen' && step().s ? (step().s.id || null) : null, lesson_sec: Math.round(elapsed() / 1000),
        step_sec: session.stepAt != null ? Math.round((elapsed() - session.stepAt) / 1000) : null, wrong_so_far: session.wrong || 0,
        pct: stepCount() ? Math.round(100 * session.idx / stepCount()) : null, first_time: !isDone(session.lesson.id) });
    } else if (session.mode === 'calc') { // 0.88
      var cst = step() || {};
      track('calc_path_exited', { step_index: session.idx, step_count: stepCount(), step_kind: cst.kind === 'screen' ? 'screen' : 'question', question_id: cst.q ? cst.q.id : null,
        answered: session.steps.filter(function (x) { return x.kind === 'q' && x.checked; }).length, reason: reason, sec: Math.round(elapsed() / 1000), place: session.from || null });
    } else track(session.mode === 'skip' ? 'skip_test_exited' : session.mode + '_exited', { step_index: session.idx, step_count: stepCount(), reason: reason, sec: Math.round(elapsed() / 1000), wrong_so_far: session.wrong || 0,
      unit_id: session.unit ? session.unit.id : undefined });
    clockStop();
    session = null;
  }
  function onPop(e) {
    if (ignorePops > 0) {
      ignorePops--;
      // a sheet closed on home: a new version that waited for it loads now (the history step is done)
      if (!ignorePops && pendingReload && !pushBusy && view === 'home' && !sheetOpen) reloadForUpdate();
      return;
    }
    var st = (e && e.state) || {};
    histDepth = st.depth || 0;
    topIsSheet = false; // a sheet entry reached by forward shows its view without the sheet
    if (sheetOpen) closeSheet(true);
    if (!inApp()) { render(); window.scrollTo(0, 0); return; }
    var v = st.view || 'home';
    if (v === 'notes' && !(notesId && BY_ID[notesId])) v = 'home';
    if ((v === 'lesson' || v === 'done') && !session) v = 'home';
    if (v === 'sim' && !sim) v = 'home';
    if (v === 'land' && !landS) v = 'home'; // 0.76: the day-after screen and the status question are not come back to by "forward"
    if (v === 'status' && (S.status || !doneCount() || !statusLate())) v = 'home';
    if (v === view) return; // only a sheet was closed
    // 0.71.4: the phone's own back from a group goes to the friends screen, like the arrow there, and not all the way home
    if (view === 'group' && v === 'home' && socTab()) { v = 'friends'; histPush({ view: v }); }
    var bc = view === 'lesson' ? exitCtx() : null; // 0.74.1: the phone's own back out of the first lesson gets the reminder offer too
    if (view === 'lesson' && session) leaveSession('back');
    if (view === 'sim') simLeave('back');
    if (view === 'done') session = null;
    if (view === 'land') landLeft('back');
    if (view === 'status') chainPending = false;
    viewIn = true;
    view = v;
    if (pendingReload && !pushBusy && v !== 'lesson' && v !== 'done') { reloadForUpdate(); return; }
    render();
    if (v !== 'home') window.scrollTo(0, 0); else { maybeAsk(); if (bc) setTimeout(function () { exitRemSheet(bc); }, 60); }
  }

  function setView(v) {
    if (v !== view) viewIn = true;
    view = v;
    if (v !== 'land') landS = null; // 0.76: the day-after screen is left for good
    closeSheet(true);
    if (v === 'home') { topIsSheet = false; histBack(histDepth); } else histEnter({ view: v });
    if (pendingReload && !pushBusy && v !== 'lesson' && v !== 'done' && v !== 'sim' && v !== 'land' && v !== 'status') { reloadForUpdate(); return; }
    render();
    if (v !== 'home') window.scrollTo(0, 0); else maybeAsk();
  }

  // 0.42: a new screen fades in (styles.css #app.view-in); set by setView and the back button, not by taps inside a screen
  var viewIn = false, viewInT = null;
  function render() {
    var vin = viewIn;
    viewIn = false;
    renderInner();
    if (vin && root && !reducedMotion()) {
      root.classList.remove('view-in'); void root.offsetWidth; root.classList.add('view-in');
      clearTimeout(viewInT);
      viewInT = setTimeout(function () { root.classList.remove('view-in'); }, 1500);
    }
    try { trackScreen(); } catch (e) { /* ignore */ }
    try { offersWatch(); } catch (e) { /* ignore */ }
  }
  function renderInner() {
    if (tour && TOUR_IDS.indexOf(view) < 0) tourEnd('left');
    if (S.onboarded && view === 'lesson' && session) { root.innerHTML = renderPlayer(); afterPlayerRender(); return; }
    if (S.onboarded && view === 'done' && session) { root.innerHTML = renderDone(); return; }
    if (view === 'sim' && sim) { root.innerHTML = renderSim(); afterSimRender(); return; }
    // 0.76: the day after the goal (a question left on the screen past midnight is no longer today's: home)
    if (view === 'land' && landS && (landS.state !== 'goal' || landDue())) { root.innerHTML = renderLand(); return; }
    // 0.22: before the first finished lesson, one screen with one button; then the status question, once.
    // 0.29: by default that first screen is home itself (HOME_FIRST), and the status question still waits for lesson 1
    // 0.76: with config.tomorrow.statusLate the status question no longer fills home after lesson 1. It is a screen of its
    // own (view 'status') that comes when the second lesson is about to start (startLesson, chainGo).
    var fresh = !doneCount();
    if (!HOME_FIRST && (!S.onboarded || fresh)) { root.innerHTML = renderStart(); startShown(); return; }
    if (!fresh && !S.status && (view === 'status' || !statusLate())) { root.innerHTML = renderStatusPick(); return; }
    if (view === 'status' || view === 'land') view = 'home'; // nothing left to ask there
    if (view === 'notes' && notesId && BY_ID[notesId]) { root.innerHTML = renderNotes(BY_ID[notesId]); return; }
    var body = view === 'practice' ? renderPractice() : view === 'missions' && MISSIONS_ON ? renderMissions()
      : view === 'profile' ? renderProfile() : view === 'tools' && toolsTab() ? renderTools()
      : view === 'friends' && socTab() ? renderFriends() : view === 'group' && socTab() && socGroup ? renderGroup() : renderPath();
    root.innerHTML = renderTopbar() + '<main class="screen gutter">' + body + '</main>' + renderLegalBar() + renderNav();
    if (view === 'home') { revealCurrent(); homeDrawn = true; }
    homeAnims();
    if (view === 'home' && offToast && !sheetOpen) showOffToast();
    tourAfterRender();
    if (socReward && !sheetOpen) socShowSoon(); // a friend's reward that arrived during a lesson
    if (fresh) startShown(); // the first screen of a new person: how long until a lesson starts
  }
  // 0.42: after a lesson or a passed skip test, the path plays what changed (styles.css .just-done / .just-open), and
  // the points in the top bar count up to the new total
  var mapAnimUntil = 0;
  function homeAnims() {
    if (justMap && view === 'home') {
      var n = justMap.done.length;
      justMap = null;
      var open = root.querySelector('.node-wrap.just-open .node');
      if (root.querySelector('.node-wrap.just-done, .node-wrap.just-open') && !reducedMotion()) {
        var at = 380 + Math.min(n, 9) * 130; // matches the delays in styles.css
        mapAnimUntil = Date.now() + at + 700;
        if (open) setTimeout(function () { if (view === 'home' && open.isConnected) { burst(open); sfx.pair(); } }, at + 260);
      }
    }
    var xs = xpFrom != null && root.querySelector('.topbar .stat.xp');
    if (xs) countStat(xs, xpFrom, S.xp);
    if (xs || view === 'home') xpFrom = null;
  }
  function countStat(el, from, to) {
    if (reducedMotion() || from >= to) return;
    var t0 = performance.now() + 250, dur = Math.min(1100, 450 + (to - from) * 4);
    el.innerHTML = ICON.coin + fmt(from);
    (function frame(t) {
      if (!el.isConnected) return;
      var p = Math.max(0, Math.min(1, (t - t0) / dur));
      el.innerHTML = ICON.coin + fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(frame);
      else { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    })(performance.now());
  }
  function showOffToast() {
    var o = offToast;
    offToast = null;
    toast(ICON.dayoff + '<b>הרצף של ' + plural(o.streak, 'יום אחד', 'ימים') + ' נשמר</b><span>' +
      (o.used === 1 ? 'השתמשנו ביום חופש אחד לרצף.' : 'השתמשנו ב-' + o.used + ' ימי חופש לרצף.') +
      (o.left === 0 ? ' לא נשארו עוד.' : o.left === 1 ? ' נשאר עוד אחד.' : ' נשארו עוד ' + o.left + '.') + '</span>', 'info', 3600);
  }
  // the next lesson is what people came for: bring it into view, unless a resume, repair or reminder card leads
  // the page; then the page starts at that card (the previous screen may have been scrolled down)
  // 0.73: Jonathan 25.12 on his own home screen: "למה אני צריך שהאפליקציה תיפתח לי כל כך למעלה ולא על השיעור שלי? ... שלב 4
  // מתוך 11 ... מבולגן". The "להמשיך מאיפה שהפסקת" card also held the page at its top, so whoever left a lesson in the middle
  // landed above everything they had finished. For someone who came back the page opens on the next lesson, without that card
  // and without the level strip. Everything else on the path looks as it did (he turned down a new design, same day).
  // The first day is not touched (plan 3.1, until 11.1).
  function calm() { return !!(CFG.calmPath && CFG.calmPath.enabled) && isDayKey(S.firstDay) && S.firstDay !== dayKey() && doneCount() >= 1; }
  var homeDrawn = false;
  function revealCurrent() {
    var lead = root.querySelector('.pa-check, .pa-weeks, .resume-card, .repair-card, .energy-card, .reminder-card:not(.home-offer-seen)');
    if (lead) {
      var lr = lead.getBoundingClientRect();
      if (lr.top < 0 || lr.bottom > window.innerHeight) window.scrollTo(0, 0);
      return;
    }
    var cur = root.querySelector('.node-wrap.current');
    if (!cur) return;
    var r = cur.getBoundingClientRect();
    // 0.23: when the next lesson fits on the first screen, show the page from the top, so the points card above
    // the path is never cut in half under the top bar
    if (r.bottom + window.scrollY <= window.innerHeight * 0.85) { if (window.scrollY > 0) window.scrollTo(0, 0); return; }
    if (r.top < 96 || r.bottom > window.innerHeight * 0.72) {
      if (calm()) {
        // the first time it is already there; later (back from a lesson) the page glides, as before. A lesson near the start of
        // its unit shows the whole unit title above it, not a title cut by the top bar
        var bar = root.querySelector('.topbar'), top = (bar ? bar.offsetHeight : 60) + 16, sec = cur.closest('.unit').getBoundingClientRect();
        var dy = r.bottom - sec.top + top <= window.innerHeight * 0.8 ? sec.top - top : (r.top + r.bottom - window.innerHeight) / 2;
        window.scrollTo({ top: Math.max(0, window.scrollY + dy), behavior: homeDrawn ? 'smooth' : 'auto' });
        return;
      }
      try { cur.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { cur.scrollIntoView(); }
    }
  }

  // 0.30: a progress bar never starts empty (Jonathan 13.11, the "endowed progress" trick Duolingo uses). The fill starts at
  // CFG.progressHeadStart and the real progress spreads over the rest, so the first step already moves a bar that was
  // on its way. Only the drawn width: the numbers next to a bar and aria-valuenow stay the true ones.
  var HEAD = Math.max(0, Math.min(0.5, +CFG.progressHeadStart || 0));
  function fillFrac(x) { x = Math.max(0, Math.min(1, +x || 0)); return x >= 1 ? 1 : HEAD + (1 - HEAD) * x; }
  function fillPct(x) { return Math.round(fillFrac(x) * 100); }

  function goalRing(size) {
    var pct = fillFrac(todayXp() / S.goalXp), c = 2 * Math.PI * 11;
    return '<svg class="goal-ring" viewBox="0 0 30 30" style="width:' + size + 'px;height:' + size + 'px" aria-hidden="true">' +
      '<circle class="track" cx="15" cy="15" r="11" fill="none" stroke-width="4"/>' +
      '<circle class="fill" cx="15" cy="15" r="11" fill="none" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - pct)).toFixed(1) + '" transform="rotate(-90 15 15)"/></svg>';
  }

  function renderTopbar() {
    var st = currentStreak(), k = DO.enabled ? S.daysOff : 0;
    return '<header class="topbar gutter">' +
      '<div class="brandmark">' + esc(CFG.appName) + '</div>' +
      '<div class="stats">' +
        '<button class="stat flame' + (st ? '' : ' off') + '" data-act="explain" data-what="streak" aria-label="' + (st ? 'רצף: ' + plural(st, 'יום אחד', 'ימים') : 'אין רצף') + (k ? '. ימי חופש לרצף: ' + k : '') + '">' +
          ICON.flame + st + (k ? '<i class="off-badge" aria-hidden="true">' + ICON.dayoff + k + '</i>' : '') + '</button>' +
        energyStat() +
        '<button class="stat xp" data-act="explain" data-what="points" aria-label="נקודות: ' + S.xp + '. בשביל מה הן?">' + ICON.coin + fmt(S.xp) + '</button>' +
        '<button class="stat goal" data-act="explain" data-what="goal" aria-label="יעד יומי: ' + todayXp() + ' מתוך ' + S.goalXp + '">' + goalRing(28) + '</button>' +
      '</div></header>';
  }

  function renderLegalBar() {
    return '<button class="legal-bar" data-act="legal">' + ICON.info + '<span>' + esc(CFG.disclaimer) + '</span></button>';
  }

  function renderNav() {
    var pending = openMissions().length;
    function b(id, icon, label, badge) {
      return '<button data-act="nav" data-to="' + id + '"' + (view === id || (id === 'friends' && view === 'group') ? ' aria-current="page"' : '') + '>' +
        '<span class="ic">' + icon + (badge ? '<i class="badge">' + badge + '</i>' : '') + '</span>' + label + '</button>';
    }
    var tools = toolsTab(), soc = socTab(), n = 3 + (tools ? 1 : 0) + (MISSIONS_ON ? 1 : 0) + (soc ? 1 : 0);
    return '<nav class="nav"><div class="nav-inner n' + n + '">' +
      b('home', ICON.path, 'מסלול') + b('practice', ICON.dumbbell, 'תרגול') + (soc ? b('friends', ICON.users, 'חברים', S.social.group ? 1 : 0) : '') +
      (MISSIONS_ON ? b('missions', ICON.target, 'משימות', pending) : '') + (tools ? b('tools', ICON.toolbox, 'כלים', newToolsCount()) : '') + b('profile', ICON.user, 'פרופיל', view === 'profile' ? 0 : newSkinsCount()) +
      '</div></nav>';
  }

  function unitImg(u) { return CFG.images && CFG.images.units && CFG.images.units[u.id]; }

  // 0.38 (Jonathan, 21.11: "להוסיף למסך הבית... רק לאנדרואיד ולא לאייפון"): iPhones get the App Store app
  // (dribit.app sends them there), so on iPhone no card, popup or profile row asks to add the site to the home screen
  function canInstall() { return !isStandalone() && !IN_FRAME && !IS_IOS; }
  // 0.38 (Jonathan, 21.11: "שזה רק לבינתיים עד שבאמת נהיה בגוגל פליי. כי אנשים מנפנפים את זה"): on Android every install
  // ask says the home-screen icon is only until the app is on Google Play. Then (Jonathan, same day: "אנשים מספימים לא
  // עכשיו, אנשים יתעלמו מזה"): its own gold box right above the buttons, not a sentence at the end of the grey text
  function playNote() {
    return IS_ANDROID ? '<p class="play-note"><b>עוד אין אותנו בגוגל פליי.</b> עד שנעלה לשם, זו הדרך היחידה להתקין את ' +
      esc(CFG.appName) + ' בטלפון.</p>' : '';
  }
  var INSTALL = CFG.install || { afterLessons: 1, showOnDone: true };
  // the install card: outside the installed app, after the first finished lesson, until "not now"
  function installCard(placement) {
    if (!canInstall() || S.installHidden || doneCount() < INSTALL.afterLessons) return '';
    var text = placement === 'done'
      ? 'סיימת שיעור ראשון. עכשיו הזמן: אייקון במסך הבית, מסך מלא, ועובד גם בלי קליטה.'
      : 'אייקון במסך הבית, נפתח במסך מלא ועובד גם בלי קליטה.';
    // iPhone: Safari keeps a site's data separate from the home-screen app, and can clear it after days without a visit
    if (IS_IOS) text += ' באייפון ההתקדמות נשמרת בבטחה רק במסך הבית, ומה שעשית בספארי עובר לשם לבד.';
    return '<div class="card install-card"><div class="rc-head"><span class="rc-ic">' + ICON.phone + '</span><div>' +
      '<b>להתקין את ' + esc(CFG.appName) + ' בטלפון</b><span>' + text + '</span></div></div>' + playNote() +
      '<div class="row"><button class="btn" data-act="install" data-placement="' + placement + '">להתקנה</button>' +
      '<button class="btn text" data-act="install-hide" data-placement="' + placement + '">לא עכשיו</button></div></div>';
  }

  function homeCards() {
    var html = '';
    var ip = S.inProgress, l = ip && BY_ID[ip.lessonId];
    var started = !!(l && shown(l)), quiet = calm();
    if (started && !quiet) {
      var pct = fillPct(resumeAt(ip) / Math.max(1, ip.steps.length));
      html += '<button class="resume-card u' + l.unit.id + '" data-act="start" data-id="' + esc(l.id) + '">' +
        '<span class="r-ic">' + ICON.play + '</span>' +
        '<span class="r-txt"><span class="eyebrow">להמשיך מאיפה שהפסקת</span><b>' + esc(l.title) + '</b>' +
        '<span class="bar"><i style="width:' + pct + '%"></i></span></span></button>';
    }
    var rep = repairInfo();
    if (rep) {
      html += '<div class="card repair-card"><div class="rc-head"><span class="rc-ic">' + ICON.rescue + '</span><div>' +
        '<b>הרצף של ' + fmt(rep.value) + ' ימים נשבר</b>' +
        '<span>אפשר להציל אותו ' + (rep.daysLeft > 0 ? 'עוד ' + plural(rep.daysLeft + 1, 'יום אחד', 'ימים') : 'רק היום') + ': ' + CFG.streakRepair.questions + ' שאלות, ' + CFG.streakRepair.toPass + ' נכונות לפחות.</span></div></div>' +
        '<button class="btn gold" data-act="repair">להציל את הרצף</button></div>';
    }
    // 0.14: an empty battery says when the next lesson opens (not while a started lesson waits: that one is free to finish)
    if (!html && !(quiet && started)) html += energyHomeCard();
    // one ask at a time: resume, then the streak rescue, then the reminder, then the install card
    if (!html && !(quiet && started)) {
      var rs = reminderCardState();
      if (rs) {
        html += '<div class="card reminder-card"><div class="rc-head"><span class="rc-ic">' + ICON.bell + '</span><div>' +
          '<b>' + (IS_NATIVE ? 'תזכורת בבוקר ו' + remEve().w : 'תזכורת יומית בערב') + '</b><span>' + (rs === 'install'
            ? 'באייפון תזכורות עובדות רק מהאפליקציה המותקנת במסך הבית.'
            : 'הודעה קצרה רק בימים שעוד לא עשית שיעור. אפשר לכבות בפרופיל.') + '</span></div></div>' +
          '<div class="row"><button class="btn" data-act="' + (rs === 'install' ? 'install' : 'reminder-on') + '" data-from="home" data-placement="home">' +
            (rs === 'install' ? 'איך מתקינים' : 'להפעיל') + '</button><button class="btn text" data-act="reminder-later">לא עכשיו</button></div></div>';
      } else html += installCard('home') || homeOffer(); // 0.89: last in line, so it never takes the place of another card
    }
    // 0.13: the daily check sits under the resume and rescue cards; it is content, not an ask, so it never hides the asks
    var asks = html.indexOf('reminder-card') >= 0 || html.indexOf('install-card') >= 0;
    var dc = checkCard('home');
    if (dc) html = asks ? html.replace(/(<div class="card (?:reminder|install)-card)/, dc + '$1') : html + dc;
    // 0.50: yesterday's goal comes first: it is what the person came back for; 0.67: then the money number (once there is one)
    return paCheckCard() + (MM.home ? moneyCard('home') : '') + html;
  }
  // the invite and feedback bars live on the profile, not on home (Jonathan, 18.10)
  function inviteBar(from) {
    if (!INVITE.enabled || doneCount() < INVITE.afterLessons) return '';
    var o = inviteOffState(), tail = S.status === 'civ' ? 'לשלוח לחברים בוואטסאפ' : 'לשלוח לחבר׳ה מהיחידה';
    return '<button class="invite-bar" data-act="invite" data-from="' + from + '">' + ICON.share + '<span>' + (!o.on
      ? '<b>ללמוד ביחד מחזיק יותר.</b> ' + tail
      : (DO.friendGift ? '<b>חבר חדש מהקישור מקבל ' + daysOffText(DO.friendGift).replace(' אחד', '') + '.</b> ' : '<b>ללמוד ביחד מחזיק יותר.</b> ') +
        (o.ready ? 'ויום אחד גם לך, על השיתוף' : o.full ? tail : 'יום החופש הבא שלך על שיתוף: ' + (o.wait === 1 ? 'מחר' : 'בעוד ' + o.wait + ' ימים'))) +
      '</span>' + ICON.chevron + '</button>';
  }
  // the "trial version" line in the profile. Not in the App Store app: the store takes finished apps only, so there it is a plain "rate us" line
  var PILOT = !!CFG.pilot && !IS_NATIVE;

  function renderPath() {
    var cur = currentLesson();
    var r = levelInfo(S.xp);
    var html = inAppBar() + homeCards(), nsk = r.last ? null : skinsAtLevel(r.n + 1)[0];
    // 0.29: the level strip waits for the first finished lesson. On 3.11 "שלב 1 מתוך 11" and "עוד 100 נקודות ליום חופש"
    // were the first things a new person read; without the strip the first thing on the screen is the path
    var fresh = !doneCount(), quiet = calm();
    if (!fresh && !quiet) html += '<button class="rank-strip' + (nsk ? ' has-skin' : '') + '" data-act="explain" data-what="points">' +
      '<span class="rank-badge">' + ICON.coins + '</span>' +
      '<span class="rank-txt"><b>' + esc(levelLabel(r)) + '</b><span>' + nextLevelLine(r) + '</span></span>' +
      '<span class="bar gold"><i style="width:' + fillPct(r.pct) + '%"></i></span>' +
      (nsk ? '<i class="pr-skin" data-skin="' + nsk.id + '" aria-hidden="true"></i>' : '') + '</button>';
    var st = currentStreak(), today = todayXp(), slot = simSlot();
    if (cur && st > 0 && today === 0) {
      var tx = streakTimes(streakIfLearnToday());
      // 0.23: with an empty battery a lesson can't start today, but practice keeps the streak too, so say that
      var noLesson = enOn() && !enCanStart() && !(S.inProgress && BY_ID[S.inProgress.lessonId]) && doneCount();
      html += '<p class="nudge warn">' + ICON.flame + '<span>הרצף של ' + plural(st, 'יום אחד', 'ימים') +
        (noLesson ? (enPracticeReady() ? ' מחכה לך. הסוללה ריקה, אבל תרגול קצר שומר עליו ומחזיר פס' : ' מחכה לך. הסוללה ריקה, אבל כמה דקות תרגול שומרות עליו') : ' מחכה לשיעור של היום') +
        (tx > 1 ? ', ששווה ' + timesText(tx) + ' נקודות.' : '.') + '</span></p>';
    } else if (cur && firstDayGoal() && doneCount() > 0) {
      // 0.45: on the first day the goal is lessons
      var fg = firstDayGoal(), fl = fg - doneCount();
      if (fl > 0) html += '<p class="nudge">' + ICON.target + '<span>' + (fl === 1 ? 'עוד שיעור אחד' : 'עוד ' + fl + ' שיעורים') + ' ליעד של היום הראשון (' + fg + ' שיעורים).</span></p>';
    } else if (cur && today > 0 && today < S.goalXp) {
      html += '<p class="nudge">' + ICON.target + '<span>עוד ' + fmt(S.goalXp - today) + ' נקודות ליעד היומי.</span></p>';
    }
    UNITS.forEach(function (u) {
      var done = u.vis.filter(function (l) { return isDone(l.id); }).length;
      var img = unitImg(u);
      html += '<section class="unit u' + u.id + '">' +
        '<button class="unit-banner" data-act="unit" data-id="' + u.id + '"><span class="txt"><span class="eyebrow">יחידה ' + u.n + '</span>' +
        '<h2>' + esc(u.title) + '</h2><span class="meta">' + done + ' מתוך ' + u.vis.length + ' שיעורים</span>' +
        '<span class="ubar"><i style="width:' + (done || (cur && cur.unit === u) ? fillPct(done / u.vis.length) : 0) + '%"></i></span></span>' +
        '<span class="art' + (img ? ' pic' : '') + '">' + (img ? '<img src="' + esc(img) + '" alt="">' : u.n) + '</span></button>' +
        skipChip(u) + '<div class="path">';
      u.vis.forEach(function (l, i) {
        var state = isDone(l.id) ? 'done' : (cur && cur.id === l.id ? 'current' : isUnlocked(l) ? 'open' : 'locked');
        var dx = Math.round(Math.sin(i * 1.1) * 70);
        if (slot && slot.before && slot.id === l.id) html += simNode(i - 0.5);
        var icon = state === 'done' ? ICON.check : state === 'current' ? ICON.star : state === 'open' ? ICON.play : ICON.lock;
        var tip = S.inProgress && S.inProgress.lessonId === l.id ? 'להמשיך' : !enCanStart() ? batteryIcon(0, enMax()) + enTimer('next') : doneCount() ? 'המשך כאן' : 'מתחילים';
        var jm = mapAnim(l, state);
        html += '<div class="node-wrap ' + state + (state === 'current' && fresh ? ' first' : '') + (jm ? ' ' + jm.cls : '') + '" style="--dx:' + dx + 'px' + (jm ? ';--k:' + jm.k : '') + '">' +
          (state === 'current' ? '<div class="start-tip' + (tip.indexOf('etimer') >= 0 ? ' wait' : '') + '">' + tip + '</div>' : '') +
          '<button class="node ' + state + '" data-act="' + (quiet && state === 'current' && tip === 'להמשיך' ? 'start' : 'preview') + '" data-id="' + esc(l.id) + '" aria-label="' + esc(l.title) + '">' + icon + '</button>' +
          '<div class="node-label">' + esc(l.title) + '</div></div>';
        if (slot && !slot.before && slot.id === l.id) html += simNode(i + 0.5);
      });
      var unitDone = done === u.vis.length;
      html += '<div class="unit-end' + (unitDone ? ' won' : '') + '">' + ICON.trophy + '<span>' + (unitDone ? 'סיימת את היחידה' : 'סוף יחידה ' + u.n) + '</span></div>';
      html += '</div></section>';
    });
    html += '<p class="course-end">' + (cur ? 'עוד ' + pathLessons().filter(function (l) { return !isDone(l.id); }).length + ' שיעורים עד סוף הקורס' : 'סיימת את כל הקורס. כל הכבוד!') + '</p>';
    if (CFG.about) html += '<p class="fine center about-link"><button class="legal-line" data-act="about" data-from="home_bottom">' + ICON.user + esc(CFG.about.link) + '</button></p>';
    return html;
  }

  // ---------- Sheets ----------
  // 0.44 (Jonathan, 28.11: "יש מלא מסכים שגוללים והמסך מאחורה נגלל"): while a sheet is open the page behind it never
  // scrolls. The page itself is locked (html.sheet-lock), and on iPhone, where a drag that reaches the sheet's top or
  // bottom (or starts on the dimmed part) still moves the page, that drag is stopped here. Inside the sheet it scrolls.
  function sheetLock(on) { document.documentElement.classList.toggle('sheet-lock', !!on); }
  var shTouch = null;
  function sheetTouchStart(e) { shTouch = sheetOpen && e.touches && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }
  function sheetTouchMove(e) {
    if (!sheetOpen || !shTouch || !e.cancelable || !e.touches || e.touches.length !== 1) return;
    var t = e.target, x = e.touches[0].clientX, y = e.touches[0].clientY, dx = x - shTouch.x, dy = y - shTouch.y;
    shTouch.x = x; shTouch.y = y;
    var box = t && t.closest ? t.closest('#sheet .sheet') : null;
    if (!box) { e.preventDefault(); return; } // the dimmed part: nothing behind it moves
    if (Math.abs(dx) > Math.abs(dy) || t.closest('textarea, input[type="range"]')) return; // sideways chips, a text box
    // the nearest box that scrolls up or down, up to the sheet itself: it may move only while it has room in that direction
    for (var el = t; el && el.nodeType === 1; el = el.parentNode) {
      var oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
        if (dy > 0 && el.scrollTop > 0) return;
        if (dy < 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return;
      }
      if (el === box) break;
    }
    e.preventDefault();
  }
  // back from another app with a sheet open: an iPhone can come back with the sheet's scrolling asleep, so the first drags
  // went to the page behind (Jonathan, in the pikadon tool). The lock is set again and the sheet's scrolling restarted.
  function sheetWake() {
    if (!sheetOpen) return;
    sheetLock(true);
    var sh = document.querySelector('#sheet .sheet');
    if (!sh) return;
    var y = sh.scrollTop;
    sh.style.overflowY = 'hidden';
    void sh.offsetHeight;
    sh.style.overflowY = '';
    sh.scrollTop = y;
  }
  // skin: a color id draws the whole sheet in that color (a new or locked color, 0.12)
  function openSheet(inner, cls, skin) {
    if (tour) tourEnd('sheet');
    closeSheet(true);
    toolOther = {}; toolFocus = null; // every tool opens with only the boxes its numbers need
    var wrap = document.createElement('div');
    wrap.id = 'sheet';
    wrap.innerHTML = '<div class="scrim" data-act="close-sheet"></div><div class="sheet gutter' + (cls ? ' ' + cls : '') + '"' +
      (SKIN_IDS.indexOf(skin) >= 0 ? ' data-skin="' + skin + '"' : '') + ' role="dialog" aria-modal="true">' + inner + '</div>';
    document.body.appendChild(wrap);
    sheetOpen = true;
    sheetLock(true);
    sheetOpened(inner);
    try { offersWatch(); } catch (e) { /* ignore */ }
    if (topIsSheet) histReplace({ view: view, sheet: true }); else histEnter({ view: view, sheet: true });
    // not the color preview's look-alike button, and never a partner's link
    var btn = Array.prototype.filter.call(wrap.querySelectorAll('button.btn, a.btn'), function (b) { return !b.closest('.offer'); })[0];
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  // keepEntry: the caller is about to reuse the sheet's history entry (a view change or another sheet)
  function closeSheet(keepEntry) {
    var s = document.getElementById('sheet');
    if (s) s.remove();
    var was = sheetOpen;
    sheetOpen = false;
    sheetLock(false);
    if (was) sheetClosed();
    if (was && fbInvOpen) fbInviteAnswer('dismissed', 'closed');
    if (was && exitAskCtx) exitAskAnswer(null, 'closed');
    if (was && s && s.querySelector('.tool[data-tool="left_at_discharge"]')) leftDoneRefresh();
    if (was && !keepEntry && topIsSheet) { topIsSheet = false; histBack(1); }
    // 0.28: a screen whose walkthrough waited for this popup gets it now
    if (was && !tour) tourAfterRender();
  }

  function pointsList(l, bx) { // 0.19: no longer on the lesson preview (Daniel: "יותר מידי אופציות"); kept for later use
    return '<ul class="rules compact">' +
      '<li><span>כל תשובה נכונה</span><b>' + plus(P.correct) + '</b></li>' +
      '<li><span>סיום השיעור</span><b>' + plus(P.lessonDone) + '</b></li>' +
      '<li><span>שיעור בלי אף טעות</span><b>' + plus(P.perfect) + '</b></li>' +
      '<li><span>' + ICON.bolt + 'מסיימים תוך ' + speedMinutes(l) + ' דקות, עם 80% נכונות</span><b>' + plus(P.speed) + '</b></li>' +
      (bx > 1 ? '<li class="streak-x"><span>' + ICON.flame + 'בזכות הרצף, על הכול</span><b>' + timesText(bx) + '</b></li>' : '') + '</ul>';
  }

  function previewSheet(id, from) {
    var l = BY_ID[id];
    if (!shown(l)) return;
    if (!isUnlocked(l)) {
      var cur = currentLesson();
      lessonViewed(l, 'locked', from);
      openSheet('<div class="eyebrow">יחידה ' + l.unit.n + ' · ' + esc(l.unit.title) + '</div>' +
        '<h3>' + esc(l.title) + '</h3>' +
        '<p class="lead">' + esc(l.what) + '</p>' +
        '<p class="lock-note">' + ICON.lock + '<span>נפתח אחרי "' + esc(cur ? cur.title : '') + '".</span></p>' +
        (skipReady(l.unit) ? '<button class="btn gold skip-btn" data-act="skip-unit" data-id="' + esc(l.unit.id) + '" data-from="locked_lesson">' + ICON.ff + 'כבר יודעים? מבחן קפיצה ליחידה ' + l.unit.n + '</button>' +
          '<button class="btn text" data-act="close-sheet">הבנתי</button>' : '<button class="btn ghost" data-act="close-sheet">הבנתי</button>'));
      return;
    }
    var replay = isDone(l.id), rec = S.lessons[l.id], bx = streakTimes(streakIfLearnToday());
    var ip = S.inProgress && S.inProgress.lessonId === l.id ? S.inProgress : null;
    if (!ip && !enCanStart()) enBlocked(l, 'preview'); // 0.50: the card opens with a timer instead of the start button
    lessonViewed(l, ip ? 'resume' : !enCanStart() ? 'battery_empty' : replay ? 'replay' : 'start', from); // 0.53
    var main = ip
      ? '<button class="btn" data-act="start" data-id="' + esc(l.id) + '">להמשיך (מסך ' + (resumeAt(ip) + 1) + ' מתוך ' + ip.steps.length + ')</button>' +
        '<button class="btn ghost" data-act="restart" data-id="' + esc(l.id) + '">להתחיל מההתחלה</button>'
      : !enCanStart()
        ? '<div class="card tight energy-next">' + batteryIcon(0, enMax()) + '<span>הסוללה ריקה. השיעור נפתח בעוד</span>' + enTimer('next') + '</div>' + enMeanwhile('preview')
        : '<button class="btn' + (replay ? ' gold' : '') + '" data-act="start" data-id="' + esc(l.id) + '">' + (replay ? (rec && rec.skipped ? 'ללמוד את השיעור' : 'לעשות שוב') : 'התחל שיעור') + '</button>';
    var enChip = !enOn() || enHidden() ? '' : enFree() ? '<span class="chip">' + batteryIcon(1, 1, true) + 'בלי סוללה ' + (EN.freeFirstDay && S.firstDay === dayKey() ? 'היום' : 'בינתיים') + '</span>'
      : ip || !enNow() ? '' : '<span class="chip">' + batteryIcon(1, 1) + 'צורך פס אחד (יש לך ' + enNow() + ')</span>';
    openSheet('<div class="eyebrow">' + (from === 'return' ? (ip ? 'טוב שחזרת · השיעור שהתחלת מחכה לך' : 'טוב שחזרת · השיעור הבא שלך') : lessonWhere(l)) + '</div>' +
      '<h3>' + esc(l.title) + '</h3>' +
      '<p class="lead">' + esc(l.what) + '</p>' +
      '<div class="chips"><span class="chip">' + ICON.clock + 'כ-' + lessonMinutes(l) + ' דקות</span>' +
      '<span class="chip">' + l.vQuestions.filter(scored).length + ' שאלות</span>' +
      // 0.29: before the first finished lesson the card speaks only of the lesson; points and the battery are met inside it
      (doneCount() ? '<span class="chip pts">' + ICON.coin + 'עד ' + Math.round(maxLessonPoints(l) * bx) + ' נקודות</span>' : '') +
      (rec && rec.done ? '<span class="chip ok">' + ICON.check + (rec.skipped ? 'נפתח במבחן קפיצה' : 'השיא שלך: ' + (Number(rec.best) || 0) + '% נכונות') + '</span>' : '') + (doneCount() ? enChip : '') + '</div>' +
      main +
      (replay ? '<button class="btn text" data-act="notes" data-id="' + esc(l.id) + '">לקרוא שוב את ההסברים</button>' : ''), 'tall');
  }

  function unitSheet(uid) {
    var u = UNITS.filter(function (x) { return String(x.id) === String(uid); })[0];
    if (!u) return;
    var rows = u.vis.map(function (l) {
      var cur = currentLesson();
      var st = isDone(l.id) ? 'done' : cur && cur.id === l.id ? 'current' : isUnlocked(l) ? 'open' : 'locked';
      return '<li><button class="lesson-row ' + st + '" data-act="preview" data-id="' + esc(l.id) + '">' +
        '<span class="dot">' + (st === 'done' ? ICON.check : st === 'current' ? ICON.star : st === 'open' ? ICON.play : ICON.lock) + '</span>' +
        '<span class="t"><b>' + esc(l.title) + '</b><span>' + esc(l.what) + '</span></span>' + ICON.chevron + '</button></li>';
    }).join('');
    var sk = skipReady(u) ? '<button class="btn ghost skip-btn" data-act="skip-unit" data-id="' + esc(u.id) + '" data-from="unit_sheet">' + ICON.ff + 'כבר יודעים את היחידה? מבחן קפיצה</button>' : '';
    openSheet('<div class="eyebrow">יחידה ' + u.n + '</div><h3>' + esc(u.title) + '</h3><ul class="lesson-list">' + rows + '</ul>' + sk + compareCard(u), 'tall');
  }

  // 0.63: an explanation sheet is a short list, one idea per line (an icon, a few bold words, one sentence), instead of
  // paragraphs one after another. Long lists (how points are given, the tools, the colors) fold under a title.
  // ---------- 0.68: the streak look (Jonathan 19.12 on the streak mockup: "שהאפליקציה תראה ככה, יותר") ----------
  // A glowing flame, a big bold number, rounded white cards and a thick orange button, on the streak sheet, the profile,
  // the done screen, the level-up sheet and the points sheet. Only from lesson 2 on: whoever has finished only lesson 1
  // sees every screen as before, since plan 3.1 freezes the start of the path (lesson 1, the goal, the reminder ask) to 11.1.
  function glowOn() { return doneCount() >= 2; }
  var WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  function flameHero(n, cls) {
    return '<div class="fl-hero' + (cls ? ' ' + cls : '') + (n ? '' : ' cold') + '"><span class="fl-ic" aria-hidden="true">' + ICON.flame + '</span>' +
      '<b class="fl-num">' + n + '</b><span class="fl-lbl">' + (n === 1 ? 'יום ברצף' : 'ימים ברצף') + '</span></div>';
  }
  // this week, Sunday to Saturday: a day with points is orange with a check, a day a day off covered is blue, today has a ring
  function weekDots() {
    var now = new Date(), today = dayKey(), html = '';
    for (var i = 0; i < 7; i++) {
      var k = dayKey(addDays(now, i - now.getDay())), on = S.days[k] > 0, off = !on && S.offUsed.indexOf(k) >= 0;
      html += '<li' + (k === today ? ' class="today"' : '') + '><b>' + 'אבגדהוש'.charAt(i) + '</b><span class="wk-dot' + (on ? ' on' : off ? ' off' : '') + '">' +
        (on ? ICON.check : off ? ICON.dayoff : '') + '</span></li>';
    }
    return '<ul class="wk-dots" aria-hidden="true">' + html + '</ul>';
  }
  function weekLine() {
    var now = new Date(), learned = S.days[dayKey()] > 0, st = currentStreak(), offDay = -1;
    for (var i = 0; i < now.getDay(); i++) {
      var k = dayKey(addDays(now, i - now.getDay()));
      if (!(S.days[k] > 0) && S.offUsed.indexOf(k) >= 0) offDay = i;
    }
    return (offDay >= 0 ? 'ביום ' + WEEKDAYS[offDay] + ' יום חופש שמר על הרצף. ' : '') +
      (learned ? 'שיעור אחד מחר, והרצף ממשיך.' : st ? 'עוד לא למדת היום. שיעור אחד, והרצף ממשיך.' : 'שיעור אחד היום, ומתחיל רצף חדש.');
  }
  function offCard() {
    if (!DO.enabled) return '';
    var n = S.daysOff;
    return '<div class="card off-card"><span class="oc-ic">' + ICON.dayoff + '</span><div><b>' +
      (n ? (n === 1 ? 'יש לך יום חופש אחד לרצף' : 'יש לך ' + n + ' ימי חופש לרצף') : 'אין לך כרגע ימי חופש לרצף') + '</b><p>' +
      (n ? 'יום ' + (S.status === 'civ' ? 'של מבחן, משמרת או טיול' : 'של שמירה, שטח או בסיס סגור') + ' בלי שיעור לא ישבור את הרצף' + (currentStreak() < DO.minStreak ? minStreakNote() : '') + '.'
        : 'מקבלים יום בכל שלב חדש' + (DO.invite ? ', ועוד יום כשמשתפים קישור לחבר' : '') + '.') + '</p></div></div>';
  }
  // 0.68 (Jonathan 19.12 with GPT: "שלב 3 מתוך 11" says nothing; what you get does): what the next level opens. A level
  // that opens nothing (no tool, no color, and the days off are full) is skipped to the first one that opens something.
  function levelGifts(n, dayOffOk) {
    var g = [];
    if (vipOn() && vipNeed() > 0 && levelIndex(vipNeed()) + 1 === n) g.push({ ic: ICON.coins, cls: 'vip', txt: VIP.gift }); // 0.74: first, it is the big one
    toolsAtLevel(n).forEach(function (t) { g.push({ ic: toolIcon(t.id), cls: 't-' + t.id, txt: toolShort(t.id) }); });
    skinsAtLevel(n).forEach(function (x) { g.push({ ic: skinSw(x.id, '', 20), cls: 'sk', txt: 'צבע ' + skinName(x.id) }); });
    if (dayOffOk) g.push({ ic: ICON.dayoff, cls: 'off', txt: 'יום חופש לרצף' });
    return g;
  }
  function nextReward() {
    var r = levelInfo(S.xp), L = CFG.levels;
    for (var n = r.n + 1; n <= L.length; n++) {
      var g = levelGifts(n, n === r.n + 1 && nextLevelDayOff());
      if (g.length) {
        var from = L[r.i].min, to = L[n - 1].min;
        return { n: n, gifts: g, left: Math.max(0, to - S.xp), pct: to > from ? (S.xp - from) / (to - from) : 1 };
      }
    }
    return null;
  }
  function giftChips(g) {
    return '<ul class="gift-chips">' + g.map(function (x) { return '<li><span class="gc-ic ' + x.cls + '">' + x.ic + '</span>' + esc(x.txt) + '</li>'; }).join('') + '</ul>';
  }
  function rewardCard(r) {
    var nr = nextReward();
    return '<button class="rank-card reward-card" data-act="explain" data-what="rewards">' +
      '<span class="eyebrow">הפרס הבא</span>' +
      (nr ? giftChips(nr.gifts) + '<span class="bar gold"><i style="width:' + fillPct(nr.pct) + '%"></i></span>' +
          '<span class="rw-left"><b>' + ltr(fmt(nr.left)) + '</b> נקודות לפתיחה</span>'
        : '<b class="rw-done">פתחת את כל הפרסים</b>') +
      '<span class="rw-foot">שלב ' + r.n + ' · לכל הפרסים' + ICON.chevron + '</span></button>';
  }
  function rewardsSheet() {
    var r = levelInfo(S.xp), L = CFG.levels, rows = '';
    for (var n = 2; n <= L.length; n++) {
      var g = levelGifts(n, DO.enabled && DO.perLevel > 0), got = n <= r.n;
      rows += '<li class="' + (got ? 'got' : n === r.n + 1 ? 'next' : '') + '"><span class="rl-n">' + (got ? ICON.check : n) + '</span>' +
        '<div><b>שלב ' + n + (got ? '' : ' · ' + ltr(fmt(L[n - 1].min)) + ' נקודות') + '</b>' + giftChips(g) + '</div></li>';
    }
    openSheet('<h3>הפרסים שנפתחים</h3><p class="lead">כל שיעור נותן נקודות. הנקודות פותחות שלבים, וכל שלב נותן משהו. עכשיו: ' + ltr(fmt(S.xp)) + ' נקודות, שלב ' + r.n + '.' + (DO.enabled ? ' ימי חופש לרצף: אפשר להחזיק עד ' + DO.maxHeld + ' בבת אחת.' : '') + '</p>' +
      '<ul class="reward-list">' + rows + '</ul>' +
      '<button class="btn" data-act="explain" data-what="points">איך מקבלים נקודות</button>', 'tall');
  }
  function fact(icon, tone, title, text) {
    return '<li class="fact ' + tone + '"><span class="f-ic">' + icon + '</span><div><b>' + title + '</b>' + (text ? '<p>' + text + '</p>' : '') + '</div></li>';
  }
  function fold(title, note, inner) {
    return '<details class="sec-fold"><summary><span>' + title + (note ? '<small>' + note + '</small>' : '') + '</span>' + ICON.chevron + '</summary><div class="sec-fold-in">' + inner + '</div></details>';
  }
  function explainSheet(what) {
    var r = levelInfo(S.xp);
    if (what === 'points') {
      var rules = '<ul class="rules">' +
          '<li><span>תשובה נכונה בניסיון הראשון</span><b>' + plus(P.correct) + '</b></li>' +
          '<li><span>שאלת חזרה או תרגול</span><b>' + plus(P.review) + '</b></li>' +
          '<li><span>סיום שיעור</span><b>' + plus(P.lessonDone) + '</b></li>' +
          '<li><span>שיעור בלי אף טעות</span><b>' + plus(P.perfect) + '</b></li>' +
          '<li><span>מסיימים שיעור מהר, עם 80% נכונות</span><b>' + plus(P.speed) + '</b></li>' +
          (MISSIONS_ON ? '<li><span>משימה מחוץ לאפליקציה</span><b>' + plus(P.mission) + '</b></li>' : checksOn() ? '<li><span>בדיקה יומית בטלפון</span><b>' + plus(P.mission) + '</b></li>' : '') +
          sbTiers().map(function (t) { return '<li class="streak-x"><span>' + ICON.flame + 'רצף של ' + t.days + ' ימים ומעלה, על שיעור ותרגול</span><b>' + timesText(t.times) + '</b></li>'; }).join('') +
        '</ul>';
      var tl = toolList(), sk = skinList().length > 0;
      var chainEnd = sk ? andList([DO.enabled ? 'ימי חופש לרצף' : '', tl.length ? 'כלים' : '', 'צבעים'].filter(Boolean))
        : tl.length ? (DO.enabled ? 'ימי חופש לרצף וכלים חדשים' : 'כלים חדשים') : 'יום חופש לרצף';
      var openTools = tl.filter(function (t) { return t.open; }).length;
      var facts = (vipOn() && vipNeed() > 0 ? fact(ICON.coins, 'gold', esc(VIP.gift), vipText(VIP.fact)) : '') + (tl.length ? fact(ICON.toolbox, 'teal', 'כלים שמחשבים בשבילך', 'כל כמה שלבים נפתח כלי חדש: בוחרים, והאפליקציה מחשבת.') : '') +
        (sk ? fact(ICON.sk_sea, 'violet', 'צבעים לאפליקציה', 'כל כמה שלבים נפתח צבע חדש. לא קונים כלום: הנקודות נשארות, והשלב לא יורד.') : '') +
        (DO.enabled ? fact(ICON.dayoff, 'blue', 'ימי חופש לרצף', 'כל שלב חדש נותן יום אחד. ' + (S.status === 'civ' ? 'מבחן, משמרת, טיול?' : 'שמירה, שטח, בסיס סגור?') +
          ' ביום בלי שיעור הוא נכנס לבד, והרצף לא נשבר' + minStreakNote() + '.') : '');
      openSheet((glowOn() ? '<div class="pt-hero"><span class="pt-ic" aria-hidden="true">' + ICON.coin + '</span><b>' + fmt(S.xp) + '</b><span>נקודות</span></div>' : '') +
        '<h3>בשביל מה הנקודות?</h3>' +
        (DO.enabled || tl.length || sk
          ? '<p class="chain">' + (sbTiers().length ? 'רצף ← ' : '') + 'נקודות ← ' + (tl.length || sk ? 'שלבים' : 'שלב חדש') + ' ← ' + chainEnd + '</p>'
          : '<p class="lead">הנקודות מעלות אותך שלב וממלאות את היעד היומי.</p>') +
        '<div class="card tight points-now"><b>' + (r.last ? 'שלב ' + r.total + ' מתוך ' + r.total + ', השלב האחרון' : esc(levelLabel(r))) + '</b>' +
          (r.last ? '' : '<span class="pn-next">' + nextLevelLine(r) + '</span>') +
          '<span class="bar gold"><i style="width:' + fillPct(r.pct) + '%"></i></span>' +
          (DO.enabled ? '<p class="fine off-line">' + ICON.dayoff + '<span>ימי חופש לרצף: ' + S.daysOff + ' (אפשר לשמור עד ' + DO.maxHeld + ')</span></p>' : '') + '</div>' +
        (facts ? '<ul class="facts">' + facts + '</ul>' : '') +
        '<div class="sec-folds">' +
          fold('איך מקבלים נקודות', '', rules +
            (DO.enabled && DO.invite ? '<p class="fine">עוד יום חופש לרצף: משתפים קישור לחבר, פעם ' + (DO.inviteEveryDays === 7 ? 'בשבוע' : 'ב-' + DO.inviteEveryDays + ' ימים') + '.' +
              (DO.friendGift ? ' חבר חדש מקבל ' + DO.friendGift + ' ימי חופש.' : '') + '</p>' : '') +
            '<p class="fine">הנקודות ממלאות גם את היעד היומי (העיגול למעלה).</p>') +
          (tl.length ? fold('הכלים שנפתחים בשלבים', openTools + ' מתוך ' + tl.length + ' פתוחים', toolLadder(tl, 'points_sheet')) : '') +
          (sk ? fold('הצבעים שנפתחים בשלבים', skinsOpenCount() + ' מתוך ' + skinList().length + ' פתוחים', skinGrid('points_sheet')) : '') +
        '</div>' +
        '<button class="btn" data-act="close-sheet">הבנתי</button>', 'tall');
    } else if (what === 'rewards') {
      rewardsSheet();
    } else if (what === 'energy') {
      energyExplain();
    } else if (what === 'streak') {
      var st = currentStreak(), R = CFG.streakRepair;
      var repairLine = 'רצף של ' + R.minStreak + ' ימים ומעלה שנשבר אפשר להציל עד ' + R.withinDays + ' ימים אחרי, במבחן של ' + R.questions + ' שאלות (' + R.toPass + ' נכונות לפחות).';
      var tiers = sbTiers(), sbl = streakBonusLine(), sbNow = streakTimes(streakIfLearnToday());
      var glow = glowOn();
      var sFacts = fact(ICON.flame, 'flame', 'איך שומרים עליו', 'שיעור אחד או תרגול ביום מוסיפים יום לרצף. יום בלי למידה שובר אותו' + (DO.enabled ? ', אלא אם יש לך יום חופש לרצף.' : '.')) +
        (tiers.length ? fact(ICON.coin, 'gold', 'הרצף מכפיל נקודות', tiers.map(function (t, i) {
          return (i ? 'ומ-' : 'מ-') + t.days + ' ימים' + (i ? ' ' : ' ברצף כל שיעור ותרגול שווים ') + timesText(t.times) + (i ? '' : ' נקודות');
        }).join(', ') + '.' + (sbNow > 1 ? ' <span class="now">אצלך עכשיו: ' + timesText(sbNow) + '.</span>' : sbl ? ' <span class="now">' + sbl + '</span>' : '')) : '') +
        (DO.enabled && !glow // 0.68: the streak look shows the days off in a card of their own
          ? (S.daysOff > 0
            ? fact(ICON.dayoff, 'blue', 'ימי חופש לרצף: ' + S.daysOff + ' מתוך ' + DO.maxHeld, 'ביום בלי שיעור אחד מהם נכנס לבד, מרצף של ' + DO.minStreak + ' ימים ומעלה. הוא שומר על הרצף ולא מוסיף לו. כמו קרן חירום, רק לרצף.')
            : fact(ICON.dayoff, 'blue', 'אין לך כרגע ימי חופש לרצף', 'מקבלים יום בכל שלב חדש' + (DO.invite ? ', ועוד יום כשמשתפים קישור לחבר (פעם בשבוע)' : '') + '.'))
          : '') +
        fact(ICON.rescue, 'coral', 'רצף ארוך שנשבר', (DO.enabled ? 'הפסקה ארוכה ממה שיש לך? הרצף נשבר והימים נשארים אצלך. ' : '') + repairLine);
      if (glow) {
        // 0.68: the sheet of the mockup. Learned today: "see you tomorrow". Not yet: the button opens today's lesson.
        var cl = currentLesson(), learnedToday = S.days[dayKey()] > 0;
        openSheet(flameHero(st, 'big') +
          '<p class="fl-best">השיא שלך: ' + plural(Math.max(S.bestStreak, st), 'יום אחד', 'ימים') + '</p>' +
          '<div class="card wk-card">' + weekDots() + '<p>' + weekLine() + '</p></div>' + offCard() +
          '<div class="sec-folds">' + fold('איך הרצף עובד', '', '<ul class="facts">' + sFacts + '</ul>') + '</div>' +
          (learnedToday || !shown(cl) ? '<button class="btn flame" data-act="close-sheet">' + (learnedToday ? 'אני בפנים, נתראה מחר' : 'הבנתי') + '</button>'
            : '<button class="btn flame" data-act="preview" data-id="' + esc(cl.id) + '" data-from="streak_sheet">לשיעור של היום</button>'), 'tall streak-sheet');
        return;
      }
      openSheet('<h3>' + (st ? 'רצף של ' + plural(st, 'יום אחד', 'ימים') : 'אין רצף כרגע') + '</h3>' +
        '<p class="lead">השיא שלך: ' + plural(S.bestStreak, 'יום אחד', 'ימים') + '.</p>' +
        '<ul class="facts">' + sFacts + '</ul>' +
        '<button class="btn" data-act="close-sheet">הבנתי</button>');
    } else if (what === 'status') {
      // 0.63: the status question moved from a card in the profile to this sheet (one line in the settings list opens it)
      openSheet('<h3>המצב שלי</h3><p class="lead">לפי זה בוחרים לך שיעורים במסלול. משהו השתנה? מעדכנים כאן.</p>' +
        '<div class="seg two status-seg">' + statusButtons('status', S.status) + '</div>' +
        '<button class="btn" data-act="close-sheet">סגירה</button>');
    } else if (what === 'goal') {
      var left = Math.max(0, S.goalXp - todayXp());
      var goals = CFG.goals.map(function (g) {
        return '<button data-act="goal" data-xp="' + g.xp + '" aria-pressed="' + (S.goalXp === g.xp) + '">' + g.label + '<small>' + g.xp + ' נק׳ · ' + g.note + '</small></button>';
      }).join('');
      openSheet('<h3>היעד היומי</h3>' +
        '<div class="goal-big">' + goalRing(64) + '<div><b>' + ltr(fmt(todayXp()) + ' / ' + fmt(S.goalXp)) + '</b><span>' + (left ? 'עוד ' + fmt(left) + ' נקודות היום' : 'עמדת ביעד היום') + '</span></div></div>' +
        '<div class="seg">' + goals + '</div>' +
        '<button class="btn" data-act="close-sheet">סגירה</button>');
    }
  }

  // ---------- Partners (config.partner) ----------
  // a partner is "live" only with the master switch on, approved wording, a name, an https link, and a basis:
  // a signed contract, or a personal refer-a-friend link that the company OK'd (friendReferral + referralOk)
  var partnerWarned = {};
  function partnerLive(p) {
    return !!(p && p.enabled && p.textApproved && p.name && /^https:\/\//.test(p.url || '') &&
      (p.contractSigned || (p.friendReferral && p.referralOk)));
  }
  function livePartners(optionId) {
    var P = CFG.partner;
    if (!P || !P.enabled) return [];
    return (P.partners || []).filter(function (p) {
      if (!p || !p.enabled) return false;
      if (!partnerLive(p)) {
        if (!partnerWarned[p.id]) { partnerWarned[p.id] = true; console.warn('dribit: partner "' + p.id + '" is enabled but not live (needs textApproved, a name, an https url, and contractSigned or friendReferral with referralOk)'); }
        return false;
      }
      return !optionId || p.optionId === optionId;
    });
  }
  function partnerById(id) { return ((CFG.partner && CFG.partner.partners) || []).filter(function (p) { return p && p.id === id; })[0] || null; }
  function partnerDisclosures() {
    var out = [];
    livePartners().forEach(function (p) { var d = p.disclosure || CFG.partner.disclosure; if (d && out.indexOf(d) < 0) out.push(d); });
    return out;
  }
  // ---------- A partner's offer card (config.partner.partners[].offer, 0.13.4) ----------
  // Order: who and what (logo, name, both 400s), what it takes (two tiles + the other terms), a self-check, and only after
  // "yes" the disclosure and the link on one panel. Official terms, then risk and regulation (folded, its key fact visible).
  // In the comparison it is a folded tray; on the 5.2 done screen it is open. place (unit_sheet / lesson_done) goes with
  // every event. offer strings may use {bonus} {deposit} {months} {name} {who}.
  var offerCheckAns = {};   // partner id -> 'yes' / 'no' for this session (never saved, never sent as a person property)
  // 0.78 (config.partner.linkFirst): in an open offer the link comes first, as a full button, with no deposit question
  // before it. selfCheck false = no deposit question inside an offer, the link shows at once
  function selfCheck() { return !(CFG.partner && CFG.partner.selfCheck === false); }
  function linkFirst() { return !!(CFG.partner && CFG.partner.linkFirst); }
  function offerFill(p, t) {
    var o = p.offer || {};
    return fillIn(t, { bonus: o.bonus || '', deposit: o.deposit || '', hold: o.hold || o.deposit || '', months: o.months || '', name: p.name || '', who: contactName() || '' });
  }
  function offerData(p, optionId, place) {
    return 'data-id="' + esc(p.id) + '" data-option="' + esc(optionId) + '" data-place="' + esc(place) + '"';
  }
  function partnerLogo(p) {
    var mono = esc(p.monogram || String(p.name || '').charAt(0));
    return p.logo
      ? '<span class="offer-logo"><img src="' + esc(p.logo) + '" alt="" width="48" height="48" decoding="async" data-mono="' + mono + '"></span>'
      : '<span class="offer-logo mono" aria-hidden="true">' + mono + '</span>';
  }
  // the self-check, the "not now" answer, or (after "yes", or with no check in the config) the disclosure and the link
  function offerGate(p, optionId, place) {
    var lf = linkFirst(), o = p.offer, c = lf || !selfCheck() ? null : o.check, d = offerData(p, optionId, place), ans = c ? offerCheckAns[p.id] : 'yes';
    if (!ans) {
      return '<div class="offer-gate offer-q" ' + d + '><b>' + offerFill(p, c.q) + '</b>' +
        (c.hint ? '<p>' + offerFill(p, c.hint) + '</p>' : '') +
        '<div class="rate-btns"><button class="chip-btn" data-act="partner-check" data-v="yes" ' + d + '>' + esc(c.yes) + '</button>' +
        '<button class="chip-btn" data-act="partner-check" data-v="no" ' + d + '>' + esc(c.no) + '</button></div></div>';
    }
    if (ans === 'no') {
      var nl = BY_ID[c.noLessonId];
      return '<div class="offer-gate offer-no" ' + d + '>' + ICON.check + '<div><b>' + offerFill(p, c.noTitle) + '</b><p>' + offerFill(p, c.noText) + '</p>' +
        (shown(nl) ? '<button class="link" data-act="preview" data-id="' + esc(nl.id) + '">לשיעור "' + esc(nl.title) + '"</button>' : '') +
        '<button class="link quiet" data-act="partner-check" data-v="undo" ' + d + '>' + esc(c.undo) + '</button></div></div>';
    }
    // 0.78: after = one line on what happens after the tap (what the partner's page asks for), in place of "opens in the browser"
    // 0.81.1: with "what it takes to open" right under the button, that line said the same thing twice
    var after = lf && !openingOn(p) && o.after, quiet = lf && openingOn(p);
    return '<div class="offer-gate offer-act' + (lf ? ' first' : '') + '" ' + d + '>' +
      '<p class="offer-disc">' + ICON.user + '<span>' + offerFill(p, o.disclosure) + '</span></p>' +
      '<a class="btn' + (lf ? '' : ' ghost') + '" href="' + esc(p.url) + '" target="_blank" rel="noopener sponsored" data-act="partner-link" ' + d + '>' +
        '<span>' + offerFill(p, o.cta) + '</span>' + ICON.ext + '<span class="sr-only"> (' + offerFill(p, o.ctaNote) + ')</span></a>' +
      (after ? '<p class="offer-note after">' + offerFill(p, o.after) + '</p>' : quiet ? '' : '<p class="offer-note" aria-hidden="true">' + offerFill(p, o.ctaNote) + '</p>') +
      offerOpening(p) +
      (c ? '<button class="link quiet" data-act="partner-check" data-v="undo" ' + d + '>' + esc(c.undo) + '</button>' : '') + '</div>';
  }
  // 0.81 (config.partner.opening): right under the button, what it takes to open there: how long, what to prepare, how much
  // to deposit, and what if I change my mind.
  function openingOn(p) { var O = CFG.partner && CFG.partner.opening; return !!(O && O.enabled && p && p.offer && (p.offer.opening || []).length); }
  function offerOpening(p) {
    if (!openingOn(p)) return '';
    var O = CFG.partner.opening;
    return '<div class="offer-opening"><b>' + offerFill(p, O.title) + '</b><dl>' + p.offer.opening.map(function (x) {
      return '<dt>' + esc((O.labels || {})[x.id] || '') + '</dt><dd>' + offerFill(p, x.text) + '</dd>';
    }).join('') + '</dl>' + (O.tip ? '<p>' + ICON.info + '<span>' + offerFill(p, O.tip) + '</span></p>' : '') + '</div>';
  }
  // the open part of an offer: what it takes, the steps, the terms, the self-check and the link, the official terms, regulation
  function offerBody(p, optionId, place, noTiles) {
    var o = p.offer, d = offerData(p, optionId, place);
    var tile = function (t, cls) {
      return '<div class="offer-tile ' + cls + '"><span>' + offerFill(p, t.label) + '</span><b>' + ltr(offerFill(p, t.value)) + '</b><span>' + offerFill(p, t.note) + '</span></div>';
    };
    var lf = linkFirst();
    var tiles = o.need && o.get && !noTiles ? '<div class="offer-tiles">' + tile(o.need, 'need') + tile(o.get, 'get') + '</div>' : '';
    var steps = (o.steps || []).length ? '<div class="offer-steps-wrap"><b class="offer-sub">' + offerFill(p, o.stepsTitle || 'איך זה עובד') + '</b><ol class="offer-steps">' +
        o.steps.map(function (t, i) { return '<li><span class="offer-step-n" aria-hidden="true">' + (i + 1) + '</span><span>' + offerFill(p, t) + '</span></li>'; }).join('') + '</ol></div>' : '';
    var terms = (o.terms || []).length ? '<ul class="offer-terms">' + o.terms.map(function (t) { return '<li>' + offerFill(p, t) + '</li>'; }).join('') + '</ul>' : '';
    var caution = o.caution && (lf || !o.check || !selfCheck()) ? '<p class="offer-caution">' + ICON.info + '<span>' + offerFill(p, o.caution) + '</span></p>' : '';
    var gate = offerGate(p, optionId, place);
    // 0.81.1 (Jonathan, 28.12: "יש הרבה טקסט"): what is needed to open stays in sight, the steps and the terms of the benefit wait behind one line
    // 0.78 link first: the disclosure and the link open the offer, the warning right under them, then the steps and the terms
    var body = '<div class="offer-body">' +
      (lf ? tiles + gate + caution + (openingOn(p) && steps + terms ? '<details class="offer-more offer-all"><summary><span>' + esc(CFG.partner.opening.all) + '</span>' + ICON.chevron + '</summary>' + steps + terms + '</details>' : steps + terms) : tiles + steps + terms + caution + gate) +
      (/^https:\/\//.test(p.termsUrl || '') ? '<div class="offer-foot">' +
        (p.termsChecked ? '<p>התנאים נבדקו ב-' + ltr(esc(p.termsChecked)) + '.' + (o.change ? ' ' + offerFill(p, o.change) : '') + '</p>' : '') +
        '<a class="offer-link" href="' + esc(p.termsUrl) + '" target="_blank" rel="noopener" data-act="partner-terms" ' + d + '>' + offerFill(p, o.termsLink || 'התנאים המלאים') + ICON.ext + '</a></div>' : '') +
      ((o.more || []).length ? '<details class="offer-more"><summary data-act="partner-more" ' + d + '><span>' + offerFill(p, o.moreTitle) + '</span>' + ICON.chevron + '</summary>' +
        o.more.map(function (t) { return '<p>' + offerFill(p, t) + '</p>'; }).join('') + '</details>' : '') +
      '</div>';
    return body;
  }
  // fold: a tray that opens on tap (always in the comparison; on the done screen when there is more than one offer)
  function partnerOffer(p, optionId, place, fold) {
    var o = p.offer;
    if (!o) return '';
    var d = offerData(p, optionId, place);
    fold = fold || place === 'unit_sheet';
    var head = '<span class="offer-top">' + partnerLogo(p) +
        '<span class="offer-id"><b>' + esc(p.name) + '</b><span>' + offerFill(p, o.kind) + '</span></span>' + (fold ? ICON.chevron : '') + '</span>' +
      '<span class="offer-lead">' + offerFill(p, o.summary) + '</span>' +
      (fold ? '<span class="offer-hint">' + offerFill(p, o.openHint || 'לכל התנאים ולקישור') + ICON.chevron + '</span>' : '');
    var body = offerBody(p, optionId, place);
    return fold
      ? '<details class="offer fold" ' + d + '><summary class="offer-head" data-act="partner-offer-open" ' + d + '>' + head + '</summary>' + body + '</details>'
      : '<div class="offer open" ' + d + '><div class="offer-head">' + head + '</div>' + body + '</div>';
  }
  // 0.45.5 (Jonathan 2.12, "תעשה את העמוד של ההשוואה שלנו טוב יותר", then "תשתמש בכל מה שאתה יודע מבחינת UI UX"): with
  // more than one offer, one card per partner in the same shape, so the numbers sit in the same place and compare at a glance:
  // logo and name, then two tiles, what you get and what you need to deposit. No tags and no jargon (a beginner does not know
  // what a regulator is). A tap opens that partner's terms, self-check and link inside the card. Config order, not a ranking.
  function offerTable(ps, place) {
    var T = (CFG.partner && CFG.partner.table) || {};
    // 0.78 (off until Jonathan decides): from the lowest deposit up, and the line above the cards says so
    var dep = function (p) { return +String((p.offer && p.offer.deposit) || '').replace(/[^0-9]/g, '') || 0; };
    if (T.sortByDeposit) ps = ps.slice().sort(function (a, b) { return dep(a) - dep(b); });
    return '<div class="otable">' + (T.sortByDeposit && T.sortNote ? '<p class="fine ot-note">' + esc(T.sortNote) + '</p>' : '') + ps.map(function (p) {
      var o = p.offer, d = offerData(p, p.optionId, place);
      // 0.56.2: getExtra = one short line under the sum, for a benefit that is not money (IBI: a year without handling fees)
      var stat = function (cls, label, v, extra) { return '<span class="ot-stat ' + cls + '"><span>' + esc(label) + '</span><b>' + ltr(esc(v)) + '</b>' + (extra ? '<small class="ot-extra">' + offerFill(p, extra) + '</small>' : '') + '</span>'; };
      return '<details class="offer fold ot-row" ' + d + '><summary class="ot-sum" data-act="partner-offer-open" ' + d + '>' +
        '<span class="ot-top">' + partnerLogo(p) + '<b class="ot-name">' + esc(p.name) + '</b>' +
          '<span class="ot-more"><span class="ot-open">' + esc(T.more || 'פרטים') + '</span><span class="ot-close">' + esc(T.less || 'סגירה') + '</span>' + ICON.chevron + '</span></span>' +
        '<span class="ot-stats">' + stat('get', T.colGet || 'מקבלים', o.bonus || '', o.getExtra) + stat('need', T.colNeed || 'בהפקדה מעל', o.deposit || '') + '</span>' +
        '</summary>' + offerBody(p, p.optionId, place, true) + '</details>';
    }).join('') + '</div>';
  }
  // the offers of several partners: the table when there is more than one and the config has a table; else the trays
  function offerList(ps, place, fold) {
    if (ps.length > 1 && CFG.partner && CFG.partner.table && CFG.partner.table.enabled) return offerTable(ps, place);
    return ps.map(function (p) { return partnerOffer(p, p.optionId, place, fold); }).join('');
  }
  // the offer on the done screen of offerLessons: only right after someone answered "כן, בקרוב" to the trading-account
  // question in this visit (not on every replay); "אולי בהמשך" gets one line that points to the comparison
  var offerSeen = {}, offerFresh = {};
  function offerCard(l) {
    var P = CFG.partner;
    if (!P || (P.offerLessons || []).indexOf(l.id) < 0 || !session || offerFresh[l.id] !== session) return '';
    var ps = livePartners().filter(function (p) { return p.offer; });
    if (!ps.length) return '';
    var a = S.intent[l.id];
    var back = '<button class="link" data-act="unit" data-id="' + esc(P.unitId) + '">' + esc(P.doneBack || 'להשוואה בין שלוש האפשרויות') + '</button>';
    if (a === 'later') return '<div class="intent later">' + ICON.info + '<span>' + esc(P.doneLater || '') + ' <button class="link" data-act="unit" data-id="' + esc(P.unitId) + '">להשוואה</button></span></div>';
    if (a !== 'soon') return '';
    if (vipLocked()) return vipLockedBox('');
    ps.forEach(function (p) {
      if (offerSeen[p.id + l.id]) return;
      offerSeen[p.id + l.id] = true;
      track('partner_offer_viewed', { partner_id: p.id, place: 'lesson_done', lesson_id: l.id, intent: a });
    });
    return '<section class="compare on-done"><div class="eyebrow">' + esc(P.doneEyebrow || 'לא המלצה') + '</div>' +
      (P.doneLead ? '<p class="lead">' + esc(ps.length > 1 && P.doneLeadMany ? P.doneLeadMany : P.doneLead) + '</p>' : '') +
      offerList(ps, 'lesson_done', ps.length > 1) + back + '</section>';
  }
  // a missing or broken logo file (offline before it was cached) turns into the letter tile
  document.addEventListener('error', function (e) {
    var im = e.target, t = im && im.parentNode;
    if (!im || im.tagName !== 'IMG' || !t || !t.classList || !t.classList.contains('offer-logo')) return;
    t.classList.add('mono'); t.setAttribute('aria-hidden', 'true'); t.textContent = im.getAttribute('data-mono') || '';
  }, true);

  // the neutral three-options comparison on the unit page (in lessons and in the home cards never; on the done screen
  // only the offer, through offerCard). In each option: title, text, who earns, the lesson, and an offer tray last.
  // place = where it was opened from: the unit page, or (0.89) the card on home / the discharge reminder
  var partnerCardSeen = {};
  function compareCard(u, place) {
    var P = CFG.partner;
    place = place || 'unit_sheet';
    if (!P || !(P.showComparison || P.enabled) || String(u.id) !== String(P.unitId) || !(P.options || []).length) return '';
    var all = livePartners();
    var items = P.options.map(function (o) {
      var ps = all.filter(function (p) { return p.optionId === o.id; }), l = BY_ID[o.lessonId];
      var plain = ps.filter(function (p) { return !p.offer; }), offers = ps.filter(function (p) { return p.offer; });
      return '<li class="cmp-opt"><b>' + esc(o.title) + '</b><p>' + esc(o.text) + '</p>' +
        '<span class="chip ' + (ps.length ? 'gold' : 'plain') + '">' + esc(ps.length > 1 && P.paidLineMany ? P.paidLineMany : ps.length ? P.paidLine : P.unpaidLine) + '</span>' +
        (shown(l) ? '<button class="link" data-act="preview" data-id="' + esc(l.id) + '">לשיעור "' + esc(l.title) + '"</button>' : '') +
        (plain.length ? '<p class="cmp-partners">אפשר לפתוח אצל: ' + plain.map(function (p) {
          return '<a class="link" href="' + esc(p.url) + '" target="_blank" rel="noopener sponsored" data-act="partner-link" data-id="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-place="' + esc(place) + '">' + esc(p.name) + '</a>';
        }).join(', ') + '</p>' : '') +
        (ps.length ? '<p class="fine">' + esc(P.notRanking || 'זה לא דירוג. כדאי להשוות תעריפונים לפני שבוחרים.') + '</p>' : '') +
        (offers.length && vipLocked() ? vipLockedBox('') // 0.74
          : offers.length > 1 && P.table && P.table.enabled ? '<div class="cmp-table">' + offerTable(offers, place) + '</div>'
          : offers.map(function (p) { return partnerOffer(p, o.id, place, true); }).join('')) + '</li>';
    }).join('');
    if (!partnerCardSeen[place]) { partnerCardSeen[place] = true; track('partner_card_viewed', { place: place, unit_id: u.id, partners: all.length, comparison_only: !all.length }); }
    // partners with an offer card carry their disclosure next to their link, so it is not repeated here
    var disc = [];
    all.forEach(function (p) { var t = p.disclosure || P.disclosure; if (!p.offer && t && disc.indexOf(t) < 0) disc.push(t); });
    return '<section class="compare"><div class="eyebrow">השוואה · לא המלצה</div><b>' + esc(P.title) + '</b><p class="lead">' + esc(P.intro) + '</p>' +
      '<ul class="cmp-list">' + items + '</ul>' +
      (disc.length ? '<p class="fine">' + disc.map(esc).join(' ') + '</p>' : '') +
      '<p class="fine">קודם קרן חירום, ורק אז כסף שלא יידרש בשנים הקרובות.</p></section>';
  }

  // the profile card (config.partner.profile, 0.25): the same offer trays as the comparison, folded. Locked until
  // minXp points or one of orLessons is done, whichever comes first; locked shows no names and no links.
  var acctSeen = '';
  function acctUnlock() {
    var C = CFG.partner && CFG.partner.profile;
    if (!C) return null;
    var ls = (C.orLessons || []).map(function (id) { return BY_ID[id]; }).filter(shown);
    // 0.37.1: a team device (Jonathan 19.11: "לחשבון אדמין הכל פתוח") sees the offers without the points
    var open = S.team || S.xp >= (C.minXp || 0) || ls.some(function (l) { return isDone(l.id); });
    return { open: open, lessons: ls, toGo: Math.max(0, (C.minXp || 0) - S.xp), level: levelIndex(C.minXp || 0) + 1 };
  }
  // ---------- 0.74: the offers as something you earn (config.partner.vip) ----------
  // Jonathan 25.12 ("exclusive offer mockup, טוב מאוד", with popups that push to one more lesson and to come back tomorrow):
  // one dark card with the highest benefit in sight and a bar to it. It opens with the points (partner.profile.minXp).
  // Popups over home: 'after' a lesson and 'back' on a new day, each at most once a day and only while it is locked;
  // 'open' once. The choice of what to show lives on the device (VIP_KEY), not in the progress that moves between phones.
  var VIP = (CFG.partner && CFG.partner.vip) || { enabled: false }, VIP_KEY = 'dribit.vip.v1';
  // 0.78: plain = the offers in the app's own colors, not the dark green and gold box (Jonathan 27.12)
  if (VIP.plain) document.documentElement.classList.add('vip-plain');
  function vipPartners() { return livePartners().filter(function (p) { return p.offer; }); }
  function vipOn() { return !!(VIP.enabled && CFG.partner.profile && CFG.partner.profile.enabled && vipPartners().length); }
  function vipLocked() { return vipOn() && !acctUnlock().open; }
  function vipNeed() { return (CFG.partner.profile.minXp || 0); }
  function vipSeen() { try { return JSON.parse(localStorage.getItem(VIP_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function vipMark(k, v) { var o = vipSeen(); o[k] = v; try { localStorage.setItem(VIP_KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function vipText(t) {
    var ps = vipPartners(), num = function (x) { return +String(x || '').replace(/[^0-9]/g, '') || 0; };
    var top = ps.slice().sort(function (a, b) { return num(b.offer.bonus) - num(a.offer.bonus); })[0];
    return fillIn(t, { left: fmt(acctUnlock().toGo), need: fmt(vipNeed()), max: top.offer.bonus, deposit: String(top.offer.deposit).replace(/ /g, '\u00a0'), partners: heAnd(ps.map(function (p) { return p.name; })) });
  }
  function vipCard(locked, tilt) {
    return '<div class="vip-card' + (locked ? ' locked' : '') + (tilt ? ' tilt' : '') + '">' +
      '<span class="vc-top"><span>' + esc(VIP.brand) + '</span>' + (locked ? ICON.lock : ICON.unlock) + '</span>' +
      '<b class="vc-sum">' + (locked ? vipText(VIP.sum) : esc(VIP.name)) + '</b>' +
      '<span class="vc-sub">' + vipText(locked ? VIP.sub : VIP.openSub) + '</span>' +
      '<span class="vc-logos">' + vipPartners().map(partnerLogo).join('') + '</span></div>';
  }
  function vipBar() {
    return '<div class="vip-bar"><span class="bar gold"><i style="width:' + fillPct(S.xp / Math.max(1, vipNeed())) + '%"></i></span>' +
      '<span class="vb-num">' + fmt(S.xp) + ' מתוך ' + fmt(vipNeed()) + ' נקודות</span></div>';
  }
  // about how many lessons are left, and the one true reason to come tomorrow: from a streak of N days points count more
  function vipHint() {
    var tier = sbTiers().filter(function (t) { return t.days > currentStreak(); })[0];
    return lessonsToGo(acctUnlock().toGo) + (tier ? ' ברצף של ' + tier.days + ' ימים כל שיעור נותן ' + timesText(tier.times) + ' נקודות.' : '');
  }
  function vipFine() { return '<p class="fine vip-fine">' + esc(CFG.partner.doneEyebrow) + '</p>'; }
  function vipKind() {
    if (!vipOn() || !VIP.popups || S.team || !S.status) return null;
    var seen = vipSeen(), t = dayKey();
    if (!vipLocked()) return seen.o ? null : 'open';
    if (seen.o) vipMark('o', null); // the progress was reset: the card can be earned again
    if (!doneCount() || !shown(currentLesson())) return null;
    if (todayXp() > 0) return seen.a === t || doneCount() < (VIP.afterLessons || 1) ? null : 'after';
    return S.firstDay !== t && seen.b !== t ? 'back' : null;
  }
  // gets: what else the same level opened (from the level-up sheet, which this one replaces)
  function vipSheet(kind, gets) {
    var cur = currentLesson(), can = !!cur && enCanStart(), open = kind === 'open';
    openAsked = true;
    vipMark(open ? 'o' : kind === 'after' ? 'a' : 'b', open ? 1 : dayKey());
    if (open) track('vip_unlocked', { by: S.xp >= vipNeed() ? 'points' : 'lesson', lessons_done: doneCount(), days_since_first: daysBetween(S.firstDay, dayKey()), $set: { vip_open: true } });
    track('vip_popup_shown', { kind: kind, to_go_band: open ? null : pointsBand(acctUnlock().toGo), lessons_done: doneCount(), day_n: daysBetween(S.firstDay, dayKey()), can_start: can });
    var go = function (label) {
      return can ? '<button class="btn gold" data-act="vip-lesson" data-kind="' + kind + '" data-id="' + esc(cur.id) + '">' + ICON.play + esc(label) + '</button>'
        : '<button class="btn gold" data-act="vip-later" data-kind="' + kind + '">' + esc(VIP.tomorrow) + '</button>';
    };
    if (open) {
      sfx.level(); buzz([30, 40, 70], 'success'); confetti(true);
      var byPts = S.xp >= vipNeed();
      openSheet('<div class="vip-pop open"><h3>' + esc(VIP.openTitle) + '</h3>' + (byPts ? '<p class="lead">' + vipText(VIP.openLead) + '</p>' : '') + vipCard(false, true) +
        (gets ? '<div class="vip-gets"><span>ועוד נפתח לך</span><ul class="lu-gets">' + gets + '</ul></div>' : '') +
        '<button class="btn gold" data-act="vip-see" data-kind="open">' + esc(VIP.see) + '</button>' +
        '<button class="btn text" data-act="vip-later" data-kind="open">' + esc(VIP.later) + '</button>' + vipFine() + '</div>', 'vip-sheet');
      return;
    }
    openSheet('<div class="vip-pop"><h3>' + vipText(kind === 'back' ? VIP.backTitle : VIP.lockedTitle) + '</h3>' + vipCard(true) + vipBar() +
      '<p class="lead">' + vipHint() + '</p>' + go(kind === 'back' ? VIP.today : VIP.more) +
      (can ? '<button class="btn text" data-act="vip-later" data-kind="' + kind + '">' + esc(kind === 'back' ? VIP.later : VIP.tomorrow) + '</button>' : '') + vipFine() + '</div>', 'vip-sheet');
  }
  function vipOffersSheet() {
    var P = CFG.partner, ps = vipPartners();
    openSheet('<div class="compare on-done vip-offers"><h3>' + esc(VIP.name) + '</h3><div class="eyebrow">' + esc(P.doneEyebrow) + '</div>' +
      standCard('vip') + offerList(ps, 'vip', true) + '<p class="fine">' + esc(P.notRanking) + '</p>' +
      '<button class="btn text" data-act="close-sheet">סגירה</button></div>', 'tall vip-sheet');
  }
  // the locked card on a page (the profile, the done screen of an investing lesson, the comparison)
  function vipLockedBox(btn) {
    return '<div class="vip-box"><b class="vb-title">' + vipText(VIP.lockedTitle) + '</b>' + vipCard(true) + vipBar() + '<p class="vb-hint">' + vipHint() + '</p>' + (btn || '') + vipFine() + '</div>';
  }

  // ---------- 0.78: "איפה אתם עומדים היום?" above the offers (config.partner.stand) ----------
  // One question and never a gate: the offers stay under it whatever the answer. It takes the place of the deposit
  // question that sat inside every offer (linkFirst). The answer is kept on the device (S.stand) and can be changed.
  // Each answer has its own short way on: our WhatsApp, "what scares you most?" with a short answer per fear, "when
  // will you have money aside?" with the emergency-fund lesson, or nothing (comparing: the offers are right there).
  var ST = (CFG.partner && CFG.partner.stand) || {}, standPrev = null;
  function standOn() { return !!(ST.enabled && ST.q && (ST.options || []).length); }
  function optById(list, id) { return (list || []).filter(function (o) { return o && o.id === id; })[0] || null; }
  // a link to our WhatsApp with a first line already written; with no number in the config, the contact sheet
  function helpLink(label, text, from, cls) {
    var wa = waNumber();
    return wa ? '<a class="' + (cls || 'link') + '" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(text || '') + '" target="_blank" rel="noopener" data-act="partner-help" data-from="' + esc(from) + '">' + ICON.whatsapp + '<span>' + esc(label) + '</span></a>'
      : '<button class="' + (cls || 'link') + '" data-act="contact" data-from="' + esc(from) + '">' + esc(label) + '</button>';
  }
  function standChips(act, list, cur, place) {
    return '<div class="stand-chips">' + list.map(function (o) {
      return '<button class="chip-btn" data-act="' + act + '" data-v="' + esc(o.id) + '" data-place="' + esc(place) + '" aria-pressed="' + (o.id === cur) + '">' + esc(o.label) + '</button>';
    }).join('') + '</div>';
  }
  function standLesson(l) { return shown(l) ? '<button class="link" data-act="preview" data-id="' + esc(l.id) + '">לשיעור "' + esc(l.title) + '"</button>' : ''; }
  function standCard(place) {
    if (!standOn()) return '';
    var st = S.stand, cur = st && optById(ST.options, st.a), dp = ' data-place="' + esc(place) + '"';
    if (!cur) {
      return '<div class="stand"' + dp + '><b>' + esc(ST.q) + '</b><div class="stand-opts">' + ST.options.map(function (o) {
        return '<button class="chip-btn" data-act="partner-stand" data-v="' + esc(o.id) + '"' + dp + '>' + esc(o.label) + '</button>';
      }).join('') + '</div></div>';
    }
    var more = '';
    if (cur.id === 'want' && ST.want) more = '<p class="stand-p">' + esc(ST.want.text) + '</p>' + helpLink(ST.want.wa, ST.want.waText, 'stand_want') + standAmount(place);
    else if (cur.id === 'afraid' && ST.afraid && (ST.afraid.options || []).length) {
      var f = optById(ST.afraid.options, st.fear);
      more = '<b class="stand-q2">' + esc(ST.afraid.q) + '</b>' + standChips('partner-stand-fear', ST.afraid.options, st.fear, place) +
        (f ? '<p class="stand-p">' + esc(f.text) + '</p>' + (f.wa ? helpLink(ST.afraid.wa, ST.afraid.waText, 'stand_fear') : '') + standLesson(BY_ID[f.lessonId]) +
          (f.compare ? '<button class="link" data-act="unit" data-id="' + esc(CFG.partner.unitId) + '">' + esc(CFG.partner.doneBack) + '</button>' : '') + standAmount(place) : '');
    } else if (cur.id === 'later' && ST.later && (ST.later.options || []).length) {
      more = '<b class="stand-q2">' + esc(ST.later.q) + '</b>' + standChips('partner-stand-when', ST.later.options, st.when, place) +
        (st.when === 'discharge' && (disRemOn() || disRemLive()) ? disRemAsk(place) : optById(ST.later.options, st.when) ? '<p class="stand-p">' + esc(ST.later.done) + '</p>' + standLesson(BY_ID[ST.later.lessonId]) : '');
    }
    return '<div class="stand done"' + dp + '><div class="stand-ans">' + ICON.check + '<span>' + esc(cur.label) + '</span></div>' + more +
      '<button class="link quiet" data-act="partner-stand" data-v="undo"' + dp + '>' + esc(ST.undo || 'לשנות את התשובה') + '</button></div>';
  }
  // 0.89 (config.partner.stand.amount): a short survey after "I have money aside": how much could you deposit this year, in
  // ranges. The answer changes nothing on the screen, and is kept under the key 'stand' next to the answer of lesson 5.2.
  function standAmount(place) {
    var C = ST.amount || {}, bands = CFG.investAmountBands || [], dp = ' data-place="' + esc(place) + '"';
    if (!C.enabled || !bands.length) return '';
    if (S.amount.stand) return '<div class="stand-ans">' + ICON.check + '<span>' + esc(C.thanks) + '</span></div>';
    return '<b class="stand-q2">' + esc(C.q) + '</b><p class="stand-p">' + esc(C.note) + '</p><div class="stand-chips">' + bands.map(function (b) {
      return '<button class="chip-btn" data-act="partner-stand-amount" data-v="' + esc(b.id) + '"' + dp + '>' + esc(b.label) + '</button>';
    }).join('') + '</div><button class="link quiet" data-act="partner-stand-amount" data-v="skip"' + dp + '>' + esc(C.skip) + '</button>';
  }

  // ---------- 0.89: a reminder for the discharge (config.partner.stand.later.remind) ----------
  // Whoever answered "after the discharge" can ask to be reminded: one tap, and the month of the discharge when the app does
  // not know it yet (the "how much is left" tool may already have the enlistment date). From the first of that month one
  // sheet over home says so, once. In the iPhone app, with the reminders on, the phone also shows one message that day.
  // The month stays on the phone: the events carry only a range of months.
  var DR = (ST.later && ST.later.remind) || {}, disRemPick = 0, disRemOwn = false; // disRemPick: how many months are offered (0 = not choosing). disRemOwn: a reminder was cancelled, so next time the person picks the month
  function disRemOn() { return !!DR.enabled && leftSoldier(); } // who is asked
  // a reminder that was set and was not shown yet. Someone who was discharged before the day still gets it (the grant comes
  // up to 60 days later), and can still cancel it
  function disRemLive() {
    var r = S.disRem;
    return !!(DR.enabled && S.status !== 'civ' && r && r.month && isDayKey(r.due) && !r.shown && daysBetween(r.due, dayKey()) <= (DR.untilDays || 60));
  }
  function disRemName(m) { return LEFT_MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4); }
  function disRemKnown() {
    if (disRemOwn || S.status === 'pre') return null; // the tool's list of years does not fit someone who is about to finish
    var sp = leftSpan(leftState());
    return sp && !sp.over && sp.dy ? sp.dy + '-' + ('0' + (sp.dm + 1)).slice(-2) : null;
  }
  function disRemAsk(place) {
    var r = S.disRem, dp = ' data-place="' + esc(place) + '"', now = new Date(), opts = '';
    var head = function (t) { return '<div class="stand-ask"><span class="rc-ic">' + ICON.bell + '</span><b>' + esc(t) + '</b></div>'; };
    // only while it is still ahead: after it was shown (or its time passed) there is nothing left to promise
    if (disRemLive()) {
      var due = parseDay(r.due), ahead = dayKey() < r.due;
      var first = r.due === r.month + '-01', mName = LEFT_MONTHS[due.getMonth()];
      return (!ahead ? '<div class="stand-ans">' + ICON.bell + '<span>' + esc(DR.next) + '</span></div>' :
        '<div class="stand-date"><span class="sd-cal" aria-hidden="true"><b>' + (first ? mName : due.getDate()) + '</b><small>' + (first ? due.getFullYear() : mName) + '</small></span><div>' +
        '<b>' + (first ? fillIn(DR.set, { month: disRemName(r.month) }) : fillIn(DR.setDay, { date: due.getDate() + '.' + (due.getMonth() + 1) })) + '</b>' +
        '<span>' + esc(IS_NATIVE && S.reminder && S.reminder.on ? DR.wherePhone : DR.whereApp) + '</span></div></div>') +
        '<button class="link quiet" data-act="discharge-remind" data-v="off"' + dp + '>' + esc(DR.off) + '</button>';
    }
    if (r) return '<p class="stand-p">' + esc(ST.later.done) + '</p>' + standLesson(BY_ID[ST.later.lessonId]);
    if (disRemPick) {
      for (var i = 0; i < disRemPick; i++) {
        var m = dayKey(new Date(now.getFullYear(), now.getMonth() + i, 1)).slice(0, 7);
        opts += '<button class="chip-btn" data-act="discharge-month" data-v="' + m + '"' + dp + '>' + LEFT_MONTHS[+m.slice(5) - 1] + '<small>' + m.slice(0, 4) + '</small></button>';
      }
      return head(DR.when) + '<div class="stand-months" role="group" aria-label="' + esc(DR.when) + '">' + opts + '</div>' +
        (disRemPick < 36 ? '<button class="link quiet" data-act="discharge-month" data-v="more"' + dp + '>' + esc(DR.more) + '</button>' : '');
    }
    return head(DR.q) + '<div class="stand-row"><button class="btn" data-act="discharge-remind" data-v="yes"' + dp + '>' + esc(DR.yes) + '</button>' +
      '<button class="btn text" data-act="discharge-remind" data-v="no"' + dp + '>' + esc(DR.no) + '</button></div>';
  }
  function disRemSet(month, known, place) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return;
    var today = dayKey(), first = month + '-01', n = (+month.slice(0, 4) - +today.slice(0, 4)) * 12 + (+month.slice(5) - +today.slice(5, 7));
    disRemPick = 0;
    // a discharge in this very month: a week from now
    S.disRem = { month: month, due: first > today ? first : dayKey(addDays(parseDay(today), 7)), day: today, shown: null };
    save();
    track('discharge_reminder_set', { months_band: n < 3 ? '0-2' : n < 6 ? '3-5' : n < 12 ? '6-11' : '12+', known: !!known, place: place || null, reminders_on: !!(S.reminder && S.reminder.on) });
    if (IS_NATIVE) nativeReminderPlan();
  }
  function disRemClear() {
    // true = one was still waiting (a reminder that was already shown is not a cancelled one)
    var had = !!(S.disRem && S.disRem.month), live = disRemLive();
    S.disRem = null; disRemPick = 0;
    if (had) { save(); if (IS_NATIVE) nativeReminderPlan(); }
    return live;
  }
  function disRemDue() {
    return disRemLive() && dayKey() >= S.disRem.due;
  }
  // one message on the phone, planned together with the daily reminders (each plan replaces the one before it).
  // The id has no month in it, because a tap on the message sends the id
  function disRemItem() {
    var r = S.disRem;
    if (!disRemLive()) return [];
    var at = parseDay(r.due); at.setHours(+RCFG.hour || 18, 0, 0, 0);
    return at.getTime() > Date.now() + 60000 ? [{ id: 'discharge', kind: 'discharge', at: at.getTime(), title: DR.pushTitle, body: DR.pushBody }] : [];
  }
  function disRemSheet(from) {
    var r = S.disRem;
    if (!disRemLive()) return;
    openAsked = true; askOpenedAt = Date.now();
    r.shown = dayKey(); save();
    if (IS_NATIVE) nativeReminderPlan(); // the message planned for this evening is not needed any more
    track('discharge_reminder_shown', { from: from || 'home', days_since_set: isDayKey(r.day) ? daysBetween(r.day, dayKey()) : null, lessons_done: doneCount() });
    flush();
    var tool = toolInfo('discharge');
    openSheet('<div class="follow" data-follow="discharge"><div class="ask-ic">' + ICON.bell + '</div><h3>' + esc(DR.title) + '</h3>' +
      '<div class="dr-line"><div><i>' + ICON.gradCap + '</i><b>' + esc(DR.from) + '</b></div><span>' + esc(DR.gap) + '</span><div class="to"><i>' + ICON.coinStack + '</i><b>' + esc(DR.to) + '</b></div></div>' +
      '<p class="lead">' + esc(DR.lead) + '</p>' +
      (tool && tool.open ? '<button class="btn" data-act="tool" data-id="discharge" data-from="discharge_reminder">' + esc(DR.calc) + '</button>' : '') +
      '<button class="btn ghost" data-act="home-offer" data-from="discharge_reminder">' + esc(DR.compare) + '</button>' +
      '<button class="btn text" data-act="close-sheet">' + esc(DR.later) + '</button></div>', 'ask-follow');
    followFocus();
  }

  // ---------- 0.89: the comparison on home, near the discharge and after it (config.partner.homeCard) ----------
  // For the statuses in the config only, from minDays active days, and only when no other card is on home. A tap opens the
  // comparison of the investing unit by itself. "Not now", and a tap too, put the card away for hideDays days.
  // Home opens on the card only until it was seen once. After that it opens on the next lesson, as always (calmPath).
  var HOME_OFFER_KEY = 'dribit.homeOffer.v1', HOME_OFFER_SEEN = 'dribit.homeOfferSeen.v1', homeOfferSeen = false;
  function homeOffer() {
    var P = CFG.partner, C = P && P.homeCard;
    if (!C || !C.enabled || (C.statuses || []).indexOf(S.status) < 0 || !doneCount() || (S.seenDays || 0) < (C.minDays || 0) || !compareUnit()) return '';
    try { var x = localStorage.getItem(HOME_OFFER_KEY); if (isDayKey(x) && daysBetween(x, dayKey()) < (C.hideDays || 30)) return ''; } catch (e) { return ''; }
    if (!homeOfferSeen) setTimeout(homeOfferWatch, 0);
    var before = false;
    try { before = !!localStorage.getItem(HOME_OFFER_SEEN); } catch (e) { /* ignore */ }
    return '<div class="card reminder-card home-offer' + (before ? ' home-offer-seen' : '') + '"><div class="eyebrow">' + esc(livePartners().length ? C.eyebrow : 'השוואה · לא המלצה') + '</div><b class="ho-title">' + esc(C.title) + '</b>' +
      '<div class="ho-tiles">' + (C.tiles || []).map(function (t) { return '<div class="ho-tile ' + esc(t.id) + '">' + (ICON[t.icon] || '') + '<span>' + esc(t.label) + '</span></div>'; }).join('') + '</div>' +
      '<div class="row"><button class="btn" data-act="home-offer" data-from="home">' + esc(C.cta) + '</button><button class="btn text" data-act="home-offer-hide">' + esc(C.later) + '</button></div></div>';
  }
  // counted like the offers (offersWatch): only after a second on the screen with nothing over it, because home may glide
  // past the card or open with a sheet on top. Looks once a second, and only while an unseen card is on home.
  var homeOfferT = null;
  function homeOfferWatch() {
    if (homeOfferT) return;
    var was = false;
    homeOfferT = setInterval(function () {
      var el = root.querySelector('.home-offer');
      if (!el || homeOfferSeen) { clearInterval(homeOfferT); homeOfferT = null; return; }
      if (!offerOnScreen(el)) { was = false; return; }
      if (!was) { was = true; return; }
      homeOfferSeen = true;
      try { localStorage.setItem(HOME_OFFER_SEEN, dayKey()); } catch (e) { /* ignore */ }
      track('partner_home_viewed', { partners: livePartners().length, lessons_done: doneCount() });
    }, 1000);
  }
  function compareUnit() {
    var P = CFG.partner;
    return (P && (P.showComparison || P.enabled) && (P.options || []).length && UNITS.filter(function (u) { return String(u.id) === String(P.unitId); })[0]) || null;
  }
  function homeOfferHide() { try { localStorage.setItem(HOME_OFFER_KEY, dayKey()); } catch (e) { /* ignore */ } }
  function homeOfferOpen(from) {
    var u = compareUnit();
    if (!u) return;
    track(from === 'home' ? 'partner_home_tapped' : 'discharge_reminder_compare', { partners: livePartners().length, lessons_done: doneCount() });
    if (from === 'home') { homeOfferHide(); if (view === 'home') render(); }
    openSheet(compareCard(u, from === 'home' ? 'home_card' : 'discharge_reminder') + '<button class="btn text" data-act="close-sheet">סגירה</button>', 'tall compare-only');
  }

  // every copy of the question on the page (the profile behind a sheet too) is drawn again in place, so an open offer
  // and the scroll stay where they are. from = the copy that was tapped: the focus goes back into it.
  function standRedraw(from) {
    var place = from ? from.getAttribute('data-place') : null, inSheet = !!(from && from.closest('#sheet'));
    Array.prototype.forEach.call(document.querySelectorAll('.stand[data-place]'), function (el) { el.outerHTML = standCard(el.getAttribute('data-place')); });
    var again = Array.prototype.filter.call(document.querySelectorAll('.stand[data-place]'), function (el) {
      return el.getAttribute('data-place') === place && !!el.closest('#sheet') === inSheet;
    })[0];
    var b = again && again.querySelector('button, a');
    if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    try { offersWatch(); } catch (e) { /* ignore */ }
  }
  // 0.78: an offer that was opened low on the screen is brought up, so its link is on the first screen (linkFirst)
  function offerReveal(dt) {
    if (!dt || !dt.open || !dt.isConnected) return;
    var btn = dt.querySelector('.offer-act .btn');
    if (!btn) return;
    var r = btn.getBoundingClientRect(), floor = window.innerHeight || 0;
    if (!dt.closest('#sheet')) {
      // on a page the bottom bar and the line above it cover the end of the screen
      Array.prototype.forEach.call(document.querySelectorAll('.nav, .legal-bar'), function (el) { var t = el.getBoundingClientRect().top; if (t > 0 && t < floor) floor = t; });
    }
    if (r.top >= 0 && r.bottom <= floor - 8) return;
    try { dt.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { /* ignore */ }
  }

  // ---------- 0.78: "איך הלך עם פתיחת החשבון?" (config.partner.followup) ----------
  // Someone taps a partner's link and stalls: until now nothing in the app ever asked them what happened.
  // A tap on a link is now kept on the device (S.ptap). afterHours later, at the next open, one sheet over home asks how
  // it went; whoever got stuck says where and gets a link to our WhatsApp. Closed with no answer: once more after
  // againHours. "Not yet": once more after notyetDays. What the person did at the partner's is known only if they say so.
  var FU = (CFG.partner && CFG.partner.followup) || {};
  function followDue() {
    var t = S.ptap;
    if (!FU.enabled || !t || !t.next || !(FU.options || []).length || !partnerById(t.id)) return false;
    var now = Date.now();
    return now >= t.next && now - t.at < (FU.untilDays || 60) * 864e5;
  }
  function followTapped(id, place) {
    // a new tap starts the count again, unless this person already said the account at this partner is open
    if (!FU.enabled || !id || (S.ptap && S.ptap.id === id && S.ptap.ans === 'opened')) return;
    S.ptap = { id: id, place: place || null, at: Date.now(), n: 0, next: Date.now() + (FU.afterHours || 48) * 36e5, ans: null, where: null, re: false };
    save();
  }
  function followHours() { return S.ptap ? Math.round((Date.now() - S.ptap.at) / 36e5) : null; }
  function followOpts(act, list) {
    return '<div class="stand-opts">' + list.map(function (o) {
      return '<button class="chip-btn" data-act="' + act + '" data-v="' + esc(o.id) + '">' + esc(o.label) + '</button>';
    }).join('') + '</div>';
  }
  // the sheet's first button is "later": the focus goes to the question itself, so no ring sits on the way out
  function followFocus() {
    var h = document.querySelector('#sheet .follow h3');
    if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function followSheet() {
    if (!followDue()) return;
    var t = S.ptap, p = partnerById(t.id);
    openAsked = true;
    t.n += 1;
    // closed with no answer: once more after againHours, up to maxShows (the second round of "not yet" is its last)
    t.next = !t.re && t.n < (FU.maxShows || 2) ? Date.now() + (FU.againHours || 72) * 36e5 : null;
    save();
    track('partner_followup_shown', { partner_id: t.id, n: t.n, hours_since: followHours(), again: !!t.re, lessons_done: doneCount() });
    flush();
    askOpenedAt = Date.now();
    openSheet('<div class="follow" data-follow="ask"><h3>' + esc(FU.title) + '</h3><p class="lead">' + fillIn(FU.lead, { name: p.name }) + '</p>' +
      followOpts('partner-follow', FU.options) +
      '<button class="btn text" data-act="close-sheet">' + esc(FU.later || 'אחר כך') + '</button></div>', 'ask-follow');
    followFocus();
  }
  function followAnswer(v) {
    var t = S.ptap;
    if (!t || !optById(FU.options, v)) return;
    t.ans = v; t.where = null;
    // "not yet" is asked once more, notyetDays later; every other answer ends it
    if (v === 'notyet' && !t.re) { t.re = true; t.next = Date.now() + (FU.notyetDays || 7) * 864e5; } else t.next = null;
    save();
    track('partner_followup_answered', { partner_id: t.id, answer: v, n: t.n, hours_since: followHours(), $set: { partner_followup: v } });
    flush();
    if (v === 'stuck' && (FU.stuck || []).length) {
      openSheet('<div class="follow" data-follow="where"><h3>' + esc(FU.stuckQ) + '</h3>' + followOpts('partner-follow-where', FU.stuck) +
        '<button class="btn text" data-act="close-sheet">' + esc(FU.close || 'סגירה') + '</button></div>', 'ask-follow');
      followFocus();
      return;
    }
    closeSheet();
    toast(ICON.check + '<b>' + esc((FU.thanks || {})[v] || 'תודה!') + '</b>', 'info', 2600);
  }
  function followWhere(v) {
    var t = S.ptap, x = optById(FU.stuck, v);
    if (!t || !x) return;
    var p = partnerById(t.id);
    t.where = v; save();
    track('partner_followup_stuck', { partner_id: t.id, where: v, hours_since: followHours(), $set: { partner_stuck: v } });
    flush();
    var text = String(FU.waText || '').replace('{name}', p ? p.name : '').replace('{where}', x.label);
    openSheet('<div class="follow" data-follow="help"><div class="ask-ic">' + ICON.chat + '</div><h3>' + esc(FU.help) + '</h3>' +
      helpLink(FU.wa, text, 'followup', 'btn wa') +
      '<button class="btn text" data-act="close-sheet">' + esc(FU.close || 'סגירה') + '</button></div>', 'ask-follow');
  }

  function accountCard() {
    var P = CFG.partner, C = P && P.profile;
    if (!C || !C.enabled) return '';
    var ps = livePartners().filter(function (p) { return p.offer; });
    if (!ps.length) return '';
    var u = acctUnlock(), head = '<div class="sk-head"><h2>' + esc(C.title) + '</h2>' +
      (u.open ? '' : '<span class="chip">' + ICON.lock + 'נעול</span>') + '</div>';
    if (acctSeen !== (u.open ? 'open' : 'locked')) {
      acctSeen = u.open ? 'open' : 'locked';
      // 0.45.3: the card is open to everyone (config.partner.profile.minXp 0); lessons_done tells who sees it early
      track('partner_profile_viewed', { open: u.open, partners: ps.length, to_go_band: u.open ? null : pointsBand(u.toGo), lessons_done: doneCount() });
    }
    if (!u.open && vipOn()) return vipLockedBox(nextStepBtn('start').replace('class="btn"', 'class="btn gold"'));
    if (!u.open) {
      var lsn = u.lessons[0], pct = fillPct(S.xp / Math.max(1, C.minXp));
      return '<div class="card acct-card locked">' + head + '<p class="fine">' + esc(C.lockedLead) + '</p>' +
        '<span class="bar gold"><i style="width:' + pct + '%"></i></span>' +
        '<p class="lock-note">' + ICON.lock + '<span>נפתח בשלב ' + u.level + ', עוד ' + plural(u.toGo, 'נקודה אחת', 'נקודות') + ' (' + lessonsToGo(u.toGo).replace(/\.$/, '') + ')' +
          (lsn ? ', או מיד כשמסיימים את השיעור "' + esc(lsn.title) + '".' : '.') + '</span></p>' +
        nextStepBtn('start') + '</div>';
    }
    return '<div class="card acct-card' + (vipOn() ? ' vip-box' : '') + '"><div class="compare on-done">' + head +
      '<div class="eyebrow">' + esc(P.doneEyebrow || 'לא המלצה') + '</div>' +
      '<p class="lead">' + esc(ps.length > 1 ? C.openLead : P.doneLead) + '</p>' +
      // the eyebrow above already says "קישור הפניה · לא המלצה"; the chip repeated it, so the table version leaves it out
      (ps.length > 1 && P.table && P.table.enabled ? '' : '<span class="chip gold">' + esc(ps.length > 1 && P.paidLineMany ? P.paidLineMany : P.paidLine) + '</span>') +
      standCard('profile') + offerList(ps, 'profile', true) +
      '<p class="fine">' + esc(P.notRanking) + '</p>' +
      '<button class="link" data-act="unit" data-id="' + esc(P.unitId) + '">' + esc(C.compareLink || P.doneBack) + '</button></div></div>';
  }

  // 0.30 (13.11, the funnel to the trading-account offers): on the done screen of an investing lesson (config.partner.doneTeaser),
  // the first time it is finished, one small card: "want to start for real? there is a benefit". A tap opens a sheet with the same
  // folded offer trays as the profile (place 'done_teaser'). Never on a replay, never next to 5.2's own offer, and the lesson's
  // id goes with every event, so the report can say which lesson brings people to the offers.
  var teaserSeen = {};
  function teaserInfo(l) {
    var P = CFG.partner, C = P && P.doneTeaser;
    if (!C || !C.enabled || !l || (C.lessons || []).indexOf(l.id) < 0 || (P.offerLessons || []).indexOf(l.id) >= 0) return null;
    var ps = livePartners().filter(function (p) { return p.offer; });
    return ps.length ? { C: C, ps: ps } : null;
  }
  function doneTeaser(s, l) {
    var first = s.mode === 'lesson' && s.firstTime;
    if (first && abArm('tease') === 'late') { l = teaserLate(s, l); if (!l) return ''; }
    var t = first ? teaserInfo(l) : null;
    if (!t) return '';
    if (teaserSeen[l.id] !== s) { teaserSeen[l.id] = s; track('partner_teaser_viewed', { lesson_id: l.id, held: !!(s.lesson && s.lesson.id !== l.id), place: 'done_teaser', locked: vipLocked(), partners: t.ps.length, lessons_done: doneCount() }); if (vipLocked()) vipMark('a', dayKey()); }
    if (vipLocked()) return vipLockedBox(''); // 0.74: the button under it already goes on to the next lesson. The mark keeps the 'after' popup from repeating it on home
    var names = t.ps.map(function (p) { return p.name; });
    var who = heAnd(names);
    // 0.45: the highest benefit in big type, three short lines and a full button
    var max = 0;
    t.ps.forEach(function (p) { var v = +String(p.offer.bonus || '').replace(/[^0-9]/g, ''); if (v > max) max = v; });
    var big = t.C.big && max ? '<div class="dt-big"><span class="dt-sum">' + fillIn(t.C.big, { max: fmt(max) + ' ₪' }) + '</span>' +
      (t.C.bigNote ? '<span class="dt-note">' + esc(t.C.bigNote) + '</span>' : '') + '</div>' : '';
    var pts = (t.C.points || []).length
      ? '<ul class="dt-points">' + t.C.points.map(function (x) { return '<li>' + ICON.check + '<span>' + fillIn(x, { partners: who }) + '</span></li>'; }).join('') + '</ul>'
      : '<p>' + fillIn(t.C.text, { partners: who }) + '</p>';
    return '<div class="card done-teaser' + (big ? ' has-big' : '') + '"><div class="eyebrow">' + esc(t.C.eyebrow || CFG.partner.doneEyebrow) + '</div>' +
      '<b>' + esc(t.C.title) + '</b>' + big + pts +
      '<button class="btn' + (big ? '' : ' ghost') + '" data-act="teaser" data-id="' + esc(l.id) + '">' + ICON.coins + '<span>' + esc(t.C.cta) + '</span></button></div>';
  }
  // 0.89 (config.teaserDaysTest): in the 'late' arm the card waits until the person was in the app on minDays days. A card
  // that was held comes after the next lesson once they were, so the test is about when and not about whether.
  // The lesson whose card this done screen shows, or null.
  var TEASE_KEY = 'dribit.teaseHeld.v1';
  function teaserLate(s, l) {
    var min = +(CFG.teaserDaysTest || {}).minDays || 0, own = !!teaserInfo(l), held = null;
    if ((S.seenDays || 0) < min) {
      if (own && !s.teaseHeld) {
        s.teaseHeld = true;
        try { localStorage.setItem(TEASE_KEY, l.id); } catch (e) { /* ignore */ }
        track('partner_teaser_held', { lesson_id: l.id, min_days: min, lessons_done: doneCount() });
      }
      return null;
    }
    if (s.teaseL) return BY_ID[s.teaseL] || null;
    try { held = localStorage.getItem(TEASE_KEY); } catch (e) { /* ignore */ }
    // never next to the offer that lesson 5.2 has of its own
    var show = own ? l : (CFG.partner.offerLessons || []).indexOf(l.id) < 0 && held && teaserInfo(BY_ID[held]) ? BY_ID[held] : null;
    if (show) { s.teaseL = show.id; try { localStorage.removeItem(TEASE_KEY); } catch (e) { /* ignore */ } }
    return show;
  }
  function teaserSheet(id, from) {
    var l = BY_ID[id], t = teaserInfo(l), P = CFG.partner;
    if (!t) return;
    track('partner_teaser_tapped', { lesson_id: l.id, place: 'done_teaser', from: from || 'done', partners: t.ps.length, lessons_done: doneCount() });
    openSheet('<div class="compare on-done teaser-sheet"><h3>' + esc(t.C.sheetTitle || t.C.title) + '</h3>' +
      '<div class="eyebrow">' + esc(P.doneEyebrow || 'לא המלצה') + '</div>' +
      '<p class="lead">' + esc(t.ps.length > 1 ? P.doneLeadMany : P.doneLead) + '</p>' +
      (t.C.first && !(linkFirst() && t.ps.every(openingOn)) ? '<p class="offer-caution">' + ICON.info + '<span>' + esc(t.C.first) + '</span></p>' : '') +
      standCard('done_teaser') + offerList(t.ps, 'done_teaser', true) +
      '<p class="fine">' + esc(P.notRanking) + '</p>' +
      '<button class="link" data-act="unit" data-id="' + esc(P.unitId) + '">' + esc(P.doneBack) + '</button>' +
      '<button class="btn text" data-act="close-sheet">אחר כך</button></div>', 'tall');
  }

  function legalSheet() {
    // 0.63: the same sentence came once per company ("קישור הפניה: אם פותחים דרכו חשבון ב..."), three paragraphs in a
    // row. With two companies or more it is said once, with all the names (the wording of the "מי אנחנו" sheet); a
    // single company keeps its own approved sentence.
    var ds = partnerDisclosures(), names = livePartners().map(function (p) { return p.name; });
    var refText = ds.length > 1 && names.length > 1
      ? 'יש באפליקציה קישורי הפניה ל' + esc(heAnd(names)) + '. אם פותחים דרכם חשבון, אנחנו עשויים לקבל הטבה. זו לא המלצה.'
      : ds.map(esc).join(' ');
    openSheet('<h3>חשוב לדעת</h3>' +
      '<ul class="facts">' +
      fact(ICON.info, 'teal', 'חינוך פיננסי כללי', esc(CFG.appName) + ' לא נותנת ייעוץ השקעות ולא ממליצה על פעולה מסוימת. לפני החלטה על הכסף שלך כדאי לבדוק מול גורם מוסמך.') +
      fact(ICON.book, 'gold', 'דוגמאות וסכומים', esc(CFG.examplesNote) + ' סכומים רשמיים, כמו הפיקדון והמענק, מופיעים עם התאריך שבו נבדקו.') +
      (refText ? fact(ICON.ext, 'violet', 'קישורי הפניה', refText) : '') +
      fact(ICON.shieldCheck, 'blue', 'נתוני שימוש', 'כדי לשפר את האפליקציה נשלחים נתוני שימוש בלי שם, טלפון או מייל. אפשר לכבות את זה בפרופיל.') +
      '</ul>' +
      (CFG.about ? '<button class="link" data-act="about" data-from="legal">מי עומד מאחורי האפליקציה?</button>' : '') +
      '<button class="btn" data-act="close-sheet">הבנתי</button>');
  }

  // "who we are and how we earn" (config.about): from the bottom of the path, the profile and "important to know"
  // "א, ב וג": Hebrew "and" sticks to the word, with a hyphen before a Latin name or a number ("ו-IBI")
  function heAnd(names) {
    if (names.length < 2) return names.join('');
    var last = String(names[names.length - 1]);
    return names.slice(0, -1).join(', ') + (/^[^\u0590-\u05FF]/.test(last) ? ' ו-\u2060' : ' ו') + last;
  }
  function fillIn(tpl, vars) { return esc(tpl || '').replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? esc(vars[k]) : m; }); }
  function aboutSheet(from) {
    var a = CFG.about;
    if (!a) return;
    var rv = a.reviewer || {}, live = livePartners(), name = esc(CFG.appName);
    from = from || 'home_bottom';
    track('about_opened', { from: from, lessons_done: doneCount(), reviewer_named: !!rv.name, partner_enabled: !!(CFG.partner && CFG.partner.enabled), $set: { about_seen: true } });
    var paras = function (list) { return (list || []).map(function (t) { return '<p class="lead">' + esc(t) + '</p>'; }).join(''); };
    var nums = { lessons: pathLessons().length, units: UNITS.length };
    var who = (a.who || []).map(function (t) { return '<p class="lead">' + fillIn(t, nums) + '</p>'; }).join('');
    var reviewed = rv.name ? fillIn(a.reviewedBy, { name: rv.name, role: rv.role || '' }) : esc(a.notReviewed);
    var names = live.map(function (p) { return p.name; });
    var earn = !live.length ? esc(a.earnNow)
      : live.length === 1 ? fillIn(live[0].about || a.earnPartner, { partner: names[0] })
      : a.earnReferrals && live.every(function (p) { return p.friendReferral && !p.contractSigned; })
        ? fillIn(a.earnReferrals, { partners: heAnd(names) })
      : fillIn(a.earnPartners || a.earnPartner, { partners: names.join(', '), partner: names.join(', ') });
    var wa = waNumber();
    openSheet('<h3>' + esc(a.title) + '</h3>' +
      '<div class="eyebrow">מי עומד מאחורי ' + name + '</div>' + who +
      '<div class="eyebrow">מי בדק את התוכן</div><p class="lead">' + reviewed + '</p>' +
      '<div class="eyebrow">איך ' + name + ' מרוויחה</div><p class="lead">' + earn + '</p>' + paras(a.earnLater) +
      '<p class="fine">' + esc(a.privacy) + ' גרסה ' + esc(CFG.version) + '.</p>' +
      (CT.enabled ? '<button class="btn ghost" data-act="contact" data-from="about">' + ICON.chat + 'צור קשר</button>' : '<button class="btn ghost" data-act="feedback" data-ctx="about">לכתוב לנו</button>') +
      (wa && !CT.enabled ? '<p class="fine center"><a class="link" href="https://wa.me/' + esc(wa) + '?text=' + encodeURIComponent('היי, לגבי ' + CFG.appName + ' ' + CFG.version + ':') + '" target="_blank" rel="noopener">או בוואטסאפ' + (contactName() ? ', ל' + esc(contactName()) : '') + '</a></p>' : '') +
      '<button class="btn" data-act="close-sheet">הבנתי</button>', 'tall');
  }

  function hasProgress() { return S.xp > 0 || !!S.inProgress || doneCount() > 0; }

  // ---------- Progress that goes along to the home-screen app (0.19, iPhone) ----------
  // Jonathan (1.11): "ברגע שאתה מוסיף את האפליקציה לדף הבית... שזה פשוט יעביר". On iPhone the home-screen app starts with
  // its own empty storage. While the app runs in Safari with progress, the page address and the manifest's start address
  // carry it (#i=<transfer code>), so the icon added from here opens with it and the installed app takes it in by itself
  // (boot). iOS takes the icon's address from the page or from the manifest, depending on the version, so both carry it.
  // The code box in the profile stays as a fallback.
  var carryTimer = null, carried = '', manifestJson = null, manifestUrl = '';
  function carrySoon() {
    if (!(IS_IOS || IN_APP_BROWSER) || IN_FRAME || isStandalone()) return;
    clearTimeout(carryTimer);
    carryTimer = setTimeout(carryProgress, 400);
  }
  function carryProgress() {
    if (!S.onboarded || !LESSONS.length || !hasProgress()) return;
    var code = exportCode();
    if (code === carried) return;
    carried = code;
    // 0.33: inside Instagram or TikTok the address carries #x= instead, for "open in the browser" (the browser takes it in)
    try { history.replaceState(history.state, '', (IN_APP_BROWSER ? '#x=' : '#i=') + code); } catch (e) { /* ignore */ }
    if (!IN_APP_BROWSER) carryManifest(code);
  }
  function carryManifest(code) {
    var link = document.querySelector('link[rel="manifest"]');
    if (!link || !window.fetch || !window.Blob || !window.URL || !URL.createObjectURL) return;
    var apply = function () {
      try {
        var abs = function (x) { return new URL(x || './', manifestUrl).href; };
        var m = JSON.parse(JSON.stringify(manifestJson));
        m.start_url = abs(m.start_url).split('#')[0] + '#i=' + code;
        m.scope = abs(m.scope); m.id = abs(m.id);
        m.icons = (m.icons || []).map(function (ic) { var c = {}; for (var k in ic) c[k] = ic[k]; c.src = abs(ic.src); return c; });
        link.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
      } catch (e) { /* the page address still carries it */ }
    };
    if (manifestJson) { apply(); return; }
    manifestUrl = link.href;
    fetch(manifestUrl).then(function (r) { return r.json(); }).then(function (j) { manifestJson = j; apply(); }, function () { /* ignore */ });
  }
  // 0.21 (Jonathan, 3.11: "אך ורק כפתור אחד להוסיף למסך הבית"): no list of steps. A phone browser can't add the icon by
  // itself (iPhone never, Android only when Chrome offers it), so the button shows one picture: an arrow at the button to
  // press, and the one item to pick there.
  var IN_APP_BROWSER = /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|Line\//i.test(navigator.userAgent);
  // ---------- 0.33: out of Instagram's (or TikTok's) built-in browser ----------
  // In
  // there progress is lost once the app closes, and neither the home-screen icon nor reminders work. A line on home and
  // the ask after a lesson open the same address in the phone's browser, with the progress (#x= / ?x=, taken in by boot).
  var IAB_NAME = { instagram: 'אינסטגרם', facebook: 'פייסבוק', tiktok: 'טיקטוק' }[IN_APP] || 'אפליקציה אחרת';
  // 0.40: wentOutAt is this part's own mark. It used to share the name hiddenAt with the app's away clock (further
  // down), which is cleared when the page shows again, so someone who did move to Safari and later came back to
  // Instagram was recorded as "stayed" (and, after a tap on the line, got the steps by hand).
  var inAppBarSeen = false, wentOutAt = 0, META_IAB = IN_APP === 'instagram' || IN_APP === 'facebook';
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') wentOutAt = Date.now(); });
  window.addEventListener('pagehide', function () { wentOutAt = Date.now(); });
  function inAppBar() {
    if (!IN_APP_BROWSER || IS_NATIVE || IN_FRAME) return '';
    if (!inAppBarSeen) { inAppBarSeen = true; track('inapp_prompt_shown', { placement: 'home', in_app: IN_APP, lessons_done: doneCount() }); }
    return '<button class="inapp-bar" data-act="open-browser" data-from="home">' + ICON.ext +
      '<span><b>עדיף בדפדפן.</b> בתוך ' + IAB_NAME + ' ההתקדמות עלולה ללכת לאיבוד</span>' + ICON.chevron + '</button>';
  }
  // this page's address for the browser: without the carry it has now, with the progress when there is any
  function browserUrl(inQuery) {
    var u;
    try { u = new URL(location.href); } catch (e) { return location.href; }
    u.hash = ''; u.searchParams.delete('x'); u.searchParams.set('source', 'inapp_exit');
    var code = S.onboarded && hasProgress() ? exportCode() : '';
    if (code) { if (inQuery) u.searchParams.set('x', code); else u.hash = 'x=' + code; }
    // 0.40: the anonymous id goes along, so the browser continues as the same person and is not counted twice (see adoptUid)
    if (S.share && /^[0-9a-f]{24}$/.test(S.uid)) u.searchParams.set('pu', S.uid);
    return u.href;
  }
  function openInBrowser(from) {
    track('inapp_open_tapped', { from: from, in_app: IN_APP, platform: IS_IOS ? 'ios' : IS_ANDROID ? 'android' : 'other', lessons_done: doneCount(), carried: S.onboarded && hasProgress() });
    flush();
    closeSheet(true);
    var t0 = Date.now();
    try {
      if (IS_ANDROID && META_IAB) {
        // Chrome by name; an intent address can't keep a #, so the progress goes in ?x= (only in Instagram and Facebook,
        // whose browser hands intent addresses to the phone; another app's could show an error page instead of the app)
        var u = new URL(browserUrl(true));
        location.href = 'intent://' + u.host + u.pathname + u.search + '#Intent;scheme=https;package=com.android.chrome;end';
      } else if (IS_IOS) location.href = 'x-safari-' + browserUrl(false); // iOS 17+: opens the address in Safari
    } catch (e) { /* the steps below */ }
    // still here a moment later (the app blocked it, or an older phone): the steps by hand. The address already carries
    // the progress (carryProgress), so "open in the browser" from the app's menu brings it along too.
    setTimeout(function () {
      var stayed = wentOutAt < t0 && document.visibilityState === 'visible';
      if (from === 'auto') { if (stayed) track('inapp_auto_stayed', { in_app: IN_APP }); return; } // the line on home stays
      if (stayed && !sheetOpen) { track('inapp_open_steps', { from: from, in_app: IN_APP }); pointerSheet(); }
    }, (IS_ANDROID && META_IAB) || IS_IOS ? 1500 : 0);
  }
  // 0.33.1 (Jonathan, 17.11: "אם אני אלחץ על הלינק באינסטגרם הוא ישר יפתח את זה בספארי"): a link opened inside Instagram,
  // TikTok or Facebook moves to the phone's browser by itself, once per visit, with the progress. If the app blocks it,
  // nothing shows; the "עדיף בדפדפן" line on home and the ask after a lesson are still there.
  // this visit is about to be moved to the phone's browser (once per visit)
  function escapeDue() {
    if (!IN_APP_BROWSER || IS_NATIVE || IN_FRAME || !(IS_IOS || (IS_ANDROID && META_IAB))) return false;
    try { return !sessionStorage.getItem('dribit.escaped'); } catch (e) { return false; }
  }
  function autoEscape() {
    if (!escapeDue()) return;
    try { sessionStorage.setItem('dribit.escaped', '1'); } catch (e) { return; }
    openInBrowser('auto');
  }
  function pointerSheet() {
    var ios = IS_IOS && !IN_APP_BROWSER;
    var body = IN_APP_BROWSER
      ? '<p class="pt-line">קודם פותחים את הקישור ב' + (IS_IOS ? 'ספארי' : 'כרום') + '</p><p class="pt-sub">לוחצים על ' + ICON.dots + ' ובוחרים "פתיחה בדפדפן".</p>'
      : ios
        ? '<p class="pt-line">לוחצים על ' + ICON.share + ' למטה</p><p class="pt-line">ובוחרים "הוספה למסך הבית" ' + ICON.addHome + '</p>' +
          '<p class="pt-sub">לא רואים את ' + ICON.share + '? הוא בתוך ⋯ שליד הכתובת.</p>'
        : '<p class="pt-line">לוחצים על ' + ICON.dots + ' למעלה</p><p class="pt-line">ובוחרים "הוספה למסך הבית"</p>';
    // 0.24.1: the home-screen icon is fetched again right before the share button, so Safari has it at once
    if (ios) { try { fetch('icons/apple-touch-icon.png?v=logo2').catch(function () { /* ignore */ }); } catch (e) { /* ignore */ } }
    openSheet(body + '<button class="btn text" data-act="close-sheet">הבנתי</button>', 'pointer' + (ios ? ' down' : ' up'));
    var w = document.getElementById('sheet');
    if (w && !IN_APP_BROWSER) w.insertAdjacentHTML('beforeend', '<div class="pt-arrow ' + (ios ? 'down' : 'up') + '" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v17M5 13l7 7 7-7"/></svg></div>');
  }

  // ---------- Progress code (0.21: only for the automatic carry to the home-screen app, #i=; no code to copy or paste) ----------
  function b64url(str) { return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; return decodeURIComponent(escape(atob(str))); }
  function checksum(str) { var n = 0; for (var i = 0; i < str.length; i++) n = (n + str.charCodeAt(i)) % 65536; return ('000' + n.toString(16)).slice(-4); }
  function exportCode() {
    var sub = {};
    TRANSFER_KEYS.forEach(function (k) { if (k in S) sub[k] = S[k]; });
    var cut = dayKey(addDays(new Date(), -30)), days = {}, mistakes = {};
    Object.keys(S.days || {}).forEach(function (k) { if (k >= cut) days[k] = S.days[k]; });
    Object.keys(S.mistakes || {}).forEach(function (k) { if (S.mistakes[k] > 0) mistakes[k] = S.mistakes[k]; });
    sub.days = days; sub.mistakes = mistakes;
    if (sub.pa) { sub.pa = JSON.parse(JSON.stringify(sub.pa)); sub.pa.amount = null; sub.pa.log = []; } // 0.50: the amount never leaves this device
    var body = b64url(JSON.stringify(sub));
    return 'D1.' + body + '.' + checksum(body);
  }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  // a code in the address is untrusted input: prefix, checksum, JSON, then only known fields with sane values
  function parseCode(code) {
    code = String(code || '').trim();
    if (code.length > 60000) return { ok: false, reason: 'bad_fields' };
    var m = /^D1\.([A-Za-z0-9_-]+)\.([0-9a-f]{4})$/.exec(code);
    if (!m) return { ok: false, reason: 'bad_prefix' };
    if (checksum(m[1]) !== m[2]) return { ok: false, reason: 'bad_checksum' };
    var obj;
    try { obj = JSON.parse(unb64url(m[1])); } catch (e) { return { ok: false, reason: 'bad_json' }; }
    if (!isObj(obj) || obj.v !== 3) return { ok: false, reason: 'bad_fields' };
    // 0.33: status null too (lesson 1 done, the status question still waiting): the move out of Instagram can come
    // from lesson 1's done screen, and the browser then asks the question
    if (obj.status !== null && !CFG.statuses.some(function (st) { return st.id === obj.status; })) return { ok: false, reason: 'bad_fields' };
    if (typeof obj.uid !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(obj.uid)) return { ok: false, reason: 'bad_fields' };
    var nums = ['goalXp', 'xp', 'streak', 'bestStreak', 'answered', 'correct'], i;
    for (i = 0; i < nums.length; i++) { var x = obj[nums[i]]; if (typeof x !== 'number' || !isFinite(x) || x < 0) return { ok: false, reason: 'bad_fields' }; }
    var maps = ['days', 'lessons', 'missions', 'mistakes', 'ratings', 'intent', 'amount'];
    for (i = 0; i < maps.length; i++) if (maps[i] in obj && !isObj(obj[maps[i]])) return { ok: false, reason: 'bad_fields' };
    var small = function (x, max) { return typeof x === 'number' && isFinite(x) && x >= 0 && x <= max; };
    var count = function (x) { return small(x, 1e7); };
    var bool = function (x) { return typeof x === 'boolean'; };
    var opt = function (x, f) { return x == null || f(x); };
    var each = function (k, valOk, keyOk) {
      return !(k in obj) || Object.keys(obj[k]).every(function (id) { return (keyOk || okKey)(id) && valOk(obj[k][id]); });
    };
    if (!each('days', count, isDayKey) || !each('mistakes', count) || !each('ratings', okWord) || !each('intent', okWord) || !each('amount', okWord) ||
      !each('lessons', function (r) { return isObj(r) && opt(r.done, bool) && opt(r.best, count) && opt(r.plays, count) && opt(r.fastest, function (x) { return typeof x === 'number' && isFinite(x) && x >= 0; }); }) ||
      !each('missions', function (m) { return isObj(m) && opt(m.done, bool) && opt(m.steps, function (a) { return Array.isArray(a) && a.length <= 20 && a.every(function (x) { return x == null || bool(x); }); }); }))
      return { ok: false, reason: 'bad_fields' };
    if (obj.lastDay != null && !isDayKey(obj.lastDay)) return { ok: false, reason: 'bad_fields' };
    if (obj.lostStreak != null && !(isObj(obj.lostStreak) && isDayKey(obj.lostStreak.lastDay) && count(obj.lostStreak.value))) return { ok: false, reason: 'bad_fields' };
    if (('firstDay' in obj && !isDayKey(obj.firstDay)) || ('contentV' in obj && !small(obj.contentV, 1000))) return { ok: false, reason: 'bad_fields' };
    if ('startUnit' in obj && obj.startUnit != null && !small(obj.startUnit, 1000) && !okKey(obj.startUnit)) return { ok: false, reason: 'bad_fields' };
    if (['sound', 'share'].some(function (k) { return k in obj && !bool(obj[k]); })) return { ok: false, reason: 'bad_fields' };
    var num = function (x) { return typeof x === 'number' && isFinite(x) && x >= 0; };
    if (obj.calc != null && !(isObj(obj.calc) && opt(obj.calc.type, okWord) && opt(obj.calc.months, num) && opt(obj.calc.training, num) && opt(obj.calc.at, num) &&
      opt(obj.calc.trainingEdited, bool) && opt(obj.calc.lone, bool))) return { ok: false, reason: 'bad_fields' };
    if (obj.ref != null && (typeof obj.ref !== 'string' || !/^[\w-]{1,40}$/.test(obj.ref))) obj.ref = null;
    if (('daysOff' in obj && !small(obj.daysOff, 30)) || ('offRetro' in obj && !small(obj.offRetro, 30)) ||
      ('offLevel' in obj && !small(obj.offLevel, CFG.levels.length - 1))) return { ok: false, reason: 'bad_fields' };
    if ('offUsed' in obj && !(Array.isArray(obj.offUsed) && obj.offUsed.length <= 30 && obj.offUsed.every(isDayKey))) return { ok: false, reason: 'bad_fields' };
    if ((obj.offSince != null && !isDayKey(obj.offSince)) || (obj.inviteOffDay != null && !isDayKey(obj.inviteOffDay))) return { ok: false, reason: 'bad_fields' };
    if (['giftPending', 'giftGot', 'offIntroSeen'].some(function (k) { return k in obj && typeof obj[k] !== 'boolean'; })) return { ok: false, reason: 'bad_fields' };
    // 0.10 tools: the shape here; cleanTools() keeps only allow-listed words and plain numbers
    var T = obj.tools;
    if (T != null && !(isObj(T) && opt(T.seen, function (a) { return Array.isArray(a) && a.length <= 20 && a.every(okWord); }) && opt(T.introSeen, bool) &&
      ['check', 'growth', 'fees', 'plan', 'left'].every(function (k) { return T[k] == null || isObj(T[k]); }))) return { ok: false, reason: 'bad_fields' };
    // 0.12 colors: the shape here; cleanSkins() turns an unknown color into forest. Which colors are open follows the xp.
    var K = obj.skins;
    if (K != null && !(isObj(K) && opt(K.id, okWord) && opt(K.seen, function (a) { return Array.isArray(a) && a.length <= 20 && a.every(okWord); }) &&
      opt(K.introSeen, bool))) return { ok: false, reason: 'bad_fields' };
    // 0.28 the walkthrough: one yes/no per screen (cleanState() keeps only the known screens)
    var W = obj.tour;
    if (W != null && !(isObj(W) && Object.keys(W).every(function (k) { return TOUR_IDS.indexOf(k) >= 0 && bool(W[k]); }))) return { ok: false, reason: 'bad_fields' };
    var state = {};
    TRANSFER_KEYS.forEach(function (k) { if (k in obj) state[k] = obj[k]; });
    return { ok: true, reason: null, state: state };
  }
  function importProgress(code, source) {
    var r = parseCode(code);
    if (!r.ok) { track('progress_imported', { ok: false, reason: r.reason, source: source }); return r; }
    if (S.reminder && S.reminder.on) disableReminder('import');
    var seen = S.installSeen, acq0 = S.acq;
    S = migrate(r.state);
    if (!S.acq) S.acq = acq0; // 0.50: a code from before 0.50 says nothing about where the person came from
    applySkin();
    offToast = null;
    S.onboarded = true; S.reminder = null; S.reminderNo = null; S.inProgress = null;
    S.installHidden = isStandalone(); S.installSeen = seen || isStandalone(); S.importedAt = dayKey();
    checkStreakBreak(); offToast = null;
    save(); indexContent(); migrateContent();
    track('progress_imported', { ok: true, reason: null, lessons_done: doneCount(), xp: S.xp, source: source, $set: { transferred: true } });
    session = null;
    setView('home');
    toast(ICON.check + '<b>ההתקדמות עברה</b><span>' + plural(doneCount(), 'שיעור אחד', 'שיעורים') + ' ו-' + plural(S.xp, 'נקודה אחת', 'נקודות') + '</span>', 'info', 3200);
    return r;
  }
  var fbRating = 0, fbMessage = '', waWarned = false;
  // the WhatsApp number for feedback: international digits only (050-1234567 -> 972501234567); '' = show the text for copying
  function waNumber() {
    var n = String((CFG.feedback && CFG.feedback.whatsapp) || '').replace(/\D/g, '').replace(/^00/, '');
    if (!n) return '';
    if (n.charAt(0) === '0' || n.length < 8 || n.length > 15) {
      if (!waWarned) { waWarned = true; console.warn('feedback.whatsapp must be international digits without + or a leading 0, e.g. 972501234567'); }
      return '';
    }
    return n;
  }
  // without an analytics key, or when usage-data sharing is off, feedback goes out by WhatsApp instead of PostHog
  function feedbackViaWhatsApp() { return !(CFG.analytics && CFG.analytics.posthogKey) || !S.share; }
  function contactName() { return (CFG.feedback && CFG.feedback.contactName) || ''; }
  // 0.19 (Jonathan, 1.11: "אני מעדיף במייל, ושיגיע גם לנהוראי"): feedback goes to the waitlist Apps Script, which keeps
  // a row in the "משובים" sheet and emails both of them. Resolves true only when the script says it took it.
  function feedbackMailUrl() { return CFG.feedback && CFG.feedback.email && CFG.waitlist && CFG.waitlist.sheetUrl || ''; }
  function mailFeedback(data) {
    var url = feedbackMailUrl();
    if (!url || !window.fetch || !navigator.onLine) return Promise.resolve(false);
    var req = fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data), redirect: 'follow' })
      .then(function (r) { return r.json(); }).then(function (j) { return !!(j && j.ok); }, function () { return false; });
    var late = new Promise(function (res) { setTimeout(function () { res(false); }, 9000); });
    return Promise.race([req, late]);
  }
  function fbThanks() {
    openSheet('<h3>תודה!</h3><p class="lead">המשוב הגיע. ככה ' + esc(CFG.appName) + ' משתפרת.</p><button class="btn" data-act="close-sheet">סגירה</button>');
    sfx.pair();
  }
  // copies text from a click handler; done(ok) says whether the clipboard took it
  function copyText(text, done) {
    var fallback = function () {
      var ok = false;
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;';
        document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
        ok = !!document.execCommand('copy');
        ta.remove();
      } catch (e) { ok = false; }
      done(ok);
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
      else fallback();
    } catch (e) { fallback(); }
  }
  // when copying fails, the text is shown in the open sheet so it can be selected by hand
  function manualCopy(text, note) {
    var sh = document.querySelector('#sheet .sheet');
    if (!sh) { openSheet('<h3>ההודעה</h3><button class="btn" data-act="close-sheet">סגירה</button>'); sh = document.querySelector('#sheet .sheet'); }
    if (!sh || sh.querySelector('.copy-box')) return;
    var p = document.createElement('p'); p.className = 'fine'; p.textContent = note;
    var ta = document.createElement('textarea'); ta.className = 'copy-box'; ta.setAttribute('readonly', ''); ta.rows = 4; ta.value = text;
    var btn = sh.querySelector('.btn');
    sh.insertBefore(p, btn); sh.insertBefore(ta, btn);
    try { ta.focus(); ta.select(); } catch (e) { /* ignore */ }
  }
  function feedbackSheet(ctx, lessonId) {
    fbRating = 0;
    var faces = ['😣', '🙁', '😐', '🙂', '🤩'];
    var note = '';
    if (feedbackViaWhatsApp() && !feedbackMailUrl()) {
      note = waNumber()
        ? 'המשוב נשלח בוואטסאפ' + (contactName() ? ' ל' + esc(contactName()) : '') + '. ההודעה תיפתח מוכנה, ונשאר רק ללחוץ שליחה.'
        : 'המשוב לא נשלח אוטומטית מהגרסה הזו. אחרי "שליחה" תוכלו להעתיק אותו ולשלוח לנו.';
      note = '<p class="fine">' + note + '</p>';
    }
    openSheet('<h3>מה דעתך?</h3>' +
      '<p class="lead">כל מילה עוזרת: מה לא היה ברור, מה חסר, מה אהבת.</p>' +
      '<div class="faces" role="group" aria-label="דירוג מ-1 עד 5">' + faces.map(function (f, i) {
        return '<button class="face" data-act="fb-rate" data-v="' + (i + 1) + '" aria-pressed="false" aria-label="' + (i + 1) + ' מתוך 5">' + f + '</button>';
      }).join('') + '</div>' +
      '<textarea id="fb-text" rows="4" maxlength="1500" placeholder="למשל: השאלה על דמי ניהול לא הייתה ברורה"></textarea>' + note +
      '<button class="btn" data-act="feedback-send" data-ctx="' + esc(ctx || '') + '" data-id="' + esc(lessonId || '') + '">שליחה</button>' +
      '<button class="btn text" data-act="close-sheet">ביטול</button>', 'tall');
  }

  // ---------- 0.84: "מה הפריע?" after a low rating (Jonathan, 29.12: a 1/5 came with no word, and nobody could tell what went wrong) ----------
  // "לא ברור" at the end of a lesson (or a low face with a lesson) opens one tap question instead of a blank box; whoever says
  // "a question was not clear" picks which one, and only then an optional line of text. The email then tells what happened in
  // the lesson, so nobody has to look the person up. Everything goes in the text of the message, so the script in Google
  // stays as it is. Every tap is counted right away; the email waits (FBD) until we know what the person did next: the next
  // lesson, leaving the app, or three minutes. It is kept on the phone until it is out, and tried again at the next open.
  // Whoever turned usage data off sends only what they tapped and wrote: no story, no id.
  var FW = CFG.feedbackWhy || {}, FBD_KEY = 'dribit.fbDraft.v1', fbd = null, fbdTimer = null, fbdBusy = false, fwOrder = '';
  function fwOn(l) { return !!(FW.enabled && l && Array.isArray(FW.options) && FW.options.length && feedbackMailUrl()); }
  function fwOpt(id) { return (FW.options || []).filter(function (o) { return o.id === id; })[0] || null; }
  // the lesson that was just finished, while its done screen is still the open one
  function fwRun(id) { return session && session.mode === 'lesson' && session.lesson && session.lesson.id === id && session.time != null ? session : null; }
  // the questions of that run, each once, as the person first met them (not the review question of another lesson)
  function fwAsked(id) {
    var s = fwRun(id), seen = {};
    return !s ? [] : s.steps.filter(function (st) {
      if (st.kind === 'screen' || !st.q || st.review || st.retry || st.again || !st.checked || seen[st.q.id]) return false;
      return (seen[st.q.id] = true);
    });
  }
  function fwCut(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; }
  function fwLine(q, n) { var m = qStem(q); return fwCut((m.scenario ? m.scenario + ' ' : '') + m.prompt, n); }
  function fwPicked(st) {
    if (st.q.options && st.sel != null) return 'נבחר: "' + fwCut(st.q.options[st.sel], 60) + '"';
    return st.q.type === 'match' && st.m ? 'טעויות בהתאמה: ' + st.m.mistakes : 'הסדר לא היה נכון';
  }
  // what happened in the lesson and before it, in plain lines for the email
  function fwStory(id, q) { // q: the question they picked, already written in full above
    if (!S.share) return [];
    var out = [], s = id ? fwRun(id) : null;
    if (s) {
      var asked = fwAsked(id), bad = asked.filter(function (st) { return !st.right; });
      out.push('בשיעור: ' + (bad.length ? plural(bad.length, 'טעות אחת', 'טעויות') + ' ב-' + plural(asked.length, 'שאלה אחת', 'שאלות') : 'בלי טעויות') + ', ' + clock(s.time) + ' דקות');
      bad.slice(0, 4).forEach(function (st) {
        out.push('✗ ' + (st.q.id === q ? 'השאלה שסומנה' : fwLine(st.q, 110)) + '\n   ' + fwPicked(st) + (st.sec ? ', אחרי ' + plural(Math.round(st.sec) || 1, 'שנייה אחת', 'שניות') : '') + (st.soft ? ' (ניחוש, לפני ההסבר)' : ''));
      });
      if (bad.length > 4) out.push('ועוד ' + (bad.length - 4));
      var slow = asked.filter(function (st) { return st.sec >= 20; }).sort(function (a, b) { return b.sec - a.sec; })[0];
      if (slow && bad.slice(0, 4).indexOf(slow) < 0) out.push('הכי הרבה זמן: ' + Math.round(slow.sec) + ' שניות על ' + (slow.q.id === q ? 'השאלה שסומנה' : '"' + fwLine(slow.q, 80) + '"'));
    }
    var day = isDayKey(S.firstDay) ? daysBetween(S.firstDay, dayKey()) : null, act = S.seenDays || 0;
    if (s) out.push('');
    out.push('עד היום: ' + plural(doneCount(), 'שיעור אחד', 'שיעורים') + (day === 0 ? ', היום הראשון באפליקציה' : day > 0 ? ', יום ' + (day + 1) + ' באפליקציה' + (act > 0 ? ', פתיחה ב-' + plural(act, 'יום אחד', 'ימים שונים') : '') : ''));
    return out;
  }
  function fwBody(d, after) {
    var o = fwOpt(d.reason), out = [];
    if (d.more) out.push('המשך למשוב הקודם');
    out.push('מה הפריע: ' + (o ? o.label : 'לא נבחר'));
    if (d.qText) out.push('השאלה: ' + d.qText);
    else if (d.q === 'dunno') out.push('השאלה: "' + FW.ask.dunno + '"');
    if (d.text) out.push('', d.text);
    if (d.story && d.story.length) out.push('', d.story.join('\n'));
    if (after && S.share) out.push('אחרי המשוב: ' + after);
    return out.join('\n').slice(0, 1500); // the script keeps 1,500 characters
  }
  function fbdSave() {
    try { if (fbd && !fbd.sent) localStorage.setItem(FBD_KEY, JSON.stringify(fbd)); else localStorage.removeItem(FBD_KEY); } catch (e) { /* ignore */ }
    clearTimeout(fbdTimer);
    if (fbd && !fbd.sent) fbdTimer = setTimeout(fbdWaited, (FW.waitSec || 180) * 1000);
  }
  function fbdWaited() { if (sheetOpen) fbdSave(); else fbdOut('נשאר באפליקציה, בלי שיעור נוסף'); }
  // how: 'hide' = the page is going away, so a beacon carries it; anything else waits for the script's own yes
  function fbdOut(after, how) {
    var d = fbd;
    if (!d || d.sent || !d.reason && !d.text || fbdBusy || !feedbackMailUrl() || navigator.onLine === false) return;
    var data = { kind: 'feedback', rating: d.rating || 0, text: fwBody(d, after), context: 'lesson', lesson: d.lesson, status: S.status || '', v: d.v, uid: S.share ? S.uid : '' };
    var gone = function () { d.sent = true; if (fbd === d) fbdSave(); };
    if (how === 'hide') {
      try { if (navigator.sendBeacon && navigator.sendBeacon(feedbackMailUrl(), new Blob([JSON.stringify(data)], { type: 'text/plain;charset=UTF-8' }))) gone(); } catch (e) { /* the next open sends it */ }
      return;
    }
    fbdBusy = true;
    clearTimeout(fbdTimer);
    mailFeedback(data).then(function (ok) { fbdBusy = false; if (ok) gone(); });
  }
  // a message that did not go out last time (the app was closed by the phone, or there was no network)
  function fbdBoot() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(FBD_KEY) || 'null'); } catch (e) { d = null; }
    if (!isRec(d) || !d.lesson || fbd) return;
    fbd = d;
    setTimeout(function () { if (fbd === d) fbdOut('האפליקציה נפתחה שוב' + (isDayKey(d.day) && d.day !== dayKey() ? ' אחרי ' + plural(daysBetween(d.day, dayKey()), 'יום אחד', 'ימים') : ' באותו יום')); }, 4000);
  }
  // rating, text: from the faces sheet, when a low face was sent with a lesson
  function whySheet(id, rating, text) {
    var l = BY_ID[id];
    if (fbd && !fbd.sent) fbdOut(null); // an older one still waiting goes out first
    fbd = { lid: id, lesson: id + ' ' + l.title, rating: rating || 0, text: text || '', reason: null, q: null, qText: '', story: fwStory(id), v: CFG.version, day: dayKey() };
    if (text || rating) fbdSave();
    var opts = shuffle(FW.options.filter(function (o) { return !o.last; })).concat(FW.options.filter(function (o) { return o.last; }));
    fwOrder = opts.map(function (o) { return o.id; }).join(',');
    track('feedback_reason_shown', { lesson_id: id, rating: rating || null, order: fwOrder });
    openSheet('<h3>' + esc(FW.title) + '</h3><div class="fw-opts">' + opts.map(function (o) {
      return '<button class="fw-opt" data-act="fw-pick" data-v="' + esc(o.id) + '"><i aria-hidden="true">' + (ICON[o.icon] || ICON.chat) + '</i><b>' + esc(o.label) + '</b></button>';
    }).join('') + '</div><button class="btn text" data-act="close-sheet">' + esc(FW.skip) + '</button>', 'ask-why');
  }
  function whyPick(v) {
    var o = fwOpt(v);
    if (!o || !fbd) return;
    fbd.reason = v; fbdSave();
    track('feedback_reason_answered', { lesson_id: fbd.lid, rating: fbd.rating || null, reason: v, order: fwOrder, pos: fwOrder.split(',').indexOf(v) + 1 });
    flush(); sfx.tap();
    var asked = v === FW.ask.reason ? fwAsked(fbd.lid) : [];
    if (asked.length < 2) { whyText(); return; }
    openSheet('<h3>' + esc(FW.ask.title) + '</h3><div class="fw-qs">' + asked.map(function (st) {
      var m = qStem(st.q);
      return '<button class="fw-q" data-act="fw-q" data-v="' + esc(st.q.id) + '">' + (m.scenario ? '<span>' + esc(m.scenario) + '</span>' : '') + '<b>' + esc(m.prompt) + '</b></button>';
    }).join('') + '<button class="fw-q dunno" data-act="fw-q" data-v="dunno"><b>' + esc(FW.ask.dunno) + '</b></button></div>', 'ask-why tall');
  }
  function whyQuestion(v) {
    if (!fbd) return;
    var st = fwAsked(fbd.lid).filter(function (x) { return x.q.id === v; })[0];
    fbd.q = v; fbd.qText = st ? fwLine(st.q, 220) : '';
    if (st) fbd.story = fwStory(fbd.lid, v);
    fbdSave();
    track('feedback_question_picked', { lesson_id: fbd.lid, question_id: v, correct: st ? !!st.right : null, time_sec: st && st.sec || null });
    flush(); sfx.tap();
    whyText();
  }
  function whyText() {
    if (fbd.text) { whyDone(); return; } // already wrote in the faces sheet
    var o = fwOpt(fbd.reason) || {};
    openSheet('<h3>' + esc(o.ask || FW.text.title) + '</h3><p class="lead">' + esc(FW.text.lead) + '</p>' +
      '<textarea id="fw-text" rows="3" maxlength="600" aria-label="' + esc(o.ask || FW.text.title) + '"' + (o.hint ? ' placeholder="' + esc(o.hint) + '"' : '') + '></textarea>' +
      '<button class="btn" data-act="fw-send">' + esc(FW.text.send) + '</button><button class="btn text" data-act="fw-done">' + esc(FW.text.skip) + '</button>', 'ask-why');
  }
  function whySend() {
    var ta = document.getElementById('fw-text'), t = ta ? ta.value.trim() : '';
    if (!t) { if (ta) { ta.classList.add('shake'); setTimeout(function () { ta.classList.remove('shake'); }, 400); } return; }
    if (!fbd) { closeSheet(); return; }
    if (fbd.sent) { fbd.sent = false; fbd.more = true; } // the taps already went out while the phone was put away
    fbd.text = t; fbdSave();
    track('feedback_sent', { rating: fbd.rating || null, text: t, context: 'lesson', lesson_id: fbd.lid, reason: fbd.reason, question_id: fbd.q, channel: 'email' });
    flush();
    whyDone();
  }
  function whyDone() { closeSheet(); sfx.pair(); toast(ICON.check + '<b>' + esc(FW.thanks) + '</b>', 'info', 2400); }

  // ---------- Contact (0.34) ----------
  // Jonathan (17.11): "תעשה צור קשר ואם יש תשפר אותו". Until now contact was a "לכתוב לנו" button inside "מי אנחנו" and the
  // feedback faces. Now one sheet, reached from a card on the profile, the help button at its top and "מי אנחנו": WhatsApp,
  // a message written here (sent like feedback, by email to both of us, with a topic and how to reply), the public support
  // mailbox, and a few short answers. PostHog gets only the topic and whether a reply address was left, never the text.
  var CT = CFG.contact || {};
  var ctTopic = '', ctFrom = '', ctDraft = '', ctReply = '';
  function contactTopics() { return CT.topics && CT.topics.length ? CT.topics : [{ id: 'other', label: 'הודעה', hint: '' }]; }
  function contactWaHref() {
    var wa = waNumber();
    return wa ? 'https://wa.me/' + wa + '?text=' + encodeURIComponent('היי ' + CFG.appName + ', ') : '';
  }
  function contactMailHref() {
    return CT.email ? 'mailto:' + CT.email + '?subject=' + encodeURIComponent(CFG.appName + ' ' + CFG.version) : '';
  }
  function contactRow(tag, attrs, cls, icon, title, sub) {
    return '<' + tag + ' class="ct-row ' + cls + '" ' + attrs + '><span class="ct-ic">' + icon + '</span>' +
      '<span class="t"><b>' + title + '</b><span>' + sub + '</span></span>' + ICON.chevron + '</' + tag + '>';
  }
  function contactSheet(from) {
    if (from) { ctFrom = from; track('contact_opened', { from: from, lessons_done: doneCount() }); } // not again on "חזרה" from the form
    var wa = contactWaHref(), mail = contactMailHref();
    var rows = (wa ? contactRow('a', 'href="' + esc(wa) + '" target="_blank" rel="noopener" data-act="contact-out" data-ch="whatsapp"', 'wa', ICON.whatsapp, 'וואטסאפ', 'הכי מהיר. נפתח צ׳אט איתנו') : '') +
      contactRow('button', 'data-act="contact-form"', 'msg', ICON.chat, 'לכתוב הודעה מכאן', 'בלי לצאת מהאפליקציה') +
      (mail ? contactRow('a', 'href="' + esc(mail) + '" data-act="contact-out" data-ch="email"', 'mail', ICON.mail, 'מייל', ltr(esc(CT.email))) : '');
    var faq = (CT.faq || []).map(function (f) {
      return '<details class="faq"><summary>' + esc(f.q) + ICON.chevron + '</summary><p>' + esc(f.a) + '</p></details>';
    }).join('');
    openSheet('<h3>צור קשר</h3><p class="lead">' + esc(CT.lead || '') + '</p>' +
      '<div class="ct-list">' + rows + '</div>' +
      (faq ? '<div class="eyebrow">שאלות נפוצות</div><div class="faq-list">' + faq + '</div>' +
        (CT.faqUrl ? '<a class="link ct-more" href="' + esc(CT.faqUrl) + '" target="_blank" rel="noopener">לכל השאלות הנפוצות</a>' : '') : '') +
      '<button class="btn" data-act="close-sheet">סגירה</button>', 'tall');
  }
  function contactForm(topic) {
    var ts = contactTopics();
    ctTopic = topic || ctTopic || '';
    var cur = ts.filter(function (t) { return t.id === ctTopic; })[0];
    openSheet('<h3>לכתוב לנו</h3>' +
      '<div class="eyebrow" id="ct-topic-l">על מה?</div>' +
      '<div class="ct-topics" role="group" aria-labelledby="ct-topic-l">' + ts.map(function (t) {
        return '<button class="chip-btn" data-act="contact-topic" data-v="' + esc(t.id) + '" aria-pressed="' + (t.id === ctTopic) + '">' + esc(t.label) + '</button>';
      }).join('') + '</div>' +
      '<textarea id="ct-text" rows="5" maxlength="1200" aria-label="ההודעה" placeholder="' + esc(cur && cur.hint || 'מה רצית לכתוב לנו?') + '">' + esc(ctDraft) + '</textarea>' +
      '<label class="ct-label" for="ct-reply">איך לחזור אליך? <small>לא חובה</small></label>' +
      '<input id="ct-reply" class="ct-input" type="text" dir="ltr" autocomplete="email" inputmode="email" maxlength="80" placeholder="טלפון או אימייל" value="' + esc(ctReply) + '">' +
      '<p class="fine" id="ct-note">רוצים תשובה? משאירים טלפון או אימייל. הפרטים משמשים רק כדי לענות לך.</p>' +
      '<button class="btn" data-act="contact-send">שליחה</button>' +
      '<button class="btn text" data-act="contact">חזרה</button>', 'tall');
  }
  // what kind of device sent it, so a bug report can be checked on the same kind of phone
  function contactDevice() {
    if (IS_NATIVE) return 'אפליקציה מהחנות (' + (NATIVE.platform || '') + ' ' + (NATIVE.appVersion || '') + ')';
    return (IS_IOS ? 'אייפון' : IS_ANDROID ? 'אנדרואיד' : 'מחשב') + (isStandalone() ? ', מותקנת' : IN_APP_BROWSER ? ', בתוך אינסטגרם/טיקטוק' : ', בדפדפן');
  }
  // a reply address is a phone (9+ digits) or an email; '' is fine (it is optional)
  function contactReplyOk(v) {
    if (!v) return true;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return true;
    var d = v.replace(/[\s\-+().]/g, '');
    return /^\d{9,15}$/.test(d);
  }
  function contactSend() {
    var ta = document.getElementById('ct-text'), rp = document.getElementById('ct-reply');
    var text = ta ? ta.value.trim() : '', reply = rp ? rp.value.trim() : '';
    ctDraft = ta ? ta.value : ctDraft; ctReply = reply;
    var shake = function (n) { if (!n) return; n.classList.add('shake'); setTimeout(function () { n.classList.remove('shake'); }, 400); };
    if (!text) { shake(ta); if (ta) ta.focus(); return; }
    if (!contactReplyOk(reply)) {
      shake(rp);
      var note = document.getElementById('ct-note');
      if (note) { note.textContent = 'נראה שחסר משהו בטלפון או באימייל. אפשר גם להשאיר ריק.'; note.classList.add('bad'); }
      return;
    }
    var t = contactTopics().filter(function (x) { return x.id === ctTopic; })[0];
    var label = t ? t.label : 'הודעה';
    var body = 'פנייה מ"צור קשר" · ' + label + '\n' + text + '\n\n' +
      (reply ? 'לחזור אל: ' + reply : 'לא השאיר/ה פרטים לחזרה') + '\n' +
      'מכשיר: ' + contactDevice() + ' · שיעורים שסיימו: ' + doneCount();
    fbMessage = 'היי ' + CFG.appName + ', ' + (t ? label + ': ' : '') + text;
    var topicId = ctTopic || 'none', from = ctFrom;
    openSheet('<h3>שולחים…</h3><p class="lead">רגע אחד.</p>');
    mailFeedback({ kind: 'feedback', rating: 0, text: body, context: 'contact', lesson: '', status: S.status || '', v: CFG.version, uid: S.share ? S.uid : '' }).then(function (ok) {
      track('contact_sent', { topic: topicId, has_reply: !!reply, from: from, channel: ok ? 'email' : 'failed' });
      flush();
      if (ok) {
        ctDraft = ''; ctTopic = '';
        openSheet('<div class="ct-done"><span class="ct-ok">' + ICON.check + '</span><h3>ההודעה הגיעה</h3>' +
          (reply ? '<p class="lead">תודה! נחזור אליך תוך יום או יומיים.</p><p class="fine">לפי הפרטים שהשארת: ' + ltr(esc(reply)) + '</p>'
            : '<p class="lead">תודה! אנחנו קוראים כל הודעה. רוצים תשובה? כתבו לנו גם בוואטסאפ.</p>') + '</div>' +
          '<button class="btn" data-act="close-sheet">סגירה</button>');
        sfx.pair();
        return;
      }
      var wa2 = waNumber();
      openSheet('<h3>זה לא נשלח</h3><p class="lead">' + (navigator.onLine === false ? 'אין כרגע חיבור לאינטרנט. ' : '') +
        (wa2 ? 'אפשר לשלוח את אותה הודעה בוואטסאפ, או לנסות שוב.' : 'אפשר לנסות שוב, או להעתיק את ההודעה ולשלוח לנו במייל.') + '</p>' +
        (wa2 ? '<button class="btn wa" data-act="fb-wa">' + ICON.whatsapp + 'לשלוח בוואטסאפ</button>' : '') +
        '<button class="btn ghost" data-act="contact-form">לנסות שוב</button>' +
        '<button class="btn text" data-act="fb-copy">להעתיק את ההודעה</button>');
    });
  }

  // level_up goes out when the level changes (0.12; before, when the sheet drew, so a quick exit lost it)
  function levelUpProps(g, fromIdx) {
    var r = levelInfo(S.xp), o = toolsCrossed(fromIdx, r.i), c = skinsCrossed(fromIdx, r.i);
    return { level: r.n, day_off_added: g ? g.added : 0, held: S.daysOff, tool_unlocked: o.length ? o[0].id : null, skin_unlocked: c.length ? c[c.length - 1].id : null };
  }
  // g: what grantLevelDaysOff() added on this level-up (null when days off are off)
  // fromIdx: the level index before the points (0.10: a level that opens a tool shows the tool, with "לפתוח את הכלי";
  // 0.12: a level that opens a color and no tool shows the color, with "לנסות את הצבע"; with a tool, a row tries it)
  function levelUpSheet(g, fromIdx) {
    var r = levelInfo(S.xp);
    var opened = fromIdx != null ? toolsCrossed(fromIdx, r.i) : [];
    var colors = fromIdx != null ? skinsCrossed(fromIdx, r.i) : [];
    var sk = colors[colors.length - 1] || null, skMore = colors.length > 1 ? colors[colors.length - 2] : null; // the highest leads
    sfx.level();
    confetti(true);
    var gain = '';
    if (g && g.added) {
      gain = g.added > 1 ? 'קיבלת ' + g.added + ' ימי חופש לרצף. יש לך עכשיו ' + g.held + '.'
        : 'קיבלת יום חופש לרצף. יש לך עכשיו ' + (g.held === 1 ? 'יום חופש אחד.' : g.held + ' ימי חופש לרצף.');
    } else if (g && g.atCap) gain = 'יש לך כבר ' + DO.maxHeld + ' ימי חופש לרצף, המקסימום, אז הפעם לא נוסף עוד אחד.';
    // 0.19 (Daniel: "המסך עלית לשלב הבא מבולגן"): one sheet for every level: the coin, the level, what opened as small
    // chips, and one button. The tool or the color is one tap away under it.
    var t = opened[0] || null, gets = '';
    if (t) gets += '<li><span class="lu-ic t-' + t.id + '">' + toolIcon(t.id) + '</span>' + esc(toolShort(t.id)) + '</li>';
    if (opened[1]) gets += '<li><span class="lu-ic t-' + opened[1].id + '">' + toolIcon(opened[1].id) + '</span>' + esc(toolShort(opened[1].id)) + '</li>';
    colors.slice().reverse().forEach(function (c) { gets += '<li><span class="lu-ic">' + skinSw(c.id, '', 22) + '</span>צבע ' + esc(skinName(c.id)) + '</li>'; });
    if (g && g.added) gets += '<li><span class="lu-ic off">' + ICON.dayoff + '</span>' + (g.added > 1 ? g.added + ' ימי חופש לרצף' : 'יום חופש לרצף') + '</li>';
    buzz(t || sk ? [30, 40, 70] : 30, 'success');
    if (VIP.popups && vipOn() && !S.team && S.status && !vipLocked() && !vipSeen().o) { vipSheet('open', gets); return; } // 0.74: this level opened the offers
    var glow = glowOn(); // 0.68: the big number, like the streak
    openSheet('<div class="level-up clean' + (glow ? ' glow' : '') + '"><div class="lvl-coin">' + ICON.star + '</div>' +
      (glow ? '<b class="lvl-num">' + r.n + '</b><h3>עלית שלב!</h3>' : '<h3>עלית לשלב ' + r.n + '!</h3>') +
      '<p class="fine">' + (r.last ? 'זה השלב האחרון. כל הכבוד.' : 'שלב ' + r.n + ' מתוך ' + r.total) + '</p>' +
      (gets ? '<div class="eyebrow">נפתח לך</div><ul class="lu-gets">' + gets + '</ul>' : '') + '</div>' +
      '<button class="btn gold" data-act="close-sheet">יאללה, ממשיכים</button>' +
      (t ? '<button class="btn text" data-act="tool" data-id="' + t.id + '" data-from="level_up">לפתוח את ' + esc(toolShort(t.id)) + '</button>'
        : sk ? '<button class="btn text" data-act="skin-try" data-id="' + sk.id + '">לנסות את הצבע</button>' : ''), '');
    var coin = document.querySelector('#sheet .lvl-coin');
    if (coin) setTimeout(function () { if (document.body.contains(coin)) burst(coin); }, 600);
  }

  // ---------- Lesson session ----------
  function buildQuestionStep(q, opts) {
    opts = opts || {};
    var st = { kind: 'q', q: q, review: !!opts.review, retry: !!opts.retry, checked: false, sel: null, input: '', right: null };
    var idx;
    if (q.type === 'multipleChoice') st.order = shuffle(q.options.map(function (_, i) { return i; }));
    else if (q.type === 'trueFalse') st.order = [0, 1];
    else if (q.type === 'match') {
      idx = q.pairs.map(function (_, i) { return i; });
      st.m = { a: shuffle(idx), b: shuffle(idx), selA: null, selB: null, matched: [], mistakes: 0, flash: null };
    } else if (q.type === 'order') {
      idx = q.items.map(function (_, i) { return i; });
      var pool = shuffle(idx);
      for (var t = 0; t < 5 && pool.join() === idx.join(); t++) pool = shuffle(idx);
      st.o = { pool: pool, picked: [] };
    }
    return st;
  }

  function newSession(mode, lesson, steps) {
    return { mode: mode, lesson: lesson, steps: steps, idx: 0, combo: 0, maxCombo: 0,
      firstTry: 0, firstTryRight: 0, reviewRight: 0, xp: 0, activeMs: 0, tick: null, trackedIdx: -1 };
  }
  function step() { return session.steps[session.idx]; }

  var startFrom = null; // where a lesson was started from, when it was not the path (0.10: 'tool_locked')
  // 0.42: what the path animates the next time it is drawn: the lessons just finished (or opened by a skip test) turn
  // gold one after the other, then the lesson that opened unlocks. xpFrom: the points before, for the top bar count-up.
  var justMap = null, xpFrom = null;
  function mapAnim(l, state) {
    if (!justMap || view !== 'home') return null;
    var k = justMap.done.indexOf(l.id);
    if (k >= 0 && state === 'done') return { cls: 'just-done' + (justMap.fromLock ? ' from-lock' : ''), k: Math.min(k, 8) };
    if (l.id === justMap.next && state === 'current') return { cls: 'just-open', k: Math.min(justMap.done.length, 9) };
    return null;
  }
  function startLesson(id, restart) {
    var l = BY_ID[id];
    if (!shown(l)) return;
    // 0.76: the status question comes here, just before the second lesson (a lesson done again or left in the middle goes
    // straight on). Once it is answered, the lesson the status picked starts (the 'pick-status' tap).
    if (statusLate() && !S.status && doneCount() > 0 && !isDone(id) && !(S.inProgress && S.inProgress.lessonId === id)) { statusAsk(startFrom || 'lesson', id); return; }
    if (!restart && S.inProgress && S.inProgress.lessonId === id) {
      var s = restoreSession(S.inProgress);
      if (s) {
        session = s;
        var rs = s.resumed, ago = rs.savedAt ? daysBetween(dayKey(new Date(rs.savedAt)), dayKey()) : 0;
        cameIn(l);
        // 0.76: a lesson the first open started by itself, come back to before anything was done in it: it starts now
        // 0.88: the day after the calculator path the app comes back to it by itself: still nobody's act
        if (s.held && startFrom === 'calc_return') { s.heldAt = Date.now(); s.heldFrom = startFrom; }
        else if (s.held) heldSend('resume', startFrom || 'home');
        else track('lesson_resumed', { lesson_id: l.id, step_index: s.idx, step_count: s.steps.length, answered_before: rs.answered, jumped: rs.jumped, days_since: ago, from: startFrom });
        setView('lesson');
        if (rs.jumped || ago > 0) resumeToast(rs.answered, ago, rs.savedAt);
        return;
      }
    }
    // 0.14: a new lesson needs a bar in the battery (the lesson in progress never does, restarted or not)
    if (!(S.inProgress && S.inProgress.lessonId === id) && !enCanStart()) {
      enBlocked(l, startFrom || 'lesson');
      energyEmptySheet(startFrom || 'lesson', id); return;
    }
    var steps = lessonSteps(l);
    // 0.80: from the grant calculator the lesson does not ask for the same calculation again
    var door = calcDoor && calcDoor.id === id ? calcDoor : null;
    if (door && l.f2on) steps = steps.filter(function (x) { return !(x.kind === 'screen' && x.s.type === 'calculator'); });
    justMap = null;
    // one review question from an earlier finished lesson, for spaced repetition
    var pool = [];
    LESSONS.forEach(function (x) { if (x.order < l.order && isDone(x.id)) pool = pool.concat(reviewPool(x)); });
    if (pool.length) {
      pool = pickReview(pool, 1); // 0.64: a mistake first, then a bank question that never came back
      steps.push(buildQuestionStep(pool[0], { review: true }));
      reviewAsked(pool);
    }
    session = newSession('lesson', l, steps);
    // 0.70 (Jonathan, 20.12: "עוד שיעור" dropped him straight into a new lesson): the next lesson opens on its own name
    if (l.f2on && l.flow && startFrom === 'done_next') session.opening = true;
    cameIn(l);
    // 0.76: a lesson that the first open started by itself waits for the person's first act in it (heldSend)
    // 0.88: the same on the day after the calculator path, when the app opens lesson 1 by itself ('calc_return')
    if (startFrom === 'first_open' || startFrom === 'calc_return') {
      session.held = true; session.heldAt = Date.now(); session.heldFrom = startFrom; session.firstOpen = startFrom === 'first_open';
      setView('lesson'); return;
    }
    if (SESS) SESS.lessons++;
    track('lesson_started', lessonStartProps(l, steps, restart, startFrom));
    fbdOut('התחלה של שיעור ' + l.id + ' ' + l.title); // 0.84: a feedback email that waited to see what comes next
    if (!S.lessonStartedOnce) { S.lessonStartedOnce = true; save(); }
    setView('lesson');
  }
  function lessonStartProps(l, steps, restart, from) {
    return { lesson_id: l.id, unit_id: l.unit.id, lesson_title: l.title, replay: isDone(l.id), restart: !!restart, from: from,
      lesson_order: LESSONS.indexOf(l) + 1, steps: steps.length, questions: steps.filter(function (x) { return x.kind !== 'screen'; }).length,
      first_ever: !doneCount() && !S.lessonStartedOnce, calc_sum: l.cpMine ? true : undefined, // 0.88: lesson 1 with the person's own grant
      $set_once: { first_lesson_started_day: dayKey(), first_lesson_started_id: l.id } };
  }
  // 0.76: the first open of a new device goes straight into lesson 1 (boot), and nobody tapped anything to get there. So
  // that the reports keep meaning what they meant, the lesson counts as started from the person's first act in it: an
  // answer, a step forward, or coming back to it from home. Until then the first question is "the first screen", with
  // the events home had (start_screen_shown / _still / _left, screen 'lesson'), and nothing of a lesson is sent: no
  // lesson_started, step_viewed, lesson_paused, lesson_exited or lesson_abandoned. With the first act they go out in the
  // old order: start_screen_tapped, onboarding_done, lesson_started (held = how, held_sec = how long it waited), step_viewed.
  function heldSend(how, from) {
    var s = session;
    if (!s || !s.held || !s.lesson) return;
    var l = s.lesson, sec = s.heldAt ? Math.round((Date.now() - s.heldAt) / 100) / 10 : null;
    s.held = false;
    if (onStartScreen()) { startEnded = true; track('start_screen_tapped', { seconds: startSecs(), taps: startTaps, from: 'first_open', screen: 'lesson' }); }
    if (S.obHeld) { S.obHeld = false; track('onboarding_done', onboardProps(l.id, 'first_open')); }
    var p = lessonStartProps(l, s.steps, false, from || s.heldFrom || 'first_open'); // come back to from home: the button that was tapped there
    p.held = how; p.held_sec = sec;
    if (SESS) SESS.lessons++;
    track('lesson_started', p);
    S.lessonStartedOnce = true;
    if (s.heldStep) { track('step_viewed', s.heldStep); s.heldStep = null; }
    if (S.inProgress && S.inProgress.lessonId === l.id) delete S.inProgress.held;
    save();
  }
  function heldOn() { return autoOpening || !!(session && session.held && view === 'lesson'); }
  var autoOpening = false;

  function startPractice(onlyMistakes, from) {
    var pool = [];
    // "תיקון טעויות" takes every open mistake, also on a question that no longer comes back by itself
    LESSONS.forEach(function (l) {
      if (!isDone(l.id)) return;
      if (onlyMistakes) l.vQuestions.filter(scored).concat(l.rQuestions || []).forEach(function (q) { if (S.mistakes[q.id] > 0) pool.push(q); });
      else pool = pool.concat(reviewPool(l));
    });
    if (!pool.length) return;
    var n = CFG.practiceSize, picked;
    if (onlyMistakes) picked = shuffle(pool).sort(function (a, b) { return (S.mistakes[b.id] || 0) - (S.mistakes[a.id] || 0); }).slice(0, n);
    else picked = pickReview(pool, n, { mistakes: Math.ceil(n * 3 / 8), tf: Math.ceil(n / 4) }); // 0.64: of 8, at most 3 mistakes and 2 true/false
    var steps = shuffle(picked).map(function (q) { return buildQuestionStep(q, { review: true }); });
    reviewAsked(picked);
    session = newSession('practice', null, steps);
    // 0.39: from = where it was started (energy_home / energy_empty / energy_sheet / energy_done / preview), bar_ready = this practice can give a bar back
    if (SESS) SESS.practice++;
    track('practice_started', { mistakes_only: !!onlyMistakes, questions: steps.length, from: from || null, bar_ready: enPracticeReady() && steps.length >= enPracticeMin(),
      bank_questions: picked.filter(function (q) { return q.bank; }).length, mistake_questions: picked.filter(function (q) { return S.mistakes[q.id] > 0; }).length, pool: pool.length });
    setView('lesson');
  }

  function startRepair() {
    var R = CFG.streakRepair, pool = [];
    LESSONS.forEach(function (l) { if (isDone(l.id)) pool = pool.concat(reviewPool(l)); });
    if (!pool.length || !S.lostStreak) return;
    var n = Math.min(R.questions, pool.length);
    var picked = pickReview(pool, n, { mistakes: Math.ceil(n / 3), tf: Math.ceil(n / 4) });
    var steps = shuffle(picked).map(function (q) { return buildQuestionStep(q, { review: true }); });
    reviewAsked(picked);
    session = newSession('repair', null, steps);
    session.need = Math.ceil(n * R.toPass / R.questions);
    track('repair_started', { lost_streak: S.lostStreak.value, questions: n, bank_questions: picked.filter(function (q) { return q.bank; }).length });
    setView('lesson');
  }

  // ---------- 0.42: the skip test ("אני כבר יודע את זה") ----------
  // Jonathan's playtest (24.11): "אם מישהו יודע חלק מהנושאים ואין לו כוח לטפס את כל השלבים". Like Duolingo's jump test:
  // 6 real questions from the unit's lessons (one lesson after another, so the whole unit is asked about); 5 right
  // marks every lesson of the unit as done (skipped: true), so the path goes on after it. A second mistake ends the
  // test there. Failing costs nothing (no battery bar, no lost points) and the test can be taken again.
  var SKIP = { questions: 6, need: 5 };
  function unitById(uid) { return UNITS.filter(function (x) { return String(x.id) === String(uid); })[0] || null; }
  function unitLeft(u) { return u ? u.vis.filter(function (l) { return !isDone(l.id); }) : []; }
  function skipPool(u) {
    // multiple choice before true/false (a coin toss passes too many of those), each lesson's questions shuffled
    // 0.64: from the review pool (the too-easy questions are out, the bank questions are in), and what the last tries
    // asked comes last, so a second try is not the same test again
    var A = S.asked || {}, N = S.askedN || 0, late = function (q) { return A[q.id] > 0 && N - A[q.id] < 2 ? 1 : 0; };
    var per = u.vis.map(function (l) {
      var qs = shuffle(reviewPool(l)).sort(function (a, b) { return late(a) - late(b); });
      return qs.filter(function (q) { return q.type !== 'trueFalse'; }).concat(qs.filter(function (q) { return q.type === 'trueFalse'; }));
    });
    // undone lessons first, so the questions are about what the test opens
    var order = u.vis.map(function (l, i) { return i; }).sort(function (a, b) { return (isDone(u.vis[a].id) ? 1 : 0) - (isDone(u.vis[b].id) ? 1 : 0); });
    var out = [];
    for (var round = 0; out.length < SKIP.questions && round < 8; round++) {
      order.forEach(function (i) { if (out.length < SKIP.questions && per[i][round]) out.push(per[i][round]); });
    }
    return out;
  }
  function skipReady(u) { return !!u && unitLeft(u).length > 0 && skipPool(u).length >= 4; }
  // the small button under a unit's banner. Not on the unit of a new person's first lesson: that first screen keeps one
  // button (0.29), and someone who already knows it finds the test on the locked lessons' cards
  function skipChip(u) {
    if (!skipReady(u)) return '';
    var cur = currentLesson();
    if (!doneCount() && cur && cur.unit === u) return '';
    return '<button class="unit-skip" data-act="skip-unit" data-id="' + esc(u.id) + '" data-from="path">' + ICON.ff + '<span>כבר יודעים את זה? מבחן קפיצה</span></button>';
  }
  function skipSheet(uid, from) {
    var u = unitById(uid);
    if (!skipReady(u)) return;
    var left = unitLeft(u), n = skipPool(u).length, need = Math.min(SKIP.need, n - 1);
    track('skip_test_offered', { unit_id: u.id, unit_n: u.n, from: from || null, lessons_left: left.length, lessons_done: doneCount() });
    openSheet('<div class="skip-hero">' + ICON.ff + '</div>' +
      '<div class="eyebrow center">יחידה ' + u.n + ' · ' + esc(u.title) + '</div>' +
      '<h3 class="center">כבר יודעים את זה?</h3>' +
      '<p class="lead center">' + n + ' שאלות מכל היחידה. ' + need + ' נכונות פותחות את ' +
        (left.length === 1 ? 'השיעור שנשאר' : 'כל ' + left.length + ' השיעורים') + ' בבת אחת, בלי לטפס שלב אחרי שלב.</p>' +
      '<div class="chips center"><span class="chip">' + ICON.clock + 'כ-2 דקות</span><span class="chip">' + ICON.heart + 'מותרת טעות ' + (n - need === 1 ? 'אחת' : n - need) + '</span>' +
        (enOn() && !enHidden() ? '<span class="chip">' + batteryIcon(1, 1, true) + 'בלי סוללה</span>' : '') + '</div>' +
      '<p class="fine center">לא עברתם? אין עונש. ממשיכים רגיל, ואפשר לנסות שוב.</p>' +
      '<button class="btn gold" data-act="skip-start" data-id="' + esc(u.id) + '" data-from="' + esc(from || '') + '">' + ICON.play + 'להתחיל מבחן</button>' +
      '<button class="btn text" data-act="close-sheet">לא עכשיו</button>', 'skip-sheet');
  }
  function startSkip(uid, from) {
    var u = unitById(uid);
    if (!skipReady(u)) return;
    var qs = skipPool(u);
    var steps = shuffle(qs).map(function (q) { return buildQuestionStep(q); });
    reviewAsked(qs);
    session = newSession('skip', null, steps);
    session.unit = u;
    session.need = Math.min(SKIP.need, steps.length - 1);
    session.allowed = steps.length - session.need; // mistakes allowed; one more ends the test
    session.from = from || null;
    justMap = null;
    if (onStartScreen()) { startEnded = true; track('start_screen_tapped', { seconds: startSecs(), taps: startTaps, from: 'skip_test', screen: startScreenName() }); }
    if (!S.onboarded || S.obHeld) { // a new person whose first step is the test (the lesson player needs onboarded, like cameIn)
      S.onboarded = true; S.obHeld = false; save();
      track('onboarding_done', onboardProps(null, 'skip_test'));
    }
    if (SESS) SESS.practice++;
    track('skip_test_started', { unit_id: u.id, unit_n: u.n, from: session.from, questions: steps.length, need: session.need, bank_questions: qs.filter(function (q) { return q.bank; }).length,
      lessons_left: unitLeft(u).length, lessons_done: doneCount(), first_ever: !doneCount() });
    setView('lesson');
  }
  // the lives left in a skip test, drawn where the combo is in a lesson
  function skipLives() {
    var left = Math.max(0, session.allowed + 1 - (session.wrong || 0)), out = '', st = step(), lost = st && st.justChecked && !st.right ? left : -1;
    for (var i = 0; i < session.allowed + 1; i++) out += '<i class="' + (i < left ? 'on' : i === lost ? 'lost' : '') + '">' + ICON.heart + '</i>';
    return '<span class="lives" aria-label="' + left + ' ניסיונות נשארו">' + out + '</span>';
  }

  // a resumed lesson says where it picks up, so answers from an earlier visit are not a surprise
  function resumeToast(answered, ago, savedAt) {
    var d = new Date(savedAt), when = ago === 1 ? ' מאתמול' : ago > 1 ? ' ב-' + d.getDate() + '.' + (d.getMonth() + 1) : '';
    toast(ICON.play + '<b>ממשיכים מאיפה שעצרת' + when + '</b><span>' +
      (answered ? (answered === 1 ? 'ענית כבר על שאלה אחת בשיעור הזה.' : 'ענית כבר על ' + answered + ' שאלות בשיעור הזה.') : '') +
      '</span>', 'info resume', 3400);
  }

  // time counts only while the lesson is on screen
  function clockStart() { if (session && !session.tick) session.tick = Date.now(); }
  function clockStop() { if (session && session.tick) { session.activeMs += Date.now() - session.tick; session.tick = null; } }
  function elapsed() { return session ? session.activeMs + (session.tick ? Date.now() - session.tick : 0) : 0; }
  function answerSec() { return session && session.stepAt != null ? Math.round((elapsed() - session.stepAt) / 10) / 100 : null; }

  // the open lesson is saved after every step, so the app reopens exactly there
  function snapshot() {
    if (!session || session.mode !== 'lesson') return;
    S.inProgress = {
      lessonId: session.lesson.id, idx: session.idx, combo: session.combo, maxCombo: session.maxCombo,
      firstTry: session.firstTry, firstTryRight: session.firstTryRight, reviewRight: session.reviewRight,
      xp: session.xp, activeMs: elapsed(), savedAt: Date.now(), f2: !!(session.lesson && session.lesson.f2on), preMiss: session.preMiss || 0, preAgain: session.preAgain || 0,
      steps: packSteps(session.steps), held: session.held ? true : undefined // 0.76: opened by itself, nothing done in it yet (heldSend)
    };
    save();
    if (QN && !S.quiet) quietPlan('step'); // 0.79: the first lesson was started: one quiet message waits for tomorrow
  }
  function packSteps(steps) {
    return steps.map(function (st) {
      if (st.kind === 'screen') return { k: 's', n: st.n, g: st.g ? st.g.n : undefined, p: st.g ? st.g.peak : undefined, gs: st.g ? st.g.guess : undefined };
      return {
        k: 'q', id: st.q.id, review: st.review, retry: st.retry, checked: st.checked, sel: st.sel, right: st.right,
        soft: st.soft || undefined, taught: st.taught || undefined, again: st.again || undefined,
        order: st.order || null, o: st.o || null, gain: st.gain || 0, praise: st.praise || '', sec: st.sec || undefined,
        m: st.m ? { a: st.m.a, b: st.m.b, matched: st.m.matched, mistakes: st.m.mistakes, wrong: st.m.wrong || [] } : null
      };
    });
  }
  // where a saved lesson picks up. After a short pause: the exact screen (an answer's explanation, or a screen someone
  // went back to reread). On a later visit: the step after the last answered question, if that is later, so old answers
  // never greet people as if the app had answered by itself (Jonathan, 21.10: answers from two days before, after he
  // had gone back to the first screen).
  function resumeAt(ip) {
    var n = ip.steps.length, saved = Math.max(0, Math.min(ip.idx || 0, n - 1)), last = -1;
    if (ip.savedAt && Date.now() - ip.savedAt < RESUME_EXACT_MS) return saved;
    ip.steps.forEach(function (x, i) { if (x && x.k === 'q' && x.checked) last = i; });
    return Math.max(saved, Math.min(last + 1, n - 1));
  }
  function answeredIn(ip) { return ip.steps.filter(function (x) { return x && x.k === 'q' && x.checked && !x.retry; }).length; }
  // the saved steps as live ones; null when the content changed since and one of them no longer fits. l: the lesson (none in a practice)
  function unpackSteps(saved, l) {
    var steps = [], ok = true;
    saved.forEach(function (x) {
      if (x.k === 's') {
        if (!l) { ok = false; return; }
        var sc = l.vScreens[x.n];
        if (!sc) { ok = false; return; }
        var scSt = { kind: 'screen', s: sc, n: x.n, of: l.vScreens.length };
        if (l.f2on) scSt.f2 = true;
        if (x.g != null && sc.type === 'grow') scSt.g = { n: +x.g || 0, peak: +x.p || 0, guess: +x.gs || undefined };
        steps.push(scSt);
        return;
      }
      var q = QUESTIONS[x.id];
      if (!q) { ok = false; return; }
      var st = buildQuestionStep(q, { review: x.review, retry: x.retry });
      st.checked = x.checked; st.sel = x.sel; st.right = x.right; st.gain = x.gain; st.praise = x.praise;
      if (x.soft) st.soft = true;
      if (x.sec) st.sec = x.sec;
      if (x.taught) st.taught = true;
      if (x.again) st.again = true;
      if (x.order) { if (!st.order || x.order.length !== st.order.length) { ok = false; return; } st.order = x.order; } // a question whose options changed starts over
      if (x.o) st.o = x.o;
      if (x.m && st.m) { st.m.a = x.m.a; st.m.b = x.m.b; st.m.matched = x.m.matched; st.m.mistakes = x.m.mistakes; st.m.wrong = x.m.wrong || []; }
      steps.push(st);
    });
    return ok && steps.length ? steps : null;
  }
  function restoreSession(ip) {
    var l = BY_ID[ip.lessonId];
    if (!shown(l) || !ip.steps || Date.now() - ip.savedAt > RESUME_DAYS * 864e5) return null;
    if (!!ip.f2 !== !!l.f2on) return null; // 0.70: the flow changed since (day 0 to day 1, or the switch): the lesson starts over
    if (!l.f2on && ip.steps.filter(function (x) { return x.k === 's'; }).length !== l.vScreens.length) return null;
    var steps = unpackSteps(ip.steps, l);
    if (!steps) return null;
    var s = newSession('lesson', l, steps);
    // resume where the lesson is up to, not where the person last looked: someone who answered questions and then went
    // back (or left right after checking an answer) lands on the first step after the last answered question, so old
    // answers never greet them as if the app had answered by itself (Jonathan, 21.10)
    var saved = Math.min(ip.idx || 0, steps.length - 1), answered = answeredIn(ip);
    s.idx = resumeAt(ip);
    s.combo = ip.combo || 0; s.maxCombo = ip.maxCombo || 0;
    s.firstTry = ip.firstTry || 0; s.firstTryRight = ip.firstTryRight || 0; s.reviewRight = ip.reviewRight || 0;
    s.xp = ip.xp || 0; s.activeMs = ip.activeMs || 0;
    s.preMiss = ip.preMiss || 0; s.preAgain = ip.preAgain || 0;
    s.trackedIdx = s.idx === saved ? s.idx : -1; // step_viewed was sent when the saved screen was first shown
    s.resumed = { jumped: s.idx !== saved, answered: answered, savedAt: ip.savedAt };
    if (ip.held === true) { s.held = true; s.trackedIdx = -1; } // 0.76: its first step was shown, never counted
    return s;
  }

  // ---------- 0.71.3: the place in the app, kept over a reload ----------
  // While another app is open, the phone may close this one to free memory (iPhone does it often, also in the App Store
  // app), and coming back loads it from scratch. So the screen it was put away on is saved each time it goes to the
  // background, and an open within AWAY_HOME_MS goes back there: a lesson, a practice, a skip test, a streak rescue, a
  // challenge, a tab, an open tool. Also after the reload of a new version. Not after a tap on a reminder or a link:
  // those open what they promised.
  // 0.75.1: closing the app's window (the swipe up) is saying "I am done", so the next open starts on home, on the next
  // lesson (Jonathan 25.12). wayBack() tells the two apart: 'kept' = the same window, or one the phone closed by itself;
  // 'closed' = the person closed it; 'unknown' = a new window on a phone that does not say (Android, the browser, iPhone
  // app up to build 34): there only something in the middle comes back, a lesson or a practice, and never a plain tab.
  var RUN_KEEP = ['idx', 'combo', 'maxCombo', 'firstTry', 'firstTryRight', 'reviewRight', 'xp', 'wrong', 'need', 'allowed', 'from'];
  function wayBack() {
    var same = false, o = NATIVE && NATIVE.opened;
    try { same = sessionStorage.getItem('dribit.win') === '1'; sessionStorage.setItem('dribit.win', '1'); } catch (e) { /* ignore */ }
    if (!isRec(o) || !o.id) return same ? 'kept' : 'unknown';
    // the iPhone app says how it was opened; it stays true for every load of the page until the app itself is closed, so
    // only the first load of each opening counts
    var seen = null;
    try { seen = localStorage.getItem(OPENED_KEY); localStorage.setItem(OPENED_KEY, String(o.id)); } catch (e) { /* ignore */ }
    return seen === String(o.id) || o.how === 'kept' ? 'kept' : 'closed';
  }
  function placeSave() {
    var p = { v: view, at: hiddenAt || Date.now(), y: Math.round(window.pageYOffset || 0) };
    if (view === 'lesson' && session) {
      p.mode = session.mode;
      if (session.mode === 'lesson') p.lesson = session.lesson.id; // its steps are in S.inProgress
      else {
        p.run = { activeMs: elapsed(), unit: session.unit ? session.unit.id : null, steps: packSteps(session.steps) };
        RUN_KEEP.forEach(function (k) { p.run[k] = session[k]; });
      }
    } else if (view === 'sim' && sim && !sim.end) {
      p.sim = { step: sim.step, bal: sim.bal, picks: sim.picks.map(function (x) { return x.o.id; }), picked: !!sim.picked, from: sim.from, replay: sim.replay, sec: simSec() };
    } else if (view === 'notes') p.notes = notesId;
    else if (view === 'group') p.group = socGroup;
    var tool = sheetOpen && view !== 'lesson' ? document.querySelector('#sheet .tool[data-tool]') : null;
    if (tool) p.tool = tool.getAttribute('data-tool');
    if ((view === 'home' && !tool) || view === 'done' || (view === 'sim' && !p.sim)) { placeClear(); return; } // these open on home
    try { localStorage.setItem(PLACE_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
  }
  function placeClear() { try { localStorage.removeItem(PLACE_KEY); } catch (e) { /* ignore */ } }
  // the saved place, when this open should go back to it. A page loaded while the app is still in the background keeps it
  // for the next load too.
  function placeRead() {
    var p = null, how = wayBack();
    try { p = JSON.parse(localStorage.getItem(PLACE_KEY) || 'null'); } catch (e) { p = null; }
    if (document.visibilityState !== 'hidden' || how === 'closed') placeClear();
    if (how === 'closed' || (how === 'unknown' && isRec(p) && p.v !== 'lesson' && p.v !== 'sim')) return null;
    if (!isRec(p) || !(Date.now() - p.at >= 0 && Date.now() - p.at < AWAY_HOME_MS)) return null;
    if (/^(push|ics|inapp_exit)$/.test(OPEN.source) || OPEN.ref || OPEN.go || OPEN.r || OPEN.g) return null;
    return p;
  }
  function runBack(p) {
    var x = p.run;
    if (p.mode === 'calc') return cpRunBack(x); // 0.88: the three questions of the calculator path
    if (!isRec(x) || !Array.isArray(x.steps) || ['practice', 'repair', 'skip'].indexOf(p.mode) < 0) return null;
    if (p.mode === 'repair' && !S.lostStreak) return null;
    var steps = unpackSteps(x.steps, null), u = p.mode === 'skip' ? unitById(x.unit) : null;
    if (!steps || (p.mode === 'skip' && !u)) return null;
    var s = newSession(p.mode, null, steps);
    RUN_KEEP.forEach(function (k) { if (x[k] != null) s[k] = x[k]; });
    if (u) s.unit = u;
    s.idx = Math.max(0, Math.min(num0(s.idx), steps.length - 1));
    s.activeMs = num0(x.activeMs);
    s.trackedIdx = s.idx; // step_viewed was sent when the step was first shown
    return s;
  }
  // opens the saved place; false = it no longer fits, and the app opens on home
  function placeBack(p) {
    var v = p.v;
    if (v === 'lesson') {
      session = !S.onboarded ? null : p.mode !== 'lesson' ? runBack(p) : S.inProgress && S.inProgress.lessonId === p.lesson ? restoreSession(S.inProgress) : null;
      if (!session) return false;
    } else if (v === 'sim') {
      if (!simBack(p.sim)) return false;
    } else if (v === 'notes') {
      if (!BY_ID[p.notes]) return false;
      notesId = p.notes;
    } else if (v === 'group') {
      if (!socTab() || !S.social.groups.some(function (g) { return g.code === p.group; })) return false;
    } else if (!(v === 'practice' || v === 'profile' || (v === 'home' && p.tool) || (v === 'missions' && MISSIONS_ON) || (v === 'tools' && toolsTab()) || (v === 'friends' && socTab()))) return false;
    track('place_restored', { place: v, mode: p.mode || null, lesson_id: p.lesson || null, tool_id: p.tool || null, away_sec: Math.round((Date.now() - p.at) / 1000), open_source: OPEN_SOURCE });
    openAsked = true; // back in the middle of something: no popup in this open
    if (v === 'group') socOpenGroup(p.group, 'place'); else if (v === 'home') render(); else setView(v);
    if (v === 'lesson' && session && session.held) { session.heldAt = Date.now(); if (!cpOwed()) startShown(); } // 0.76 (0.88: not a first screen the day after the calculator path)
    if (p.y > 0) window.scrollTo(0, p.y);
    if (p.tool && TOOL_IDS.indexOf(p.tool) >= 0 && toolInfo(p.tool) && toolInfo(p.tool).open) {
      if (p.tool === 'left_at_discharge') { leftFrom = 'place'; leftSent = false; }
      toolSheet(p.tool);
    }
    // loaded while the app is still in the background: the time away counts from when it was really put away
    if (document.visibilityState === 'hidden') { clockStop(); hiddenAt = p.at; }
    return true;
  }

  function stepCount() { return session.steps.length; }
  function playerTop() {
    var pct = Math.round(session.idx / stepCount() * 100);
    return '<div class="player-top gutter">' +
      '<button class="icon-btn" data-act="quit" aria-label="יציאה">' + ICON.x + '</button>' +
      '<button class="icon-btn" data-act="back" aria-label="אחורה"' + (session.idx === 0 ? ' disabled' : '') + '>' + ICON.back + '</button>' +
      '<div class="progress' + (session.combo >= 3 ? ' hot' : '') + '" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i data-w="' + fillPct(session.idx / stepCount()) + '" style="width:' +
        (session.barW != null ? session.barW : fillPct(session.idx / stepCount())) + '%"></i></div>' +
      (session.mode === 'skip' ? skipLives() : '<div class="combo' + (fxRich() && session.combo >= 3 && step() && step().justChecked && step().right ? ' bump' : '') + '">' + (session.combo >= 3 ? ICON.flame + session.combo : '') + '</div>') + '</div>';
  }

  function unitOfStep(st) {
    if (session.lesson) return session.lesson.unit.id;
    var l = st.q && BY_ID[st.q.lessonId];
    return l ? l.unit.id : 1;
  }

  function legalLine(withExamples) {
    return '<button class="legal-line" data-act="legal">' + ICON.info + esc(CFG.disclaimer) + (withExamples ? ' · ' + esc(CFG.examplesNote) : '') + '</button>';
  }

  // an explanation screen: an optional bold opening line ("lead"), the body, and the box under it.
  // The box is "דוגמה" unless the screen names it ("exampleLabel", 0.13.3: "שים לב להבדל", "מה עושים?").
  // Line breaks in body and example show as paragraphs (white-space: pre-line in styles.css).
  // seen (0.19): the glossary terms already shown; the card's own title counts as explaining its terms
  function screenText(s, seen) {
    if (seen) glossScan(s.title, seen);
    return (s.lead ? '<p class="lead-line">' + gl(s.lead, seen) + '</p>' : '') + '<p>' + gl(s.body, seen) + '</p>';
  }
  function screenBox(s, seen) {
    return s.example ? '<div class="example"><span class="eyebrow">' + esc(s.exampleLabel || 'דוגמה') + '</span><p>' + gl(s.example, seen) + '</p></div>' : '';
  }
  // 0.70: a card in the new flow. Its short text ("mini": a bold line, up to about 20 words more, the numbers box); the
  // full text of the old card opens under "עוד הסבר". A card without "mini" shows as it always did.
  function miniOf(s) { return s.f2on && isRec(s.mini) ? s.mini : null; }
  // a question's short wording in the new flow ("mini": scenario and / or prompt; its options and feedback are put in by indexContent)
  function qStem(q) {
    var m = q.f2on && isRec(q.mini) ? q.mini : null;
    return { scenario: m && typeof m.scenario === 'string' ? m.scenario : q.scenario, prompt: m && typeof m.prompt === 'string' && m.prompt ? m.prompt : q.prompt };
  }
  function screenText2(st, seen) {
    var s = st.s, m = miniOf(s);
    if (!m) return screenText(s, seen) + screenBox(s, seen);
    if (seen) glossScan(s.title, seen);
    var ex = m.example === undefined ? s.example : m.example, exLabel = m.exampleLabel || s.exampleLabel || 'דוגמה';
    return (m.lead ? '<p class="lead-line">' + gl(m.lead, seen) + '</p>' : '') + (m.body ? '<p>' + gl(m.body, seen) + '</p>' : '') +
      (ex ? '<div class="example"><span class="eyebrow">' + esc(exLabel) + '</span><p>' + gl(ex, seen) + '</p></div>' : '') +
      (st.more ? '<div class="mini-more">' + (s.lead && s.lead !== m.lead ? '<p class="lead-line">' + esc(s.lead) + '</p>' : '') + '<p>' + esc(s.body) + '</p>' +
          (s.example && s.example !== ex ? '<p class="ex">' + (s.exampleLabel ? '<b>' + esc(s.exampleLabel) + ': </b>' : '') + esc(s.example) + '</p>' : '') + '</div>'
        : '<button class="more-link on-card" data-act="card-more">עוד הסבר' + ICON.chevron + '</button>');
  }
  // 0.70: the "עוד שנה" screen (type "grow"): each tap adds one bar, split into what was put in and what it earned (or,
  // for a debt, what it cost). s.grow: start, monthly (a deposit each month, years as periods) or add (each period),
  // rate (% a period), max, min (taps before "המשך"), per ['שנה', 'שנים'], base / gain (the two labels), debt, hints, fine.
  function growAt(g, n) {
    var r = (+g.rate || 0) / 100, start = +g.start || 0, k = Math.pow(1 + r, n);
    if (g.monthly) return { v: fv(start, +g.monthly, r, n), base: start + 12 * n * g.monthly };
    var add = +g.add || 0;
    return { v: start * k + (r ? add * (k - 1) / r : add * n), base: start + add * n };
  }
  // 0.71 (Jonathan 23.12, "יותר משחקי... נגיעה בכל מקום במסך"): the whole screen is the button, holding a finger runs the
  // years, and g.goals ([amount, label]) are medals that light up on the way (red ones where the money shrinks or a debt grows).
  function growBad(g) { return !!g.debt || +g.rate < 0; }
  function growGoals(g, n) {
    var v = growAt(g, n).v;
    return (g.goals || []).filter(function (x) { return +g.rate < 0 ? v <= x[0] : v >= x[0]; }).length;
  }
  function growMin(g) { return Math.min(+g.min || 3, +g.max || 30); } // years before "המשך" opens
  function growLocked(st) { return st.s.type === 'grow' && !(st.s.grow || {}).compare && (st.g ? Math.max(st.g.n, st.g.peak || 0) : 0) < growMin(st.s.grow || {}); } // going back a year locks nothing
  function growInner(st) {
    var s = st.s, g = s.grow || {}, n = st.g ? st.g.n : 0, max = +g.max || 30, per = g.per || ['שנה', 'שנים'], lit = growGoals(g, n);
    var top = Math.max(growAt(g, Math.max(n, +g.span || 5)).v, growAt(g, 0).v, 1), bars = '';
    for (var y = 0; y <= n; y++) {
      var a = growAt(g, y), tot = Math.max(a.v, a.base);
      bars += '<span class="' + (y === n && n ? 'new' : '') + '" style="height:' + Math.max(2, Math.round(tot / top * 1000) / 10) + '%">' +
        '<i style="height:' + Math.round(Math.min(a.v, a.base) / (tot || 1) * 1000) / 10 + '%"></i></span>';
    }
    var now = growAt(g, n), diff = Math.round(now.v - now.base), hint = '';
    (g.hints || []).forEach(function (h) { if (n >= h[0]) hint = h[1]; });
    return (g.goals ? '<div class="grow-goals">' + g.goals.map(function (x, i) {
        return '<span class="' + (i < lit ? 'on' : i === lit ? 'next' : '') + '">' + (growBad(g) ? '' : ICON.star) + '<b>' + esc(x[1]) + '</b></span>';
      }).join('') + '</div>' : '') +
      '<div class="grow-stat"><span class="grow-when">' + (n ? 'אחרי ' + plural(n, per[0], per[1]) : esc(g.zero || 'היום')) + '</span>' +
        '<b class="grow-val">' + shekels(Math.round(now.v)) + '</b></div>' +
      '<div class="grow-bars" aria-hidden="true">' + bars + '</div>' +
      '<div class="grow-legend"><span><i class="b"></i>' + esc(g.base || 'מה ששמת') + '</span><span><i class="g"></i>' + esc(g.gain || 'הרווח') + '</span></div>' +
      '<p class="grow-diff">' + (n ? esc(g.gain || 'הרווח') + ': <b>' + shekels(Math.abs(diff)) + '</b>' : '&nbsp;') + '</p>' +
      '<p class="grow-hint">' + esc(hint) + '</p>' +
      '<button class="grow-tap' + (n ? '' : ' first') + '" data-act="grow-more"' + (n >= max ? ' disabled' : '') + '>' + (n >= max ? '' : ICON.touch) +
        '<span>' + esc(n >= max ? (g.end || 'זהו, הגענו לסוף') : n < 3 ? 'נוגעים בכל מקום במסך: עוד ' + per[0] : 'לחיצה ארוכה מריצה את ה' + per[1]) + '</span></button>' +
      (g.fine ? '<p class="fine">' + esc(g.fine) + '</p>' : '');
  }
  // 0.83.4 (Jonathan, 29.12: "תעשה שאפשר לחזור אחורה בשנים" + the graph "did not get the power of the math across"):
  // g.story. The scale is fixed at the last year from the start (before, it grew with every tap, so the newest bar was
  // always full height and nothing seemed to grow), one button runs all the years, and a slider goes back and forth.
  // g.guess ([min, max, step]): the person says a number first, and it stays on the graph as a line. Nobody is surprised
  // by a number they had no guess about (Jonathan, 29.12: she got the logic, "אבל היא לא התפוצצה").
  function guessOpen(st) { return !!(st.s.grow || {}).guess && !(st.g && st.g.guess); }
  function guessLine(g, guess) {
    var v = growAt(g, +g.max || 30).v, r = v / guess, end = 'כ-' + fmt(Math.round(v / 1000) * 1000) + ' ₪', you = 'ניחשת ' + fmt(guess) + ' ₪';
    return r > 1.15 || r < 0.87 ? you + '. יצאו ' + end + '.' : you + '. כמעט בול!';
  }
  function storyOf(g, n, guess) {
    var max = +g.max || 30, a = growAt(g, n), top = Math.max(growAt(g, max).v || 1, guess || 0), per = g.per || ['שנה', 'שנים'], hint = '', bars = [];
    (g.hints || []).forEach(function (h) { if (n >= h[0]) hint = h[1]; });
    for (var y = 0; y <= max; y++) {
      var b = growAt(g, y);
      bars.push({ h: y <= n ? Math.max(1.5, Math.round(b.v / top * 1000) / 10) : 0, p: Math.round(Math.min(b.v, b.base) / (b.v || 1) * 1000) / 10, past: n === max && y <= max - 10 });
    }
    if (guess && n === max) hint = guessLine(g, guess) + '\n' + hint;
    return { max: max, bars: bars, line: guess ? Math.round(guess / top * 1000) / 10 : 0, hint: hint, lit: growGoals(g, n), paid: shekels(Math.round(a.base)), have: shekels(Math.round(a.v)),
      times: n >= 5 && a.base ? 'פי ' + (Math.round(a.v / a.base * 10) / 10) : '', when: n ? 'אחרי ' + plural(n, per[0], per[1]) : (g.zero || 'היום') };
  }
  function storyIcon(st, max) {
    return st.g && st.g.run ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>'
      : st.g && st.g.n >= max ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.7"/><path d="M5 2.5v4.5h4.5"/></svg>' : ICON.play;
  }
  function storyLabel(st, max) { return st.g && st.g.run ? 'עצירה' : st.g && st.g.n >= max ? 'שוב מההתחלה' : 'להריץ את השנים'; }
  function storyInner(st) {
    var g = st.s.grow || {}, n = st.g ? st.g.n : 0, v = storyOf(g, n, st.g && st.g.guess);
    return '<div class="grow-goals">' + (g.goals || []).map(function (x, i) {
        return '<span class="' + (i < v.lit ? 'on' : i === v.lit ? 'next' : '') + '">' + ICON.star + '<b>' + esc(x[1]) + '</b></span>';
      }).join('') + '</div>' +
      '<div class="story-nums"><div class="paid"><span>' + esc(g.base || 'מה ששמת') + '</span><b>' + v.paid + '</b></div>' +
        '<div class="have"><span>יש לך<em' + (v.times ? '' : ' hidden') + '>' + v.times + '</em></span><b>' + v.have + '</b></div></div>' +
      '<div class="grow-bars" aria-hidden="true">' + v.bars.map(function (b) {
        return '<span class="' + (b.past ? 'past' : '') + '" style="height:' + b.h + '%"><i style="height:' + b.p + '%"></i></span>';
      }).join('') + (v.line ? '<em class="guess-line" style="bottom:' + v.line + '%"><b>הניחוש שלך: ' + shekels(st.g.guess) + '</b></em>' : '') + '</div>' +
      '<div class="story-when"><span class="grow-when">' + v.when + '</span><span class="grow-legend"><span><i class="b"></i>מהכיס</span><span><i class="g"></i>' + esc(g.gain || 'הרווח') + '</span></span></div>' +
      '<div class="story-ctl"><button class="story-play' + (n ? '' : ' first') + '" data-act="grow-play" aria-label="' + storyLabel(st, v.max) + '">' + storyIcon(st, v.max) + '</button>' +
        '<input type="range" class="left-range" dir="rtl" min="0" max="' + v.max + '" step="1" value="' + n + '" data-act="grow-range" aria-label="' + esc((g.per || ['', 'שנים'])[1]) + '" style="--p:' + leftPct(n, 0, v.max) + '"></div>' +
      '<p class="grow-hint">' + esc(v.hint) + '</p>' +
      (g.fine ? '<p class="fine">' + esc(g.fine) + '</p>' : '');
  }
  // only texts and heights change: the slider is never redrawn under the finger
  function storyPaint(st) {
    var box = root.querySelector('.grow-story');
    if (!box) return;
    var g = st.s.grow || {}, n = st.g.n, v = storyOf(g, n, st.g.guess), q = function (sel) { return box.querySelector(sel); };
    box.querySelectorAll('.grow-goals span').forEach(function (el, i) { el.classList.toggle('on', i < v.lit); el.classList.toggle('next', i === v.lit); });
    q('.paid b').innerHTML = v.paid; q('.have b').innerHTML = v.have;
    var em = q('.have em'); em.textContent = v.times; em.hidden = !v.times;
    box.querySelectorAll('.grow-bars > span').forEach(function (el, i) { el.style.height = v.bars[i].h + '%'; el.classList.toggle('past', v.bars[i].past); });
    q('.grow-when').textContent = v.when; q('.grow-hint').textContent = v.hint;
    var range = q('input');
    if (+range.value !== n) range.value = n;
    range.style.setProperty('--p', leftPct(n, 0, v.max));
    var play = q('.story-play');
    play.innerHTML = storyIcon(st, v.max); play.setAttribute('aria-label', storyLabel(st, v.max)); play.classList.toggle('first', !n);
  }
  function storySet(st, n, how) {
    var g = st.s.grow || {}, max = +g.max || 30;
    n = Math.max(0, Math.min(max, n));
    var had = growGoals(g, st.g.n), peak = st.g.peak || 0;
    st.g.n = n; st.g.peak = Math.max(peak, n);
    [1, growMin(g), max].forEach(function (t) {
      if (peak < t && st.g.peak >= t) track('grow_tapped', { lesson_id: session.lesson ? session.lesson.id : null, screen_id: st.s.id || null, taps: t, max: max, held: false, how: how });
    });
    storyPaint(st);
    var lit = growGoals(g, n);
    if (lit > had) {
      var chip = root.querySelectorAll('.grow-story .grow-goals span')[lit - 1];
      if (chip) { chip.classList.add('won'); burst(chip); }
      buzz(12, 'light');
      if (lit === (g.goals || []).length && peak < max) { sfx.done(); confetti(); } else sfx.pair();
    }
    var nx = root.querySelector('.player-foot [data-act="next"]');
    if (nx) nx.disabled = growLocked(st);
    snapshot();
  }
  var storyT = 0;
  // the button (or a touch anywhere on the screen) runs the years, with a stop at 10 and at 20; again = pause
  function storyPlay(fromButton) {
    var st = session && step();
    if (!st || st.kind !== 'screen' || st.s.type !== 'grow' || !(st.s.grow || {}).story || guessOpen(st)) return;
    var g = st.s.grow, max = +g.max || 30;
    st.g = st.g || { n: 0 };
    clearTimeout(storyT);
    if (st.g.run) { st.g.run = false; storyPaint(st); return; }
    if (st.g.n >= max) { if (!fromButton) return; st.g.n = 0; } // a stray touch at the end does not wipe the picture
    if (reducedMotion()) { storySet(st, max, 'play'); return; }
    st.g.run = true; storyPaint(st);
    var tick = function () {
      if (view !== 'lesson' || !session || step() !== st || !st.g.run || !root.querySelector('.grow-story')) { st.g.run = false; return; }
      var n = st.g.n + 1;
      if (n >= max) st.g.run = false;
      note(440 + n / max * 620, 0, 0.07, 'sine', 0.05);
      storySet(st, n, 'play');
      if (st.g.run) storyT = setTimeout(tick, n % 10 === 0 ? 900 : n > max - 10 ? 170 : 110);
    };
    storyT = setTimeout(tick, 150);
  }
  function guessNum(st) { return st.g && st.g.draft || +st.s.grow.guess[0]; }
  function guessInner(st) {
    var c = st.s.grow.guess, d = guessNum(st), base = growAt(st.s.grow, +st.s.grow.max || 30).base;
    return '<div class="guess-cols" aria-hidden="true"><div><b>' + shekels(base) + '</b><i class="p" style="--h:' + (base / c[1]).toFixed(3) + '"></i><span>יוצא מהכיס</span></div>' +
        '<div class="you"><b>' + shekels(d) + '</b><i style="--h:' + (d / c[1]).toFixed(3) + '"></i><span>הניחוש שלך</span></div></div>' +
      '<input type="range" class="left-range" dir="rtl" min="' + c[0] + '" max="' + c[1] + '" step="' + c[2] + '" value="' + d + '" data-act="grow-guess-range" aria-label="הניחוש שלך" aria-valuetext="' + fmt(d) + ' שקלים" style="--p:' + leftPct(d, c[0], c[1]) + '">' +
      '<p class="guess-note">גוררים את העיגול. זה רק ניחוש, בלי ציון.</p>';
  }
  function guessMoved(el) {
    var st = session && step();
    if (!st || st.kind !== 'screen' || st.s.type !== 'grow' || !guessOpen(st)) return;
    var c = st.s.grow.guess, d = +el.value;
    st.g = st.g || { n: 0 }; st.g.draft = d;
    var col = root.querySelector('.guess-cols .you');
    col.querySelector('b').innerHTML = shekels(d); col.querySelector('i').style.setProperty('--h', (d / c[1]).toFixed(3));
    el.style.setProperty('--p', leftPct(d, c[0], c[1])); el.setAttribute('aria-valuetext', fmt(d) + ' שקלים');
    var btn = root.querySelector('[data-act="grow-guess"]');
    if (btn) btn.disabled = false;
  }
  function guessDone() {
    var st = session && step();
    if (!st || st.kind !== 'screen' || !guessOpen(st) || !st.g || !st.g.draft) return;
    st.g.guess = st.g.draft; st.g.n = 0;
    track('grow_guessed', { lesson_id: session.lesson ? session.lesson.id : null, screen_id: st.s.id || null, guess: st.g.guess, real: Math.round(growAt(st.s.grow, +st.s.grow.max || 30).v) });
    sfx.tap(); snapshot(); render(); window.scrollTo(0, 0);
    storyPlay(true); // the years run at once: no second button between the guess and the answer
  }
  // g.compare { age, late }: the same deposit started now or `late` years from now, both read at the same age
  function compareInner(st) {
    var g = st.s.grow, c = g.compare, max = +g.max || 30, end = c.age + max, a = growAt(g, max), b = growAt(g, max - c.late);
    var col = function (x, age, cls) {
      return '<div class="' + cls + '"><b>' + shekels(Math.round(x.v)) + '</b><i style="--h:' + (x.v / a.v).toFixed(3) + '"><u style="height:' + Math.round(x.base / x.v * 1000) / 10 + '%"></u></i><span>מתחילים בגיל ' + age + '</span></div>';
    };
    return '<p class="cmp-sub">כמה יש בגיל ' + end + '</p><div class="cmp-cols">' + col(a, c.age, 'now') + col(b, c.age + c.late, 'late') + '</div>' +
      '<div class="grow-legend"><span><i class="b"></i>' + esc(g.base || 'מה ששמת') + '</span><span><i class="g"></i>' + esc(g.gain || 'הרווח') + '</span></div>' +
      '<p class="cmp-punch">' + esc(g.punch || '') + '</p>' + (g.fine ? '<p class="fine">' + esc(g.fine) + '</p>' : '');
  }
  function storyScrub(el) {
    var st = session && step();
    if (!st || st.kind !== 'screen' || st.s.type !== 'grow') return;
    st.g = st.g || { n: 0 };
    clearTimeout(storyT); st.g.run = false;
    storySet(st, +el.value, 'slider');
  }
  function growWidget(st) {
    if ((st.s.grow || {}).compare) return '<div class="grow grow-cmp">' + compareInner(st) + '</div>';
    if (guessOpen(st)) return '<div class="grow grow-guess">' + guessInner(st) + '</div>';
    if ((st.s.grow || {}).story) return '<div class="grow grow-story">' + storyInner(st) + '</div>';
    var g = st.s.grow || {}, now = growAt(g, st.g ? st.g.n : 0);
    return '<div class="grow' + (g.debt ? ' debt' : '') + (now.v < now.base || +g.rate < 0 ? ' loss' : '') + '">' + growInner(st) + '</div>';
  }
  // one more year. Only the inside of the graph is replaced (never the screen under the finger), so a hold goes on.
  // Returns true when a medal was just lit.
  function growMore() {
    var st = step();
    if (!st || st.kind !== 'screen' || st.s.type !== 'grow') return false;
    if ((st.s.grow || {}).compare) return false;
    if ((st.s.grow || {}).story) { storyPlay(false); return false; }
    var g = st.s.grow || {}, max = +g.max || 30, bad = growBad(g), box = root.querySelector('.grow');
    st.g = st.g || { n: 0 };
    if (!box || st.g.n >= max) return false;
    var before = growAt(g, st.g.n).v, had = growGoals(g, st.g.n), focused = document.activeElement && document.activeElement.classList.contains('grow-tap');
    st.g.n++;
    var n = st.g.n, lit = growGoals(g, n), won = lit > had;
    note(bad ? 520 - n / max * 260 : 440 + n / max * 620, 0, 0.07, 'sine', 0.06); buzz(12, 'light'); // each year a little higher (or lower)
    if (n === 1 || n === (+g.min || 3) || n === max) track('grow_tapped', { lesson_id: session.lesson ? session.lesson.id : null, screen_id: st.s.id || null, taps: n, max: max, held: !!growHold.used });
    box.innerHTML = growInner(st);
    if (focused) { var tap = box.querySelector('.grow-tap'); if (tap) tap.focus({ preventScroll: true }); }
    var nx = root.querySelector('.player-foot [data-act="next"]');
    if (nx) nx.disabled = growLocked(st);
    var last = box.querySelector('.grow-bars span:last-child'), d = Math.round(growAt(g, n).v - before - (g.monthly ? 12 * g.monthly : (+g.add || 0)));
    if (last && d && (!growHold.on || won)) { // while the years run by themselves, only the medal years
      var fl = floatText(last, (d > 0 ? '+' : '') + fmt(d) + ' ₪');
      fl.style.left = Math.max(70, parseFloat(fl.style.left)) + 'px'; // the newest bar is at the edge of the screen
      if (bad) fl.classList.add('bad');
    }
    if (won) {
      var chip = box.querySelectorAll('.grow-goals span')[lit - 1];
      if (chip) chip.classList.add('won');
      if (bad) { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); buzz([40, 30, 40], 'error'); }
      else { burst(chip); if (lit === g.goals.length) { sfx.done(); confetti(); } else sfx.pair(); }
    }
    snapshot();
    return won;
  }
  // a finger that stays down runs the years by itself, with a short stop at each medal
  var growHold = { t: 0, on: false, used: false, x: 0, y: 0 };
  function growDown(e) {
    growUp(); growHold.on = false;
    var t = e.target;
    if (view !== 'lesson' || !session || sheetOpen || e.button > 0 || !t.closest || !t.closest('.grow-stage')) return;
    var own = t.closest('[data-act]');
    if (!own || own.getAttribute('data-act') !== 'grow-more') return; // a term with an explanation keeps its own tap
    if (root.querySelector('.grow-story, .grow-guess, .grow-cmp')) return; // no holding there
    growHold.x = e.clientX; growHold.y = e.clientY;
    var run = function () {
      if (!root.querySelector('.grow-stage')) return growUp();
      growHold.on = true; growHold.used = true;
      growHold.t = setTimeout(run, growMore() ? 750 : 150);
    };
    growHold.t = setTimeout(run, 380);
  }
  function growMove(e) { if (growHold.t && Math.abs(e.clientX - growHold.x) + Math.abs(e.clientY - growHold.y) > 14) growUp(); }
  function growUp() { clearTimeout(growHold.t); growHold.t = 0; }

  // 0.42: a new step slides in from the side the last one left to (a tap on "המשך" = forward, from the left in RTL; "אחורה"
  // = from the right; a swipe = against the swipe). Only when the step changes, not on every tap inside it.
  function stepEnter() {
    if (session.shownIdx === session.idx) return '';
    var back = session.shownIdx != null && session.idx < session.shownIdx;
    return ' in-' + (session.swipeSide || (back ? 'r' : 'l'));
  }
  // 0.70: the opening of a lesson that "עוד שיעור" started: its picture, name and length, and one button. Only in the new
  // flow, never saved (a lesson that is resumed opens on its step), and the lesson's clock starts after it.
  function lessonOpen() {
    var l = session.lesson, pic = l.vScreens.filter(function (s) { return s.pic && s.type !== 'grow'; })[0];
    if (!session.openTracked) { session.openTracked = true; track('lesson_open_shown', { lesson_id: l.id, from: 'done_next' }); }
    return '<div class="player u' + l.unit.id + ' lesson-open">' +
      '<div class="player-top gutter"><button class="icon-btn" data-act="quit" aria-label="יציאה">' + ICON.x + '</button></div>' +
      '<div class="open-stage gutter">' + (pic ? picHtml(pic) : '') +
        '<div class="eyebrow">השיעור הבא · יחידה ' + l.unit.n + ' · שיעור ' + l.n + '</div>' +
        '<h2>' + esc(l.title) + '</h2>' +
        '<div class="chips"><span class="chip">' + ICON.clock + 'כ-' + lessonMinutes(l) + ' דקות</span>' +
        '<span class="chip">' + l.vQuestions.filter(scored).length + ' שאלות</span></div>' +
      '</div>' +
      '<div class="player-foot gutter"><button class="btn" data-act="open-go">מתחילים</button></div></div>';
  }
  function openGo() {
    if (!session || !session.opening) return;
    session.opening = false;
    sfx.tap(); render(); window.scrollTo(0, 0);
  }
  function renderPlayer() {
    if (session.opening) return lessonOpen();
    var st = step();
    var cls = 'player u' + unitOfStep(st) + (st.justChecked ? ' just' + (st.right ? ' got' : st.soft ? '' : st.near ? ' near' : ' miss') : '') + (session.mode === 'skip' ? ' skip-mode' : '') + (fxRich() ? ' fx-rich' : '');
    // a question must stand on its own, so in the new flow its terms open every time, also when it comes back after the card
    // (Jonathan 23.12: "למה הפעם אני לא יכול ללחוץ על המילה קרדיט"). A card marks a term only the first time in the lesson.
    var seen = st.kind === 'q' && st.q.f2on ? Object.create(null) : glossSeen(), enter = stepEnter();
    if (st.kind === 'screen') {
      var dots = '';
      for (var i = 0; i < st.of; i++) dots += '<i class="' + (i === st.n ? 'on' : '') + '"></i>';
      return '<div class="' + cls + '">' + playerTop() +
        '<div class="stage gutter' + enter + (st.s.type === 'grow' ? ' grow-stage" data-act="grow-more' : '') + '">' +
          '<div class="kicker">' + esc(session.lesson.title) + (st.f2 ? '' : ' · הסבר ' + (st.n + 1) + ' מתוך ' + st.of) + '</div>' +
          '<article class="explain-card' + (st.s.type === 'calculator' ? ' calc-screen' : '') + (st.s.type === 'grow' ? ' grow-screen' : '') + (st.s.pic && st.s.type !== 'grow' ? ' has-pic' : '') + '">' +
            (st.s.type === 'grow' ? '' : picHtml(st.s)) + '<h2>' + esc((st.f2 && miniOf(st.s) && miniOf(st.s).title) || (st.s.type === 'grow' && guessOpen(st) && st.s.grow.ask) || st.s.title) + '</h2>' +
            (st.s.type === 'grow' ? (st.s.lead && !guessOpen(st) ? '<p class="lead-line">' + gl(st.s.lead, seen) + '</p>' : '') + growWidget(st)
              : st.f2 && miniOf(st.s) ? screenText2(st, seen) + echoBox(st)
              : screenText(st.s, seen) + echoBox(st) + (st.s.type === 'calculator' ? calcWidget('lesson') : screenBox(st.s, seen))) + // 0.67: their own number first
          '</article>' +
          (st.f2 ? '' : '<div class="dots" aria-hidden="true">' + dots + '</div>') + swipeHint() +
          legalLine(false) +
        '</div>' +
        '<div class="player-foot gutter">' + (st.s.type === 'grow' && guessOpen(st) ? '<button class="btn" data-act="grow-guess"' + (st.g && st.g.draft ? '' : ' disabled') + '>זה הניחוש שלי</button></div></div>'
          : '<button class="btn" data-act="next"' + (growLocked(st) ? ' disabled' : '') + '>' +
          (st.n + 1 === st.of && !session.lesson.flow ? 'לשאלות' : 'המשך') + '</button></div></div>');
    }
    return '<div class="' + cls + ' qt' + (session.idx % 4) + '">' + playerTop() +
      '<div class="stage gutter' + enter + '">' + questionHead(st, seen) + questionBody(st) + legalLine(true) +
        // 0.88: the calculator path's way in, on the first question of the first open, until it is answered
        (session.firstOpen && session.idx === 0 && !st.checked && cpEntryDue() ? '<div class="spacer"></div>' + cpEntryHtml('first') : '') +
      '</div>' + questionFoot(st) + '</div>';
  }

  function afterPlayerRender() {
    snapshot();
    if (session.opening) { focusPlayer(); return; } // the lesson's first step, its clock and its events start at "מתחילים"
    // 0.42: the bar moves from its last width (a new element each render, so the CSS transition needs this nudge)
    var bar = root.querySelector('.player-top .progress > i');
    if (bar) {
      var w = bar.getAttribute('data-w');
      if (String(session.barW) !== w) { void bar.offsetWidth; bar.style.width = w + '%'; }
      session.barW = +w;
    }
    session.shownIdx = session.idx;
    session.swipeSide = null;
    var stj = step();
    if (stj && stj.justChecked) stj.justChecked = false;
    if (session.trackedIdx !== session.idx) {
      session.trackedIdx = session.idx;
      var st = step();
      // 0.41: prev_sec = the time on the step before this one (a card's reading time; a question's thinking time)
      var stepNow = elapsed(), prevSec = session.stepAt != null ? Math.round((stepNow - session.stepAt) / 1000) : null;
      session.stepAt = stepNow;
      var svp = {
        mode: session.mode, lesson_id: session.lesson ? session.lesson.id : null,
        step_index: session.idx, step_count: stepCount(), step_kind: st.kind === 'screen' ? 'screen' : 'question',
        question_id: st.q ? st.q.id : null,
        screen_id: st.kind === 'screen' && st.s ? (st.s.id || null) : null, screen_type: st.kind === 'screen' && st.s ? (st.s.type || 'card') : null,
        retry: !!st.retry, review: !!st.review, prev_sec: prevSec, lesson_sec: Math.round(stepNow / 1000),
        via: session.idx > 0 ? (session.via || 'button') : null, // 0.42: how this step was reached (button / swipe / key / back)
        pct: stepCount() ? Math.round(100 * session.idx / stepCount()) : null
      };
      if (session.held) session.heldStep = svp; else track('step_viewed', svp); // 0.76: held = sent with the person's first act (heldSend)
      session.via = null;
      if (st.kind === 'screen' && st.s.type === 'calculator') track('calculator_opened', { from: 'lesson', lesson_id: session.lesson ? session.lesson.id : null, has_estimate: !!(S.calc && S.calc.type) });
    }
    clockStart();
    focusPlayer();
  }

  function questionHead(st, seen) {
    var q = st.q;
    var label = session.mode === 'repair' ? 'הצלת רצף · ' + (session.idx + 1) + ' מתוך ' + stepCount()
      : session.mode === 'skip' ? 'מבחן קפיצה · ' + (session.idx + 1) + ' מתוך ' + stepCount()
      : q.guess ? 'ניחוש · אין כאן טעויות'
      : st.retry ? 'עוד ניסיון'
      : st.again ? 'עכשיו, אחרי ההסבר'
      : preOpen(st) || st.soft ? esc(q.label || 'מה נראה לך?')
      : q.label && !st.review ? esc(q.label)
      : q.f2on && q.transfer && !st.review && !st.retry ? 'ועכשיו, מצב חדש'
      : st.review ? 'חזרה' + (BY_ID[q.lessonId] && (!session.lesson || BY_ID[q.lessonId] !== session.lesson) ? ' · ' + esc(BY_ID[q.lessonId].title) : '')
      : q.type === 'trueFalse' ? 'נכון או לא נכון?'
      : q.type === 'match' ? 'התאמה'
      : q.type === 'order' ? 'סידור לפי הסדר'
      : q.type === 'numeric' ? 'חישוב'
      : 'בחרו את התשובה הנכונה';
    var peek = session.lesson && session.mode !== 'calc' && !st.review && !q.guess && seenScreens().length ? '<button class="peek" data-act="peek">' + ICON.book + 'להציץ בהסבר</button>' : '';
    // 0.71 (Jonathan 23.12): which unit and lesson this is, so a question that opens a lesson has a context. New flow only
    var where = q.f2on && session.mode === 'lesson' && !st.review ? '<div class="q-where">' + lessonWhere(session.lesson) + ' · ' + esc(session.lesson.title) + '</div>' : '';
    // 0.88: the calculator path's three questions: "הכסף שלך בשחרור · שאלה 2 מתוך 3"
    if (session.mode === 'calc') where = '<div class="q-where">' + esc(session.lesson.title) + ' · שאלה ' + (session.lesson.vQuestions.indexOf(q) + 1) + ' מתוך ' + session.lesson.vQuestions.length + '</div>';
    return where + '<div class="q-head"><div class="kicker' + (st.review || st.retry ? ' review' : '') + '">' + label + '</div>' + peek + '</div>' +
      (qStem(q).scenario ? '<div class="scenario"><span class="sc-ic">' + ICON.user + '</span><p>' + gl(qStem(q).scenario, seen) + '</p></div>' : '') +
      '<h2 class="q-prompt">' + gl(qStem(q).prompt, seen) + '</h2>';
  }

  function questionBody(st) {
    var q = st.q;
    if (q.type === 'numeric') {
      var cls = st.checked ? (st.right ? ' right' : ' wrong') : '';
      return '<div class="num-wrap' + cls + '"><input id="num-' + esc(q.id) + '" class="num" type="text" inputmode="decimal" autocomplete="off" dir="ltr" ' +
        'placeholder="?" value="' + esc(st.input) + '"' + (st.checked ? ' disabled' : '') + ' aria-label="התשובה שלך">' +
        (q.unit ? '<span class="unit">' + esc(q.unit) + '</span>' : '') + '</div>';
    }
    if (q.type === 'match') {
      var m = st.m, done = function (i) { return m.matched.indexOf(i) >= 0; };
      var cell = function (side, i, text) {
        var c = 'tile-btn';
        if (done(i)) c += ' matched';
        else if ((side === 'a' ? m.selA : m.selB) === i) c += ' sel';
        if (m.flash && m.flash[side] === i) c += ' wrong';
        return '<button class="' + c + '" data-act="match" data-side="' + side + '" data-i="' + i + '" style="--n:' + (side === 'a' ? m.a : m.b).indexOf(i) + '"' + (done(i) || st.checked ? ' disabled' : '') + '>' + esc(text) + '</button>';
      };
      return '<div class="match"><div class="col">' + m.a.map(function (i) { return cell('a', i, q.pairs[i].a); }).join('') + '</div>' +
        '<div class="col">' + m.b.map(function (i) { return cell('b', i, q.pairs[i].b); }).join('') + '</div></div>';
    }
    if (q.type === 'order') {
      var o = st.o, slots = '';
      for (var i = 0; i < q.items.length; i++) {
        var it = o.picked[i];
        if (it === undefined) {
          slots += '<li class="slot empty"><span class="num-badge">' + (i + 1) + '</span></li>';
        } else {
          var sc = 'slot filled' + (st.checked ? (it === i ? ' right' : st.soft ? ' soft' : ' wrong') : '');
          slots += '<li><button class="' + sc + '" data-act="order-unpick" data-pos="' + i + '"' + (st.checked ? ' disabled' : '') + '>' +
            '<span class="num-badge">' + (i + 1) + '</span><span>' + esc(q.items[it]) + '</span>' +
            (st.checked && q.notes && q.notes[it] ? '<span class="slot-note">' + esc(q.notes[it]) + '</span>' : '') + '</button></li>';
        }
      }
      var left = o.pool.filter(function (x) { return o.picked.indexOf(x) < 0; });
      var pool = left.map(function (x) {
        return '<button class="chip-btn" data-act="order-pick" data-i="' + x + '">' + esc(q.items[x]) + '</button>';
      }).join('');
      return '<ol class="order-slots">' + slots + '</ol>' +
        (pool && !st.checked ? '<div class="order-pool">' + pool + '</div>' : '');
    }
    var tf = q.type === 'trueFalse', duel = q.style === 'duel' && q.options.length === 2;
    var opts = st.order.map(function (oi, pos) {
      var c = 'opt';
      if (st.checked) {
        if (oi === q.correctIndex) c += ' right';
        else if (oi === st.sel) c += q.guess ? ' sel' : st.soft ? ' soft' : ' wrong'; // a guess is never marked wrong
      } else if (oi === st.sel) c += ' sel';
      if (duel) { // 0.70: "מי ינצח?": two big cards, "name|what they do"
        var dp = String(q.options[oi]).split('|');
        return '<button class="' + c + ' duel-opt" data-act="pick" data-i="' + oi + '" style="--i:' + pos + '"' + (st.checked ? ' disabled' : '') + '>' +
          '<b>' + esc(dp[0]) + '</b>' + (dp[1] ? '<span>' + esc(dp[1]) + '</span>' : '') + '</button>';
      }
      return '<button class="' + c + '" data-act="pick" data-i="' + oi + '" style="--i:' + pos + '"' + (st.checked ? ' disabled' : '') + '>' +
        (tf ? '' : '<span class="key">' + HEB_LETTERS[pos] + '</span>') + '<span>' + esc(q.options[oi]) + '</span></button>';
    }).join('');
    return '<div class="options' + (tf ? ' tf' : '') + (duel ? ' duel' : '') + '">' + opts + '</div>';
  }

  function correctText(q) {
    if (q.type === 'numeric') return fmt(q.answer) + (q.unit ? ' ' + q.unit : '');
    if (q.type === 'match' || q.type === 'order') return '';
    return q.style === 'duel' ? String(q.options[q.correctIndex]).split('|')[0] : q.options[q.correctIndex];
  }

  // "מקור: כל זכות, פיקדון אישי..." under an explanation: one tap to check the fact on an official page (Shahar, 19.10)
  // whole: the link stands for several entries of one page (the notes list), so it carries the page's own name when it has one
  function srcLink(q, placement, lessonId, whole) {
    var x = srcOf(q);
    if (!x) return '';
    var title = whole && typeof x.page === 'string' && x.page ? x.page : x.title;
    return '<p class="q-src"><a href="' + esc(x.url) + '" target="_blank" rel="noopener" data-act="src" data-src="' + esc(q.src) + '" data-q="' + esc(q.id) +
      '" data-l="' + esc(lessonId || q.lessonId || '') + '" data-placement="' + placement + '">' + ICON.ext + '<span>מקור: ' + esc(x.site) + ', ' + esc(title) + '</span></a></p>';
  }
  function questionFoot(st) {
    var q = st.q;
    if (!st.checked) {
      if (q.type === 'match') return '<div class="player-foot gutter"><p class="hint center">בוחרים מושג ואז את ההסבר שלו.</p></div>';
      var ready = q.type === 'numeric' ? st.input.trim() !== ''
        : q.type === 'order' ? st.o.picked.length === q.items.length
        : st.sel !== null;
      var hint = q.type === 'order' ? '<p class="hint center">לוחצים על הצעדים לפי הסדר. לחיצה על צעד שנבחר מחזירה אותו.</p>' : '';
      return '<div class="player-foot gutter">' + hint + '<button class="btn" data-act="check"' + (ready ? '' : ' disabled') + '>בדיקה</button></div>';
    }
    var right = st.right, ct = correctText(q);
    var title = right ? st.praise : st.near ? 'כמעט מושלם, טעות אחת' : q.type === 'match' ? 'הותאם, עם ' + plural(st.m.mistakes, 'טעות אחת', 'טעויות') : st.oops || 'לא בדיוק';
    var fix = '';
    if (!right && ct) fix = '<p>התשובה הנכונה: <span class="ans">' + esc(ct) + '</span></p>';
    // 0.15: an answer can have its own reply ("feedback", one per option), shown instead of the general explanation
    var said = q.feedback && st.sel !== null && q.feedback[st.sel] ? q.feedback[st.sel] : q.explanation;
    // 0.70: the title above the line already says "נכון!", so in the new flow the line starts with the reason
    // (224 of 239 right answers opened with "בדיוק." / "נכון.": one word less to read, and it stops sounding automatic)
    if (q.f2on && right && said) { var lean = String(said).replace(/^(בדיוק|נכון)[.!]\s+/, ''); if (lean.length >= 12) said = lean; }
    if (q.guess) {
      var guessTitle = st.sel === q.correctIndex ? 'ניחוש מעולה!' : 'ניחוש טוב, והתשובה מפתיעה';
      return '<div class="player-foot gutter ok guess">' +
        '<div class="verdict"><div class="badge">' + ICON.check + '</div><div>' +
        '<h3>' + guessTitle + '</h3>' + (st.sel === q.correctIndex ? '' : '<p>התשובה: <span class="ans">' + esc(ct) + '</span></p>') +
        '<p>' + esc(said) + '</p></div></div>' +
        '<button class="btn ok" data-act="next">בואו נראה למה</button></div>';
    }
    if (!right && q.type === 'order') fix = '<p>הסדר הנכון:</p><ol class="ans-list">' + q.items.map(function (x, i) { return '<li>' + esc(x) + (q.notes && q.notes[i] ? ' <span class="slot-note">' + esc(q.notes[i]) + '</span>' : '') + '</li>'; }).join('') + '</ol>';
    // 0.70: a question asked before its card. A miss is not a mistake: gold, the answer, and the card comes next
    if (st.soft) {
      var cardNext = session.steps[session.idx + 1] && session.steps[session.idx + 1].kind === 'screen';
      return '<div class="player-foot gutter soft">' +
        '<div class="verdict"><div class="badge">' + ICON.book + '</div><div>' +
        '<h3>' + esc(st.oops || 'כמעט') + '</h3>' + fix + '<p>' + esc(said) + '</p>' + srcLink(q, 'answer') + '</div></div>' +
        '<button class="btn gold" data-act="next">' + (cardNext ? 'בוא נראה למה' : 'המשך') + '</button></div>';
    }
    var moreBtn = right && q.f2on && lessonLike() && q.pre && !st.taught && !st.retry && !st.review && teachCard(q) && !cardInSteps(teachCard(q))
      ? ' <button class="more-link" data-act="teach-more">עוד הסבר' + ICON.chevron + '</button>' : ''; // 0.71: ends the sentence like "read more" (Jonathan: the grey pill looked switched off)
    // q.extra: an example in numbers for whoever wants one (Jonathan 23.12, "רק כאקסטרה"): closed until a tap, after any answer
    if (q.extra && !moreBtn && !st.extra) moreBtn = ' <button class="more-link" data-act="q-extra">' + esc(q.extra.label || 'דוגמה במספרים') + ICON.chevron + '</button>';
    return '<div class="player-foot gutter ' + (right ? 'ok' : st.near ? 'soft' : 'bad') + '">' +
      '<div class="verdict"><div class="badge">' + (right || st.near ? ICON.check : ICON.x) + '</div><div>' +
      '<h3>' + title + (st.gain ? ' <span class="gain">' + plus(st.gain) + '</span>' : '') + '</h3>' +
      fix + '<p>' + esc(said) + moreBtn + '</p>' + (q.extra && st.extra ? extraHtml(q) : '') + srcLink(q, 'answer') + '</div></div>' +
      '<button class="btn ' + (right ? 'ok' : st.near ? 'gold' : 'bad') + '" data-act="next">המשך</button></div>';
  }

  var lastPraise = '', lastOops = '';
  function oops() {
    var c = ['לא בדיוק', 'כמעט', 'אופס, לא', 'קרוב, אבל לא', 'לא הפעם'].filter(function (x) { return x !== lastOops; });
    lastOops = c[Math.floor(Math.random() * c.length)];
    return lastOops;
  }
  function praise() {
    var c = ['מצוין!', 'בול!', 'נכון!', 'יפה מאוד!', 'בדיוק!', 'אלוף!', 'וואו, נכון!'].filter(function (x) { return x !== lastPraise; });
    lastPraise = c[Math.floor(Math.random() * c.length)];
    return lastPraise;
  }

  function focusPlayer() {
    var num = root.querySelector('.num:not(:disabled)');
    if (num) { try { num.focus({ preventScroll: true }); } catch (e) { /* ignore */ } return; }
    var b = root.querySelector('.player-foot .btn:not(:disabled)');
    if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function parseNum(s) {
    var t = String(s).replace(/[,\s₪%]/g, '').replace(/[^\d.\-]/g, '');
    return t === '' ? NaN : parseFloat(t);
  }

  function resolve(st, right) {
    st.checked = true;
    st.right = right;
    st.sec = answerSec(); // 0.84: how long the answer took, for the feedback email
    // 0.71: every pair found with one miss on the way is almost perfect: gold, not red (Jonathan 23.12). Two and more stay red.
    st.near = !right && st.q.type === 'match' && st.m.mistakes === 1;
    st.justChecked = true; // 0.42: the next render plays the answer's bounce or shake once
    if (st.q.guess) { // no points, no mistake, no combo change, not part of the lesson's accuracy
      st.gain = 0;
      track('question_answered', { mode: session.mode, lesson_id: session.lesson ? session.lesson.id : st.q.lessonId, question_id: st.q.id,
        question_type: st.q.type, correct: right, retry: false, review: false, guess: true, is_first_try: !(session.lesson && isDone(session.lesson.id)),
        option_index: st.sel, option_pos: st.order ? st.order.indexOf(st.sel) : st.sel, option_count: st.q.options.length,
        time_sec: answerSec(), step_index: session.idx });
      sfx.pair();
      save();
      return;
    }
    // 0.70: a question that stands before its card. Right: the usual points, and the card is skipped. Wrong: not a mistake
    // (no red, no count, the combo stays), the card comes next and the question comes back once at the end with its points
    // (two such at most in a lesson, so whoever struggles does not get the longest lesson).
    var pre = preOpen(st);
    if (pre && !right) {
      st.soft = true; st.gain = 0; st.oops = ['כמעט', 'ניחוש טוב', 'לא בדיוק'][Math.floor(Math.random() * 3)];
      session.preMiss = (session.preMiss || 0) + 1;
      S.answered++;
      if (SESS) SESS.answers++;
      var tc = teachCard(st.q);
      if (tc && !cardInSteps(tc)) session.steps.splice(session.idx + 1, 0, screenStep2(session.lesson, tc));
      if ((session.preAgain || 0) < 2 && st.q.type !== 'match' && session.mode !== 'calc') { // 0.88: the calculator path asks each of its three once
        session.preAgain = (session.preAgain || 0) + 1;
        var ag = buildQuestionStep(st.q); ag.taught = true; ag.again = true;
        // it comes back before the closing question of the lesson (the new situation), which stays last
        var endAt = session.steps.length;
        for (var ei = session.steps.length - 1; ei > session.idx; ei--) { if (session.steps[ei].kind === 'q' && session.steps[ei].q.transfer && !session.steps[ei].retry) endAt = ei; }
        session.steps.splice(endAt, 0, ag);
      }
      track('question_answered', { mode: session.mode, lesson_id: session.lesson.id, question_id: st.q.id, question_type: st.q.type, correct: false,
        retry: false, review: false, pre: true, soft: true, transfer: !!st.q.transfer, is_first_try: !isDone(session.lesson.id),
        option_index: st.sel, option_pos: st.order && st.sel != null ? st.order.indexOf(st.sel) : st.sel, option_count: st.q.options ? st.q.options.length : null,
        time_sec: answerSec(), step_index: session.idx, step_count: stepCount(), combo: session.combo, pre_miss_run: session.preMiss });
      sfx.pair();
      save();
      return;
    }
    if (pre) {
      session.preMiss = 0;
      // 0.71: "keep": the card carries something the rest of the lesson needs, so a right guess does not skip it
      var kc = st.q.keep && teachCard(st.q);
      if (kc && !cardInSteps(kc)) session.steps.splice(session.idx + 1, 0, screenStep2(session.lesson, kc));
    }
    S.answered++;
    fxNoteFirst();
    if (SESS) { SESS.answers++; if (!right) SESS.wrong++; }
    if (!right) session.wrong = (session.wrong || 0) + 1;
    if (!st.retry) {
      session.firstTry++;
      if (right) session.firstTryRight++;
    }
    st.gain = 0;
    if (right) {
      S.correct++;
      session.combo++;
      session.maxCombo = Math.max(session.maxCombo, session.combo);
      st.gain = st.retry ? 0 : (st.review ? P.review : P.correct);
      session.xp += st.gain;
      if (st.review) session.reviewRight++;
      if (S.mistakes[st.q.id]) S.mistakes[st.q.id] = Math.max(0, S.mistakes[st.q.id] - 1);
      st.praise = praise();
      sfx.right(session.combo);
    } else {
      session.combo = 0;
      st.oops = oops();
      S.mistakes[st.q.id] = (S.mistakes[st.q.id] || 0) + 1;
      // a wrong answer comes back once at the end (not matching, and not in the streak rescue test)
      if (!st.retry && !st.again && st.q.type !== 'match' && session.mode !== 'repair' && session.mode !== 'skip') session.steps.push(buildQuestionStep(st.q, { retry: true }));
      if (st.q.type === 'match' && fxRich()) fxSfx.pairsDone(); else sfx.wrong(); // the last tap of a matching question is always a right one
    }
    // what was picked, so a popular wrong answer shows up in the data (positions and indexes only, no texts)
    var props = {
      mode: session.mode, lesson_id: session.lesson ? session.lesson.id : st.q.lessonId, question_id: st.q.id,
      question_type: st.q.type, correct: right, retry: st.retry, review: st.review,
      is_first_try: !st.retry && !st.review && !(session.lesson && isDone(session.lesson.id)),
      // 0.41: how long the answer took (active time on this question), where in the lesson, and the combo so far
      time_sec: answerSec(), step_index: session.idx, step_count: stepCount(), combo: session.combo,
      mistakes_before: Math.max(0, (S.mistakes[st.q.id] || 0) - (right ? 0 : 1)),
      bank: !!st.q.bank, // 0.64: a question of the review bank (never asked inside a lesson)
      pre: !!pre, again: !!st.again, transfer: !!st.q.transfer // 0.70: asked before its card / back after it / a new situation at the end
    };
    // 0.53: a question that came back (review in a lesson, practice, rescue): which lesson it is from and how many days ago it was learned
    if (st.review) { var ago = learnedAgo(st.q); props.source_lesson_id = st.q.lessonId || null; props.days_since_learned = ago.days; props.recall_band = ago.band; }
    if (st.q.type === 'order') {
      var fw = -1;
      st.o.picked.forEach(function (x, i) { if (fw < 0 && x !== i) fw = i; });
      props.picked = st.o.picked.join(','); props.first_wrong_pos = fw;
    } else if (st.q.type === 'match') {
      props.mistakes = st.m.mistakes; props.wrong_pairs = (st.m.wrong || []).slice(0, 8).join(','); props.pair_count = st.q.pairs.length;
    } else if (st.q.options) {
      props.option_index = st.sel; props.option_pos = st.order ? st.order.indexOf(st.sel) : st.sel; props.option_count = st.q.options.length;
    }
    track('question_answered', props);
    save();
  }

  // after a right answer: sparkles, floating points and combo cheers
  function celebrate(st) {
    if (fxRich()) return celebrateRich(st);
    if (!st.right) return;
    var target = root.querySelector('.opt.right') || root.querySelector('.order-slots') || root.querySelector('.verdict .badge');
    burst(target);
    if (st.gain) floatText(target, '+' + st.gain);
    if ([3, 5, 8, 12, 20].indexOf(session.combo) >= 0) {
      var comboNow = session.combo; // the lesson can end before the timer (a fast "next" on the last question)
      setTimeout(function () { sfx.combo(comboNow); }, 220);
      toast(ICON.flame + '<b>' + session.combo + ' ברצף!</b><span>' + (session.combo >= 8 ? 'בלתי ניתן לעצירה' : session.combo >= 5 ? 'על הגל' : 'ממשיכים ככה') + '</span>', 'combo');
    }
  }

  function check() {
    var st = step();
    if (st.kind !== 'q' || st.checked) return;
    var q = st.q;
    if (q.type === 'numeric') {
      var inp = root.querySelector('.num');
      if (inp) st.input = inp.value;
      var v = parseNum(st.input);
      if (isNaN(v)) return;
      resolve(st, Math.abs(v - q.answer) <= (q.tolerance || 0));
    } else if (q.type === 'order') {
      if (st.o.picked.length !== q.items.length) return;
      resolve(st, st.o.picked.every(function (x, i) { return x === i; }));
    } else {
      if (st.sel === null) return;
      resolve(st, st.sel === q.correctIndex);
    }
    render();
    celebrate(st);
  }

  function pickMatch(side, i) {
    var st = step(), m = st.m;
    if (!m || st.checked || m.flash) return;
    if (side === 'a') m.selA = m.selA === i ? null : i; else m.selB = m.selB === i ? null : i;
    if (m.selA !== null && m.selB !== null) {
      if (m.selA === m.selB) {
        var pair = m.selA;
        m.matched.push(pair); m.selA = m.selB = null;
        if (m.matched.length === st.q.pairs.length) { resolve(st, m.mistakes === 0); render(); celebrate(st); fxPair(pair); return; }
        sfx.pair(m.matched.length);
        render();
        fxPair(pair);
        return;
      } else {
        m.mistakes++;
        (m.wrong = m.wrong || []).push(m.selA + '-' + m.selB);
        m.flash = { a: m.selA, b: m.selB };
        sfx.wrong();
        setTimeout(function () { m.flash = null; m.selA = m.selB = null; if (view === 'lesson') render(); }, 550);
      }
    } else sfx.tap();
    render();
  }

  function next() {
    if (session.opening) return openGo();
    // a skip test ends at the mistake that makes passing impossible
    if (session.mode === 'skip' && (session.wrong || 0) > session.allowed) { session.endedEarly = session.idx + 1 < stepCount(); return finish(); }
    session.idx++;
    if (session.idx >= stepCount()) return finish();
    // 0.70: after two soft misses in a row the next card comes BEFORE its question, so the lesson never feels like a test
    var nx = step();
    if (preOpen(nx) && !nx.checked && (session.preMiss || 0) >= 2 && session.mode !== 'calc') {
      var nc = teachCard(nx.q);
      nx.taught = true; session.preMiss = 0;
      if (nc && !cardInSteps(nc)) session.steps.splice(session.idx, 0, screenStep2(session.lesson, nc));
    }
    render();
    window.scrollTo(0, 0);
  }
  // 0.70: "עוד הסבר" after a right answer that skipped its card: the card comes next
  function extraHtml(q) { return '<p class="q-extra">' + esc(q.extra.text) + '</p>'; }
  // opens the example inside the reply, in place (a full render would play the answer's effects again)
  function openExtra(btn) {
    var st = step();
    if (!st || !st.q || !st.q.extra || st.extra) return;
    st.extra = true;
    sfx.tap();
    track('card_more_opened', { lesson_id: session.lesson ? session.lesson.id : null, question_id: st.q.id, from: 'example' });
    var p = btn.closest('p');
    btn.remove();
    p.insertAdjacentHTML('afterend', extraHtml(st.q));
  }
  function teachMore() {
    var st = step(), tc = st && st.kind === 'q' ? teachCard(st.q) : null;
    if (!tc) return next();
    if (!cardInSteps(tc)) session.steps.splice(session.idx + 1, 0, screenStep2(session.lesson, tc));
    track('card_more_opened', { lesson_id: session.lesson.id, screen_id: tc.id || null, from: 'answer' });
    next();
  }
  function cardMore() {
    var st = step();
    if (!st || st.kind !== 'screen' || st.more) return;
    st.more = true;
    track('card_more_opened', { lesson_id: session.lesson ? session.lesson.id : null, screen_id: st.s.id || null, from: 'card' });
    render();
  }
  function back() {
    if (session.idx > 0) { session.idx--; session.via = 'back'; render(); window.scrollTo(0, 0); }
  }

  function finish() {
    clockStop();
    // a day may have passed during the lesson: apply a day off (or the break) first, so the done screen tells the truth
    checkStreakBreak();
    var s = session, l = s.lesson;
    var acc = s.firstTry ? Math.round(s.firstTryRight / s.firstTry * 100) : 100;
    var perfect = s.firstTry > 0 && s.firstTry === s.firstTryRight;
    var before = levelInfo(S.xp), goalBefore = todayXp() >= S.goalXp, streakBefore = currentStreak();
    s.acc = acc; s.time = elapsed(); s.bonus = 0; s.perfectBonus = 0; s.speedBonus = 0;
    s.pctBefore = before.pct;
    if (s.mode === 'lesson') {
      s.target = speedMinutes(l) * 60000;
      s.bonus = P.lessonDone;
      s.perfectBonus = perfect ? P.perfect : 0;
      s.speedBonus = s.time <= s.target && acc >= 80 ? P.speed : 0;
      s.xp += s.bonus + s.perfectBonus + s.speedBonus;
      s.energy = enSpend();
      var rec = S.lessons[l.id] || { done: false, best: 0, plays: 0 };
      s.firstTime = !rec.done;
      rec.done = true; rec.plays++; delete rec.skipped; // 0.42: learned for real after a skip test
      if (s.firstTime) rec.day = dayKey(); // 0.53: when it was learned, so a question that comes back later knows how old it is
      rec.best = Math.max(rec.best, acc);
      rec.fastest = rec.fastest ? Math.min(rec.fastest, s.time) : s.time;
      S.lessons[l.id] = rec;
      S.inProgress = null;
      if (s.firstTime) { var nxl = currentLesson(); justMap = { done: [l.id], next: nxl ? nxl.id : null }; } // 0.42: the path shows it
      if (checksOn() && !S.checks.start && doneCount() === 1 && !Object.keys(S.checks.done).length) S.checks.start = dayKey();
      // a friend's gift: the first lesson of someone who opened the app from an invite link (before the points, so a
      // level-up on lesson 1 reports the right count)
      if (DO.enabled && s.firstTime && S.giftPending && doneCount() === 1) {
        var gb = S.daysOff;
        S.daysOff = Math.min(DO.maxHeld, S.daysOff + DO.friendGift);
        s.giftGiven = S.daysOff - gb;
        S.giftPending = false; S.giftGot = true;
        track('friend_gift_given', { held: S.daysOff, lesson_id: l.id });
        track('day_off_earned', { source: 'friend_gift', added: s.giftGiven, held: S.daysOff, at_cap: s.giftGiven < DO.friendGift });
      }
    }
    if (s.mode === 'practice') { s.enBefore = enOn() && !enFree() ? enNow() : null; s.enGain = enPracticeRefill(stepCount()); }
    // 0.88: the three questions of the calculator path. No lesson is marked done; lesson 1, whether the first open only
    // put it on the screen or it was left in the middle, starts tomorrow from its first question, with the person's sum
    if (s.mode === 'calc') {
      s.firstTime = !(S.cp && S.cp.done);
      if (S.cp) S.cp.done = true;
      S.inProgress = null;
      var cl = cpL1();
      if (cl) { cl.cpMine = false; cpPersonal(cl); }
    }
    if (s.mode === 'skip') {
      s.passed = (s.wrong || 0) <= s.allowed && s.firstTryRight >= s.need;
      s.skippedIds = [];
      if (s.passed) {
        unitLeft(s.unit).forEach(function (x) {
          var r0 = S.lessons[x.id] || { done: false, best: 0, plays: 0, fastest: null };
          r0.done = true; r0.skipped = true;
          S.lessons[x.id] = r0;
          s.skippedIds.push(x.id);
        });
        if (S.inProgress && s.skippedIds.indexOf(S.inProgress.lessonId) >= 0) S.inProgress = null;
        s.bonus = P.lessonDone * s.skippedIds.length;
        s.xp += s.bonus;
        // the path shows the unit filling in, then the lesson that opened (renderPath, mapAnim)
        var nx = currentLesson();
        justMap = { done: s.skippedIds.slice(), next: nx ? nx.id : null, fromLock: true };
      }
    }
    if (s.mode === 'repair') {
      s.passed = s.firstTryRight >= s.need;
      if (s.passed && S.lostStreak) {
        var lost = S.lostStreak.value, today = dayKey();
        // days learned after the break count too, whether they were today or ended yesterday (review, 21.10)
        var yday = dayKey(addDays(new Date(), -1));
        if (S.lastDay === today) S.streak = lost + S.streak;
        else { S.streak = lost + (S.lastDay === yday ? S.streak : 0); S.lastDay = yday; }
        S.bestStreak = Math.max(S.bestStreak, S.streak);
        S.lostStreak = null;
      }
    }
    // the streak bonus (0.11): on everything this lesson or practice earned, by the streak it keeps (today included)
    s.streakBonus = 0; s.streakTimes = 1; s.streakDays = 0;
    if (s.mode === 'lesson' || s.mode === 'practice') {
      s.streakDays = streakIfLearnToday();
      s.streakTimes = streakTimes(s.streakDays);
      if (s.streakTimes > 1) { s.streakBonus = Math.round(s.xp * (s.streakTimes - 1)); s.xp += s.streakBonus; }
    }
    xpFrom = S.xp; // 0.42: the points in the top bar count up to the new total on the next main screen
    s.levelGrant = awardXp(s.xp);
    s.perfect = perfect;
    s.levelUp = levelIndex(S.xp) > before.i;
    s.levelFrom = before.i;
    if (s.levelUp) {
      s.pctBefore = 0; toolsUnlocked(toolsCrossed(before.i, levelIndex(S.xp)), 'level_up'); skinsLevelUp(before.i, levelIndex(S.xp));
      track('level_up', levelUpProps(s.levelGrant, before.i));
    }
    s.goalHit = !goalBefore && todayXp() >= S.goalXp;
    s.streakUp = currentStreak() > streakBefore;
    save();
    // 0.41: the streak grew today, and the daily goal was reached (both once a day at most)
    if (s.streakUp) track('streak_extended', { streak: currentStreak(), best_streak: S.bestStreak, from_mode: s.mode, first_day: currentStreak() === 1, $set: { streak: currentStreak(), best_streak: S.bestStreak } });
    if (s.goalHit) track('daily_goal_reached', { goal_xp: S.goalXp, today_xp: todayXp(), from_mode: s.mode });
    var props = { mode: s.mode, duration_sec: Math.round(s.time / 1000), accuracy: acc, points: s.xp, max_combo: s.maxCombo,
      wrong_answers: session.wrong || 0, steps: stepCount(), today_xp: todayXp() };
    if (s.mode !== 'repair' && sbTiers().length) { props.streak_times = s.streakTimes; props.streak_bonus = s.streakBonus; }
    if (s.mode === 'lesson') {
      props.lesson_id = l.id; props.unit_id = l.unit.id; props.perfect = perfect;
      props.speed_bonus = !!s.speedBonus; props.first_time = s.firstTime;
      if (l.cpMine) props.calc_sum = true; // 0.88: lesson 1 with the person's own grant, the day after the calculator path
      if (s.energy) { props.energy_free = s.energy.free; props.energy_left = s.energy.free ? null : s.energy.left; }
      var ntl = nextTool();
      if (toolList().length) { props.next_tool = ntl ? ntl.id : null; props.to_next_band = ntl ? pointsBand(toolPointsTo(ntl)) : null; }
      if (skinList().length) { var nsl = nextSkin(); props.next_skin = nsl ? nsl.id : null; }
      if (SESS) SESS.done++;
      props.lesson_order = LESSONS.indexOf(l) + 1; props.lessons_done_after = doneCount(); props.plays = (S.lessons[l.id] || {}).plays || 1;
      props.lessons_today = lessonsToday(); props.lessons_in_session = SESS ? SESS.done : null;
      props.$set = personNow();
      if (S.quiet) props.quiet_tap = !!S.quiet.tap; // 0.79: this person had the quiet message planned, and whether they tapped it
      if (s.firstTime && doneCount() === 1) props.$set_once = { first_lesson_done_day: dayKey(), first_lesson_done_id: l.id, first_lesson_done_day_n: daysBetween(S.firstDay, dayKey()) };
      track('lesson_completed', props);
      if (s.firstTime && doneCount() === 1) firstValue(l, s);
      // 0.50: this lesson used the last bar, so the next new lesson is blocked until a bar comes back
      if (s.energy && !s.energy.free && s.energy.left === 0) track('energy_depleted', { lesson_id: l.id, lessons_today: props.lessons_today, lessons_done: doneCount(),
        next_in_min: Math.ceil(enNextMs() / 60000), has_next_lesson: !!currentLesson() });
    } else if (s.mode === 'repair') {
      props.passed = s.passed;
      track('repair_completed', props);
    } else if (s.mode === 'skip') {
      props.unit_id = s.unit.id; props.unit_n = s.unit.n; props.from = s.from; props.passed = s.passed; props.correct = s.firstTryRight;
      props.questions = stepCount(); props.answered = s.firstTry; props.need = s.need; props.ended_early = !!s.endedEarly;
      props.lessons_skipped = (s.skippedIds || []).length; props.lessons_done_after = doneCount();
      props.question_ids = s.steps.slice(0, s.firstTry).map(function (x) { return x.q.id; }).join(',');
      if (s.passed) props.$set = personNow();
      track(s.passed ? 'skip_test_passed' : 'skip_test_failed', props);
    } else if (s.mode === 'calc') {
      // bands only: the sums themselves never leave the device
      props.place = s.from || null; props.questions = s.lesson.vQuestions.length; props.right = s.firstTryRight; props.first_time = !!s.firstTime;
      props.soft_misses = s.steps.filter(function (x) { return x.kind === 'q' && x.soft; }).length;
      props.cards_seen = s.steps.filter(function (x) { return x.kind === 'screen'; }).length;
      props.grant_band = S.cp ? calcBand(S.cp.g) : null; props.streak_after = currentStreak();
      props.$set = { calc_path_done_day: dayKey() };
      track('calc_path_completed', props);
    } else {
      if (enPracticeOn()) { props.energy_gain = s.enGain || 0; props.energy_left = enFree() ? null : enNow(); }
      track('practice_completed', props);
    }
    nativeReminderPlan();
    quietEnd('finished'); // 0.79: the quiet message spoke of a lesson that is finished now
    socQuiet(true); // 0.31: the group boards and refer-a-friend see the new points (the first lesson registers)
    if (s.mode === 'calc') { cpEnd(s); return; } // 0.88: the hour for tomorrow, then "נתראה מחר"
    var lost = s.mode === 'skip' && !s.passed;
    // 0.50: after the first lesson the personal step comes first (the lesson is already saved and counted); the points
    // screen follows it (paEnd)
    if (paDue(s)) { paStart(s); setView('done'); return; }
    if (tmSoloStart(s)) { setView('done'); return; } // 0.76
    if (reaskStart(s)) { setView('done'); return; } // 0.79: the hour for tomorrow, once more, with the streak alive
    doneReveal(s, lost, true);
    rateAsk(s);
  }

  // ---------- The App Store's own "rate this app" question (iPhone app only, config.reviewAsk) ----------
  // Apple allows only its own window for this (guideline 5.6.1: "we will disallow custom review prompts"). iOS decides
  // whether it really shows: at most 3 times in 365 days, never to someone who already rated this version or turned
  // these questions off, and it never tells the app. So review_asked counts requests, not windows seen.
  // Since 0.27: after lessons 3 and 12. 0.69.2 (Jonathan, 22.12: "עוד פופ-אפ של לדרג אותנו באפסטור, למי שכבר בתוך
  // האפליקציה"): also when someone who came back on another day finishes a lesson or a practice.
  var RV = CFG.reviewAsk || {};
  function rateOn() { return !!(RV.enabled && IS_NATIVE && NATIVE.platform === 'ios'); }
  function rateLog() {
    if (S.revAsks) return S.revAsks;
    // before 0.69.2 the asks were not written down: work them out from the day the 3rd and the 12th lesson were finished
    // (a lesson with no day is from before 0.53, or from a skip test: counted first)
    var ids = LESSONS.filter(function (l) { return isDone(l.id); }).map(function (l) { return l.id; });
    var days = ids.map(function (id) { return S.lessons[id].day; }).filter(isDayKey).sort(), undated = ids.length - days.length;
    return [3, 12].filter(function (n) { return ids.length >= n; }).map(function (n) { return days[n - 1 - undated] || S.firstDay; });
  }
  function rateRoom() {
    var today = dayKey(), log = rateLog(), last = log[log.length - 1];
    return log.filter(function (d) { return daysBetween(d, today) < 365; }).length < (RV.maxPerYear || 3) &&
      !(last && daysBetween(last, today) < (RV.gapDays || 7));
  }
  function rateWhy(s) {
    if (!rateOn() || (s.mode !== 'lesson' && s.mode !== 'practice')) return null;
    var n = doneCount(), milestone = s.mode === 'lesson' && s.firstTime && (n === 3 || n === 12);
    // on the lesson that is just being finished the log must not count this very ask
    if (milestone && !S.revAsks) { S.revAsks = n === 12 ? rateLog().slice(0, 1) : []; save(); }
    if (!rateRoom() || widgetAskedToday()) return null; // 0.82: never two requests on the same day
    if (milestone) return 'lesson_' + n;
    if (!RV.onReturn || S.firstDay === dayKey() || n < (RV.minLessons || 2)) return null;
    // the feedback invitation (0.54) goes first: never two requests on the same day
    if (fbInviteDue() || (S.fbInv && S.fbInv.last === dayKey())) return null;
    return 'return';
  }
  function rateAsked(why) {
    S.revAsks = rateLog().concat(dayKey()).slice(-10); save();
    track('review_asked', { lessons_done: doneCount(), why: why, n: S.revAsks.length, day_n: daysBetween(S.firstDay, dayKey()) });
  }
  function rateAsk(s) {
    var why = rateWhy(s);
    if (!why) return;
    setTimeout(function tick() {
      if (view !== 'done' || session !== s) return; // moved on: the next finished lesson is another chance
      // not over another sheet (a new level) and not under a finger
      if (sheetOpen || document.visibilityState === 'hidden' || Date.now() - lastTouchAt < 2000) { setTimeout(tick, 600); return; }
      rateAsked(why);
      nativeCall('review.request').catch(function () { /* ignore */ });
    }, 2600);
  }
  // Apple's own link for people who choose to rate by themselves (the row in the profile): the review page in the App Store
  function rateUrl() { return 'https://apps.apple.com/app/id' + RV.appStoreId + '?action=write-review'; }
  function rateRow() { return !!(rateOn() && RV.profileRow && /^\d+$/.test(RV.appStoreId || '')); }
  // the points screen with its sounds and confetti. enter = coming from the lesson (false = from the personal step,
  // which already sits in the 'done' view)
  function doneReveal(s, lost, enter) {
    if (!lost) sfx.done();
    if (enter) setView('done'); else { viewIn = true; render(); window.scrollTo(0, 0); }
    if (!lost) confetti(s.perfect || s.levelUp || s.mode === 'skip');
    countUp();
    if (s.streakUp) setTimeout(sfx.streak, 900);
    // 0.76: nothing slides over "נתראה מחר"; a new level reached in lesson 1 waits for home (tmGo)
    if (s.levelUp && !seeYouOn(s) && s.mode !== 'calc') setTimeout(function () { if (view === 'done' && !sheetOpen) levelUpSheet(s.levelGrant, s.levelFrom); }, 1500);
  }

  // ---------- 0.50: the personal step at the end of lesson 1 (config.practicalAction) ----------
  // The analysis of 2.12 (Jonathan: "כן, תתחיל"): people finish lesson 1, get points, and have no reason to come back.
  // So right after the first lesson, before the points, one question about the person's own money (how much goes a day
  // on the small things), the answer as a month and a year, and one goal for tomorrow. From the next day a card at the
  // top of home asks how it went (points for checking, whatever the answer), and the iPhone app's evening reminder on
  // that day names the goal. The amount stays on the device: no event carries it (only that it was answered, and which
  // goal was picked). Events: practical_action_shown / _answered / _completed / _skipped, practical_goal_shown /
  // _checked / _again / _ended.
  var PA = CFG.practicalAction || { enabled: false };
  function paOn() { return !!(PA.enabled && okWord(PA.id) && Array.isArray(PA.amounts) && PA.amounts.length && Array.isArray(PA.goals) && PA.goals.length); }
  function paGoal(id) { return id === 'cap' ? (PRC ? CAP : null) : (PA.goals || []).concat(paZeroOn() ? PA.zeroGoals : []).filter(function (g) { return g && g.id === id && g.label; })[0] || null; }
  // 0.62: "0 ₪" for people who don't buy small things at all (a user who saves, 15.12), with goals of its own
  function paZeroOn() { return !!(PA.zero && Array.isArray(PA.zeroGoals) && PA.zeroGoals.length); }
  function paGoalsFor(a) {
    if (a === 0 && paZeroOn()) return PA.zeroGoals;
    var cap = paCap(CAP, a);
    return cap === null ? PA.goals : [CAP].concat(PA.goals.filter(function (g) { return paCap(g, a) !== cap; })); // half of 10 ₪ is the same "up to 5"
  }
  // Jonathan 3.12: not 30 days and not 22. The שק"ם is closed on Friday and Saturday and people are not on base every
  // day, so a week counts 4 days (Sunday to Wednesday), the same number as the release calculator. A year is 52 weeks.
  function paWeekDays() { return +PA.daysPerWeek > 0 ? +PA.daysPerWeek : 4; }
  function paMonth(a) { return Math.round(a * paWeekDays() * 52 / 12 / 10) * 10; }
  function paYear(a) { var y = a * paWeekDays() * 52; return y >= 2000 ? Math.round(y / 100) * 100 : Math.round(y / 10) * 10; }
  function shekels(n) { return ltr(fmt(n) + ' ₪'); }
  // what a goal leaves in the pocket on its day (0 = nothing to count: the "just count" goal, or no amount known)
  function paSaved(g, amount) {
    if (g && g.id === 'cap') { var c = paCap(g, amount); return c === null ? 0 : amount - c; }
    return g && amount > 0 && g.share > 0 ? Math.round(amount * g.share) : 0;
  }
  // ---------- 0.74.1: the return card (config.practicalAction.returnCard; plan 3.1, page 4) ----------
  // One small ready goal for tomorrow instead of a list ("up to 15 ₪"), and on the next day a question about the amount
  // with four answers. "עוד לא קניתי היום" is not an answer: the question stays open. Someone who comes back later than
  // the next day is not asked to report backwards, only offered to try today. From the third day, once: what the goal
  // is worth in four weeks (an example that depends on keeping it, never money that was saved).
  // More events: practical_goal_not_yet, practical_goal_change, practical_goal_late, four_weeks_shown, four_weeks_tapped.
  // No event and no kept reminder text carries an amount.
  var PRC = (PA.returnCard && PA.returnCard.enabled) ? PA.returnCard : null;
  var CAP = { id: 'cap', label: 'להוציא פחות מהרגיל' };
  // the most a goal allows on its day; null = no amount to ask about (then the old two-button card asks)
  function paCap(g, a) {
    if (!PRC || !g || !(a > 0)) return null;
    if (g.id === 'cap') { var c = +(PRC.caps || {})[a]; return c > 0 && c < a ? c : null; }
    return g.share > 0 && g.share <= 1 ? Math.round(a * (1 - g.share)) : null;
  }
  // the goal in words, for the screen and the phone's own reminder only (it can hold the person's amount)
  function paLabel(g) { var c = g && g.id === 'cap' ? paCap(g, S.pa && S.pa.amount) : null; return c ? 'להוציא עד ' + c + ' ₪' : g ? g.label : ''; }
  function paTimes() { var n = paWeekDays(); return ({ 2: 'פעמיים', 3: 'שלוש פעמים', 4: 'ארבע פעמים', 5: 'חמש פעמים' }[n] || n + ' פעמים') + ' בשבוע'; }
  function paDue(s) {
    return paOn() && s.mode === 'lesson' && s.firstTime && doneCount() === Math.max(1, +PA.afterLessons || 1) && !(S.pa && S.pa.id === PA.id);
  }
  function paStart(s) {
    s.pa = { stage: 'ask', at: Date.now() };
    var old = document.querySelector('.toast'); if (old) old.remove(); // the last answer's "5 ברצף" must not sit over the question
    S.pa = { id: PA.id, day: dayKey(), amount: null, goal: null, goalDay: null, checked: null, n: 0 }; // shown once, whatever happens next
    save();
    track('practical_action_shown', { action_id: PA.id, lesson_id: s.lesson.id, lessons_done: doneCount() });
  }
  function paSec(s) { return s && s.pa && s.pa.at ? Math.round((Date.now() - s.pa.at) / 1000) : null; }
  function renderPa(s) {
    var top = function (skipText) {
      return '<div class="pa-top"><span class="eyebrow">' + esc(PA.eyebrow || 'ועכשיו אצלך') + '</span>' +
        '<button class="link" data-act="pa-skip">' + skipText + '</button></div>';
    };
    if (s.pa.stage === 'ask') {
      return '<div class="pa-wrap gutter">' + top('לדלג') +
        '<article class="explain-card flat has-pic pa-card">' + picHtml({ pic: PA.pic }) + '<h2>' + esc(PA.title) + '</h2>' +
        (PA.lead ? '<p class="lead-line">' + esc(PA.lead) + '</p>' : '') +
        '<div class="pa-amounts">' + PA.amounts.map(function (a) {
          return '<button class="tile-btn" data-act="pa-amount" data-v="' + (+a) + '">' + shekels(+a) + '</button>';
        }).join('') + (paZeroOn() ? '<button class="tile-btn pa-zero" data-act="pa-amount" data-v="0">' + shekels(0) + '<span>' + esc(PA.zero.button || '') + '</span></button>' : '') + '</div>' +
        (PA.privacy ? '<p class="fine center">' + ICON.lock + esc(PA.privacy) + '</p>' : '') + '</article></div>';
    }
    if (s.pa.stage === 'time') return renderTime(s); // 0.76
    if (s.pa.stage === 'remind') {
      var rg = s.paGoal ? paGoal(s.paGoal) : null;
      return '<div class="pa-wrap gutter"><div class="pa-top"><span class="eyebrow">' + esc(PA.eyebrow || 'ועכשיו אצלך') + '</span></div>' +
        '<article class="explain-card flat pa-card pa-remind"><div class="ask-ic">' + ICON.bell + '</div>' +
        (s.pa.preview ? '<h2>' + esc(RAT.title) + '</h2>' + remPreviewHtml(s.pa.preview) +
          '<p class="lead-line">' + (IS_NATIVE ? 'ועוד הודעה בבוקר, רק בימים שעוד לא עשית שיעור. ' : 'רק אם עוד לא עשית שיעור באותו יום. ') + esc(RAT.off) + '</p>'
        : (rg ? '<p class="pa-remind-goal">' + ICON.target + '<span>היעד שלך למחר: <b>' + esc(paLabel(rg)) + '</b></span></p>' : '') +
        '<h2>' + (rg ? esc(PA.remindTitle || 'להזכיר לך מחר לבדוק איך הלך?') : 'להזכיר לך מחר להמשיך?') + '</h2>' +
        '<p class="lead-line">' + (IS_NATIVE ? 'הודעה קצרה מחר ' + remEve().w + ', ועוד אחת בבוקר בימים שעוד לא עשית שיעור.' : 'הודעה קצרה מחר בערב, רק אם עוד לא עשית שיעור.') + '</p>') +
        (S.share || IS_NATIVE ? '' : '<p class="fine">התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.</p>') +
        '<button class="btn gold" data-act="pa-remind-on">' + ICON.bell + esc(PA.remindYes || 'כן, תזכירו לי') + '</button>' +
        '<button class="btn text" data-act="pa-remind-no">' + esc(PA.remindNo || 'לא צריך') + '</button>' +
        '</article></div>';
    }
    var a = s.pa.amount, m = paMonth(a), goals = paGoalsFor(a);
    if (a === 0 && paZeroOn()) {
      var Z = PA.zero, cmp = +Z.compare || 20;
      return '<div class="pa-wrap gutter">' + top('להמשיך בלי יעד') +
        '<div class="pa-result pa-saver"><span class="pa-eq">' + shekels(0) + ' ביום</span>' +
          '<span class="pa-trophy">' + ICON.trophy + '</span>' +
          '<b class="pa-big">' + esc(Z.title || 'הכסף נשאר אצלך') + '</b>' +
          '<span class="pa-year">מי שמוציא ' + shekels(cmp) + ' ביום מגיע לכ-' + shekels(paMonth(cmp)) + ' בחודש וכ-' + shekels(paYear(cmp)) + ' בשנה. אצלך הם נשארים.</span>' +
          '<span class="fine">לפי ' + paWeekDays() + ' ימים בשבוע</span></div>' +
        (Z.note ? '<p class="pa-note">' + esc(Z.note) + '</p>' : '') +
        '<h2 class="pa-goal-title">' + ICON.target + esc(Z.goalTitle || PA.goalTitle || 'מה היעד שלך למחר?') + '</h2>' +
        '<div class="pa-goals">' + goals.map(function (g) {
          return '<button class="pa-goal" data-act="pa-goal" data-v="' + esc(g.id) + '"><span><b>' + esc(g.label) + '</b><span>' + esc(g.note || '') + '</span></span>' + ICON.chevron + '</button>';
        }).join('') + '</div></div>';
    }
    var cap = paCap(CAP, a), wk = a * paWeekDays();
    if (cap !== null && !s.pa.more) {
      return '<div class="pa-wrap gutter pa-one"><div class="pa-top"><span class="eyebrow">' + esc(PA.eyebrow || 'ועכשיו אצלך') + '</span></div>' +
        '<div class="pa-result"><b class="pa-big"><bdi dir="ltr"><span data-pa-count="' + wk + '">' + fmt(wk) + '</span> ₪</bdi> בשבוע</b>' +
          '<span class="pa-how">לפי מה שסימנת, ' + shekels(a) + ' בכל פעם, ' + paTimes() + '.</span>' +
          '<span class="fine">כ-' + shekels(m) + ' בחודש</span></div>' +
        '<h2 class="pa-ask">מחר ננסה להוציא עד ' + shekels(cap) + '?</h2>' +
        '<p class="pa-note">רק ' + shekels(a - cap) + ' פחות מהרגיל. לא לוותר על הכול.</p>' +
        '<button class="btn gold" data-act="pa-goal" data-v="cap">זה היעד שלי למחר</button>' +
        '<div class="pa-links"><button class="link" data-act="pa-more">לשנות יעד</button><button class="link" data-act="pa-skip">לדלג</button></div></div>';
    }
    return '<div class="pa-wrap gutter">' + top('להמשיך בלי יעד') +
      '<div class="pa-result"><span class="pa-eq">' + shekels(a) + ' ביום</span>' +
        '<b class="pa-big">כ-<bdi dir="ltr"><span data-pa-count="' + m + '">' + fmt(m) + '</span> ₪</bdi> בחודש</b>' +
        '<span class="pa-year">וכ-' + shekels(paYear(a)) + ' בשנה</span>' +
        '<span class="fine">לפי ' + paWeekDays() + ' ימים בשבוע</span></div>' +
      (PA.resultNote ? '<p class="pa-note">' + esc(PA.resultNote) + '</p>' : '') +
      '<h2 class="pa-goal-title">' + ICON.target + esc(PA.goalTitle || 'מה היעד שלך למחר?') + '</h2>' +
      '<div class="pa-goals">' + goals.map(function (g) {
        var keep = paSaved(g, a), sub = keep >= a ? shekels(keep) + ' נשארים אצלך' : keep > 0 ? 'עד ' + shekels(a - keep) + ' ביום' : esc(g.note || 'בלי לשנות כלום, רק לשים לב');
        if (g.id === 'cap') sub = shekels(keep) + ' פחות מהרגיל';
        return '<button class="pa-goal" data-act="pa-goal" data-v="' + esc(g.id) + '"><span><b>' + esc(paLabel(g)) + '</b><span>' + sub + '</span></span>' + ICON.chevron + '</button>';
      }).join('') + '</div></div>';
  }
  function paAmount(v) {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'ask' || (PA.amounts.map(Number).indexOf(v) < 0 && !(v === 0 && paZeroOn()))) return;
    s.pa.amount = v; s.pa.stage = 'goal';
    if (S.pa) { S.pa.amount = v; save(); }
    // never the amount; 0.62: only whether it was the "0 ₪" button (says no more than the goal ids that follow it)
    track('practical_action_answered', { action_id: PA.id, sec: paSec(s), zero: v === 0 });
    sfx.tap();
    viewIn = true; render(); window.scrollTo(0, 0);
    valueMoment('lesson1_step', { zero: v === 0, lesson_id: s.lesson ? s.lesson.id : null }); // 0.69.1: the ₪ a month is on the screen now
    paCountUp();
  }
  // "לשנות יעד": the other goals, on the same step
  function paMore() {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'goal' || s.pa.more) return;
    s.pa.more = true;
    track('practical_goal_change', { action_id: PA.id, sec: paSec(s) });
    viewIn = true; render(); window.scrollTo(0, 0);
  }
  function paCountUp() {
    var el = root.querySelector('[data-pa-count]');
    if (!el || reducedMotion()) return;
    var to = +el.getAttribute('data-pa-count'), t0 = performance.now(), dur = 900, lastTick = 0;
    el.textContent = '0';
    (function frame(t) {
      if (!el.isConnected) return;
      var p = Math.min(1, (t - t0) / dur);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1 && t - lastTick > 85) { sfx.coin(); lastTick = t; }
      if (p < 1) requestAnimationFrame(frame);
    })(t0);
  }
  function paPick(id) {
    var s = session, g = paGoal(id);
    if (!s || !s.pa || s.pa.stage !== 'goal' || !g || !S.pa || paGoalsFor(s.pa.amount).indexOf(g) < 0) return;
    S.pa.goal = g.id; S.pa.goalDay = dayKey(); S.pa.checked = null; S.pa.n = 1;
    save();
    track('practical_action_completed', { action_id: PA.id, goal: g.id, sec: paSec(s), $set: { practical_goal: g.id } });
    nativeReminderPlan(); // tomorrow evening's reminder on the iPhone names the goal
    s.paGoal = g.id;
    // 0.76: in the iPhone app the reminder ask is the hour for tomorrow ("מתי נבדוק מחר איך הלך?")
    if (tmTimeStart(s)) return;
    // 0.56 (the leak-fix plan of 6.12): the one reminder ask of lesson 1 comes here, tied to the goal, in the same step
    if (paRemindDue()) { paRemindStart(s, g); return; }
    paEnd();
  }
  // 0.56: ask here only when the reminder is off and can be turned on from this screen (the done screen's own ask, with
  // its other states, such as "open in the browser" inside Instagram, stays as it was)
  function paRemindDue() { return !!PA.remindAsk && doneAskState() === 'off'; }
  function paRemindStart(s, g, quiet) {
    s.pa.stage = 'remind';
    openAsked = true; // no second popup over home in this open
    try { localStorage.setItem(DONE_ASK_KEY, dayKey()); } catch (e) { /* ignore */ } // and no second ask on leaving the done screen
    s.pa.preview = remAskGroup() === 'preview' ? remPreviewItem() : null; // 0.60: the B side shows tomorrow's reminder
    track('push_popup_shown', { state: 'off', placement: 'pa_goal', n: askCount('notif'), lessons_done: doneCount(), goal_set: !!g, goal: g ? g.id : null,
      preview_kind: s.pa.preview ? s.pa.preview.kind : null });
    if (!quiet) { viewIn = true; render(); window.scrollTo(0, 0); }
  }
  function paRemindOn(btn) {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'remind') return;
    if (btn) btn.disabled = true;
    enableReminder('pa_goal', true, function () { if (session === s && s.pa) paEnd(); });
  }
  function paRemindNo() {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'remind') return;
    // like "לא עכשיו" on the done screen's ask: the home reminder card waits a week (turning the reminder on clears it)
    S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() }; save();
    track('push_declined', { count: S.reminderNo.count, from: 'pa_goal', state: 'off' });
    askResult('not_now', 'pa_goal', { state: 'off' });
    paEnd();
  }
  function paSkip() {
    var s = session;
    if (!s || !s.pa) return;
    track('practical_action_skipped', { action_id: PA.id, stage: s.pa.stage, sec: paSec(s) });
    // 0.76: whoever skipped the goal still leaves with a turn for tomorrow: the hour ("מתי ממשיכים מחר?"), or on the web
    // the yes or no question (before, the web asked only on leaving the done screen, and that ask is gone from lesson 1)
    if (TM.timePick && (s.pa.stage === 'ask' || s.pa.stage === 'goal')) {
      if (tmTimeStart(s)) return;
      if (!IS_NATIVE && paRemindDue()) { paRemindStart(s, null); return; }
    }
    paEnd();
  }
  function paEnd() { var s = session; s.pa = null; doneReveal(s, false, false); }
  // the done screen right after the step: the goal, so the day ends with something to do tomorrow
  function paDoneCard(s) {
    var g = s.paGoal && paGoal(s.paGoal);
    if (!g) return '';
    return '<div class="card tight pa-done"><span class="rc-ic">' + ICON.target + '</span><span class="fdg-txt"><b>היעד שלך למחר: ' + esc(paLabel(g)) + '</b>' +
      '<span>מחר בודקים כאן איך הלך.</span></span></div>';
  }
  // a goal that waits for its answer: from the day after it was set, for config.practicalAction.expireDays days
  function paGoalDue() {
    var p = S.pa;
    if (!paOn() || !p || p.id !== PA.id || !p.goal || p.checked || !isDayKey(p.goalDay)) return null;
    var g = paGoal(p.goal), d = daysBetween(p.goalDay, dayKey());
    if (!g || d < 1 || d > Math.max(1, +PA.expireDays || 7)) return null;
    return { goal: g, days: d };
  }
  var paCardDay = null, paLater = null, paCardT = null; // paLater: "not yet" today, so the question waits folded until the next open
  function paCheckCard() {
    var st = paGoalDue();
    if (!st) return paWeeksCard();
    var today = st.days === 1, cap = paCap(st.goal, S.pa.amount), late = !!PRC && !today, count = !(st.goal.share > 0) && cap === null;
    if (paCardDay !== dayKey()) {
      paCardDay = dayKey();
      // 0.76: sent a moment later, so an open that goes straight on to the day-after screen counts as that screen (landOpen)
      var shownP = { action_id: PA.id, goal: st.goal.id, days_since: st.days, n: S.pa.n, card: late ? 'late' : cap !== null ? 'amount' : 'yes_no' };
      clearTimeout(paCardT);
      paCardT = setTimeout(function () { paCardT = null; track('practical_goal_shown', shownP); }, 0);
    }
    var head = function (title, sub) {
      return '<div class="card pa-check"><div class="rc-head"><span class="rc-ic">' + ICON.target + '</span><div><b>' + title + '</b><span>' + sub + '</span></div></div>';
    };
    var pts = (+PA.checkPoints || 0), any = 'כל תשובה שווה ' + pts + ' נקודות.';
    // later than the next day: nothing to report backwards, only an offer for today
    if (late) {
      return head(cap > 0 ? 'היום ננסה להוציא עד ' + shekels(cap) + '?' : 'היעד להיום: ' + esc(paLabel(st.goal)) + '?', 'מה שעבר עבר. מתחילים מהיום.') +
        '<div class="row"><button class="btn gold" data-act="pa-late" data-v="1">כן, זה היעד להיום</button>' +
        '<button class="btn ghost" data-act="pa-late" data-v="0">לא היום</button></div></div>';
    }
    if (PRC && paLater === dayKey()) {
      return '<button class="card pa-mini" data-act="pa-open"><span class="rc-ic">' + ICON.target + '</span><span class="fdg-txt"><b>היעד להיום: ' +
        (cap > 0 ? 'עד ' + shekels(cap) : esc(paLabel(st.goal))) + '</b><span>לסמן איך הלך</span></span>' + ICON.chevron + '</button>';
    }
    if (cap !== null) {
      var opt = function (v, t) { return '<button class="btn ghost pa-opt" data-act="pa-answer" data-v="' + v + '">' + t + '</button>'; };
      return head(cap > 0 ? 'היעד היה ' + shekels(cap) + '. כמה יצא היום?' : 'היעד היה יום בלי לקנות. כמה יצא היום?', any) +
        '<div class="pa-opts">' + opt('none', 'היום נגמר בלי קנייה') + (cap > 0 ? opt('under', 'עד ' + shekels(cap)) + opt('over', 'יותר מ-' + shekels(cap)) : opt('over', 'קניתי משהו')) +
        opt('not_yet', 'עוד לא קניתי היום') + '</div>' +
        (paNext() ? '<button class="btn text pa-go" data-act="pa-lesson">לשיעור הבא, אפשר להשלים אחר כך</button>' : '') + '</div>';
    }
    return head((today ? 'היעד של היום: ' : 'היעד שקבעת: ') + esc(paLabel(st.goal)), (today ? 'איך הולך? ' : 'איך הלך? ') + 'מסמנים כאן. ' + any) +
      '<div class="row"><button class="btn gold" data-act="pa-check" data-v="1">' + (count ? 'ספרתי' : 'עמדתי בזה') + '</button>' +
      '<button class="btn ghost" data-act="pa-check" data-v="0">לא הפעם</button></div></div>';
  }
  function paNext() { var l = currentLesson(); return l && shown(l) ? l : null; }
  function paGoLesson(from) { var l = paNext(); if (l) previewSheet(l.id, from); }
  // four weeks, not "a month" (a month is a bit more): from the third day, one day only, when no goal waits for an answer
  function paWeeksDue() {
    var p = S.pa, g = PRC && p && p.id === PA.id && p.goal ? paGoal(p.goal) : null, keep = g ? paSaved(g, p.amount) : 0;
    if (!paOn() || !keep || !isDayKey(p.day) || paGoalDue()) return 0;
    var d = daysBetween(p.day, dayKey());
    return (p.wk ? !p.wk.x && p.wk.day === dayKey() : d >= (+PRC.weekFrom || 2) && d <= (+PRC.weekTo || 7)) ? keep : 0;
  }
  function paWeeksCard() {
    var p = S.pa, keep = paWeeksDue();
    if (!keep) return '';
    if (!p.wk) { p.wk = { day: dayKey(), x: false }; save(); track('four_weeks_shown', { action_id: PA.id, goal: p.goal, day_n: daysBetween(p.day, dayKey()) }); }
    return '<div class="card pa-weeks"><span class="eyebrow">לפי היעד שבחרת</span><b class="pa-wq">מה קורה בארבעה שבועות?</b>' +
      '<b class="pa-big">' + shekels(keep * paWeekDays() * 4) + ' פחות</b>' +
      '<span class="pa-how">' + shekels(keep) + ' פחות בכל קנייה, ' + paTimes() + '. אם עומדים ביעד ארבעה שבועות, זה ההפרש.</span>' +
      '<button class="btn gold" data-act="pa-weeks">' + (paNext() ? 'לשיעור הבא' : 'הבנתי') + '</button></div>';
  }
  function paWeeksTap() {
    if (S.pa && S.pa.wk) { S.pa.wk.x = true; save(); }
    track('four_weeks_tapped', { action_id: PA.id });
    render(); paGoLesson('four_weeks');
  }
  function paAnswer(v) {
    var st = paGoalDue(), cap = st ? paCap(st.goal, S.pa.amount) : null;
    if (cap === null || st.days !== 1) return;
    if (v === 'not_yet') {
      paLater = dayKey();
      track('practical_goal_not_yet', { action_id: PA.id, goal: st.goal.id, n: S.pa.n });
      render();
      toast(ICON.check + '<b>סגור.</b> אפשר לסמן כאן אחר כך', 'info', 2400);
      return;
    }
    if (v === 'none' || v === 'under' && cap > 0) paCheck(true, v); else if (v === 'over') paCheck(false, v);
  }
  // the offer for today: the goal moves so that today is the day it is checked on, folded because the day only starts
  function paLateAnswer(yes) {
    var st = paGoalDue(), p = S.pa;
    if (!st || st.days < 2) return;
    track('practical_goal_late', { action_id: PA.id, goal: st.goal.id, yes: yes, days_since: st.days, n: p.n });
    if (yes) { p.goalDay = dayKey(addDays(new Date(), -1)); p.n = (p.n || 1) + 1; paLater = dayKey(); }
    else p.goal = null;
    save();
    nativeReminderPlan();
    render();
    if (yes) toast(ICON.check + '<b>סגור.</b> אפשר לסמן כאן איך הלך', 'info', 2400);
  }
  // the bookkeeping of an answer about the goal. 0.76: apart from what the home card shows after it, because the
  // day-after screen (landAnswer) takes the same answer and draws its own result. place = 'home' | 'land'.
  function paCheckSave(ok, answer, place) {
    var st = paGoalDue(), p = S.pa;
    if (!st) return null;
    var before = levelIndex(S.xp), pts = Math.max(0, Math.floor(+PA.checkPoints || 0)), streakBefore = currentStreak();
    var cap = paCap(st.goal, p.amount), keep = answer === 'none' ? p.amount : paSaved(st.goal, p.amount);
    p.checked = { day: dayKey(), ok: ok };
    paLater = null;
    mmAdd(ok ? keep : 0, ok); // 0.67: the day counts in the money metric
    var grant = pts ? awardXp(pts) : null;
    save();
    track('practical_goal_checked', { action_id: PA.id, goal: st.goal.id, ok: ok, answer: answer || null, days_since: st.days, n: p.n, points: pts, place: place || 'home', $set: { practical_goal_checks: p.n } });
    var up = currentStreak() > streakBefore;
    // 0.76: the points of the answer keep the streak like any other points, and now the event says so (it was sent only after a lesson or a practice)
    if (up) track('streak_extended', { streak: currentStreak(), best_streak: S.bestStreak, from_mode: 'goal_check', first_day: currentStreak() === 1, $set: { streak: currentStreak(), best_streak: S.bestStreak } });
    nativeReminderPlan();
    var leveled = !!pts && levelIndex(S.xp) > before;
    if (leveled) {
      toolsUnlocked(toolsCrossed(before, levelIndex(S.xp)), 'level_up'); skinsLevelUp(before, levelIndex(S.xp)); save();
      track('level_up', levelUpProps(grant, before));
    }
    var line = !ok ? (answer && cap > 0 ? 'היום יצא יותר מ-' + shekels(cap) + '. מחר יום חדש, ואפשר לנסות שוב.' : 'יום אחד לא קובע. מה שקובע זה ששמת לב לאן הכסף הולך.')
      : answer === 'under' ? 'עמדת ביעד. לפחות ' + shekels(keep) + ' פחות מיום רגיל.'
      : keep > 0 ? shekels(keep) + ' נשארו אצלך היום. בקצב הזה זה כ-' + shekels(paMonth(keep)) + ' בחודש.'
      : st.goal.share > 0 ? 'יעד אחד קטן, ועמדת בו.' : 'עכשיו יש לך מספר אמיתי, לא ניחוש.';
    return { goal: st.goal, ok: ok, answer: answer || null, pts: pts, grant: grant, before: before, leveled: leveled, line: line,
      more: p.n < Math.max(1, +PA.maxGoals || 7), streakUp: up };
  }
  function paCheck(ok, answer) {
    var r = paCheckSave(ok, answer, 'home');
    if (!r) return;
    render();
    if (r.leveled) { levelUpSheet(r.grant, r.before); return; }
    if (ok) { sfx.done(); confetti(); }
    openSheet('<div class="ask-ic">' + (ok ? ICON.trophy : ICON.target) + '</div><h3>' + (ok ? 'כל הכבוד!' : answer ? 'נרשם' : 'קורה') + '</h3>' +
      '<p class="lead">' + r.line + '</p>' +
      (r.pts ? '<p class="nudge">' + ICON.coin + '<span>' + plus(r.pts) + ' נקודות על הבדיקה</span></p>' : '') +
      (r.more ? '<button class="btn gold" data-act="pa-again">' + (ok ? 'אותו יעד גם מחר' : 'לנסות שוב מחר') + '</button>' +
        '<button class="btn text" data-act="pa-finish">' + (PRC ? 'להמשיך בלי יעד' : 'סיימתי עם זה') + '</button>' : '<button class="btn" data-act="pa-finish">יופי</button>'));
  }
  function paAgain() {
    var p = S.pa;
    if (!p || !p.goal || !p.checked) return;
    p.goalDay = dayKey(); p.checked = null; p.n = (p.n || 1) + 1;
    save();
    track('practical_goal_again', { action_id: PA.id, goal: p.goal, n: p.n });
    nativeReminderPlan();
    closeSheet(); render();
    toast(ICON.check + '<b>סגור.</b> מחר בודקים שוב', 'info', 2200);
  }

  // ---------- 0.76: the turn for tomorrow (config.tomorrow) ----------
  // Fixes 1 to 4 of the work on next-day return. Until now lesson 1 ended on "השיעור הושלם!" with nothing waiting tomorrow.
  //  1. After the goal for tomorrow comes "מתי נבדוק מחר איך הלך?": three hours, one tap, and only then the phone's own
  //     permission question. Only in the iPhone app, where the phone itself shows the reminder and the hour can be kept;
  //     on the web the sender sends once an evening, so the yes or no question of 0.56 stays.
  //  2. Lesson 1's done screen is "נתראה מחר": the flame, day 1, a first target of three days (shown, never checked),
  //     the hour, and what waits tomorrow: the goal check, a number that opens only tomorrow, the next lesson.
  //  3. The reminder of someone who picked an hour goes out at that hour (nativeReminderItems). A tap on it, like the
  //     first open of the day after the goal, lands on one screen (view 'land'): the question about the goal, then the
  //     number that was locked, then one button to the next lesson.
  //  Also: the status question waits for the second lesson (statusAsk), and a new device opens on lesson 1 itself (boot).
  // The streak rule is not changed: any points on a day keep the streak (awardXp), so the answer about the goal already
  // makes it 2. Each line on these screens is worked out from the state at that moment, so none promises what has happened.
  // Amounts stay on the device: no event here carries one.
  function hhmm(min) { var h = Math.floor(min / 60) % 24, m = Math.round(min) % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function tmMin(a) { return Array.isArray(a) && a.length >= 2 ? (+a[0] || 0) * 60 + (+a[1] || 0) : null; }
  // the hours offered: "like today" (the hour the lesson ended, to the nearest ten minutes, leading) and the two fixed
  // hours that are not almost the same hour. At night "like today" is not offered, and the evening leads.
  function tmOptions(now) {
    var d = now || new Date(), t = Math.min(1430, Math.round((d.getHours() * 60 + d.getMinutes()) / 10) * 10);
    var N = Array.isArray(TM.night) && TM.night.length >= 4 ? TM.night : [23, 30, 6, 0], n0 = N[0] * 60 + N[1], n1 = N[2] * 60 + N[3];
    var night = n0 > n1 ? (t >= n0 || t < n1) : (t >= n0 && t < n1);
    var fixed = (TM.times || []).filter(function (o) { return o && okWord(o.id) && tmMin(o.at) != null && o.label; }).map(function (o) {
      var m = tmMin(o.at);
      return { id: o.id, min: m, early: 0, label: !night && o.earlier && m < t ? o.earlier : o.label, note: o.note || '' };
    });
    if (night || !TM.same || !TM.same.label) { if (fixed[0]) fixed[0].def = true; return fixed.slice(0, 3); }
    var apart = +TM.apart || 90;
    return [{ id: 'same', min: t, early: Math.max(0, Math.min(120, +TM.same.early || 0)), label: TM.same.label, note: TM.same.note || '', def: true }]
      .concat(fixed.filter(function (o) { return Math.abs(o.min - t) >= apart; }).slice(0, 2));
  }
  // 0.83 (Jonathan, 29.12: "למה אין אפשרות לבחור שעה ספציפית?"): under the hours offered, a small link opens an exact one
  // (config.tomorrow.other), with the phone's own time wheel. One tap on an offered hour stays what it was.
  // O = { min, open, cur }: the hour in the box, whether the box is open, cur = it is the hour in force now (the profile).
  // place: 'pick' = the screen after the lesson, 'change' = the profile's sheet.
  function tmOtherOn() { return !!(TM.other && TM.other.enabled && TM.other.label); }
  function tmOtherNew(min, cur) { var a = tmMin((TM.other || {}).at); return { min: min != null ? min : a != null ? a : 18 * 60, open: !!cur, cur: !!cur }; }
  function tmOtherGo(min) { return esc(TM.other.button || '{t}').replace('{t}', ltr(hhmm(min))); }
  function tmOtherHtml(O, place, label) { // label: 0.87, when the link that led here already said "שעה אחרת"
    if (!O || !tmOtherOn()) return '';
    if (!O.open) return '<div class="tm-other"><button class="link" data-act="tm-other" data-v="' + place + '">' + esc(label || TM.other.label) + '</button></div>';
    return '<div class="tm-other open' + (O.cur ? ' first' : '') + '"><label><b>' + esc(TM.other.title || TM.other.label) + '</b>' +
      // the hour is written by us, as on every screen (17:25): the phone's own field, laid over it unseen, may say 5:25 PM
      '<span class="tm-clock"><i>' + hhmm(O.min) + '</i>' + ICON.chevron + '<input type="time" required value="' + hhmm(O.min) + '" data-act="tm-time" data-v="' + place + '"></span></label>' +
      '<button class="btn" data-act="tm-other-go" data-v="' + place + '">' + tmOtherGo(O.min) + '</button></div>';
  }
  function tmOtherOf(place) { return place === 'change' ? tmSheetOther : session && session.pa && session.pa.stage === 'time' && !session.pa.busy ? session.pa.other : null; }
  function tmOtherOpen(place, el) {
    var O = tmOtherOf(place), box = el.closest('.tm-other');
    if (!O || O.open || !box) return;
    O.open = true;
    sfx.tap();
    track('time_other_opened', { place: place === 'change' ? 'profile' : 'time_pick', reask: place === 'pick' && !!session.pa.reask, sec: place === 'pick' ? tmSec(session) : null });
    // only the link changes, so the screen does not move under the finger
    box.outerHTML = tmOtherHtml(O, place);
    var now = document.querySelector((place === 'change' ? '#sheet' : '#app') + ' .tm-other.open');
    if (now) { try { now.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
  }
  // every turn of the wheel: the button says the hour. The wheel's "clear" leaves nothing to confirm
  function tmOtherTyped(el) {
    var O = tmOtherOf(el.getAttribute('data-v')), m = /^(\d\d):(\d\d)/.exec(el.value || ''), box = el.closest('.tm-other'), b = box && box.querySelector('[data-act="tm-other-go"]');
    if (!O || !b) return;
    b.disabled = !m;
    if (m) { O.min = Math.min(1439, +m[1] * 60 + +m[2]); b.innerHTML = tmOtherGo(O.min); }
    box.querySelector('.tm-clock i').textContent = m ? hhmm(O.min) : '--:--';
  }
  function tmOtherPick(place) {
    var O = tmOtherOf(place), o = O && O.open ? { id: 'custom', min: O.min, early: 0, def: false } : null;
    if (!o) return;
    if (place === 'change') tmChangeSet(o); else tmPickSet(o, -1);
  }
  // the minute of the day the picked reminder goes out at (the iPhone app only). null = the two daily windows, as before
  function remAtMin() {
    var r = S.remAt;
    if (!TM.timePick || !IS_NATIVE || !r || typeof r.min !== 'number') return null;
    return Math.max(0, Math.min(1439, Math.round(r.min - (+r.early || 0))));
  }
  // the second reminder of a day, "the streak ends at midnight": at config.tomorrow.saver.at, or a while after a late
  // first one. null = none that day
  function remSaverMin(main) {
    var V = TM.saver, at = V ? tmMin(V.at) : null;
    if (at == null) return null;
    var last = tmMin(V.last) != null ? tmMin(V.last) : 23 * 60, sv = Math.max(at, main + (+V.gap || 90));
    if (sv > last) sv = main + (+V.minGap || 45) <= last ? last : null;
    return sv;
  }
  // the hour as the person picked it, for the screens ("נתראה מחר ב-21:40", the profile)
  function remAtShown() { return remAtMin() != null ? hhmm(S.remAt.min) : null; }
  // the goal in a few words, for "היעד שלך למחר: ..." (on the screen only: it can hold the person's amount)
  function tmGoalShort(g) {
    var c = g ? paCap(g, S.pa && S.pa.amount) : null;
    return !g ? '' : g.id === 'cap' && c > 0 ? 'עד ' + shekels(c) : esc(g.label);
  }
  // what the goal leaves in the pocket on its day, when a four-weeks number can be made of it (0 = no number)
  function tmKeep() {
    var p = S.pa, g = PRC && paOn() && p && p.id === PA.id && p.goal ? paGoal(p.goal) : null;
    return g ? paSaved(g, p.amount) : 0;
  }
  function minsText(m) { return m === 1 ? 'דקה אחת' : m === 2 ? 'שתי דקות' : m + ' דקות'; }
  // the next lesson in a few words: "הפיקדון: כסף שמחכה לך. 3 דקות."
  function tmLessonLine(l) { return esc(l.title) + (/[.?!]$/.test(l.title) ? ' ' : '. ') + minsText(lessonMinutes(l)) + '.'; }
  // --- 1. the hour for tomorrow ---
  // 'pick' = the three hours (the iPhone app; also when the reminder is already on, since the pick sets its hour).
  // null = nothing to pick here: the web (its own question follows), a blocked permission, a reminder the person turned off
  function tmAskKind() {
    if (!TM.timePick || !IS_NATIVE || IN_FRAME || pushBusy) return null;
    var st = pushState();
    return st === 'on' || (st === 'off' && !notifRefused()) ? 'pick' : null;
  }
  function tmSec(s) { return s && s.pa && s.pa.timeAt ? Math.round((Date.now() - s.pa.timeAt) / 1000) : null; }
  // the first finished lesson came with no personal step (it was answered before, or it is switched off): the hour for
  // tomorrow, or on the web the yes or no question, still comes before "נתראה מחר". Called by finish(), before the screen changes.
  function tmSoloStart(s) {
    if (!TM.timePick || !seeYouOn(s)) return false;
    s.pa = { stage: 'solo', at: Date.now() };
    if (tmTimeStart(s, true)) return true;
    if (!IS_NATIVE && paRemindDue()) { paRemindStart(s, null, true); return true; }
    s.pa = null;
    return false;
  }
  function tmTimeStart(s, quiet) {
    if (tmAskKind() !== 'pick') return false;
    var opts = tmOptions(), g = s.paGoal ? paGoal(s.paGoal) : null, on = pushState() === 'on', one = tmOneOpt(s, on);
    if (!opts.length) return false;
    if (one) opts = [one];
    s.pa.stage = 'time'; s.pa.opts = opts; s.pa.one = !!one; s.pa.more = false; s.pa.other = tmOtherNew(); s.pa.timeAt = Date.now(); s.pa.busy = false;
    openAsked = true; // no second popup over home in this open
    try { localStorage.setItem(DONE_ASK_KEY, dayKey()); } catch (e) { /* ignore */ } // and no second ask on leaving a done screen today
    track('time_pick_shown', { goal_set: !!g, options: opts.map(function (o) { return o.id; }).join(','), hour_now: new Date().getHours(), reminders_on: on,
      lesson_id: s.lesson ? s.lesson.id : null, reask: !!s.pa.reask, ask: tmAskForm(s) }); // 0.79: reask = the second ask (every event carries the streak)
    if (!on && !s.pa.reask && s.mode !== 'calc' && tmMin(ONE.at) != null) abSeen('ask1'); // 0.90: the screen the one-offer test changes, both groups
    // the same funnel as every other reminder ask: push_popup_shown, then reminder_ask_result
    if (!on) track('push_popup_shown', { state: 'off', placement: s.pa.reask ? 'streak' : 'time_pick', n: askCount('notif'), lessons_done: doneCount(), goal_set: !!g, goal: g ? g.id : null });
    if (!quiet) { viewIn = true; render(); window.scrollTo(0, 0); }
    return true;
  }
  // --- 0.87: one ready offer (config.oneOfferTest; Jonathan, 30.12: "להכין עכשיו, להעלות אחרי 1.1") ---
  // Of 497 new people who saw the three hours, 178 left with no reminder and about 74 picked an hour and then refused the
  // phone's question. The 'one' group gets a single offer tied to the goal ("מחר ב-20:00 נבדוק אם עמדת ביעד"), with tomorrow's
  // message drawn on a phone and one button. "שעה אחרת" opens the three hours, as they were. While the phone asks, the screen
  // says what is left to do. The second ask (reask) and someone whose reminder is already on keep the three hours.
  var ONE = CFG.oneOfferTest || {};
  function tmOneOpt(s, on) {
    var m = tmMin(ONE.at);
    // 0.88: the calculator path keeps its own hour screen (three hours under the person's grant)
    if (on || s.pa.reask || s.mode === 'calc' || m == null || abArm('ask1') !== 'one') return null;
    return { id: 'eve', min: m, early: 0, label: '', note: '', def: true };
  }
  function tmAskForm(s) { return !s.pa.one ? 'three' : s.pa.more ? 'one_more' : 'one'; }
  // tomorrow's message at that hour, from the same function that plans it. The goal's line says "the number that was locked
  // yesterday", which nobody has seen yet at this point, so here it says the same thing from today's side
  function tmOneMessage(min) {
    try {
      var d = new Date(), at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, Math.floor(min / 60), min % 60, 0, 0).getTime();
      var r = reminderPersonal([{ id: 'preview', day: 1, slot: 0, at: at, pick: true, main: true }])[0];
      if (!r) return null;
      var g = r.kind === 'goal' && remGoalLocked() ? paGoal(S.pa.goal) : null;
      return { t: r.title, b: g ? 'אמרת ' + remGoalSay(g) + '. ' + (ONE.locked || 'עונים, ונפתח מספר חדש.') : r.body };
    } catch (e) { return null; }
  }
  function renderTimeOne(s, g) {
    var o = s.pa.opts[0], h = hhmm(o.min), nx = currentLesson(), msg = tmOneMessage(o.min);
    if (s.pa.asking) {
      return '<div class="pa-wrap gutter tm-time tm-one"><div class="tm-top" role="status"><h1>' + esc(ONE.askTitle || 'נשאר רק לאשר באייפון') + '</h1>' +
        '<p>' + esc(ONE.askLead || 'בלי האישור, ההודעה של מחר לא תגיע.') + '</p></div></div>';
    }
    var what = !g ? (nx ? 'ממשיכים לשיעור ' + (doneCount() + 1) : 'ממשיכים ללמוד') : g.share > 0 || g.id === 'cap' ? 'נבדוק אם עמדת ביעד' : 'נבדוק כמה יצא';
    return '<div class="pa-wrap gutter tm-time tm-one">' +
      '<div class="tm-top">' + (g ? '<span class="tm-goal">' + ICON.target + '<span>היעד שלך למחר: ' + tmGoalShort(g) + '</span></span>' : '') +
        '<h1>מחר ב-<em>' + ltr(h) + '</em><br>' + what + '</h1></div>' +
      '<div class="tm-phone" role="img" aria-label="' + esc('ההודעה של מחר ב-' + h + (msg ? ': ' + msg.t + '. ' + msg.b : '')) + '">' +
        '<div class="tm-screen"><i></i><span>מחר</span><b>' + h + '</b></div>' +
        (msg ? '<div class="tm-msg"><img src="icons/icon-192.png" alt="" width="40" height="40"><span><b>' + esc(msg.t) + '</b><span>' + esc(msg.b) + '</span></span></div>' : '') +
      '</div>' +
      '<button class="btn gold" data-act="tm-pick" data-i="0">' + ICON.bell + esc(ONE.yes || 'כן, להזכיר לי מחר') + '</button>' +
      '<p class="tm-note">' + esc(ONE.note || 'האייפון ישאל אם לאשר. אפשר לכבות בכל רגע.') + '</p>' +
      '<div class="pa-links"><button class="link" data-act="tm-more">' + esc(ONE.other || 'שעה אחרת') + '</button>' +
        '<button class="link" data-act="tm-skip">' + esc(ONE.no || 'בלי תזכורת') + '</button></div></div>';
  }
  // "שעה אחרת" under the one offer: the three hours, on the same step
  function tmMoreHours() {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'time' || !s.pa.one || s.pa.more || s.pa.busy) return;
    s.pa.more = true; s.pa.opts = tmOptions();
    sfx.tap();
    track('time_pick_more', { options: s.pa.opts.map(function (o) { return o.id; }).join(','), sec: tmSec(s) });
    viewIn = true; render(); window.scrollTo(0, 0);
  }
  function renderTime(s) {
    if (s.pa.one && !s.pa.more) return renderTimeOne(s, s.paGoal ? paGoal(s.paGoal) : null);
    var g = s.paGoal ? paGoal(s.paGoal) : null, on = pushState() === 'on';
    // 0.79: asked once more with the streak alive (reaskStart): the streak leads, and the words are config.tomorrow.reask's
    var R = s.pa.reask ? TM.reask || {} : null, n = currentStreak();
    // 0.88: after the calculator path the green line names what waits tomorrow, the person's own grant
    var cp = s.mode === 'calc' ? cpSums() : null, CT = cp ? CP.time : null;
    return '<div class="pa-wrap gutter tm-time">' +
      '<div class="tm-top">' + (R ? '<span class="tm-goal tm-fire">' + ICON.flame + '<span>' + (n === 2 ? 'יומיים ברצף' : n + ' ימים ברצף') + '</span></span>'
        : cp ? '<span class="tm-goal">' + ICON.target + '<span>' + esc(CT.chip).replace('{grant}', sumHtml(cp.g)) + '</span></span>'
        : g ? '<span class="tm-goal">' + ICON.target + '<span>היעד שלך למחר: ' + tmGoalShort(g) + '</span></span>' : '') +
        '<h1>' + (R ? esc(R.title || 'מתי להזכיר לך מחר?') : cp ? esc(CT.title) : g ? 'מתי נבדוק מחר איך הלך?' : 'מתי ממשיכים מחר?') + '</h1>' +
        '<p>' + (R ? esc(R.lead || 'בוחרים שעה, ומקבלים הודעה אחת ביום.') : cp ? esc(CT.lead) : g ? 'בוחרים שעה, ומקבלים הודעה אחת על היעד שלך.' : 'בוחרים שעה, ומקבלים הודעה אחת שמזכירה להמשיך.') + '</p></div>' +
      '<div class="tm-opts">' + s.pa.opts.map(function (o, i) {
        return '<button class="tm-opt' + (o.def ? ' first' : '') + '" data-act="tm-pick" data-i="' + i + '"><span><b>' + esc(o.label) + '</b>' +
          (o.note ? '<span>' + esc(o.note) + '</span>' : '') + '</span><i>' + hhmm(o.min) + '</i></button>';
      }).join('') + '</div>' + tmOtherHtml(s.pa.other, 'pick', s.pa.more && ONE.exact) +
      '<p class="tm-note">הודעה מגיעה רק אם עוד לא למדת באותו יום. אפשר לכבות בכל רגע.</p>' +
      '<div class="spacer"></div>' +
      '<button class="link tm-skip" data-act="tm-skip">' + (on ? 'להשאיר את התזכורת כמו שהיא' : s.pa.more ? esc(ONE.no || 'בלי תזכורת') : 'בלי תזכורת, אזכור לבד') + '</button></div>';
  }
  function tmPick(i) {
    var s = session, o = s && s.pa && s.pa.stage === 'time' && !s.pa.busy ? s.pa.opts[i] : null;
    if (o) tmPickSet(o, i);
  }
  // i = its button among the hours offered, -1 = the exact hour
  function tmPickSet(o, i) {
    var s = session;
    s.pa.busy = true;
    // kept first, so the plan made the moment the phone says yes is already at this hour
    S.remAt = { min: o.min, early: o.early, pick: o.id, day: dayKey() }; save();
    sfx.tap();
    track('time_pick_chosen', { option: o.id, hour: Math.floor(Math.max(0, o.min - o.early) / 60), is_default: !!o.def, goal_set: !!(s.paGoal && paGoal(s.paGoal)),
      sec: tmSec(s), reminders_on: pushState() === 'on', reask: !!s.pa.reask, ask: tmAskForm(s), $set: { reminder_pick: o.id } });
    if (pushState() === 'on') { nativeReminderPlan(); tmEnd(s); return; }
    [].forEach.call(root.querySelectorAll('.tm-opt'), function (b, j) { b.disabled = true; if (j === i) b.classList.add('picked'); }); // the phone's own question is up
    [].forEach.call(root.querySelectorAll('.tm-other input, .tm-other button'), function (b) { b.disabled = true; });
    // 0.87: the phone's question comes up over a screen that says what it is for (nothing to say when it was allowed before)
    if (s.pa.one && !s.pa.more && nativePerm !== 'granted') { s.pa.asking = true; render(); window.scrollTo(0, 0); }
    // 0.79: after the second ask the usual done screen follows, which does not name the hour, so 'time_reask' keeps the toast that does
    enableReminder(s.pa.reask ? 'time_reask' : 'time_pick', true, function () { if (session === s && s.pa) tmEnd(s); });
  }
  function tmSkip() {
    var s = session;
    if (!s || !s.pa || s.pa.stage !== 'time' || s.pa.busy) return;
    var on = pushState() === 'on', from = s.pa.reask ? 'time_reask' : 'time_pick';
    track('time_pick_skipped', { goal_set: !!(s.paGoal && paGoal(s.paGoal)), sec: tmSec(s), reminders_on: on, reask: !!s.pa.reask, ask: tmAskForm(s) });
    if (!on) {
      // like "לא צריך" at the goal: the home reminder card waits a week (turning the reminder on clears it)
      S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() }; save();
      track('push_declined', { count: S.reminderNo.count, from: from, state: 'off' });
      askResult('not_now', from, { state: 'off' });
    }
    tmEnd(s);
  }
  function tmEnd(s) { s.pa = null; doneReveal(s, false, false); }
  // ---------- 0.79: the fifth fix of the same research (Jonathan, 27.12: "לבנות עכשיו"), the iPhone app only ----------
  // 1. One quiet message for someone who started the first lesson and left it in the middle (config.tomorrow.quiet).
  //    Until now nothing could reach them the next day. The phone has
  //    a "quiet permission" that nobody is asked for: what arrives under it is only left in the notification list (no
  //    sound, no banner, nothing on the lock screen), with the phone's own "Keep" and "Turn Off" under it. The app takes
  //    it when the person starts the lesson by an act of their own (an answer, a step forward, a tap on the lesson),
  //    never when the app opened the first question by itself: seeing a question is not yet a wish to learn. Then ONE
  //    message is planned for the next day, at the hour the person was on the phone. There is never a second one.
  //    It is dropped when the lesson is finished, when a reminder is turned on (the reminder's own lines take over), and
  //    when the person says "לא צריך" to the reminder offer. The phone's real question still comes with the hour pick at
  //    the end of the lesson, as if nothing had happened (the build workflow checks that in a simulator: QuietTests).
  //    Only in an app build that knows 'notifications.quiet' (DribitNative.can): older builds are never asked for it.
  // 2. The hour for tomorrow is asked once more of someone whose reminder is off, at the end of the first lesson they
  //    finish with a streak of config.tomorrow.reask.streak days: the same hour screen, with the streak on top. Once per device.
  // Events: quiet_planned, quiet_cancelled (reason), push_clicked (kind 'quiet'), lesson_resumed (from 'quiet_reminder'),
  // lesson_completed (quiet_tap); time_pick_shown / _chosen / _skipped (reask), push_popup_shown (placement 'streak'),
  // reminder_ask_result (from 'time_reask'; perm_before says whether the quiet permission was in place when the phone asked).
  var QN = TM.quiet && TM.quiet.enabled ? TM.quiet : null, quietBusy = false, quietTries = 0;
  function quietCan() { return !!(QN && IS_NATIVE && !IN_FRAME && Array.isArray(NATIVE.can) && NATIVE.can.indexOf('quiet') >= 0); }
  // the lesson it speaks of: the first one, started by the person and not finished
  function quietLesson() {
    var ip = S.inProgress, l = ip && BY_ID[ip.lessonId];
    return !doneCount() && S.onboarded && l && shown(l) && ip.steps && ip.steps.length && !ip.held ? l : null;
  }
  function quietFor() {
    if (!quietCan() || !quietLesson() || (S.quiet && S.quiet.end)) return false;
    if ((S.reminder && S.reminder.on) || S.reminderNo || notifRefused()) return false; // a reminder of their own, or a "no" to one
    return nativePerm !== 'denied';
  }
  // when it goes out: a day after `from` less half an hour (config after, in minutes), so it is already in the list at
  // the hour the person was on the phone. Someone who started in the night gets it the evening after that night.
  function quietAt(from) {
    var d = new Date(from), m = d.getHours() * 60 + d.getMinutes();
    var N = [QN.night, TM.night, [23, 30, 6, 0]].filter(function (a) { return Array.isArray(a) && a.length >= 4; })[0], n0 = N[0] * 60 + N[1], n1 = N[2] * 60 + N[3];
    if (!(n0 > n1 ? (m >= n0 || m < n1) : (m >= n0 && m < n1))) return from + Math.max(60, +QN.after || 1410) * 60000;
    var eve = tmMin(QN.eve) != null ? tmMin(QN.eve) : 20 * 60, e = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(eve / 60), eve % 60, 0, 0);
    while (e.getTime() < from + 12 * 36e5) e = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1, e.getHours(), e.getMinutes(), 0, 0);
    return e.getTime();
  }
  // its words, by what is left of the lesson at this moment
  function quietItem() {
    var l = quietLesson(), ip = S.inProgress;
    var min = Math.max(1, Math.round(lessonMinutes(l) * (1 - resumeAt(ip) / ip.steps.length)));
    var ahead = paOn() && !(S.pa && S.pa.id === PA.id); // the personal step still waits at the end of this lesson
    return { id: 'quiet-1', kind: 'quiet', at: S.quiet.at,
      title: min === 1 && QN.titleOne ? QN.titleOne : String(QN.title || '').replace('{left}', min === 1 ? 'דקה' : min + ' דקות'),
      body: (ahead && QN.body) || QN.bodyPlain || QN.body || '' };
  }
  // plans the one message, or brings its words up to date. why: 'step' (the lesson was started) | 'hidden' (the app was left)
  function quietPlan(why) {
    if (quietBusy || !quietFor()) return;
    if (S.quiet ? !(S.quiet.at > Date.now() + 60000) : quietTries >= 2) return; // it went out already, and there is only one. Or the phone refused twice in this open
    quietBusy = true;
    var asked = nativePerm === 'default', first = false;
    // the quiet permission, only of a phone that was never asked anything (the app itself checks that again)
    (asked ? nativeCall('notifications.quiet') : Promise.resolve(null)).then(function (r) {
      if (r && r.permission) {
        nativePerm = r.permission; if (r.show != null) nativeShow = r.show;
        nativePermVia = 'quiet'; try { nativePermNoted(); } catch (e) { /* the measurement never stops the plan */ } nativePermVia = null;
      }
      if ((nativePerm !== 'provisional' && nativePerm !== 'granted') || !quietFor()) return null;
      if (!S.quiet) { first = true; S.quiet = { at: quietAt(Date.now()), day: dayKey() }; }
      return nativeCall('notifications.schedule', { items: [quietItem()] });
    }).then(function (res) {
      quietBusy = false;
      if (!S.quiet) quietTries++; // no permission came back
      if (!first) return;
      if (!res || !(res.scheduled > 0)) { S.quiet = null; quietTries++; save(); return; } // the phone did not take it: nothing waits
      save();
      var ip = S.inProgress || {};
      track('quiet_planned', { lesson_id: ip.lessonId || null, step_index: ip.idx, step_count: (ip.steps || []).length, hours_ahead: Math.round((S.quiet.at - Date.now()) / 36e4) / 10,
        hour: new Date(S.quiet.at).getHours(), permission: nativePerm, asked_now: asked, why: why, $set: { quiet_planned: dayKey() } });
    }).catch(function () { quietBusy = false; quietTries++; if (first) { S.quiet = null; save(); } });
  }
  // the message is not true any more, or not wanted: the planned one is dropped, and one already in the list leaves it.
  // why: 'finished' (the lesson ended) | 'reminder' (a reminder was turned on: its plan has just replaced it) |
  // 'declined' ("לא צריך" to the reminder offer) | 'blocked' (the phone's question was answered with a no)
  function quietEnd(why) {
    var q = S.quiet;
    if (!q || q.end || (why === 'finished' && !doneCount())) return;
    var left = q.at - Date.now();
    q.end = why; save();
    if (why !== 'reminder' && !(S.reminder && S.reminder.on)) nativeCall('notifications.cancel').catch(function () { /* ignore */ });
    if (left > 0) track('quiet_cancelled', { reason: why, hours_left: Math.round(left / 36e4) / 10 });
  }
  // a tap on it: straight back into the lesson, at the place it was left (true = the lesson is on screen)
  function quietOpen() {
    var q = S.quiet, l = quietLesson();
    if (q && !q.tap) { q.tap = dayKey(); save(); }
    if (!l) return false; // finished since, or nothing is saved of it: the usual landing
    if (view === 'lesson' && session && session.lesson === l) return true; // it is on screen already
    if (['lesson', 'done', 'sim'].indexOf(view) >= 0 || tourActive() || (sheetOpen && sheetHasText())) return false;
    if (sheetOpen) closeSheet();
    openAsked = true; // nothing over the lesson in this open
    startFrom = 'quiet_reminder'; startLesson(l.id); startFrom = null;
    return view === 'lesson';
  }
  // the second ask for the hour. Called by finish(), before the screen changes (like tmSoloStart)
  function reaskStart(s) {
    var R = TM.reask;
    if (!R || !R.enabled || !s || s.mode !== 'lesson' || s.pa || S.reask || currentStreak() < Math.max(2, +R.streak || 2)) return false;
    if (pushState() !== 'off') return false; // on already, blocked in the phone's settings, or no reminders here
    s.pa = { stage: 'solo', at: Date.now(), reask: true };
    if (!tmTimeStart(s, true)) { s.pa = null; return false; } // not the iPhone app, or the reminder was turned off by the person
    S.reask = { day: dayKey(), streak: currentStreak() }; save();
    return true;
  }
  // --- 2. "נתראה מחר", the done screen of the first lesson ---
  function seeYouOn(s) { return !!(TM.seeYou && s && s.mode === 'lesson' && s.firstTime && !s.pa && doneCount() === 1); }
  // when tomorrow's reminder comes: the picked hour (iPhone app), 'eve' for the web's evening message, null with none
  function tmWhen() {
    if (!(S.reminder && S.reminder.on)) return null;
    return IS_NATIVE ? remAtShown() : 'eve';
  }
  function renderSeeYou(s) {
    var l = s.lesson, n = Math.max(1, currentStreak()), T = Math.max(2, Math.floor(+TM.target || 3));
    // 0.88: the end of the calculator path's first day. No goal: what waits for tomorrow is the person's own grant, a year
    // in the checking account or a year where it earns interest (lesson 1 opens it), and "עוד שיעור עכשיו" is lesson 1
    var cp = s.mode === 'calc' ? cpSums() : null, CY = cp ? CP.seeYou : null;
    var g = !cp && s.paGoal ? paGoal(s.paGoal) : null, keep = g ? tmKeep() : 0, when = tmWhen(), nx = currentLesson();
    var more = s.mode === 'calc' ? !!nx && nx === cpL1() && enCanStart() : !!nx && chainNext(s);
    if (!s.syShown) {
      s.syShown = true; s.syAt = Date.now();
      if (keep > 0 && S.pa && !S.pa.lk) { S.pa.lk = true; save(); } // the number was shown locked: tomorrow it "opens"
      track('see_you_shown', { lesson_id: l.id, goal_set: !!g, locked_number: keep > 0 || !!cp, reminders_on: pushState() === 'on', when: when === 'eve' ? 'evening' : when ? 'hour' : 'none',
        pick: when && when !== 'eve' && S.remAt ? S.remAt.pick : null, next_lesson: nx ? nx.id : null, more_offered: more, streak: n, points: s.xp, level_up: !!s.levelUp,
        calc_path: s.mode === 'calc' ? true : undefined });
      // the link to the next lesson is the old "לשיעור הבא" button: the same two events, so the old reading still works
      if (more && s.mode !== 'calc') track('done_next_shown', { lesson_id: l.id, lessons_done: doneCount(), status_set: !!S.status, see_you: true });
    }
    var dots = '';
    for (var i = 1; i <= T; i++) dots += '<i class="' + (i <= n ? 'on' : i === n + 1 ? 'next' : '') + '">' + (i <= n ? ICON.check : '') + '</i>';
    var row = function (cls, icon, body) { return '<div class="sy-row' + (cls ? ' ' + cls : '') + '"><span class="sy-ic">' + icon + '</span><span class="sy-txt">' + body + '</span></div>'; };
    var rows = (g ? row('t', ICON.target, '<b>בודקים את היעד שלך: ' + tmGoalShort(g) + '</b><span>תשובה אחת, 10 שניות.</span>') : '') +
      (keep > 0 ? row('lock', ICON.lock, '<span class="sy-tag">נפתח מחר</span><b>כמה נשאר אצלך בארבעה שבועות ביעד?</b><span class="sy-blur" aria-hidden="true">000 ₪</span>') : '') +
      (nx ? row('f', ICON.flame, '<b>שיעור ' + (doneCount() + 1) + ', והרצף עולה ל-' + (n + 1) + '</b><span>' + tmLessonLine(nx) + '</span>') : '');
    if (cp) rows = row('lock', ICON.lock, '<span class="sy-tag">' + esc(CY.tag) + '</span><b>' + esc(cpText(CY.lock, cp)) + '</b><span class="sy-blur" aria-hidden="true">000 ₪</span>') +
      (nx ? row('f', ICON.flame, '<b>' + esc(cpText(CY.next, cp, { n: n + 1 })) + '</b><span>' + tmLessonLine(nx) + '</span>') : '');
    return '<div class="done-wrap gutter sy-wrap">' +
      '<div class="sy-hero"><span class="fl-ic" aria-hidden="true">' + ICON.flame + '</span>' +
        '<h1>יום ' + n + ' ברצף</h1>' +
        '<div class="sy-dots">' + dots + '<span>היעד הראשון: ' + T + ' ימים</span></div>' +
        '<p>שיעור אחד ביום, והרצף גדל.</p></div>' +
      '<h2 class="sy-when">' + (when === 'eve' ? 'נתראה מחר בערב' : when ? 'נתראה מחר ב-<em>' + when + '</em>' : 'נתראה מחר') + '</h2>' +
      '<div class="sy-list">' + rows + '</div>' +
      (s.mode === 'calc' && !s.xp ? '' // 0.88: three guesses that all missed earn no points, so no "+0" line
        : '<p class="sy-pts">' + ICON.coin + '<span><b dir="ltr" data-count="' + s.xp + '">+0</b> ' + (CY ? esc(CY.points) : 'נקודות על השיעור הראשון') + '</span></p>') +
      '<div class="spacer"></div>' +
      '<div class="done-foot sy-foot"><button class="btn flame" data-act="sy-go">אני בפנים, נתראה מחר</button>' +
        // 0.81: the lesson on investing the grant was the first one ever: this screen has no offers card, so a link leads to them
        (l.side && teaserInfo(l) && !vipLocked() ? '<button class="btn ghost" data-act="teaser" data-id="' + esc(l.id) + '" data-from="see_you">' + esc(GA.offersButton || '') + '</button>' : '') +
        (more ? '<button class="btn text" data-act="sy-more">עוד שיעור עכשיו</button>' : '') + '</div></div>';
  }
  function tmSeeSec(s) { return s && s.syAt ? Math.round((Date.now() - s.syAt) / 1000) : null; }
  function tmGo() {
    var s = session;
    if (!s) { setView('home'); return; }
    track('see_you_tapped', { button: 'tomorrow', lesson_id: s.lesson ? s.lesson.id : null, sec: tmSeeSec(s), reminders_on: pushState() === 'on' });
    var lv = s.levelUp ? { g: s.levelGrant, from: s.levelFrom } : null;
    var go = function () {
      session = null; setView('home');
      // a new level reached in lesson 1 was kept for home, so nothing covered "נתראה מחר"
      if (lv) setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) { openAsked = true; levelUpSheet(lv.g, lv.from); } }, 900);
    };
    // the ask of leaving a done screen, as before, when none was made in the step itself: "open in the browser" inside
    // Instagram or TikTok (the progress is not kept there), "add to the home screen" on an iPhone in Safari
    doneAsk(go);
  }
  function tmMore() {
    var s = session;
    if (!s) return;
    sfx.tap();
    var id = s.lesson ? s.lesson.id : null;
    track('see_you_tapped', { button: 'more', lesson_id: id, sec: tmSeeSec(s), reminders_on: pushState() === 'on' });
    // 0.88: after the calculator path the next lesson is lesson 1 itself (no status question before a first lesson)
    if (s.mode === 'calc') { if (doneAskState() === 'browser') cpMore(); else doneAsk(cpMore); return; }
    track('done_next_tapped', { lesson_id: id, lessons_done: doneCount(), status_set: !!S.status, focus: false, see_you: true });
    // like "לשיעור הבא" on the old screen: inside Instagram or TikTok the second lesson comes before the "open in the browser" sheet
    if (doneAskState() === 'browser') chainGo('see_you'); else doneAsk(function () { chainGo('see_you'); });
  }
  // --- 3. the day after the goal: one screen ---
  var landS = null; // { state: 'goal' | 'next', kind: 'amount' | 'yes_no', from, at, res: what paCheckSave returned, again }
  // yesterday's goal waits for its answer today (the one day it is asked about; later it becomes an offer on home)
  function landDue() {
    if (!TM.land || !DATA || !S.onboarded || !doneCount()) return null;
    var st = paGoalDue();
    return st && st.days === 1 ? st : null;
  }
  function landOpen(from) {
    var st = landDue();
    if (!st) return false;
    if (view === 'land' && landS) return true; // a tap on the reminder and the day's first open can arrive together
    // never over a lesson, a practice or a challenge in the middle, or something being typed
    if (['lesson', 'done', 'sim'].indexOf(view) >= 0 || (sheetOpen && sheetHasText())) return false;
    var cap = paCap(st.goal, S.pa.amount);
    landS = { state: 'goal', kind: cap !== null ? 'amount' : 'yes_no', from: from || 'return', at: Date.now(), res: null, again: false };
    openAsked = true; // nothing else over home in this open
    if (tour) tourEnd('left');
    // one practical_goal_shown a day: this screen's, unless home already showed the question earlier today
    if (paCardT || paCardDay !== dayKey()) {
      clearTimeout(paCardT); paCardT = null;
      paCardDay = dayKey();
      track('practical_goal_shown', { action_id: PA.id, goal: st.goal.id, days_since: st.days, n: S.pa.n, card: 'land_' + landS.kind });
    }
    track('land_shown', { kind: landS.kind, from: landS.from, goal: st.goal.id, n: S.pa.n, streak: currentStreak(), lessons_done: doneCount(), status_set: !!S.status,
      reminders_on: pushState() === 'on', number_locked: !!(S.pa.lk && !S.pa.wk), day_n: isDayKey(S.firstDay) ? daysBetween(S.firstDay, dayKey()) : null });
    setView('land');
    return true;
  }
  function landSec() { return landS ? Math.round((Date.now() - landS.at) / 1000) : null; }
  // the goal ended with this answer unless it was set again: the same record as "להמשיך בלי יעד" on the home card's sheet
  function landLeft(how) {
    var L = landS, p = S.pa;
    landS = null;
    if (!L) return;
    if (how) track('land_left', { how: how, state: L.state, answered: !!L.res, sec: Math.round((Date.now() - L.at) / 1000) });
    if (L.res && !L.again && p && p.checked) track('practical_goal_ended', { action_id: PA.id, goal: p.goal, ok: p.checked.ok, n: p.n, place: 'land' });
  }
  // "ואז: שיעור 2, והרצף עולה ל-2": the streak is promised only on a day that has not counted yet
  function landWill() { var n = S.lastDay !== dayKey() ? streakIfLearnToday() : 0; return n >= 2 ? n : 0; }
  function renderLand() {
    var L = landS, st = paGoalDue(), p = S.pa, nx = paNext(), will = landWill(), num = doneCount() + 1;
    var keep = tmKeep(), four = keep > 0 ? shekels(keep * paWeekDays() * 4) : '';
    var zeroDay = !!(p && p.goal && paCap(paGoal(p.goal), p.amount) === 0); // the goal is a day with no buying at all
    var top = '<div class="land-top"><button class="link" data-act="land-home">למסלול</button></div>';
    if (L.state === 'goal' && st) {
      var cap = paCap(st.goal, p.amount), opt = function (v, t) { return '<button class="btn ghost pa-opt" data-act="land-answer" data-v="' + v + '">' + t + '</button>'; };
      var q = L.kind === 'amount'
        ? '<h2>' + (cap > 0 ? 'היעד היה ' + shekels(cap) + '. כמה יצא היום?' : 'היעד היה יום בלי לקנות. כמה יצא היום?') + '</h2>' +
          '<p>כל תשובה נחשבת. אין תשובה לא נכונה.</p>' +
          '<div class="pa-opts">' + opt('none', 'בלי קנייה') + (cap > 0 ? opt('under', 'עד ' + shekels(cap)) + opt('over', 'יותר מ-' + shekels(cap)) : opt('over', 'קניתי משהו')) +
          opt('not_yet', 'עוד לא קניתי') + '</div>'
        : '<h2>היעד של היום: ' + esc(paLabel(st.goal)) + '</h2>' +
          '<p>איך הולך? כל תשובה נחשבת. אין תשובה לא נכונה.</p>' +
          '<div class="pa-opts">' + opt('yes', !(st.goal.share > 0) ? 'ספרתי' : 'עמדתי בזה') + opt('no', 'לא הפעם') + opt('not_yet', 'עוד לא') + '</div>';
      return '<div class="land-wrap gutter">' + top +
        '<div class="land-head"><h1>טוב שחזרת</h1><p>קודם היעד מאתמול.</p></div>' +
        '<div class="card land-q">' + q + '</div>' +
        (nx ? '<div class="card land-after"><span class="sy-ic">' + ICON.flame + '</span><span class="sy-txt"><b>ואז: שיעור ' + num + (will ? ', והרצף עולה ל-' + will : '') + '</b>' +
          '<span>' + tmLessonLine(nx) + '</span></span></div>' : '') +
        '<div class="spacer"></div></div>';
    }
    // after the answer (or "not yet"): what the answer opened, and one button on
    var r = L.res, n = currentStreak();
    var head = r ? '<div class="land-head"><h1>' + (r.ok ? 'כל הכבוד!' : r.answer ? 'נרשם' : 'קורה') + '</h1><p>' + r.line + '</p></div>'
      : '<div class="land-head"><h1>סגור, נבדוק אחר כך</h1><p>השאלה מחכה לך בראש המסלול, לסמן מתי שנוח.</p></div>';
    var chips = r ? '<div class="land-chips">' + (r.pts ? '<span class="land-chip">' + ICON.coin + plus(r.pts) + ' נקודות</span>' : '') +
      (r.streakUp ? '<span class="land-chip fire">' + ICON.flame + (n === 1 ? 'יום 1 ברצף' : n + ' ימים ברצף') + '</span>' : '') + '</div>' : '';
    var number = !keep ? ''
      : r ? '<div class="card land-num open"><span class="sy-tag">' + (L.wasLocked ? 'נפתח עכשיו' : 'לפי היעד שבחרת') + '</span><b class="pa-wq">בארבעה שבועות ביעד נשארים אצלך</b>' +
          '<b class="pa-big">' + four + '</b><span class="pa-how">' + shekels(keep) + (zeroDay ? ' שנשארים בכל יום בלי קנייה, ' : ' פחות בכל קנייה, ') + paTimes() + '.</span></div>'
      : p && p.lk && !p.wk ? '<div class="card land-num"><span class="sy-tag">נפתח אחרי התשובה</span><b class="pa-wq">כמה נשאר אצלך בארבעה שבועות ביעד?</b><span class="sy-blur" aria-hidden="true">000 ₪</span></div>' : '';
    var again = !r || !r.more ? ''
      : L.again ? '<p class="land-again done">' + ICON.check + '<span>' + (r.ok ? 'אותו יעד גם מחר. נבדוק שוב.' : 'מנסים שוב מחר. נבדוק שוב.') + '</span></p>'
      : '<button class="btn ghost land-again" data-act="land-again">' + ICON.target + (r.ok ? 'אותו יעד גם מחר' : 'לנסות שוב מחר') + '</button>';
    return '<div class="land-wrap gutter next">' + top + head + chips + number + again +
      '<div class="spacer"></div>' +
      '<div class="done-foot land-foot">' +
        (nx ? '<button class="btn gold done-next big" data-act="land-next">' + ICON.play + '<span class="dn-txt"><b>שיעור ' + num + ' · ' + minsText(lessonMinutes(nx)) + '</b>' +
            '<small>' + esc(nx.title) + '</small></span></button>' +
          (will ? '<p class="land-will">' + ICON.flame + '<span>בסוף השיעור הרצף עולה ל-' + will + '</span></p>' : '')
          : '<button class="btn gold" data-act="land-home">למסלול</button>') +
      '</div></div>';
  }
  function landAnswer(v) {
    var L = landS, st = landDue();
    if (!L || L.state !== 'goal' || !st) return;
    if (v === 'not_yet') {
      paLater = dayKey(); // the question waits folded at the top of home
      track('practical_goal_not_yet', { action_id: PA.id, goal: st.goal.id, n: S.pa.n, place: 'land' });
      L.state = 'next'; L.res = null;
      sfx.tap();
      viewIn = true; render(); window.scrollTo(0, 0);
      return;
    }
    var cap = paCap(st.goal, S.pa.amount), ok, answer = null;
    if (L.kind === 'amount') {
      if (v === 'none' || (v === 'under' && cap > 0)) ok = true; else if (v === 'over') ok = false; else return;
      answer = v;
    } else if (v === 'yes') ok = true; else if (v === 'no') ok = false; else return;
    L.wasLocked = !!(S.pa.lk && !S.pa.wk);
    var r = paCheckSave(ok, answer, 'land');
    if (!r) return;
    L.state = 'next'; L.res = r;
    // the four-weeks number opens with the answer, so the home card of the following days does not show it again
    if (tmKeep() > 0 && !S.pa.wk) {
      S.pa.wk = { day: dayKey(), x: true }; save();
      track('four_weeks_shown', { action_id: PA.id, goal: st.goal.id, day_n: daysBetween(S.pa.day, dayKey()), place: 'land', was_locked: L.wasLocked });
    }
    viewIn = true; render(); window.scrollTo(0, 0);
    if (ok) { sfx.done(); confetti(); } else sfx.tap();
    if (r.streakUp) setTimeout(sfx.streak, 800);
    if (r.leveled) setTimeout(function () { if (view === 'land' && landS === L && !sheetOpen) levelUpSheet(r.grant, r.before); }, 1300);
  }
  // "אותו יעד גם מחר": the goal is set again for tomorrow, and tomorrow has its question (and its reminder) again
  function landAgain() {
    var L = landS, p = S.pa;
    if (!L || L.state !== 'next' || !L.res || L.again || !p || !p.goal || !p.checked) return;
    p.goalDay = dayKey(); p.checked = null; p.n = (p.n || 1) + 1;
    save();
    L.again = true;
    sfx.tap();
    track('practical_goal_again', { action_id: PA.id, goal: p.goal, n: p.n, place: 'land' });
    nativeReminderPlan();
    render();
  }
  function landNext() {
    var L = landS, nx = paNext();
    if (!L || !nx) { landHome(); return; }
    sfx.tap();
    track('land_next_tapped', { state: L.state, answered: !!L.res, again: !!L.again, lesson_id: nx.id, sec: landSec(), will_streak: landWill() > 0 });
    landLeft(null);
    // an empty battery: the lesson's card on home says when it opens
    if (!enCanStart() && !(S.inProgress && S.inProgress.lessonId === nx.id)) { setView('home'); previewSheet(nx.id, 'land'); return; }
    startFrom = 'land'; startLesson(nx.id); startFrom = null;
    if (view === 'land') setView('home'); // the lesson did not open: never stay on an empty screen
  }
  function landHome() {
    var L = landS;
    track('land_home_tapped', { state: L ? L.state : null, answered: !!(L && L.res), again: !!(L && L.again), sec: landSec() });
    landLeft(null);
    setView('home');
  }
  // --- the hour, changed from the profile (the iPhone app, while the reminder is on) ---
  var tmSheetOpts = null, tmSheetOther = null;
  function tmChangeSheet() {
    if (!TM.timePick || !IS_NATIVE || pushState() !== 'on') return;
    tmSheetOpts = tmOptions().map(function (o) { return o.id === 'same' ? { id: 'same', min: o.min, early: 0, label: 'בשעה הזאת', note: 'כמו עכשיו', def: false } : o; });
    var cur = remAtMin(), own = cur != null && !tmSheetOpts.some(function (o) { return o.min === S.remAt.min; });
    // an hour that is not one of the three (picked exactly, or "like today" of another day) shows in the box, as the one in force
    tmSheetOther = tmOtherNew(cur != null ? S.remAt.min : null, own);
    track('time_change_opened', { has_pick: cur != null });
    openSheet('<div class="ask-ic">' + ICON.bell + '</div><h3>מתי להזכיר?</h3>' +
      '<p class="lead">הודעה אחת ביום, רק אם עוד לא למדת באותו יום.</p>' +
      '<div class="tm-opts">' + tmSheetOpts.map(function (o, i) {
        return '<button class="tm-opt' + (cur != null && S.remAt.min === o.min ? ' first' : '') + '" data-act="tm-change-pick" data-i="' + i + '"><span><b>' + esc(o.label) + '</b>' +
          (o.note ? '<span>' + esc(o.note) + '</span>' : '') + '</span><i>' + hhmm(o.min) + '</i></button>';
      }).join('') + '</div>' + tmOtherHtml(tmSheetOther, 'change') +
      (cur != null ? '<button class="btn text" data-act="tm-change-pick" data-i="-1">בבוקר ובערב, כל יום בשעה אחרת</button>' : '') +
      '<button class="btn text" data-act="close-sheet">סגירה</button>');
  }
  function tmChangePick(i) {
    var o = i >= 0 && tmSheetOpts ? tmSheetOpts[i] : null;
    if (i >= 0 && !o) return;
    tmChangeSet(o);
  }
  function tmChangeSet(o) {
    S.remAt = o ? { min: o.min, early: o.early, pick: o.id, day: dayKey() } : null; save();
    track('time_change_chosen', { option: o ? o.id : 'windows', hour: o ? Math.floor(o.min / 60) : null, $set: { reminder_pick: o ? o.id : null } });
    nativeReminderPlan();
    closeSheet(); render();
    toast(ICON.bell + '<b>סגור.</b> ' + (o ? 'תזכורת כל יום ב-' + ltr(hhmm(o.min)) : 'תזכורת בבוקר ובערב'), 'info', 2400);
  }

  function countUp() {
    var el = root.querySelector('[data-count]');
    var bar = root.querySelector('[data-w]');
    if (bar) setTimeout(function () { bar.style.width = bar.getAttribute('data-w') + '%'; }, 80);
    if (!el) return;
    var to = +el.getAttribute('data-count');
    if (reducedMotion() || !to) { el.textContent = '+' + to; return; }
    var t0 = performance.now(), dur = Math.min(1300, 400 + to * 6), lastTick = 0;
    (function frame(t) {
      var p = Math.min(1, (t - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - p, 3)));
      el.textContent = '+' + v;
      if (p < 1 && t - lastTick > 85) { sfx.coin(); lastTick = t; }
      if (p < 1) requestAnimationFrame(frame);
    })(t0);
  }

  function ratingRow(l) {
    if (S.ratings[l.id]) {
      return '<div class="rate done">' + ICON.check + '<span>תודה על הדירוג!</span>' +
        '<button class="link" data-act="feedback" data-ctx="lesson" data-id="' + esc(l.id) + '">לכתוב עוד משהו</button></div>';
    }
    return '<div class="rate"><b>איך היה השיעור?</b><div class="rate-btns">' +
      [['hard', 'לא ברור'], ['ok', 'בסדר'], ['great', 'מעולה']].map(function (r) {
        return '<button class="chip-btn" data-act="rate" data-v="' + r[0] + '" data-id="' + esc(l.id) + '">' + r[1] + '</button>';
      }).join('') + '</div></div>';
  }

  function intentCard(l) {
    if ((CFG.investIntentLessons || []).indexOf(l.id) < 0) return '';
    var a = S.intent[l.id];
    if (a) return '<div class="intent done">' + ICON.check + '<span>תודה! התשובה עוזרת לנו להבין מה מעניין אתכם.</span></div>';
    var sub = livePartners().some(function (p) { return p.offer; }) ? 'זו לא המלצה. התשובה עוזרת לנו להבין מה מעניין אתכם.' : 'זו לא המלצה. רק שאלה, כדי שנדע מה מעניין אתכם.';
    return '<div class="intent"><b>חושבים לפתוח תיק מסחר בזמן הקרוב?</b><span>' + sub + '</span><div class="rate-btns">' +
      [['soon', 'כן, בקרוב'], ['later', 'אולי בהמשך'], ['no', 'לא']].map(function (r) {
        return '<button class="chip-btn" data-act="intent" data-v="' + r[0] + '" data-id="' + esc(l.id) + '">' + r[1] + '</button>';
      }).join('') + '</div></div>';
  }

  // the anonymous follow-up after invest_intent: how much could you deposit this year (ranges only)
  function amountCard(l) {
    var bands = CFG.investAmountBands || [];
    if (!bands.length || (CFG.investIntentLessons || []).indexOf(l.id) < 0 || !S.intent[l.id] || livePartners().length) return '';
    if (S.amount[l.id]) return '<div class="intent done">' + ICON.check + '<span>תודה! זה נשאר אנונימי.</span></div>';
    return '<div class="intent"><b>כמה תוכלו להפקיד בשנה הקרובה?</b><span>אנונימי לגמרי, ולא קשור לשום הצעה. רק כדי שהשיעורים יתאימו לסכומים אמיתיים.</span><div class="rate-btns bands">' +
      bands.map(function (b) { return '<button class="chip-btn" data-act="amount" data-v="' + esc(b.id) + '" data-id="' + esc(l.id) + '">' + esc(b.label) + '</button>'; }).join('') +
      '</div><button class="link skip" data-act="amount" data-v="skip" data-id="' + esc(l.id) + '">מעדיפים לא לענות</button></div>';
  }

  // 0.42: the end of a skip test. Passed: the unit's lessons tick off one by one. Not passed: no penalty, the path as before.
  function renderSkipDone() {
    var s = session, u = s.unit, ids = s.skippedIds || [];
    var html = '<div class="done-wrap gutter skip-done u' + u.id + (s.passed ? ' won' : ' lost') + '">';
    if (s.passed) {
      var correctPts = s.xp - s.bonus;
      html += '<div class="done-hero"><div class="coin" dir="ltr" data-count="' + s.xp + '">+0</div>' +
        '<h1>קפצת קדימה!</h1><p>' + (ids.length === 1 ? 'השיעור שנשאר ביחידה ' + u.n + ' סומן כגמור.' : 'כל ' + ids.length + ' השיעורים ביחידה ' + u.n + ' סומנו כגמורים.') + '</p></div>' +
        '<div class="tiles">' +
          '<div class="tile xp"><div class="t-label">נקודות</div><div class="t-val">' + s.xp + '</div></div>' +
          '<div class="tile acc"><div class="t-label">נכונות</div><div class="t-val">' + s.firstTryRight + '/' + stepCount() + '</div></div>' +
          '<div class="tile time"><div class="t-label">זמן</div><div class="t-val">' + ltr(clock(s.time)) + '</div></div>' +
        '</div>' +
        '<div class="card tight skip-list"><div class="eyebrow">יחידה ' + u.n + ' · ' + esc(u.title) + '</div><ul>' +
          u.vis.map(function (l, i) {
            return '<li style="--k:' + i + '"><span class="dot">' + ICON.check + '</span><span>' + esc(l.title) + '</span>' + (ids.indexOf(l.id) >= 0 ? '' : '<i>כבר עשית</i>') + '</li>';
          }).join('') + '</ul>' +
          '<details class="pts-details"><summary>פירוט הנקודות</summary><ul class="rules">' +
            '<li><span>תשובות נכונות</span><b>' + plus(correctPts) + '</b></li>' +
            '<li><span>' + plural(ids.length, 'שיעור שנפתח', 'שיעורים שנפתחו') + '</span><b>' + plus(s.bonus) + '</b></li></ul></details>' +
        '</div>' +
        '<p class="fine center">השיעורים פתוחים לקריאה בכל זמן, ושאלות מהם יחזרו בתרגול.</p>';
    } else {
      html += '<div class="done-hero"><div class="skip-hero big">' + ICON.ff + '</div>' +
        '<h1>הפעם זה לא הספיק</h1><p>' + s.firstTryRight + ' נכונות מתוך ' + s.firstTry + (s.endedEarly ? '. בטעות השנייה המבחן נעצר.' : '.') + ' צריך ' + s.need + ' מתוך ' + stepCount() + '.</p></div>' +
        '<div class="card tight skip-fail"><b>אין עונש</b><span>הנקודות והרצף נשארים, וממשיכים מהשיעור הבא במסלול. ' +
          (s.xp ? 'קיבלת ' + plus(s.xp) + ' נקודות על התשובות הנכונות. ' : '') + 'אפשר לנסות שוב מתי שרוצים.</span></div>';
    }
    html += legalLine(false) + '<div class="spacer"></div><div class="done-foot">';
    if (s.passed) html += '<button class="btn gold" data-act="done-home">' + ICON.play + 'להמשיך במסלול</button>';
    else html += '<button class="btn" data-act="done-home">חזרה למסלול</button>' +
      '<button class="btn text" data-act="skip-retry" data-id="' + esc(u.id) + '">לנסות שוב</button>';
    return html + '</div></div>';
  }

  // 0.45: "lesson 2 of 3" on the first day, three dots that fill up
  function firstDayCard(s, goal, n) {
    if (!s.fdgShown) {
      s.fdgShown = true;
      track('first_day_goal_shown', { n: n, goal: goal, lesson_id: s.lesson ? s.lesson.id : null });
      if (n >= goal) track('first_day_goal_reached', { goal: goal, lesson_id: s.lesson ? s.lesson.id : null });
    }
    var dots = '';
    for (var i = 1; i <= goal; i++) dots += '<i class="' + (i <= n ? 'on' : '') + (i === n ? ' now' : '') + '">' + (i <= n ? ICON.check : '') + '</i>';
    var left = goal - n;
    return '<div class="card tight fdg' + (left ? '' : ' met') + '"><span class="fdg-dots" aria-hidden="true">' + dots + '</span><span class="fdg-txt">' +
      '<b>' + (left ? 'היעד של היום הראשון: ' + goal + ' שיעורים' : 'עמדת ביעד של היום הראשון') + '</b>' +
      '<span>' + (left ? (left === 1 ? 'עוד שיעור אחד קצר, ועמדת ביעד.' : 'עוד ' + left + ' שיעורים קצרים, ועמדת ביעד.') : goal + ' שיעורים ביום אחד. מחר ממשיכים מכאן.') + '</span></span></div>';
  }
  function renderDone() {
    var s = session, l = s.lesson;
    if (s.mode === 'skip') return renderSkipDone();
    if (s.pa) return renderPa(s); // 0.50: the personal step of the first lesson comes before the points
    if (seeYouOn(s) || s.mode === 'calc') return renderSeeYou(s); // 0.76: the first lesson ends on "נתראה מחר" (0.88: and the calculator path)
    var r = levelInfo(S.xp);
    var title = s.levelUp ? 'עלית לשלב ' + r.n + '!'
      : s.mode === 'practice' ? 'התרגול הושלם'
      : s.mode === 'repair' ? (s.passed ? 'הרצף ניצל!' : 'הפעם זה לא הספיק')
      : s.perfect ? 'שיעור מושלם!' : 'השיעור הושלם!';
    var sub = s.mode === 'repair'
      ? (s.passed ? 'רצף של ' + plural(currentStreak(), 'יום אחד', 'ימים') + '. ממשיכים מחר.' : s.firstTryRight + ' נכונות מתוך ' + stepCount() + '. צריך ' + s.need + '. אפשר לנסות שוב.')
      : s.goalHit ? 'עמדת ביעד היומי.' : s.streakUp ? 'רצף של ' + plural(currentStreak(), 'יום אחד', 'ימים') + '.' : 'עוד צעד בדרך.';
    var fdg = s.mode === 'lesson' && s.firstTime ? firstDayGoal() : 0, fdgN = fdg ? Math.min(doneCount(), fdg) : 0;
    // 0.56 (the leak-fix plan of 6.12): after the very first lesson, one short screen. The points, the goal for tomorrow,
    // the line to remember, the level, and one button on to lesson 2. Everything else comes back from lesson 2.
    var lean = firstDoneLean(s);
    // 0.67: someone who came back gets one result and one big button (config.focusDone); day 0 stays as it was
    var focus = !lean && focusDone(s);
    if (focus && !s.focusShown) { s.focusShown = true; track('done_focus_shown', { lesson_id: l.id, lessons_done: doneCount(), first_time: !!s.firstTime, day_n: daysBetween(S.firstDay, dayKey()) }); }
    if (fdg) sub = fdgN >= fdg ? 'עמדת ביעד של היום הראשון.' : 'שיעור ' + fdgN + ' מתוך ' + fdg + ' של היום הראשון.';
    var art = !focus && CFG.images && CFG.images.done; // 0.67: no picture on the short screen, so the money number and the button fit
    // 0.68: from lesson 2 on, the first lesson of the day (or a rescued streak) opens with the glowing flame. The short
    // screen of 0.67 (focus) gets the flame in one row, so its money number and big button still fit on the first screen.
    var glow = !lean && glowOn();
    var fire = glow && ((s.streakUp && (s.mode === 'lesson' || s.mode === 'practice')) || (s.mode === 'repair' && s.passed));
    if (fire && s.mode !== 'repair') sub = s.goalHit ? 'עמדת ביעד היומי.' : 'שיעור אחד מחר, והרצף ממשיך.';
    var correctPts = s.xp - s.bonus - s.perfectBonus - s.speedBonus - (s.streakBonus || 0);
    var upNext = s.mode === 'lesson' && S.status && !focus ? currentLesson() : null;
    var upQ = !lean && upNext && l && upNext.id !== l.id ? nextQuestion(upNext) : '';
    if (upQ) nextQuestionSeen(s, upNext);
    var askNext = !!upQ && !chainNext(s);
    var nextAt = r.last ? null : toolsAtLevel(r.n + 1)[0] || null, nextSk = r.last ? null : skinsAtLevel(r.n + 1)[0] || null;
    var rows = '<li><span>תשובות נכונות</span><b>' + plus(correctPts) + '</b></li>';
    if (s.giftGiven > 0) rows = '<li class="gift"><span>' + ICON.dayoff + 'מתנה מחבר</span><b>' + daysOffText(s.giftGiven) + '</b></li>' + rows;
    if (s.mode === 'lesson') {
      rows += '<li><span>סיום שיעור</span><b>' + plus(s.bonus) + '</b></li>' +
        '<li><span>בלי אף טעות</span><b>' + (s.perfectBonus ? plus(s.perfectBonus) : '<i>לא הפעם</i>') + '</b></li>' +
        '<li><span>' + ICON.bolt + 'מהירות: ' + ltr(clock(s.time)) + ' מתוך ' + ltr(clock(s.target)) + '</span><b>' + (s.speedBonus ? plus(s.speedBonus) : '<i>לא הפעם</i>') + '</b></li>';
    }
    // the streak bonus, or how far it is (so the chain streak, points, level, day off shows where points are given)
    if (s.mode === 'lesson' || s.mode === 'practice') {
      var ntr = nextTier(s.streakDays);
      if (s.streakBonus > 0) {
        rows += '<li class="streak-x"><span>' + ICON.flame + timesText(s.streakTimes) + ' בזכות הרצף (' + plural(s.streakDays, 'יום אחד', 'ימים') + ')</span><b>' + plus(s.streakBonus) + '</b></li>';
      } else if (ntr) {
        var wait = ntr.days - s.streakDays;
        rows += '<li class="streak-x"><span>' + ICON.flame + 'רצף של ' + ntr.days + ' ימים: ' + timesText(ntr.times) + ' נקודות</span><b><i>' + (wait === 1 ? 'מחר' : wait === 2 ? 'בעוד יומיים' : 'בעוד ' + wait + ' ימים') + '</i></b></li>';
      }
    }
    var html = '<div class="done-wrap gutter' + (l ? ' u' + l.unit.id : '') + (glow ? ' glow' : '') + '">' +
      (fire ? '<div class="done-hero fire' + (focus ? ' short' : '') + '">' + flameHero(currentStreak(), focus ? 'mini' : 'big') +
          (focus ? '' : '<div class="card wk-card">' + weekDots() + '</div>') + '<h1>' + esc(title) + '</h1><p>' + sub + '</p></div>'
        : '<div class="done-hero">' + (art ? '<div class="done-art"><img src="' + esc(art) + '" alt=""></div>' : '') +
          '<div class="coin' + (art ? ' small' : '') + '" dir="ltr" data-count="' + s.xp + '">+0</div><h1>' + esc(title) + '</h1><p>' + sub + '</p></div>') +
      (focus ? moneyCard('done') : '') + // 0.67: the money number comes before the points
      '<div class="tiles">' +
        '<div class="tile xp"><div class="t-label">נקודות</div><div class="t-val"' + (fire ? ' dir="ltr" data-count="' + s.xp + '">+0' : '>' + s.xp) + '</div></div>' +
        '<div class="tile acc"><div class="t-label">נכונות</div><div class="t-val">' + s.acc + '%</div></div>' +
        '<div class="tile time"><div class="t-label">זמן</div><div class="t-val">' + ltr(clock(s.time)) + '</div></div>' +
      '</div>' +
      paDoneCard(s) + // 0.50: the goal for tomorrow, right after the personal step
      (lean || focus ? '' : leftDoneCard(s)) + // 0.51: and the way from that step's number to the release calculator (0.56: not after lesson 1)
      (fdg && !lean ? firstDayCard(s, fdg, fdgN) : '') + // 0.56: after lesson 1 the line under the title already says "שיעור 1 מתוך 3"
      // 0.45: the offer card sits right under the tiles (before, it came after five other cards, under the fold)
      (l && !lean ? doneTeaser(s, l) : '') +
      (askNext ? nextUpCard(l) : '') +
      // 0.19 (Daniel: "המסך מבולגן"): the level bar and one line; where the points came from opens on a tap
      '<div class="card tight done-level">' +
        '<div class="progress-row"><span>שלב ' + r.n + '</span><span class="bar gold"><i data-w="' + fillPct(r.pct) + '" style="width:' + fillPct(s.pctBefore) + '%"></i></span><span>' + (r.last ? '' : 'שלב ' + (r.n + 1)) +
          (nextAt ? '<i class="pr-tool t-' + nextAt.id + '" aria-hidden="true">' + toolIcon(nextAt.id) + '</i>' : '') +
          (nextSk ? '<i class="pr-skin" data-skin="' + nextSk.id + '" aria-hidden="true"></i>' : '') + '</span></div>' +
        (r.last ? '' : '<p class="fine">' + doneNextLine(r, s, l, nextAt) + '</p>') +
        '<details class="pts-details"><summary>פירוט הנקודות</summary><ul class="rules">' + rows + '</ul>' +
          '<p class="fine">היעד היומי: ' + fmt(todayXp()) + ' מתוך ' + fmt(S.goalXp) + '. <button class="link" data-act="explain" data-what="points">בשביל מה הנקודות?</button></p></details>' +
      '</div>' +
      (lean ? '' : focus ? (enCanStart() ? '' : energyDoneCard(s)) : s.mode === 'lesson' ? energyDoneCard(s) : s.mode === 'practice' ? energyGainCard(s) : '');
    if (s.mode === 'repair' && !s.passed && repairInfo()) html += '<button class="btn gold" data-act="repair">לנסות שוב</button>';
    if (l) {
      html += '<div class="takeaway remember"><div class="eyebrow">משפט לזכור</div><p>' + esc(l.remember) + '</p></div>' +
        (lean ? '' : focus ? intentCard(l) + amountCard(l) + offerCard(l) // 0.67: only what belongs to this lesson (5.2's offer)
          : ratingRow(l) + intentCard(l) + amountCard(l) + (MISSIONS_ON ? missionCard(l, true) : '') + offerCard(l));
    }
    // iPhone: the install ask comes right after the first lesson, while the win is fresh (Android keeps the home card)
    if (s.mode === 'lesson' && s.firstTime && INSTALL.showOnDone && IS_IOS && doneCount() === INSTALL.afterLessons) {
      var ic = installCard('done');
      if (ic && !s.installShown) { s.installShown = true; track('install_card_shown', { placement: 'done', lessons_done: doneCount() }); }
      html += ic;
    }
    if (s.mode === 'lesson' && S.status && !focus && !upQ) html += nextUpCard(l); // 0.22: no status yet = the next lesson is not known yet
    html += legalLine(false) + '<div class="spacer"></div>';
    // after a lesson (or a rescued streak), not after practice: the win is worth sending to friends
    if (!lean && INVITE.enabled && doneCount() >= INVITE.afterLessons && (s.mode === 'lesson' || (s.mode === 'repair' && s.passed))) {
      var chal = socOn() && !!S.social.ref && s.mode === 'lesson' && s.firstTry > 0 && !!l; // 0.31: "tries to beat me"
      html += '<button class="btn text invite-link" data-act="invite" data-from="' + (chal ? 'challenge' : 'done') + '" data-id="' + esc(l ? l.id : '') + '">' + ICON.share + (chal ? 'לאתגר חבר' : 'להזמין חבר') + '</button>';
    }
    // 0.33: up to config.chain.upTo lessons, the main button goes straight on to the next lesson (like Duolingo)
    // 0.40: the buttons sit in a foot that stays at the bottom of the screen. Before, the button started under the first
    // screen of every iPhone but the largest.
    html += '<div class="done-foot' + (focus ? ' focus' : '') + '">';
    var fnx = focus ? focusNext(s) : null;
    if (fnx) {
      // 0.67: one big button; the next lesson's name under it (it was a card of its own, nextUpCard)
      if (!s.chainShown) { s.chainShown = true; track('done_next_shown', { lesson_id: l.id, lessons_done: doneCount(), status_set: !!S.status, focus: true }); }
      var fq = nextQuestion(fnx);
      if (fq) nextQuestionSeen(s, fnx);
      html += '<button class="btn gold done-next big" data-act="done-next">' + ICON.play + '<span class="dn-txt"><b>עוד שיעור</b><small' + (fq ? ' class="dn-q"' : '') + '>' + esc(fq || fnx.title) + '</small></span></button>' +
        '<button class="btn text" data-act="done-home">חזרה למסלול</button>';
    } else if (chainNext(s)) {
      if (!s.chainShown) { s.chainShown = true; track('done_next_shown', { lesson_id: l.id, lessons_done: doneCount(), status_set: !!S.status }); }
      html += (upQ ? '<button class="btn gold done-next big" data-act="done-next">' + ICON.play + '<span class="dn-txt"><b>לשיעור הבא</b><small class="dn-q">' + esc(upQ) + '</small></span></button>'
          : '<button class="btn gold done-next" data-act="done-next">' + ICON.play + 'לשיעור הבא</button>') +
        '<button class="btn text" data-act="done-home">חזרה למסלול</button>';
    } else if (s.mode === 'practice' && s.enGain && s.enBefore === 0 && enCanStart() && currentLesson() && shown(currentLesson())) {
      html += '<button class="btn gold done-next" data-act="done-lesson">' + ICON.play + 'לשיעור הבא</button>' +
        '<button class="btn text" data-act="done-home">חזרה למסלול</button>';
    } else html += '<button class="btn" data-act="done-home">המשך</button>';
    return html + '</div></div>';
  }
  // 0.56: the lean done screen of the first lesson (config.firstDone.simple)
  var FIRST_DONE = CFG.firstDone || { simple: false };
  function firstDoneLean(s) {
    var on = !!(FIRST_DONE.simple && s && s.mode === 'lesson' && s.firstTime && doneCount() === 1);
    if (on && !s.leanShown) { s.leanShown = true; track('first_done_lean_shown', { lesson_id: s.lesson ? s.lesson.id : null, goal_set: !!(s.paGoal && paGoal(s.paGoal)), reminders_on: pushState() === 'on' }); }
    return on;
  }
  // ---------- 0.67: for people who came back: one button, one money number, their own answers back ----------
  // Jonathan 19.12 ("תעשה את 1, 2, 3 ו-4"). Plan 3.1 freezes the start of the path until 11.1 (lesson 1, its done screen,
  // the goal and the reminder ask) and the baseline group is read from 20.12, so all of this is only for someone who came
  // back: today is not their first day, and a lesson was already finished before. Day 0 renders exactly as in 0.66.
  // Jonathan 19.12 ("האם צריך לעשות על PR 114 AB? אם כן, תעשה לפני שאני ממזג"): half of the people (config.returnBackTest,
  // by their anonymous id) get these screens ('new'), half keep 0.66 ('base'), so the week-1 return of the 20.12 baseline
  // can be read on 'base' and the two halves compared. Every event carries back = 'new' | 'base'. The goal check still
  // keeps its day in the log for both halves (nothing on the screen changes for 'base').
  function returner() { return abArm('back') === 'new' && isDayKey(S.firstDay) && S.firstDay !== dayKey() && doneCount() >= 1; }
  var FOCUS = CFG.focusDone || { enabled: false }, MM = CFG.moneyMetric || { enabled: false }, ECHO = CFG.echo || { enabled: false };
  // 1. the done screen of a lesson (not lesson 1, not a practice or a streak rescue) as one result and one big button
  function focusDone(s) { return !!(FOCUS.enabled && s && s.mode === 'lesson' && s.lesson && returner() && doneCount() >= 2); }
  // the next lesson for the big button: a new lesson goes on as before (chainNext); a lesson done again goes on too
  function focusNext(s) {
    if (chainNext(s)) return currentLesson();
    var nx = currentLesson();
    return nx && nx.id !== s.lesson.id && shown(nx) && enCanStart() && S.status ? nx : null;
  }
  // 2. the money metric: what stayed in the pocket by the goal of lesson 1, this week (amounts never leave the phone)
  function mmOn() { return !!(MM.enabled && paOn()); }
  // ₪ a day on the small things: the answer at the end of lesson 1, else the daily sum moved in the release calculator
  function mmAmount() {
    if (S.pa && typeof S.pa.amount === 'number' && S.pa.amount >= 0) return S.pa.amount;
    var r = S.tools && S.tools.left, d = r && Math.round(+r.daily);
    return d > 0 && d <= 10000 ? d : null;
  }
  function mmPa() {
    // someone from before 0.50 (or who skipped the step) gets a record of their own; its day is their first day, so the
    // lesson-1 cards that look for "today" (the calculator card on the done screen) never take it for a fresh answer
    if (!S.pa) S.pa = { id: PA.id, day: isDayKey(S.firstDay) ? S.firstDay : dayKey(), amount: null, goal: null, goalDay: null, checked: null, n: 0, log: [] };
    if (!Array.isArray(S.pa.log)) S.pa.log = [];
    return S.pa;
  }
  function mmLog() { return S.pa && Array.isArray(S.pa.log) ? S.pa.log : []; }
  function mmToday() { var t = dayKey(); return mmLog().filter(function (e) { return e.d === t; })[0] || null; }
  function mmAdd(k, ok) {
    if (!MM.enabled) return;
    var p = mmPa(), t = dayKey();
    p.log = p.log.filter(function (e) { return e.d !== t; }).concat([{ d: t, k: Math.max(0, Math.round(+k || 0)), ok: !!ok }]).slice(-60);
    save();
  }
  function mmSum() {
    var n = Math.max(1, +MM.days || 7), t = dayKey(), w = { k: 0, days: 0, all: 0, allDays: 0 };
    mmLog().forEach(function (e) {
      var b = daysBetween(e.d, t);
      if (!e.ok || b < 0) return;
      w.all += e.k; w.allDays++;
      if (b < n) { w.k += e.k; w.days++; }
    });
    return w;
  }
  var mmShownIn = {};
  // 0.70 (Jonathan, 20.12: two lessons in a day asked twice): the card asks on ONE done screen a day. A later done screen
  // of that day shows only a number that exists by then, with no question; with no number yet it shows no card at all.
  var MM_ASK_KEY = 'dribit.mmAsk.v1', mmAsk = { day: null, s: null };
  function mmAskedBefore() {
    var t = dayKey();
    if (mmAsk.day !== t) { try { if (localStorage.getItem(MM_ASK_KEY) === t) mmAsk = { day: t, s: null }; } catch (e) { /* ignore */ } }
    return mmAsk.day === t && mmAsk.s !== session;
  }
  function mmAskMark() {
    if (mmAsk.day === dayKey()) return;
    mmAsk = { day: dayKey(), s: session };
    try { localStorage.setItem(MM_ASK_KEY, mmAsk.day); } catch (e) { /* ignore */ }
  }
  function moneyCard(place) {
    if (!mmOn() || !returner()) return '';
    var a = mmAmount(), w = mmSum(), td = mmToday(), done = place === 'done';
    if (!done && !w.allDays) return ''; // home shows the number only once there is one
    var again = done && mmAskedBefore();
    if (again && (a == null || !w.allDays)) return ''; // nothing new to say on the second lesson of the day
    var asks = done && !again && !td && (a == null || !paGoalDue());
    var key = done ? session : dayKey(); // once per done screen, once a day on home
    if (mmShownIn[place] !== key) {
      mmShownIn[place] = key;
      track('money_metric_shown', { place: place, has_amount: a != null, zero: a === 0, days_week: w.days, days_all: w.allDays, asked: asks, again: again });
      if (w.allDays) valueMoment('money_metric', { place: place });
    }
    if (done && !again) mmAskMark();
    var head = function (big, sub) {
      return '<div class="mm-head"><span class="rc-ic">' + ICON.piggy + '</span><span class="fdg-txt"><span class="eyebrow">' + esc(MM.eyebrow || 'הכסף שנשאר אצלך') + '</span>' +
        '<b>' + big + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</span></div>';
    };
    if (a == null) {
      if (!done) return '';
      // nothing known yet: the question of lesson 1, once, right here
      return '<div class="card tight money-card ask">' + head('כמה הולך לך ביום על בזבוזים?', 'שק"ם, קפה, חטיף. בערך. מכאן נספור כמה נשאר אצלך כל שבוע.') +
        '<div class="mm-amounts">' + PA.amounts.map(function (v) { return '<button class="chip-btn" data-act="mm-amount" data-v="' + (+v) + '">' + shekels(+v) + '</button>'; }).join('') +
        (paZeroOn() ? '<button class="chip-btn" data-act="mm-amount" data-v="0">' + shekels(0) + '</button>' : '') + '</div>' +
        (PA.privacy ? '<p class="fine">' + ICON.lock + esc(PA.privacy) + '</p>' : '') + '</div>';
    }
    var zero = a === 0, big, sub;
    if (w.days) {
      big = zero ? 'השבוע: ' + plural(w.days, 'יום אחד', 'ימים') + ' בלי לקנות' : 'השבוע נשארו אצלך ' + shekels(w.k);
      sub = zero ? 'הכסף נשאר אצלך, כמו שאמרת.' : plural(w.days, 'יום אחד', 'ימים') + ' לפי היעד, מתוך ' + shekels(a) + ' ביום שאמרת. בקצב הזה: כ-' + shekels(paMonth(Math.round(w.k / w.days))) + ' בחודש.';
    } else if (w.allDays) {
      big = zero ? 'מאז שהתחלת: ' + plural(w.allDays, 'יום אחד', 'ימים') + ' בלי לקנות' : 'מאז שהתחלת נשארו אצלך ' + shekels(w.all);
      sub = 'השבוע עוד לא נספר יום. כל יום לפי היעד נכנס לכאן.';
    } else {
      big = zero ? 'אמרת שאתה לא קונה בכלל' : 'אמרת שהולך לך ' + shekels(a) + ' ביום על בזבוזים';
      sub = zero ? 'כל יום כזה נספר כאן.' : 'כל יום שנשאר מזה משהו אצלך נספר כאן, שבוע אחרי שבוע.';
    }
    var row = '';
    if (done && td) row = '<p class="mm-today">' + ICON.check + '<span>' + (td.ok ? (td.k > 0 ? 'היום: ' + plus(fmt(td.k)) + ' ₪ למדד' : 'היום נספר') : 'היום נספר. מחר יום חדש.') + '</span></p>';
    else if (done && !again && !paGoalDue()) { // yesterday's goal card on home asks the same question: one of them
      row = '<p class="mm-q">' + (zero ? 'וגם היום, עד עכשיו?' : 'והיום, עד עכשיו?') + '</p><div class="rate-btns mm-btns">' + (zero
        ? '<button class="chip-btn" data-act="mm-log" data-v="all">בלי לקנות</button><button class="chip-btn" data-act="mm-log" data-v="none">קניתי משהו</button>'
        : '<button class="chip-btn" data-act="mm-log" data-v="all">לא קניתי</button><button class="chip-btn" data-act="mm-log" data-v="half">חצי מהרגיל</button>' +
          '<button class="chip-btn" data-act="mm-log" data-v="none">כרגיל</button>') + '</div>';
    }
    return '<div class="card tight money-card' + (done ? '' : ' home') + '">' + head(big, sub) + row + '</div>';
  }
  function mmPatch() {
    var el = root.querySelector('.money-card');
    if (!el) return;
    var wrap = document.createElement('div'); wrap.innerHTML = moneyCard(el.classList.contains('home') ? 'home' : 'done');
    if (wrap.firstChild) el.replaceWith(wrap.firstChild); else el.remove();
  }
  function mmLogTap(v) {
    var a = mmAmount();
    if (a == null || ['all', 'half', 'none'].indexOf(v) < 0 || (a === 0 && v === 'half')) return;
    var k = v === 'all' ? a : v === 'half' ? Math.round(a / 2) : 0;
    mmAdd(k, v !== 'none');
    var w = mmSum();
    track('money_day_logged', { v: v, from: 'done', zero: a === 0, days_week: w.days, days_all: w.allDays });
    if (v !== 'none') { sfx.coin(); if (k > 0) toast(ICON.piggy + '<b>' + plus(fmt(k)) + ' ₪</b> נשארו אצלך היום', 'info', 2200); } else sfx.tap();
    mmPatch();
  }
  function mmAmountTap(v) {
    if (!(PA.amounts.map(Number).indexOf(v) >= 0 || (v === 0 && paZeroOn()))) return;
    var p = mmPa(); p.amount = v; save();
    track('money_amount_set', { from: 'done', zero: v === 0 }); // never the amount
    sfx.tap(); mmPatch();
  }
  // 3. "כלל ההד": an answer they already gave, back in their own shekels, in the first card of chosen lessons
  function echoVars(kind) {
    var a = mmAmount();
    if (kind === 'daily' || kind === 'growth') {
      if (!(a > 0)) return null;
      var half = paMonth(a / 2), yrs = +ECHO.growYears || 10, rate = (+ECHO.growRate || 10) / 100;
      return { daily: shekels(a), month: shekels(paMonth(a)), half: shekels(half), years: String(yrs), grow: shekels(roundShow(fv(0, half, rate, yrs))) };
    }
    if (kind === 'release') {
      if (!leftSoldier()) return null;
      var sp = leftSpan(leftState());
      if (!sp || sp.over || sp.dm == null) return null;
      return { release: (sp.dd ? sp.dd + ' ב' : '') + LEFT_MONTHS[sp.dm] + ' ' + sp.dy, left: sp.days && sp.days <= 60 ? leftDaysText(sp.days) : leftMonthsText(sp.months) }; // far away: months, not 692 days
    }
    return null;
  }
  function echoBox(st) {
    var s = session, l = s && s.lesson, e = l && ECHO.enabled && ECHO.lessons && ECHO.lessons[l.id];
    if (!e || s.mode !== 'lesson' || !returner() || st.n !== (+e.at || 0) || !e.text) return '';
    var v = echoVars(e.kind);
    if (!v) return '';
    if (!s.echoShown) { s.echoShown = true; track('echo_shown', { lesson_id: l.id, kind: e.kind }); valueMoment('echo', { lesson_id: l.id, kind: e.kind }); }
    var html = esc(e.text).replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; });
    return '<div class="echo"><span class="eyebrow">' + ICON.target + 'אצלך</span><p>' + html + '</p></div>';
  }
  // ---------- 0.33: from the done screen straight to the next lesson ----------
  // The first lessons lead on to the next one. After lesson 1 the status question comes in between (it picks lesson 2).
  var CHAIN = CFG.chain || { upTo: 0 }, chainPending = false;
  function chainNext(s) {
    if (!s || s.mode !== 'lesson' || !s.firstTime || !(CHAIN.upTo > 0) || doneCount() >= CHAIN.upTo || !enCanStart()) return false;
    if (!S.status) return true;
    var nx = currentLesson();
    return !!nx && nx.id !== s.lesson.id && shown(nx);
  }
  function chainGo(from) {
    session = null;
    if (!S.status) { if (statusLate()) statusAsk(from); else { chainPending = true; setView('home'); } return; } // the status question, then the next lesson
    chainStart(from);
  }
  // 0.76: the status question as a screen of its own, right before the lesson it picks
  function statusLate() { return !!TM.statusLate; }
  // "the first lesson and the status question are behind": the install and reminder popups over home waited for that.
  // With the status question at the second lesson, they wait for the first finished lesson, as they did in practice.
  function pastStatus() { return !!S.status || (statusLate() && doneCount() > 0); }
  var statusWant = null; // the lesson that was asked for when the question came up
  function statusAsk(from, id) {
    chainPending = true;
    statusWant = id || null;
    session = null;
    track('status_asked', { from: from || null, lessons_done: doneCount(), day_n: isDayKey(S.firstDay) ? daysBetween(S.firstDay, dayKey()) : null });
    setView('status');
  }
  function chainStart(from) {
    var nx = currentLesson();
    if (!nx || !shown(nx) || !enCanStart()) { setView('home'); return; }
    startFrom = from; startLesson(nx.id); startFrom = null;
  }
  // ---------- 0.33: the reminder ask when leaving the done screen ----------
  // Many who finished lesson 1 never saw the notifications popup: over home it waited behind the tour and
  // the tools and colors intros (one popup per open), and on iPhone in Safari there is nothing to ask before installing.
  // Now the button that leaves the done screen asks first, once a day, while reminders are off: notifications where they
  // work, "add to the home screen" on iPhone in Safari, and "open in the browser" inside Instagram or TikTok.
  var DONE_ASK_KEY = 'dribit.doneAsk.v1', doneThen = null;
  function doneAskState() {
    if (!lessonLike() || IN_FRAME) return null; // 0.88: also after the calculator path's three questions
    try { if (localStorage.getItem(DONE_ASK_KEY) === dayKey()) return null; } catch (e) { return null; }
    if (IN_APP_BROWSER && !IS_NATIVE) return 'browser';
    if (pushBusy || notifRefused() || !remAskReady()) return null;
    var st = pushState();
    if (st === 'off') return notifAskRest() ? null : 'off';
    if (st === 'install' && canInstall() && !S.installHidden && !S.giftPending) return 'install';
    return null;
  }
  function doneAsk(then) {
    var st = doneAskState();
    doneThen = null;
    if (!st) { then(); return; }
    doneThen = then;
    openAsked = true; // no second popup over home in this open
    try { localStorage.setItem(DONE_ASK_KEY, dayKey()); } catch (e) { /* ignore */ }
    var skip = '<button class="btn text" data-act="done-ask-skip" data-v="' + st + '">' + (st === 'browser' ? 'להמשיך כאן' : 'לא עכשיו') + '</button>';
    if (st === 'browser') {
      track('inapp_prompt_shown', { placement: 'done', in_app: IN_APP, lessons_done: doneCount() });
      openSheet('<div class="ask-ic">' + ICON.ext + '</div><h3>לשמור את ההתקדמות</h3>' +
        '<p class="lead">פתחת את ' + esc(CFG.appName) + ' בתוך ' + IAB_NAME + '. בדפדפן ההתקדמות נשמרת' + (IS_IOS ? '.' : ', ומשם אפשר להוסיף את האפליקציה למסך הבית ולקבל תזכורת יומית.') + '</p>' +
        '<button class="btn gold" data-act="open-browser" data-from="done_ask">' + ICON.ext + 'לפתוח בדפדפן</button>' + skip);
      return;
    }
    var pv = st === 'off' && remAskGroup() === 'preview' ? remPreviewItem() : null; // 0.60: the B side shows tomorrow's reminder
    track('push_popup_shown', { state: st, placement: 'done', n: askCount('notif'), lessons_done: doneCount(), goal_set: !!(session.paGoal && paGoal(session.paGoal)),
      preview_kind: pv ? pv.kind : null });
    openSheet('<div class="ask-ic">' + ICON.bell + '</div>' + (st === 'install'
      ? '<h3>תזכורת יומית באייפון</h3><p class="lead">באייפון התראות עובדות רק מהאפליקציה שבמסך הבית. מוסיפים אותה פעם אחת, וההתקדמות עוברת לשם לבד.</p>' +
        '<button class="btn gold" data-act="install" data-placement="done_ask">' + ICON.addHome + 'איך מוסיפים</button>'
      // 0.50: with a goal for tomorrow, the ask opens with it (on the iPhone app tomorrow evening's reminder names the goal)
      : pv ? '<h3>' + esc(RAT.title) + '</h3>' + remPreviewHtml(pv) +
        '<p class="lead">' + (remPickText() || (IS_NATIVE ? 'עד שתי הודעות ביום, בבוקר ו' + remEve().w : 'הודעה אחת בערב')) + ', רק בימים שעוד לא עשית שיעור. ' + esc(RAT.off) + '</p>' +
        (S.share || IS_NATIVE ? '' : '<p class="fine">התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.</p>') +
        '<button class="btn gold" data-act="done-ask-on">' + ICON.bell + 'להדליק תזכורת</button>'
      : '<h3>להדליק תזכורת יומית?</h3><p class="lead">' + (session.paGoal && paGoal(session.paGoal) ? 'מחר בודקים איך הלך עם היעד שלך. ' : '') +
        (remPickText() || (IS_NATIVE ? 'שתי הודעות קצרות ביום, בבוקר ו' + remEve().w : 'הודעה קצרה אחת בערב')) + ', רק בימים שעוד לא עשית שיעור. ככה הרצף לא נשבר.</p>' +
        (S.share || IS_NATIVE ? '' : '<p class="fine">התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.</p>') +
        '<button class="btn gold" data-act="done-ask-on">' + ICON.bell + 'להדליק תזכורת</button>') + skip);
  }
  function doneAskGo() { var t = doneThen; doneThen = null; if (t) t(); }
  // ---------- 0.60: the reminder ask as an A/B test ----------
  // Half the people (sticky by
  // their anonymous id, config.reminderAskTest, a salt of its own so it does not follow the 0.59 answer-effects groups)
  // get 'preview': instead of a question about a reminder, the reminder itself as it will arrive tomorrow (their goal,
  // their streak or their next lesson by name, from the same reminderPersonal() the phone will use), and a line that one
  // tap in the profile turns it off. The other half keep the ask as it was ('base'), so 0.56.0 can still be read on them.
  // Only the day-0 asks change (after the goal, and on leaving the done screen); the popup over home is the same for all.
  // Every event carries rem_ask = 'preview' | 'base'. ?remask=preview or ?remask=base pins this device (for checking);
  // team devices see 'preview' unless pinned.
  var RAT = { title: 'ככה תיראה התזכורת שלך מחר', off: 'מכבים בלחיצה אחת בפרופיל.' };
  var remAskCached = null;
  function remAskGroup() {
    if (remAskCached) return remAskCached;
    var pin = null;
    try {
      var m = /[?&]remask=(preview|base)\b/.exec(location.search || '');
      if (m) localStorage.setItem('dribit-remask', m[1]);
      pin = localStorage.getItem('dribit-remask');
    } catch (e) { /* private mode */ }
    if (pin === 'preview' || pin === 'base') return (remAskCached = pin);
    var RATC = CFG.reminderAskTest || {};
    if (!RATC.enabled) return (remAskCached = 'base');
    if (S.team) return 'preview'; // not cached: the team mark can be switched off
    if (!S.uid) return 'base';
    var k = String(S.uid) + ':' + (RATC.key || 'rem1'), h = 2166136261;
    for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (remAskCached = (h % 1000) / 1000 < (RATC.share != null ? +RATC.share : 0.5) ? 'preview' : 'base');
  }
  // tomorrow's reminder, written now: with a goal for tomorrow, the afternoon one that asks about it; otherwise the
  // morning one (the streak, or the next lesson by name). null = nothing to show (then the old ask is shown)
  function remPreviewItem() {
    try {
      var d = new Date(), goal = !!(S.pa && S.pa.goal && !S.pa.checked && S.pa.goalDay === dayKey());
      var at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, goal ? 17 : 9, 30, 0, 0).getTime();
      var r = reminderPersonal([{ id: 'preview', day: 1, slot: goal ? 1 : 0, at: at }]);
      return r && r[0] && r[0].body ? r[0] : null;
    } catch (e) { return null; }
  }
  function remPreviewHtml(it) {
    var when = IS_NATIVE ? (it.kind === 'goal' ? 'מחר ' + remEve().w : 'מחר בבוקר') : 'מחר בערב';
    return '<div class="rem-preview" aria-label="' + esc('התזכורת של ' + when + ': ' + it.title + '. ' + it.body) + '" role="img">' +
      '<img class="rp-ic" src="icons/icon-192.png" alt="" width="38" height="38">' +
      '<div class="rp-txt"><span class="rp-top"><span>' + esc(CFG.appName) + '</span><span>' + when + '</span></span>' +
      (it.title && it.title !== CFG.appName ? '<b>' + esc(it.title) + '</b>' : '') + '<span class="rp-body">' + esc(it.body) + '</span></div></div>';
  }
  // 0.17 (30.10, "קודם כל ליצור הוק"): the done screen names the next lesson, so there is something to come back for.
  // Only when a next lesson exists and it is not the one just finished.
  // 0.86.3: the next lesson is named by the question it answers (config.nextQuestion, the questions themselves are
  // config.reminders.lessonHooks, the same ones the reminders ask), so there is something to come back for
  function nextQuestion(nx) { return (CFG.nextQuestion || {}).enabled && nx && RCFG.lessonHooks && RCFG.lessonHooks[nx.id] || ''; }
  function nextQuestionSeen(s, nx) {
    if (s.nextqShown) return;
    s.nextqShown = true; track('next_question_shown', { lesson_id: s.lesson.id, next_lesson_id: nx.id, lessons_done: doneCount() });
  }
  function nextUpCard(l) {
    var nx = currentLesson();
    if (!nx || (l && nx.id === l.id)) return '';
    var q = nextQuestion(nx);
    var teaser = q ? '' : nx.what; // 0.19: no guess questions any more, so the lesson's own line
    return '<div class="next-up u' + esc(nx.unit.id) + '"><span class="eyebrow">השיעור הבא</span><b>' + esc(q || nx.title) + '</b>' +
      (teaser ? '<span class="nu-teaser">' + esc(teaser) + '</span>' : '') + '</div>';
  }

  // ---------- Missions ----------
  function missionCard(l, big) {
    var m = l.mission, ms = missionState(l.id);
    var stepsDone = ms.steps.filter(Boolean).length;
    return '<button class="mission-card' + (ms.done ? ' done' : '') + (big ? ' big' : '') + '" data-act="mission" data-id="' + esc(l.id) + '">' +
      '<span class="m-ic">' + (ms.done ? ICON.check : ICON.target) + '</span>' +
      '<span class="m-txt"><span class="eyebrow">' + (big ? 'המשימה של השיעור' : esc(l.title)) + '</span>' +
      '<b>' + esc(m.title) + '</b>' +
      '<span class="m-meta">' + ICON.clock + (m.minutes || 10) + ' דק׳' +
        (ms.done ? ' · בוצע' : ' · ' + plus(P.mission) + ' נקודות' + (m.steps.length && stepsDone ? ' · ' + stepsDone + '/' + m.steps.length + ' שלבים' : '')) + '</span></span>' +
      ICON.chevron + '</button>';
  }

  function missionSheet(id) {
    var l = BY_ID[id], m = l.mission, ms = missionState(id);
    var steps = m.steps.map(function (s, i) {
      return '<li><label class="m-step" for="ms-' + esc(id) + '-' + i + '"><input type="checkbox" id="ms-' + esc(id) + '-' + i + '" data-act="mstep" data-id="' + esc(id) + '" data-i="' + i + '"' +
        (ms.steps[i] || ms.done ? ' checked' : '') + (ms.done ? ' disabled' : '') + '><span>' + esc(s) + '</span></label></li>';
    }).join('');
    var all = m.steps.every(function (_, i) { return ms.steps[i]; });
    var mins = m.minutes || 10;
    openSheet('<div class="eyebrow">משימה · ' + esc(l.title) + ' · ' + ICON.clock + (mins === 1 ? 'דקה' : mins + ' דקות') + '</div>' +
      '<h3>' + esc(m.title) + '</h3>' +
      (m.why ? '<p class="lead">' + esc(m.why) + '</p>' : '') +
      (steps ? '<ol class="m-steps">' + steps + '</ol>' : '') +
      (m.done ? '<p class="m-done-note">' + ICON.trophy + '<span>' + esc(m.done) + '</span></p>' : '') +
      (ms.done ? '<button class="btn ghost" data-act="close-sheet">המשימה בוצעה</button>'
        : '<button class="btn gold" data-act="mission-done" data-id="' + esc(id) + '"' + (all ? '' : ' disabled') + '>' + (all ? 'סיימתי את המשימה · ' + plus(P.mission) : 'מסמנים את כל השלבים כדי לסיים') + '</button>' +
          '<button class="btn text" data-act="close-sheet">אעשה אחר כך</button>'), 'tall');
  }

  // ---------- Daily check (config.dailyChecks, 0.13) ----------
  // Jonathan (25.10, "תשפר לי את ה-MVP לפי מה שדיברנו"): a reason to come back tomorrow that is not another question.
  // One short check on the phone each day, about money that leaks; after it, the card says what opens tomorrow.
  var DC = CFG.dailyChecks || { enabled: false, list: [] };
  function checksOn() { return !!(DC.enabled && DC.list && DC.list.length); }
  function checkList() {
    return (DC.list || []).filter(function (c) { return c && okKey(c.id) && c.title && Array.isArray(c.steps) && visible(c); });
  }
  function checkInfo(id) { return checkList().filter(function (c) { return c.id === id; })[0] || null; }
  function checkDone(id) { return isDayKey(S.checks.done[id]); }
  function checksDoneCount() { return checkList().filter(function (c) { return checkDone(c.id); }).length; }
  function nextCheck() { return checkList().filter(function (c) { return !checkDone(c.id); })[0] || null; }
  // open = today's check waits; tomorrow = the first one opens tomorrow; done = today's is done (next = tomorrow's)
  function checkToday() {
    if (!checksOn() || !doneCount()) return null;
    var today = dayKey(), nx = nextCheck();
    var did = checkList().filter(function (c) { return S.checks.done[c.id] === today; })[0];
    if (did) return { state: 'done', check: did, next: nx };
    if (!nx) return null;
    if (S.checks.start && S.checks.start >= today) return { state: 'tomorrow', next: nx };
    return { state: 'open', check: nx };
  }
  function checkMins(c) { var m = Math.max(1, Math.round(+c.minutes || 2)); return m === 1 ? 'דקה' : m + ' דקות'; }
  function checkCard(from) {
    var t = checkToday();
    if (!t) return '';
    if (t.state === 'open') {
      return '<button class="mission-card big daily-check" data-act="dcheck" data-id="' + esc(t.check.id) + '" data-from="' + from + '">' +
        '<span class="m-ic">' + ICON.shieldCheck + '</span>' +
        '<span class="m-txt"><span class="eyebrow">הבדיקה של היום</span><b>' + esc(t.check.title) + '</b>' +
        '<span class="m-meta">' + ICON.clock + checkMins(t.check) + ' · ' + plus(P.mission) + ' נקודות · שומרת על הרצף</span></span>' + ICON.chevron + '</button>';
    }
    if (t.state === 'tomorrow') {
      return '<p class="check-next">' + ICON.clock + '<span>מחר נפתחת הבדיקה היומית הראשונה: <b>' + esc(t.next.title) + '</b>. ' +
        checkMins(t.next) + ' בטלפון, ' + plus(P.mission) + ' נקודות, והיא שומרת על הרצף.</span></p>';
    }
    return '<p class="check-next done">' + ICON.check + '<span><b>עשית את הבדיקה של היום.</b> ' +
      (t.next ? 'מחר נפתחת: ' + esc(t.next.title) + '.' : 'סיימת את כל הבדיקות היומיות. כל הכבוד.') + '</span></p>';
  }
  function checkSheet(id, from) {
    var c = checkInfo(id), t = checkToday();
    if (!c) return;
    var open = !!(t && t.state === 'open' && t.check.id === id);
    track('daily_check_opened', { check_id: id, n: checksDoneCount() + 1, from: from || view });
    openSheet('<div class="eyebrow">הבדיקה של היום · ' + ICON.clock + checkMins(c) + '</div>' +
      '<h3>' + esc(c.title) + '</h3>' +
      (c.why ? '<p class="lead">' + esc(c.why) + '</p>' : '') +
      '<ol class="m-steps check-steps">' + c.steps.map(function (x) { return '<li><span>' + esc(x) + '</span></li>'; }).join('') + '</ol>' +
      (c.done ? '<p class="m-done-note">' + ICON.trophy + '<span>' + esc(c.done) + '</span></p>' : '') +
      (open ? '<button class="btn gold" data-act="dcheck-done" data-id="' + esc(id) + '">עשיתי את זה · ' + plus(P.mission) + '</button>' +
          '<button class="btn text" data-act="close-sheet">אעשה אחר כך</button>'
        : '<button class="btn ghost" data-act="close-sheet">סגירה</button>'), 'tall');
  }
  function checkDoneNow(id) {
    var t = checkToday();
    if (!t || t.state !== 'open' || t.check.id !== id) return;
    var before = levelIndex(S.xp);
    S.checks.done[id] = dayKey();
    var grant = awardXp(P.mission);
    save();
    var n = checksDoneCount(), nx = nextCheck();
    track('daily_check_done', { check_id: id, n: n, streak: currentStreak(), $set: { daily_checks_done: n } });
    closeSheet(true);
    render();
    if (levelIndex(S.xp) > before) {
      toolsUnlocked(toolsCrossed(before, levelIndex(S.xp)), 'level_up'); skinsLevelUp(before, levelIndex(S.xp)); save();
      track('level_up', levelUpProps(grant, before));
      levelUpSheet(grant, before); return;
    }
    sfx.done();
    confetti();
    var st = currentStreak();
    openSheet('<h3>בדיקה בוצעה</h3><p class="lead">' + plus(P.mission) + ' נקודות' + (st > 1 ? ', והרצף שלך: ' + plural(st, 'יום אחד', 'ימים') : '') + '.</p>' +
      (nx ? '<p class="check-next">' + ICON.clock + '<span>מחר נפתחת: <b>' + esc(nx.title) + '</b></span></p>' : '<p class="fine">סיימת את כל הבדיקות היומיות.</p>') +
      '<button class="btn" data-act="close-sheet">יופי</button>');
  }

  function renderMissions() {
    var done = LESSONS.filter(function (l) { return isDone(l.id); });
    var open = done.filter(function (l) { return !missionState(l.id).done; });
    var closed = done.filter(function (l) { return missionState(l.id).done; });
    var html = '<div class="page"><h1>משימות</h1><p class="sub">כל שיעור נגמר במשימה קצרה בעולם האמיתי. כאן הידע הופך לכסף שנשאר אצלך.</p>' + checkCard('missions');
    if (!done.length) {
      html += '<div class="card">' + img('empty', 'empty-art') + '<p class="empty">המשימה הראשונה נפתחת בסוף השיעור הראשון.</p>' +
        '<button class="btn" data-act="nav" data-to="home">לשיעור הראשון</button></div>';
      return html + '</div>';
    }
    html += '<div class="m-summary"><b>' + closed.length + '/' + done.length + '</b><span>משימות בוצעו</span><span class="bar"><i style="width:' + fillPct(closed.length / done.length) + '%"></i></span></div>';
    if (open.length) html += '<h2 class="sec">מחכות לך</h2><div class="m-list">' + open.map(function (l) { return missionCard(l); }).join('') + '</div>';
    if (closed.length) html += '<h2 class="sec">בוצעו</h2><div class="m-list">' + closed.map(function (l) { return missionCard(l); }).join('') + '</div>';
    return html + '</div>';
  }

  // ---------- Notes (reread a finished lesson) ----------
  function renderNotes(l) {
    var seen = Object.create(null);
    var screens = l.vScreens.map(function (s) {
      return '<article class="explain-card flat' + (s.pic ? ' has-pic' : '') + '">' + picHtml(s) + '<h2>' + esc(s.title) + '</h2>' + screenText(s, seen) +
        (s.type === 'calculator' ? '<button class="btn ghost" data-act="calc-open" data-from="notes">לפתוח את המחשבון</button>'
          : screenBox(s, seen)) + '</article>';
    }).join('');
    return '<div class="notes u' + l.unit.id + '"><div class="player-top gutter"><button class="icon-btn" data-act="notes-close" aria-label="חזרה">' + ICON.back + '</button>' +
      '<div class="notes-title"><span class="eyebrow">' + lessonWhere(l) + '</span><b>' + esc(l.title) + '</b></div></div>' +
      '<div class="stage gutter">' + screens +
      '<div class="takeaway remember"><div class="eyebrow">משפט לזכור</div><p>' + esc(l.remember) + '</p></div>' +
      (MISSIONS_ON ? missionCard(l, true) : '') + notesSources(l) +
      (l.source ? '<p class="source">מקורות: ' + esc(l.source) + '</p>' : '') +
      legalLine(false) +
      '<button class="btn" data-act="restart" data-id="' + esc(l.id) + '">לתרגל את השיעור שוב</button></div></div>';
  }

  // the official pages behind this lesson's questions, each once
  // the lesson's official pages, each page once (several glossary entries of one page share a link)
  function notesSources(l) {
    var pages = Object.create(null), order = [];
    l.vQuestions.forEach(function (q) {
      var x = srcOf(q);
      if (!x) return;
      var g = pages[x.url];
      if (!g) { g = pages[x.url] = { q: q, keys: [] }; order.push(x.url); }
      if (g.keys.indexOf(q.src) < 0) g.keys.push(q.src);
    });
    var links = order.map(function (u) { var g = pages[u]; return srcLink(g.q, 'notes', l.id, g.keys.length > 1); });
    return links.length ? '<div class="src-list"><h2 class="sec">לבדוק במקור</h2>' + links.join('') + '</div>' : '';
  }

  // the cards already shown in this lesson (in a flow lesson, the later ones are still a surprise)
  function seenScreens() {
    var l = session.lesson;
    if (!l.flow) return l.vScreens;
    var out = [];
    session.steps.slice(0, session.idx).forEach(function (x) { if (x.kind === 'screen' && out.indexOf(x.s) < 0) out.push(x.s); });
    return out;
  }
  function peekSheet() {
    var l = session.lesson;
    var screens = seenScreens().map(function (s) {
      return '<div class="peek-item"><b>' + esc(s.title) + '</b>' + (s.lead ? '<p class="lead-line">' + esc(s.lead) + '</p>' : '') + '<p>' + esc(s.body) + '</p>' +
        (s.example ? '<p class="ex">' + (s.exampleLabel ? '<b>' + esc(s.exampleLabel) + ': </b>' : '') + esc(s.example) + '</p>' : '') + '</div>';
    }).join('');
    openSheet('<div class="eyebrow">' + esc(l.title) + '</div><h3>ההסברים של השיעור</h3>' + screens + '<button class="btn" data-act="close-sheet">חזרה לשאלה</button>', 'tall');
  }

  function quitSheet() {
    var lesson = session.mode === 'lesson';
    // 0.88: the calculator path's three questions are neither a saved lesson nor a practice, so their window says neither
    openSheet('<h3>' + (lesson ? 'לצאת מהשיעור?' : 'לצאת?') + '</h3>' + (session.mode === 'calc' ? '' : '<p class="lead">' +
      (lesson ? 'ההתקדמות נשמרת. בפעם הבאה ממשיכים מאותו מסך.' : session.mode === 'repair' || session.mode === 'skip' ? 'המבחן לא יישמר, ואפשר להתחיל אותו שוב.' : 'התרגול הזה לא יישמר.') + '</p>') +
      '<div class="row"><button class="btn" data-act="close-sheet">להמשיך ללמוד</button>' +
      '<button class="btn ghost" data-act="quit-confirm">לצאת</button></div>' +
      (lesson && cpEntryDue() ? cpEntryHtml('exit') : '')); // 0.88: the calculator path's way in, for whoever leaves lesson 1 to look for the calculator
  }

  // ---------- 0.88: the calculator path, as an A/B test (config.calcPathTest; its texts are config.calcPath) ----------
  // Jonathan, 30.12 ("לאשר ולבנות כבוי"), after the round-2 research on next-day return and the three-way debate that
  // followed it. In the wave of 28.12, 151 of 201 people who left lesson 1 opened the calculator within a minute, and
  // people who reached the calculator before finishing a lesson came back the next day at 8% (20 of 257). So for the
  // 'path' arm the calculator is a way in, not a way out:
  // 1. One line, "באת לחשב את מענק השחרור? לחשב עכשיו", on the first question of the first open and in lesson 1's exit
  //    window. Nothing else changes for people who do not tap it, and the calculator in the tools tab is untouched.
  // 2. The calculator's own sheet, with one way forward pinned under it ("להמשיך"). The share button steps under the
  //    result, and the question about the grant, the line to the deposit lesson and the tool links are left out.
  // 3. Three existing questions (deposit Q09, grant 2.2-q5 and 2.2-q6) with the person's own sums, as guesses: a miss is
  //    never a mistake, the question's own card follows it, and none comes back. A session of its own (mode 'calc')
  //    with a lesson object made for it, so the lesson player draws it; it is no lesson: nothing is marked done, no
  //    battery, no lesson_started or lesson_completed. Its points and its day in the streak are real.
  // 4. The hour for tomorrow (the iPhone app) or the yes or no question (the web), then "נתראה מחר" with the promise:
  //    their grant, a year in the checking account or a year where it earns interest.
  // 5. The next day the day's first reminder says so, the app opens on lesson 1, and lesson 1's first question and the
  //    card behind it speak of their own grant (cpPersonal). From there on the lesson and the path are the usual ones.
  // The grant and the deposit stay on the device (S.cp): events carry bands only, and the reminder's words are not kept.
  // Events: calc_path_offered / _tapped (place: first | exit), calc_path_result, calc_path_started, question_answered and
  // step_viewed with mode 'calc', calc_path_completed, calc_path_exited, calc_path_return; lesson_started and
  // lesson_completed of lesson 1 carry calc_sum: true when it spoke of the person's sum. Every event carries calc: path | base.
  var CP = (function () {
    var c = CFG.calcPath, ok = function (x) { return isRec(x); };
    return ok(c) && typeof c.lesson === 'string' && Array.isArray(c.questions) && c.questions.length && c.questions.every(function (q) {
      return ok(q) && okWord(q.id) && Array.isArray(q.options) && q.options.length > 1 && Array.isArray(q.feedback) && q.feedback.length === q.options.length && q.options[q.correctIndex] != null;
    }) && ok(c.entry) && ok(c.next) && ok(c.time) && ok(c.seeYou) && ok(c.reminder) && ok(c.tomorrow) ? c : null;
  })();
  var cpPlace = null, cpSaw = {}, cpResultSent = false;
  function cpL1() { var l = CP ? BY_ID[CP.lesson] : null; return l && shown(l) ? l : null; }
  // this device is in the 'path' arm, and the path can run here
  function cpOn() { return !!(CP && abArm('calc') === 'path' && calcEnabled() && !IN_FRAME && cpL1()); }
  function cpSums() { var c = S.cp; return CP && c && c.g > 0 && c.p > 0 ? c : null; }
  // the path was finished and lesson 1 still waits: what "נתראה מחר" promised is owed (whatever happened to the switch since)
  function cpOwed() { var c = cpSums(), l = cpL1(); return c && c.done && l && !isDone(l.id) ? c : null; }
  // {grant} and {deposit} in a text: the sums as plain text ("21,600 ₪"), the way the lessons write them
  function cpText(t, c, more) {
    return String(t || '').replace(/\{(\w+)\}/g, function (m, k) { return k === 'grant' ? fmt(c.g) + ' ₪' : k === 'deposit' ? fmt(c.p) + ' ₪' : more && more[k] != null ? more[k] : m; });
  }
  function lessonLike(s) { s = s || session; return !!s && (s.mode === 'lesson' || s.mode === 'calc'); }
  // --- 1. the line that opens it ---
  function cpEntryDue() {
    var l = cpL1(), at = !!(l && session && session.mode === 'lesson' && session.lesson === l && !doneCount() && !(S.cp && S.cp.done));
    if (at && CP && calcEnabled() && !IN_FRAME) abSeen('calc'); // 0.90: both groups are "exposed" at the place where the 'path' group sees the line
    return at && cpOn();
  }
  // place: 'first' (the first question of the first open) | 'exit' (lesson 1's exit window)
  function cpEntryHtml(place) {
    var E = CP.entry;
    if (!cpSaw[place]) { cpSaw[place] = true; track('calc_path_offered', { place: place, lessons_done: doneCount(), has_estimate: !!(S.calc && S.calc.type) }); }
    return '<p class="calc-in">' + (E.pic ? '<img src="' + picSrc(E.pic) + '" alt="">' : '') + '<span>' + esc(E.text) + '</span> ' +
      '<button class="link" data-act="cp-open" data-v="' + place + '">' + esc(E.link) + '</button></p>';
  }
  function cpOpen(place) {
    if (!cpOn()) return;
    cpPlace = place === 'exit' ? 'exit' : 'first';
    sfx.tap();
    // the first screen was acted on. No lesson was started by it: a lesson the first open put there stays "held"
    if (onStartScreen()) { startEnded = true; track('start_screen_tapped', { seconds: startSecs(), taps: startTaps, from: 'calc_path', screen: startScreenName() }); }
    track('calc_path_tapped', { place: cpPlace, lessons_done: doneCount(), has_estimate: !!(S.calc && S.calc.type) });
    cpResultSent = false;
    calcSheet('calc_path');
    cpNextSync();
  }
  // --- 2. the calculator, with the way on under it ---
  function cpCalc() { return calcFrom === 'calc_path' && cpOn(); }
  function cpEst() { var est = cpCalc() ? calcEstimate(S.calc && calcState()) : null; return est && est.grant > 0 && est.pikadon > 0 ? est : null; }
  function cpNextHtml() {
    var est = cpEst();
    return est ? '<div class="calc-next"><p>' + esc(cpText(CP.next.text, { g: est.grant, p: est.pikadon })) + '</p><button class="btn" data-act="cp-go">' + esc(CP.next.button) + '</button></div>' : '';
  }
  // after the calculator was drawn again (calcRefresh): the line under it follows the new sums, or leaves with them
  function cpNextSync() {
    var sh = document.querySelector('#sheet .sheet'), old = sh && sh.querySelector('.calc-next'), html = sh ? cpNextHtml() : '';
    if (!sh) return;
    if (old && html) old.outerHTML = html; else if (old) old.remove(); else if (html) sh.insertAdjacentHTML('beforeend', html);
    if (html && !old) requestAnimationFrame(function () { cpShowResult(sh); });
    if (html && !cpResultSent) {
      var est = cpEst();
      cpResultSent = true;
      track('calc_path_result', { place: cpPlace, service_type: calcState().type, months_band: monthsBand(est.months), grant_band: calcBand(est.grant), pikadon_band: calcBand(est.pikadon) });
    }
  }
  // on a short screen the line would stand over the grant it speaks of ("ועוד ... בפיקדון"), so when the line arrives
  // the sheet moves just enough for the grant and the sentence under it to show above the line
  function cpShowResult(sh) {
    var sum = sh.querySelector('.calc-result .cr-sum'), nx = sh.querySelector('.calc-next');
    if (!sum || !nx) return;
    var over = (sum.nextElementSibling || sum).getBoundingClientRect().bottom + 36 - nx.getBoundingClientRect().top; // 36: clear of the line's soft edge
    if (over <= 0) return;
    try { sh.scrollBy({ top: over, behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { sh.scrollTop += over; }
  }
  // --- 3. the three questions ---
  // the lesson object the player draws them from: the questions with the person's sums, and behind each one its card
  function cpLesson(c) {
    var base = cpL1(), screens = [], qs = [];
    CP.questions.forEach(function (x, i) {
      var from = Array.isArray(x.card) ? BY_ID[x.card[0]] : null, card = null, at = null;
      if (from) from.screens.forEach(function (sc) { if (!card && sc.id === x.card[1] && visible(sc)) card = sc; });
      if (card) {
        var cc = {};
        Object.keys(card).forEach(function (k) { cc[k] = card[k]; });
        at = 'cp-c' + (i + 1); cc.id = at; cc.f2on = true;
        screens.push(cc);
      }
      var fb = x.feedback.map(function (t) { return cpText(t, c); });
      var q = { id: x.id, type: 'multipleChoice', scenario: x.scenario ? cpText(x.scenario, c) : undefined, prompt: cpText(x.prompt, c),
        options: x.options.map(function (t) { return cpText(t, c); }), correctIndex: x.correctIndex, feedback: fb, explanation: fb[x.correctIndex],
        src: x.src, at: at, pre: true, f2on: true, lessonId: 'calc_path' };
      qs.push(q);
      QUESTIONS[q.id] = q; // so a run that was put away comes back (unpackSteps)
    });
    return { id: 'calc_path', title: CP.title, unit: base.unit, flow: true, f2on: true, screens: screens, vScreens: screens, questions: qs, vQuestions: qs };
  }
  function cpStart() {
    var est = cpEst();
    if (!est) return;
    var c = { day: dayKey(), g: est.grant, p: est.pikadon, done: false }, l = cpLesson(c);
    // the lesson under the calculator steps aside: one that was started is saved where it stopped (lesson_exited, reason
    // 'calc_path'), one that only the first open put there stays as it was
    if (session && view === 'lesson') leaveSession('calc_path');
    S.cp = c; save();
    session = newSession('calc', l, l.vQuestions.map(function (q) { return buildQuestionStep(q); }));
    session.from = cpPlace;
    sfx.tap();
    track('calc_path_started', { place: cpPlace, service_type: calcState().type, months_band: monthsBand(est.months), grant_band: calcBand(est.grant), pikadon_band: calcBand(est.pikadon),
      questions: l.vQuestions.length, lessons_done: doneCount() });
    if (view === 'lesson') { closeSheet(); viewIn = true; render(); window.scrollTo(0, 0); } else setView('lesson');
  }
  // a run of the three questions that was put away for a moment (placeSave) comes back where it stopped
  function cpRunBack(x) {
    var c = cpSums();
    if (!c || c.done || !cpOn() || !isRec(x) || !Array.isArray(x.steps)) return null;
    var l = cpLesson(c), steps = unpackSteps(x.steps, l);
    if (!steps) return null;
    var s = newSession('calc', l, steps);
    RUN_KEEP.forEach(function (k) { if (x[k] != null) s[k] = x[k]; });
    s.idx = Math.max(0, Math.min(num0(s.idx), steps.length - 1));
    s.activeMs = num0(x.activeMs);
    s.trackedIdx = s.idx; // step_viewed was sent when the step was first shown
    return s;
  }
  // --- 4. the end of the first day: the hour for tomorrow, then "נתראה מחר" (called by finish) ---
  function cpEnd(s) {
    // a quiet message that spoke of lesson 1 "waiting in the middle" is no longer true: tomorrow it starts from its first question
    quietEnd('calc_path');
    s.pa = { stage: 'solo', at: Date.now() };
    if (tmTimeStart(s, true)) { setView('done'); return; }
    if (!IS_NATIVE && paRemindDue()) { paRemindStart(s, null, true); setView('done'); return; }
    s.pa = null;
    doneReveal(s, false, true);
  }
  // "עוד שיעור עכשיו" on its "נתראה מחר": lesson 1, already with the person's sum
  function cpMore() {
    var l = cpL1();
    session = null;
    if (!l || isDone(l.id) || !enCanStart()) { setView('home'); return; }
    startFrom = 'see_you'; startLesson(l.id); startFrom = null;
    if (view !== 'lesson') setView('home');
  }
  // --- 5. the next day ---
  // the day's first reminder on the day after the path is the promise itself (kind 'calc_path'). On the web, where one
  // reminder a day goes out, it is that day's only line. items: what was asked for; list: what the usual wording gave.
  function cpRemind(items, list) {
    var c = cpOwed();
    if (!c || !isDayKey(c.day)) return list;
    var key = dayKey(addDays(parseDay(c.day), 1)), id = 'daily-' + key + '-0';
    var it = items.filter(function (x) { return x.id === id || (x.id === 'preview' && x.day === 1 && c.day === dayKey()); })[0];
    if (!it) return list;
    var out = list.filter(function (x) { return x.id !== it.id && (IS_NATIVE || x.id !== 'daily-' + key + '-1'); });
    out.push({ id: it.id, kind: 'calc_path', at: it.at, title: cpText(CP.reminder.title, c), body: cpText(CP.reminder.body, c) });
    return out;
  }
  // lesson 1 for someone who finished the path: its first question and the card behind it speak of their own grant, and
  // that card comes also after a right guess (it holds the number that was promised). The card the question used to
  // stand before is left out, like after any right guess. Everything else in the lesson stays. Done each time the content
  // is indexed and when the path ends; never once lesson 1 is finished, and not if the lesson's text changed since.
  function cpPersonal(l) {
    var c = cpOwed(), T = CP && CP.tomorrow;
    if (!c || !l || l !== cpL1() || !l.f2on || !l.flow) return;
    var was = String(T.was || ''), sum = fmt(c.g) + ' ₪';
    var q0 = l.vQuestions.filter(function (q) { return q.id === T.question; })[0], card = l.vScreens.filter(function (sc) { return sc.id === T.card; })[0];
    if (!q0 || q0.cpMine || !card || !was || !Array.isArray(q0.options) || String(q0.prompt).indexOf(was) < 0 || String(card.example || '').indexOf(was) < 0) return;
    var copy = function (o) { var x = {}; Object.keys(o).forEach(function (k) { x[k] = o[k]; }); return x; };
    var q = copy(q0), sc = copy(card), gain = Math.max(10, Math.round(c.g * (+T.rate || 0) / 10) * 10);
    q.prompt = cpText(T.prompt, c);
    q.options = q0.options.map(function (o) { return String(o).split(was).join(sum); });
    q.at = T.card; delete q.at2; q.pre = true; q.keep = true; q.cpMine = true;
    if (isRec(q.mini)) { q.mini = copy(q.mini); delete q.mini.prompt; delete q.mini.scenario; }
    sc.example = cpText(T.example, c, { gain: fmt(gain) + ' ₪' });
    if (isRec(sc.mini) && sc.mini.example !== undefined) { sc.mini = copy(sc.mini); sc.mini.example = sc.example; }
    l.vScreens = l.vScreens.filter(function (x) { return x.id !== T.drop; }).map(function (x) { return x === card ? sc : x; });
    l.vQuestions = l.vQuestions.map(function (x) { return x === q0 ? q : x; });
    QUESTIONS[q.id] = q;
    l.cpMine = true;
  }
  // a later day, with lesson 1 still waiting: the app opens on it (its first question, with the person's sum). Like the
  // first open, nobody tapped anything to get there, so the lesson counts as started from the first act in it (heldSend).
  function cpReturnDue() { var c = cpOwed(); return !!(c && c.day !== dayKey()); }
  function cpReturn(from) {
    var l = cpL1();
    if (!cpReturnDue() || !l) return false;
    if (view === 'lesson' && session && session.lesson === l) return true; // it is on screen already
    if (['lesson', 'done', 'sim'].indexOf(view) >= 0 || tourActive() || (sheetOpen && sheetHasText()) || !enCanStart()) return false;
    if (sheetOpen) closeSheet();
    openAsked = true; // nothing over the lesson in this open
    track('calc_path_return', { from: from, days_since: daysBetween(S.cp.day, dayKey()), reminders_on: pushState() === 'on', lesson_in_progress: !!(S.inProgress && S.inProgress.lessonId === l.id) });
    startFrom = 'calc_return'; startLesson(l.id); startFrom = null;
    return view === 'lesson';
  }

  // ---------- 0.51: the decision simulation ("לשרוד עד המשכורת") ----------
  // Jonathan's analysis doc (2.12, section 10): one small simulation, to test whether decisions hold people better than
  // quiz questions. The story lives in config.simulation. It is a view of its own ('sim') with its own state (`sim`), never
  // a lesson session: no battery, nothing saved mid-way, no lesson locked behind it. S.sim holds counters only.
  // Where it shows: a bonus circle on the path. Until it was played once the circle sits right before the next lesson
  // (for a new person: right after the first lesson), so it is always on the screen the path opens on; after that it
  // stays after the first lesson of the first unit, for another go.
  // Events: simulation_offered (once per person), simulation_started, simulation_choice, simulation_completed,
  // simulation_exited, simulation_rated, simulation_next. Choice ids and the story's sums only, nothing personal.
  var SIM = (function () {
    var c = CFG.simulation;
    return c && c.enabled !== false && Array.isArray(c.events) && c.events.length && c.start > 0 && c.days > 0 && c.daily >= 0 ? c : null;
  })();
  var sim = null, simAnim = 0;
  function cleanSim(x) {
    x = isRec(x) ? x : {};
    return { plays: Math.floor(num0(x.plays)), done: Math.floor(num0(x.done)), last: typeof x.last === 'number' && isFinite(x.last) ? Math.round(x.last) : null,
      paid: x.paid === true, rated: okWord(x.rated) ? x.rated : null, offered: x.offered === true };
  }
  // "250 ₪" in the Hebrew order (like the lesson texts); a minus stays glued to its number
  function nis(n) { n = Math.round(n); return ltr((n < 0 ? '\u2212' : '') + fmt(Math.abs(n))) + '\u00A0₪'; }
  function simDays(n) { return n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : n + ' ימים'; }
  function simForDays(n) { return n === 1 ? 'ליום אחד' : n === 2 ? 'ליומיים' : 'ל-' + n + ' ימים'; }
  // days that already went by when this step is on the screen (-1 = the opening card, events.length = the end)
  function simPassed(step) { return step < 0 ? 0 : step >= SIM.events.length ? SIM.days : Math.max(0, Math.min(SIM.days, SIM.events[step].day - 1)); }
  function simSlot() {
    if (!SIM || !UNITS.length || !UNITS[0].vis.length) return null;
    var cur = currentLesson();
    if (!S.sim.done && cur && doneCount()) return { id: cur.id, before: true };
    return { id: UNITS[0].vis[0].id, before: false };
  }
  function simNode(i) {
    var played = S.sim.done > 0;
    if (!S.sim.offered) {
      S.sim.offered = true; save();
      track('simulation_offered', { sim_id: SIM.id, where: 'path', lessons_done: doneCount() });
    }
    return '<div class="node-wrap sim-node' + (played ? ' played' : '') + '" style="--dx:' + Math.round(Math.sin(i * 1.1) * 70) + 'px">' +
      '<button class="node sim' + (played ? ' played' : '') + '" data-act="sim-preview" data-from="path" aria-label="אתגר: ' + esc(SIM.title) + '">' + ICON.wallet + '</button>' +
      '<div class="node-label">' + (played ? '' : '<i class="chip-new">חדש</i>') + 'אתגר: ' + esc(SIM.title) + '</div></div>';
  }
  function simSheet(from) {
    if (!SIM) return;
    var played = S.sim.done > 0, last = S.sim.last;
    openSheet('<div class="eyebrow">אתגר · בונוס</div><h3>' + esc(SIM.title) + '</h3><p class="lead">' + esc(SIM.what) + '</p>' +
      '<div class="chips"><span class="chip">' + ICON.clock + 'כ-2 דקות</span><span class="chip">' + SIM.events.length + ' החלטות</span>' +
      // like the lesson card: before the first finished lesson, no talk of points
      (doneCount() && !S.sim.paid && SIM.points > 0 ? '<span class="chip pts">' + ICON.coin + Math.floor(SIM.points) + ' נקודות</span>' : '') +
      (played && last != null ? '<span class="chip ok">' + ICON.check + 'בפעם הקודמת: ' + (last < 0 ? 'מינוס ' + nis(-last) : 'נשארו ' + nis(last)) + '</span>' : '') + '</div>' +
      '<button class="btn' + (played ? ' gold' : '') + '" data-act="sim-start" data-from="' + esc(from) + '">' + (played ? 'לשחק שוב' : 'להתחיל') + '</button>', 'tall');
  }
  function simStart(from) {
    if (!SIM) return;
    var again = S.sim.plays > 0;
    S.sim.plays++; save();
    sim = { step: -1, bal: SIM.start, hud: SIM.start, picks: [], picked: null, gap: 0, from: from || null, replay: again, t0: Date.now(), at: Date.now(), shown: null, barW: null, just: false, end: null };
    track('simulation_started', { sim_id: SIM.id, from: sim.from, replay: again, plays: S.sim.plays, lessons_done: doneCount(), $set_once: { first_simulation_day: dayKey() } });
    setView('sim');
  }
  // 0.71.3: a challenge the phone closed in the middle goes on from the same decision (see placeSave)
  function simBack(x) {
    if (!SIM || !isRec(x) || !Array.isArray(x.picks) || !(x.step >= -1 && x.step < SIM.events.length) || typeof x.bal !== 'number') return false;
    var picks = x.picks.map(function (oid, i) {
      var ev = SIM.events[i], o = ev && ev.options.filter(function (y) { return y.id === oid; })[0];
      return o ? { ev: ev, o: o, cost: Math.max(0, Math.round(+o.cost || 0)) } : null;
    });
    if (picks.indexOf(null) >= 0 || picks.length !== Math.max(0, x.step + (x.picked ? 1 : 0))) return false;
    sim = { step: x.step, bal: x.bal, hud: x.bal, picks: picks, picked: x.picked ? picks[picks.length - 1].o : null, gap: 0, from: x.from || null, replay: !!x.replay,
      t0: Date.now() - num0(x.sec) * 1000, at: Date.now(), shown: x.step, barW: null, just: false, end: null };
    return true;
  }
  function simSec() { return Math.round((Date.now() - sim.t0) / 1000); }
  // leaving before the end counts as an exit; after the end it only clears the state
  function simLeave(reason) {
    if (!sim) return;
    if (!sim.end) track('simulation_exited', { sim_id: SIM.id, step: sim.step + 1, step_count: SIM.events.length, reason: reason, sec: simSec(), picked: !!sim.picked, replay: sim.replay });
    simAnim++;
    sim = null;
  }
  function simQuitSheet() {
    openSheet('<h3>לצאת מהאתגר?</h3><p class="lead">ההחלטות לא נשמרות, ואפשר להתחיל אותו שוב מתי שרוצים.</p>' +
      '<div class="row"><button class="btn" data-act="close-sheet">להמשיך</button><button class="btn ghost" data-act="sim-quit-confirm">לצאת</button></div>');
  }
  function simPick(oid) {
    var ev = sim && !sim.end && SIM.events[sim.step];
    if (!ev || sim.picked) return;
    var o = ev.options.filter(function (x) { return x.id === oid; })[0];
    if (!o) return;
    var cost = Math.max(0, Math.round(+o.cost || 0));
    sim.picked = o;
    sim.bal -= cost;
    sim.picks.push({ ev: ev, o: o, cost: cost });
    sim.just = true;
    track('simulation_choice', { sim_id: SIM.id, step: sim.step + 1, event_id: ev.id, choice_id: o.id, cost: cost, balance_after: sim.bal,
      sec: Math.round((Date.now() - sim.at) / 1000), replay: sim.replay });
    if (cost) { sfx.coin(); buzz(18, 'light'); } else sfx.pair();
    render();
  }
  function simNext() {
    if (!sim || sim.end || (sim.step >= 0 && !sim.picked)) return;
    var was = simPassed(sim.step);
    sim.step++;
    sim.gap = simPassed(sim.step) - was; // the days between two decisions take their small daily spending
    sim.bal -= sim.gap * SIM.daily;
    sim.picked = null;
    sim.at = Date.now();
    sfx.tap();
    if (sim.step >= SIM.events.length) { simFinish(); return; }
    render();
    window.scrollTo(0, 0);
  }
  function simFinish() {
    var ends = Array.isArray(SIM.endings) && SIM.endings.length ? SIM.endings : [{ id: 'end', min: -Infinity, title: 'יום המשכורת הגיע', text: '' }];
    var end = ends.filter(function (e) { return sim.bal >= e.min; })[0] || ends[ends.length - 1];
    var first = !S.sim.done, before = levelIndex(S.xp), grant = null, pts = 0, spent = 0;
    S.sim.done++; S.sim.last = sim.bal;
    // points once, and only for someone who already met points in a lesson (a new person's first screens stay about the lesson)
    if (!S.sim.paid && doneCount() && SIM.points > 0) { pts = Math.floor(SIM.points); S.sim.paid = true; grant = awardXp(pts); }
    save();
    sim.end = { e: end, pts: pts, first: first };
    var props = { sim_id: SIM.id, outcome: end.id, end_balance: sim.bal, sec: simSec(), replay: sim.replay, first_time: first, points: pts, from: sim.from,
      lessons_done: doneCount(), choices: sim.picks.map(function (p) { return p.ev.id + ':' + p.o.id; }).join(','),
      $set: { simulation_done: S.sim.done, simulation_outcome: end.id } };
    sim.picks.forEach(function (p) { spent += p.cost; props['choice_' + p.ev.id] = p.o.id; });
    props.spent = spent;
    track('simulation_completed', props);
    viewIn = true;
    render();
    window.scrollTo(0, 0);
    if (pts && levelIndex(S.xp) > before) {
      toolsUnlocked(toolsCrossed(before, levelIndex(S.xp)), 'level_up'); skinsLevelUp(before, levelIndex(S.xp)); save();
      track('level_up', levelUpProps(grant, before));
      levelUpSheet(grant, before); return;
    }
    if (sim.bal >= 0) { sfx.done(); confetti(); }
  }
  function simRate(v) {
    if (!sim || !sim.end || !okWord(v) || S.sim.rated) return;
    S.sim.rated = v; save();
    sim.ratedNow = true;
    sfx.tap();
    track('simulation_rated', { sim_id: SIM.id, v: v, outcome: sim.end.e.id, replay: sim.replay, lessons_done: doneCount() });
    render();
  }
  function simTop() {
    var n = SIM.events.length, frac = Math.max(0, sim.step + (sim.picked ? 1 : 0)) / n, pct = Math.round(frac * 100);
    return '<div class="player-top gutter"><button class="icon-btn" data-act="sim-quit" aria-label="יציאה">' + ICON.x + '</button>' +
      '<div class="progress" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i data-w="' + fillPct(frac) + '" style="width:' +
      (sim.barW != null ? sim.barW : fillPct(frac)) + '%"></i></div><div class="combo"></div></div>';
  }
  // the account: what is in it now, how long until the salary, and the days as a strip (the last mark is the salary)
  function simHud() {
    var passed = simPassed(sim.step), left = SIM.days - passed, neg = sim.hud < 0, dots = '';
    for (var d = 1; d <= SIM.days; d++) dots += '<i class="' + (d <= passed ? 'past' : d === passed + 1 && sim.step >= 0 ? 'today' : '') + '"></i>';
    return '<div class="sim-hud gutter"><div class="sim-hud-in' + (neg ? ' neg' : '') + '" data-sim-box>' +
      '<div class="sh-col"><span class="sh-l" data-sim-label>' + (neg ? 'בחשבון · מינוס' : 'בחשבון') + '</span><b class="sh-n" data-sim-bal>' + nis(sim.hud) + '</b></div>' +
      '<div class="sh-col end"><span class="sh-l">עד המשכורת</span><b class="sh-d">' + simDays(left) + '</b></div>' +
      '<div class="sim-days" aria-hidden="true">' + dots + '<i class="pay">₪</i></div></div></div>';
  }
  function renderSim() {
    if (sim.end) return simDone();
    var n = SIM.events.length, enter = sim.shown === sim.step ? '' : ' in-l', body, foot = '';
    if (sim.step < 0) {
      body = '<div class="kicker">אתגר · אין תשובות נכונות</div>' +
        '<article class="explain-card has-pic flat sim-intro">' + picHtml({ pic: SIM.pic || 'money-with-wings' }) + '<h2>' + esc(SIM.title) + '</h2><p>' + esc(SIM.intro || SIM.what || '') + '</p>' +
        (SIM.daily > 0 ? '<div class="example"><span class="eyebrow">חשוב לדעת</span><p>בכל יום יורדים מהחשבון בערך ' + nis(SIM.daily) + ' על ' + esc(SIM.dailyLabel || 'דברים קטנים') + '. זה קורה לבד, גם בימים שבין החלטה להחלטה.</p></div>' : '') +
        '</article>';
      foot = '<div class="player-foot gutter"><button class="btn" data-act="sim-next">מתחילים</button></div>';
    } else {
      var ev = SIM.events[sim.step], o = sim.picked;
      body = (sim.gap > 0 ? '<p class="sim-gap">' + ICON.clock + '<span>עברו ' + simDays(sim.gap) + '. כל יום ' + nis(SIM.daily) + ' על ' + esc(SIM.dailyShort || 'דברים קטנים') + ', ביחד ' + nis(sim.gap * SIM.daily) + '.</span></p>' : '') +
        '<div class="kicker">יום ' + ev.day + ' · החלטה ' + (sim.step + 1) + ' מתוך ' + n + '</div>' +
        '<article class="explain-card has-pic flat sim-event">' + picHtml(ev) + '<h2>' + esc(ev.title) + '</h2><p>' + esc(ev.text) + '</p></article>' +
        '<div class="options sim-opts">' + ev.options.map(function (x, i) {
          return '<button class="opt' + (o ? (o === x ? ' sel' : ' dim') : '') + '" style="--i:' + i + '" data-act="sim-pick" data-id="' + esc(x.id) + '"' + (o ? ' disabled' : '') + '>' +
            '<span class="so-l">' + esc(x.label) + '</span><span class="so-c' + (x.cost > 0 ? '' : ' free') + '">' + nis(x.cost || 0) + '</span></button>';
        }).join('') + '</div>' +
        (o || sim.step ? '' : '<p class="fine center sim-hint">בוחרים פעם אחת. כמו בחיים, אין ביטול.</p>');
      if (o) {
        var left = SIM.days - simPassed(sim.step), neg = sim.bal < 0, cost = sim.picks[sim.picks.length - 1].cost, per = Math.floor(sim.bal / left);
        var line = neg ? 'החשבון במינוס: ' + nis(-sim.bal) + ' חוב לבנק.'
          : 'נשארו ' + nis(sim.bal) + ' ' + simForDays(left) + ', ' + nis(per) + ' ליום.' + (per < SIM.daily ? ' זה פחות מ-' + nis(SIM.daily) + ' שיוצאים ביום.' : '');
        foot = '<div class="player-foot gutter sim-after' + (neg ? ' bad' : '') + '"><div class="sim-verdict"><h3>' + (cost ? 'ירדו ' + nis(cost) : 'לא ירד שקל') + '</h3>' +
          '<p>' + esc(o.after || '') + '</p><p class="sim-left">' + line + '</p></div>' +
          '<button class="btn' + (neg ? ' bad' : '') + '" data-act="sim-next">' + (sim.step + 1 === n ? 'לראות איך זה נגמר' : 'המשך ליום ' + SIM.events[sim.step + 1].day) + '</button></div>';
      }
    }
    return '<div class="player sim-view' + (sim.just ? ' just' : '') + '">' + simTop() + simHud() +
      '<div class="stage gutter' + enter + '">' + body + legalLine(true) + '</div>' + foot + '</div>';
  }
  // the end: what is left on salary day, where the money went, and what to take from it
  function simDone() {
    var e = sim.end.e, neg = sim.bal < 0, spent = 0, top = null, daily = SIM.days * SIM.daily, fresh = !doneCount() && !!currentLesson();
    sim.picks.forEach(function (p) { spent += p.cost; if (p.cost > 0 && (!top || p.cost > top.cost)) top = p; });
    var fill = function (t) { return esc(t || '').replace('{bal}', nis(sim.bal)).replace('{abs}', nis(Math.abs(sim.bal))); };
    var rows = '<li><span>בחשבון בהתחלה</span><b>' + nis(SIM.start) + '</b></li>' +
      sim.picks.map(function (p) {
        return '<li' + (p.cost ? '' : ' class="zero"') + '><span><b>' + esc(p.ev.title) + '</b><small>' + esc(p.o.label) + '</small></span><b>' + nis(-p.cost) + '</b></li>';
      }).join('') +
      (daily > 0 ? '<li><span><b>הוצאות קטנות</b><small>' + SIM.days + ' ימים, ' + nis(SIM.daily) + ' ביום</small></span><b>' + nis(-daily) + '</b></li>' : '') +
      '<li class="sum' + (neg ? ' neg' : '') + '"><span>' + (neg ? 'מינוס ביום המשכורת' : 'נשאר ביום המשכורת') + '</span><b>' + nis(sim.bal) + '</b></li>';
    var insight = daily > 0 ? '<p><b>' + nis(SIM.daily) + ' ביום נשמע כמו כלום.</b> ב-' + SIM.days + ' ימים זה ' + nis(daily) +
      (!top ? ', וזה כל מה שירד לך מהחשבון.' : top.cost < daily ? ', יותר מכל קנייה אחת שעשית בדרך.' : '.') + '</p>' : '';
    if (spent > 0) insight += '<p>בלי אף קנייה היו נשארים ' + nis(SIM.start - daily) + '. ההחלטות שלך עלו ' + nis(spent) + '.</p>';
    var rate = sim.ratedNow ? '<div class="rate done">' + ICON.check + '<span>תודה! זה עוזר לנו להחליט מה לבנות.</span></div>'
      : S.sim.rated ? '' : '<div class="rate"><b>רוצה עוד אתגרים כאלה?</b><div class="rate-btns">' +
        '<button class="chip-btn" data-act="sim-rate" data-v="more">כן, עוד כאלה</button>' +
        '<button class="chip-btn" data-act="sim-rate" data-v="less">פחות בשבילי</button></div></div>';
    return '<div class="done-wrap gutter sim-done">' +
      '<div class="done-hero sim-hero' + (neg ? ' neg' : '') + '" data-sim-box>' + picHtml(e) +
        '<div class="eyebrow">יום המשכורת הגיע</div><b class="sh-n" data-sim-bal>' + nis(sim.hud) + '</b>' +
        '<h1>' + esc(e.title) + '</h1><p>' + fill(e.text) + '</p>' +
        (sim.end.pts ? '<span class="chip pts">' + ICON.coin + plus(sim.end.pts) + ' נקודות</span>' : '') + '</div>' +
      '<div class="card sim-receipt"><div class="eyebrow">לאן הלך הכסף</div><ul>' + rows + '</ul></div>' +
      (insight ? '<div class="example sim-insight"><span class="eyebrow">מה רואים מזה</span>' + insight + '</div>' : '') +
      rate + legalLine(true) + '<div class="spacer"></div>' +
      '<div class="done-foot">' + (fresh
        ? '<button class="btn" data-act="sim-lesson">להתחיל את השיעור הראשון</button>' +
          '<div class="row sim-more"><button class="btn text" data-act="sim-start" data-from="again">לנסות שוב</button><button class="btn text" data-act="sim-home">חזרה למסלול</button></div>'
        : '<button class="btn" data-act="sim-home">המשך</button>' +
          '<button class="btn text" data-act="sim-start" data-from="again">לנסות שוב עם החלטות אחרות</button>') +
      '</div></div>';
  }
  function afterSimRender() {
    var bar = root.querySelector('.player-top .progress > i');
    if (bar) {
      var w = bar.getAttribute('data-w');
      if (String(sim.barW) !== w) { void bar.offsetWidth; bar.style.width = w + '%'; }
      sim.barW = +w;
    }
    sim.shown = sim.step;
    // right after a choice the page goes to its end, so the chosen answer sits just above what it did (the account stays on top)
    if (sim.just) { try { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { window.scrollTo(0, document.documentElement.scrollHeight); } }
    sim.just = false;
    var el = root.querySelector('[data-sim-bal]');
    if (el && sim.hud !== sim.bal) { var from = sim.hud; sim.hud = sim.bal; simCount(el, from, sim.bal); }
  }
  // the balance runs down to its new value, and the sum that left drops out of it
  function simCount(el, from, to) {
    var box = el.closest('[data-sim-box]'), label = box && box.querySelector('[data-sim-label]'), id = ++simAnim;
    function paint(v) {
      el.innerHTML = nis(v);
      if (box) box.classList.toggle('neg', v < 0);
      if (label) label.textContent = v < 0 ? 'בחשבון · מינוס' : 'בחשבון';
    }
    if (reducedMotion()) { paint(to); return; }
    if (to < from) {
      var c = center(el), f = document.createElement('div');
      f.className = 'sim-float';
      f.innerHTML = nis(to - from);
      f.style.left = c.x + 'px'; f.style.top = c.y + 'px';
      document.body.appendChild(f);
      setTimeout(function () { f.remove(); }, 1200);
      if (box) { box.classList.remove('hit'); void box.offsetWidth; box.classList.add('hit'); }
    }
    var t0 = performance.now(), dur = 700;
    (function frame(t) {
      if (id !== simAnim || !document.body.contains(el)) return;
      var p = Math.min(1, Math.max(0, (t - t0) / dur));
      paint(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(frame);
    })(t0);
  }

  // ---------- Practice ----------
  function img(key, cls) {
    var src = CFG.images && CFG.images[key];
    return src ? '<div class="' + cls + '"><img src="' + esc(src) + '" alt=""></div>' : '';
  }

  function renderPractice() {
    var done = doneCount();
    var mistakes = Object.keys(S.mistakes).filter(function (k) {
      var q = QUESTIONS[k];
      return S.mistakes[k] > 0 && q && isDone(q.lessonId) && shown(BY_ID[q.lessonId]) && visible(q) && f2Has(q); // 0.70: only what this flow can ask again
    }).sort(function (a, b) { return S.mistakes[b] - S.mistakes[a]; });
    var html = '<div class="page"><h1>תרגול</h1>';
    if (!done) {
      html += '<div class="card">' + img('empty', 'empty-art') + '<p class="empty">סיימו את השיעור הראשון והתרגול ייפתח. כאן יחכו שאלות חזרה מכל מה שלמדת.</p>' +
        '<button class="btn" data-act="nav" data-to="home">לשיעור הראשון</button></div>';
    } else {
      var rep = repairInfo();
      if (rep) html += '<div class="card repair-card"><h2>הצלת הרצף</h2><p>הרצף של ' + fmt(rep.value) + ' ימים נשבר. ' + CFG.streakRepair.questions + ' שאלות, ' + CFG.streakRepair.toPass + ' נכונות לפחות, והוא חוזר.</p><button class="btn gold" data-act="repair">להציל את הרצף</button></div>';
      html += '<div class="card practice-card"><h2>תרגול מהיר</h2><p>' + CFG.practiceSize + ' שאלות על מה שלמדת' + (LESSONS.some(function (l) { return isDone(l.id) && (l.rQuestions || []).length; }) ? ', חלקן חדשות שלא היו בשיעור' : '') + '. שאלות שטעית בהן מגיעות קודם. ' + P.review + ' נקודות לכל תשובה נכונה.</p>' +
        (enPracticeReady() ? '<p class="en-note">' + batteryIcon(enNow(), enMax()) + '<span>תרגול שמסיימים מחזיר פס לסוללה (יש לך ' + enNow() + ' מתוך ' + enMax() + ').</span></p>' : '') +
        '<button class="btn gold" data-act="practice">התחל תרגול</button></div>';
      html += '<div class="card"><h2>תיקון טעויות</h2>' + (mistakes.length
        ? '<p>' + plural(mistakes.length, 'שאלה אחת', 'שאלות') + ' שעוד לא תוקנו.</p><ul class="mistake-list">' + mistakes.slice(0, 4).map(function (k) { return '<li>' + esc(QUESTIONS[k].prompt) + '</li>'; }).join('') + '</ul>' +
          '<button class="btn ghost" data-act="practice-mistakes">לתקן את הטעויות</button>'
        : '<p>אין כרגע טעויות פתוחות.</p>') + '</div>';
    }
    return html + '</div>';
  }

  // ---------- Profile ----------
  // learning days (points earned) in the last 7 days, today included: a day off is not a learning day
  function learned7() {
    var n = 0;
    for (var i = 0; i < 7; i++) if ((S.days[dayKey(addDays(new Date(), -i))] || 0) > 0) n++;
    return n;
  }
  function weekChart() {
    var days = [], names = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
    for (var i = 6; i >= 0; i--) {
      var d = addDays(new Date(), -i), k = dayKey(d);
      days.push({ n: names[d.getDay()], xp: Number(S.days[k]) || 0, off: S.offUsed.indexOf(k) >= 0 });
    }
    var max = Math.max(S.goalXp * 1.25, Math.max.apply(null, days.map(function (d) { return d.xp; })));
    var W = 320, H = 150, top = 18, bottom = 24, bw = 28, gap = (W - bw * 7) / 6;
    var y = function (v) { return top + (H - top - bottom) * (1 - v / max); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="נקודות וימי חופש לרצף בשבעת הימים האחרונים">';
    var gy = y(S.goalXp).toFixed(1);
    svg += '<line class="goal-line" x1="0" x2="' + W + '" y1="' + gy + '" y2="' + gy + '"/>';
    // oldest day on the right, today on the left (Hebrew reading order)
    days.forEach(function (d, i) {
      var x = W - bw - i * (bw + gap);
      if (!d.xp && d.off) {
        // a day off for the streak: a short blue bar with the umbrella, not a learning day
        svg += '<rect class="wbar off" x="' + x.toFixed(1) + '" y="' + (H - bottom - 22) + '" width="' + bw + '" height="22" rx="6"><title>יום חופש לרצף</title></rect>' +
          ICON.dayoff.replace('<svg ', '<svg class="off-ic" x="' + (x + bw / 2 - 8).toFixed(1) + '" y="' + (H - bottom - 22 - 20) + '" width="16" height="16" ') +
          '<text class="lbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + d.n + '</text>';
        return;
      }
      var h = Math.max(4, (H - top - bottom) - (y(d.xp) - top));
      var cls = d.xp === 0 ? 'wbar zero' : d.xp >= S.goalXp ? 'wbar met' : 'wbar';
      svg += '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + (H - bottom - h).toFixed(1) + '" width="' + bw + '" height="' + h.toFixed(1) + '" rx="6"/>';
      if (d.xp) svg += '<text class="val" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - bottom - h - 5).toFixed(1) + '" text-anchor="middle">' + d.xp + '</text>';
      svg += '<text class="lbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + d.n + '</text>';
    });
    return svg + '</svg>';
  }

  function statusButtons(act, current) {
    return CFG.statuses.map(function (s) {
      return '<button data-act="' + act + '" data-v="' + s.id + '" aria-pressed="' + (current === s.id) + '">' + esc(s.label) + '<small>' + esc(s.note) + '</small></button>';
    }).join('');
  }

  // 0.63 (Jonathan, 15.12: "איפה יש דברים מבולגנים וקשים לקריאה"; a user said the app looks messy): the profile was
  // five screens of same-weight cards. Now: the level with four numbers under it, the week, the colors, the invite, the
  // trading-account card, and then two short lists, "הגדרות" and "עזרה ומידע", one line per thing. The status and the
  // daily goal each open a small sheet; the discharge calculator lives in the tools tab (its card stays here only for
  // someone who has no tools tab).
  function setRow(attrs, label, value, cls) {
    return '<button class="set-row' + (cls ? ' ' + cls : '') + '" ' + attrs + '><span class="set-l">' + label + '</span>' +
      (value ? '<span class="set-v">' + value + '</span>' : '') + ICON.chevron + '</button>';
  }
  function setSwitch(id, label, on, act, note) {
    return '<div class="set-row tog"><span class="set-l" id="' + id + '">' + label + (note ? '<small>' + note + '</small>' : '') + '</span>' +
      '<button class="switch" role="switch" aria-labelledby="' + id + '" aria-checked="' + !!on + '" data-act="' + act + '"></button></div>';
  }
  function statTile(icon, color, val, label) {
    return '<div class="stat-cell"><b><span style="color:' + color + '">' + icon + '</span>' + val + '</b><span>' + label + '</span></div>';
  }
  function renderProfile() {
    var acc = S.answered ? Math.round(S.correct / S.answered * 100) : 0;
    var r = levelInfo(S.xp);
    var missionsDone = Object.keys(S.missions).filter(function (k) { return S.missions[k].done; }).length;
    var remTop = doneCount() > 0 && pushState() === 'off';
    var stNow = CFG.statuses.filter(function (x) { return x.id === S.status; })[0];
    var goalNow = CFG.goals.filter(function (g) { return g.xp === S.goalXp; })[0];
    var glow = glowOn();
    var html = '<div class="page profile"><div class="page-head"><h1>ההתקדמות שלי</h1>' +
        (CT.enabled ? '<button class="help-btn" data-act="contact" data-from="profile_top" aria-label="צור קשר">' + ICON.help + '<span>עזרה</span></button>' : '') + '</div>' +
      // 0.68: the streak as its own card at the top: the glowing flame, the big number and this week
      (glow ? '<button class="card streak-card" data-act="explain" data-what="streak" aria-label="' + (currentStreak() ? 'רצף: ' + plural(currentStreak(), 'יום אחד', 'ימים') : 'אין רצף') + '">' +
        flameHero(currentStreak(), 'mini') + weekDots() + '</button>' : '') +
      '<div class="me-card">' +
        // 0.68: "הפרס הבא" instead of "השלב שלך", and the best streak instead of the accuracy (it read like a test grade)
        (glow ? rewardCard(r) :
        '<button class="rank-card" data-act="explain" data-what="points">' +
          '<span class="rank-badge big">' + ICON.coins + '</span>' +
          '<span class="rank-txt"><span class="eyebrow">השלב שלך</span><b>' + esc(levelLabel(r)) + '</b>' +
          '<span class="bar gold"><i style="width:' + fillPct(r.pct) + '%"></i></span>' +
          '<span class="fine">' + nextLevelLine(r) + '</span></span></button>') +
        '<div class="stat-strip' + (glow ? ' n3' : '') + '">' +
          (glow ? '' : statTile(ICON.flame, 'var(--flame)', currentStreak(), 'ימים ברצף')) +
          statTile(ICON.coin, 'var(--gold)', fmt(S.xp), 'נקודות') +
          statTile(ICON.book, 'var(--brand)', ltr(pathLessons().filter(function (l) { return isDone(l.id); }).length + '/' + pathLessons().length), 'שיעורים') +
          (glow ? statTile(ICON.trophy || ICON.flame, 'var(--flame)', plural(Math.max(S.bestStreak, currentStreak()), 'יום', 'ימים'), 'שיא רצף')
            : MISSIONS_ON ? statTile(ICON.target, 'var(--brand)', missionsDone, 'משימות') : statTile(ICON.check, 'var(--ok)', ltr(acc + '%'), 'נכונות')) +
        '</div></div>' +
      // 0.40 (the fault check of 21.11: the reminder switch sat on the fourth screen of the profile): while the
      // reminder is off, and after a first lesson, its card comes right under the level
      (remTop ? reminderRow() : '') +
      // 0.68: the week is in the streak card now; the points-per-day chart goes (GPT and Jonathan 19.12)
      (glow ? '' : '<div class="card week"><div class="sk-head"><h2>השבוע שלי</h2><span class="chip">' + learned7() + ' מתוך 7 ימים</span></div>' + weekChart() +
        '<p class="fine">הקו המקווקו הוא היעד היומי.' + (weekHasOff() ? ' עמודה כחולה עם מטרייה: יום חופש לרצף, לא יום למידה.' : '') + '</p></div>') +
      (vipOn() ? accountCard() : '') + // 0.74: above the colors, which people said they don't care about
      skinsCard() +
      inviteBar('profile') + (toolInfo('discharge') ? '' : calcCard()) + (vipOn() ? '' : accountCard()) +
      '<div class="sec-head"><h2>הגדרות</h2></div>' +
      '<div class="set-list">' +
        setRow('data-act="explain" data-what="status"', 'המצב שלי', stNow ? esc(stNow.label) : 'לבחור', 'status-card') +
        setRow('data-act="explain" data-what="goal"', 'יעד יומי', goalNow ? esc(goalNow.label) + ' · ' + goalNow.xp + ' נק׳' : S.goalXp + ' נק׳') +
        setSwitch('sound-l', 'צלילים ורטט', S.sound, 'sound') +
        (remTop ? '' : reminderSetRow()) +
        // 0.38: on Android every install ask says the home-screen icon is only until the app is on Google Play
        (canInstall() ? setRow('data-act="install" data-placement="profile"', 'התקנה בטלפון<small>' + (IS_ANDROID ? 'עוד אין אותנו בגוגל פליי. עד שנעלה לשם, זו הדרך להתקין.'
          : 'אייקון במסך הבית, מסך מלא, ועובד גם בלי קליטה.') + '</small>', '') : '') +
      '</div>' +
      '<div class="sec-head"><h2>עזרה ומידע</h2></div>' +
      '<div class="set-list">' +
        (PILOT ? setRow('data-act="feedback" data-ctx="profile"', 'גרסת ניסיון: ספרו לנו מה לשפר', '', 'pilot-row') : '') +
        (CT.enabled ? setRow('data-act="contact" data-from="profile_card"', 'צור קשר', 'וואטסאפ, הודעה או מייל') : '') +
        (rateRow() ? setRow('data-act="rate-app"', 'לדרג את ' + esc(CFG.appName) + ' באפ סטור', '') // 0.69.2: a rating belongs in the store; writing to us = "צור קשר"
          : PILOT ? '' : setRow('data-act="feedback" data-ctx="profile"', CT.enabled ? 'לדרג את ' + esc(CFG.appName) : 'לכתוב משוב', '')) +
        (CFG.about ? setRow('data-act="about" data-from="profile"', esc(CFG.about.title), '') : '') +
        setRow('data-act="legal"', 'חשוב לדעת', 'לא ייעוץ השקעות') +
        setSwitch('share-l', 'שיתוף נתוני שימוש אנונימיים', S.share, 'share') +
      '</div>' +
      '<div class="me-foot"><p class="fine" data-act="version-tap">ההתקדמות נשמרת רק במכשיר הזה. גרסה ' + esc(CFG.version) + (S.team ? ' · מכשיר צוות' : '') + '.</p>' +
        '<button class="btn text" data-act="reset">איפוס ההתקדמות</button></div>' +
      '</div>';
    markSkinsSeen(); // the "חדש" chips show on this render only, and the tab badge clears
    return html;
  }
  function weekHasOff() {
    for (var i = 0; i < 7; i++) { var k = dayKey(addDays(new Date(), -i)); if (!(S.days[k] > 0) && S.offUsed.indexOf(k) >= 0) return true; }
    return false;
  }

  // ---------- The first screen (0.22) ----------
  // Jonathan (3.11): "שלא יהיה לו אופציות אחרות חוץ מלהתחיל שיעור". So until
  // the first lesson is done the app is one screen with one button: no points, streak, level, path, tabs or popups.
  // Lesson 0.2 opens the path for every status, so the status question waits for after it. The landing page's button
  // lands here too: Jonathan (3.11) wants the person to tap to start, not to be dropped into the lesson.
  function renderStart() {
    var l = currentLesson();
    if (!l) return '';
    var ip = S.inProgress && S.inProgress.lessonId === l.id ? S.inProgress : null;
    var pct = ip ? fillPct(resumeAt(ip) / Math.max(1, ip.steps.length)) : 0;
    // the picture and the card start the lesson too, so almost any tap on the screen does it
    var art = CFG.images && CFG.images.welcome ? '<div class="welcome-art" data-act="first-lesson"><img src="' + esc(CFG.images.welcome) + '" alt=""></div>' : '';
    return '<div class="welcome start gutter">' +
      '<div class="logo">' + esc(CFG.appName) + '</div>' +
      '<p class="tag">' + esc(CFG.tagline) + '</p>' + art +
      '<button class="first-card u' + esc(l.unit.id) + '" data-act="first-lesson" aria-hidden="true" tabindex="-1">' +
        '<span class="eyebrow">' + (ip ? 'עצרת באמצע השיעור' : 'השיעור הראשון') + '</span>' +
        '<b>' + esc(l.title) + '</b>' + (l.what ? '<span class="fc-what">' + esc(l.what) + '</span>' : '') +
        (ip ? '<span class="bar"><i style="width:' + pct + '%"></i></span>' : '') + '</button>' +
      '<div class="spacer"></div>' +
      '<button class="btn gold start-btn" data-act="first-lesson">' + ICON.play + (ip ? 'להמשיך את השיעור' : 'להתחיל את השיעור הראשון') + '</button>' +
      '<p class="fine center">' + esc(CFG.disclaimer) + '.</p></div>';
  }
  // 0.26.1: when someone opens the app and never taps start, nothing tells us if they read the screen or left at once.
  // These events say how long the first screen was in front of them.
  var startAt = 0, startTaps = 0, startEnded = false;
  // 'home_link' (0.30): home with a lesson card that a ?go= link opened, kept apart from 'home' so the first-screen comparison stays clean
  // 'lesson' (0.76): the first question of lesson 1, on a device the first open put straight into it
  function startScreenName() { return heldOn() ? 'lesson' : !HOME_FIRST ? 'button' : JUMP ? 'home_link' : 'home'; }
  function onStartScreen() { return startAt && !startEnded; }
  function startSecs() { return Math.round((Date.now() - startAt) / 100) / 10; }
  function startShown() {
    if (startAt) return;
    startAt = Date.now();
    track('start_screen_shown', { returning: S.onboarded, ref: OPEN_REF, source: OPEN_SOURCE, screen: startScreenName(), go: GO });
    [3, 10, 30].forEach(function (sec) {
      setTimeout(function () {
        if (onStartScreen() && document.visibilityState !== 'hidden') { track('start_screen_still', { seconds: sec, taps: startTaps, screen: startScreenName() }); flush(); }
      }, sec * 1000);
    });
  }
  function startLeft(how) {
    if (!onStartScreen()) return;
    startEnded = true;
    track('start_screen_left', { seconds: startSecs(), taps: startTaps, how: how, screen: startScreenName() });
  }
  // a lesson is about to open: the end of the first screen's count, and the moment a new person "comes in"
  // (onboarding_done keeps its name, the reports count it as "tapped start")
  function cameIn(l) {
    var from = startFrom || 'home';
    // 0.76: the first open went into the lesson by itself. Nobody tapped start: the events wait for the first act (heldSend)
    if (from === 'first_open' || from === 'calc_return') { if (!S.onboarded) { S.onboarded = true; S.obHeld = true; save(); } return; }
    if (onStartScreen()) { startEnded = true; track('start_screen_tapped', { seconds: startSecs(), taps: startTaps, from: from, screen: startScreenName() }); }
    if (!S.onboarded || S.obHeld) {
      S.onboarded = true; S.obHeld = false; save();
      track('onboarding_done', onboardProps(l.id, from));
    }
  }
  function onboardProps(lessonId, from) {
    return { flow: HOME_FIRST ? 'home_first' : 'lesson_first', from: from, go: GO, goal_xp: S.goalXp, goal_default: true, start_unit_id: S.startUnit, first_lesson_id: lessonId, $set: { goal_xp: S.goalXp } };
  }
  // 0.76: this open is the first one on this device, and nothing else was asked for (a lesson's link, a group, a
  // friend's calculator card, the calculator-first test). Not in a visit that is being moved out of Instagram to the
  // phone's browser (escapeDue): the lesson starts there, and not also in the page left behind.
  function firstOpenDue() {
    return !!(TM.firstOpen && DATA && !IN_FRAME && !S.onboarded && !hasProgress() && !JUMP && currentLesson() && !(OPEN.g && socOn()) &&
      !(leftShareRef(OPEN_REF) && leftShareOn()) && !(grantShareRef(OPEN_REF) && grantShareOn()) && !valueFirstDue() && !escapeDue());
  }
  function beginFirst(from) {
    var l = currentLesson();
    if (!l) return;
    startFrom = from; startLesson(l.id); startFrom = null;
  }

  // ---------- The status question (after the first lesson) ----------
  // one tap: the status picks the next lessons (config.startUnit, audience in lessons.json) and the app goes home
  function renderStatusPick() {
    return '<div class="welcome gutter status-pick">' +
      // 0.76: asked just before the next lesson, with a way back to the path
      (statusLate() && view === 'status' ? '<button class="icon-btn back-top" data-act="home" aria-label="חזרה למסלול">' + ICON.back + '</button>' +
        '<div class="eyebrow">שאלה אחת לפני השיעור הבא</div>'
      : doneCount() ? '<div class="eyebrow">' + ICON.check + (LESSONS.some(function (l) { return isDone(l.id) && !S.lessons[l.id].skipped; }) ? 'השיעור הראשון מאחוריך' : 'עברת את מבחן הקפיצה') + '</div>' : '') +
      '<h1 class="q-prompt">מה המצב שלך?</h1>' +
      '<p class="lead">ככה נדע אילו שיעורים להראות לך עכשיו. אפשר לשנות בפרופיל.</p>' +
      '<div class="goal-pick">' + CFG.statuses.map(function (s) {
        return '<button class="btn ghost goal-opt" data-act="pick-status" data-v="' + s.id + '">' +
          '<span><b>' + esc(s.label) + '</b><small>' + esc(s.note) + '</small></span>' + ICON.chevron + '</button>';
      }).join('') + '</div></div>';
  }

  function setStatus(v, source) {
    var changed = S.status !== v, had = S.status;
    var openBefore = toolList().filter(function (t) { return t.open; }).map(function (t) { return t.id; });
    S.status = v;
    // the plan's amount means "what is left of the grant" for soldiers and "money on the side" for civ: never carry one into the other
    if (changed && had && (had === 'civ') !== (v === 'civ') && S.tools && S.tools.plan) S.tools.plan.g = null;
    S.startUnit = (CFG.startUnit && CFG.startUnit[v] != null) ? CFG.startUnit[v] : null;
    indexContent();
    if (S.inProgress && !shown(BY_ID[S.inProgress.lessonId])) S.inProgress = null;
    save();
    if (changed) track('status_set', { status: v, start_unit_id: S.startUnit, source: source || 'profile', $set: { status: v, start_unit_id: S.startUnit } });
    if (changed && S.disRem && IS_NATIVE) nativeReminderPlan(); // 0.89: the discharge message follows the status
    // 0.10: a new status can open a tool (civ has the time machine at level 2): no level-up sheet, the tab badge shows it
    if (changed && had) toolsUnlocked(toolList().filter(function (t) { return t.open && t.level > 1 && openBefore.indexOf(t.id) < 0; }), 'status_change');
  }

  // ---------- Confetti ----------
  function confetti(big) {
    if (reducedMotion()) return;
    var c = document.createElement('canvas');
    c.className = 'confetti';
    document.body.appendChild(c);
    var ctx = c.getContext('2d'), dpr = window.devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.scale(dpr, dpr);
    var cs = getComputedStyle(document.documentElement);
    var colors = ['--gold', '--brand', '--ok', '--flame', '--q-violet', '--q-blue'].map(function (v) { return cs.getPropertyValue(v).trim() || '#F2B630'; });
    var parts = [], n = big ? 170 : 100;
    for (var i = 0; i < n; i++) {
      parts.push({ x: innerWidth / 2 + (big ? (Math.random() - 0.5) * innerWidth * 0.6 : 0), y: innerHeight * 0.3, vx: (Math.random() - 0.5) * (big ? 14 : 11), vy: -Math.random() * 12 - 3,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, c: colors[i % colors.length] });
    }
    var t0 = performance.now();
    (function frame(t) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts.forEach(function (p) {
        p.vy += 0.32; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (t - t0 < 2400) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  // ---------- Daily reminder (Web Push) ----------
  // The phone subscribes with the public key from config, and the subscription is recorded as a PostHog event.
  // tools/send-reminders.js (run every day by GitHub Actions) reads those events and pushes a short message to
  // everyone who has not finished a lesson today. iPhones get notifications only from the installed app.
  var RCFG = CFG.reminders || {};
  function hourLabel() { return (RCFG.hour < 10 ? '0' : '') + RCFG.hour + ':00'; }
  // ask after config.reminders.askAfterLessons lessons on the first day; on a later day after one
  function remAskReady() {
    var n = +RCFG.askAfterLessons || 0, d = doneCount() + (cpOwed() ? 1 : 0); // 0.88: the calculator path's three questions count as a first lesson
    return d >= Math.max(1, n) || (d > 0 && S.firstDay !== dayKey());
  }
  function pushSupported() {
    return !!(RCFG.enabled && RCFG.vapidPublicKey && !IN_FRAME && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  }
  // 'on' | 'off' | 'denied' (blocked in the browser) | 'unsupported' (also iPhone outside the installed app: 0.38, no
  // "add to the home screen" on iPhone, so no reminder ask that leads there). 'install' is no longer returned.
  function pushState() {
    if (S.reminder && S.reminder.on) return 'on';
    if (IS_NATIVE) return !RCFG.enabled || !(RCFG.messages || []).length ? 'unsupported' : nativePerm === 'denied' ? 'denied' : 'off';
    if (!RCFG.enabled || !RCFG.vapidPublicKey || IN_FRAME) return 'unsupported';
    if (IS_IOS && !isStandalone()) return 'unsupported';
    if (!pushSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return 'off';
  }
  function keyBytes(s) {
    var b64 = (s + '===').slice(0, s.length + (4 - s.length % 4) % 4).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(b64), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function askNotify() {
    return new Promise(function (resolve) {
      var done = false;
      function fin(r) { if (!done) { done = true; resolve(r || 'default'); } }
      try {
        var p = Notification.requestPermission(fin);
        if (p && p.then) p.then(fin);
      } catch (e) { fin('denied'); }
    });
  }
  function swReady() {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('no service worker')); }, 8000);
      navigator.serviceWorker.ready.then(function (reg) { clearTimeout(t); resolve(reg); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  function subscribePush(reg) {
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(RCFG.vapidPublicKey) });
  }
  // a tiny key-value store the service worker can read too (localStorage is out of its reach)
  function metaPut(k, v) {
    try {
      if (window.caches) caches.open('dribit-meta').then(function (c) { return c.put('./meta/' + k, new Response(String(v))); }).catch(function () { /* ignore */ });
    } catch (e) { /* ignore */ }
  }
  // 0.50: one event for how a reminder ask ended, whatever the phone: result 'on' | 'denied' (the phone or the browser
  // refused) | 'dismissed' (the browser's question was closed with no answer) | 'not_now' (our own "לא עכשיו") |
  // 'failed'. With push_popup_shown before it, this is the whole funnel of the ask. The older events stay as they were.
  function askResult(result, from, extra) {
    var p = { result: result, from: from || null, lessons_done: doneCount(), native: IS_NATIVE, goal_set: !!(S.pa && S.pa.goal) };
    for (var k in extra || {}) p[k] = extra[k];
    track('reminder_ask_result', p);
  }
  function saveSubscription(sub, from) {
    var j = (sub.toJSON && sub.toJSON()) || { endpoint: sub.endpoint }, keys = j.keys || {};
    S.reminder = { on: true, endpoint: j.endpoint, hour: RCFG.hour, since: dayKey() };
    S.reminderNo = null;
    save();
    notifNo(null);
    metaPut('uid', S.uid);
    track('push_subscribed', { endpoint: j.endpoint, p256dh: keys.p256dh, auth: keys.auth, hour: RCFG.hour, from: from, $set: { reminders: true } });
    askResult('on', from);
    flush();
    webReminderPlan();
  }
  // withShare: the profile switch also turns usage-data sharing on (the sender finds subscriptions there), but only
  // once the reminder is actually on
  // after (0.33): called once the answer is in (on, refused or failed), so the done screen can move on
  function enableReminder(from, withShare, after) {
    var fin = function () { if (after) { var a = after; after = null; a(); } };
    if (IS_NATIVE) { nativeReminderOn(from, fin); return; }
    var st = pushState();
    if (st === 'install') { pointerSheet(); return; }
    if (st === 'denied') { toast(ICON.bell + '<b>ההתראות חסומות.</b> מאפשרים אותן בהגדרות הדפדפן', '', 2600); fin(); return; }
    if (st !== 'off' || pushBusy) { fin(); return; }
    pushBusy = true;
    clearTimeout(askTimer);
    track('push_asked', { from: from });
    askNotify().then(function (perm) {
      if (perm !== 'granted') { track('push_denied', { from: from, permission: perm }); askResult(perm === 'denied' ? 'denied' : 'dismissed', from, { permission: perm }); throw { quiet: perm }; }
      return swReady();
    }).then(subscribePush).then(function (sub) {
      pushBusy = false;
      if (withShare && !S.share) { S.share = true; save(); track('analytics_on', { from: from === 'popup' || from === 'install_popup' ? 'popup' : 'reminder' }); }
      saveSubscription(sub, from);
      render();
      var nb = document.querySelector('#sheet [data-act="popup-reminder-on"]');
      if (nb) nb.outerHTML = '<p class="nudge">' + ICON.check + '<span>התראות דלוקות</span></p>';
      toast(ICON.bell + '<b>סגור.</b> תזכורת כל ערב, החל מ-' + hourLabel(), 'info', 2600);
      reloadAfterPush();
      fin();
    }).catch(function (e) {
      pushBusy = false;
      reloadAfterPush();
      if (e && e.quiet) {
        render();
        if (e.quiet === 'denied') toast(ICON.bell + '<b>ההתראות חסומות.</b> אפשר לאפשר אותן בהגדרות', '', 2600);
        fin();
        return;
      }
      track('push_failed', { from: from, error: String((e && e.name) || e).slice(0, 60) });
      askResult('failed', from);
      toast(ICON.bell + '<b>לא הצלחתי להפעיל תזכורת</b> בדפדפן הזה', '', 2600);
      fin();
    });
  }
  // a new version that arrived while the reminder was being turned on loads once the answer has been on screen a moment
  function reloadAfterPush() {
    if (!pendingReload) return;
    setTimeout(function () { if (pendingReload && !pushBusy && view === 'home' && !sheetOpen) reloadForUpdate(); }, 2800);
  }
  function disableReminder(reason) {
    if (reason === 'user' || reason === 'analytics_off') notifNo('off'); // someone who turned it off is not asked again
    if (IS_NATIVE) {
      S.reminder = null;
      save();
      track('native_reminder_off', { reason: reason, $set: { reminders: false } });
      flush();
      nativeCall('notifications.cancel').catch(function () { /* ignore */ });
      return;
    }
    var endpoint = S.reminder && S.reminder.endpoint;
    S.reminder = null;
    save();
    track('push_unsubscribed', { endpoint: endpoint, reason: reason, $set: { reminders: false } });
    flush();
    metaPut('plan', '');
    if (!pushSupported()) return;
    swReady().then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) { if (sub) return sub.unsubscribe(); })
      .catch(function () { /* the sender drops the subscription on its first failed push */ });
  }
  // on open: keep the saved subscription in step with the browser (renewed endpoint, permission taken away)
  function syncPush() {
    if (IS_NATIVE) { nativeReminderSync(); return; }
    if (!S.reminder || !S.reminder.on || !pushSupported()) return;
    if (Notification.permission !== 'granted') { disableReminder('permission'); return; }
    swReady().then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) { return sub || subscribePush(reg); });
    }).then(function (sub) {
      if (sub.endpoint !== S.reminder.endpoint) saveSubscription(sub, 'renew'); else metaPut('uid', S.uid);
      webReminderPlan();
    }).catch(function () { /* keep the saved state */ });
  }
  // ---------- 0.56: the web reminder speaks to the person too (the leak-fix plan of 6.12) ----------
  // tools/send-reminders.js sends one line for everyone. The iPhone app's reminders have, since 0.44, named the goal for
  // tomorrow, the streak and the next lesson. Now the web gets the same lines: every open and every finished lesson
  // writes the next two weeks' evening lines into the store the service worker reads (dribit-meta, key 'plan'), and the
  // worker shows the line of that day instead of the general one. A day with no line of its own keeps the sender's line.
  // Nothing here leaves the phone; the worker records only the kind of line it showed (push_shown, kind).
  function webReminderPlan() {
    if (IS_NATIVE) return;
    if (!S.reminder || !S.reminder.on || !DATA) { metaPut('plan', ''); return; }
    var items = [], d0 = new Date(), doneToday = S.lastDay === dayKey(), hr = +RCFG.hour || 18;
    for (var i = 0; i < 14; i++) {
      if (i === 0 && doneToday) continue;
      var day = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i), key = dayKey(day);
      var at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hr, 0, 0, 0).getTime();
      items.push({ id: 'daily-' + key + '-0', day: i, slot: 0, at: at, key: key }, { id: 'daily-' + key + '-1', day: i, slot: 1, at: at, key: key });
    }
    var byId = {}; items.forEach(function (it) { byId[it.id] = it; });
    var perDay = {};
    reminderPersonal(items).forEach(function (r) { var it = byId[r.id]; (perDay[it.key] = perDay[it.key] || [])[it.slot] = r; });
    var plan = {};
    Object.keys(perDay).forEach(function (key) {
      var m = perDay[key][0], e = perDay[key][1], evening = e && /^(goal|late|late_off)$/.test(e.kind);
      // one reminder a day on the web: the evening's own news first, else the morning's personal line. "We stop here"
      // stays the sender's (it keeps sending every day, so "we stop" would not be true). 0.61: a general line now comes
      // under a 🔥 streak title, so it is planned too (it used to be left to the sender's line)
      var own = function (x) { return x && x.kind !== 'line' && x.kind !== 'last'; }, gen = function (x) { return x && x.kind === 'line'; };
      var r = evening ? e : own(m) ? m : own(e) ? e : gen(m) ? m : gen(e) ? e : null;
      if (r) plan[key] = { t: r.title, b: r.body, k: r.kind, g: remCopy() };
    });
    metaPut('plan', JSON.stringify(plan));
    remRemember(Object.keys(plan).map(function (key) { var x = plan[key]; return { id: 'daily-' + key, kind: x.k, title: x.t, body: x.b, at: parseDay(key).getTime() + (+RCFG.hour || 18) * 36e5 }; }));
  }
  // ---------- Daily reminder in the iPhone app (0.27) ----------
  // The phone itself shows the reminder, so there is no subscription and no sender. Each time the app opens, comes back
  // to the front or a lesson ends, the evenings of the next two weeks are handed to the phone, without today once
  // today's lesson is done. Someone who stays away longer than that stops hearing from us. Works with usage sharing off.
  var nativePerm = 'default'; // 'granted' | 'denied' | 'default' (not asked yet), read from the phone at every open
  // 0.79 (app 1.0.2): also 'provisional', the quiet permission nobody is asked for (quietPlan). nativeShow: where a message
  // really shows, as the phone lists it ("lock,banner,list,sound"; "list" alone = left in the notification list only)
  // nativePermVia: what changed it, for the notif_permission event: 'ask' (the app's question), 'quiet' (the quiet permission
  // was taken); otherwise 'phone' = outside the app (the two buttons under a quiet message, or the phone's settings)
  var nativeShow = null, nativePermVia = null;
  // 0.44 (Jonathan, 28.11: "פעמיים ביום, פעם בבוקר, פעם בערב. ורנדומלי, כל פעם שעה אחרת"): two reminders a day, one in
  // each window of config.reminders.slots (08:00-13:00 and, since 0.68, 20:00-22:00), at a minute that changes from day to day. The
  // minute comes from this device's id and the date, so planning again on the next open keeps the same times.
  function remRand(key) {
    var h = 2166136261, x = String(S.uid || '') + '|' + key;
    for (var j = 0; j < x.length; j++) { h ^= x.charCodeAt(j); h = Math.imul(h, 16777619) >>> 0; }
    return h / 4294967296;
  }
  function nativeReminderItems() {
    var out = [], now = Date.now(), d0 = new Date(), doneToday = S.lastDay === dayKey(), slots = remSlots();
    // 0.76: someone who picked an hour (config.tomorrow) gets one reminder a day at that hour, and a second one that
    // reminderPersonal keeps only for "the streak ends at midnight". pick / main / saver tell the two apart from the
    // morning and the evening of everyone else; late = the only reminder of the day, and it comes at night.
    var pm = remAtMin(), sv = pm == null ? null : remSaverMin(pm), lateFrom = TM.saver ? tmMin(TM.saver.at) : null;
    for (var i = 0; i < 14; i++) {
      if (i === 0 && doneToday) continue;
      var day = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i), key = dayKey(day);
      if (pm != null) {
        var pair = [pm, sv];
        for (var j = 0; j < 2; j++) {
          if (pair[j] == null) continue;
          var pat = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(pair[j] / 60), pair[j] % 60, 0, 0).getTime();
          if (pat >= now + 60000) out.push({ id: 'daily-' + key + '-' + j, day: i, slot: j, at: pat, pick: true, main: j === 0, saver: j === 1,
            late: j === 0 && sv == null && lateFrom != null && pm >= lateFrom });
        }
        continue;
      }
      for (var s = 0; s < slots.length; s++) {
        var w = slots[s], a = w[0] * 60 + w[1], b = w[2] * 60 + w[3], m = a + Math.floor(remRand(key + ':' + s) * (b - a + 1));
        var at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60, 0, 0).getTime();
        if (at >= now + 60000) out.push({ id: 'daily-' + key + '-' + s, day: i, slot: s, at: at });
      }
    }
    return out;
  }
  // 0.44 (Jonathan, 28.11: "לשפר את כל ה-notifications", then "תשפר אותם מקסימום"): the reminder speaks to this person.
  // Every open and every finished lesson plans the next two weeks again, so each line is true on the day it shows.
  // - Days: today to day 3, then days 5, 7, 10 and 13 (config.reminders.ladder), morning and evening. Day 13 is one
  //   goodbye in the evening, and after it nothing comes until the next open.
  // - Morning: the streak while it is alive, else the next lesson by name, its one line, a line on its unit's topic, or
  //   the week-away line. Evening: with a streak of 2+ that ends tonight, "ends at midnight" (or, with a day off held,
  //   that the day off will cover it); otherwise a line from config.reminders.messages (by date and slot, never the same
  //   twice in a row) or the next lesson.
  // Each reminder has a kind (streak, streak_off, late, late_off, repair, restart, next, what, topic, week, line, last,
  // practice, goal) for push_clicked. The title carries the news: the phone already shows the app's name above it.
  // 0.61 (Jonathan, 13.12: "עדיפות שההודעות יהיו על סטריק ממשהו אחר", with a fire emoji like Duolingo and chess.com):
  // the streak comes first, and every title but the goal question and the goodbye is a 🔥 line about the streak.
  // - Alive that day (today before a lesson, tomorrow after one, or later days a held day off will cover): morning
  //   "🔥 רצף של N ימים" (or "עוד שמור" when days off covered the gap); evening "🔥 הרצף נגמר בחצות" from a streak of 1
  //   (was 2), or "יום חופש ישמור הלילה" when one is left to cover tonight.
  // - Broken: a streak that can still be rescued (config.streakRepair) says so; any other streak of 2+ says once that it
  //   broke and invites day 1. Other days keep the old bodies (next lesson, its line, the unit's topic, the general
  //   lines) under a 🔥 title that invites a new streak.
  // 0.68.1: what was planned, kept on this device, so a tap can say which reminder brought the person in (iOS hands
  // back only the reminder's id and kind). The text of a reminder that carries the person's own ₪ (echo, payday, goal) is not
  // kept or sent: only its kind. Once a day, reminders_planned says how many were planned and of which kinds.
  function remRemember(list) {
    try {
      var m = {};
      // 0.88: the calculator path's reminder holds the person's grant in its title, so neither of its lines is kept
      list.forEach(function (r) { m[r.id] = { k: r.kind, t: r.kind === 'calc_path' ? '' : r.title, b: /^(echo|payday|goal|calc_path)$/.test(r.kind) ? '' : r.body }; });
      localStorage.setItem('dribit-remplan', JSON.stringify(m));
      if (localStorage.getItem('dribit-remlog') === dayKey()) return;
      localStorage.setItem('dribit-remlog', dayKey());
      var kinds = {};
      list.forEach(function (r) { kinds[r.kind] = (kinds[r.kind] || 0) + 1; });
      var first = list.slice().sort(function (a, b) { return a.at - b.at; })[0];
      track('reminders_planned', { n: list.length, kinds: Object.keys(kinds).sort().map(function (k) { return k + ':' + kinds[k]; }).join(','),
        next_kind: first ? first.kind : null, next_hour: first ? new Date(first.at).getHours() : null, next_title: first && first.kind !== 'calc_path' ? first.title : null });
    } catch (e) { /* the reminders matter more than their record */ }
  }
  function remTapProps(id) {
    try {
      var m = JSON.parse(localStorage.getItem('dribit-remplan') || '{}'), r = m[id];
      return r ? { rem_id: String(id).slice(0, 40), rem_title: String(r.t || '').slice(0, 60), rem_body: String(r.b || '').slice(0, 140) } : { rem_id: id ? String(id).slice(0, 40) : null };
    } catch (e) { return {}; }
  }
  // 0.68.1 (Jonathan, 19.12: "תעשה את זה כניסוי A-B. החדשים האלה... הישנים. ותראה מה נותן יותר אנשים שנכנסים"):
  // half the devices get the 0.68 reminders and half the ones before them, by config.reminderCopyTest ('new' | 'base').
  // With the test off everyone gets the new ones. The evening window follows the group (base keeps 15:00-20:00).
  function remCopy() { return abArm('copy') || 'new'; }
  function remSlots() { return (remCopy() === 'base' && RCFG.old && RCFG.old.slots) || RCFG.slots || [[8, 0, 13, 0], [20, 0, 22, 0]]; }
  function remEve() { return remCopy() === 'base' ? { w: 'אחר הצהריים', end: '20:00' } : { w: 'בערב', end: '22:00' }; }
  function reminderPersonal(items) { return cpRemind(items, remCopy() === 'base' ? reminderPersonalOld(items) : reminderPersonalNew(items)); } // 0.88: cpRemind
  // 0.74.1: someone who left their first lesson in the middle and asked for a reminder: today and tomorrow it speaks of that
  // lesson, by what is left of it (kind 'resume'). [morning, evening], or null for everyone else
  function remResume() {
    var ip = S.inProgress, l = ip && BY_ID[ip.lessonId];
    if (doneCount() || !l || !shown(l) || !ip.steps.length) return null;
    var min = Math.max(1, Math.round(lessonMinutes(l) * (1 - resumeAt(ip) / ip.steps.length))), left = min === 1 ? 'נשארה בערך דקה' : 'נשארו בערך ' + (min === 2 ? 'שתי' : min) + ' דקות';
    return [{ t: '📍 השיעור מחכה באמצע', b: left + ' לסוף השיעור הראשון. ממשיכים בדיוק מאיפה שעצרת.' },
      { t: '🔥 יום 1 ברצף מחכה', b: left + ' לסוף השיעור הראשון, והרצף מתחיל.' }];
  }
  // the reminders before 0.68, unchanged (reminders.old holds their lines)
  function reminderPersonalOld(items) {
    var today = dayKey(), done = S.lastDay === today, streak = currentStreak(), nx = currentLesson();
    var ladder = RCFG.ladder || [0, 1, 2, 3, 5, 7, 10, 13], last = ladder[ladder.length - 1];
    var RO = RCFG.old || {}, msgs = RO.messages || [], topic = nx && RO.unitLines ? RO.unitLines[String(nx.unit.id)] || [] : [];
    var min = nx ? lessonMinutes(nx) : 3, nxNext = nx ? ' הבא בתור: ' + nx.title : '';
    var what = nx ? 'שיעור של ' + min + ' דקות' : 'תרגול של שתי דקות', one = nx ? 'שיעור אחד' : 'תרגול קצר';
    var R = CFG.streakRepair || {}, rep = streak ? null : repairInfo();
    var pg = paOn() && S.pa && S.pa.id === PA.id && S.pa.goal && !S.pa.checked && isDayKey(S.pa.goalDay) ? paGoal(S.pa.goal) : null;
    // the streak on day i if no lesson comes before it: alive (with the days off still held), or broken (with the
    // streak that broke and the days missed so far, for the rescue)
    var offFrom = streak && isDayKey(S.lastDay) ? dayKey(addDays(parseDay(S.lastDay), 1)) : '';
    var state = function (i) {
      if (streak > 0) {
        var missed = done ? i - 1 : i;
        if (missed <= 0) return { alive: true, missed: 0, left: S.daysOff || 0 };
        if (DO.enabled && streak >= DO.minStreak && S.daysOff >= missed && offFrom >= (S.offSince || '')) return { alive: true, missed: missed, left: S.daysOff - missed };
        return { alive: false, missed: missed, lost: streak };
      }
      if (rep) return { alive: false, missed: (+R.withinDays || 0) - rep.daysLeft + i, lost: rep.value };
      return { alive: false, missed: 0, lost: 0 };
    };
    // 0.61.1 (Jonathan, 13.12, a screenshot: "🔥 רצף חדש מתחיל בשיעור א..."): the iPhone lock screen shows the title on one
    // line next to the time, so every title stays at 20 characters or less (the 🔥 counts 2) and the rest goes in the body
    var fire = ['🔥 הרצף שלך מחכה', '🔥 מתחילים רצף היום?', '🔥 יום 1 ברצף מחכה', '🔥 מדליקים רצף חדש?'];
    var saidBroken = false, out = [], rs = remResume();
    items.forEach(function (it) {
      var i = it.day, sl = it.slot, day = new Date(it.at);
      if (ladder.indexOf(i) < 0) return;
      var st = state(i);
      var doy = Math.floor((new Date(day.getFullYear(), day.getMonth(), day.getDate()) - new Date(day.getFullYear(), 0, 1)) / 864e5);
      var t = null, b = null, k = 'line';
      var line = function () { if (msgs.length) { t = fire[(doy + sl) % fire.length]; b = msgs[(doy * 2 + sl) % msgs.length]; k = 'line'; } };
      // 0.50: on the day of the goal from the personal step, the evening reminder asks about it (kind 'goal')
      if (pg && (it.pick ? !!it.main : sl === 1) && daysBetween(S.pa.goalDay, dayKey(day)) === 1) { // 0.76: at the picked hour
        // 0.74.1: the title is recorded when tapped, so a goal with an amount goes in the body
        t = pg.id === 'cap' ? '🎯 איך הלך עם היעד?' : 'היעד שלך להיום: ' + pg.label;
        b = remGoalLocked() ? remGoalBody(pg, !!it.pick && day.getHours() < 12)
          : (pg.id === 'cap' ? 'היעד להיום: ' + paLabel(pg) + '. ' : 'איך הלך? ') + 'נכנסים, מסמנים, ומקבלים ' + (+PA.checkPoints || 0) + ' נקודות.';
        k = 'goal';
      } else if (rs && i <= 1) {
        if (i === 0 && S.reminder && S.reminder.since === today) return; // "tomorrow" was the promise
        t = rs[sl].t; b = rs[sl].b; k = 'resume';
      } else if (i === last) {
        if (it.pick ? !it.main : sl === 0) return;
        t = 'נעצור כאן עם התזכורות'; b = 'נראה שהן לא עוזרות כרגע. ' + (nx ? 'השיעור הבא, "' + nx.title + '", יחכה לך מתי שנוח לך.' : 'אפשר לחזור לתרגל מתי שנוח לך.'); k = 'last';
      } else if (st.alive) {
        if (sl === 0 && !it.late) {
          if (st.missed) {
            t = '🔥 הרצף עוד שמור';
            b = (st.missed === 1 ? 'יום חופש כיסה את אתמול' : 'ימי חופש כיסו את ההפסקה') + ', והרצף של ' + streak + ' ימים נשאר. ' + one + ' היום, והוא עולה ל-' + (streak + 1) + '.'; k = 'streak_off';
          } else {
            t = streak === 1 ? '🔥 אתמול התחלת רצף' : '🔥 רצף של ' + streak + ' ימים';
            b = one + ' היום, והרצף עולה ל-' + (streak + 1) + '.' + nxNext; k = 'streak';
          }
        } else if (DO.enabled && streak >= DO.minStreak && st.left > 0) {
          t = '🔥 הרצף מוגן הלילה'; b = 'יום חופש ישמור על הרצף של ' + streak + ' ימים. רוצה לשמור את יום החופש ליום עמוס? ' + what + ' עכשיו.'; k = 'late_off';
        } else {
          t = '🔥 הרצף נגמר בחצות';
          b = (streak === 1 ? 'הרצף שהתחלת אתמול' : 'הרצף של ' + streak + ' ימים') + '. עוד יש זמן: ' + what + ' שומר עליו.'; k = 'late';
        }
      } else if (st.lost >= (+R.minStreak || 7) && st.missed >= 1 && st.missed <= (+R.withinDays || 0)) {
        if (sl === 0) { t = '🔥 אפשר להציל את הרצף'; b = 'הרצף של ' + st.lost + ' ימים נשבר. ' + R.questions + ' שאלות, ' + R.toPass + ' נכונות לפחות, והוא חוזר.'; k = 'repair'; }
        else if (st.missed === +R.withinDays) { t = '🔥 הזדמנות אחרונה'; b = 'הרצף של ' + st.lost + ' ימים חוזר אחרי ' + R.questions + ' שאלות. מחר כבר לא.'; k = 'repair'; }
        else { line(); t = fire[0]; }
      } else if (sl === 0 && st.lost >= 2 && !saidBroken && st.missed >= 1 && st.missed <= 2) {
        saidBroken = true;
        t = '🔥 הרצף נשבר'; b = 'הרצף של ' + st.lost + ' ימים נגמר. מתחילים חדש היום? ' + what + ', וזה יום 1.'; k = 'restart';
      } else if (!nx) {
        if (sl === 0) { t = '🔥 מתחילים רצף היום?'; b = 'סיימת את כל השיעורים. תרגול של שתי דקות שומר על מה שלמדת.'; k = 'practice'; } else line();
      } else if (sl === 1) {
        if (i === 10 && topic[1]) { t = '🔥 מדליקים רצף חדש?'; b = topic[1]; k = 'topic'; } else line();
      } else if (i <= 1) { t = '🔥 מתחילים רצף היום?'; b = 'השיעור הבא שלך, ' + min + ' דקות: ' + nx.title; k = 'next'; }
      else if (i === 2 && nx.what) { t = '🔥 יום 1 ברצף מחכה'; b = nx.what; k = 'what'; }
      else if (i === 3 && topic[0]) { t = '🔥 מדליקים רצף חדש?'; b = topic[0]; k = 'topic'; }
      else if (i === 7) { t = '🔥 שבוע בלי רצף'; b = 'השיעור הבא, "' + nx.title + '", לוקח ' + min + ' דקות. אפשר להמשיך מאיפה שעצרת.'; k = 'week'; }
      else line();
      if (!b) return;
      if (it.saver && k !== 'late' && k !== 'late_off') return; // 0.76: the second reminder of a picked hour is only for a streak that ends tonight
      out.push({ id: it.id, kind: k, at: it.at, title: t || CFG.appName, body: b });
    });
    return out;
  }
  // 0.68 (Jonathan, 19.12: "הקופי רייטינג שם על הפנים. ה-call to action לא מעניין", rewritten with GPT): the title still
  // carries the streak, and the body no longer repeats it ("שיעור אחד היום, והרצף עולה ל-6") or names a lesson. It opens a
  // question that the next lesson answers (config.reminders.lessonHooks, else the lesson's own "what"). Also new:
  // - Payday (config.reminders.payday, the 1st of the month): the morning reminder of that day, for people in service.
  // - Echo (his "כלל ההד"): the ₪ a day from the personal step after lesson 1 comes back in his shekels (the day after,
  //   day 2 and payday). It is read on the phone only: the reminder text never leaves the device on the iPhone, and on the
  //   web the worker records only the kind of line it showed.
  // - Evening lines of their own (eveningMessages) for the 20:00-22:00 window; "ends at midnight" says how many hours are left.
  function reminderPersonalNew(items) {
    var today = dayKey(), done = S.lastDay === today, streak = currentStreak(), nx = currentLesson();
    var ladder = RCFG.ladder || [0, 1, 2, 3, 5, 7, 10, 13], last = ladder[ladder.length - 1];
    var msgs = RCFG.messages || [], eve = (RCFG.eveningMessages || []).length ? RCFG.eveningMessages : msgs;
    var topic = nx && RCFG.unitLines ? RCFG.unitLines[String(nx.unit.id)] || [] : [];
    var hook = nx ? (RCFG.lessonHooks && RCFG.lessonHooks[nx.id]) || nx.what || nx.title : '';
    // the unit's question that is not the next lesson's own (the unit lines are questions from its lessons)
    var alt = topic.filter(function (x) { return x && x !== hook; })[0] || '';
    var saidEcho = false, saidAlt = false;
    var R = CFG.streakRepair || {}, rep = streak ? null : repairInfo();
    var pg = paOn() && S.pa && S.pa.id === PA.id && S.pa.goal && !S.pa.checked && isDayKey(S.pa.goalDay) ? paGoal(S.pa.goal) : null;
    // the echo: the amount he gave after lesson 1 (0 = "I don't buy at all"), null when he skipped it
    var amt = paOn() && S.pa && S.pa.id === PA.id && typeof S.pa.amount === 'number' && S.pa.amount >= 0 ? S.pa.amount : null;
    var echoLine = function () {
      if (amt === null) return '';
      if (amt === 0) { var c = (PA.zero && +PA.zero.compare) || 20; return 'מי שמוציא ' + c + ' ₪ ביום על קטנות מגיע לכ-' + fmt(paYear(c)) + ' ₪ בשנה. אצלך הם נשארים. מה הם עושים בינתיים?'; }
      return 'אמרת ' + amt + ' ₪ ביום על קטנות. ב-' + paWeekDays() + ' ימים בשבוע זה כ-' + fmt(paYear(amt)) + ' ₪ בשנה. ציפית לפחות?';
    };
    var PD = RCFG.payday || {}, inService = !S.status || S.status === 'sadir' || S.status === 'pre';
    var payday = function (day) { return !!(+PD.day && inService && day.getDate() === +PD.day); };
    var paydayBody = function () {
      if (amt > 0) return 'המשכורת נכנסה. לפי מה שענית, יוצאים לך כ-' + fmt(paMonth(amt)) + ' ₪ בחודש על קטנות. כמה מהם בא לך להוציא החודש?';
      return 'המשכורת נכנסה. לפני הסיבוב בשק״ם: ' + (hook || 'כמה ממנה כבר שמור לחיובים של החודש?');
    };
    // the streak on day i if no lesson comes before it: alive (with the days off still held), or broken (with the
    // streak that broke and the days missed so far, for the rescue)
    var offFrom = streak && isDayKey(S.lastDay) ? dayKey(addDays(parseDay(S.lastDay), 1)) : '';
    var state = function (i) {
      if (streak > 0) {
        var missed = done ? i - 1 : i;
        if (missed <= 0) return { alive: true, missed: 0, left: S.daysOff || 0 };
        if (DO.enabled && streak >= DO.minStreak && S.daysOff >= missed && offFrom >= (S.offSince || '')) return { alive: true, missed: missed, left: S.daysOff - missed };
        return { alive: false, missed: missed, lost: streak };
      }
      if (rep) return { alive: false, missed: (+R.withinDays || 0) - rep.daysLeft + i, lost: rep.value };
      return { alive: false, missed: 0, lost: 0 };
    };
    // 0.61.1 (Jonathan, 13.12, a screenshot: "🔥 רצף חדש מתחיל בשיעור א..."): the iPhone lock screen shows the title on one
    // line next to the time, so every title stays at 21 characters or less (the 🔥 counts 2) and the rest goes in the body
    var fire = ['🔥 הרצף שלך מחכה', '🔥 מתחילים רצף היום?', '🔥 יום 1 ברצף מחכה', '🔥 מדליקים רצף חדש?'];
    var saidBroken = false, out = [], rs = remResume();
    items.forEach(function (it) {
      var i = it.day, sl = it.slot, day = new Date(it.at);
      if (ladder.indexOf(i) < 0) return;
      var st = state(i);
      var doy = Math.floor((new Date(day.getFullYear(), day.getMonth(), day.getDate()) - new Date(day.getFullYear(), 0, 1)) / 864e5);
      var hoursLeft = Math.max(1, 24 - day.getHours() - (day.getMinutes() ? 1 : 0));
      var t = null, b = null, k = 'line';
      var line = function () {
        var pool = sl === 1 ? eve : msgs;
        if (pool.length) { t = fire[(doy + sl) % fire.length]; b = pool[doy % pool.length]; k = 'line'; }
      };
      // 0.50: on the day of the goal from the personal step, the evening reminder asks about it (kind 'goal')
      if (pg && (it.pick ? !!it.main : sl === 1) && daysBetween(S.pa.goalDay, dayKey(day)) === 1) { // 0.76: at the picked hour
        // a picked hour before noon: the day is still ahead, so the reminder names the goal and does not ask how it went
        var early = !!it.pick && day.getHours() < 12;
        t = early ? '🎯 היעד שלך להיום' : '🎯 עמדת ביעד היום?';
        b = remGoalLocked() ? remGoalBody(pg, early) : 'היעד: ' + paLabel(pg) + '. סימון אחד, ו-' + (+PA.checkPoints || 0) + ' נקודות אצלך.';
        k = 'goal';
      } else if (rs && i <= 1) {
        if (i === 0 && S.reminder && S.reminder.since === today) return; // "tomorrow" was the promise
        t = rs[sl].t; b = rs[sl].b; k = 'resume';
      } else if (i === last) {
        if (it.pick ? !it.main : sl === 0) return;
        t = 'עוצרים את התזכורות'; b = 'ההתקדמות שלך שמורה. ' + (nx ? '"' + nx.title + '" מחכה בדיוק איפה שעצרת.' : 'התרגול מחכה מתי שבא לך.'); k = 'last';
      } else if (sl === 0 && payday(day) && (st.alive || !(st.lost >= (+R.minStreak || 7) && st.missed >= 1 && st.missed <= (+R.withinDays || 0)))) {
        // payday comes before every morning line but the streak rescue; a live streak keeps its title
        t = st.alive ? (streak === 1 && !st.missed ? '🔥 אתמול התחלת רצף' : '🔥 רצף של ' + streak + ' ימים') : PD.title || '💰 יום משכורת';
        b = paydayBody(); k = 'payday';
      } else if (st.alive) {
        if (sl === 0 && !it.late) {
          if (st.missed) {
            t = '🔥 הרצף עוד שמור';
            b = (st.missed === 1 ? 'אתמול ניצלת יום חופש. ' : 'ניצלת ' + st.missed + ' ימי חופש. ') + (hook || 'תרגול קצר, והרצף ממשיך.'); k = 'streak_off';
          } else if (streak === 1) {
            t = '🔥 אתמול התחלת רצף';
            if (amt !== null && i === 1) { b = echoLine(); k = 'echo'; saidEcho = true; } else { b = hook || 'תרגול קצר, ויום 2 סגור.'; k = 'streak'; }
          } else {
            t = '🔥 רצף של ' + streak + ' ימים';
            b = hook || 'תרגול קצר, והרצף ממשיך.'; k = 'streak';
          }
        } else if (DO.enabled && streak >= DO.minStreak && st.left > 0) {
          t = '🔥 הרצף מוגן הלילה'; b = 'בחצות יופעל יום חופש. שיעור אחד עכשיו, והוא נשאר לך ללילה של שמירות.'; k = 'late_off';
        } else {
          t = '🔥 הרצף נגמר בחצות';
          // GPT: "עוד 3 שעות" must be true at the hour it shows, so the hours come from the reminder's own time
          b = 'עוד ' + (hoursLeft === 1 ? 'שעה' : hoursLeft + ' שעות') + ' לחצות. ' + (nx ? 'שיעור אחד' : 'תרגול קצר') + ', ו' + (streak === 1 ? 'הרצף שהתחלת ממשיך למחר.' : 'הרצף של ' + streak + ' ימים ממשיך למחר.'); k = 'late';
        }
      } else if (st.lost >= (+R.minStreak || 7) && st.missed >= 1 && st.missed <= (+R.withinDays || 0)) {
        if (sl === 0) { t = '🔥 אפשר להציל את הרצף'; b = 'הרצף של ' + st.lost + ' ימים נשבר, אבל לא סופית: ' + R.toPass + ' נכונות מתוך ' + R.questions + ', והוא חוזר.'; k = 'repair'; }
        else if (st.missed === +R.withinDays) { t = '🔥 הזדמנות אחרונה'; b = 'היום האחרון להחזיר את הרצף של ' + st.lost + ' ימים: ' + R.toPass + ' נכונות מתוך ' + R.questions + ', והוא חוזר.'; k = 'repair'; }
        else { line(); t = fire[0]; }
      } else if (sl === 0 && st.lost >= 2 && !saidBroken && st.missed >= 1 && st.missed <= 2) {
        saidBroken = true;
        t = '🔥 הרצף התאפס'; b = 'ההתקדמות שלך שמורה. ' + (alt || hook || 'תרגול קצר, וזה יום 1.'); k = 'restart'; saidAlt = !!alt;
      } else if (!nx) {
        if (sl === 0) { t = '🔥 מתחילים רצף היום?'; b = 'סיימת את כל השיעורים. תרגול קצר, ונראה כמה נשאר לך בראש.'; k = 'practice'; } else line();
      } else if (sl === 1) {
        if (i === 10 && (alt || topic[1])) { t = '🔥 מדליקים רצף חדש?'; b = alt || topic[1]; k = 'topic'; } else line();
      } else if (i <= 1) { t = '🔥 מתחילים רצף היום?'; b = hook; k = 'next'; }
      else if (i === 2 && amt !== null && !saidEcho) { t = '🔥 יום 1 ברצף מחכה'; b = echoLine(); k = 'echo'; saidEcho = true; }
      else if (i === 2) { t = '🔥 יום 1 ברצף מחכה'; b = alt || hook; k = alt ? 'topic' : 'what'; saidAlt = !!alt; }
      else if (i === 3 && alt && !saidAlt) { t = '🔥 מדליקים רצף חדש?'; b = alt; k = 'topic'; saidAlt = true; }
      else if (i === 3) { line(); }
      else if (i === 7) { t = '🔥 מדליקים רצף חדש?'; b = hook; k = 'week'; }
      else line();
      if (!b) return;
      if (it.saver && k !== 'late' && k !== 'late_off') return; // 0.76: the second reminder of a picked hour is only for a streak that ends tonight
      out.push({ id: it.id, kind: k, at: it.at, title: t || CFG.appName, body: b });
    });
    return out;
  }
  // how the reminders arrive, for the switch, the popups and the toast
  function remWhenText() { return remPickText() || (IS_NATIVE ? 'שתי הודעות ביום, בבוקר ו' + remEve().w + ', כל יום בשעה אחרת בין 8:00 ל-' + remEve().end : 'הודעה אחת בערב, החל מ-' + hourLabel()); }
  // 0.76: the same for someone who picked an hour (the reminder goes out a little before the hour they learned at, so
  // "לקראת"). '' = no picked hour
  function remPickText() {
    var at = remAtShown();
    if (!at) return '';
    return remSaverMin(remAtMin()) != null ? 'הודעה אחת לקראת ' + at + ' ואחת על הרצף בערב' : 'הודעה אחת ביום, לקראת ' + at;
  }
  // the goal in the reminder's own words: "אמרת עד 15 ₪" (plain text: the phone shows it as it is)
  function remGoalSay(pg) { var c = paCap(pg, S.pa && S.pa.amount); return pg.id === 'cap' && c > 0 ? 'עד ' + c + ' ₪' : pg.label; }
  // the four-weeks number waits locked for tomorrow's answer: it was shown locked on "נתראה מחר", or that screen is next
  // (the goal was set a moment ago, in the personal step that is still on the screen)
  function remGoalLocked() {
    var p = S.pa;
    if (!TM.seeYou || !p || p.wk || !(tmKeep() > 0)) return false;
    return !!p.lk || !!(session && session.pa && p.goalDay === dayKey() && doneCount() === 1);
  }
  function remGoalBody(pg, early) { return 'אמרת ' + remGoalSay(pg) + '. ' + (early ? 'איך הולך? ' : '') + 'תשובה אחת, והמספר שננעל אתמול נפתח.'; }
  // 0.44: a tap on a reminder lands on the next lesson's card (one more tap starts it), like a ?go= link
  // 0.71.3: the app now stays on the screen it was left on, so a tap on a reminder leaves a tab for home by itself (never a
  // lesson, a practice or a challenge in the middle, or something being typed)
  function remToHome() {
    if (['lesson', 'done', 'sim', 'home'].indexOf(view) < 0 && !(sheetOpen && sheetHasText())) setView('home');
  }
  function reminderLand(from) {
    if (cpReturnDue()) { cpReturn(from || 'reminder'); return; } // 0.88: the day after the calculator path
    var cur = currentLesson();
    // 0.74.1: with no finished lesson only the 'resume' reminder brings people here, back to the lesson they left
    if (!cur || !S.onboarded || (!doneCount() && !(S.inProgress && S.inProgress.lessonId === cur.id))) return;
    if (landOpen(from || 'reminder')) return; // 0.76: the day after the goal: the question itself, on a screen of its own
    if (paGoalDue()) { openAsked = true; remToHome(); return; } // 0.50: the goal card at the top of home comes first, with nothing over it
    openAsked = true;
    remToHome();
    setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) previewSheet(cur.id, from || 'reminder'); }, 500);
  }
  function nativeReminderPlan() {
    if (!IS_NATIVE) { webReminderPlan(); return; } // 0.56: the web's lines are planned at the same moments
    if (!S.reminder || !S.reminder.on) return;
    var list = reminderPersonal(nativeReminderItems()).concat(disRemItem()); // 0.89: and the one for the discharge
    remRemember(list);
    nativeCall('notifications.schedule', { items: list }).catch(function () { /* ignore */ });
  }
  function nativeReminderOn(from, fin) {
    fin = fin || function () { /* nothing waits */ };
    if (pushBusy || pushState() === 'on' || pushState() === 'unsupported') { fin(); return; }
    pushBusy = true;
    clearTimeout(askTimer);
    var permBefore = nativePerm; // 0.79: 'provisional' = the quiet permission was in place when the phone asked
    track('push_asked', { from: from, perm_before: permBefore });
    nativeCall('notifications.request').then(function (r) {
      pushBusy = false;
      nativePerm = (r && r.permission) || 'denied';
      if (r && r.show != null) nativeShow = r.show;
      nativePermVia = 'ask';
      try { nativePermNoted(); } catch (e) { /* the measurement never stops the reminder */ }
      nativePermVia = null;
      // 'provisional' after the question: the phone did not ask and kept the quiet permission. What is planned still
      // arrives, in the notification list, so the reminder counts as on (QuietTests watches that the phone does ask)
      if (nativePerm !== 'granted' && nativePerm !== 'provisional') {
        track('push_denied', { from: from, permission: nativePerm, perm_before: permBefore });
        askResult('denied', from, { permission: nativePerm, perm_before: permBefore });
        quietEnd('blocked');
        render();
        toast(ICON.bell + '<b>ההתראות חסומות.</b> מאפשרים אותן בהגדרות האייפון', '', 2600);
        fin();
        return;
      }
      S.reminder = { on: true, native: true, hour: RCFG.hour, since: dayKey() };
      S.reminderNo = null;
      save();
      notifNo(null);
      var pk = remAtMin() != null ? S.remAt : null; // 0.76: the hour the person picked, when there is one
      track('native_reminder_on', { hour: pk ? Math.floor(remAtMin() / 60) : RCFG.hour, from: from, pick: pk ? pk.pick : null, perm_before: permBefore,
        quiet_only: nativePerm === 'provisional', $set: { reminders: true } });
      askResult('on', from, { perm_before: permBefore });
      flush();
      nativeReminderPlan();
      quietEnd('reminder'); // 0.79: the reminder's own plan has just replaced the quiet message
      render();
      var nb = document.querySelector('#sheet [data-act="popup-reminder-on"]');
      if (nb) nb.outerHTML = '<p class="nudge">' + ICON.check + '<span>התראות דלוקות</span></p>';
      // 0.76: after the hour pick the next screen says the hour itself ("נתראה מחר ב-21:40")
      if (from !== 'time_pick') toast(ICON.bell + '<b>סגור.</b> ' + (pk ? 'תזכורת כל יום, לקראת ' + hhmm(pk.min) : 'תזכורת פעמיים ביום, בין 8:00 ל-' + remEve().end), 'info', 2600);
      fin();
    }).catch(function (e) {
      pushBusy = false;
      track('push_failed', { from: from, error: String((e && e.message) || e).slice(0, 60) });
      askResult('failed', from);
      toast(ICON.bell + '<b>לא הצלחתי להפעיל תזכורת</b>', '', 2600);
      fin();
    });
  }
  // a tap on a reminder brought the person in (asked once per tap: the phone hands it over and forgets it)
  function nativeReminderTapped() {
    nativeCall('launch.info').then(function (r) {
      if (r && r.notification) {
        var tp = remTapProps(r.notification.id); tp.app_open = true; tp.kind = r.notification.kind || 'daily'; track('push_clicked', tp);
        if (tp.kind === 'discharge' && disRemLive() && !paGoalDue() && !(session && view === 'lesson')) { openAsked = true; remToHome(); setTimeout(function () { if (view === 'home' && !sheetOpen && !tour) disRemSheet('push'); }, 500); return; }
        if (tp.kind === 'quiet' && quietOpen()) return; // 0.79: back into the lesson itself
        reminderLand();
      }
      else if (r && r.place) phonePlace(r.place);
    }).catch(function () { /* ignore */ });
  }
  // ---------- 0.75: the iPhone's own places (app 1.0.2): the streak widget and the menu of a long press on the icon ----------
  // The page works out what they show and hands it to the phone, so every word in them changes here, without an app update.
  // The widget gets two weeks ahead, because it goes on showing the right thing on days the app is not opened.
  var PHONE_DAYS = 14, phoneTimer = null, phoneSent = {};
  // the streak i days from now if no lesson comes before that day, and whether days off are what keeps it
  function streakAhead(i) {
    var n = currentStreak(), missed = S.lastDay === dayKey() ? i - 1 : i;
    if (!n || !isDayKey(S.lastDay)) return { n: 0, missed: 0 };
    if (missed <= 0) return { n: n, missed: 0, left: S.daysOff || 0 };
    var covered = DO.enabled && n >= DO.minStreak && S.daysOff >= missed && dayKey(addDays(parseDay(S.lastDay), 1)) >= (S.offSince || '');
    return covered ? { n: n, missed: missed, left: S.daysOff - missed } : { n: 0, missed: 0 };
  }
  function widgetData() {
    var today = new Date(), learned = S.lastDay === dayKey(), nx = currentLesson(), days = [];
    for (var i = 0; i < PHONE_DAYS; i++) {
      var day = addDays(today, i), st = streakAhead(i), done = i === 0 && learned, safe = DO.enabled && st.n >= DO.minStreak && st.left > 0, week = '';
      for (var w = 0; w < 7; w++) {
        var d = addDays(day, w - day.getDay()), k = dayKey(d), ahead = daysBetween(dayKey(today), k);
        week += S.days[k] > 0 ? '1' : S.offUsed.indexOf(k) >= 0 || (st.missed && ahead < i && ahead >= i - st.missed) ? 'o' : '-';
      }
      days.push({ d: dayKey(day), n: st.n, done: done, week: week,
        label: st.n === 1 ? 'יום ברצף' : 'ימים ברצף',
        line: done ? 'השיעור של היום נעשה' : st.n ? 'שיעור אחד, והרצף ממשיך' : 'שיעור אחד, ומתחיל רצף',
        eve: done ? '' : !st.n ? '' : safe ? 'יום חופש שומר על הרצף הלילה' : 'הרצף נגמר בחצות',
        hot: !done && st.n > 0 && !safe,
        short: done ? 'היום נעשה' : st.n ? 'חסר שיעור' : 'מתחילים היום' });
    }
    return { v: 1, eveHour: 19, start: 'מתחילים רצף היום', nextLabel: 'השיעור הבא', next: nx ? nx.title : '', days: days };
  }
  function shortcutData() {
    var nx = currentLesson(), left = toolInfo('left_at_discharge'), out = [];
    if (!S.onboarded || !doneCount()) return out;
    if (nx) out.push({ id: 'next', title: 'השיעור הבא', sub: nx.title, icon: 'play.fill' });
    if (left && left.open) out.push({ id: 'left', title: leftSoldier() ? 'כמה יישאר לי בשחרור?' : 'כמה יישאר לי בצד?', sub: '', icon: 'shekelsign.circle.fill' });
    return out;
  }
  // only what changed goes to the phone; an app from before 1.0.2 does not know these calls and is not asked again
  function phonePut(cmd, args, then) {
    var j = JSON.stringify(args);
    if (phoneSent[cmd] === false || phoneSent[cmd] === j) return;
    phoneSent[cmd] = j;
    nativeCall(cmd, args).then(function (r) { if (then) then(r); }, function (e) { phoneSent[cmd] = /unknown command/.test(String(e && e.message || e)) ? false : null; });
  }
  function phoneSync() {
    clearTimeout(phoneTimer); phoneTimer = null;
    if (!IS_NATIVE || !DATA) return;
    try {
      phonePut('widget.set', { data: JSON.stringify(widgetData()) }, widgetsNoted);
      phonePut('shortcuts.set', { items: shortcutData() });
    } catch (e) { /* the widget never stops the app */ }
  }
  function phoneSoon() {
    if (!IS_NATIVE || phoneTimer) return;
    phoneTimer = setTimeout(phoneSync, 400);
  }
  // the phone answers with the widgets that are on its screens (small, medium, lock). Jonathan, 25.12: "שנדע מי הוסיף את
  // זה": widget_added / widget_removed, and on the person: has_widget, widgets, widget_first_added
  function widgetsNoted(r) {
    if (!r || !Array.isArray(r.widgets)) return;
    var now = r.widgets.slice().sort(), KEY = 'dribit.widgets', was;
    phoneWidgets = now;
    if (now.length) widgetAskDone();
    try {
      was = (localStorage.getItem(KEY) || '').split(',').filter(Boolean);
      if (now.join() === was.join()) return;
      localStorage.setItem(KEY, now.join());
    } catch (e) { return; }
    var added = now.filter(function (k) { return was.indexOf(k) < 0; }), gone = was.filter(function (k) { return now.indexOf(k) < 0; });
    var send = function (event, kinds) {
      if (!kinds.length) return;
      var p = { kinds: kinds.join(), widgets: now.join() || 'none', streak: currentStreak(), lessons_done: doneCount(), days_since_first: daysBetween(S.firstDay, dayKey()),
        $set: { has_widget: now.length > 0, widgets: now.join() || 'none' } };
      if (event === 'widget_added') p.$set_once = { widget_first_added: dayKey() };
      track(event, p);
    };
    send('widget_removed', gone);
    send('widget_added', added);
  }
  // ---------- 0.82: the popup that offers the widget (Jonathan, 28.12: "תוסיף popup של להוסיף ווידגט"; config.widgetAsk) ----------
  // Only where the phone itself answered with its list of widgets (iPhone app 1.0.2) and the list is empty, and never to
  // someone who had one and took it off. Over home, after a lesson of a later day (never the first), so tomorrow's streak
  // is what is at stake. It takes the place of that day's "one more lesson" popup of the benefits, so nobody gets one more
  // popup than before, and it waits for another day when the day already had a question: a rating, a reminder, "how did it
  // go?" and the rest of WA_BUSY.
  // iPhone gives an app no way to add its widget, so the second sheet says how. The way is through "edit home screen": the
  // small squares at the top of the icon's own menu turn the icon INTO a widget (Jonathan lost his icon there, 25.12).
  var WA = CFG.widgetAsk || {}, WA_KEY = 'dribit.widgetAsk.v1', phoneWidgets = null, waLevelAt = 0;
  var WA_BUSY = { review_asked: 1, push_popup_shown: 1, time_pick_shown: 1, vip_unlocked: 1, partner_followup_shown: 1, user_feedback_prompt_shown: 1, thanks_shown: 1,
    group_invite_seen: 1, tools_intro_seen: 1, skins_intro_seen: 1, grant_ask_shown: 1 };
  // kept on the device: n = times shown, last = the day of the last one, learned / busy = days, had = there was a widget once, how = the steps were opened
  function waState() { try { var o = JSON.parse(localStorage.getItem(WA_KEY) || '{}'); return isRec(o) ? o : {}; } catch (e) { return {}; } }
  function waPut(k, v) { var o = waState(); if (o[k] === v) return; o[k] = v; try { localStorage.setItem(WA_KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function widgetAskNote(ev, p) {
    if (!WA.enabled || !IS_NATIVE) return;
    if (ev === 'lesson_completed' || ev === 'practice_completed') waPut('learned', dayKey());
    else if (ev === 'level_up') waLevelAt = Date.now();
    // the benefits popup of a finished lesson counts too; the box on the done screen and the popup of a new day do not
    else if (WA_BUSY.hasOwnProperty(ev) || (ev === 'vip_popup_shown' && p && p.kind === 'after')) waPut('busy', dayKey());
  }
  function widgetAskedToday() { return !!WA.enabled && IS_NATIVE && waState().last === dayKey(); }
  // widgetsNoted writes this key only when the list changed, so an empty one means a widget came and went
  function hadWidget() { try { return localStorage.getItem('dribit.widgets') !== null; } catch (e) { return true; } }
  function widgetAskDue() {
    if (!WA.enabled || !IS_NATIVE || NATIVE.platform !== 'ios' || !phoneWidgets || phoneWidgets.length) return false;
    var o = waState(), t = dayKey();
    if (o.had || hadWidget() || (+o.n || 0) >= (WA.maxShows || 2) || (isDayKey(o.last) && daysBetween(o.last, t) < (WA.everyDays || 7))) return false;
    if (S.firstDay === t || doneCount() < (WA.minLessons || 2) || !currentStreak() || o.learned !== t || o.busy === t) return false;
    return Date.now() - waLevelAt > 120000; // not on the heels of a new level
  }
  // the widget as it looks right now, next to the icon: both stay on the screen
  function widgetPicture() {
    var d = widgetData().days[0];
    return '<div class="wa-pic" aria-hidden="true"><div class="wa-widget"><span class="wa-num">' + ICON.flame + '<b>' + d.n + '</b></span><span class="wa-label">' + d.label + '</span>' +
      '<span class="wa-line">' + d.line + '</span></div><div class="wa-app"><img src="icons/icon-192.png" alt=""><span>' + esc(CFG.appName) + '</span></div></div>';
  }
  function widgetAskSheet() {
    if (!widgetAskDue()) return;
    openAsked = true;
    var n = (+waState().n || 0) + 1;
    waPut('n', n); waPut('last', dayKey());
    vipMark('a', dayKey()); // this popup stood in for the benefits one today
    track('widget_ask_shown', { n: n, streak: currentStreak(), lessons_done: doneCount(), day_n: daysBetween(S.firstDay, dayKey()), $set: { widget_ask_shown: n } });
    askOpenedAt = Date.now();
    openSheet('<div class="wa">' + widgetPicture() + '<h3>' + esc(WA.title) + '</h3><p class="lead">' + esc(WA.lead) + '</p>' +
      '<button class="btn gold" data-act="widget-how">' + esc(WA.how) + '</button>' +
      '<button class="btn text" data-act="widget-later">' + esc(WA.later) + '</button></div>', 'ask-widget');
  }
  function widgetHowSheet() {
    waPut('how', dayKey());
    // from iOS 18 "עריכה" opens a small menu; before it a plus in the corner does the same
    var steps = parseInt(NATIVE.os, 10) < 18 ? WA.stepsOld : WA.steps;
    openSheet('<div class="wa"><h3>' + esc(WA.howTitle) + '</h3><ol class="wa-steps">' + steps.map(function (x) {
      return '<li><span>' + esc(x).replace(/\*([^*]+)\*/g, '<b>$1</b>') + '</span></li>';
    }).join('') + '</ol><button class="btn gold" data-act="close-sheet">' + esc(WA.ok) + '</button></div>', 'ask-widget');
  }
  // the phone says there is a widget: no more asking, and a word to whoever just came back from adding it
  function widgetAskDone() {
    var o = waState();
    if (!WA.enabled || o.had) return;
    waPut('had', 1);
    if (o.how !== dayKey()) return;
    if (document.querySelector('#sheet .wa')) closeSheet();
    toast(ICON.check + '<span>' + esc(WA.added) + '</span>', 'good');
  }
  // a tap on the widget or on a line of the icon's menu
  function phonePlace(p) {
    var left = p.what === 'left', from = p.from === 'shortcut' ? 'shortcut' : 'widget';
    track(from + '_opened', { what: left ? 'left_at_discharge' : 'next_lesson', streak: currentStreak(), done_today: S.lastDay === dayKey(), lessons_done: doneCount() });
    if (!left) {
      // whoever tapped "the next lesson" gets it, also when a popup or another sheet is over home (typed text is kept)
      if (view === 'home' && sheetOpen && !sheetHasText() && currentLesson() && doneCount()) { openAsked = true; closeSheet(); }
      reminderLand(from); return;
    }
    var t = toolInfo('left_at_discharge');
    if (!t || !t.open || !S.onboarded || (sheetOpen && sheetHasText())) return;
    openAsked = true;
    if (view === 'lesson' && session) leaveSession('shortcut');
    if (view === 'sim') simLeave('shortcut');
    if (view !== 'tools') setView('tools');
    setTimeout(function () { if (view === 'tools') openTool('left_at_discharge', 'shortcut'); }, 300);
  }
  // 0.45.4 with iPhone app 1.0.1 (Jonathan 2.12: "איך אפשר לדעת אם האנשים האלה איכותיים... ספציפית מהאפל אדס"): once per
  // device, ask Apple (AdServices, through the app) whether this install came from an Apple Ads ad, and keep the answer
  // on the person (apple_ads true/false, campaign and keyword ids), so tools/ads-check.js can tell whether ad people
  // finish lessons and come back. No question to the person; Apple's answer has no personal details. Older app builds
  // do not know the command, so they are not asked; up to 5 tries over later opens if Apple has no answer yet.
  var ADS_KEY = 'dribit.adsAttribution.v1', adsBusy = false;
  function nativeAtLeast(v) {
    var a = String((NATIVE && NATIVE.appVersion) || '0').split('.'), b = v.split('.');
    for (var i = 0; i < 3; i++) { var x = +a[i] || 0, y = +b[i] || 0; if (x !== y) return x > y; }
    return true;
  }
  function nativeAdsAttribution() {
    if (!IS_NATIVE || NATIVE.platform !== 'ios' || !nativeAtLeast('1.0.1') || !S.share || adsBusy) return;
    var st = null;
    try { st = JSON.parse(localStorage.getItem(ADS_KEY) || 'null'); } catch (e) { return; }
    if (st && (st.done || st.tries >= 5)) return;
    st = st || { tries: 0 };
    st.tries++;
    var keep = function () { try { localStorage.setItem(ADS_KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } };
    keep();
    adsBusy = true;
    nativeCall('ads.attribution').then(function (r) {
      adsBusy = false;
      if (!r || typeof r.attribution !== 'boolean') {
        track('install_attribution_failed', { error: String((r && r.error) || 'no answer').slice(0, 40), try_n: st.tries });
        return;
      }
      st.done = dayKey(); st.ads = r.attribution; keep();
      acqFromAds(r.attribution); // 0.50: acquisition_source becomes apple_ads or app_store_organic
      var yes = r.attribution, props = { apple_ads: yes, try_n: st.tries };
      if (yes) {
        props.campaign_id = r.campaignId || null; props.ad_group_id = r.adGroupId || null; props.keyword_id = r.keywordId || null;
        props.ad_id = r.adId || null; props.conversion_type = r.conversionType || null; props.claim_type = r.claimType || null;
        props.click_date = r.clickDate || null;
      }
      props.$set_once = { apple_ads: yes, apple_ads_campaign_id: props.campaign_id || null, apple_ads_keyword_id: props.keyword_id || null, apple_ads_day: dayKey() };
      if (S.acq) props.$set = { acquisition_source: S.acq.s };
      track('install_attribution', props);
    }).catch(function () { adsBusy = false; });
  }
  // at every open and return: the permission may have changed in the phone's settings, and the plan moves a day on
  function nativeReminderSync() {
    var calm = function () { return (view === 'home' || view === 'profile') && !sheetOpen; }; // screens that show the reminder state
    nativeCall('notifications.status').then(function (r) {
      var was = nativePerm;
      nativePerm = (r && r.permission) || 'default';
      nativeShow = r && r.show != null ? r.show : null;
      try { nativePermNoted(); } catch (e) { /* 0.69.1: the measurement never stops the reminder sync */ }
      if (S.reminder && S.reminder.on) {
        // 'provisional' (app 1.0.2, the quiet permission): what is planned still arrives, in the notification list
        if (nativePerm !== 'granted' && nativePerm !== 'provisional') { disableReminder('permission'); if (calm()) render(); }
        else nativeReminderPlan();
      } else if (was !== nativePerm && calm()) render();
    }).catch(function () { /* ignore */ });
    nativeReminderTapped();
    nativeAdsAttribution();
  }

  // Two popups over home (Jonathan, 18.10 and 19.10), at most one per open (a fresh load, or a return after
  // OPEN_AWAY_MS away), a moment after home appears and after the last touch (so it does not slide up under a finger):
  // 1. "add to the home screen": on a phone, outside the installed app, at every open, until the app runs from the
  //    home screen. On iPhone it also unlocks notifications, so it comes first.
  // 2. "turn on notifications": at every open while they are off, after the first finished lesson, except for people
  //    who turned the reminder or usage sharing off themselves, and when the browser blocks notifications.
  var NOTIF_NO_KEY = 'dribit.notifNo.v1', ASKS_KEY = 'dribit.asks.v1';
  function notifRefused() { try { return !!localStorage.getItem(NOTIF_NO_KEY); } catch (e) { return true; } }
  function notifNo(why) { try { if (why) localStorage.setItem(NOTIF_NO_KEY, dayKey() + ' ' + why); else localStorage.removeItem(NOTIF_NO_KEY); } catch (e) { /* ignore */ } }
  function notifNoWhy() { try { return (localStorage.getItem(NOTIF_NO_KEY) || '').split(' ')[1] || ''; } catch (e) { return ''; } }
  function askCount(kind) {
    var c = {};
    try { c = JSON.parse(localStorage.getItem(ASKS_KEY) || '{}') || {}; } catch (e) { c = {}; }
    c[kind] = (+c[kind] || 0) + 1;
    c[kind + 'Day'] = dayKey();
    try { localStorage.setItem(ASKS_KEY, JSON.stringify(c)); } catch (e) { /* ignore */ }
    return c[kind];
  }
  // 0.40: after config.reminders.maxAsks asks the popup rests, and
  // comes back once every askAgainDays days. The card on home, the profile and the settings stay as they were.
  function notifAskRest() {
    var max = +RCFG.maxAsks || 0, gap = +RCFG.askAgainDays || 0;
    if (!(max > 0)) return false;
    try {
      var c = JSON.parse(localStorage.getItem(ASKS_KEY) || '{}') || {};
      if ((+c.notif || 0) < max) return false;
      if (!(gap > 0)) return true;
      if (!isDayKey(c.notifDay)) { c.notifDay = dayKey(); localStorage.setItem(ASKS_KEY, JSON.stringify(c)); return true; } // asked before 0.40: the rest starts today
      return daysBetween(c.notifDay, dayKey()) < gap;
    } catch (e) { return false; }
  }
  // a popup (or another sheet that owns this open) already showed. A reload the app makes for a new version is the
  // same open, so it keeps the flag (otherwise someone who just saw a popup would see one again right after it).
  var openAsked = (function () {
    try {
      var a = sessionStorage.getItem('dribit.asked');
      sessionStorage.removeItem('dribit.asked');
      return RELOAD_KIND === 'update' && a === '1';
    } catch (e) { return false; }
  })();
  function newOpen() { openAsked = false; paLater = null; }
  // stage 'welcome' (0.9.7, from the 15-20.10 data): a new person on a phone browser taps "יאללה, מתחילים" and is asked
  // first, before the status pick, while there is no progress to lose (on iPhone the home-screen app starts from zero).
  // stage 'home' (the default): the popup at every open, over home.
  function installAskState(stage) {
    if (!INSTALL.askEveryOpen || !canInstall() || !(IS_IOS || IS_ANDROID) || pushBusy) return null;
    if (stage === 'welcome') { if (!INSTALL.askBeforeStart || S.onboarded || hasProgress()) return null; }
    else if (!S.onboarded || !pastStatus()) return null;
    if (IS_ANDROID && S.installSeen) return null; // Android shares storage with the installed app: it is on this phone
    if (IS_IOS && S.giftPending) return null;     // a friend's gift waits for lesson 1 here (installing now would lose it)
    return IS_IOS ? 'ios' : deferredInstall ? 'prompt' : 'steps';
  }
  function notifAskState() {
    // the App Store app asks after the first lesson, like a browser (a permission question on the first screen gets a "no")
    if (!RCFG.askEveryOpen || !S.onboarded || !pastStatus() || (!doneCount() && (!isStandalone() || IS_NATIVE)) || pushBusy || notifRefused()) return null;
    if (doneCount() && !remAskReady()) return null; // 0.45: not before config.reminders.askAfterLessons lessons on the first day
    var st = pushState();
    if (st === 'off') return notifAskRest() ? null : 'off';
    return st === 'install' && !INSTALL.askEveryOpen ? 'install' : null; // iPhone in Safari: the install popup asks instead
  }
  // ---------- 0.28: the first-time walkthrough ----------
  // Jonathan (11.11): after the first lesson, a short step-by-step tour over a grey backdrop. Each screen is explained
  // only the first time it is opened (home right after lesson 1 and the status question; practice, tools and profile when
  // first entered). A step whose element is not on the screen is skipped. A screen counts as seen when its tour starts.
  function tourSteps(id) {
    var x2 = sbTiers()[0];
    if (id === 'home') return [
      { sel: '.node-wrap.current .node', area: '.node-wrap.current', shape: 'circle', title: 'השיעור הבא שלך',
        text: startTourSeen() ? 'העיגול המסומן הוא השיעור הבא בתור. השיעורים נפתחים אחד אחרי השני.'
          : 'כל עיגול במסלול הוא שיעור של כמה דקות. העיגול המסומן הוא הבא בתור, והשיעורים נפתחים אחד אחרי השני.' },
      { sel: '.topbar .stat.flame', shape: 'pill', title: 'הרצף',
        text: 'כמה ימים ברצף למדת. שיעור אחד ביום שומר עליו' + (x2 ? ', ומ-' + x2.days + ' ימים ברצף כל נקודה שווה יותר.' : '.') },
      { sel: '.topbar .stat.xp', shape: 'pill', title: 'הנקודות',
        text: 'על כל תשובה נכונה ועל כל שיעור. הנקודות מעלות אותך בשלבים, וכל שלב פותח משהו חדש.' },
      { sel: '.nav .nav-inner', title: 'עוד מסכים',
        text: 'תרגול, ' + (toolsTab() ? 'כלים ' : '') + 'ופרופיל מחכים כאן למטה. בכל מסך נסביר בקצרה, בפעם הראשונה שנכנסים אליו.' }
    ];
    // 0.40: the first open (startTourDue): one step, and its button starts the first lesson
    if (id === 'start') {
      var fl = currentLesson();
      return [{ sel: '.node-wrap.current .node', area: '.node-wrap.current', shape: 'circle', start: true, title: 'מתחילים כאן',
        text: 'כל עיגול במסלול הוא שיעור קצר. הראשון לוקח בערך ' + (fl ? lessonMinutes(fl) : 3) + ' דקות, בלי הרשמה.' }];
    }
    if (id === 'practice') return [
      { sel: '.practice-card', title: 'תרגול מהיר',
        text: 'שאלות חזרה מהשיעורים שסיימת. שאלות שטעית בהן חוזרות קודם, עד שהן יושבות בראש.' }
    ];
    if (id === 'tools') {
      var first = toolList().filter(function (t) { return t.open; })[0];
      return [
        { sel: '.tools-next', title: 'הכלי הבא',
          text: 'כל כמה שלבים נפתח כלי שמחשב בשבילך. כאן רואים כמה נקודות חסרות עד הכלי הבא.' },
        first
          ? { sel: '.tool-list > :first-child', title: 'כלי פתוח', text: 'לוחצים, עונים על כמה שאלות, והכלי מחשב. הסכומים שלך נשארים רק בטלפון.' }
          : { sel: '.tool-list > :first-child', title: 'כלי נעול', text: 'לוחצים כדי לראות מה הוא עושה ואיזה שיעור מקרב אליו.' }
      ];
    }
    if (id === 'profile') return [
      glowOn() ? { sel: '.rank-card', title: 'הפרס הבא', text: 'מה נפתח לך בשלב הבא, וכמה נקודות נשארו עד אליו.' }
        : { sel: '.rank-card', title: 'השלב שלך', text: 'כמה נקודות נשארו עד השלב הבא, ומה הוא פותח לך.' },
      { sel: '.skins-card', title: 'הצבעים', text: 'כל כמה שלבים נפתח צבע חדש לאפליקציה. לוחצים על צבע פתוח כדי להחליף.' },
      { sel: '.status-card', title: 'המצב שלך', text: 'לפי זה בוחרים לך שיעורים. משהו השתנה? מעדכנים כאן, והמסלול מתעדכן איתך.' }
    ];
    return [];
  }
  var tour = null, tourTimer = null;
  function tourActive() { return !!tour; }
  // the screen on show has a tour that was not seen yet (never in a lesson). Home and practice: only after lesson 1 and the
  // status question (home before it is for starting the first lesson; practice has nothing to show yet).
  // 0.32 (Jonathan, 17.11: "לא עשיתי שיעור ראשון ואני עובר לפרופיל, אמור להיות טטוריאל"): profile and tools explain
  // themselves on the first visit even before lesson 1.
  var TOUR_EARLY = { profile: true, tools: true };
  function tourDue(v) {
    v = v || view;
    var ready = TOUR_EARLY[v] ? inApp() : (S.onboarded && !!S.status && doneCount() > 0);
    return TOUR_IDS.indexOf(v) >= 0 && ready && !!S.tour && S.tour[v] === false &&
      (v !== 'tools' || toolsTab()) && !(v === 'home' && (S.inProgress || PRC && paGoalDue())); // 0.74.1: yesterday's question comes before the walkthrough
  }
  // 0.40 (Jonathan, 23.11: "אותו דבר אני רוצה גם למסך של השיעורים"): the first open of a new person gets the same grey
  // backdrop over the path, with the first lesson lit and a button that starts it (before, it needed two taps and had no
  // start button). One step only, since a tour
  // of several steps before the first lesson is more to read before anything happens. It comes back at every open until
  // the lesson was started from it or it was skipped. Kept on the device only, never in a transfer code.
  var START_TOUR_KEY = 'dribit.startTour.v1';
  function startTourSeen() { try { return !!localStorage.getItem(START_TOUR_KEY); } catch (e) { return true; } }
  function startTourMark() { try { localStorage.setItem(START_TOUR_KEY, dayKey()); } catch (e) { /* ignore */ } }
  function startTourDue() {
    // 0.88: someone who finished the calculator path was just told "see you tomorrow"; no window that asks to start a lesson now
    return view === 'home' && HOME_FIRST && !doneCount() && !S.inProgress && !JUMP && !IN_FRAME && !startTourSeen() && !!currentLesson() && !cpOwed();
  }
  // called after each render of a main screen: a running tour follows the new page; a due one starts once the page is still
  function tourAfterRender() {
    if (tour) { if (tour.view === view) tourPlace(true); else tourEnd('left'); return; }
    clearTimeout(tourTimer);
    var first = startTourDue();
    if (!first && !tourDue()) return;
    var v = view;
    // home scrolls to the next lesson first (revealCurrent); the tour waits for it
    tourTimer = setTimeout(function () {
      if (tour || view !== v || sheetOpen || document.visibilityState === 'hidden') return;
      if (first) { if (startTourDue()) tourStart('start'); return; }
      if (tourDue(v)) tourStart(v);
    }, first ? 450 : v === 'home' ? 750 + Math.max(0, mapAnimUntil - Date.now()) : 350);
  }
  function tourStart(v) {
    var steps = tourSteps(v).filter(function (st) { return tourTarget(st); });
    if (v !== 'start') { S.tour[v] = true; save(); }
    if (!steps.length) return;
    tour = { id: v, view: v === 'start' ? 'home' : v, steps: steps, i: 0 };
    var el = document.createElement('div');
    el.id = 'tour';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'הסבר קצר על המסך');
    el.innerHTML = '<div class="tour-hole"></div><div class="tour-tip" tabindex="-1" aria-live="polite"></div>';
    document.body.appendChild(el);
    tour.el = el;
    el.addEventListener('click', tourClick);
    el.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    window.addEventListener('resize', tourResize);
    track('tour_started', { screen: v, steps: steps.length, lessons_done: doneCount(), n: v === 'start' ? askCount('startTour') : undefined });
    requestAnimationFrame(function () { if (tour) { el.classList.add('on'); tourShow(); tourWatch(); } });
  }
  // 0.61.2 (a user's screenshot, 15.12: the gold ring sat about 26px above the first lesson's circle). The ring is placed
  // once, in screen coordinates, and the page under it can still move: on a first open the fonts arrive after the first
  // paint, the unit's title wraps to a second line, and the whole path slides down while the ring stays. So while a tour
  // is on show, every frame checks where the lit element is now, and the ring and the bubble follow it at once.
  function tourWatch() {
    if (!tour) return;
    var t = tourTarget(tour.steps[tour.i]), a = tour.at;
    if (t && a) {
      var r = t.getBoundingClientRect();
      if (Math.abs(r.left - a.l) > 0.5 || Math.abs(r.top - a.t) > 0.5 || Math.abs(r.width - a.w) > 0.5 || Math.abs(r.height - a.h) > 0.5) {
        tour.el.classList.add('follow');
        tourPlace(true);
        track('tour_moved', { screen: tour.id, step: tour.i + 1, dy: Math.round(r.top - a.t), dx: Math.round(r.left - a.l) });
      }
    }
    tour.raf = requestAnimationFrame(tourWatch);
  }
  function tourTarget(st) {
    var t = root && root.querySelector(st.sel);
    if (!t) return null;
    var r = t.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? t : null;
  }
  function tourShow() {
    var st = tour.steps[tour.i], last = tour.i === tour.steps.length - 1, n = tour.steps.length;
    var tip = tour.el.querySelector('.tour-tip');
    tip.classList.toggle('tt-start', !!st.start);
    if (st.start) tip.innerHTML = '<h3>' + esc(st.title) + '</h3><p>' + esc(st.text) + '</p>' +
      '<button class="btn gold tt-next" data-tour="go">' + ICON.play + 'להתחיל את השיעור</button>' +
      '<button class="tt-later" data-tour="skip">קודם להסתכל מסביב</button>';
    else tip.innerHTML = (n > 1 ? '<div class="tt-top"><span class="tt-dots" aria-label="' + (tour.i + 1) + ' מתוך ' + n + '">' +
        tour.steps.map(function (s, i) { return '<i' + (i === tour.i ? ' class="on"' : i < tour.i ? ' class="past"' : '') + '></i>'; }).join('') + '</span>' +
        (last ? '' : '<button class="tt-skip" data-tour="skip">דילוג</button>') + '</div>' : '') +
      '<h3>' + esc(st.title) + '</h3><p>' + esc(st.text) + '</p>' +
      '<button class="btn tt-next" data-tour="next">' + (last ? 'הבנתי' : 'הבא') + '</button>';
    tip.classList.remove('in');
    tour.el.classList.remove('follow');
    tourPlace(false);
    void tip.offsetWidth;
    tip.classList.add('in');
    try { tip.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  // puts the hole over the step's element (scrolled into view if needed) and the bubble above or under it
  function tourPlace(quiet) {
    if (!tour) return;
    var st = tour.steps[tour.i], t = tourTarget(st);
    if (!t) { if (quiet) return; tourNext(); return; }
    var vh = window.innerHeight, vw = document.documentElement.clientWidth;
    var bar = document.querySelector('.topbar'), nav = document.querySelector('.nav');
    var topLim = bar ? bar.getBoundingClientRect().bottom : 0, botLim = nav ? nav.getBoundingClientRect().top : vh;
    var fixed = !!t.closest('.topbar, .nav'), ar = st.area && root.querySelector(st.area);
    var tip = tour.el.querySelector('.tour-tip'), gap = 16, th = tip.offsetHeight;
    // the lit part: the element, and its area (the next lesson's name under its circle), which the bubble keeps clear of
    function box() {
      var a = t.getBoundingClientRect(), b = ar ? ar.getBoundingClientRect() : a;
      return { r: a, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) };
    }
    var B = box(), r = B.r;
    if (!fixed) {
      var cut = B.top < topLim + 8 || B.bottom > botLim - 8;
      var noRoom = vh - B.bottom < th + gap + 8 && B.top - topLim < th + gap + 8;
      if (cut || noRoom) {
        // the element near the top with the bubble under it, when both fit; otherwise a little above the middle
        var fits = B.bottom - B.top + gap + th < vh - topLim - 24;
        window.scrollBy(0, B.top - (topLim + (fits ? 14 : Math.max(16, (botLim - topLim - (B.bottom - B.top)) * 0.3))));
        B = box(); r = B.r;
      }
    }
    tour.at = { l: r.left, t: r.top, w: r.width, h: r.height };
    var pad = st.shape === 'circle' ? 10 : 6;
    var x = r.left - pad, y = r.top - pad, w = r.width + pad * 2, h = r.height + pad * 2;
    if (st.shape === 'circle') { var d = Math.max(w, h); x = r.left + r.width / 2 - d / 2; y = r.top + r.height / 2 - d / 2; w = h = d; }
    // an element as wide as the screen (the tab bar) keeps its lit frame inside the screen
    var x2 = Math.min(x + w, vw - 4), y2 = Math.min(y + h, vh - 4);
    x = Math.max(4, x); y = Math.max(4, y); w = x2 - x; h = y2 - y;
    var hole = tour.el.querySelector('.tour-hole');
    hole.style.left = x + 'px'; hole.style.top = y + 'px'; hole.style.width = w + 'px'; hole.style.height = h + 'px';
    hole.style.borderRadius = st.shape === 'circle' ? '50%' : st.shape === 'pill' ? (h / 2) + 'px' : '20px';
    var ay = Math.min(y, B.top), ah = Math.max(y + h, B.bottom) - ay;
    var below = (ay + ah / 2) < vh / 2;
    if (below && ay + ah + gap + th > vh - 8) below = false;
    if (!below && ay - gap - th < 8) below = true;
    var ty = below ? ay + ah + gap : ay - gap - th;
    ty = Math.max(8, Math.min(ty, vh - th - 8));
    tip.style.top = ty + 'px';
    tip.classList.toggle('below', below);
    // the little arrow points at the element's middle
    var tr = tip.getBoundingClientRect(), ax = Math.max(22, Math.min(r.left + r.width / 2 - tr.left, tr.width - 22));
    tip.style.setProperty('--ax', ax + 'px');
    tip.style.setProperty('--vw', vw + 'px');
  }
  var tourResizeT = null;
  function tourResize() { clearTimeout(tourResizeT); tourResizeT = setTimeout(function () { tourPlace(true); }, 80); }
  function tourClick(e) {
    e.stopPropagation();
    var b = e.target.closest('[data-tour]');
    if (b && b.getAttribute('data-tour') === 'skip') { sfx.tap(); tourEnd('skipped'); return; }
    if (tour && tour.id === 'start') {
      // the button and the lit circle start the lesson; a tap on the grey part points back at the button
      var h = tour.el.querySelector('.tour-hole').getBoundingClientRect();
      var onHole = e.clientX >= h.left && e.clientX <= h.right && e.clientY >= h.top && e.clientY <= h.bottom;
      if ((b && b.getAttribute('data-tour') === 'go') || onHole) { tourGo(onHole && !b ? 'circle' : 'button'); return; }
      if (e.target.closest('.tour-tip')) return;
      var tip = tour.el.querySelector('.tour-tip');
      tip.classList.remove('tt-nudge'); void tip.offsetWidth; tip.classList.add('tt-nudge');
      tour.nudges = (tour.nudges || 0) + 1;
      return;
    }
    // a tap anywhere moves on: the walkthrough never blocks the app
    sfx.tap();
    tourNext();
  }
  function tourGo(by) {
    if (!tour) return;
    tour.by = by;
    tourEnd('go');
    beginFirst('tour');
  }
  function tourNext() {
    if (!tour) return;
    if (tour.i >= tour.steps.length - 1) { tourEnd('done'); return; }
    tour.i++;
    tourShow();
  }
  function tourKey(e) {
    if (!tour) return false;
    if (e.key === 'Escape') { tourEnd('skipped'); return true; }
    if (tour.id === 'start') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tourGo('key'); } return true; }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowLeft') { e.preventDefault(); tourNext(); return true; }
    if (e.key === 'ArrowRight' && tour.i > 0) { e.preventDefault(); tour.i--; tourShow(); return true; }
    return true;
  }
  // how: done (the last step), skipped, left (the screen changed), sheet (a popup took over)
  function tourEnd(how) {
    if (!tour) return;
    var t = tour;
    tour = null;
    cancelAnimationFrame(t.raf);
    window.removeEventListener('resize', tourResize);
    track('tour_finished', { screen: t.id, how: how, step: t.i + 1, steps: t.steps.length, by: t.by, nudges: t.nudges });
    if (t.id === 'start' && (how === 'go' || how === 'skipped')) startTourMark();
    var el = t.el;
    if (how === 'left' || how === 'sheet' || how === 'go' || reducedMotion()) el.remove();
    else { el.classList.remove('on'); el.classList.add('out'); setTimeout(function () { el.remove(); }, 260); }
    // the popups that waited for the tour (install, notifications) may come now
    if (t.view === 'home' && view === 'home' && how !== 'sheet') maybeAsk();
  }

  var askTimer = null, lastTouchAt = 0, askOpenedAt = 0;
  function maybeAsk() {
    clearTimeout(askTimer);
    // 0.74: 'after' and 'open' come right after a lesson, also when this open already had its popup
    // 0.74.1: while yesterday's question waits open on home, nothing but a popup of a finished lesson comes over it
    var asked = function () { return openAsked || !!(PRC && paGoalDue() && paLater !== dayKey()); };
    var vk = function () { var k = vipKind(); return k && (k !== 'back' || !asked()) ? k : null; };
    var wd = function () { return vipKind() !== 'open' && widgetAskDue(); }; // 0.82: right after a lesson too, in place of 'after'
    if ((asked() && !vk() && !wd()) || view !== 'home' || sheetOpen || tour || tourDue('home') || !doneCount() || !pastStatus() || !(vk() || wd() || thanksDue() || socAskDue() || followDue() || disRemDue() || toolsIntroDue() || skinsIntroDue() || installAskState() || notifAskState() || fbInviteDue())) return;
    askTimer = setTimeout(function tick() {
      var quiet = Date.now() - lastTouchAt;
      if (quiet < 700) { askTimer = setTimeout(tick, 700 - quiet); return; }
      var v = vk(), w = wd();
      if ((asked() && !v && !w) || view !== 'home' || sheetOpen || tour || tourDue('home') || document.visibilityState === 'hidden') return;
      if (asked()) { if (w) widgetAskSheet(); else vipSheet(v); }
      else if (thanksDue()) thanksSheet(thanksDue());
      else if (socAskDue()) { openAsked = true; socInviteSheet(S.social.group, null, 'link'); } // 0.31: the group they were invited to comes first
      else if (followDue()) followSheet(); // 0.78: "how did it go?" two days after a tap on a partner's link
      else if (disRemDue()) disRemSheet('home'); // 0.89: the reminder they asked for
      else if (isStandalone() && notifAskState()) notifAskSheet(); // 0.21: in the home-screen app notifications come first
      else if (w) widgetAskSheet();
      else if (v) vipSheet(v);
      else if (toolsIntroDue()) { openAsked = true; toolsIntro(); } else if (skinsIntroDue()) { openAsked = true; skinsIntro(); }
      else if (installAskState()) installAskSheet(); else if (notifAskState()) notifAskSheet();
      else if (fbInviteDue()) fbInviteSheet(); // 0.54: last, so it never pushes another ask aside
    }, 700);
  }
  function installAskSheet(stage) {
    stage = stage === 'welcome' ? 'welcome' : 'home';
    var st = installAskState(stage);
    if (!st) return;
    openAsked = true;
    track('install_popup_shown', { variant: st, n: askCount('install'), lessons_done: doneCount(), stage: stage });
    askOpenedAt = Date.now();
    var name = esc(CFG.appName), welcome = stage === 'welcome', tag = '" data-variant="' + st + '" data-stage="' + stage + '"';
    // 0.21 (Jonathan, 3.11): only "add to the home screen", plus notifications, nothing else. On iPhone notifications work
    // only from the home-screen app, so they are asked there, at its first open (notifAskState).
    var notif = !welcome && !IS_IOS && pushState() === 'off' && !notifRefused();
    openSheet((welcome ? '<div class="eyebrow">לפני שמתחילים</div>' : '<div class="ask-ic">' + ICON.addHome + '</div>') +
      '<h3>להוסיף את ' + name + ' למסך הבית</h3>' +
      '<p class="lead">' + (IS_IOS ? 'רק שם ההתקדמות נשמרת בבטחה, ורק משם מגיעה התזכורת היומית ששומרת על הרצף.'
        : 'נפתחת מהאייקון, במסך מלא, וגם בלי קליטה.') + '</p>' + playNote() +
      '<button class="btn gold" data-act="install-popup-go' + tag + '>' + ICON.addHome + 'להוסיף למסך הבית</button>' +
      (notif ? '<button class="btn ghost" data-act="popup-reminder-on" data-from="install_popup">' + ICON.bell + 'להדליק התראות</button>' : '') +
      '<button class="btn text" data-act="install-popup-later' + tag + '>' + (welcome ? 'להמשיך בדפדפן' : 'אחר כך') + '</button>', 'ask-install' + (welcome ? ' ask-welcome' : ''));
  }
  function notifAskSheet() {
    var st = notifAskState();
    if (!st) return;
    openAsked = true;
    // counts as one "not now" of the home reminder card, so the same ask does not wait under the popup
    // (turning the reminder on clears it)
    S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() };
    save();
    if (root.querySelector('.reminder-card')) render();
    track('push_popup_shown', { state: st, placement: 'home', n: askCount('notif'), lessons_done: doneCount() });
    askOpenedAt = Date.now();
    openSheet('<div class="ask-ic">' + ICON.bell + '</div>' + (st === 'install'
      ? '<h3>תזכורת יומית באייפון</h3><p class="lead">באייפון התראות עובדות רק מהאפליקציה שבמסך הבית. מוסיפים אותה פעם אחת, ושם מדליקים תזכורת.</p>' +
        '<button class="btn gold" data-act="install" data-placement="popup">איך מתקינים</button>'
      : '<h3>להדליק התראות?</h3><p class="lead">' + (remPickText() || (IS_NATIVE ? 'שתי הודעות קצרות ביום, בבוקר ו' + remEve().w : 'הודעה קצרה אחת בערב')) + ', רק בימים שעוד לא עשית שיעור. ככה הרצף לא נשבר.</p>' +
        (S.share || IS_NATIVE ? '' : '<p class="fine">התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.</p>') +
        '<button class="btn gold" data-act="popup-reminder-on">' + ICON.bell + 'להדליק התראות</button>') +
      '<button class="btn text" data-act="popup-later">לא עכשיו</button>');
  }

  // the home card: after the first finished lesson, until it is turned on or declined twice (a week apart)
  function reminderCardState() {
    if (!doneCount() || !remAskReady() || (!S.share && !IS_NATIVE)) return null;
    var st = pushState();
    if (st !== 'off' && !(st === 'install' && S.installHidden)) return null;
    var no = S.reminderNo;
    if (no && (no.count >= 2 || daysBetween(no.day, dayKey()) < 7)) return null;
    return st;
  }
  function reminderRow() {
    var st = pushState();
    if (st === 'unsupported') return '';
    var daily = remWhenText() + ', רק אם עוד לא עשית שיעור באותו יום.';
    var note = st === 'install' ? 'באייפון זה עובד רק מהאפליקציה המותקנת במסך הבית.'
      : st === 'denied' ? (IS_NATIVE ? 'ההתראות חסומות. מאפשרים אותן בהגדרות האייפון, תחת ' + esc(CFG.appName) + ', וחוזרים לכאן.' : 'ההתראות חסומות. מאפשרים אותן בהגדרות הדפדפן או הטלפון ופותחים שוב.')
      : (st === 'off' && !S.share && !IS_NATIVE) ? daily + ' התזכורת עובדת דרך נתוני השימוש, ולכן הדלקה שלה מדליקה גם את שיתוף נתוני השימוש האנונימיים.'
      : daily;
    var ctrl = (st === 'on' || st === 'off')
      ? '<button class="switch" role="switch" aria-labelledby="rem-l" aria-checked="' + (st === 'on') + '" data-act="reminder-toggle"></button>' : '';
    return '<div class="card"><div class="toggle-row"><h2 id="rem-l">תזכורת יומית</h2>' + ctrl + '</div><p class="fine">' + note + '</p>' +
      (st === 'install' ? '<button class="btn ghost" data-act="install" data-placement="profile">איך מתקינים</button>' : '') +
      (st === 'denied' && IS_NATIVE ? '<button class="btn ghost" data-act="native-settings">לפתוח את ההגדרות</button>' : '') + '</div>';
  }

  // 0.63: the same switch as one line in the profile's settings list (the card above stays for "the reminder is off")
  function reminderSetRow() {
    var st = pushState();
    if (st === 'unsupported') return '';
    var note = st === 'install' ? 'באייפון זה עובד רק מהאפליקציה המותקנת במסך הבית.'
      : st === 'denied' ? (IS_NATIVE ? 'ההתראות חסומות. מאפשרים אותן בהגדרות האייפון, תחת ' + esc(CFG.appName) + ', וחוזרים לכאן.' : 'ההתראות חסומות. מאפשרים אותן בהגדרות הדפדפן או הטלפון ופותחים שוב.')
      : remWhenText() + ', רק אם עוד לא עשית שיעור באותו יום.';
    if (st === 'on' || st === 'off') return setSwitch('rem-l', 'תזכורת יומית', st === 'on', 'reminder-toggle', note) +
      // 0.76: the hour can be changed here (the iPhone app, where the phone itself shows the reminder)
      (st === 'on' && IS_NATIVE && TM.timePick ? setRow('data-act="tm-change"', 'שעת התזכורת', remAtShown() ? ltr(remAtShown()) : 'בבוקר ו' + remEve().w) : '');
    return '<div class="set-row tog"><span class="set-l" id="rem-l">תזכורת יומית<small>' + note + '</small></span></div>' +
      (st === 'install' ? setRow('data-act="install" data-placement="profile"', 'איך מתקינים', '') : '') +
      (st === 'denied' && IS_NATIVE ? setRow('data-act="native-settings"', 'לפתוח את ההגדרות', '') : '');
  }

  // ---------- Install and updates ----------
  function installFlow(placement) {
    track('install_clicked', { method: deferredInstall ? 'prompt' : IS_IOS ? 'ios_steps' : 'steps', placement: placement, lessons_done: doneCount() });
    if (deferredInstall) {
      var p = deferredInstall;
      deferredInstall = null;
      p.prompt();
      if (p.userChoice) p.userChoice.then(function (c) { track('install_choice', { outcome: c.outcome }); render(); });
      return;
    }
    pointerSheet();
  }

  // ---------- Invite friends (config.invite) ----------
  var INVITE = CFG.invite || { enabled: false };
  if (INVITE.afterLessons == null) INVITE.afterLessons = 2;
  // 0.71.5: the link leads to an invitation page of its own (landing/i/, landing/g/): its picture and title are what
  // WhatsApp shows with the message. On an iPhone it opens the installed app (from 1.0.2), or shows the way to it;
  // everyone else goes on to the web app at once.
  function inviteUrl(group) {
    var base = String(INVITE.url || '').trim() || (location.origin + location.pathname + 'landing/');
    // 0.31: with the friends server, the link carries my code (r=), so a friend who finishes a lesson counts for me,
    // and a group's code (g=)
    var q = (group ? ['g=' + group] : []).concat(socOn() && S.social.ref ? ['r=' + S.social.ref] : []);
    return base + (group ? 'g/' : 'i/') + (q.length ? '?' + q.join('&') : '');
  }
  // the day off for sharing the link: once every inviteEveryDays days, and only while fewer than maxHeld are held
  function inviteOffState() {
    if (!DO.enabled || !DO.invite) return { on: false, ready: false, wait: 0, full: false };
    var wait = 0;
    if (S.inviteOffDay) {
      var since = daysBetween(S.inviteOffDay, dayKey());
      wait = since < 0 ? 0 : Math.max(0, DO.inviteEveryDays - since);
    }
    var full = S.daysOff >= DO.maxHeld;
    return { on: true, wait: wait, full: full, ready: !wait && !full };
  }
  // called when the share sheet finished or the WhatsApp link opened (never on cancel). It rewards sharing the link,
  // not a friend joining: the app cannot know that.
  function grantInviteOff(method) {
    // 0.36: sending the link also fills the battery (once a day); it gets its own toast and the screen redraws
    if (enShareRefill(method)) {
      var off = grantInviteOff2(method, true);
      toast(batteryIcon(enMax(), enMax()) + '<b>הסוללה מלאה!</b><span>תודה ששלחת לחבר' + (off ? ', וקיבלת גם יום חופש לרצף' : '') + '. יאללה לשיעור הבא.</span>', 'info', 4000);
      if (document.querySelector('#sheet .energy-sheet')) closeSheet();
      if (view === 'done' && root) {
        [].forEach.call(root.querySelectorAll('.energy-done, [data-from="energy_done"]'), function (e) { e.remove(); });
        var note = root.querySelector('.invite-note'); if (note) note.outerHTML = inviteNote();
      } else if (view !== 'lesson' && !sheetOpen && inApp()) render();
      return;
    }
    grantInviteOff2(method, false);
  }
  // the day off for sharing; quiet = no toast and no redraw (the battery refill above speaks for both). true = given
  function grantInviteOff2(method, quiet) {
    var o = inviteOffState();
    if (!o.on) {
      if (quiet) return false;
      if (method === 'native') toast(ICON.check + '<b>תודה!</b><span>ללמוד ביחד מחזיק יותר</span>', 'info', 2600);
      return false;
    }
    var reason = o.wait ? 'weekly_cap' : o.full ? 'max_held' : 'ok';
    if (reason === 'ok') {
      S.daysOff = Math.min(DO.maxHeld, S.daysOff + DO.invite);
      S.inviteOffDay = dayKey();
      save();
      track('day_off_earned', { source: 'invite', added: DO.invite, held: S.daysOff, at_cap: false });
    }
    track('invite_reward', { given: reason === 'ok', reason: reason, method: method, held: S.daysOff });
    if (quiet) return reason === 'ok';
    toast(ICON.dayoff + (reason === 'ok'
      ? '<b>נוסף לך יום חופש לרצף</b><span>על שיתוף הקישור. יש לך עכשיו ' + S.daysOff + '.</span>'
      : reason === 'weekly_cap'
        ? '<b>תודה ששיתפת!</b><span>יום חופש לרצף על שיתוף מקבלים פעם בשבוע. הבא ' + (o.wait === 1 ? 'מחר' : 'בעוד ' + o.wait + ' ימים') + '.</span>'
        : '<b>תודה ששיתפת!</b><span>יש לך כבר ' + DO.maxHeld + ' ימי חופש לרצף, המקסימום.</span>'), 'info', 4000);
    // the done screen is not redrawn (its count-up would start again): only its invite note changes
    if ((view === 'profile' || view === 'home') && !sheetOpen) render();
    else if (view === 'done' && root) { var note = root.querySelector('.invite-note'); if (note) note.outerHTML = inviteNote(); }
    return reason === 'ok';
  }
  function inviteNote() {
    var io = inviteOffState();
    if (!io.on) return '';
    return '<p class="fine invite-note">' + (DO.friendGift ? 'חבר חדש שמתחיל מהקישור מקבל ' + DO.friendGift + ' ימי חופש לרצף אחרי השיעור הראשון.' : '') +
      (io.ready ? ' ולך: יום חופש לרצף על השיתוף.' : io.full ? '' : ' יום החופש הבא שלך על שיתוף: ' + (io.wait === 1 ? 'מחר.' : 'בעוד ' + io.wait + ' ימים.')) + '</p>';
  }
  // the message, without the link (the link goes on its own line under it).
  // 0.71.5 (Jonathan 25.12: "זה לא מצחיק, זה קרינג'י רצח" on "נראה אותך עוקף אותי 😂", and "2 ימי חופש לרצף ... לא כל כך
  // ברור"): a question the friend wants answered, one plain line on what the app is, no jokes about streaks and no gift
  // that means nothing before the first lesson. Short, no gendered "בוא/בואי", no other brand's name (0.66).
  function inviteText(from, lesson, group) {
    var name = CFG.appName, free = 'בחינם, בלי הרשמה:';
    if (from === 'group' && group) {
      var gr = socBoards[group] || S.social.groups.filter(function (x) { return x.code === group; })[0] || { name: group };
      return 'יש לנו קבוצה ב' + name + ': ' + gr.name + ' \uD83C\uDFC6\n' +
        'לומדים על כסף כמה דקות ביום, ורואים מי במקום הראשון. כל שבוע מתחילים מאפס.\n' +
        'קוד הקבוצה: ' + group; // socCodeIn reads the code out of this line when the whole message is pasted
    }
    if (from === 'challenge' && lesson && session && session.firstTry > 0) {
      // the title stands after a colon: many titles carry quote marks of their own (עו"ש)
      return session.firstTryRight + ' מתוך ' + session.firstTry + ' יצא לי בשיעור ב' + name + ': ' + lesson.title + '\n' +
        (session.firstTryRight === session.firstTry ? 'כמה ייצא לך?' : 'אפשר יותר מזה?') + ' לוקח כמה דקות. ' + free;
    }
    if (from === 'done' && lesson) return 'סיימתי עכשיו שיעור ב' + name + ': ' + lesson.title + '\nשיעורים של כמה דקות על כסף, בלי לחפור. ' + free;
    // before and during the service the money at the discharge is the question; after it, the salary
    return (!S.status || S.status === 'sadir' || S.status === 'pre'
      ? 'ידעת כמה כסף מחכה לך בשחרור? \uD83D\uDCB0\n' + name + ' מראה לך את הסכום, ומלמדת מה לעשות איתו. שיעורים של כמה דקות, בלי לחפור.\n'
      : 'כמה מהמשכורת שלך נשאר בסוף החודש? \uD83D\uDCB0\n' + name + ' מלמדת לנהל את הכסף בשיעורים של כמה דקות, בלי לחפור.\n') + free;
  }
  function roundBox(x, l, t, w, h, r) {
    x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r);
    x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath();
  }
  function waInvite(text, url) {
    var full = text + '\n' + url, w = null;
    try { w = window.open('https://wa.me/?text=' + encodeURIComponent(full), '_blank', 'noopener'); } catch (e) { w = null; }
    // with noopener some browsers return null even when the window opened, so only a thrown error counts as blocked
    return w !== false;
  }
  var sharing = false, sharingAt = 0;
  function invite(from, lessonId, group) {
    if (sharing && Date.now() - sharingAt < 4000) return;
    if (socOn() && !S.social.ref) socQuiet(true); // no code yet (offline at lesson 1): this share goes without it, the next one has it
    var l = lessonId && BY_ID[lessonId], url = inviteUrl(group), text = inviteText(from, l, group);
    // one text with the link inside it, on every phone. A picture file is never attached: the iPhone's share sheet then
    // sends the picture alone and drops the link (Jonathan's screenshot, 25.12). The picture comes with the link itself,
    // from its page, and a tap on it opens the invitation.
    var data = { text: text + '\n' + url };
    var method = navigator.share ? 'native' : 'wa_link';
    var props = { from: from, method: method, link_picture: true, lesson_id: l ? l.id : null, streak: currentStreak(), lessons_done: doneCount(), level: levelInfo(S.xp).n,
      days_off_held: S.daysOff, reward_ready: inviteOffState().ready, with_code: socOn() && !!S.social.ref, group: !!group, friends: S.social.friends };
    track('share_clicked', props);
    if (method === 'native' && sharing) {
      // the last share never finished: no second share sheet (it would fail), WhatsApp instead
      sharing = false;
      track('share_failed', { from: from, error: 'stuck' });
      waInvite(text, url);
      grantInviteOff('wa_link');
      return;
    }
    if (method === 'native') {
      var p;
      sharing = true; sharingAt = Date.now();
      try { p = navigator.share(data); } catch (e) { p = Promise.reject(e); }
      p.then(function () {
        sharing = false;
        track('share_completed', props);
        grantInviteOff('native');
        flush();
      }, function (e) {
        sharing = false;
        // cancelled, or a share sheet already open: no WhatsApp fallback and no reward
        if (e && (e.name === 'AbortError' || e.name === 'InvalidStateError')) return;
        track('share_failed', { from: from, error: String((e && e.name) || e).slice(0, 60) });
        waInvite(text, url);
        grantInviteOff('wa_link');
      });
      return;
    }
    waInvite(text, url);
    grantInviteOff('wa_link');
  }

  // ---------- Friends and groups (config.social, 0.31) ----------
  // Jonathan (13.11): "ליצור קבוצה ולהזמין חברים עם קוד, כמו קבוצה בוואטסאפ, ואז תחרויות", and refer-a-friend with every
  // lesson open after 3 friends. Needs the small server in server/ (Cloudflare's free plan). Until config.social.api holds
  // its address, all of this is hidden and nothing new leaves the phone. Lessons and progress never wait for the server.
  // The server keeps a chosen nickname, points, this week's points, streak and lessons done; never a name or phone.
  function socOn() { return !!(SOC.enabled && /^https?:\/\/[\w.-]+(:\d+)?$/.test(SOC_API)); }
  // the friends tab: after the first lesson and the status question, like the other tabs (0.76: the status question
  // waits for the second lesson, so the tab still comes after the first one: pastStatus)
  function socTab() { return socOn() && doneCount() > 0 && pastStatus(); }
  function socCode(c) { return typeof c === 'string' && /^[A-Z0-9]{4,8}$/.test(c) ? c : null; }
  function socName(t, max) { return typeof t === 'string' && t.length > 0 && t.length <= max ? t : null; }
  // S.social also travels in transfer codes (the same person on a new phone keeps their friends and groups)
  function cleanSocial(x) {
    x = isRec(x) ? x : {};
    return {
      token: typeof x.token === 'string' && /^[A-Z0-9]{10}\.[a-f0-9]{48}$/.test(x.token) ? x.token : null,
      ref: socCode(x.ref), nick: socName(x.nick, 24), friends: Math.floor(num0(x.friends)), seen: Math.floor(num0(x.seen)),
      names: Array.isArray(x.names) ? x.names.slice(0, 20).map(function (n) { return socName(n, 24); }) : [],
      groups: Array.isArray(x.groups) ? x.groups.filter(function (g) { return isRec(g) && socCode(g.code); }).slice(0, 8).map(function (g) {
        return { code: g.code, name: socName(g.name, 30) || g.code, size: Math.floor(num0(g.size)), rank: Math.floor(num0(g.rank)), owner: g.owner === true };
      }) : [],
      via: socName(x.via, 24), viaSeen: x.viaSeen === true, from: socCode(x.from), group: socCode(x.group),
      at: num0(x.at), all: x.all === true, weekXp: Math.floor(num0(x.weekXp)),
      // 0.31.1: people this phone hid from its group tables (Apple 1.2: block an abusive user). Stays on the phone.
      hidden: Array.isArray(x.hidden) ? x.hidden.filter(function (h) { return typeof h === 'string' && /^[A-Za-z0-9]{6,16}$/.test(h); }).slice(-300) : []
    };
  }
  // every lesson open: 3 friends (sticky: a friend who leaves later takes nothing back)
  function socAll() { return S.social.all || S.social.friends >= SOC_ALL; }
  function allOpen() { return S.team || socAll(); }

  // this week, Sunday to today, from the points per day the app already keeps (the server ranks by it)
  function weekStartKey() { var d = new Date(); return dayKey(addDays(d, -d.getDay())); }
  function weekXpNow() { var d = new Date(), n = 0; for (var i = 0; i <= d.getDay(); i++) n += Number(S.days[dayKey(addDays(d, -i))]) || 0; return n; }
  function socScores() { return { xp: S.xp, week: weekStartKey(), weekXp: weekXpNow(), streak: currentStreak(), lessons: doneCount(), team: S.team }; }

  function socCall(path, body) {
    var h = { 'Content-Type': 'application/json' };
    if (S.social.token) h.Authorization = 'Bearer ' + S.social.token;
    return fetch(SOC_API + path, { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok) return j;
        var e = new Error(j.error || 'http_' + r.status); e.code = j.error || 'http'; e.status = r.status;
        if (r.status === 401 && S.social.token) { S.social.token = null; save(); } // the server lost this person: register again next time
        throw e;
      });
    }, function () { var e = new Error('offline'); e.code = 'offline'; throw e; });
  }
  var socBusy = null, socErr = null;
  // registers on the first call after lesson 1 (with the friend's code from ?r=, if any), then sends the numbers.
  // At most once a minute unless forced (a finished lesson, opening the friends tab or a group).
  // early (0.71.2) = also before lesson 1: someone who joins a group from its link registers right then.
  function socSync(force, early) {
    if (!socOn() || !(doneCount() || early)) return Promise.resolve(null);
    if (socBusy) return socBusy;
    if (!force && S.social.token && Date.now() - S.social.at < 60000) return Promise.resolve(null);
    var body = socScores(), first = !S.social.token;
    if (first && S.social.from) body.ref = S.social.from;
    socBusy = socCall(first ? '/v1/register' : '/v1/sync', body).then(function (j) {
      socErr = null;
      if (j.token) {
        S.social.token = j.token;
        track('social_registered', { from_link: !!S.social.from, invited: !!(j.me && j.me.invitedBy), lessons_done: doneCount() });
      }
      socApply(j.me);
      socBusy = null;
      return j.me;
    }, function (e) { socBusy = null; socErr = e.code || 'offline'; throw e; });
    return socBusy;
  }
  function socQuiet(force) { socSync(force).catch(function () { /* offline: next time */ }); }
  function socApply(m) {
    if (!isRec(m)) return;
    var o = S.social, before = o.friends, hadVia = !!o.via, wasAll = socAll();
    o.ref = m.ref; o.nick = m.nick || null; o.friends = num0(m.friends); o.names = Array.isArray(m.friendNicks) ? m.friendNicks : [];
    o.groups = Array.isArray(m.groups) ? m.groups : []; o.at = Date.now(); o.weekXp = num0(m.weekXp); o.from = null;
    if (m.invitedBy && m.counted) o.via = (m.invitedBy && m.invitedBy.nick) || 'חבר';
    S.social = cleanSocial(o);
    if (!wasAll && socAll()) { S.social.all = true; track('unlock_all_reached', { friends: S.social.friends }); }
    save();
    if (S.social.friends !== before || (!hadVia && S.social.via)) track('social_friends', { friends: S.social.friends, came_via_friend: !!S.social.via, $set: { friends_brought: S.social.friends, groups: S.social.groups.length } });
    socRewards();
    if ((view === 'friends' || view === 'group') && !sheetOpen && !socTyping()) render();
  }
  function socTyping() { var a = document.activeElement; return !!(a && /INPUT|TEXTAREA/.test(a.tagName)); }

  // ----- rewards -----
  // each friend who finished a lesson: a full battery and a day off for the streak (config.social.perFriend). The friend
  // gets the friend gift (daysOff.friendGift) and the friends' color. 1 friend: the friends' color, 3: every lesson, 5: diamond.
  var socReward = null;
  function socRewards() {
    var o = S.social, n = o.friends - o.seen;
    if (n > 0) {
      var off = 0;
      if (DO.enabled && SOC.perFriend && SOC.perFriend.daysOff) { var b = S.daysOff; S.daysOff = Math.min(DO.maxHeld, S.daysOff + n * SOC.perFriend.daysOff); off = S.daysOff - b; }
      var bat = !!(SOC.perFriend && SOC.perFriend.battery && enOn());
      if (bat) { S.energy.n = enMax(); S.energy.at = Date.now(); }
      var from = o.seen;
      o.seen = o.friends;
      save();
      if (off) track('day_off_earned', { source: 'friend_joined', added: off, held: S.daysOff, at_cap: off < n });
      track('friend_reward', { added: n, friends: o.friends, days_off: off, battery: bat, unlock_all: from < SOC_ALL && o.friends >= SOC_ALL });
      socReward = { kind: 'friend', n: n, from: from, to: o.friends, off: off, bat: bat, name: o.names[0] || null };
    } else if (o.via && !o.viaSeen) {
      o.viaSeen = true; save();
      socReward = { kind: 'via', name: o.via };
    }
    if (socReward) socShowSoon();
  }
  function socShowSoon() {
    setTimeout(function () {
      if (!socReward || sheetOpen || tour || view === 'lesson' || document.visibilityState === 'hidden') return;
      var r = socReward; socReward = null;
      socRewardSheet(r);
    }, 900);
  }
  function friendSkin(n) { return skinList().filter(function (x) { return x.friends === n; })[0] || null; }
  function socLadder() {
    var f = S.social.friends, steps = [];
    var s1 = friendSkin(1), s5 = friendSkin(5);
    if (s1) steps.push({ n: 1, html: skinSw(s1.id, '', 26) + '<span>צבע ' + esc(skinName(s1.id)) + '</span>' });
    steps.push({ n: SOC_ALL, html: '<span class="lad-ic">' + ICON.unlock + '</span><span>כל השיעורים פתוחים</span>' });
    if (s5) steps.push({ n: 5, html: skinSw(s5.id, '', 26) + '<span>צבע ' + esc(skinName(s5.id)) + '</span>' });
    var top = steps[steps.length - 1].n;
    return '<div class="soc-ladder"><span class="bar gold"><i style="width:' + fillPct(Math.min(1, f / top)) + '%"></i></span><ol>' + steps.map(function (s) {
      var got = f >= s.n || (s.n === SOC_ALL && socAll());
      return '<li class="' + (got ? 'got' : '') + '"><b>' + (got ? ICON.check : plural(s.n, 'חבר 1', 'חברים')) + '</b>' + s.html + '</li>';
    }).join('') + '</ol></div>';
  }
  function socRewardSheet(r) {
    var gifts = [];
    if (r.kind === 'via') {
      var sk = friendSkin(1);
      track('friend_gift_seen', { skin: sk ? sk.id : null });
      openSheet('<div class="ask-ic gift">' + '<img src="assets/pics/party-popper.svg" alt="">' + '</div><h3>הגעת דרך ' + esc(r.name) + '</h3>' +
        '<p class="lead">מי שמגיע מקישור של חבר מקבל מתנה:</p><ul class="gift-list">' +
        (DO.enabled && DO.friendGift ? '<li>' + ICON.dayoff + '<span>' + daysOffText(DO.friendGift) + '</span></li>' : '') +
        (sk ? '<li>' + skinSw(sk.id, '', 26) + '<span>הצבע ' + esc(skinName(sk.id)) + ', שאפשר לקבל רק דרך חברים</span></li>' : '') + '</ul>' +
        '<div class="lu-actions">' + (sk ? '<button class="btn" data-act="skin-try" data-id="' + sk.id + '" data-from="friend_gift">לנסות את הצבע</button>' : '') +
        '<button class="btn' + (sk ? ' text' : '') + '" data-act="close-sheet">יאללה</button></div>', 'ask-welcome soc-gift');
      return;
    }
    if (r.bat) gifts.push('<li>' + batteryIcon(enMax(), enMax()) + '<span>סוללה מלאה</span></li>');
    if (r.off) gifts.push('<li>' + ICON.dayoff + '<span>' + daysOffText(r.off) + '</span></li>');
    var opened = [];
    var s1 = friendSkin(1), s5 = friendSkin(5);
    if (s1 && r.from < 1 && r.to >= 1) opened.push({ skin: s1.id });
    if (r.from < SOC_ALL && r.to >= SOC_ALL) opened.push({ all: true });
    if (s5 && r.from < 5 && r.to >= 5) opened.push({ skin: s5.id });
    opened.forEach(function (x) {
      gifts.push(x.all ? '<li class="big">' + ICON.unlock + '<span><b>כל השיעורים פתוחים!</b> אפשר לקפוץ לכל נושא במסלול.</span></li>'
        : '<li class="big">' + skinSw(x.skin, '', 26) + '<span><b>צבע חדש: ' + esc(skinName(x.skin)) + '</b> רק מי שמביא חברים מקבל אותו.</span></li>');
    });
    var who = r.n > 1 ? r.n + ' חברים הצטרפו בזכותך' : (r.name ? esc(r.name) + ' בפנים, בזכותך' : 'חבר חדש בפנים, בזכותך');
    var nextStep = r.to < SOC_ALL ? 'עוד ' + plural(SOC_ALL - r.to, 'חבר אחד', 'חברים') + ' וכל השיעורים נפתחים.'
      : s5 && r.to < 5 ? 'עוד ' + plural(5 - r.to, 'חבר אחד', 'חברים') + ' לצבע ' + esc(skinName(s5.id)) + '.' : '';
    var sk = opened.filter(function (x) { return x.skin; })[0];
    openSheet('<div class="ask-ic gift">' + '<img src="assets/pics/party-popper.svg" alt="">' + '</div><h3>' + who + '!</h3>' +
      '<p class="lead">' + (r.n > 1 ? 'הם סיימו שיעור ראשון.' : 'השיעור הראשון הושלם.') + ' מה קיבלת:</p><ul class="gift-list">' + gifts.join('') + '</ul>' +
      (nextStep ? '<p class="fine center">' + nextStep + '</p>' : '') +
      '<div class="lu-actions">' + (sk ? '<button class="btn" data-act="skin-try" data-id="' + sk.skin + '" data-from="friend_reward">לנסות את הצבע</button>'
        : '<button class="btn" data-act="invite" data-from="friend_reward">להזמין עוד חבר</button>') +
      '<button class="btn text" data-act="close-sheet">מעולה</button></div>', 'ask-welcome soc-gift');
  }

  // ----- the friends tab -----
  var socBoards = {}, socGroup = null, socBoardTab = 'week', socLoading = {};
  function socErrText(code) {
    return {
      offline: 'אין חיבור כרגע. בודקים אינטרנט ומנסים שוב.', bad_nick: 'הכינוי לא מתאים. 2 עד 16 אותיות, בלי מספר טלפון ובלי קללות.',
      bad_name: 'השם לא מתאים. 2 עד 24 אותיות, בלי מספר טלפון ובלי קללות.', no_group: 'אין קבוצה עם הקוד הזה. בודקים את הקוד ומנסים שוב.',
      group_full: 'הקבוצה מלאה (' + (SOC.groupSize || 50) + ' חברים).', too_many_groups: 'אפשר להיות בעד 5 קבוצות. יוצאים מאחת ואז מצטרפים.',
      slow_down: 'יותר מדי ניסיונות היום. נסו שוב מחר.', need_nick: 'צריך כינוי קודם.'
    }[code] || 'משהו השתבש. נסו שוב עוד רגע.';
  }
  function socNickField(label) {
    return '<label class="field"><span>' + (label || 'הכינוי שלך') + '</span><input id="soc-nick" maxlength="16" autocomplete="nickname" enterkeyhint="done" value="' + esc(S.social.nick || '') + '" placeholder="למשל: נועם או הצלף"></label>' +
      '<p class="fine">זה מה שחברים בקבוצה רואים, עם הנקודות והרצף שלך. לא שם מלא ולא טלפון.</p>';
  }
  // "נועם, שירה ועוד 2": the friends who chose a nickname, and how many did not
  function socNamesLine(o) {
    var named = o.names.filter(Boolean), others = Math.max(0, o.friends - named.length);
    if (!named.length) return '';
    return '<p class="fine names">' + ICON.users + '<span>' + named.map(esc).join(', ') + (others ? ' ועוד ' + others : '') + '</span></p>';
  }
  function renderFriends() {
    var o = S.social, html = '<div class="page friends"><h1>חברים</h1>';
    if (o.group) html += '<button class="card invite-wait" data-act="group-invite-open" data-id="' + o.group + '">' + ICON.users + '<span><b>הוזמנת לקבוצה</b><span>לוחצים כדי להצטרף</span></span>' + ICON.chevron + '</button>';
    // refer-a-friend
    html += '<div class="card ref-card"><div class="eyebrow">חבר מביא חבר</div>' +
      '<h2>' + (o.friends ? 'הבאת ' + plural(o.friends, 'חבר אחד', 'חברים') : 'מביאים חבר, ושניכם מקבלים') + '</h2>' + socLadder() +
      '<p class="fine">על כל חבר שמסיים שיעור ראשון: לך ' + (SOC.perFriend && SOC.perFriend.battery && enOn() ? 'סוללה מלאה ויום חופש לרצף. ' : 'יום חופש לרצף. ') + (DO.enabled && DO.friendGift ? 'לחבר: ' + daysOffText(DO.friendGift).replace(' אחד', '') + (friendSkin(1) ? ' והצבע ' + esc(skinName(friendSkin(1).id)) : '') + '.' : '') + '</p>' +
      socNamesLine(o) +
      '<button class="btn gold" data-act="invite" data-from="friends">' + ICON.share + 'להזמין חבר</button>' +
      (o.token ? '' : socErr ? '<p class="fine warn">' + esc(socErrText(socErr)) + '</p>' : '') + '</div>';
    // groups
    html += '<div class="sec-head"><h2>הקבוצות שלי</h2></div>';
    if (o.groups.length) {
      html += '<div class="group-list">' + o.groups.map(function (g) {
        return '<button class="group-row" data-act="group-open" data-id="' + g.code + '"><span class="g-ic">' + ICON.trophy + '</span>' +
          '<span class="g-txt"><b>' + esc(g.name) + '</b><span>' + (g.size > 1 ? 'מקום ' + g.rank + ' מתוך ' + g.size + ' השבוע' : 'רק את/ה בינתיים. מזמינים חברים!') + '</span></span>' +
          (g.size > 1 && g.rank <= 3 ? '<span class="medal m' + g.rank + '">' + g.rank + '</span>' : '') + ICON.chevron + '</button>';
      }).join('') + '</div>';
    } else {
      html += '<div class="card group-empty"><p>פותחים קבוצה לחבר׳ה מהיחידה, מהכיתה או מהעבודה, ומתחרים מי צובר יותר נקודות השבוע. כל שבוע מתחיל מאפס, והמנצח מקבל גביע.</p></div>';
    }
    html += '<div class="row two"><button class="btn" data-act="group-create">ליצור קבוצה</button><button class="btn ghost" data-act="group-join">להצטרף עם קוד</button></div>';
    if (o.nick) html += '<p class="fine center">הכינוי שלך: <b>' + esc(o.nick) + '</b> · <button class="link" data-act="soc-nick">לשנות</button></p>';
    html += '<p class="fine center">בקבוצה רואים רק כינוי, נקודות ורצף.</p></div>';
    return html;
  }
  function renderGroup() {
    var code = socGroup, b = socBoards[code], g = S.social.groups.filter(function (x) { return x.code === code; })[0];
    var name = (b && b.name) || (g && g.name) || code;
    var html = '<div class="page friends group"><button class="back-link" data-act="nav" data-to="friends">' + ICON.back + 'חברים</button>' +
      '<h1>' + esc(name) + '</h1><p class="fine g-meta">' + (b ? plural(b.size, 'חבר אחד', 'חברים') + ' · ' : '') + 'קוד הקבוצה: <b dir="ltr">' + esc(code) + '</b></p>' +
      '<button class="btn gold" data-act="group-share" data-id="' + code + '">' + ICON.share + 'להזמין לקבוצה</button>';
    if (!b) return html + '<div class="card"><p class="fine">' + (socLoading[code] === 'err' ? esc(socErrText(socLoading.errCode)) : 'טוען את הטבלה...') + '</p>' +
      (socLoading[code] === 'err' ? '<button class="btn ghost" data-act="group-open" data-id="' + code + '">לנסות שוב</button>' : '') + '</div></div>';
    if (b.lastWinner) html += '<div class="card winner">' + ICON.trophy + '<span><span class="eyebrow">המנצח של השבוע שעבר</span><b>' + (b.lastWinner.me ? 'את/ה! ' : esc(b.lastWinner.nick)) + '</b> עם ' + fmt(b.lastWinner.xp) + ' נקודות</span></div>';
    var wk = socBoardTab === 'week';
    var people = (b.people || []).slice().sort(function (x, y) { return wk ? y.week - x.week || y.xp - x.xp : y.xp - x.xp || y.week - x.week; });
    var hid = S.social.hidden, nHid = people.filter(function (p) { return !p.me && hid.indexOf(p.id) >= 0; }).length;
    html += '<div class="seg two board-tabs"><button data-act="board-tab" data-v="week" aria-pressed="' + wk + '">השבוע</button><button data-act="board-tab" data-v="all" aria-pressed="' + !wk + '">כל הזמנים</button></div>' +
      '<ol class="board">' + people.map(function (p, i) {
        if (!p.me && hid.indexOf(p.id) >= 0) return ''; // hidden on this phone (the place numbers stay true)
        var pts = wk ? p.week : p.xp;
        return '<li class="' + (p.me ? 'me' : '') + '"><span class="medal' + (i < 3 && pts > 0 ? ' m' + (i + 1) : '') + '">' + (i + 1) + '</span>' +
          '<span class="b-name"><b>' + esc(p.nick) + (p.me ? ' (אני)' : '') + '</b>' + (p.streak > 0 ? '<span class="b-streak">' + ICON.flame + p.streak + '</span>' : '') + '</span>' +
          '<span class="b-pts">' + fmt(pts) + '<small>נק׳</small></span>' +
          (!p.me ? '<button class="b-kick" data-act="member-menu" data-id="' + esc(p.id) + '" data-nick="' + esc(p.nick) + '" aria-label="אפשרויות עבור ' + esc(p.nick) + '">' + ICON.dots + '</button>' : '') + '</li>';
      }).join('') + '</ol>';
    if (b.size < 2) html += '<p class="nudge">' + ICON.users + '<span>קבוצה של אחד זה לא תחרות. שולחים את הקישור או את הקוד לחבר׳ה.</span></p>';
    html += '<p class="fine">' + (wk ? 'התחרות השבועית: מי שצובר הכי הרבה נקודות מיום ראשון עד שבת. ביום ראשון בחצות הטבלה מתאפסת, והמנצח מקבל גביע.' : 'כל הנקודות מאז שכל אחד התחיל.') + '</p>' +
      (nHid ? '<p class="fine center">' + plural(nHid, 'מישהו אחד מוסתר', 'מוסתרים') + ' בטבלה שלך · <button class="link" data-act="soc-unhide">להחזיר</button></p>' : '') +
      '<button class="btn text" data-act="group-leave" data-id="' + code + '">לצאת מהקבוצה</button>' +
      '<p class="fine center"><a class="link" href="' + socReportHref('group', code, name) + '" data-act="soc-report" data-v="group">לדווח על הקבוצה</a></p></div>';
    return html;
  }
  function socOpenFriends() {
    track('friends_viewed', { friends: S.social.friends, groups: S.social.groups.length, registered: !!S.social.token });
    socQuiet(true);
  }
  function socOpenGroup(code, from) {
    socGroup = code;
    socLoading[code] = true;
    if (view !== 'group') setView('group'); else render();
    var go = function () {
      return socCall('/v1/groups/' + code).then(function (j) {
        var b = j.group;
        socLoading[code] = false;
        if (!b.member) { delete socBoards[code]; socInviteSheet(code, b, 'not_member'); return; }
        socBoards[code] = b;
        var me = (b.people || []).filter(function (p) { return p.me; })[0];
        track('group_viewed', { size: b.size, rank: me ? me.rank : null, owner: !!b.owner, from: from || 'friends', has_winner: !!b.lastWinner });
        if (view === 'group' && socGroup === code && !sheetOpen) render();
      });
    };
    socSync(true).catch(function () { /* the board still loads */ }).then(go).catch(function (e) {
      socLoading[code] = 'err'; socLoading.errCode = e.code;
      if (e.code === 'no_group') { S.social.groups = S.social.groups.filter(function (x) { return x.code !== code; }); save(); }
      if (view === 'group' && socGroup === code) render();
    });
  }

  // ----- sheets: nickname, create, join -----
  function socFormSheet(kind, code, preview) {
    var needNick = !S.social.nick, inner;
    if (kind === 'create') {
      inner = '<h3>קבוצה חדשה</h3><p class="lead">קבוצה לחבר׳ה, עם טבלה שבועית: מי צובר יותר נקודות מיום ראשון עד שבת.</p>' +
        '<label class="field"><span>שם הקבוצה</span><input id="soc-name" maxlength="24" enterkeyhint="done" placeholder="למשל: גולני 51 או החבר׳ה מהשכונה"></label>' + (needNick ? socNickField() : '') +
        '<p class="fine warn soc-err" hidden></p><button class="btn" data-act="group-create-go">ליצור קבוצה</button>';
    } else if (kind === 'join') {
      inner = (preview ? '<div class="eyebrow">הוזמנת לקבוצה</div><h3>' + esc(preview.name) + '</h3><p class="lead">' + plural(preview.size, 'חבר אחד', 'חברים') + ' כבר בפנים. כל שבוע: מי צובר יותר נקודות.' + (socTab() ? '' : ' מתחילים לצבור בשיעור הראשון.') + '</p>'
          : '<h3>להצטרף לקבוצה</h3><p class="lead">מקבלים את הקוד ממי שפתח את הקבוצה. 6 אותיות ומספרים.</p>' +
            '<label class="field"><span>קוד הקבוצה</span><input id="soc-code" class="code" maxlength="400" dir="ltr" autocapitalize="characters" autocomplete="off" enterkeyhint="done" placeholder="ABC123" value="' + esc(code || '') + '"></label>') +
        (needNick ? socNickField() : '') + '<p class="fine warn soc-err" hidden></p>' +
        '<button class="btn" data-act="group-join-go" data-id="' + esc(preview ? preview.code : '') + '">להצטרף' + (preview ? ' לקבוצה' : '') + '</button>';
    } else {
      inner = '<h3>הכינוי שלך</h3>' + socNickField('כינוי') + '<p class="fine warn soc-err" hidden></p><button class="btn" data-act="soc-nick-go">לשמור</button>';
    }
    openSheet(inner + '<button class="btn text" data-act="close-sheet">' + (preview ? 'לא עכשיו' : 'ביטול') + '</button>', 'tall soc-form');
    var first = document.querySelector('#sheet input');
    if (first && !preview) setTimeout(function () { try { first.focus(); } catch (e) { /* ignore */ } }, 250);
  }
  function socFormErr(code) {
    var p = document.querySelector('#sheet .soc-err');
    if (p) { p.textContent = socErrText(code); p.hidden = false; }
    var s = document.querySelector('#sheet .sheet'); if (s) { s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake'); }
    sfx.wrong();
  }
  function socFormBusy(on) {
    var b = document.querySelector('#sheet .btn:not(.text)');
    if (b) { b.disabled = on; b.classList.toggle('busy', on); }
  }
  function socVal(id) { var el = document.getElementById(id); return el ? el.value.replace(/\s+/g, ' ').trim() : ''; }
  // register if needed, then the nickname if one was typed, then the step itself
  function socSteps(step) {
    var nick = document.getElementById('soc-nick') ? socVal('soc-nick') : null;
    socFormBusy(true);
    var ready = S.social.token ? Promise.resolve() : socSync(true, true);
    return ready.then(function () {
      if (!S.social.token) { var e = new Error('offline'); e.code = 'offline'; throw e; }
      if (nick != null && nick !== S.social.nick) {
        if (nick.length < 2) { var e2 = new Error('bad_nick'); e2.code = 'bad_nick'; throw e2; }
        return socCall('/v1/nick', { nick: nick }).then(function (j) {
          track('nick_set', { first: !S.social.nick });
          socApply(j.me);
        });
      }
    }).then(step).catch(function (e) { socFormBusy(false); socFormErr(e.code || 'offline'); });
  }
  function socCreate() {
    var name = socVal('soc-name');
    if (name.length < 2) { socFormErr('bad_name'); return; }
    socSteps(function () {
      return socCall('/v1/groups', { name: name }).then(function (j) {
        var b = j.group;
        socBoards[b.code] = b;
        track('group_created', { name_len: name.length });
        closeSheet(true);
        return socSync(true).catch(function () { /* the list refreshes next time */ }).then(function () {
          socGroup = b.code; setView('group');
          setTimeout(function () { socShareSheet(b.code); }, 350);
        });
      });
    });
  }
  // what was typed or pasted: the code itself, the whole link, or the whole WhatsApp message (0.71.2)
  function socCodeIn(t) {
    t = String(t || '');
    var m = /[?&]g=([A-Za-z0-9]{4,8})(?![A-Za-z0-9])/.exec(t) || /קוד הקבוצה:\s*([A-Za-z0-9]{4,8})(?![A-Za-z0-9])/.exec(t);
    return (m ? m[1] : t).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  function socJoin(code, from) {
    code = socCodeIn(code);
    if (code.length < 4 || code.length > 8) { socFormErr('no_group'); return; }
    socSteps(function () {
      return socCall('/v1/groups/' + code + '/join', {}).then(function (j) {
        socBoards[code] = j.group;
        if (S.social.group === code) S.social.group = null;
        save();
        track('group_joined', { from: from, size: j.group.size, new_member: !!j.joined });
        closeSheet(true);
        var tab = socTab(); // before lesson 1 there is no friends tab yet: home, with the first lesson lit
        toast(ICON.check + '<b>הצטרפת ל' + esc(j.group.name) + '!</b><span>' + (tab ? 'מי יצבור הכי הרבה נקודות השבוע?' : 'מסיימים שיעור ראשון, והנקודות נכנסות לטבלה.') + '</span>', 'info', tab ? 3200 : 4200);
        return socSync(true, true).catch(function () { /* ignore */ }).then(function () { socGroup = code; setView(tab ? 'group' : 'home'); });
      });
    });
  }
  // a group link (?g=): the name and size first, then nickname and join
  function socInviteSheet(code, preview, from) {
    var show = function (b) {
      if (b.member) { S.social.group = null; save(); socOpenGroup(code, 'link'); return; }
      track('group_invite_seen', { size: b.size, from: from || 'link', to: 'join', lessons_done: doneCount() });
      socFormSheet('join', code, b);
    };
    if (preview) { show(preview); return; }
    socCall('/v1/groups/' + code).then(function (j) { show(j.group); }, function (e) {
      if (e.code === 'no_group') { S.social.group = null; save(); toast('<b>הקבוצה לא נמצאה</b><span>אולי היא נסגרה. אפשר לבקש קוד חדש.</span>', 'info', 3400); }
      else toast('<b>לא הצלחנו לפתוח את הקבוצה</b><span>' + esc(socErrText(e.code)) + '</span>', 'info', 3400);
    });
  }
  // 0.71.2 (Jonathan, 24.12: "הקישור לא עובד"): a tap on a group link opened the ordinary app with not a word about the
  // group. The code waited for the end of lesson 1, and another popup could still come before it. Now the group comes first:
  //   already in it            the group's table
  //   everyone else            the name, a nickname and "להצטרף", also before the first lesson
  // 0.71.5: an iPhone's browser stops earlier, on the group's own page (landing/g/), with the way to the App Store app.
  function socLand(code) {
    if (S.social.groups.some(function (x) { return x.code === code; })) {
      if (!socTab()) return false;
      socOpenGroup(code, 'link');
      return true;
    }
    socInviteSheet(code, null, 'link');
    return true;
  }
  // 0.31.2: a personal thank-you to someone who sent feedback (config.thanks, by their uid), once, at the next open
  function thanksDue() {
    var list = Array.isArray(CFG.thanks) ? CFG.thanks : [];
    var seen = S.thanksSeen || {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t && t.id && Array.isArray(t.uids) && t.uids.indexOf(S.uid) >= 0 && !seen[t.id]) return t;
    }
    return null;
  }
  function thanksSheet(t) {
    openAsked = true;
    S.thanksSeen = S.thanksSeen || {};
    S.thanksSeen[t.id] = dayKey();
    save();
    track('thanks_shown', { thanks_id: t.id });
    var lid = t.lesson && BY_ID[t.lesson] ? t.lesson : '';
    openSheet('<div class="ask-ic">' + ICON.chat + '</div>' +
      '<h3>' + esc(t.title) + '</h3>' +
      '<p class="lead">' + esc(t.text) + '</p>' +
      (t.ask ? '<p class="lead"><b>' + esc(t.ask) + '</b></p>' : '') +
      (lid ? '<button class="btn gold" data-act="thanks-go" data-v="lesson" data-id="' + esc(lid) + '" data-tid="' + esc(t.id) + '">לראות את השיעור המעודכן</button>' : '') +
      '<button class="btn ghost" data-act="thanks-go" data-v="write" data-tid="' + esc(t.id) + '">' + ICON.chat + 'לכתוב לנו</button>' +
      '<button class="btn text" data-act="thanks-go" data-v="ok" data-tid="' + esc(t.id) + '">הכול טוב, תודה</button>');
  }
  function socAskDue() { return socOn() && !!S.social.group && doneCount() > 0 && pastStatus(); }
  function socShareSheet(code) {
    var b = socBoards[code];
    openSheet('<div class="ask-ic">' + ICON.users + '</div><h3>הקבוצה מוכנה!</h3><p class="lead">עכשיו מזמינים את החבר׳ה. מי שמצטרף רואה את הטבלה, וכל שבוע מתחילים מאפס.</p>' +
      '<div class="code-big" dir="ltr">' + esc(code) + '</div><p class="fine center">אפשר גם להגיד את הקוד: בלשונית חברים, "להצטרף עם קוד".</p>' +
      '<button class="btn gold" data-act="group-share" data-id="' + code + '">' + ICON.share + 'לשלוח בוואטסאפ</button><button class="btn text" data-act="close-sheet">אחר כך</button>', 'ask-welcome', null);
    track('group_share_sheet', { size: b ? b.size : 1 });
  }
  function socConfirm(title, text, act, id, extra) {
    openSheet('<h3>' + title + '</h3><p class="lead">' + text + '</p><div class="row"><button class="btn bad" data-act="' + act + '" data-id="' + esc(id) + '"' + (extra || '') + '>כן</button>' +
      '<button class="btn ghost" data-act="close-sheet">ביטול</button></div>');
  }
  // 0.31.1 (Apple guideline 1.2): every nickname and group name can be reported, and anyone can be hidden on this phone.
  // The report is an email the person sends themselves to the public support address, with the group code and the nickname.
  var SOC_REPORT_TO = 'dribit.app@gmail.com';
  function socReportHref(kind, code, name) {
    var subj = 'דיווח: ' + (kind === 'group' ? 'שם קבוצה' : 'כינוי') + ' בדריבית';
    var body = 'מה לא בסדר (אפשר לכתוב כאן):\n\n\n---\nקבוצה: ' + code + (kind === 'group' ? '\nשם הקבוצה: ' + name : '\nכינוי: ' + name) + '\nגרסה: ' + CFG.version;
    return 'mailto:' + SOC_REPORT_TO + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  }
  function socMemberSheet(code, user, nick) {
    var b = socBoards[code];
    openSheet('<h3>' + esc(nick) + '</h3><p class="lead">כינוי פוגע או משהו לא בסדר? אפשר לדווח לנו, וגם להסתיר אותו מהטבלה אצלך.</p>' +
      '<a class="btn ghost" href="' + socReportHref('nick', code, nick) + '" data-act="soc-report" data-v="nick">' + ICON.chat + 'לדווח על הכינוי</a>' +
      '<button class="btn ghost" data-act="soc-hide" data-id="' + esc(user) + '">להסתיר מהטבלה שלי</button>' +
      (b && b.owner ? '<button class="btn bad" data-act="group-kick" data-id="' + esc(user) + '" data-nick="' + esc(nick) + '">להוציא מהקבוצה</button>' : '') +
      '<button class="btn text" data-act="close-sheet">סגירה</button>');
  }
  function socLeave(code) {
    socCall('/v1/groups/' + code + '/leave', {}).then(function () {
      delete socBoards[code];
      S.social.groups = S.social.groups.filter(function (x) { return x.code !== code; }); save();
      track('group_left', {});
      closeSheet(true); setView('friends'); socQuiet(true);
    }, function (e) { closeSheet(); toast('<b>לא הצלחתי</b><span>' + esc(socErrText(e.code)) + '</span>', 'info', 3000); });
  }
  function socKick(code, user) {
    socCall('/v1/groups/' + code + '/kick', { user: user }).then(function (j) {
      socBoards[code] = j.group; track('group_kick', {}); closeSheet(); render();
    }, function (e) { closeSheet(); toast('<b>לא הצלחתי</b><span>' + esc(socErrText(e.code)) + '</span>', 'info', 3000); });
  }

  // ---------- Discharge calculator (config.calculator) ----------
  // An estimate of the personal deposit (pikadon) and the release grant from the service type and the months served.
  // The amounts per month live in config; the app never sends an amount to analytics, only bands.
  var CALC = CFG.calculator || { enabled: false };
  function calcEnabled() { return !!(CALC.enabled && CALC.tiers && CALC.tiers.length); }
  function calcTier(id) { return (CALC.tiers || []).filter(function (t) { return t.id === id; })[0] || null; }
  function calcMonths() { return CALC.months || { presets: [24, 32], min: 12, max: 32, default: 32 }; }
  // S.calc can come from a transfer code, so every field is rebuilt from a known shape before it reaches the page
  function calcState() {
    var M = calcMonths(), c = S.calc && typeof S.calc === 'object' ? S.calc : {};
    var months = Math.min(M.max, Math.max(M.min, Math.round(+c.months) || M.default));
    return { type: typeof c.type === 'string' && calcTier(c.type) ? c.type : null, months: months,
      // until the person changes it, training is the usual count for the type (4 combat, 2 support)
      training: c.trainingEdited === true ? Math.min(months, Math.max(0, Math.round(+c.training) || 0)) : Math.min(months, calcTrainingDefault(c.type)),
      trainingEdited: c.trainingEdited === true, lone: c.lone === true, at: +c.at || 0 };
  }
  // the usual training months for a service type (config.calculator.trainingDefault); a person can change them
  function calcTrainingDefault(type) { return Math.max(0, Math.round(+((CALC.trainingDefault || {})[type]) || 0)); }
  function calcHasTraining(type) { var t = calcTier(type), low = t && calcTier((CALC.trainingTier || {})[t.id]); return !!(t && low && low.id !== t.id); }
  // training months count at the lower tier (trainingTier); both sums are rounded to roundTo
  function calcEstimate(c) {
    var tier = c && calcTier(c.type);
    if (!tier) return null;
    var M = calcMonths(), m = Math.min(M.max, Math.max(M.min, Math.round(+c.months || M.default)));
    var tr = Math.min(m, Math.max(0, Math.round(+c.training || 0)));
    var low = calcTier((CALC.trainingTier || {})[tier.id]) || tier;
    if (low === tier) tr = 0;
    var pk = (m - tr) * tier.pikadon + tr * low.pikadon, gr = (m - tr) * tier.grant + tr * low.grant;
    if (c.lone && CALC.loneSoldier) { pk += m * (+CALC.loneSoldier.pikadon || 0); gr += m * (+CALC.loneSoldier.grant || 0); }
    var r = CALC.roundTo || 1;
    pk = Math.round(pk / r) * r; gr = Math.round(gr / r) * r;
    return { pikadon: pk, grant: gr, total: pk + gr, months: m, training: tr };
  }
  function calcBand(v) {
    var B = CALC.bands || [];
    for (var i = 0; i < B.length; i++) if (v < B[i]) return (i ? Math.round(B[i - 1] / 1000) : 0) + '-' + Math.round(B[i] / 1000) + 'k';
    return B.length ? Math.round(B[B.length - 1] / 1000) + 'k+' : 'all';
  }
  function monthsBand(m) { return m < 12 ? '<12' : m < 24 ? '12-23' : '24-32'; }
  function money(v) { return 'כ-' + ltr(fmt(v) + ' ₪'); }
  // 0.85 (Jonathan, 29.12: "אני לא אוהב את הבלוק הירוק הזה"): no banner. The grant, the money that lands in the account, is the one
  // big number on the plain page, the button that sends it is right under it, and the deposit and the sum of both are two quiet lines
  function picSrc(p) { return (window.DRIBIT_PICS && window.DRIBIT_PICS[p]) || 'assets/pics/' + p + '.svg'; }
  function sumHtml(v) { return ltr(fmt(v) + ' ₪'); }
  function calcRow(pic, label, sum, note) {
    return '<div class="cr-row"><img src="' + picSrc(pic) + '" alt=""><span><b>' + label + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</span><strong>' + sumHtml(sum) + '</strong></div>';
  }
  function calcWidget(ctx, moreOpen) {
    var c = calcState(), M = calcMonths(), est = calcEstimate(c);
    // 0.88: opened from the calculator path's line: the share button steps under the result, and the question about the
    // grant, the line to the deposit lesson and the tool links are left out (one way forward waits under the sheet, cpNextHtml)
    var cp = ctx === 'sheet' && cpCalc();
    var tiers = (CALC.tiers || []).map(function (t) {
      return '<button data-act="calc-type" data-v="' + esc(t.id) + '" aria-pressed="' + (c.type === t.id) + '">' + esc(t.label) + (t.note ? '<small>' + esc(t.note) + '</small>' : '') + '</button>';
    }).join('');
    var notes = M.presetNotes || {};
    var presets = (M.presets || []).map(function (p) {
      return '<button class="chip-btn" data-act="calc-months-set" data-v="' + p + '" aria-pressed="' + (c.months === p) + '">' + p + ' חודשים' +
        (notes[p] ? '<small>' + esc(notes[p]) + '</small>' : '') + '</button>';
    }).join('');
    var tier = calcTier(c.type), low = tier && calcTier((CALC.trainingTier || {})[tier.id]);
    var stepper = function (act, val, min, max, small) {
      return '<div class="stepper' + (small ? ' small' : '') + '"><button data-act="' + act + '" data-d="-1" aria-label="פחות"' + (val <= min ? ' disabled' : '') + '>&minus;</button>' +
        '<b>' + val + '</b><button data-act="' + act + '" data-d="1" aria-label="עוד"' + (val >= max ? ' disabled' : '') + '>+</button></div>';
    };
    var result = est
      ? '<div class="calc-result"><div class="cr-top"><img class="cr-ic" src="' + picSrc('money-bag') + '" alt=""><span>מענק השחרור שלך</span>' +
          '<b class="cr-sum" data-v="' + est.grant + '">' + sumHtml(est.grant) + '</b><small>הערכה. נכנס לחשבון עד 60&nbsp;יום אחרי השחרור</small></div>' +
          (ctx === 'sheet' && !cp ? grantShareHtml(est) : '') + '<div class="cr-rows">' +
          calcRow('locked', 'פיקדון אישי', est.pikadon, 'נעול 5 שנים, חוץ מ-6 מטרות') +
          calcRow('coin', 'ביחד', est.total) + '</div>' + (cp ? grantShareHtml(est).replace('class="btn grant-share"', 'class="btn ghost grant-share"') : '') + '</div>'
      : '<div class="calc-result empty"><p>בוחרים סוג שירות, והסכומים יופיעו כאן.</p></div>';
    // 0.81: the question about the grant comes first. Once it is answered its own button leads on, so the line to the deposit lesson steps aside.
    // Before that, both are on the screen, and only the first one has a filled button
    var ask = ctx === 'sheet' && est && !cp ? grantAskHtml(est) : '';
    var door = ctx === 'sheet' && est && !cp && !(ask && grantAnswer()) ? calcDoorHtml(!!ask) : '';
    return '<div class="calc" data-ctx="' + esc(ctx) + '">' +
      '<div class="calc-field"><span class="eyebrow">סוג השירות</span><div class="seg">' + tiers + '</div></div>' +
      '<div class="calc-field"><span class="eyebrow">חודשי שירות</span>' + stepper('calc-months', c.months, M.min, M.max) + '<div class="chips">' + presets + '</div></div>' +
      (calcHasTraining(c.type) || CALC.loneSoldier
        ? '<details class="calc-more"' + (moreOpen ? ' open' : '') + '><summary>חודשי הכשרה בסכום נמוך יותר: ' + (c.training || 0) + '</summary>' +
          (calcHasTraining(c.type)
            ? '<p class="fine">על חלק מחודשי ההכשרה משרד הביטחון נותן סכום נמוך יותר. ' + esc(tier.label) + ': בדרך כלל ' +
                calcTrainingDefault(c.type) + ' חודשים, גם אם ההכשרה הייתה ארוכה יותר. כבר הכנסנו את המספר הזה.</p>' + stepper('calc-training', c.training || 0, 0, c.months, true)
            : '') +
          (CALC.loneSoldier ? '<label class="calc-check"><input type="checkbox" data-act="calc-lone"' + (c.lone ? ' checked' : '') + '><span>' + esc(CALC.loneSoldier.label || 'חייל/ת בודד/ה') + '</span></label>' : '') +
          '</details>'
        : '') + result + ask + door +
      // 0.81.1 (Jonathan, 28.12: "הרבה אותיות קטנות"): in the sheet the small print waits behind one line
      (ctx === 'sheet' ? '<details class="calc-more calc-how"><summary>זו הערכה. איך חישבנו?</summary>' : '') +
      '<p class="fine">הערכה לפי הסכומים של משרד הביטחון לחודש שירות, נכון ל' + esc(CALC.asOf || '') + ' (נבדקו ב-' + esc(CALC.checked || '') + '). ' +
        'צריך לפחות ' + M.min + ' חודשי שירות, ונספרים עד ' + M.max + ' חודשים לחייל ועד 24 לחיילת. במסלולי הביניים והמפוצל של שירות לאומי-אזרחי הסכומים נמוכים יותר. ' +
        'הסכומים צמודים למדד. גם המחשבון הרשמי נותן הערכה, והסכום המדויק מופיע באזור האישי באתר האגף.</p>' + (ctx === 'sheet' ? '</details>' : '') +
      (cp ? (est ? '<p class="fine">הכלי מחשב לפי מה שבחרת. ' + esc(CFG.disclaimer) + '.</p>' : '') : ctx === 'sheet' && est ? calcToolLinks(!!door) : '') +
      (CALC.officialUrl ? '<a class="btn ghost" href="' + esc(CALC.officialUrl) + '" target="_blank" rel="noopener" data-act="calc-official">למחשבון הרשמי</a>' : '') +
      (ctx === 'sheet' && calcBack && toolInfo(calcBack)
        ? '<button class="btn" data-act="tool" data-id="' + calcBack + '" data-from="calc"' + (calcBack === 'time_machine' || calcBack === 'fees' ? ' data-src="grant" data-amt="0"' : '') + '>חזרה ' + esc(toolTo(calcBack)) + '</button>'
        : ctx === 'sheet' ? '<button class="btn' + (door || ask || (cp && cpEst()) ? ' text' : '') + '" data-act="close-sheet">סגירה</button>' : '') + '</div>';
  }
  // the profile card (on home until 0.9.2; moved by Jonathan, 18.10): for soldiers, after the pikadon lesson; shows the last estimate
  function calcCard() {
    if (!calcEnabled() || (S.status !== 'sadir' && S.status !== 'pre') || !isDone('2.1')) return '';
    var est = calcEstimate(S.calc && calcState());
    return '<div class="card calc-card"><div class="rc-head"><span class="rc-ic">' + ICON.coins + '</span><div><b>כמה יהיה לך בשחרור?</b><span>' +
      (est ? 'ההערכה שלך: ' + money(est.pikadon) + ' פיקדון + ' + money(est.grant) + ' מענק' : 'פיקדון ומענק לפי סוג השירות והחודשים. האפליקציה מחשבת, לא אתם.') + '</span></div></div>' +
      (est ? '<p class="fine">לפי הסכומים ל' + esc(CALC.asOf || '') + '. הערכה בלבד.</p>' : '') +
      '<button class="btn' + (est ? ' ghost' : '') + '" data-act="calc-open" data-from="profile">' + (est ? 'לעדכן' : 'לחשב') + '</button></div>';
  }
  function calcSheetInner() {
    return '<h3>מענק ופיקדון: כמה יהיה לך?</h3>' + (calcFrom === 'share_link' ? '<p class="left-friend">' + ICON.user + '<span>חבר שלח לך את זה. בוחרים סוג שירות, ורואים כמה יוצא לך.</span></p>' : '') + calcWidget('sheet') + cpNextHtml();
  }
  // back: a tool that sent here for the estimate (0.10); the sheet's main button returns to it
  var calcBack = null;
  function calcSheet(from, back) {
    if (!calcEnabled()) return;
    calcBack = back || null;
    calcFrom = from || view; calcDoorSent = false; grantAskSent = false; grantPart = null; grantPartSent = false; grantShareSent = false;
    track('calculator_opened', { from: from || view, has_estimate: !!(S.calc && S.calc.type) });
    openSheet(calcSheetInner(), 'tall');
    calcDoorWatch();
    grantWatch();
    grantShareWatch();
  }
  // ----- 0.80: from the calculator to the lesson on the deposit (config.calculator.lessonDoor) -----
  // On 28.12 a video on the discharge grant brought hundreds of people straight to this calculator. They got a number and
  // left: of 165 who used it before finishing a lesson, 10 started one in the next 10 minutes. So right under the result
  // there is one line with three examples and one button to the lesson that goes on from it. Only until that
  // lesson is done, and only in the calculator's own sheet (not in the lesson's calculator card, and not when a tool sent
  // here for a number and waits for it).
  // Events: calc_lesson_shown (on the screen, once per opening), calc_lesson_tapped, lesson_started_from_tool (discharge).
  var calcFrom = null, calcDoorSent = false, calcDoorEye = null;
  var calcDoor = null; // tapped, and the lesson has not started yet (the status question can come in between)
  function calcDoorLesson() {
    var D = CALC.lessonDoor, l = D && D.enabled ? BY_ID[D.lesson] : null;
    return l && shown(l) && !isDone(l.id) && !calcBack && !IN_FRAME ? l : null;
  }
  function calcDoorProps(l) {
    return { lesson_id: l.id, from: calcFrom, resumed: !!(S.inProgress && S.inProgress.lessonId === l.id), lessons_done: doneCount(), first_ever: !doneCount(), service_type: calcState().type };
  }
  function calcDoorHtml(quiet) {
    var l = calcDoorLesson();
    if (!l) return '';
    var D = CALC.lessonDoor, on = S.inProgress && S.inProgress.lessonId === l.id;
    var picks = (D.picks || []).map(function (x) { return '<li><img src="' + esc(picSrc(x.pic)) + '" alt="">' + esc(x.label) + '</li>'; }).join('');
    return '<div class="calc-door"><p class="cd-title">' + esc(D.title) + '</p><p class="cd-sub">' + esc(D.text) + '</p>' +
      (picks ? '<ul class="cd-picks">' + picks + '</ul>' : '') +
      '<button class="btn' + (quiet ? ' ghost' : '') + '" data-act="tool-next-lesson" data-id="' + esc(l.id) + '" data-tool="discharge">' + ICON.play + esc(on ? D.resume : D.button) + '</button>' +
      (D.note ? '<p class="fine center">' + esc(D.note.replace('{min}', lessonMinutes(l))) + '</p>' : '') + '</div>';
  }
  // counted once it was really on the screen: it sits under the choices, and a small phone has to scroll to it
  function calcDoorWatch() {
    var el = document.querySelector('#sheet .calc-door .btn'), l = calcDoorLesson();
    if (calcDoorEye) { calcDoorEye.disconnect(); calcDoorEye = null; }
    if (!el || !l || calcDoorSent || !('IntersectionObserver' in window)) return;
    calcDoorEye = new IntersectionObserver(function (list) {
      if (calcDoorSent || !list.some(function (x) { return x.isIntersecting; })) return;
      calcDoorSent = true;
      calcDoorEye.disconnect(); calcDoorEye = null;
      track('calc_lesson_shown', calcDoorProps(l));
    }, { threshold: .6 });
    calcDoorEye.observe(el);
  }
  // ----- 0.81: "what will you do with the grant?" (config.calculator.grantAsk) -----
  // Jonathan, 28.12: soldiers come for the calculator, get a number and leave, and nobody opens an account. The grant is
  // the only money here that can be invested (the pikadon is locked to six goals for five years), so the question is about
  // it: investing part of it is the big box, with one round example and the button that opens lesson 2.4. Saving, enjoying
  // it and "not sure yet" sit under it, each with its own lesson. After 2.4 the same box leads to the offers.
  // 0.81.1: the example comes from the person's own grant (Jonathan, 28.12: "אם המענק שלי זה 17,800, למה אני צריך להשקיע
  // רק 3,000?"). A slider picks how much of it, from nothing to all of it, so the app never says what share is right.
  // Kept on the device only (S.grant).
  // Events: grant_ask_shown, grant_answered, grant_lesson_tapped, grant_lesson_started. Never a sum.
  var GA = CALC.grantAsk || { enabled: false }, grantAskSent = false, grantEye = null, grantPart = null, grantPartSent = false, GRANT_STEP = 100;
  function grantOn() { return !!(calcEnabled() && GA.enabled && (GA.options || []).length && !IN_FRAME && S.status !== 'civ'); }
  function grantAnswer() { return S.grant && optById(GA.options, S.grant.a); }
  function grantLesson(o) { return (o && o.lessons || []).map(function (id) { return BY_ID[id]; }).filter(function (l) { return shown(l) && !isDone(l.id); })[0] || null; }
  function grantOffers(o) { var side = o && o.offers ? BY_ID[(o.lessons || [])[0]] : null; return side && teaserInfo(side) && !vipLocked() ? side : null; }
  // one green panel for every state: the picture, what it is, and one filled button
  function grantPanel(pic, title, sub, body) {
    return '<div class="grant-big"><div class="grant-head"><img src="' + esc(picSrc(pic)) + '" alt=""><div><b>' + esc(title) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div></div>' + body + '</div>';
  }
  function grantBtn(act, id, label, note) {
    return '<button class="btn" data-act="' + act + '"' + (id ? ' data-id="' + esc(id) + '" data-from="calculator"' : '') + '>' + esc(label) + '</button>' + (note ? '<p class="fine center">' + esc(note) + '</p>' : '');
  }
  function grantAskHtml(est) {
    if (!grantOn() || calcBack || !(est.grant > 0)) return '';
    var o = grantAnswer(), big = GA.options.filter(function (x) { return x.big; })[0], l = grantLesson(o), side = !l && grantOffers(o);
    var link = function (act, v, t) { return '<button class="link" data-act="' + act + '" data-v="' + v + '">' + esc(t) + '</button>'; };
    var wrap = function (title, body) {
      return '<div class="grant-ask"><h4>' + esc(title) + '</h4>' + body + '</div>';
    };
    if (!o) return wrap(GA.title, (big ? grantBig(big, est.grant) : '') + '<div class="grant-tiles">' + GA.options.map(function (x) {
      return x.big || !x.pic ? '' : '<button class="opt" data-act="grant-answer" data-v="' + esc(x.id) + '"><img src="' + esc(picSrc(x.pic)) + '" alt=""><b>' + esc(x.label) + '</b></button>';
    }).join('') + '</div>' + GA.options.map(function (x) { return x.big || x.pic ? '' : link('grant-answer', esc(x.id), x.label); }).join(''));
    var undo = link('grant-answer', 'undo', GA.change), on = l && S.inProgress && S.inProgress.lessonId === l.id, D = o.done;
    if (side && D) return wrap(D.title, grantPanel(D.pic, D.label, D.sub, '<p>' + esc(o.after) + '</p>' + grantBtn('teaser', side.id, GA.offersButton, CFG.partner.doneEyebrow)) + undo);
    return wrap(GA.title, grantPanel(o.pic || GA.pic, o.label, l || !o.after ? o.text : o.after,
      l ? grantBtn('grant-lesson', l.id, on ? 'להמשיך את השיעור' : 'לשיעור: ' + l.title.split(':')[0], 'שיעור של ' + lessonMinutes(l) + ' דקות') : '') +
      (big && big !== o ? link('grant-start', big.id, GA.alsoInvest) : '') + undo);
  }
  // investing: how much of the grant (a slider), what it could be in ten years, and a button that starts right away
  function grantPartNow(grant) { return Math.max(GRANT_STEP, Math.min(grant, Math.round(grant * (grantPart == null ? .5 : grantPart) / GRANT_STEP) * GRANT_STEP)); }
  function grantLater(v) { var E = GA.example; return money(Math.round(v * Math.pow(1 + E.rate, E.years) / 100) * 100); }
  function grantBig(o, grant) {
    var l = grantLesson(o), E = GA.example, v = grantPartNow(grant);
    return grantPanel(o.pic, o.label, '', (E ? '<div class="grant-ex"><div class="offer-tiles"><div class="offer-tile"><span>' + esc(E.put) + '</span><b data-g="put">' + leftShek(v) + '</b></div>' +
      '<div class="offer-tile get"><span>' + esc(E.later) + '</span><b data-g="got">' + grantLater(v) + '</b></div></div>' +
      '<input type="range" class="left-range" dir="rtl" min="' + GRANT_STEP + '" max="' + grant + '" step="' + GRANT_STEP + '" value="' + v + '" data-act="grant-range" aria-label="' + esc(E.label) + '" aria-valuetext="' + v + ' שקלים" style="--p:' + leftPct(v, GRANT_STEP, grant) + '">' +
      '<p>' + esc(E.note) + '</p></div>' : '') +
      grantBtn('grant-start', '', l || !grantOffers(o) ? o.button : GA.offersButton, l ? o.buttonNote.replace('{min}', lessonMinutes(l)) : CFG.partner.doneEyebrow));
  }
  // only the two sums and the bar move, nothing is drawn again under the thumb. The sum itself is never sent
  function grantRanged(el, final) {
    var v = Math.round(+el.value), max = +el.max, box = el.closest('.grant-ex');
    if (!isFinite(v) || !box || !(max > 0)) return;
    grantPart = v / max;
    el.style.setProperty('--p', leftPct(v, +el.min, max));
    el.setAttribute('aria-valuetext', v + ' שקלים');
    box.querySelector('[data-g="put"]').innerHTML = leftShek(v);
    box.querySelector('[data-g="got"]').innerHTML = grantLater(v);
    if (final && !grantPartSent) { grantPartSent = true; track('grant_example_moved', { share: grantPart > .75 ? 'most' : grantPart > .5 ? 'over_half' : grantPart > .25 ? 'under_half' : 'little', lessons_done: doneCount() }); }
  }
  function grantSet(v) {
    var est = calcEstimate(S.calc && calcState()), prev = S.grant && S.grant.a || null;
    if (v !== 'undo' && !optById(GA.options, v)) return;
    S.grant = { a: v === 'undo' ? null : v, day: dayKey() };
    if (S.grant.a) track('grant_answered', { answer: v, prev: prev, from: calcFrom, grant_band: est ? calcBand(est.grant) : null, lessons_done: doneCount(), $set: { grant_plan: v } });
    save(); sfx.pair(); calcRefresh();
  }
  // one tap from the big box: the answer is kept, and the lesson (or, once it is done, the offers) opens
  function grantStart() {
    var o = GA.options.filter(function (x) { return x.big; })[0], l = grantLesson(o), side = grantOffers(o);
    if (!o) return;
    grantSet(o.id);
    if (l) grantLessonGo(l.id);
    else if (side) teaserSheet(side.id, 'calculator');
  }
  // the lesson starts like the one of lessonDoor: the status question may come in between ('pick-status' goes on from calcDoor)
  function grantLessonGo(id) {
    var l = BY_ID[id], a = S.grant && S.grant.a;
    if (!shown(l)) return;
    sfx.tap();
    track('grant_lesson_tapped', { lesson_id: id, answer: a, lessons_done: doneCount() });
    calcDoor = { id: id, send: function () {
      calcDoor = null;
      if (view === 'lesson' && session && session.lesson && session.lesson.id === id) track('grant_lesson_started', { lesson_id: id, answer: a, lessons_done: doneCount() });
    } };
    var go = function () {
      startFrom = 'grant'; startLesson(id); startFrom = null;
      if (view !== 'status' && calcDoor) calcDoor.send();
    };
    if (view === 'done' && session) { closeSheet(); doneAsk(go); } else go();
  }
  function grantWatch() {
    var el = document.querySelector('#sheet .grant-big');
    if (grantEye) { grantEye.disconnect(); grantEye = null; }
    if (!el || grantAskSent || !('IntersectionObserver' in window)) return;
    grantEye = new IntersectionObserver(function (list) {
      if (grantAskSent || !list.some(function (x) { return x.isIntersecting; })) return;
      grantAskSent = true;
      grantEye.disconnect(); grantEye = null;
      track('grant_ask_shown', { from: calcFrom, lessons_done: doneCount(), service_type: calcState().type });
    }, { threshold: .6 });
    grantEye.observe(el);
  }
  // ----- 0.85: the grant as a message to a friend ("יצא לי 21,600 ₪ במענק שחרור. גם לך יוצא ככה?", config.calculator.share) -----
  // Nehorai, 29.12: most people see their number here, and only the other calculator had a way to send it on. So the
  // button is right under the grant itself. Words of 29.12 (Jonathan + ChatGPT): the reason to send is to compare.
  // It sends words and a link, no picture file (the iPhone's share sheet drops the link next to a file, 25.12): the link
  // is the invitation page, whose own picture is this calculator, with s=grant. A friend on Android or a computer gets the
  // calculator first (ref share_grant); on an iPhone the page leads to the App Store.
  // Events, apart from the other calculator's 'left_tool': grant_share_shown (on the screen, once per opening), and
  // share_clicked / share_completed / share_failed / share_cancelled with from 'grant_tool'. Ranges only, never the sum.
  var GS = CALC.share || { enabled: false }, grantShareSent = false, grantShareEye = null;
  function grantShareOn() { return !!(calcEnabled() && GS.enabled && INVITE.enabled !== false && !IN_FRAME); }
  function grantShareRef(ref) { return /^(lp_)?share_grant$/.test(String(ref || '')); }
  function grantShareLine(est) { return GS.line.replace('{sum}', fmt(est.grant) + ' ₪'); }
  function grantShareHtml(est) {
    if (!grantShareOn() || calcBack || !(est.grant > 0)) return '';
    return '<button class="btn grant-share" data-act="grant-share">' + ICON.share + esc(GS.title) + '</button>';
  }
  function grantShareProps() {
    var est = calcEstimate(S.calc && calcState());
    return { from: 'grant_tool', tool_from: calcFrom, grant_band: est ? calcBand(est.grant) : null, service_type: calcState().type, lessons_done: doneCount(), status: S.status };
  }
  function grantShareWatch() {
    var el = document.querySelector('#sheet .grant-share');
    if (grantShareEye) { grantShareEye.disconnect(); grantShareEye = null; }
    if (!el || grantShareSent || !('IntersectionObserver' in window)) return;
    grantShareEye = new IntersectionObserver(function (list) {
      if (grantShareSent || !list.some(function (x) { return x.isIntersecting; })) return;
      grantShareSent = true;
      grantShareEye.disconnect(); grantShareEye = null;
      track('grant_share_shown', grantShareProps());
    }, { threshold: .6 });
    grantShareEye.observe(el);
  }
  function grantShare() {
    var est = calcEstimate(S.calc && calcState());
    if (!est || !grantShareOn() || (sharing && Date.now() - sharingAt < 4000)) return;
    if (socOn() && !S.social.ref) socQuiet(true); // no code yet: this share goes without it, the next one has it
    var url = inviteUrl(), text = grantShareLine(est) + '\n' + GS.call, p, props = grantShareProps();
    url += (url.indexOf('?') < 0 ? '?' : '&') + 's=grant';
    props.method = navigator.share && !sharing ? 'native' : 'wa_link';
    props.with_code = socOn() && !!S.social.ref;
    track('share_clicked', props);
    var wa = function () { waInvite(text, url); grantInviteOff('wa_link'); };
    if (props.method !== 'native') {
      // the last share never finished: no second share sheet (it would fail), WhatsApp instead
      if (sharing) { sharing = false; track('share_failed', { from: 'grant_tool', error: 'stuck' }); }
      return wa();
    }
    sharing = true; sharingAt = Date.now();
    try { p = navigator.share({ text: text + '\n' + url }); } catch (e) { p = Promise.reject(e); }
    p.then(function () {
      sharing = false;
      track('share_completed', props);
      grantInviteOff('native');
      flush();
    }, function (e) {
      sharing = false;
      if (e && (e.name === 'AbortError' || e.name === 'InvalidStateError')) { track('share_cancelled', { from: 'grant_tool' }); return; }
      track('share_failed', { from: 'grant_tool', error: String((e && e.name) || e).slice(0, 60) });
      wa();
    });
  }
  // the sum rolls from the last number to the new one; the first result pops in
  function calcRoll(from) {
    var el = document.querySelector('.calc .cr-sum'), to = el ? +el.getAttribute('data-v') : 0;
    if (!el || from === to || reducedMotion()) return;
    if (from == null) el.closest('.calc-result').classList.add('in');
    var t0 = performance.now(), a = from || 0;
    (function frame(t) {
      var p = Math.min(1, Math.max(0, (t - t0) / 450)), v = a + (to - a) * (1 - Math.pow(1 - p, 3));
      if (!el.isConnected) return;
      el.innerHTML = sumHtml(p < 1 ? Math.round(v / 100) * 100 : to);
      if (p < 1) requestAnimationFrame(frame);
    })(t0);
  }
  // an input change redraws the widget in place (sheet or lesson screen) and, 2.5 seconds after the last change, records one calculator_used
  var calcTimer = null, calcCtx = 'sheet';
  function calcRefresh() {
    var el = document.querySelector('#sheet .calc') || (root && root.querySelector('.calc'));
    if (!el) return;
    var more = el.querySelector('.calc-more:not(.calc-how)'), was = el.querySelector('.cr-sum');
    el.outerHTML = calcWidget(el.getAttribute('data-ctx') || 'sheet', !!(more && more.open));
    calcRoll(was ? +was.getAttribute('data-v') : null);
    calcDoorWatch();
    grantWatch();
    grantShareWatch();
    cpNextSync(); // 0.88
  }
  function calcSet(fn) {
    var c = calcState(), M = calcMonths();
    fn(c);
    c.months = Math.min(M.max, Math.max(M.min, Math.round(+c.months || M.default)));
    c.training = Math.min(c.months, Math.max(0, Math.round(+c.training || 0)));
    c.at = Date.now();
    S.calc = c; save();
    var cel = document.querySelector('#sheet .calc') || (root && root.querySelector('.calc'));
    calcCtx = document.querySelector('#sheet .calc') ? 'sheet' : (cel && cel.getAttribute('data-ctx') === 'onboard') ? 'onboard' : 'lesson';
    sfx.tap();
    if (calcCtx === 'onboard') { var more = cel.querySelector('details'); onboardMoreOpen = !!(more && more.open); render(); } else calcRefresh();
    // the profile card under the sheet shows the new estimate when the sheet closes
    var card = root && root.querySelector('.calc-card');
    if (card) card.outerHTML = calcCard();
    if (view === 'tools') render(); // the calculator's card in the tools tab shows the new estimate
    clearTimeout(calcTimer);
    calcTimer = setTimeout(function () {
      var est = calcEstimate(S.calc && calcState());
      if (!est) return;
      track('calculator_used', { from: calcCtx, service_type: S.calc.type, months_band: monthsBand(est.months), training_set: est.training > 0, training_edited: !!S.calc.trainingEdited, lone: !!S.calc.lone,
        pikadon_band: calcBand(est.pikadon), grant_band: calcBand(est.grant), total_band: calcBand(est.total), $set: { calc_total_band: calcBand(est.total) } });
      valueMoment('grant_calculator', { from: calcCtx });
    }, 2500);
  }

  // ---------- Tools that open by level (config.tools, 0.10) ----------
  // Jonathan (21.10, "בלי תעודה לשיתוף תעשה את 1"): points open real money tools in a "כלים" tab. Which tools are open
  // is derived from the points and the status, never stored. A tool only adds up what the person picks: no product,
  // company or partner on its screens, and no exact amount leaves the phone (analytics get bands).
  var TG = TOOLS.growth || {}, TF = TOOLS.fees || {}, TP = TOOLS.plan || {};
  function toolsOn() { return !!(TOOLS.enabled && TOOLS.list && TOOLS.list.length); }
  function toolLevelOf(t) { var lf = t.levelFor && t.levelFor[S.status]; return Math.max(1, Math.round(+(lf != null ? lf : t.level) || 1)); }
  function toolShows(t) {
    // 0.44 (Jonathan, 28.11: "חישוב המענק לא מופיע בכלים שלך בכלל"): someone who skipped the status question counts as a soldier
    return !!t && TOOL_IDS.indexOf(t.id) >= 0 && (!t.audience || t.audience.indexOf(S.status || 'sadir') >= 0) &&
      (t.id !== 'discharge' || calcEnabled()) && toolLevelOf(t) <= CFG.levels.length;
  }
  // the tools this status sees, by level: { id, level, open }
  function toolList() {
    if (!toolsOn()) return [];
    var n = levelIndex(S.xp) + 1, ids = [];
    return TOOLS.list.filter(function (t) { var ok = toolShows(t) && ids.indexOf(t.id) < 0; if (ok) ids.push(t.id); return ok; })
      .map(function (t, k) { var lv = toolLevelOf(t); return { id: t.id, level: lv, open: S.team || lv <= n, k: k }; })
      .sort(function (a, b) { return a.level - b.level || a.k - b.k; });
  }
  function toolsTab() { return toolList().length > 0; }
  function toolInfo(id) { return toolList().filter(function (t) { return t.id === id; })[0] || null; }
  function toolsAtLevel(n) { return toolList().filter(function (t) { return t.level === n; }); }
  function nextTool() { return toolList().filter(function (t) { return !t.open; })[0] || null; }
  // the discharge calculator counts as seen for anyone who already used it (it was in the profile before 0.10)
  function toolSeen(id) { return S.tools.seen.indexOf(id) >= 0 || (id === 'discharge' && !!(S.calc && S.calc.at)); }
  function newToolsCount() { return toolList().filter(function (t) { return t.open && !toolSeen(t.id); }).length; }
  // the tools a level-up from level index a to level index b opened
  function toolsCrossed(a, b) { return toolList().filter(function (t) { return t.level > a + 1 && t.level <= b + 1; }); }
  function toolPointsTo(t) { var L = CFG.levels[t.level - 1]; return L ? Math.max(0, L.min - S.xp) : 0; }
  function pointsBand(n) { return n < 50 ? '<50' : n < 150 ? '50-149' : n < 400 ? '150-399' : '400+'; }
  var unlockSent = {}; // status switches back and forth report each tool once per open
  function toolsUnlocked(list, source) {
    if (source === 'status_change') list = (list || []).filter(function (t) { var dup = unlockSent[t.id]; unlockSent[t.id] = 1; return !dup; });
    if (!list || !list.length) return;
    var openN = toolList().filter(function (t) { return t.open; }).length;
    list.forEach(function (t) {
      track('tool_unlocked', { tool_id: t.id, level: t.level, source: source, lessons_done: doneCount(), days_since_first: daysBetween(S.firstDay, dayKey()), $set: { tools_open: openN } });
    });
  }
  // analytics get ranges, never the amount: '<5k', '5-10k' ... '200k+'
  function toolBand(v) {
    var B = TOOLS.bands || [], k = function (x) { return x >= 1000 ? Math.round(x / 1000) + 'k' : String(x); };
    if (!B.length) return 'all';
    if (v < B[0]) return '<' + k(B[0]);
    for (var i = 1; i < B.length; i++) if (v < B[i]) return k(B[i - 1]).replace('k', '') + '-' + k(B[i]);
    return k(B[B.length - 1]) + '+';
  }

  // ---------- Colors that open by level (config.skins, 0.12) ----------
  // Jonathan (21.10, "נפתחים לפי שלב"): every few levels opens a color for the whole app. Nothing is bought and the points
  // never drop. Which colors are open follows the points (the same levels for every status) and is never stored: S.skins
  // keeps only the chosen id, the open colors already shown, and whether the one-time intro was seen. The colors
  // themselves are CSS tokens per data-skin on <html> (styles.css, generated by tools/skins/gen-skins.js).
  function skinsOn() { return !!(SKINS.enabled && SKINS.list && SKINS.list.length > 1); }
  function skinLevelOf(x) { return x.id === 'forest' ? 1 : Math.max(1, Math.round(+x.level || 1)); }
  // { id, level, open } by level, forest first; [] when colors are off (or fewer than two are left)
  function skinList() {
    if (!skinsOn()) return [];
    var n = levelIndex(S.xp) + 1, ids = [], src = SKINS.list.some(function (x) { return x && x.id === 'forest'; }) ? SKINS.list : [{ id: 'forest', level: 1 }].concat(SKINS.list);
    var out = src.filter(function (x) { var ok = !!x && SKIN_IDS.indexOf(x.id) >= 0 && ids.indexOf(x.id) < 0 && skinLevelOf(x) <= CFG.levels.length; if (ok) ids.push(x.id); return ok; })
      .filter(function (x) { return !x.friends || socOn() || friendSkinOpen(x.friends); }) // 0.31: friends' colors need the friends server
      .map(function (x) { var lv = skinLevelOf(x); return x.friends ? { id: x.id, level: 0, friends: Math.floor(x.friends), open: S.team || friendSkinOpen(x.friends) } : { id: x.id, level: lv, open: S.team || lv <= n }; })
      .sort(function (a, b) { return (a.friends ? 100 + a.friends : a.level) - (b.friends ? 100 + b.friends : b.level); });
    return out.length > 1 ? out : [];
  }
  // 0.31: bronze opens with the first friend (or by coming through a friend's link), diamond with the fifth
  function friendSkinOpen(n) { return S.social.friends >= n || (n <= 1 && !!S.social.via); }
  function skinInfo(id) { return skinList().filter(function (x) { return x.id === id; })[0] || null; }
  // a chosen color that is locked again (an import with fewer points) is kept, and forest shows until its level
  function activeSkin() { var x = skinInfo(S.skins.id); return x && x.open ? x.id : 'forest'; }
  function skinsAtLevel(n) { return n > 1 ? skinList().filter(function (x) { return x.level === n; }) : []; }
  function nextSkin() { return skinList().filter(function (x) { return !x.open && !x.friends; })[0] || null; }
  // the colors a level-up from level index a to level index b opened
  function skinsCrossed(a, b) { return skinList().filter(function (x) { return x.level > a + 1 && x.level <= b + 1; }); }
  function skinPointsTo(x) { var L = CFG.levels[x.level - 1]; return L ? Math.max(0, L.min - S.xp) : 0; }
  function skinsOpenCount() { return skinList().filter(function (x) { return x.open; }).length; }
  function newSkinsCount() { return skinList().filter(function (x) { return x.open && (x.level > 1 || x.friends) && S.skins.seen.indexOf(x.id) < 0; }).length; }
  function skinsIntroDue() { return skinList().length > 0 && S.onboarded && !!S.status && !S.skins.introSeen && !vipOn(); } // 0.74: one prize in the popups, the offers
  function skinName(id) { return SKIN_NAME[id] || ''; }
  function markSkinsSeen() {
    var add = skinList().filter(function (x) { return x.open && (x.level > 1 || x.friends) && S.skins.seen.indexOf(x.id) < 0; });
    if (!add.length) return;
    add.forEach(function (x) { S.skins.seen.push(x.id); });
    save();
  }

  // ----- painting -----
  var swapTimer = null;
  function applySkin(animate) {
    var id = activeSkin(), el = document.documentElement;
    if (animate && !reducedMotion()) {
      el.classList.add('skin-swap'); clearTimeout(swapTimer);
      swapTimer = setTimeout(function () { el.classList.remove('skin-swap'); }, 600);
    }
    el.setAttribute('data-skin', id);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', SKIN_META[id] || SKIN_META.forest);
  }
  function paintedSkin() { return document.documentElement.getAttribute('data-skin') || 'forest'; }
  // true when the color on screen changed (skin_set is sent only then)
  function setSkin(id, from) {
    var x = skinInfo(id), prev = paintedSkin();
    if (!x || !x.open) return false;
    if (id !== 'forest' && S.skins.seen.indexOf(id) < 0) S.skins.seen.push(id);
    S.skins.id = id; save();
    if (id === prev) return false;
    applySkin(true); sfx.pair(); buzz(15, 'selection');
    track('skin_set', { skin_id: id, prev: prev, from: from, level: levelInfo(S.xp).n, skins_open: skinsOpenCount(), $set: { skin: id } });
    return true;
  }
  // a level-up from level index a to b: while the one-time intro is still pending, the level-up sheet takes its place,
  // and the colors that were open before go out as 'migration' (so each color is reported once)
  function skinsLevelUp(a, b) {
    var crossed = skinsCrossed(a, b);
    if (crossed.length && !S.skins.introSeen) { S.skins.introSeen = true; skinsUnlocked(skinsCrossed(-1, a), 'migration'); }
    skinsUnlocked(crossed, 'level_up');
  }
  function skinsUnlocked(list, source) {
    (list || []).filter(function (x) { return x.level > 1; }).forEach(function (x) {
      track('skin_unlocked', { skin_id: x.id, level: x.level, source: source, lessons_done: doneCount(), days_since_first: daysBetween(S.firstDay, dayKey()), $set: { skins_open: skinsOpenCount() } });
    });
  }
  function skinToast(id) { toast((SKIN_ICON[id] || '') + '<b>' + esc(skinName(id)) + '</b><span>זה הצבע שלך עכשיו</span>', 'info', 1800); }

  // ----- pieces -----
  // the round swatch: drawn in its own color (data-skin), whatever the app's color is
  function skinSw(id, badge, size) {
    return '<span class="sw" data-skin="' + id + '"' + (size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '') + ' aria-hidden="true">' + (SKIN_ICON[id] || '') + (badge || '') + '</span>';
  }
  function swLock() { return '<i class="sw-badge">' + ICON.lock + '</i>'; }
  function swOn() { return '<i class="sw-badge on">' + ICON.check + '</i>'; }
  function skinGrid(from) {
    var act = activeSkin();
    return '<div class="skin-grid" role="group" aria-label="הצבעים שלך">' + skinList().map(function (x) {
      var nm = esc(skinName(x.id));
      if (!x.open) {
        var need = x.friends ? plural(x.friends, 'חבר 1', 'חברים') : 'שלב ' + x.level;
        return '<button class="skin-opt locked" data-act="skin" data-id="' + x.id + '" data-from="' + from + '" aria-label="' + nm + ', צבע נעול. נפתח ב' + (x.friends ? 'הזמנת ' : '') + need + '">' +
          skinSw(x.id, swLock()) + '<b>' + nm + '</b><small>' + (x.friends ? ICON.users : '') + need + '</small></button>';
      }
      var on = x.id === act, fresh = !on && (x.level > 1 || x.friends) && S.skins.seen.indexOf(x.id) < 0;
      return '<button class="skin-opt" data-act="skin" data-id="' + x.id + '" data-from="' + from + '" aria-pressed="' + on + '">' + skinSw(x.id, on ? swOn() : '') + '<b>' + nm + '</b>' +
        (on ? '<small>בשימוש</small>' : fresh ? '<span class="chip gold">חדש</span>' : '<small></small>') + '</button>';
    }).join('') + '</div>';
  }
  // the profile card
  function skinsCard() {
    var sl = skinList();
    if (!sl.length) return '';
    var ns = nextSkin(), html = '<div class="card skins-card" id="skins"><div class="sk-head"><h2>הצבעים שלך</h2><span class="chip">' + skinsOpenCount() + ' מתוך ' + sl.length + '</span></div>' +
      '<p class="fine">' + (ns ? 'כל כמה שלבים נפתח צבע חדש.' : 'פתחת את כל הצבעים.') + ' בוחרים, וכל האפליקציה מתחלפת.' +
        (sl.some(function (x) { return x.friends && !x.open; }) ? ' ' + andList(sl.filter(function (x) { return x.friends; }).map(function (x) { return esc(skinName(x.id)); })) + ' נפתחים רק דרך חברים.' : '') + '</p>' + skinGrid('profile');
    if (ns) { var pts = skinPointsTo(ns); html += '<p class="fine">הצבע הבא: ' + esc(skinName(ns.id)) + ', בשלב ' + ns.level + ': עוד ' + plural(pts, 'נקודה אחת', 'נקודות') + '. ' + lessonsToGo(pts) + '</p>'; }
    return html + '</div>';
  }
  // a tap on a color: an open one applies at once (the grids redraw in place), a locked one shows what it opens
  function skinTap(id, from) {
    var x = skinInfo(id);
    if (!x) return;
    if (!x.open) { skinLockedSheet(x, from); return; }
    if (setSkin(id, from)) skinToast(id);
    skinRefresh(id, from);
  }
  function skinRefresh(id, from) {
    Array.prototype.forEach.call(document.querySelectorAll('.skin-grid'), function (g) {
      var b = g.querySelector('[data-from]');
      g.outerHTML = skinGrid(b ? b.getAttribute('data-from') : from);
    });
    var t = document.querySelector('.skin-grid [data-id="' + id + '"][data-from="' + from + '"]');
    if (t) { t.classList.add('pop'); try { t.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    navRefresh();
  }
  function navRefresh() { var n = root && root.querySelector('.nav'); if (n) n.outerHTML = renderNav(); }
  // the level-up row when a level opens a tool and a color: the tool stays first, the row tries the color
  function skinRow(id) {
    return '<button class="skin-row" data-act="skin-row" data-id="' + id + '" aria-pressed="false">' + skinSw(id, '') +
      '<span class="sr-txt"><b>וגם צבע חדש: ' + esc(skinName(id)) + '</b><small>לוחצים כדי לנסות</small></span></button>';
  }
  // the button to the next step: the open lesson, the next lesson, a mission or practice
  function nextStepBtn(act, from) {
    var cur = currentLesson();
    return cur ? '<button class="btn" data-act="' + act + '" data-id="' + esc(cur.id) + '"' + (from ? ' data-from="' + from + '"' : '') + '>' + (S.inProgress && S.inProgress.lessonId === cur.id ? 'להמשיך בשיעור' : 'לשיעור הבא') + '</button>'
      : openMissions().length ? '<button class="btn" data-act="nav" data-to="missions">למשימות</button>'
      : doneCount() ? '<button class="btn" data-act="practice">לתרגול</button>' : '';
  }
  // a locked color: the sheet is drawn in that color, with a small preview
  function skinLockedSheet(x, from) {
    if (x.friends) { friendSkinSheet(x, from); return; }
    var pts = skinPointsTo(x), grad = x.id === 'neon' || x.id === 'gold';
    track('skin_locked_tapped', { skin_id: x.id, level_needed: x.level, to_next_band: pointsBand(pts), from: from || 'profile' });
    openSheet('<div class="eyebrow">' + ICON.lock + 'נפתח בשלב ' + x.level + '</div><h3>' + esc(skinName(x.id)) + '</h3>' +
      '<p class="lead">צבע חדש לכל האפליקציה: הכפתורים, התפריט, הרקע והלוגו' + (grad ? ', עם מעבר צבעים' : '') + '.</p>' +
      '<div class="skin-preview" aria-hidden="true"><div class="sp-top"><span class="brandmark">' + esc(CFG.appName) + '</span>' + skinSw(x.id, '', 28) + '</div>' +
        '<span class="bar"><i style="width:62%"></i></span><p class="nudge">' + ICON.star + '<span>השיעור הבא מחכה לך</span></p><span class="btn">התחל שיעור</span></div>' +
      '<p class="lock-note">' + ICON.coins + '<span>עוד ' + plural(pts, 'נקודה אחת', 'נקודות') + ' לשלב ' + x.level + '. ' + lessonsToGo(pts) + '</span></p>' +
      nextStepBtn('skin-lesson', 'locked') + '<button class="btn text" data-act="close-sheet">הבנתי</button>', 'tall', x.id);
  }
  // 0.31: a locked friends' color: how many friends, and the invite
  function friendSkinSheet(x, from) {
    var left = Math.max(0, x.friends - S.social.friends);
    track('skin_locked_tapped', { skin_id: x.id, friends_needed: x.friends, friends: S.social.friends, from: from || 'profile' });
    openSheet('<div class="eyebrow">' + ICON.users + 'נפתח ב' + plural(x.friends, 'חבר 1', 'חברים') + '</div><h3>' + esc(skinName(x.id)) + '</h3>' +
      '<p class="lead">צבע לכל האפליקציה, עם מעבר צבעים, שאי אפשר לקבל בנקודות. רק מי שמביא חברים.</p>' +
      '<div class="skin-preview" aria-hidden="true"><div class="sp-top"><span class="brandmark">' + esc(CFG.appName) + '</span>' + skinSw(x.id, '', 28) + '</div>' +
        '<span class="bar"><i style="width:62%"></i></span><p class="nudge">' + ICON.star + '<span>השיעור הבא מחכה לך</span></p><span class="btn">התחל שיעור</span></div>' +
      '<p class="lock-note">' + ICON.users + '<span>' + (S.social.friends ? 'הבאת ' + plural(S.social.friends, 'חבר אחד', 'חברים') + '. ' : '') + 'עוד ' + plural(left, 'חבר אחד', 'חברים') + '. חבר נספר כשהוא מסיים שיעור ראשון מהקישור שלך.</span></p>' +
      '<button class="btn" data-act="invite" data-from="skin_locked">' + ICON.share + 'להזמין חבר</button>' +
      (socTab() ? '<button class="btn ghost" data-act="skin-friends">ללשונית חברים</button>' : '') + '<button class="btn text" data-act="close-sheet">הבנתי</button>', 'tall', x.id);
  }
  // the one-time sheet for people who had points before 0.12 (one popup per open, after the tools intro)
  function skinsIntro() {
    S.skins.introSeen = true;
    var sl = skinList(), open = sl.filter(function (x) { return x.open && x.level > 1; }), first = sl.filter(function (x) { return x.level > 1; })[0];
    track('skins_intro_seen', { open_count: open.length, level: levelInfo(S.xp).n });
    skinsUnlocked(open, 'migration');
    var lead = 'כל כמה שלבים נפתח צבע חדש לכל האפליקציה. ' + (open.length === 1
      ? 'לפי הנקודות שכבר צברת, נפתח לך צבע אחד: ' + esc(skinName(open[0].id)) + '. לוחצים עליו, וכל האפליקציה מתחלפת.'
      : open.length ? 'לפי הנקודות שכבר צברת, נפתחו לך ' + open.length + ' צבעים חדשים. לוחצים על צבע, וכל האפליקציה מתחלפת.'
      : 'הצבע הראשון, ' + esc(skinName(first.id)) + ', נפתח בשלב ' + first.level + ': עוד ' + plural(skinPointsTo(first), 'נקודה אחת', 'נקודות') + '. ' + lessonsToGo(skinPointsTo(first)));
    var grid = skinGrid('intro'), go = open.length ? '' : nextStepBtn('skin-lesson', 'intro');
    open.forEach(function (x) { if (S.skins.seen.indexOf(x.id) < 0) S.skins.seen.push(x.id); });
    save();
    askOpenedAt = Date.now(); // a tap meant for home as it slides up does not close it
    openSheet('<div class="eyebrow">חדש ב' + esc(CFG.appName) + '</div><h3>עכשיו הנקודות פותחות גם צבעים</h3><p class="lead">' + lead + '</p>' + grid +
      '<p class="fine">לא קונים כלום: הנקודות נשארות, והשלב לא יורד.</p>' +
      (open.length ? '<button class="btn" data-act="close-sheet">יאללה, ממשיכים</button>'
        : go ? go + '<button class="btn text" data-act="close-sheet">אחר כך</button>' : '<button class="btn" data-act="close-sheet">הבנתי</button>'), 'tall skins-intro');
    navRefresh();
  }
  // "א, ב וג"
  function andList(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ו' + a[a.length - 1]; }
  // the level-up sheets' line about what comes next: a tool, a color or both (with colors off, the 0.11 tool line)
  function nextRewardLine() {
    var tl = toolList(), nt = nextTool(), ns = nextSkin(), allOff = DO.enabled && !levelInfo(S.xp).last ? ' כל שלב נוסף עדיין נותן יום חופש לרצף.' : '';
    if (!skinList().length) return !tl.length ? '' : nt ? 'הכלי הבא: ' + esc(toolShort(nt.id)) + ', בשלב ' + nt.level + '.' : 'פתחת את כל הכלים.' + allOff;
    if (nt && ns && nt.level === ns.level) return 'בשלב ' + nt.level + ' נפתחים ' + esc(toolShort(nt.id)) + ' וצבע חדש.';
    if (nt && (!ns || nt.level < ns.level)) return 'הכלי הבא: ' + esc(toolShort(nt.id)) + ', בשלב ' + nt.level + '.';
    if (ns) return 'הצבע הבא: ' + esc(skinName(ns.id)) + ', בשלב ' + ns.level + '.';
    return 'פתחת את כל ' + (tl.length ? 'הכלים והצבעים.' : 'הצבעים.') + allOff;
  }

  // ----- names and words -----
  var TOOL_SHORT = { left_at_discharge: 'מחשבון השק״ם', discharge: 'מחשבון המענק', pikadon_check: 'בודק הפיקדון', time_machine: 'מכונת הזמן', fees: 'מחשבון דמי הניהול', my_plan: 'התוכנית שלי' };
  var TOOL_FEM = { time_machine: true, my_plan: true }; // "נפתחת מכונת הזמן"
  function toolShort(id) { return id === 'left_at_discharge' && !leftSoldier() ? 'מחשבון ההוצאות הקטנות' : TOOL_SHORT[id] || ''; }
  // "חזרה לתוכנית שלי": ל merges with the article, so each name has its own form
  function toolTo(id) { return { left_at_discharge: leftSoldier() ? 'למחשבון השק״ם' : 'למחשבון ההוצאות הקטנות', discharge: 'למחשבון המענק', pikadon_check: 'לבודק הפיקדון', time_machine: 'למכונת הזמן', fees: 'למחשבון דמי הניהול', my_plan: 'לתוכנית שלי' }[id] || ''; }
  function toolName(id) {
    return { left_at_discharge: leftSoldier() ? 'כמה יישאר לך בשחרור?' : 'כמה יישאר לך בצד?', discharge: 'מענק ופיקדון: כמה יהיה לך?', pikadon_check: 'מה מותר לעשות עם הפיקדון?', time_machine: 'מכונת הזמן', fees: 'כמה עולים דמי ניהול?',
      my_plan: S.status === 'civ' ? 'התוכנית שלי לכסף שבצד' : 'התוכנית שלי לכסף מהצבא' }[id] || '';
  }
  function toolTeaser(id) {
    var civ = S.status === 'civ';
    return { left_at_discharge: leftSoldier() ? 'שק״ם, משלוחים, קפה: כמה יוצא לך ביום, וכמה מזה יכול לחכות לך ביום השחרור. חצי דקה.' : 'קפה, משלוחים, שטויות: כמה יוצא לך ביום, וכמה מזה יכול להישאר לך בצד. חצי דקה.',
      discharge: 'מענק השחרור והפיקדון, לפי סוג השירות והחודשים. האפליקציה מחשבת, לא אתם.',
      pikadon_check: 'טיול? שכר דירה? שיעורי נהיגה? בוחרים, ורואים מיד אם מותר לממן את זה מהפיקדון, ומתי.',
      time_machine: civ ? 'מה 10 שנים עושות לסכום שבוחרים, ומה קורה לו כשהוא רק יושב בעו״ש.' : 'מה 10 שנים עושות למענק שלך, ומה קורה לו כשהוא רק יושב בעו״ש.',
      fees: 'חצי אחוז נשמע כמו כלום. כאן רואים כמה שקלים הוא שווה אחרי 30 שנה.',
      my_plan: civ ? 'הכסף שבצד וקרן חירום בעמוד אחד: לכל שקל תפקיד.' : 'פיקדון, מענק וקרן חירום בעמוד אחד: לכל שקל תפקיד, עוד לפני שהכסף נכנס.' }[id] || '';
  }
  function toolIcon(id) { return { left_at_discharge: ICON.piggy, discharge: ICON.coins, pikadon_check: ICON.shieldCheck, time_machine: ICON.hourglass, fees: ICON.percent, my_plan: ICON.jars }[id] || ICON.toolbox; }
  function yearsText(y) { return y === 1 ? 'שנה אחת' : y === 2 ? 'שנתיים' : y + (y > 10 ? ' שנה' : ' שנים'); }
  function pctText(x) { return ltr(String(+(+x).toFixed(2)) + '%'); }
  function money0(v) { return 'כ-' + fmt(v) + ' ₪'; } // plain text, for the notes copy
  function monthsText(n) { return n === 1 ? 'כחודש' : 'כ-' + n + ' חודשים'; }

  // the pikadon in its first 5 years: six goals (lesson 2.1, mod01/mod03), anything else after 5 years (mod02)
  var WISHES = {
    studies: { pic: 'books', short: 'לימודים', label: 'לימודים אקדמיים או פסיכומטרי', ok: true, src: 'mod03', how: 'מגישים בקשה באזור האישי באתר האגף, והתשלום עובר ישירות למוסד, לפי שובר.' },
    training: { pic: 'clipboard', short: 'הכשרה', label: 'הכשרה מקצועית', ok: true, src: 'mod01', how: 'מגישים בקשה באזור האישי באתר האגף לחיילים משוחררים ומילואים.' },
    driving: { pic: 'vertical-traffic-light', label: 'שיעורי נהיגה', ok: true, src: 'mod01', how: 'מגישים בקשה באזור האישי ומצרפים חשבוניות. הכסף נכנס לחשבון הבנק אחרי שהבקשה אושרה.' },
    business: { pic: 'briefcase', short: 'עסק', label: 'הקמת עסק', ok: true, src: 'mod01', how: 'מגישים בקשה באזור האישי ומצרפים חשבוניות. הכסף נכנס לחשבון הבנק אחרי שהבקשה אושרה.' },
    marriage: { pic: 'ring', label: 'נישואין', ok: true, src: 'mod01', how: 'מגישים בקשה באזור האישי, והכסף נכנס לחשבון הבנק אחרי שהבקשה אושרה.' },
    home: { pic: 'house-with-garden', label: 'קניית דירה', ok: true, src: 'mod01', how: 'רק קנייה: דירה, בית או קרקע לבניית בית. התשלום עובר ישירות למוכר או לקבלן.' },
    rent: { pic: 'key', label: 'שכר דירה', ok: false, src: 'mod01', how: 'בדירה מדובר רק בקנייה. שכר דירה לא נכלל.' },
    car: { pic: 'automobile', short: 'רכב', label: 'קניית רכב', ok: false, src: 'mod01', how: 'רכב פרטי לא ברשימה של שש המטרות.' },
    trip: { pic: 'luggage', label: 'טיול', ok: false, src: 'mod01', how: 'טיול לא ברשימה של שש המטרות.' },
    other: { label: 'משהו אחר', ok: false, src: 'mod01', how: 'בחמש השנים הראשונות מותרות רק שש מטרות: לימודים אקדמיים או פסיכומטרי, הכשרה מקצועית, שיעורי נהיגה, הקמת עסק, נישואין וקניית דירה.' }
  };
  function wishById(id) { return WISH_IDS.indexOf(id) >= 0 ? WISHES[id] : null; }
  function goalLabel(g) { return g === 'wait5' ? 'מחכים 5 שנים' : g === 'unsure' || !g ? 'עוד לא יודע/ת' : (WISHES[g] || {}).label || ''; }

  // ----- the tools tab -----
  function lessonsToGo(pts) {
    if (pts <= P.mission && openMissions().length) return 'משימה אחת שמחכה לך מספיקה.';
    var n = Math.max(1, Math.ceil(pts / ((TOOLS.typicalLessonPoints || 75) * streakTimes(streakIfLearnToday()))));
    return (n === 1 ? 'בערך שיעור אחד' : 'בערך ' + n + ' שיעורים') + '.';
  }
  function toolSummary(id) {
    if (id === 'left_at_discharge') {
      var lc = leftCalc(leftState());
      return lc && lc.saving ? 'בדקת: ' + ltr(fmt(lc.saving) + ' ₪') + (leftSoldier() ? ' עד השחרור' : ' ב-' + leftMonthsText(lc.months)) : '';
    }
    if (id === 'discharge') {
      var e = calcEstimate(S.calc && calcState());
      return e ? 'ההערכה שלך: ' + money(e.pikadon) + ' פיקדון + ' + money(e.grant) + ' מענק' : '';
    }
    if (id === 'pikadon_check') {
      var w = wishById(S.tools.check && S.tools.check.wish);
      return w ? 'בדקת: ' + esc(w.label) + ' · ' + (w.ok ? 'מותר' : 'לא ב-5 השנים הראשונות') : '';
    }
    if (id === 'time_machine' && S.tools.growth) { var g = growthState(); return 'בדקת: ' + money(g.amount) + ' ל-' + yearsText(g.years); }
    if (id === 'fees' && S.tools.fees) { var f = feesState(); return 'בדקת: פער של ' + pctText(f.gap) + ' ל-' + yearsText(f.years); }
    if (id === 'my_plan') {
      var c = planCalc(), st = planState();
      if (!c || !c.complete) return '';
      if (st.savedAt && Date.now() - st.savedAt > planCfg().revisit * 864e5) return '<b class="revisit">עברה חצי שנה. לבדוק את התוכנית שוב?</b>';
      return 'קרן חירום ' + money(c.toEF) + ' · פינוק ' + (c.T ? money(c.T) : 'בלי') + ' · טווח ארוך ' + money(c.L);
    }
    return '';
  }
  // 0.62 (a user call, 15.12: "בארגז כלים, זה נראה מבולגן וקשה לקרוא"; Jonathan: "אולי אפילו זה יותר מדי פיצ'רים"):
  // the tab is one grid of same-size tiles, open and locked together. A tile is an icon and a short name, and one more
  // small thing at most: "חדש", the answer once the tool was used, "שלב N" when locked, or the bar on the next one.
  // The long teaser stays in the locked sheet and in the label for screen readers.
  function toolQ(id) {
    var civ = S.status === 'civ';
    return { left_at_discharge: toolName(id), discharge: 'כמה מענק ופיקדון יהיו לך?', pikadon_check: 'על מה מותר להוציא את הפיקדון?',
      time_machine: civ ? 'מה 10 שנים עושות לסכום שבצד?' : 'מה 10 שנים עושות למענק שלך?', fees: 'כמה עולה חצי אחוז דמי ניהול?',
      my_plan: civ ? 'לכל שקל שבצד יש תפקיד' : 'לכל שקל מהצבא יש תפקיד' }[id] || '';
  }
  // the answer on an open tile, as short as it gets ('' = not used yet)
  function toolTileSub(id) {
    if (id === 'left_at_discharge') { var lc = leftCalc(leftState()); return lc && lc.saving ? leftShek(lc.saving) + (leftSoldier() ? ' בשחרור' : ' בצד') : ''; }
    if (id === 'discharge') { var e = calcEstimate(S.calc && calcState()); return e ? leftShek(e.pikadon + e.grant) + ' בשחרור' : ''; }
    if (id === 'pikadon_check') { var w = wishById(S.tools.check && S.tools.check.wish); return w ? 'בדקת: ' + esc(w.short || w.label) : ''; }
    if (id === 'my_plan') {
      var c = planCalc(), st = planState();
      if (!c || !c.complete) return '';
      return st.savedAt && Date.now() - st.savedAt > planCfg().revisit * 864e5 ? '<b class="revisit">לבדוק שוב?</b>' : 'התוכנית מוכנה';
    }
    return toolSummary(id) ? 'בדקת' : '';
  }
  function toolTile(t, next, from) {
    var sub = '', cls = 'tool-tile t-' + t.id;
    if (t.open) {
      var ans = toolTileSub(t.id);
      sub = ans ? '<span class="tt-ans">' + ICON.check + '<span>' + ans + '</span></span>' : !toolSeen(t.id) ? '<span class="chip gold">חדש</span>' : '';
    } else if (next) {
      var pts = toolPointsTo(t), r = levelInfo(S.xp), base = CFG.levels[r.i].min, goal = CFG.levels[t.level - 1].min;
      cls += ' locked tools-next';
      sub = '<span class="tt-pts">עוד ' + plural(pts, 'נקודה', 'נק׳') + '</span><span class="bar gold"><i style="width:' + fillPct(goal > base ? (S.xp - base) / (goal - base) : 0) + '%"></i></span>';
    } else {
      cls += ' locked';
      sub = '<span class="tt-lvl">' + ICON.lock + 'שלב ' + t.level + '</span>';
    }
    var label = esc(toolShort(t.id)) + '. ' + (t.open ? esc(toolQ(t.id)) : (TOOL_FEM[t.id] ? 'נעולה, נפתחת בשלב ' : 'נעול, נפתח בשלב ') + t.level + '. ' + esc(toolTeaser(t.id)));
    return '<button class="' + cls + '" data-act="tool" data-id="' + t.id + '" data-from="' + from + '" aria-label="' + label + '">' +
      '<span class="tt-ic">' + toolIcon(t.id) + (t.open ? '' : '<i class="tc-lock">' + ICON.lock + '</i>') + '</span>' +
      '<b class="tt-name">' + esc(toolShort(t.id)) + '</b>' + sub + '</button>';
  }
  function toolLadder(tl, from) {
    return '<ul class="tool-ladder">' + tl.map(function (t) {
      return '<li><button class="' + (t.open ? 'open' : 'locked') + ' t-' + t.id + '" data-act="tool" data-id="' + t.id + '" data-from="' + from + '">' + toolIcon(t.id) +
        '<span class="tl-n">שלב ' + t.level + ' · ' + esc(toolShort(t.id)) + '</span><span class="tl-s">' + (t.open ? 'פתוח' : 'עוד ' + plural(toolPointsTo(t), 'נקודה', 'נק׳')) + '</span></button></li>';
    }).join('') + '</ul>';
  }
  function renderTools() {
    var tl = toolList(), open = tl.filter(function (t) { return t.open; }), locked = tl.filter(function (t) { return !t.open; });
    var html = '<div class="page tools-page"><h1>הכלים שלך</h1><p class="sub">בוחרים כלי, והוא מחשב בשבילך.</p>';
    html += '<div class="tool-list">' + open.map(function (t) { return toolTile(t, false, 'tools'); }).join('') +
      locked.map(function (t, i) { return toolTile(t, i === 0, 'tools'); }).join('') + '</div>';
    var nsk = nextSkin(), allSk = !nsk && skinList().length > 0; // 0.12: with every tool open, the next color is what points still bring
    if (!locked.length) html += '<p class="fine center">פתחת את כל הכלים' + (allSk ? ' והצבעים' : '') + '.' +
      (nsk ? ' הצבע הבא: ' + esc(skinName(nsk.id)) + ', בשלב ' + nsk.level + '.' : DO.enabled && !levelInfo(S.xp).last ? ' כל שלב נוסף עדיין נותן יום חופש לרצף.' : '') + '</p>';
    html += '<p class="fine center">' + ICON.lock + 'הסכומים שלך נשארים בטלפון.</p>';
    if (CFG.about) html += '<p class="fine center about-link"><button class="legal-line" data-act="about" data-from="tools">' + ICON.user + esc(CFG.about.link) + '</button></p>';
    return html + '</div>';
  }
  function toolsViewed(from) {
    var tl = toolList(), nt = nextTool();
    track('tools_viewed', { from: from || 'nav', open_count: tl.filter(function (t) { return t.open; }).length, locked_count: tl.filter(function (t) { return !t.open; }).length,
      level: levelInfo(S.xp).n, status: S.status, next_tool: nt ? nt.id : null, to_next_band: nt ? pointsBand(toolPointsTo(nt)) : null });
  }
  // the badge and the cards under an open sheet follow what was just opened or changed
  function refreshUnder() {
    if (view === 'tools') { render(); return; }
    var n = root && root.querySelector('.nav');
    if (n) n.outerHTML = renderNav();
  }
  // a link from one tool (or the calculator) to another: a locked tool shows its level and opens its preview
  function toolLink(id, label, from, src, amt) {
    var t = toolInfo(id);
    if (!t) return '';
    return '<button class="link tool-link" data-act="tool" data-id="' + id + '" data-from="' + (from || 'tool_link') + '"' +
      (src ? ' data-src="' + src + '" data-amt="' + (Math.round(amt) || 0) + '"' : '') + '><span class="u">' + label + '</span>' +
      (t.open ? '' : ' <span class="chip lvl">' + ICON.lock + 'שלב ' + t.level + '</span>') + '</button>';
  }
  // door: the lesson button above already asks what the money may be used for
  function calcToolLinks(door) {
    var a = door ? '' : toolLink('pikadon_check', 'מה מותר לעשות עם הפיקדון?', 'calc'), b = toolLink('time_machine', 'מה הזמן עושה למענק? מכונת הזמן', 'calc', 'grant', 0);
    if (!a && !b) return '';
    return '<div class="tool-links">' + a + b + '</div><p class="fine">הכלי מחשב לפי מה שבחרת. ' + esc(CFG.disclaimer) + '.</p>';
  }

  // ----- opening a tool -----
  function openTool(id, from, src, amt) {
    var t = toolInfo(id);
    if (!t) return;
    if (!t.open) { toolLockedSheet(t, from); return; }
    var first = !toolSeen(id);
    if (S.tools.seen.indexOf(id) < 0) { S.tools.seen.push(id); save(); }
    var tu = toolUse(id, from); // 0.53: opened again on another day = tool_returned
    track('tool_opened', { tool_id: id, from: from || 'tools', first_open: first, level: levelInfo(S.xp).n, open_n: tu.open_n, tool_days: tu.tool_days, days_since_last: tu.days_since_last });
    // a link that carries an amount (the plan's long-term money, the time machine's amount to the fees tool)
    if ((id === 'time_machine' || id === 'fees') && (src === 'grant' || amt > 0)) {
      var key = id === 'fees' ? 'fees' : 'growth', cur = key === 'fees' ? feesState() : growthState(), a = readAmount({ src: src || 'custom', amount: amt });
      if (a) { cur.src = a.src; cur.amount = a.amount; S.tools[key] = cur; S.tools = cleanTools(S.tools); save(); }
    }
    if (first) refreshUnder();
    if (id === 'left_at_discharge') { leftFrom = from || 'tools'; leftSent = false; }
    if (id === 'discharge') { calcSheet('tools'); return; }
    toolSheet(id);
  }
  function toolSheet(id) {
    openSheet('<div class="tool" data-tool="' + id + '">' + toolBody(id) + '</div><p id="tool-live" class="sr-only" aria-live="polite"></p>', 'tall tool-sheet');
    // focus starts at the title, not on "סגירה" at the end of the sheet
    var h = document.querySelector('#sheet .tool > h3');
    if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  // what a screen reader hears after a change (the result is redrawn in place)
  function toolAnnounce(key) {
    if (key === 'check') { var x = wishById(S.tools.check && S.tools.check.wish); return x ? x.label + ': ' + (x.ok ? 'מותר, מהיום ה-14 אחרי השחרור' : 'לא בחמש השנים הראשונות') : ''; }
    if (key === 'growth') {
      var g = growthState(), rows = growthRows(g), top = rows[rows.length - 1];
      return fmt(g.amount) + ' ₪ ל-' + yearsText(g.years) + ': בעו״ש כ-' + fmt(rows[0].v) + ' ₪, ב-' + top.r + '% בשנה כ-' + fmt(top.v) + ' ₪';
    }
    if (key === 'fees') { var f = feesCalc(feesState()); return 'הפער עלה כ-' + fmt(f.cost) + ' ₪'; }
    if (key === 'left') { var lc = leftCalc(leftState()); return lc ? (leftSoldier() ? 'ביום השחרור יכולים לחכות לך ' : 'יכולים להישאר לך בצד ') + fmt(lc.saving) + ' ₪' : ''; }
    var c = planCalc();
    return c ? 'קרן חירום ' + fmt(c.toEF) + ' ₪, פינוק ' + (c.T ? fmt(c.T) + ' ₪' : 'בלי') + ', טווח ארוך ' + fmt(c.L) + ' ₪' + (c.complete ? '. לכל שקל יש תפקיד' : '') : '';
  }
  function toolLockedSheet(t, from) {
    var pts = toolPointsTo(t);
    track('tool_locked_tapped', { tool_id: t.id, level_needed: t.level, to_next_band: pointsBand(pts), from: from || 'tools' });
    var go = nextStepBtn('tool-lesson');
    openSheet('<div class="eyebrow">' + ICON.lock + 'נפתח בשלב ' + t.level + '</div><h3>' + esc(toolName(t.id)) + '</h3>' +
      '<p class="lead">' + esc(toolTeaser(t.id)) + '</p>' +
      '<p class="fine">' + (t.id === 'time_machine' ? 'ככה זה נראה, עם סכום לדוגמה:' : t.id === 'my_plan' ? 'ככה זה נראה:' : 'ככה זה נראה, עם הדוגמה מהשיעור:') + '</p>' +
      '<div class="tool-sample t-' + t.id + '">' + toolSample(t.id) + '<i class="ts-lock" aria-hidden="true">' + ICON.lock + '</i></div>' +
      '<p class="lock-note">' + ICON.coins + '<span>עוד ' + plural(pts, 'נקודה אחת', 'נקודות') + ' לשלב ' + t.level + '. ' + lessonsToGo(pts) + '</span></p>' +
      go + '<button class="btn text" data-act="close-sheet">הבנתי</button>', 'tall');
  }
  // a fixed example from the lessons behind the lock (nothing personal)
  function toolSample(id) {
    if (id === 'pikadon_check') return resTop('locked', 'שכר דירה', 'עדיין לא', 'לא בחמש השנים הראשונות');
    if (id === 'time_machine') return '<div class="tr-head">' + ltr('10,000 ₪') + ' בעוד 10 שנים, אם הכסף...</div>' + tmBars(growthRows({ amount: 10000, monthly: 0, years: 10 }), true);
    if (id === 'fees') return '<div class="tr-head">' + ltr('10,000 ₪') + ' ל-30 שנה:</div>' + feesBars(feesCalc({ amount: 10000, monthly: 0, years: 30, gap: 0.5 }), true);
    if (id === 'my_plan') return '<div class="plan-bar blank"><i></i><i></i><i></i></div>' + planLegend();
    if (id === 'left_at_discharge') return resTop('pig-face', ltr('10 ₪') + ' פחות ביום, 18 חודשים עד השחרור', ltr('3,120 ₪')); // only if config ever gives it a level above 1
    return '';
  }
  function toolBody(id) { return id === 'left_at_discharge' ? leftBody() : id === 'pikadon_check' ? checkBody() : id === 'time_machine' ? tmBody() : id === 'fees' ? feesBody() : id === 'my_plan' ? planBody() : ''; }
  // an input change redraws the tool in place (open <details> stay open) and, 2.5 seconds after the last change, records one tool_used
  function toolRefresh() {
    var el = document.querySelector('#sheet .tool');
    if (!el) return;
    var was = [].map.call(el.querySelectorAll('details'), function (d) { return d.open; });
    var a = document.activeElement, sel = a && el.contains(a) && a.getAttribute('data-k')
      ? '[data-act="tool-set"][data-id="' + a.getAttribute('data-id') + '"][data-k="' + a.getAttribute('data-k') + '"]' +
        (a.getAttribute('data-v') != null ? '[data-v="' + a.getAttribute('data-v') + '"]' : '[data-d="' + a.getAttribute('data-d') + '"]') : null;
    el.classList.add('redraw'); // bars grow on the first paint only, not on every tap
    el.innerHTML = toolBody(el.getAttribute('data-tool'));
    [].forEach.call(el.querySelectorAll('details'), function (d, i) { if (was[i]) d.open = true; });
    // keyboard and screen readers stay on the button that was just pressed (or its neighbour at a limit, or the chip
    // that is now picked when its stepper went away)
    var f = sel && el.querySelector(sel);
    if (f && f.disabled) f = f.parentNode.querySelector('button:not([disabled])');
    if (!f && sel && a.getAttribute('data-d') != null) f = el.querySelector('[data-act="tool-set"][data-id="' + a.getAttribute('data-id') + '"][data-k="' + a.getAttribute('data-k') + '"][aria-pressed="true"]');
    if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  var toolTimer = null, toolPending = null, planJustDone = false;
  function toolSet(key, fn, typing) {
    var c = key === 'check' ? { wish: S.tools.check && S.tools.check.wish } : key === 'growth' ? growthState() : key === 'fees' ? feesState() : key === 'left' ? leftRaw() : planState();
    fn(c);
    if (key === 'plan') c.savedAt = Date.now();
    S.tools[key] = c;
    S.tools = cleanTools(S.tools);
    if (key === 'plan') { var pc = planCalc(); if (pc && pc.complete && !S.tools.plan.done) { S.tools.plan.done = true; planJustDone = true; } }
    save();
    if (typing) toolPatch(typing); else { sfx.tap(); toolRefresh(); }
    if (toolFocus && !typing) {
      var fb = document.querySelector('#sheet [data-act="tool-num"][data-id="' + toolFocus[0] + '"][data-k="' + toolFocus[1] + '"]');
      toolFocus = null;
      if (fb) { try { fb.focus({ preventScroll: true }); fb.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
    }
    var live = document.getElementById('tool-live');
    if (live) live.textContent = toolAnnounce(key);
    if (planJustDone) {
      planJustDone = false;
      // the finishing moment is far below the goal chips: bring the banner and the copy button up
      var pd = document.querySelector('#sheet [data-act="plan-copy"]');
      if (pd && !typing) { try { pd.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { pd.scrollIntoView(); } }
      sfx.pair(); confetti(false);
    }
    if (view === 'tools' && !typing) render();
    if (key === 'left' && !leftSent && leftCalc(leftState())) {
      leftCompleted();
      // the first result of this open can land under the fold on a small phone: bring it up (not while a box is typed in)
      var lr = document.querySelector('#sheet .left-res');
      if (lr && !typing) { try { lr.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { lr.scrollIntoView(); } }
    }
    if (toolPending && toolPending !== key) toolUsed(toolPending);
    toolPending = key;
    clearTimeout(toolTimer);
    toolTimer = setTimeout(function () { if (toolPending) toolUsed(toolPending); }, 2500);
  }
  function toolSetField(key, c, k, v, d) {
    var A = amountCfg(), C = planCfg();
    // 0.86: "משהו אחר" in the pikadon checker is an answer of its own, not a box to type in (since 0.44 a tap on it did nothing)
    if (v === 'other' && k !== 'wish') { toolOther[key + ':' + k] = true; toolFocus = [key, k]; return; } // opens the box; the number changes once typed
    if (v != null) toolOther[key + ':' + k] = false;
    if (key === 'left') { var ls = leftState(), lc = leftCfg(); c[k] = d ? Math.min(k === 'months' ? lc.monthsMax : lc.serviceMax, Math.max(k === 'months' ? 1 : lc.serviceMin, ls[k] + d)) : +v; return; }
    if (k === 'amt') {
      if (d) { c.src = 'custom'; c.amount = stepAmount(c.amount, d); }
      else if (v === 'grant') { c.src = 'grant'; c.amount = grantEstimate(); }
      else if (v === 'custom') { c.src = 'custom'; c.amount = clampAmount(Math.round(c.amount / A.step) * A.step); }
      else { c.src = 'preset'; c.amount = +v; }
    } else if (k === 'wish' || k === 'goal') c[k] = v;
    else if (k === 'g') {
      var I = planIn();
      if (I.soldier && I.est) c.g = Math.min(I.est.grant, Math.max(0, Math.min(I.est.grant, c.g != null ? c.g : I.est.grant) + d * 500)); // post: what is left of the grant
      else c.g = d ? stepAmount(c.g || A.min, d) : clampAmount(+v);
    } else if (k === 'expenses') c.expenses = Math.min(C.ex.max, Math.max(C.ex.min, d ? (c.expenses || C.ex.presets[0]) + d * C.ex.step : +v));
    else if (k === 'treat') c.treat = Math.max(0, d ? (c.treat || 0) + d * C.treat.step : +v);
    else c[k] = +v; // years, monthly, gap, buffer, transfer: clamped to the config lists when read
  }
  // 0.44: a typed sum. While typing, everything around the box is redrawn and the box itself is left alone (the keyboard
  // stays up and the cursor stays put); when the box loses focus, its number is written back rounded and with commas.
  function toolTyped(el, final) {
    var key = el.getAttribute('data-id'), k = el.getAttribute('data-k');
    if (['growth', 'fees', 'plan', 'left'].indexOf(key) < 0) return;
    var raw = String(el.value || '').replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 7), v = raw === '' ? null : +raw;
    // when the box loses focus the number was already counted while typing: only its look changes. Nothing is redrawn,
    // so a tap on a chip that took the focus away still lands on that chip.
    if (!final) toolSet(key, function (c) {
      var C = planCfg(), I;
      if (key === 'left') { if (k === 'goal') c.goal = v == null ? null : Math.min(1e6, v); return; }
      if (k === 'amt') { c.src = 'custom'; c.amount = clampAmount(v || 0); }
      else if (k === 'monthly') c.monthly = clampMonthly(v || 0);
      else if (k === 'years') c.years = v == null ? null : Math.min(50, Math.max(1, v));
      else if (k === 'g') { I = planIn(); c.g = v == null ? null : I.soldier && I.est ? Math.min(I.est.grant, v) : clampAmount(v); }
      else if (k === 'expenses') c.expenses = v == null ? null : Math.min(C.ex.max, Math.max(C.ex.min, v));
      else if (k === 'treat') c.treat = Math.min(1e6, v || 0);
      else if (k === 'transfer') c.transfer = v == null ? C.transferDefault : Math.max(100, clampMonthly(v));
    }, el);
    if (final) {
      var box = document.querySelector('#sheet [data-act="tool-num"][data-id="' + key + '"][data-k="' + k + '"]');
      var st = key === 'growth' ? growthState() : key === 'fees' ? feesState() : key === 'left' ? leftState() : planState();
      var now = k === 'amt' ? st.amount : k === 'g' ? planIn().G : k === 'transfer' ? planCalc() && planCalc().M : st[k];
      if (box) box.value = now ? fmt(now) : '';
    }
  }
  // redraws the open tool around one element that keeps its place (a box being typed in): siblings are swapped for their
  // new versions, and the path down to the kept element is walked. A different shape on that path redraws it all.
  function morphKeep(a, b, keep) {
    if (a.childNodes.length !== b.childNodes.length) return false;
    for (var i = b.childNodes.length - 1; i >= 0; i--) {
      var x = a.childNodes[i], y = b.childNodes[i];
      if (x === keep) continue;
      if (x.nodeType === 1 && x.contains(keep)) {
        if (y.nodeType !== 1 || x.tagName !== y.tagName || !morphKeep(x, y, keep)) return false;
        continue;
      }
      morphNode(a, x, y);
    }
    return true;
  }
  // 0.86: only what changed is swapped (a sum, a line), so the pictures of a result do not blink under a moving slider
  function morphNode(a, x, y) {
    if (x.nodeType === 1 && x.tagName === 'DETAILS' && x.open && y.nodeType === 1) y.open = true;
    if (x.isEqualNode(y)) return;
    if (x.nodeType === 1 && y.nodeType === 1 && !/^(INPUT|SELECT|TEXTAREA|svg)$/.test(x.tagName) && x.childNodes.length === y.childNodes.length && x.cloneNode(false).isEqualNode(y.cloneNode(false))) {
      for (var i = y.childNodes.length - 1; i >= 0; i--) morphNode(x, x.childNodes[i], y.childNodes[i]);
      return;
    }
    a.replaceChild(y, x);
  }
  function toolPatch(keep) {
    var el = document.querySelector('#sheet .tool');
    if (!el || !el.contains(keep)) { toolRefresh(); return; }
    var tmp = document.createElement('div');
    tmp.innerHTML = toolBody(el.getAttribute('data-tool'));
    if (morphKeep(el, tmp, keep)) return;
    // the shape changed: a full redraw, and the cursor goes back to the end of the same box
    var k = keep.getAttribute('data-k'), id = keep.getAttribute('data-id'), val = keep.value;
    toolRefresh();
    var nb = document.querySelector('#sheet [data-act="tool-num"][data-id="' + id + '"][data-k="' + k + '"]');
    if (nb) { nb.value = val; try { nb.focus({ preventScroll: true }); nb.setSelectionRange(val.length, val.length); } catch (e) { /* ignore */ } }
  }
  function toolUsed(key) {
    toolPending = null;
    var est = calcEnabled() ? calcEstimate(S.calc && calcState()) : null;
    if (key === 'check') {
      var w = S.tools.check && S.tools.check.wish, x = wishById(w);
      if (x) track('tool_used', { tool_id: 'pikadon_check', wish: w, verdict: x.ok ? 'allowed' : 'after5', has_calc: !!est });
    } else if (key === 'growth') {
      var g = growthState();
      track('tool_used', { tool_id: 'time_machine', amount_source: g.src, amount_band: toolBand(g.amount), years: g.years, monthly_set: g.monthly > 0 });
    } else if (key === 'fees') {
      var f = feesState();
      track('tool_used', { tool_id: 'fees', amount_source: f.src, amount_band: toolBand(f.amount), years: f.years, gap: f.gap, monthly_set: f.monthly > 0 });
    } else if (key === 'left') {
      var lp = leftProps();
      if (lp) track('tool_used', lp);
    } else if (key === 'plan') {
      var c = planCalc(), st = planState(), I = planIn(), ls = c && c.G ? Math.round(c.L / c.G * 100) : 0;
      track('tool_used', { tool_id: 'my_plan', source: I.soldier ? 'calc' : 'custom',
        expenses_band: st.expenses == null ? null : st.expenses < 2500 ? '<2.5k' : st.expenses < 3500 ? '2.5-3.5k' : st.expenses < 5000 ? '3.5-5k' : '5k+',
        buffer: st.buffer, treat_band: !st.treat ? 'none' : st.treat < 1000 ? '<1k' : st.treat < 2000 ? '1-2k' : '2k+',
        ef: c ? (c.short ? 'short' : 'covered') : null,
        months_band: c ? (c.months === 0 ? '0' : c.months <= 6 ? '1-6' : c.months <= 12 ? '7-12' : c.months <= 24 ? '13-24' : '25+') : null,
        long_share_band: c ? (c.L === 0 ? '0' : ls <= 33 ? '1-33' : ls <= 66 ? '34-66' : '67-100') : null,
        pikadon_goal: I.soldier ? st.goal : null, complete: !!(c && c.complete) });
    }
  }
  // the one-time sheet for people who had points before 0.10 (one popup per open, never with the days-off intro)
  function toolsIntroDue() { return toolsTab() && S.onboarded && !!S.status && !S.tools.introSeen; }
  function toolsIntro() {
    S.tools.introSeen = true; save();
    var tl = toolList(), open = tl.filter(function (t) { return t.open; });
    track('tools_intro_seen', { open_count: open.length });
    toolsUnlocked(open.filter(function (t) { return t.level > 1; }), 'migration');
    var lead = 'כל כמה שלבים נפתח כלי שמחשב בשבילך. ' + (open.length
      ? 'לפי הנקודות שכבר צברת, ' + (open.length === 1 ? 'פתוח לך כלי אחד.' : 'פתוחים לך ' + open.length + ' כלים.')
      : esc(toolShort(tl[0].id)) + ' ' + (TOOL_FEM[tl[0].id] ? 'נפתחת' : 'נפתח') + ' לך בשלב ' + tl[0].level + '.');
    askOpenedAt = Date.now(); // a tap meant for home as it slides up does not close it
    openSheet('<div class="eyebrow">חדש ב' + esc(CFG.appName) + '</div><h3>עכשיו הנקודות פותחות כלים</h3><p class="lead">' + lead + '</p>' + toolLadder(tl, 'intro') +
      '<button class="btn" data-act="tools-go" data-from="intro">לראות את הכלים</button><button class="btn text" data-act="close-sheet">אחר כך</button>', 'tall tools-intro');
  }
  // the done screen: what the next level brings, or the mission that gets there
  function doneNextLine(r, s, l, nt) {
    var m = MISSIONS_ON && s.mode === 'lesson' && l && l.mission && !missionState(l.id).done && r.toNext <= P.mission ? l.mission : null;
    var ns = m ? skinsAtLevel(r.n + 1)[0] : null;
    if (m) return 'המשימה של השיעור, ' + (m.minutes > 2 ? m.minutes + ' דקות' : 'דקה או שתיים') + ', ' + (nt ? 'פותחת לך את ' + esc(toolShort(nt.id)) + (ns ? ' וצבע חדש' : '')
      : ns ? 'פותחת לך צבע חדש' : nextLevelDayOff() ? 'מביאה לך יום חופש לרצף' : 'מעלה אותך לשלב ' + (r.n + 1)) + '.';
    return nextLevelLine(r) + '.';
  }
  function firstExplainer() {
    var t2 = toolList().filter(function (t) { return t.level > 1; })[0], fem = t2 && TOOL_FEM[t2.id], s2 = skinList().filter(function (x) { return x.level > 1; })[0];
    var offNote = DO.enabled ? ' וכל שלב חדש נותן גם יום חופש לרצף: יום בלי שיעור שהרצף לא נשבר בו' + minStreakNote() + '.' : '';
    // 0.12: tools and colors (they open together at level 2), or colors alone
    if (s2 && (!t2 || t2.level === s2.level)) {
      return '<p class="fine first-explainer">' + (t2 ? ICON.toolbox : SKIN_ICON[s2.id]) + '<span>' + (!t2
        ? (s2.open ? 'הנקודות פותחות צבעים: צבע חדש כבר נפתח לך, והוא מחכה לך בפרופיל.' : 'הנקודות פותחות צבעים: בשלב ' + s2.level + ' נפתח צבע חדש לאפליקציה.')
        : t2.open
          ? 'הנקודות פותחות כלים וצבעים: ' + esc(toolShort(t2.id)) + ' כבר ' + (fem ? 'נפתחה' : 'נפתח') + ' לך בלשונית "כלים", וצבע חדש מחכה לך בפרופיל.'
          : 'הנקודות פותחות כלים וצבעים: בשלב ' + t2.level + ' נפתחים ' + esc(toolShort(t2.id)) + ' וצבע חדש לאפליקציה.') + offNote + '</span></p>';
    }
    if (t2) {
      return '<p class="fine first-explainer">' + ICON.toolbox + '<span>' + (t2.open
        ? 'הנקודות פותחות כלים, ו' + esc(toolShort(t2.id)) + ' כבר ' + (fem ? 'נפתחה' : 'נפתח') + ' לך בלשונית "כלים".'
        : 'הנקודות פותחות כלים: בשלב ' + t2.level + ' ' + (fem ? 'נפתחת ' : 'נפתח ') + esc(toolShort(t2.id)) + '.') +
        (DO.enabled ? ' וכל שלב חדש נותן גם יום חופש לרצף: יום בלי שיעור שהרצף לא נשבר בו' + minStreakNote() + '.' : '') + '</span></p>';
    }
    return DO.enabled ? '<p class="fine first-explainer">' + ICON.dayoff + '<span>הנקודות מעלות שלב, וכל שלב חדש נותן יום חופש לרצף: יום בלי שיעור שהרצף לא נשבר בו' + minStreakNote() + '.</span></p>' : '';
  }

  // ----- shared inputs: amounts, chips, steppers -----
  function amountCfg() { return { presets: TG.presets || [0, 10000, 20000, 50000], step: TG.step || 1000, min: TG.min != null ? TG.min : 0, max: TG.max || 1000000 }; }
  function clampAmount(v) { var A = amountCfg(); return Math.min(A.max, Math.max(A.min, Math.round(+v || 0))); }
  // 0.44: a monthly sum (deposit, or a transfer to the emergency fund) is any whole amount up to monthlyMax
  function monthlyMax() { return TG.monthlyMax || 50000; }
  function clampMonthly(v) { return Math.min(monthlyMax(), Math.max(0, Math.round(+v || 0))); }
  // the "סכום אחר" stepper moves faster as the amount grows (1,000 up to 20,000, then 5,000, then 10,000 from 100,000)
  function stepAmount(v, d) {
    var A = amountCfg(), x = d > 0 ? v : v - 1, s = x < 20000 ? A.step : x < 100000 ? Math.max(A.step, 5000) : Math.max(A.step, 10000);
    return clampAmount(d > 0 ? Math.ceil((v + 1) / s) * s : Math.floor((v - 1) / s) * s); // to the next round amount
  }
  function grantEstimate() {
    if (S.status === 'civ' || !calcEnabled()) return 0;
    var e = calcEstimate(S.calc && calcState());
    return e ? e.grant : 0;
  }
  function readAmount(raw) {
    if (!isRec(raw)) return null;
    var g = grantEstimate(), A = amountCfg();
    if (raw.src === 'grant' && g) return { src: 'grant', amount: g };
    if (raw.src === 'preset' && A.presets.indexOf(raw.amount) >= 0) return { src: 'preset', amount: raw.amount };
    if (raw.src === 'custom' && raw.amount >= 0) return { src: 'custom', amount: clampAmount(raw.amount) };
    return null;
  }
  function defaultAmount() {
    var g = grantEstimate(), A = amountCfg();
    return g ? { src: 'grant', amount: g } : { src: 'preset', amount: A.presets.indexOf(10000) >= 0 ? 10000 : A.presets[0] || 10000 };
  }
  // 0.44: any whole number of years from 1 to 50 (the round ones are chips, the rest go in the "אחר" box)
  function clampYears(v, def) { v = Math.round(+v); return v >= 1 && v <= 50 ? v : def; }
  function pickIn(list, v, def) { return (list || []).indexOf(v) >= 0 ? v : def; }
  function chipBtn(attrs, pressed, label) { return '<button class="chip-btn" ' + attrs + ' aria-pressed="' + !!pressed + '">' + label + '</button>'; }
  function setAttrs(key, k, v) { return 'data-act="tool-set" data-id="' + key + '" data-k="' + k + '" data-v="' + v + '"'; }
  var KEY_TOOL = { check: 'pikadon_check', growth: 'time_machine', fees: 'fees', plan: 'my_plan', left: 'left_at_discharge' };
  // 0.44 (Jonathan, 28.11: "אין בו שום הגיון מבחינת בחירה של הסכומים", "למה הכי הרבה שאפשר להפקיד זה 300₪??"): every
  // amount is a box to type any sum in, with a few round sums as shortcuts. A typed sum updates the result as it is typed.
  function moneyField(key, k, val, label, ph, unit) {
    return '<label class="money-field' + (unit ? ' unit-words' : '') + '"><span class="mf-l">' + label + '</span><span class="mf-box"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" dir="ltr"' +
      ' data-act="tool-num" data-id="' + key + '" data-k="' + k + '" value="' + (val ? fmt(val) : '') + '" placeholder="' + (ph || '') + '" aria-label="' + label + (unit ? ', ב' + unit : ', בשקלים') + '"><i>' + (unit || '₪') + '</i></span></label>';
  }
  // 0.44 (Jonathan, 28.11: "תעשה כפתור של אחר, ואז טקסט בוקס, שלא יופיע לכולם"): round choices first, and a last chip
  // "אחר" that opens a box for an exact number. The box shows only after "אחר", or when the number already is not one of
  // the round choices. Which boxes are open is kept for the open sheet only.
  var toolOther = {}, toolFocus = null;
  function otherOn(key, k, custom) { var f = toolOther[key + ':' + k]; return f != null ? f : !!custom; }
  function otherChip(key, k, on) { return chipBtn(setAttrs(key, k, 'other'), on, 'אחר'); }
  function yearsPicker(key, st, list, label) {
    var on = otherOn(key, 'years', list.indexOf(st.years) < 0);
    return '<div class="calc-field"><span class="eyebrow">' + label + '</span><div class="chips">' +
      list.map(function (y) { return chipBtn(setAttrs(key, 'years', y), !on && st.years === y, yearsText(y)); }).join('') + otherChip(key, 'years', on) + '</div>' +
      (on ? moneyField(key, 'years', list.indexOf(st.years) < 0 ? st.years : null, 'כמה שנים בדיוק', 'למשל 15', 'שנים') : '') + '</div>';
  }
  function amountPicker(key, st) {
    var A = amountCfg(), g = grantEstimate(), on = otherOn(key, 'amt', st.src === 'custom');
    var chips = (g ? chipBtn(setAttrs(key, 'amt', 'grant'), !on && st.src === 'grant', 'המענק שלך<small>' + money(g) + '</small>') : '') +
      // the grant stands in for the round sum nearest to it, so the chips stay on one row
      A.presets.filter(function (p) { return !(g && p && Math.abs(p - g) < 8000); }).map(function (p) {
        return chipBtn(setAttrs(key, 'amt', p), !on && st.src !== 'grant' && st.amount === p, p ? ltr(fmt(p) + ' ₪') : 'מאפס');
      }).join('') + otherChip(key, 'amt', on);
    return '<div class="calc-field"><span class="eyebrow">כמה יש בצד היום</span><div class="chips">' + chips + '</div>' +
      (on ? moneyField(key, 'amt', st.src === 'custom' ? st.amount : null, 'כמה בדיוק', 'למשל 15,000') : '') +
      (!g && S.status !== 'civ' && calcEnabled() ? '<button class="link" data-act="tool-calc" data-id="' + KEY_TOOL[key] + '">לחשב קודם את המענק</button>' : '') + '</div>';
  }
  function monthlyPicker(key, st) {
    var list = TG.monthly || [0], on = otherOn(key, 'monthly', list.indexOf(st.monthly) < 0);
    var chips = list.map(function (m) { return chipBtn(setAttrs(key, 'monthly', m), !on && st.monthly === m, m ? ltr(fmt(m) + ' ₪') : 'בלי'); }).join('') + otherChip(key, 'monthly', on);
    var sol = S.status === 'sadir' || S.status === 'pre' || !S.status;
    return '<div class="calc-field"><span class="eyebrow">ועוד כל חודש</span><div class="chips">' + chips + '</div>' +
      (on ? moneyField(key, 'monthly', list.indexOf(st.monthly) < 0 ? st.monthly : null, 'כמה בדיוק בחודש', 'למשל 800') : '') +
      '<p class="fine">' + (sol ? 'משכורת של חייל סדיר היא בערך ' + ltr('2,000 ₪') + ' בחודש, ושל לוחם בערך ' + ltr('2,900 ₪') + '. גם חלק קטן ממנה, כל חודש, מצטבר.'
        : 'למשל סכום קבוע מהמשכורת, שעובר לבד ביום שהיא נכנסת.') + '</p></div>';
  }
  function lessonLink(id, label) { return BY_ID[id] && shown(BY_ID[id]) ? '<button class="link tool-link" data-act="preview" data-id="' + id + '"><span class="u">' + label + '</span></button>' : ''; }
  // quiet: the screen already has its own filled button, so closing is words only (as in the grant calculator)
  function toolFoot(text, quiet) { return '<p class="fine tool-foot">' + text + ' ' + esc(CFG.disclaimer) + '.</p><button class="btn' + (quiet ? ' text' : '') + '" data-act="close-sheet">סגירה</button>'; }

  // ----- how much is left at discharge (0.49, open to everyone) -----
  // The analysis of 2.12 (section 13), reshaped by Jonathan on 3.12: "תעשה פשוט שהמשתמש יכתוב... תאריך גיוס. כי את זה באמת
  // כולם יודעים", "זה לא כפול 30... תעשה את זה כפול 4. ראשון, שני, שלישי, רביעי", "אף אחד לא יודע כמה אחוזים הוא יכול
  // להוריד", "לא אוהב את הקוביות האלה". So: the enlistment month and year (the discharge follows from the service length,
  // 32 or 24 months like the grant calculator's caps), a slider for what goes out a day, and a slider in ₪ for what comes
  // off it. The sum = ₪ off a day x 4 days a week x the weeks left. No return and no interest. The numbers stay on the
  // phone (S.tools.left) and only ranges are measured. A civilian or a discharged soldier picks months ahead instead.
  var TL = TOOLS.left || {};
  function leftCfg() {
    return { service: TL.service || [32, 24], serviceMin: TL.serviceMin || 12, serviceMax: TL.serviceMax || 60, daysPerWeek: TL.daysPerWeek || 4, daysPerWeekCiv: TL.daysPerWeekCiv || 7,
      dailyMin: TL.dailyMin || 5, dailyMax: TL.dailyMax || 100, dailyStep: TL.dailyStep || 5, dailyDefault: TL.dailyDefault || 20, cutShare: TL.cutShare || 0.4,
      monthsMax: TL.monthsMax || 60, monthsDefault: TL.monthsDefault || 12 };
  }
  var LEFT_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  function leftSoldier() { return S.status !== 'civ' && S.status !== 'post'; }
  function leftYears() {
    var y = new Date().getFullYear(), out = [], i;
    if (S.status === 'pre') for (i = 0; i <= 2; i++) out.push(y + i); else for (i = 0; i <= 5; i++) out.push(y - i);
    return out;
  }
  // what is stored: only what the person set (a default that was never touched stays null, so it can follow other numbers)
  // the answer to the personal step of lesson 1, when it fits the slider (it stays on the phone, like every sum here)
  function leftPaAmount() { var C = leftCfg(), a = S.pa && Math.round(+S.pa.amount); return a >= C.dailyMin && a <= Math.max(C.dailyMax, a) && a > 0 ? a : null; }
  function leftRaw() { var r = S.tools.left || {}; return { ed: r.ed, em: r.em, ey: r.ey, service: r.service, months: r.months, daily: r.daily, cut: r.cut, goal: r.goal, done: r.done === true }; }
  function leftState() {
    var r = S.tools.left || {}, C = leftCfg(), whole = function (v, min, max) { if (v == null || v === '') return null; v = Math.round(+v); return v >= min && v <= max ? v : null; };
    // the service length starts from the grant calculator's months when the person already set them there
    var calcM = S.calc && S.calc.at ? calcState().months : null;
    // 0.51: the daily sum starts from the answer at the end of lesson 1 (S.pa.amount) until the person moves it here
    var own = whole(r.daily, 1, 1e4), pa = own == null ? leftPaAmount() : null;
    var daily = own || pa || C.dailyDefault, cut = whole(r.cut, 0, 1e4);
    return { ed: whole(r.ed, 1, 31), em: whole(r.em, 1, 12), ey: whole(r.ey, 2000, 2100), service: whole(r.service, C.serviceMin, C.serviceMax) || (C.service.indexOf(calcM) >= 0 ? calcM : C.service[0]),
      months: whole(r.months, 1, C.monthsMax) || C.monthsDefault, daily: daily, dailySet: own != null, dailyFrom: own != null ? 'tool' : pa ? 'step' : 'default',
      // until the person moves it, what comes off follows the daily sum (cutShare of it, at least 1 ₪)
      cut: cut != null ? Math.min(cut, daily) : Math.max(1, Math.round(daily * C.cutShare)), cutSet: cut != null, goal: whole(r.goal, 1, 1e6), done: r.done === true };
  }
  // the months from now (or from a future enlistment) to the discharge; { months, dm, dy } or null before the date is in, { over: true } after the service ended
  function leftSpan(st) {
    if (!leftSoldier()) return { months: st.months };
    if (!st.em || !st.ey) return null;
    var now = new Date(), n = now.getFullYear() * 12 + now.getMonth(), e = st.ey * 12 + st.em - 1, d = e + st.service, left = d - Math.max(n, e);
    if (left <= 0) return { over: true };
    var out = { months: left, dm: d % 12, dy: Math.floor(d / 12) };
    // 0.58 (Jonathan: "יום מדויק"): with the day of the enlistment, the discharge day and the days left to it
    if (st.ed) {
      var dd = Math.min(st.ed, new Date(out.dy, out.dm + 1, 0).getDate()), dis = new Date(out.dy, out.dm, dd), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var days = Math.round((dis - today) / 864e5);
      if (days <= 0) return { over: true };
      out.dd = dd; out.days = days;
    }
    return out;
  }
  function leftCalc(st) {
    var sp = leftSpan(st), C = leftCfg();
    if (!sp || sp.over) return null;
    var perWeek = leftSoldier() ? C.daysPerWeek : C.daysPerWeekCiv, weeks = Math.round(sp.months * 52 / 12), days = weeks * perWeek;
    return { months: sp.months, dm: sp.dm, dy: sp.dy, dd: sp.dd, daysLeft: sp.days, weeks: weeks, perWeek: perWeek, days: days, all: days * st.daily, saving: days * st.cut, out: days * (st.daily - st.cut), stays: st.daily - st.cut,
      perMonth: Math.round(st.cut * perWeek * 52 / 12 / 10) * 10 };
  }
  function leftDaysText(d) { return d === 1 ? 'יום אחד' : d === 2 ? 'יומיים' : fmt(d) + ' ימים'; }
  function leftMonthsText(m) { return m === 1 ? 'חודש אחד' : m === 2 ? 'חודשיים' : m + ' חודשים'; }
  function leftShek(v) { return ltr(fmt(v) + ' ₪'); }
  function leftPct(v, min, max) { return max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))).toFixed(3) : '0'; }
  // a slider: the number above it follows the thumb, and the thumb is never redrawn while it is dragged (see toolPatch)
  function leftRange(k, val, min, max, step, label) {
    return '<input type="range" class="left-range" dir="rtl" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-act="tool-range" data-id="left" data-k="' + k + '"' +
      ' aria-label="' + label + '" aria-valuetext="' + val + ' שקלים ביום" style="--p:' + leftPct(val, min, max) + '">';
  }
  function leftSelect(k, val, first, opts) {
    return '<label class="left-sel"><select required data-act="tool-sel" data-id="left" data-k="' + k + '" aria-label="' + first + '"><option value=""' + (val ? '' : ' selected') + ' disabled>' + first + '</option>' +
      opts.map(function (o) { return '<option value="' + o[0] + '"' + (val === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' + ICON.chevron + '</label>';
  }
  function leftStepper(k, val, min, max, unit) {
    return '<div class="stepper small"><button data-act="tool-set" data-id="left" data-k="' + k + '" data-d="-1" aria-label="פחות"' + (val <= min ? ' disabled' : '') + '>&minus;</button>' +
      '<b>' + val + '</b><button data-act="tool-set" data-id="left" data-k="' + k + '" data-d="1" aria-label="עוד"' + (val >= max ? ' disabled' : '') + '>+</button><span>' + unit + '</span></div>';
  }
  // when: the enlistment month and year plus the service length (soldiers), or months ahead (everyone else)
  function leftWhen(st) {
    var C = leftCfg();
    if (!leftSoldier()) return '<div class="calc-field"><span class="eyebrow">לכמה חודשים קדימה</span>' + leftStepper('months', st.months, 1, C.monthsMax, 'חודשים') + '</div>';
    var years = leftYears(), sp = leftSpan(st), other = otherOn('left', 'service', C.service.indexOf(st.service) < 0);
    if (st.ey && years.indexOf(st.ey) < 0) years.push(st.ey);
    var seg = C.service.map(function (m, i) {
      return '<button data-act="tool-set" data-id="left" data-k="service" data-v="' + m + '" aria-pressed="' + (!other && st.service === m) + '">' + (i ? 'חיילת' : 'חייל') + '<small>' + m + ' חודשים</small></button>';
    }).join('') + '<button data-act="tool-set" data-id="left" data-k="service" data-v="other" aria-pressed="' + other + '">אחר<small>שירות באורך אחר</small></button>';
    return '<div class="calc-field"><span class="eyebrow">' + (S.status === 'pre' ? 'מתי הגיוס שלך' : 'מתי התגייסת') + '</span><div class="left-date">' +
        leftSelect('ed', st.ed, 'יום', Array.apply(null, Array(31)).map(function (z, i) { return [i + 1, String(i + 1)]; })) + leftSelect('em', st.em, 'חודש', LEFT_MONTHS.map(function (n, i) { return [i + 1, n]; })) + leftSelect('ey', st.ey, 'שנה', years.map(function (y) { return [y, String(y)]; })) + '</div>' +
      '<div class="seg">' + seg + '</div>' + (other ? leftStepper('service', st.service, C.serviceMin, C.serviceMax, 'חודשי שירות') : '') +
      (sp && sp.over ? '<p class="left-out warn">לפי התאריך הזה השירות כבר נגמר. בודקים שוב את החודש, השנה ואורך השירות.</p>'
        : sp ? '<p class="left-out">' + ICON.check + '<span>השחרור שלך: <b>' + (sp.dd ? sp.dd + ' ב' : '') + LEFT_MONTHS[sp.dm] + ' ' + sp.dy + '</b>, בעוד ' + (sp.days ? leftDaysText(sp.days) : leftMonthsText(sp.months)) + '.</span></p>' : '') + '</div>';
  }
  // the lesson the result leads to: the one in progress, else the stand-alone lesson from the config, else the next on the path
  function leftLesson() {
    var ip = S.inProgress && BY_ID[S.inProgress.lessonId], l = BY_ID[TL.lesson];
    if (ip && shown(ip)) return ip;
    // 0.58: someone who came from a friend's card and has no lesson yet starts where everyone starts
    if (!doneCount() && currentLesson()) return currentLesson();
    return shown(l) && !isDone(l.id) ? l : currentLesson();
  }
  function leftGoal(st, c) {
    if (!st.goal) return '';
    var need = Math.ceil(st.goal / c.days), pct = Math.min(100, Math.round(c.saving / st.goal * 100)), g = leftShek(st.goal);
    if (c.saving >= st.goal) return '<div class="left-goal ok" role="status"><b>' + ICON.check + 'היעד מכוסה</b><span class="bar"><i style="width:100%"></i></span>' +
      '<span>ל-' + g + ' מספיק להוריד ' + leftShek(need) + ' ביום' + (c.saving > st.goal ? ', ואצלך נשארים עוד ' + leftShek(c.saving - st.goal) + ' מעליו' : '') + '.</span></div>';
    var gap = st.goal - c.saving, rest = Math.ceil((st.goal - c.all) / c.months / 10) * 10;
    return '<div class="left-goal" role="status"><b>חסרים עוד ' + leftShek(gap) + ' ליעד</b><span class="bar"><i style="width:' + pct + '%"></i></span>' +
      '<span>' + (need <= st.daily ? 'כדי להגיע ל-' + g + ' צריך להוריד ' + leftShek(need) + ' ביום, במקום ' + leftShek(st.cut) + '.'
        : 'היעד גדול מכל מה שיוצא לך על זה ב-' + leftMonthsText(c.months) + ' (' + leftShek(c.all) + '). ' + (rest <= 500 ? 'את השאר אפשר להשלים בסכום קבוע מהמשכורת: ' + leftShek(rest) + ' בחודש.'
          : 'אפשר להתחיל מיעד קטן יותר, ולהמשיך אליו אחרי ' + (leftSoldier() ? 'השחרור' : 'זה') + '.')) + '</span></div>';
  }
  function leftBody() {
    var st = leftState(), c = leftCalc(st), C = leftCfg(), sol = leftSoldier(), l = leftLesson();
    // the same children in the same order whatever the numbers are: a slider being dragged keeps its place (morphKeep)
    var result = !c ? resEmpty(sol ? 'בוחרים חודש ושנה של הגיוס, והתוצאה תופיע כאן.' : 'בוחרים חודשים, והתוצאה תופיע כאן.')
      : '<div class="calc-result left-res" role="status">' +
        resTop('pig-face', sol ? 'ביום השחרור יכולים לחכות לך' : 'בעוד ' + leftMonthsText(c.months) + ' יכולים להישאר לך', leftShek(c.saving),
          leftShek(st.cut) + ' ביום × ' + c.perWeek + ' ימים בשבוע × ' + c.weeks + ' שבועות') +
        '<div class="left-slide"><div class="left-q"><span>אם מורידים ביום</span><b>' + leftShek(st.cut) + '</b></div>' +
          leftRange('cut', st.cut, 0, st.daily, 1, 'כמה שקלים מורידים ביום') +
          '<p class="fine">' + (st.cut <= 0 ? 'מזיזים, ורואים מה כל שקל ביום שווה ביום השחרור.' : c.stays > 0 ? 'מזיזים ורואים. עדיין נשארים לך ' + leftShek(c.stays) + ' ביום.' : 'זה לוותר על הכול. אפשר גם פחות.') + '</p></div>' +
        '<div class="cr-rows">' + resRow('shopping-cart', 'עדיין יוצא', leftShek(c.out), sol ? 'על שק״ם, משלוחים וקפה' : 'על קפה, משלוחים ושטויות') +
          resRow('money-with-wings', 'בלי לשנות כלום', leftShek(c.all), sol ? 'זה מה שיוצא עד השחרור' : 'זה מה שיוצא ב-' + leftMonthsText(c.months)) + '</div></div>';
    var next = !c || !l ? '' : '<div class="left-next">' + (l.id === TL.lesson
        ? '<p><b>' + (c.perMonth ? leftShek(c.perMonth) + ' בחודש יכולים גם לגדול.' : 'גם סכום קטן בחודש יכול לגדול.') + '</b> איך זה עובד, ומה הסיכון? שיעור של ' + lessonMinutes(l) + ' דקות.</p>'
        : '<p><b>' + (S.inProgress && S.inProgress.lessonId === l.id ? 'השיעור שהתחלת מחכה לך' : !doneCount() ? 'השיעור הראשון שלך, 3 דקות' : 'השיעור הבא שלך') + ':</b> ' + esc(l.title) + '</p>') +
      '<button class="btn" data-act="tool-next-lesson" data-id="' + esc(l.id) + '" data-tool="left_at_discharge">' + ICON.play + (l.id === TL.lesson ? 'לשיעור: ' + esc(l.title.split(':')[0]) : 'לשיעור') + '</button></div>';
    return '<h3>' + esc(toolName('left_at_discharge')) + '</h3>' +
      (leftFrom === 'share_link' ? '<p class="left-friend">' + ICON.user + '<span>חבר שלח לך את זה. כמה זה יוצא אצלך? חצי דקה.</span></p>' : '') +
      (leftFrom === 'value_first' ? '<p class="left-friend">' + ICON.clock + '<span>לפני השיעור הראשון: חצי דקה, ומספר שהוא רק שלך.</span></p>' +
        (c ? '' : '<p class="vf-skip"><button class="link" data-act="close-sheet">לא בשבילי, לדלג לשיעור</button></p>') : '') +
      '<p class="lead">' + (sol ? 'שק״ם, משלוחים, קפה. רואים כמה מזה יכול לחכות לך ביום השחרור.' : 'קפה, משלוחים, שטויות. רואים כמה מזה יכול להישאר לך בצד.') + '</p>' +
      leftWhen(st) +
      '<div class="calc-field left-slide"><div class="left-q"><span class="eyebrow">' + (sol ? 'כמה יוצא לך ביום בשק״ם, בערך' : 'כמה יוצא לך ביום, בערך') + '</span><b>' + leftShek(st.daily) + '</b></div>' +
        leftRange('daily', st.daily, C.dailyMin, Math.max(C.dailyMax, st.daily), C.dailyStep, 'כמה שקלים יוצאים ביום') +
        '<p class="fine">' + (st.dailyFrom === 'step' ? 'זה המספר שענית בסוף השיעור. אפשר להזיז. ' : '') + (sol ? 'ביום רגיל בבסיס: שק״ם, משלוחים, קפה, סיגריות. מחשבים ' + C.daysPerWeek + ' ימים בשבוע, כי לא קונים כל יום, ולא תמיד נשארים בסופ״ש.' : 'הכול ביחד: קפה, משלוחים, סיגריות. ממוצע ליום.') + '</p></div>' +
      result + leftShareBox(st, c) +
      (c ? '<div class="calc-field">' + moneyField('left', 'goal', st.goal, 'יש לך יעד? לא חובה', 'למשל 5,000') + '</div>' + leftGoal(st, c) : '') +
      next +
      toolHow('איך חישבנו?', '<p class="fine">החישוב סופר רק כסף שלא יצא מהכיס: בלי ריבית ובלי רווחים. ' + (sol ? 'כדי שהוא באמת יחכה לך, מעבירים אותו הצידה ביום שהמשכורת נכנסת.' : 'כדי שהוא באמת יישאר, מעבירים אותו הצידה ביום שהמשכורת נכנסת.') + '</p>') +
      '<div class="tool-links">' + toolLink('discharge', 'וכמה מענק ופיקדון יחכו לך? לחשב', 'tool_link') + (BY_ID['1.1'] && (!l || l.id !== '1.1') && isUnlocked(BY_ID['1.1']) ? lessonLink('1.1', 'לאן המשכורת נעלמת? לשיעור על תקציב') : '') + '</div>' +
      toolFoot('הכלי מחשב לפי מה שבחרת. הסכומים שלך נשארים בטלפון.', !!next);
  }
  // a slider moved: the number is saved and everything around the thumb is redrawn; the thumb itself stays under the finger
  function leftRanged(el, final) {
    var k = el.getAttribute('data-k'), v = Math.round(+el.value);
    if (el.getAttribute('data-id') !== 'left' || (k !== 'daily' && k !== 'cut') || !isFinite(v)) return;
    el.style.setProperty('--p', leftPct(v, +el.min, +el.max));
    el.setAttribute('aria-valuetext', v + ' שקלים ביום');
    if (final) { if (view === 'tools') render(); return; }
    var box = el.closest('.tool');
    if (box) box.classList.add('redraw'); // nothing grows or pops again on every step of the thumb
    toolSet('left', function (c) { c[k] = v; if (k === 'daily' && c.cut != null && c.cut > v) c.cut = v; }, el);
  }
  // 0.51 (Jonathan picked "מסוף שיעור 1", 3.12): the done screen right after the personal step of lesson 1 leads to the
  // calculator, which already holds the daily sum from that step. It opens as a sheet over the done screen, so the
  // screen's own buttons (and the reminder ask behind them) are still the way out.
  function leftDoneCard(s) {
    var t = toolInfo('left_at_discharge'), a = leftPaAmount();
    if (!t || !t.open || !a || !paOn() || !s || s.mode !== 'lesson' || !s.firstTime || !S.pa || S.pa.id !== PA.id || S.pa.day !== dayKey()) return '';
    var st = leftState(), same = st.daily === a, sol = leftSoldier(), c = st.done ? leftCalc(st) : null;
    return '<button class="card tight left-entry" data-act="tool" data-id="left_at_discharge" data-from="lesson1_step"><span class="rc-ic">' + ICON.piggy + '</span><span class="fdg-txt">' +
      // after the calculator was used, the card carries its answer
      (c && c.saving ? '<b>' + (sol ? 'ביום השחרור יכולים לחכות לך ' : 'בצד יכולים להישאר לך ') + leftShek(c.saving) + '</b><span>לפתוח שוב את המחשבון</span>'
        : '<b>' + (same ? leftShek(a) + ' ביום. ' : '') + (sol ? 'כמה מזה יישאר לך בשחרור?' : 'כמה מזה יישאר לך בצד?') + '</b>' +
          '<span>' + (same ? 'המספר שלך כבר במחשבון.' + (sol && !(st.em && st.ey) ? ' נשאר רק תאריך הגיוס.' : '') : 'חצי דקה ב' + esc(toolShort('left_at_discharge')) + '.') + '</span>') +
      '</span>' + ICON.chevron + '</button>';
  }
  // the card follows the calculator once its sheet closes (the done screen itself is not drawn again)
  function leftDoneRefresh() {
    var e = view === 'done' && session && root.querySelector('.left-entry'), h = e ? leftDoneCard(session) : '';
    if (e && h) e.outerHTML = h;
  }
  // what the measurement gets: ranges and choices, never a sum or a date
  function leftProps() {
    var st = leftState(), c = leftCalc(st), sh = c && st.daily ? st.cut / st.daily : 0;
    if (!c) return null;
    return { tool_id: 'left_at_discharge', months_band: c.months < 6 ? '<6' : c.months < 12 ? '6-11' : c.months < 18 ? '12-17' : c.months < 24 ? '18-23' : '24+',
      // the step promises "המספר נשאר בטלפון שלך": while the daily sum is still that answer, not even its range is sent
      daily_band: st.dailyFrom === 'step' ? null : st.daily < 20 ? '<20' : st.daily < 30 ? '20-29' : st.daily < 50 ? '30-49' : '50+', daily_set: st.dailySet, daily_from: st.dailyFrom, cut_set: st.cutSet,
      cut_share_band: sh <= 0 ? '0' : sh < 0.25 ? '<25' : sh < 0.5 ? '25-49' : sh < 0.75 ? '50-74' : '75+',
      saving_band: st.dailyFrom === 'step' ? null : toolBand(c.saving), day_set: !!st.ed, goal_set: !!st.goal, goal_reached: st.goal ? c.saving >= st.goal : null, status: S.status };
  }
  // once per open of the sheet, the first time a result is on the screen
  var leftFrom = null, leftSent = false;
  function leftCompleted() {
    var p = leftProps();
    if (!p || leftSent) return;
    leftSent = true;
    p.from = leftFrom; p.first_time = !(S.tools.left && S.tools.left.done); p.lessons_done = doneCount();
    if (S.tools.left && !S.tools.left.done) { S.tools.left.done = true; save(); }
    p.$set = { left_tool_done: true };
    // 0.53: how far the discharge is, as a range on the person (never the date), so return can be read by stage of service
    if (leftSoldier()) p.$set.months_to_discharge_band = p.months_band;
    track('tool_completed', p);
    valueMoment('discharge_calculator', { from: leftFrom });
  }

  // ----- 0.58: the result as a card to send to a friend ("ולך?") -----
  // Jonathan, 10.12 (Lean Startup, the viral engine): a cheap test of whether the calculator's number makes people send
  // it on. His review of the first card: the line "עד השחרור יוצאים לי על השק״ם 8,000 ₪" is the good part ("מגניב,
  // אפשר להשתמש בזה כבדיחה"); the saving box and a card without sums go ("אף בן אדם לא ישתף את זה"); the call to
  // action is "דריבית ב-App Store"; soldiers share what is fun, like how long is left to discharge. So the card is the
  // months left + what goes out + "ולך?". It goes out only when the person taps the button. The link goes through
  // dribit.app (source=share_left, and their friend code): iPhones go on to the App Store, the landing still counts the
  // visit (landing_view source share_left), everyone else opens the app with ref lp_share_left. Measured:
  // share_clicked / share_completed / share_failed / share_cancelled with from 'left_tool' and ranges only.
  function leftShareOn() { return TL.share !== false && INVITE.enabled !== false; }
  function leftShareRef(ref) { return /^(lp_)?share_left$/.test(String(ref || '')); }
  function leftShareUrl() {
    var r = socOn() && S.social.ref ? '&r=' + S.social.ref : '';
    return (TL.shareUrl || 'https://dribit.app/') + '?source=share_left' + r;
  }
  function leftShareBox(st, c) {
    if (!leftShareOn() || !c || !c.all) return '';
    // a tile that looks like the card it sends (Jonathan: "לשלוח לחבר: ולך?" read broken, and the place was not the best)
    return '<button class="card tight left-share" data-act="left-share"><span class="ls-mini" aria-hidden="true"><b>' + fmt(c.all) + ' ₪</b><i>ולך?</i></span>' +
      '<span class="ls-txt"><b>כמה זה אצל החבר׳ה?</b><span>שולחים להם כרטיס עם ' + (leftSoldier() ? (c.daysLeft ? 'הימים שנשארו לך לשחרור' : 'הזמן שנשאר לך לשחרור') + ' ו' : '') + 'כמה יוצא לך</span></span>' +
      '<span class="ls-go">' + ICON.share + '</span></button>';
  }
  function leftShareLines(st, c) {
    var sol = leftSoldier(), when = sol ? 'עד השחרור' : 'ב-' + leftMonthsText(c.months), what = sol ? 'על שק״ם ומשלוחים' : 'על קפה ומשלוחים';
    var span = c.daysLeft ? leftDaysText(c.daysLeft) : leftMonthsText(c.months);
    return { left: sol ? 'עוד ' + span + ' לשחרור' : '', head: when + ' יוצאים לי', what: what, all: fmt(c.all) + ' ₪',
      text: (sol ? 'עוד ' + span + ' לשחרור, ו' : '') + when + ' יוצאים לי ' + what + ' ' + fmt(c.all) + ' ₪ 😅\nולך? ' + CFG.appName + ' ב-App Store:' };
  }
  // a 4:5 picture (fits a WhatsApp chat and a status), drawn at once: the share must start inside the tap
  function leftShareImage(L) {
    if (typeof File !== 'function') return null;
    try {
      var W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var x = cv.getContext('2d');
      if (!x) return null;
      var f = 'Assistant, system-ui, sans-serif', mid = W / 2;
      var t = function (s, y, size, weight, color, dir) { x.direction = dir || 'rtl'; x.textAlign = 'center'; x.fillStyle = color; x.font = weight + ' ' + size + 'px ' + f; x.fillText(s, mid, y); };
      var pill = function (s, y, size, bg, color) {
        x.font = '800 ' + size + 'px ' + f; x.direction = 'rtl';
        var w = x.measureText(s).width + size * 1.6, h = size * 1.9;
        x.fillStyle = bg; roundBox(x, mid - w / 2, y - h / 2, w, h, h / 2); x.fill();
        t(s, y + size * 0.36, size, 800, color);
      };
      x.fillStyle = '#0E6E58'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#F2F6F1'; roundBox(x, 56, 56, W - 112, H - 112, 56); x.fill();
      x.direction = 'rtl'; x.textAlign = 'right'; x.fillStyle = '#0E6E58'; x.font = '800 64px ' + f; x.fillText(CFG.appName, W - 120, 170);
      if (L.left) pill(L.left, 310, 46, '#F2B630', '#2A1E00');
      t(L.head, 470, 66, 800, '#12302A');
      t(L.what, 545, 48, 600, '#4E655E');
      t(L.all, 760, 200, 800, '#B3261E', 'ltr');
      t('ולך?', 950, 150, 800, '#0E6E58');
      pill(CFG.appName + ' ב-App Store', 1090, 54, '#0E6E58', '#FFFFFF');
      t('dribit.app', 1200, 36, 700, '#4E655E', 'ltr');
      t(CFG.disclaimer, 1252, 28, 400, '#7A8E87');
      var data = cv.toDataURL('image/png').split(',')[1];
      if (!data) return null;
      var raw = atob(data), u8 = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      return new File([u8], 'dribit-shekem.png', { type: 'image/png' });
    } catch (e) { return null; }
  }
  function leftShare() {
    var st = leftState(), c = leftCalc(st);
    if (!c || !leftShareOn() || (sharing && Date.now() - sharingAt < 4000)) return;
    if (socOn() && !S.social.ref) socQuiet(true); // no code yet: this share goes without it, the next one has it
    var L = leftShareLines(st, c), url = leftShareUrl(), file = null, data = { title: CFG.appName, text: L.text, url: url };
    try {
      if (navigator.share && navigator.canShare) {
        file = leftShareImage(L);
        // with a picture, the link travels inside the text (some apps drop the url field when files are attached)
        if (file && navigator.canShare({ files: [file] })) data = { title: CFG.appName, text: L.text + '\n' + url, files: [file] }; else file = null;
      }
    } catch (e) { file = null; }
    var method = navigator.share ? 'native' : 'wa_link', lp = leftProps() || {};
    var props = { from: 'left_tool', method: method, with_image: !!file, tool_from: leftFrom, months_band: lp.months_band, all_band: lp.saving_band == null ? null : toolBand(c.all),
      cut_set: lp.cut_set, lessons_done: doneCount(), with_code: socOn() && !!S.social.ref, status: S.status };
    track('share_clicked', props);
    if (method === 'native' && sharing) {
      sharing = false;
      track('share_failed', { from: 'left_tool', error: 'stuck', with_image: !!file });
      waInvite(L.text, url); grantInviteOff('wa_link');
      return;
    }
    if (method === 'native') {
      var p;
      sharing = true; sharingAt = Date.now();
      try { p = navigator.share(data); } catch (e) { p = Promise.reject(e); }
      p.then(function () {
        sharing = false;
        track('share_completed', props);
        grantInviteOff('native');
        flush();
      }, function (e) {
        sharing = false;
        if (e && (e.name === 'AbortError' || e.name === 'InvalidStateError')) { track('share_cancelled', { from: 'left_tool' }); return; }
        track('share_failed', { from: 'left_tool', error: String((e && e.name) || e).slice(0, 60), with_image: !!file });
        waInvite(L.text, url); grantInviteOff('wa_link');
      });
      return;
    }
    waInvite(L.text, url); grantInviteOff('wa_link');
  }

  // ----- 0.86: one look for every tool (Jonathan, 30.12: "תעשה את כל הכלים בסטייל של מחשבון המענק שיתאימו לצבעים של כל הסקינים") -----
  // The grant calculator's result (0.85): a picture, one big number in the app's own color on the plain page, and under it
  // quiet lines, each with a picture and a sum. No tinted box, no box inside a box. The small print waits behind one line.
  function resTop(pic, label, big, note) {
    var n = String(big).replace(/<[^>]*>/g, '').length;
    return '<div class="cr-top"><img class="cr-ic" src="' + picSrc(pic) + '" alt=""><span>' + label + '</span>' +
      '<b class="cr-sum' + (n > 13 ? ' xlong' : n > 10 ? ' long' : '') + '">' + big + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</div>';
  }
  // extra: what sits under the line across its whole width (chips, a box to type in)
  function resRow(pic, label, sum, note, extra) {
    return '<div class="cr-row' + (extra ? ' has-x' : '') + '"><img src="' + picSrc(pic) + '" alt=""><span><b>' + label + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</span>' +
      (sum ? '<strong>' + sum + '</strong>' : '') + (extra ? '<div class="cr-x">' + extra + '</div>' : '') + '</div>';
  }
  function resEmpty(t) { return '<div class="calc-result empty"><p>' + t + '</p></div>'; }
  function toolHow(title, html) { return '<details class="calc-more calc-how"><summary>' + title + '</summary>' + html + '</details>'; }

  // ----- the pikadon checker (level 2) -----
  function checkBody() {
    var w = S.tools.check && S.tools.check.wish, x = wishById(w), est = calcEnabled() ? calcEstimate(S.calc && calcState()) : null;
    // the nine common ones are pictures, like the examples in the grant calculator, and the tenth is a line under them
    var tiles = WISH_IDS.filter(function (id) { return WISHES[id].pic; }).map(function (id) {
      return '<button class="wish" ' + setAttrs('check', 'wish', id) + ' aria-pressed="' + (w === id) + '"><img src="' + picSrc(WISHES[id].pic) + '" alt=""><b>' + esc(WISHES[id].short || WISHES[id].label) + '</b></button>';
    }).join('');
    var other = '<div class="chips">' + chipBtn(setAttrs('check', 'wish', 'other'), w === 'other', esc(WISHES.other.label)) + '</div>';
    var verdict = !x ? resEmpty('בוחרים משהו, והתשובה תופיע כאן.')
      : '<div class="calc-result pk-res in" role="status">' + resTop(x.ok ? 'check-mark-button' : 'locked', esc(x.label), x.ok ? 'מותר' : 'עדיין לא', x.ok ? 'מהיום ה-14 אחרי השחרור' : 'לא בחמש השנים הראשונות') +
        '<p class="res-say">' + esc(x.how) + '</p>' +
        '<div class="cr-rows">' + (x.ok
          ? (est ? resRow('money-bag', 'בפיקדון שלך', sumHtml(est.pikadon), 'לפי מחשבון המענק') : '')
          : resRow('calendar', 'אחרי 5 שנים', '', 'מה שלא נוצל עובר לבד לחשבון הבנק שרשום באזור האישי באתר משרד הביטחון, ומותר לכל מטרה. רק לוודא שפרטי הבנק שם מעודכנים.') +
            resRow('money-bag', 'המענק שלך', est ? sumHtml(est.grant) : '', 'מותר לכל מטרה מהיום הראשון')) + '</div>' +
        (x.ok ? (!est && calcEnabled() ? '<button class="link" data-act="tool-calc" data-id="pikadon_check">כמה יש לך בפיקדון? לחשב</button>' : '')
          : toolLink('my_plan', 'איך מחלקים את המענק? התוכנית שלי')) +
        srcLink({ src: x.src, id: 'pikadon_check' }, 'tool', '') + '</div>';
    return '<h3>מה מותר לעשות עם הפיקדון?</h3><p class="lead">בוחרים מה רוצים לממן, ורואים מיד אם מותר, ומתי.</p>' +
      '<div class="wishes">' + tiles + '</div>' + other + verdict +
      toolFoot('את הזכאות המדויקת בודקים באזור האישי באתר האגף.');
  }

  // ----- the time machine (level 3; civ level 2) -----
  // r is the real yearly rate: the monthly rate is its 12th root, so 12 months give exactly r (not r / 12,
  // which would add up to more). Deposits at the end of each month. The lessons use the same convention.
  function fv(A, m, r, y) {
    if (!(r > 0)) return A + 12 * y * m;
    var g = Math.pow(1 + r, y), rm = Math.pow(1 + r, 1 / 12) - 1;
    return A * g + m * (g - 1) / rm;
  }
  function roundShow(v) { return v < 100000 ? Math.round(v / 100) * 100 : Math.round(v / 1000) * 1000; }
  // what the 0% total would buy then, in today's prices, if prices rise by infl each year
  function realValue(A, m, y, infl) { return (A + 12 * y * m) / Math.pow(1 + infl, y); }
  function growthState() {
    var raw = S.tools.growth, a = readAmount(raw) || defaultAmount();
    return { src: a.src, amount: a.amount, years: clampYears(raw && raw.years, TG.defaultYears || 10), monthly: clampMonthly(raw && raw.monthly) };
  }
  function growthRows(st) {
    var dep = roundShow(st.amount + 12 * st.years * st.monthly);
    return (TG.rates || [0, 4, 7, 10]).map(function (r) { return { r: r, v: r > 0 ? roundShow(fv(st.amount, st.monthly, r / 100, st.years)) : dep, dep: dep }; });
  }
  function rateLabel(r) { return r > 0 ? 'גדל ב-' + ltr(r + '%') + ' בשנה' : 'רק יושב בעו״ש'; }
  // RTL bars that grow from the right: what was put in, and what time added
  function tmBars(rows, still, notes, max) {
    var top = max || rows[rows.length - 1].v || 1;
    return '<div class="tm-rows' + (still ? ' still' : '') + '">' + rows.map(function (x, i) {
      return '<div class="tm-row' + (x.r > 0 ? '' : ' zero') + '"><span>' + rateLabel(x.r) + '</span><b>' + money(x.v) + '</b>' +
        '<span class="tm-bar"><span class="fill" style="width:' + (x.v / top * 100).toFixed(1) + '%;animation-delay:' + i * 90 + 'ms">' +
        '<i class="dep" style="width:' + (x.v ? Math.min(100, x.dep / x.v * 100) : 100).toFixed(1) + '%"></i><i class="gain"></i></span></span>' +
        (notes && notes[i] ? '<small>' + notes[i] + '</small>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function emptyGrow(st) { return !st.amount && !st.monthly; }
  var EMPTY_GROW = resEmpty('בוחרים סכום להתחלה או הפקדה חודשית, והתוצאה תופיע כאן.');
  function tmBody() {
    var st = growthState(), rows = growthRows(st), top = rows[rows.length - 1], zero = rows[0], dep = zero.dep, gain = top.v - dep;
    var infl = TG.inflation || 3, real = roundShow(realValue(st.amount, st.monthly, st.years, infl / 100));
    var note0 = (st.monthly ? 'בעו״ש יש רק מה שהפקדת, בלי צמיחה. אם המחירים עולים ' + ltr(infl + '%') + ' בשנה, זה יקנה אז' : 'המספר לא זז, אבל אם המחירים עולים ' + ltr(infl + '%') + ' בשנה, הוא יקנה אז') +
      ' בערך מה ש-' + ltr(fmt(real) + ' ₪') + ' קונים היום.';
    // the highest example is the big number, and the bars under it show the others from high to low, down to the money that only sits
    var rest = rows.slice(0, -1).reverse(), notes = rest.map(function (x) { return x.r === 0 ? note0 : ''; });
    // 0.30: the example rates come from config.tools.growth.rates (4, 7 and 10 since Jonathan's "תן ממוצע של 10% בשנה", 13.11)
    var pos = rows.filter(function (x) { return x.r > 0; }).map(function (x) { return x.r; }), hi = pos[pos.length - 1], lo = pos[0];
    var rateList = pos.map(function (r) { return ltr(r + '%'); });
    var listAnd = rateList.length > 1 ? rateList.slice(0, -1).join(', ') + ' ו-' + rateList[rateList.length - 1] : rateList[0];
    var lines = '<p>ב-' + ltr(hi + '%') + ' בשנה סכום מוכפל בערך כל ' + Math.round(72 / hi) + ' שנים' + (lo !== hi ? ', וב-' + ltr(lo + '%') + ' בערך כל ' + Math.round(72 / lo) : '') + '.</p>' +
      (st.years >= 20 ? '<p>כל עשור מוסיף יותר מהעשור שלפניו: רווח שנשאר בפנים מרוויח בעצמו.</p>' : '') +
      (gain > dep ? '<p>ב-' + ltr(top.r + '%') + ', רוב הסכום הגיע מהריבית דריבית, לא מהכיס.</p>' : '');
    return '<h3>מכונת הזמן</h3><p class="lead">בוחרים סכום ומספר שנים, ורואים מה הזמן עושה לו.</p>' +
      amountPicker('growth', st) +
      yearsPicker('growth', st, TG.years || [10, 20, 30, 40], 'כמה שנים') +
      monthlyPicker('growth', st) +
      (emptyGrow(st) ? EMPTY_GROW : '<div class="calc-result">' +
        resTop('hourglass-not-done', 'בעוד ' + yearsText(st.years) + ' זה יכול להיות', sumHtml(top.v), 'לפי ' + ltr(top.r + '%') + ' בשנה, לפני מס ועמלות. ממוצע של העבר, לא הבטחה') +
        '<div class="cr-rows">' + resRow('coin', 'מהכיס שלך', sumHtml(dep), st.amount && st.monthly ? sumHtml(st.amount) + ' ועוד ' + sumHtml(st.monthly) + ' בחודש' : '') +
          resRow('seedling', 'הוסיפה הריבית דריבית', sumHtml(gain)) + '</div>' +
        '<h4 class="res-h">ואם הכסף גדל פחות?</h4>' + tmBars(rest, false, notes, top.v) +
        '<div class="tm-legend"><span><i class="dep"></i>מהכיס</span><span><i class="gain"></i>ריבית דריבית</span></div></div>') +
      toolHow('איך חישבנו?', lines.replace(/<p>/g, '<p class="fine">') +
        '<p class="fine">' + listAnd + ' הם אחוזים לדוגמה מהשיעורים, לא תחזית ולא הבטחה. בשוק ההון התשואה לא קבועה, ויש שנים של ירידות. רק במחשבון הכסף גדל באותו אחוז בכל שנה.</p>' +
        '<p class="fine">לפי הסדר מהשיעורים: קודם קרן חירום, ורק אחר כך כסף לטווח ארוך.</p>' +
        (S.status !== 'civ' ? '<p class="fine">את הפיקדון לא מחשבים כאן: בחמש השנים הראשונות הוא נעול לשש מטרות. המענק מותר לכל מטרה מהיום הראשון.</p>' : '')) +
      '<div class="tool-links">' + lessonLink('3.1', 'איך זה עובד? לשיעור על ריבית דריבית') + toolLink('fees', 'וכמה מזה הולך לדמי ניהול?', 'tool_link', st.src, st.amount) + '</div>' +
      toolFoot('הכלי מחשב לפי מה שבחרת, והוא לא אומר איפה להחזיק את הכסף.');
  }

  // ----- what management fees cost (level 4) -----
  function feesState() {
    var raw = S.tools.fees, a = readAmount(raw) || readAmount(S.tools.growth) || defaultAmount();
    return { src: a.src, amount: a.amount, years: clampYears(raw && raw.years, TF.defaultYears || 30), gap: pickIn(TF.gaps, raw && raw.gap, TF.defaultGap || 0.5),
      monthly: clampMonthly(raw && raw.monthly) };
  }
  // both totals are rounded first, so the gap on screen always adds up
  function feesCalc(st) {
    var gross = TF.gross || 10, A = roundShow(fv(st.amount, st.monthly, gross / 100, st.years)), B = roundShow(fv(st.amount, st.monthly, (gross - st.gap) / 100, st.years));
    return { gross: gross, net: +(gross - st.gap).toFixed(2), A: A, B: B, cost: A - B, share: A ? Math.round((A - B) / A * 100) : 0 };
  }
  function feesBars(f, still) {
    var row = function (label, v, cls, i) {
      return '<div class="tm-row"><span>' + label + '</span><b>' + money(v) + '</b><span class="tm-bar"><span class="fill solid ' + cls + '" style="width:' + (f.A ? v / f.A * 100 : 0).toFixed(1) + '%;animation-delay:' + i * 120 + 'ms"></span></span></div>';
    };
    return '<div class="tm-rows' + (still ? ' still' : '') + '">' + row('המסלול הזול', f.A, 'cheap', 0) + row('המסלול היקר', f.B, 'dear', 1) + '</div>';
  }
  function feesBody() {
    var st = feesState(), f = feesCalc(st), l33 = BY_ID['3.3'];
    var gaps = (TF.gaps || []).map(function (g) { return chipBtn(setAttrs('fees', 'gap', g), st.gap === g, pctText(g)); }).join('');
    return '<h3>כמה עולים דמי ניהול?</h3><p class="lead">הם יורדים מהחיסכון בשקט: אחוז ממה שנצבר, בכל שנה.</p>' +
      amountPicker('fees', st) +
      yearsPicker('fees', st, TF.years || [10, 20, 30, 40], 'לכמה שנים') +
      '<div class="calc-field"><span class="eyebrow">הפער בדמי הניהול</span><div class="chips">' + gaps + '</div></div>' +
      monthlyPicker('fees', st) +
      (emptyGrow(st) ? EMPTY_GROW : '<div class="calc-result">' +
        resTop('scissors', 'הפער עולה לך', sumHtml(f.cost), 'בערך ' + ltr(f.share + '%') + ' ממה שהיה נצבר במסלול הזול, אחרי ' + yearsText(st.years)) +
        '<div class="cr-rows">' + resRow('coin', 'המסלול הזול', sumHtml(f.A), 'גדל ב-' + pctText(f.gross) + ' בשנה אחרי דמי ניהול') +
          resRow('money-with-wings', 'המסלול היקר', sumHtml(f.B), 'גדל ב-' + pctText(f.net) + ' בשנה אחרי דמי ניהול') + '</div>' +
        '<p class="res-say">אותן השקעות בדיוק, רק מחיר אחר. ' + pctText(f.gross) + ' בשנה הם ממוצע של העבר, לא הבטחה.</p></div>') +
      (l33 && l33.remember ? '<p class="res-h">' + esc(l33.remember) + '</p>' : '') +
      toolHow('איך חישבנו, ואיפה משווים?',
        '<p class="fine">החוק קובע רק תקרה, ומתחתיה אפשר להתמקח. משווים מסלולים דומים באתרים של רשות שוק ההון: גמל נט ופנסיה נט. מה שנגבה בפועל מופיע בדוח השנתי.</p>' +
        (st.gap === 1 && (f.gross === 10 || f.gross === 6) ? '<p class="fine">פער של ' + ltr('1%') + ' בשנה, כשהתשואה ' + ltr(f.gross + '%') + ', הוא ' + (f.gross === 10 ? 'עשירית' : 'שישית') + ' מהרווח השנתי.</p>' : '') +
        '<p class="fine">דמי הניהול נגבים בכל שנה, גם בשנים של ירידות. כאן חישבנו רק דמי ניהול מהצבירה. בחלק מהמוצרים, כמו קרן פנסיה, נגבים גם דמי ניהול מכל הפקדה.</p>' +
        srcLink({ src: 'kz07', id: 'fees' }, 'tool', '')) +
      '<div class="tool-links">' + lessonLink('3.3', 'לשיעור על דמי ניהול') + toolLink('time_machine', 'מה הזמן עושה לסכום הזה?', 'tool_link', st.src, st.amount) + '</div>' +
      toolFoot('הכלי לא משווה בין גופים ולא ממליץ על אף אחד.');
  }

  // ----- my plan for the army money (level 6) -----
  function planCfg() {
    var E = TP.expenses || {}, T = TP.treat || {};
    return { ex: { presets: E.presets || [1500, 2500, 4000], step: E.step || 250, min: E.min || 500, max: E.max || 30000 },
      buffer: TP.buffer || [3, 6], treat: { presets: T.presets || [1000, 3000, 5000], step: T.step || 500 },
      transfer: TP.transfer || [500, 1000, 2000], transferDefault: TP.transferDefault || 500, revisit: TP.revisitDays || 180 };
  }
  // what the plan splits: the calculator's grant (and the locked pikadon) for soldiers, an amount picked here otherwise
  function planIn() {
    var p = S.tools.plan || {};
    if (S.status !== 'civ' && calcEnabled()) {
      var est = calcEstimate(S.calc && calcState());
      if (!est) return { soldier: true, est: null, G: null, P: 0 };
      var G = S.status === 'post' && p.g != null ? Math.min(est.grant, Math.max(0, Math.round(p.g))) : est.grant;
      return { soldier: true, est: est, G: G, P: est.pikadon };
    }
    return { soldier: false, est: null, G: p.g > 0 ? clampAmount(p.g) : null, P: 0 };
  }
  function planState() {
    var C = planCfg(), p = S.tools.plan || {};
    return { g: p.g != null ? p.g : null,
      // 0.44: a middle sum is picked from the start, so the plan shows right away (the person changes it)
      expenses: p.expenses > 0 ? Math.min(C.ex.max, Math.max(C.ex.min, Math.round(p.expenses))) : C.ex.presets[Math.min(1, C.ex.presets.length - 1)] || 2500,
      buffer: pickIn(C.buffer, p.buffer, C.buffer[0]), treat: p.treat > 0 ? Math.round(p.treat) : 0,
      goal: GOAL_IDS.indexOf(p.goal) >= 0 ? p.goal : null, transfer: p.transfer >= 100 ? clampMonthly(p.transfer) : C.transferDefault,
      savedAt: num0(p.savedAt), done: p.done === true };
  }
  // E = X·B; the treat is capped at G; what is left fills the emergency fund first, the rest is long term. The pikadon never
  // goes into the emergency fund (it is locked).
  function planCalc() {
    var I = planIn(), st = planState();
    if (I.G == null || st.expenses == null) return null;
    var G = I.G, X = st.expenses, B = st.buffer, E = X * B, T = Math.min(st.treat, G), free = G - T, toEF = Math.min(free, E);
    var short = E - toEF;
    return { G: G, P: I.P, X: X, B: B, E: E, T: T, toEF: toEF, L: free - toEF, short: short, M: st.transfer, months: short > 0 ? Math.ceil(short / st.transfer) : 0,
      goal: st.goal, soldier: I.soldier, complete: !I.soldier || !!st.goal };
  }
  function planLegend() { return '<div class="tm-legend plan-legend"><span><i class="ef"></i>קרן חירום</span><span><i class="tr"></i>פינוק</span><span><i class="lg"></i>טווח ארוך</span></div>'; }
  function planGoalLines(goal) {
    var w = WISHES[goal];
    if (goal === 'wait5') return 'מחכים 5 שנים: מה שלא נוצל עובר אז לבד לחשבון הבנק שרשום באזור האישי באתר משרד הביטחון. עוברים בנק? מעדכנים שם.';
    return (w && w.ok ? esc(w.how) + ' ' : '') + 'הוא נעול לשש מטרות בחמש השנים הראשונות, ולכן הוא לא קרן חירום.';
  }
  function planResult(c, glint) {
    var w = function (v) { return 'flex:' + v + ' 1 0'; }; // shares of the amount; the gaps between them always fit
    var carry = c.L >= 1000;
    var tl = planCfg().transfer, tOn = otherOn('plan', 'transfer', tl.indexOf(c.M) < 0);
    var transfers = tl.map(function (m) { return chipBtn(setAttrs('plan', 'transfer', m), !tOn && c.M === m, ltr(fmt(m) + ' ₪')); }).join('') + otherChip('plan', 'transfer', tOn);
    var dot = function (k) { return '<i class="pl-dot ' + k + '"></i>'; };
    var post = c.soldier && S.status === 'post';
    return '<div class="calc-result plan-result">' +
      resTop('clipboard', c.soldier ? (post ? 'מה שנשאר מהמענק, מחולק' : 'המענק שלך, מחולק') : 'הכסף שבצד, מחולק', sumHtml(c.G), c.soldier && !post ? 'הערכה, לפי מחשבון המענק' : '') +
      '<div class="plan-bar" role="img" aria-label="קרן חירום ' + fmt(c.toEF) + ' ₪, פינוק ' + fmt(c.T) + ' ₪, טווח ארוך ' + fmt(c.L) + ' ₪">' +
        (c.toEF ? '<i class="ef" style="' + w(c.toEF) + '"></i>' : '') + (c.T ? '<i class="tr" style="' + w(c.T) + '"></i>' : '') +
        (c.L ? '<i class="lg" style="' + w(c.L) + '"></i>' : '') + '</div>' +
      '<div class="cr-rows">' +
        resRow('umbrella', dot('ef') + 'קרן חירום', sumHtml(c.toEF), c.short === 0 ? 'היעד: ' + c.B + ' חודשים של ' + sumHtml(c.X) + '. מכוסה.' : 'היעד: ' + sumHtml(c.E) + '. חסרים עוד ' + sumHtml(c.short) + '.',
          c.short === 0 ? '' : '<span class="eyebrow">ואם מעבירים כל חודש</span><div class="chips">' + transfers + '</div>' +
            (tOn ? moneyField('plan', 'transfer', tl.indexOf(c.M) < 0 ? c.M : null, 'כמה בדיוק בחודש', 'למשל 700') : '') +
            '<p class="fine">מגיעים ליעד בעוד ' + monthsText(c.months) + '.</p>') +
        resRow('party-popper', dot('tr') + 'פינוק', c.T ? sumHtml(c.T) : 'בלי') +
        resRow('seedling', dot('lg') + 'מטרה גדולה או טווח ארוך', sumHtml(c.L), c.L ? 'לימודים, טיול, או כסף שלא צריך בשנים הקרובות' : 'הפעם הכול הולך לקרן החירום ולפינוק. גם זו תוכנית.') +
        (c.soldier ? resRow('locked', 'הפיקדון', sumHtml(c.P), c.goal && c.goal !== 'unsure' ? esc(goalLabel(c.goal)) : 'נעול לשש מטרות. עוד לא החלטת, ויש זמן.') : '') + '</div>' +
      (c.complete ? '<p class="plan-done' + (glint ? ' glint' : '') + '">' + ICON.check + '<b>לכל שקל יש תפקיד</b></p>' +
        '<button class="btn" data-act="plan-copy">להעתיק לפתקים</button>' : '') +
      '<div class="tool-links">' + (c.L ? toolLink('time_machine', 'מה הזמן יכול לעשות לכסף לטווח ארוך?', 'tool_link', carry ? 'custom' : '', c.L) + toolLink('fees', 'וכמה מזה הולך לדמי ניהול?', 'tool_link', carry ? 'custom' : '', c.L) : '') +
        (c.soldier && (!c.goal || c.goal === 'unsure') ? toolLink('pikadon_check', 'על מה מותר להוציא את הפיקדון? לבדוק') : '') + '</div>' +
      toolHow('איפה מחזיקים כל חלק?', '<p class="fine"><b>קרן חירום:</b> נזילה, בסיכון נמוך מאוד ונפרדת מהעו״ש.</p>' +
        '<p class="fine"><b>טווח ארוך:</b> רק כסף שלא צריך שנים.</p>' + (c.soldier ? '<p class="fine"><b>הפיקדון:</b> ' + planGoalLines(c.goal) + '</p>' : '') +
        '<p class="fine"><b>מה לא עושים:</b> מינוס קבוע, תשלומים על מותרות, ״הזדמנויות״ מטלגרם.</p>') + '</div>';
  }
  function planBody() {
    var I = planIn(), st = planState(), C = planCfg(), A = amountCfg(), c = planCalc(), glint = planJustDone;
    var html = '<h3>' + esc(toolName('my_plan')) + '</h3><p class="lead">' + (S.status === 'sadir' || S.status === 'pre' ? 'לכל שקל תפקיד, עוד לפני שהכסף נכנס לחשבון. ' : 'לכל שקל תפקיד. ') + 'אתם מחליטים, והאפליקציה מחשבת.</p>';
    html += '<div class="plan-sec"><div class="eyebrow">מה נכנס</div>';
    if (I.soldier && I.est) {
      html += '<p class="plan-in">לפי מחשבון השחרור: פיקדון ' + money(I.est.pikadon) + ' · מענק ' + money(I.est.grant) + ' <span class="fine">(סכומי ' + esc(CALC.asOf || '') + ')</span></p>' +
        '<button class="link" data-act="tool-calc" data-id="my_plan">לעדכן</button>' +
        (S.status === 'post' ? moneyField('plan', 'g', I.G, 'כמה נשאר מהמענק?') : '');
    } else if (I.soldier) {
      html += '<p class="plan-in">קודם מחשבים כמה יהיה לך בשחרור.</p><button class="btn ghost" data-act="tool-calc" data-id="my_plan">לחשב בדקה</button>';
    } else {
      var gl = A.presets.filter(function (p) { return p > 0; }), gOn = otherOn('plan', 'g', I.G != null && gl.indexOf(I.G) < 0);
      html += '<span class="fine">כמה כסף יש לך בצד, או ייכנס בקרוב?</span><div class="chips">' +
        gl.map(function (p) { return chipBtn(setAttrs('plan', 'g', p), !gOn && I.G === p, ltr(fmt(p) + ' ₪')); }).join('') + otherChip('plan', 'g', gOn) + '</div>' +
        (gOn ? moneyField('plan', 'g', gl.indexOf(I.G) < 0 ? I.G : null, 'כמה בדיוק', 'למשל 15,000') : '');
    }
    var exOn = otherOn('plan', 'expenses', C.ex.presets.indexOf(st.expenses) < 0), trOn = otherOn('plan', 'treat', st.treat > 0 && C.treat.presets.indexOf(st.treat) < 0);
    html += '</div><div class="plan-sec"><div class="eyebrow">כמה עולה חודש, רק ההכרחי?</div><p class="fine">אוכל, תחבורה, טלפון, ושכירות אם יש. בלי בילויים וקניות. ' +
        'גרים אצל ההורים? בערך ' + ltr('1,500 ₪') + '. בדירה עם שותפים? בערך ' + ltr('4,000 ₪') + '.</p>' +
      '<div class="chips">' + C.ex.presets.map(function (x) { return chipBtn(setAttrs('plan', 'expenses', x), !exOn && st.expenses === x, ltr(fmt(x) + ' ₪')); }).join('') + otherChip('plan', 'expenses', exOn) + '</div>' +
      (exOn ? moneyField('plan', 'expenses', C.ex.presets.indexOf(st.expenses) < 0 ? st.expenses : null, 'כמה בדיוק בחודש', 'למשל 2,000') : '') +
      '<span class="fine">קרן חירום של</span><div class="chips">' + C.buffer.map(function (b) { return chipBtn(setAttrs('plan', 'buffer', b), st.buffer === b, b + ' חודשים'); }).join('') + '</div>' +
      '<p class="fine">כלל האצבע מהשיעור: בין 3 ל-6 חודשים של הוצאות הכרחיות. מתחילים מ-3.</p></div>' +
      '<div class="plan-sec"><div class="eyebrow">פינוק, בלי רגשות אשם</div><p class="fine">טיול אחרי הצבא, מחשב חדש, חופשה. מה שמחליטים לבזבז, בלי לגעת בשאר.</p><div class="chips">' + chipBtn(setAttrs('plan', 'treat', 0), !trOn && !st.treat, 'בלי') +
        C.treat.presets.map(function (x) { return chipBtn(setAttrs('plan', 'treat', x), !trOn && st.treat === x, ltr(fmt(x) + ' ₪')); }).join('') + otherChip('plan', 'treat', trOn) + '</div>' +
        (trOn ? moneyField('plan', 'treat', st.treat > 0 && C.treat.presets.indexOf(st.treat) < 0 ? st.treat : null, 'כמה בדיוק', 'למשל 8,000') : '') +
        (I.G != null && st.treat > I.G ? '<p class="fine">הפינוק גדול ' + (I.soldier ? 'מהמענק' : 'מכל הסכום') + ', אז התוכנית מחשבת פינוק של ' + money(I.G) + '.</p>' : '') + '</div>';
    if (I.soldier) {
      html += '<div class="plan-sec"><div class="eyebrow">הפיקדון ישמש ל...</div><div class="chips">' +
        GOAL_IDS.map(function (g) { return chipBtn(setAttrs('plan', 'goal', g), st.goal === g, esc(goalLabel(g))); }).join('') + '</div></div>';
    }
    html += '<div class="tool-out">' + (c ? planResult(c, glint)
      : resEmpty(I.G == null ? (I.soldier ? 'מחשבים קודם את המענק, והתוכנית תופיע כאן.' : 'בוחרים סכום, והתוכנית תופיע כאן.') : 'בוחרים כמה עולה חודש, והתוכנית תופיע כאן.')) + '</div>';
    return html + toolFoot('התוכנית בנויה רק ממה שבחרת. היא לא בודקת את המצב האישי שלך ולא ממליצה על מוצר או על גוף.', !!(c && c.complete));
  }
  // copying failed: the text shows above the button, to select by hand
  function planManualCopy(text) {
    var b = document.querySelector('#sheet [data-act="plan-copy"]');
    if (!b || b.parentNode.querySelector('.copy-box')) return;
    var p = document.createElement('p'); p.className = 'fine'; p.textContent = 'לא הצלחנו להעתיק אוטומטית. מסמנים את הטקסט ומעתיקים ידנית:';
    var ta = document.createElement('textarea'); ta.className = 'copy-box'; ta.setAttribute('readonly', ''); ta.rows = 8; ta.value = text;
    b.parentNode.insertBefore(p, b); b.parentNode.insertBefore(ta, b);
    try { ta.focus(); ta.select(); } catch (e) { /* ignore */ }
  }
  // plain text for the phone's notes app (no link, no image: Jonathan asked for no shareable certificate)
  function planText(c) {
    var d = new Date(), L = [];
    L.push(toolName('my_plan') + ' · ' + d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear());
    L.push(c.soldier ? 'מענק: ' + money0(c.G) + ' · פיקדון: ' + money0(c.P) : 'סכום: ' + money0(c.G));
    L.push('קרן חירום: ' + money0(c.toEF) + (c.short
      ? ' מתוך יעד של ' + money0(c.E) + ' (' + c.B + ' חודשים של ' + money0(c.X) + '). חסרים ' + money0(c.short) + ': ' + fmt(c.M) + ' ₪ בחודש, ' + monthsText(c.months)
      : ' (' + c.B + ' חודשים של ' + money0(c.X) + ')'));
    L.push('פינוק: ' + (c.T ? money0(c.T) : 'בלי'));
    L.push('מטרה גדולה או טווח ארוך: ' + money0(c.L));
    if (c.soldier) L.push('הפיקדון: ' + goalLabel(c.goal));
    L.push('לא עושים: מינוס קבוע, תשלומים על מותרות, ״הזדמנויות״ מטלגרם');
    L.push('חוזרים לתוכנית בעוד חצי שנה');
    L.push(CFG.disclaimer);
    return L.join('\n');
  }

  function registerSW() {
    if (IN_FRAME || !('serviceWorker' in navigator)) return;
    var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (location.protocol !== 'https:' && !local) return;
    // a page opened without a worker gets one claim from the first install: only that change is not an update.
    // With a worker already active (a hard reload), every change is a new version.
    var had = !!navigator.serviceWorker.controller;
    var reg = function () { navigator.serviceWorker.register('sw.js').catch(function () { /* offline mode unavailable */ }); };
    // 0.76.1: the app now opens from the phone's copy, so a new version is only ever found by the check of sw.js. The
    // browser makes that check itself at every open; asking as well costs one small request and covers a browser that skips it.
    if (had) { reg(); checkForUpdate(); }
    else navigator.serviceWorker.getRegistration().then(function (r) { if (r && r.active) had = true; }, function () { /* ignore */ }).then(reg);
    // a tap on the reminder while the app is already open (the worker brings it to the front)
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'push-click') {
        var km = /[?&]kind=([\w-]+)/.exec(e.data.url || ''), kind = km ? km[1] : null;
        var tp = remTapProps('daily-' + dayKey()); tp.app_open = true; tp.kind = kind; track('push_clicked', tp);
        if (!landOpen('reminder')) remToHome(); // 0.76
      }
    });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!had) { had = true; return; }
      // a new version is ready on the phone. 0.76.1: the app opens from the phone's copy (sw.js), so this is the usual way
      // a new version arrives, a few seconds into an open. It never reloads the screen under the person's eyes (until
      // 0.76.0 it did, on home): it comes in at the next screen change (setView, onPop), when the app comes back from the
      // background on home (onShown), or at the next open.
      workerVersion().then(function (v) {
        if (v && v.split('-')[0] === CFG.version) return;
        pendingReload = true;
      });
    });
  }

  // the version the active worker holds ('' when it does not answer within a second)
  function workerVersion() {
    return new Promise(function (resolve) {
      var c = navigator.serviceWorker.controller;
      if (!c || !window.MessageChannel) return resolve('');
      var ch = new MessageChannel(), t = setTimeout(function () { resolve(''); }, 1000);
      ch.port1.onmessage = function (e) { clearTimeout(t); resolve((e.data && e.data.version) || ''); };
      try { c.postMessage({ type: 'version?' }, [ch.port2]); } catch (err) { clearTimeout(t); resolve(''); }
    });
  }

  // ---------- Events ----------
  // 0.71: a press on a button always counts (Jonathan 23.12: "אני לוחץ עליהם איזה פעמיים, 3 לפעמים"). Browsers drop the
  // click when the button moves away under the finger: a pressed button sinks 4px, so a press on its top edge ends outside
  // it, and a finger that slides 10px sideways was taken for the start of a swipe. When a short press ends where it began
  // and no click came, the button is clicked here. A real swipe, a scroll (pointercancel) and a disabled button stay as they were.
  var press = null, pressMadeAt = 0;
  function pressDown(e) {
    press = null; pressMadeAt = 0;
    if (e.button > 0 || e.isPrimary === false || !e.target.closest) return;
    var el = e.target.closest('button[data-act]');
    if (!el || el.disabled) return;
    press = { el: el, x: e.clientX, y: e.clientY, t: Date.now(), done: false };
  }
  function pressUp(e) {
    var p = press;
    if (!p) return;
    if (Math.abs(e.clientX - p.x) > 34 || Math.abs(e.clientY - p.y) > 24 || Date.now() - p.t > 900) { press = null; return; }
    setTimeout(function () { // the browser's own click comes right after the finger is up
      if (press !== p) return;
      press = null;
      if (p.done) return;
      var el = p.el;
      // the matching board is drawn again when a wrong pair stops blinking: the same tile, in its new drawing
      if (!el.isConnected && el.getAttribute('data-act') === 'match') el = root.querySelector('.tile-btn[data-side="' + el.getAttribute('data-side') + '"][data-i="' + el.getAttribute('data-i') + '"]');
      if (!el || !el.isConnected || el.disabled) return;
      pressMadeAt = Date.now();
      el.click();
    }, 40);
  }
  function pressCancel() { press = null; }
  // runs before every other click handler: notes that the click came, and drops a late one that was already made up for
  function pressClick(e) {
    if (!e.isTrusted) return;
    if (pressMadeAt && Date.now() - pressMadeAt < 400) { pressMadeAt = 0; e.stopPropagation(); e.preventDefault(); return; }
    if (press && press.el.contains(e.target)) press.done = true;
  }

  function onClick(e) {
    // the notifications popup ignores taps in its first moment (a tap meant for home that landed as it slid up)
    if (Date.now() - askOpenedAt < 450 && e.target.closest('#sheet') && document.querySelector('#sheet .ask-ic, #sheet .ask-welcome, #sheet .tools-intro, #sheet .skins-intro')) return;
    var aOut = e.target.closest('a[target="_blank"]');
    if (aOut) {
      // 0.41: every link out, by site only (never the full address)
      track('link_out', { domain: refDomain(aOut.href) || (/^(\w+):/.exec(aOut.getAttribute('href') || '') || [])[1] || null, act: aOut.getAttribute('data-act') || null,
        in_sheet: !!aOut.closest('#sheet'), lesson_id: session && session.lesson && view === 'lesson' ? session.lesson.id : null });
    }
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    lastAct = act; lastActAt = Date.now();
    // 0.76: the first tap on the lesson itself (not on the X, the arrow, a word's meaning or the small print) is where it starts
    if (session && session.held && view === 'lesson' && el.closest('.player') && !/^(quit|back|legal|about|explain|term|cp-open)$/.test(act)) heldSend('tap'); // 0.88: nor the line to the calculator
    switch (act) {
      case 'nav': {
        var navTo = el.getAttribute('data-to');
        setView(navTo);
        if (navTo === 'friends' && view === 'friends') socOpenFriends();
        if (navTo === 'tools' && view === 'tools') toolsViewed(el.getAttribute('data-from') || 'nav');
        break;
      }
      case 'tool': openTool(id, el.getAttribute('data-from') || 'tools', el.getAttribute('data-src'), +el.getAttribute('data-amt') || 0); break;
      case 'tools-go': setView('tools'); toolsViewed(el.getAttribute('data-from') || 'intro'); break;
      case 'tool-lesson': sfx.tap(); startFrom = 'tool_locked'; startLesson(id); startFrom = null; break;
      // 0.49: the lesson a tool's result leads to starts at once (it stands alone, or it is the person's next one)
      case 'tool-next-lesson': {
        var nlTool = el.getAttribute('data-tool'), nlWas = !!(S.inProgress && S.inProgress.lessonId === id), nlFirst = !doneCount() && !S.lessonStartedOnce;
        if (!BY_ID[id] || TOOL_IDS.indexOf(nlTool) < 0) break;
        sfx.tap();
        var nlFrom = leftFrom;
        if (nlTool === 'discharge') {
          nlFrom = calcFrom;
          calcDoor = { id: id, send: function () { calcDoor = null; nlSend(); } };
          track('calc_lesson_tapped', calcDoorProps(BY_ID[id]));
        }
        var nlSend = function () {
          if (view === 'lesson' && session && session.lesson && session.lesson.id === id)
            track('lesson_started_from_tool', { tool_id: nlTool, lesson_id: id, resumed: nlWas, first_ever: nlFirst, lessons_done: doneCount(), tool_from: nlFrom });
        };
        var nlGo = function () {
          startFrom = 'tool'; startLesson(id); startFrom = null;
          if (nlTool !== 'discharge') nlSend();
          else if (view !== 'status' && calcDoor) calcDoor.send(); // the status question first: 'pick-status' goes on from here
        };
        // 0.51: over a done screen (the entry from lesson 1) the lesson starts through the screen's own exit, so the
        // one reminder ask of lesson 1 is not skipped
        if (view === 'done' && session) { closeSheet(); doneAsk(nlGo); } else nlGo();
        break;
      }
      // 0.81 the plan for the grant
      case 'grant-answer': grantSet(el.getAttribute('data-v')); break;
      case 'grant-lesson': grantLessonGo(id); break;
      case 'grant-start': grantStart(); break;
      // 0.12 colors
      case 'skin': skinTap(id, el.getAttribute('data-from') || 'profile'); break;
      case 'skin-lesson': sfx.tap(); startFrom = el.getAttribute('data-from') === 'intro' ? 'skins_intro' : 'skin_locked'; startLesson(id); startFrom = null; break;
      case 'skin-try': {
        var skPrev = paintedSkin();
        if (!skinInfo(id) || !skinInfo(id).open) break;
        setSkin(id, 'level_up');
        confetti(false);
        var skCoin = document.querySelector('#sheet .lvl-coin');
        if (skCoin) burst(skCoin);
        var la = document.querySelector('#sheet .lu-actions');
        if (la) {
          la.innerHTML = '<p class="fine center">אפשר להחליף צבע בפרופיל, מתי שרוצים.</p><button class="btn" data-act="close-sheet">יאללה, ממשיכים</button>' +
            (skPrev !== id ? '<button class="btn text" data-act="skin-undo" data-id="' + skPrev + '">לחזור לצבע הקודם</button>' : '');
          var laGo = la.querySelector('.btn');
          if (laGo) { try { laGo.focus({ preventScroll: true }); } catch (e2) { /* ignore */ } }
        }
        navRefresh();
        break;
      }
      case 'skin-undo': {
        if (setSkin(id, 'level_up_undo')) { closeSheet(); skinToast(activeSkin()); } else closeSheet();
        navRefresh();
        break;
      }
      case 'skin-row': {
        var rowOn = el.getAttribute('aria-pressed') === 'true';
        if (!rowOn) { el.setAttribute('data-prev', paintedSkin()); if (!setSkin(id, 'level_up_row') && paintedSkin() !== id) break; }
        else setSkin(el.getAttribute('data-prev') || 'forest', 'level_up_undo');
        rowOn = !rowOn;
        el.setAttribute('aria-pressed', String(rowOn));
        var rowSw = el.querySelector('.sw');
        if (rowSw) rowSw.outerHTML = skinSw(id, rowOn ? swOn() : '');
        var rowSm = el.querySelector('.sr-txt small');
        if (rowSm) rowSm.textContent = rowOn ? 'זה הצבע שלך עכשיו. לוחצים שוב כדי לחזור' : 'לוחצים כדי לנסות';
        navRefresh();
        break;
      }
      case 'tool-calc': if (toolInfo(id)) calcSheet(id, id); break;
      case 'tool-set': {
        var tk = id, tf = el.getAttribute('data-k');
        if (['check', 'growth', 'fees', 'plan', 'left'].indexOf(tk) < 0 || !tf) break;
        var tv = el.getAttribute('data-v'), td = +el.getAttribute('data-d') || 0;
        toolSet(tk, function (c) { toolSetField(tk, c, tf, tv, td); });
        break;
      }
      case 'plan-copy': {
        var pc = planCalc();
        if (!pc || !pc.complete) break;
        var ptxt = planText(pc);
        copyText(ptxt, function (ok) {
          if (ok) toast(ICON.check + '<b>הועתק.</b><span>מדביקים בפתקים בטלפון, וחוזרים לתוכנית בעוד חצי שנה.</span>', 'info', 3200);
          else planManualCopy(ptxt);
          track('plan_copied', ok ? { ok: true, method: 'copy', $set: { plan_saved: true } } : { ok: false, method: 'manual' });
        });
        break;
      }
      case 'preview': sfx.tap(); previewSheet(id, el.getAttribute('data-from') || (el.closest('#sheet') ? 'sheet' : view)); break;
      case 'vip-lesson': case 'vip-later': case 'vip-see': {
        var vkind = el.getAttribute('data-kind');
        sfx.tap();
        track('vip_popup_tapped', { kind: vkind, action: act.slice(4), lessons_done: doneCount() });
        if (act === 'vip-lesson') { notesId = null; startLesson(id); }
        else if (act === 'vip-see') vipOffersSheet();
        else closeSheet();
        break;
      }
      case 'widget-how': case 'widget-later':
        sfx.tap();
        track('widget_ask_tapped', { action: act.slice(7), n: +waState().n || 0, lessons_done: doneCount() });
        if (act === 'widget-how') widgetHowSheet(); else closeSheet();
        break;
      case 'teaser': sfx.tap(); teaserSheet(id, el.getAttribute('data-from')); break;
      case 'unit': unitSheet(id); break;
      case 'explain': explainSheet(el.getAttribute('data-what')); break;
      case 'src': {
        var sx = srcOf({ src: el.getAttribute('data-src') });
        track('source_opened', { lesson_id: el.getAttribute('data-l') || '', question_id: el.getAttribute('data-q') || '', src: el.getAttribute('data-src') || '',
          host: sx ? sx.url.split('/')[2] : '', placement: el.getAttribute('data-placement') || '' });
        flush();
        if (view === 'lesson') setTimeout(focusPlayer, 0); // back from the page, Enter continues the lesson
        break; // the link itself opens the page
      }
      case 'legal': legalSheet(); break;
      case 'about': aboutSheet(el.getAttribute('data-from')); break;
      case 'invite': invite(el.getAttribute('data-from') || 'home', id); break;
      case 'left-share': leftShare(); break;
      case 'grant-share': grantShare(); break;
      case 'calc-open': calcSheet(el.getAttribute('data-from') || view); break;
      case 'cp-open': cpOpen(el.getAttribute('data-v')); break; // 0.88: the calculator path
      case 'cp-go': cpStart(); break;
      case 'calc-type': calcSet(function (c) {
        c.type = el.getAttribute('data-v');
        if (!c.trainingEdited) c.training = calcTrainingDefault(c.type);
      }); break;
      case 'calc-months': calcSet(function (c) { c.months = c.months + (+el.getAttribute('data-d') || 0); }); break;
      case 'calc-months-set': calcSet(function (c) { c.months = +el.getAttribute('data-v'); }); break;
      case 'calc-training': calcSet(function (c) { c.training = (c.training || 0) + (+el.getAttribute('data-d') || 0); c.trainingEdited = true; }); break;
      case 'calc-lone': calcSet(function (c) { c.lone = !!el.checked; }); break;
      case 'calc-official': {
        var cw = el.closest('.calc');
        track('calculator_official_clicked', { from: cw ? cw.getAttribute('data-ctx') : null, has_estimate: !!calcEstimate(S.calc && calcState()) });
        flush();
        break; // no preventDefault: the link opens
      }
      case 'close-sheet': closeSheet(); break;
      case 'thanks-go': {
        var tv = el.getAttribute('data-v');
        track('thanks_tapped', { thanks_id: el.getAttribute('data-tid'), choice: tv });
        if (tv === 'write') feedbackSheet('thanks', id);
        else if (tv === 'lesson' && id) { closeSheet(); previewSheet(id, 'thanks'); }
        else closeSheet();
        break;
      }
      // 0.31 friends and groups
      case 'group-open': socOpenGroup(id, el.getAttribute('data-from') || 'friends'); break;
      case 'group-create': socFormSheet('create'); track('group_create_opened', {}); break;
      case 'group-join': socFormSheet('join'); track('group_join_opened', {}); break;
      case 'group-create-go': socCreate(); break;
      case 'group-join-go': socJoin(id || socVal('soc-code'), id ? 'link' : 'code'); break;
      case 'group-invite-open': socInviteSheet(id, null, 'friends_card'); break;
      case 'group-share': invite('group', null, id); break;
      case 'group-leave': socConfirm('לצאת מהקבוצה?', 'הנקודות שלך נשארות. אפשר לחזור עם הקוד.', 'group-leave-go', id); break;
      case 'group-leave-go': socLeave(id); break;
      case 'group-kick': socConfirm('להוציא את ' + esc(el.getAttribute('data-nick') || '') + '?', 'הוא או היא כבר לא יראו את הטבלה של הקבוצה.', 'group-kick-go', id); break;
      case 'group-kick-go': socKick(socGroup, id); break;
      case 'member-menu': socMemberSheet(socGroup, id, el.getAttribute('data-nick') || ''); break;
      case 'soc-hide': if (S.social.hidden.indexOf(id) < 0) S.social.hidden.push(id); save(); track('group_member_hidden', {}); closeSheet(); render(); toast(ICON.check + '<b>מוסתר אצלך</b>', 'info', 1800); break;
      case 'soc-unhide': S.social.hidden = []; save(); render(); break;
      case 'soc-report': track('group_report_clicked', { kind: el.getAttribute('data-v') }); flush(); break; // no preventDefault: the mail opens
      case 'board-tab': socBoardTab = el.getAttribute('data-v') === 'all' ? 'all' : 'week'; render(); break;
      case 'soc-nick': socFormSheet('nick'); break;
      case 'soc-nick-go': socSteps(function () { closeSheet(); render(); toast(ICON.check + '<b>הכינוי נשמר</b>', 'info', 1800); }); break;
      case 'skin-friends': closeSheet(true); setView('friends'); socOpenFriends(); break;
      case 'start': notesId = null; if (GO && id === JUMP && !isDone(id)) startFrom = 'deep_link'; startLesson(id); startFrom = null; break;
      case 'restart': notesId = null; startLesson(id, true); break;
      case 'notes': notesId = id; setView('notes'); break;
      case 'notes-close': notesId = null; setView('home'); break;
      case 'practice': startPractice(false, el.getAttribute('data-from')); break;
      case 'practice-mistakes': startPractice(true); break;
      case 'repair': session = null; startRepair(); break;
      case 'skip-unit': skipSheet(id, el.getAttribute('data-from')); break;
      case 'skip-start': startSkip(id, el.getAttribute('data-from')); break;
      case 'skip-retry': session = null; startSkip(id, 'retry'); break;
      case 'pick':
        if (session && !step().checked) { step().sel = +el.getAttribute('data-i'); sfx.tap(); render(); }
        break;
      case 'order-pick': {
        var st = step();
        if (st.o && !st.checked) { st.o.picked.push(+el.getAttribute('data-i')); sfx.tap(); render(); }
        break;
      }
      case 'order-unpick': {
        var st2 = step();
        if (st2.o && !st2.checked) { st2.o.picked.splice(+el.getAttribute('data-pos'), 1); sfx.tap(); render(); }
        break;
      }
      case 'match': pickMatch(el.getAttribute('data-side'), +el.getAttribute('data-i')); break;
      case 'check': check(); break;
      case 'teach-more': teachMore(); break;
      case 'q-extra': openExtra(el); break;
      case 'card-more': cardMore(); break;
      case 'grow-more': if (growHold.on) growHold.on = false; else growMore(); break; // the click that ends a hold is not one more year
      case 'grow-play': storyPlay(true); break;
      case 'grow-guess': guessDone(); break;
      case 'open-go': openGo(); break;
      case 'next': next(); break;
      case 'back': back(); break;
      case 'peek': peekSheet(); break;
      case 'term': termSheet(+el.getAttribute('data-i')); break;
      case 'quit': quitSheet(); break;
      // 0.51: the decision simulation
      case 'sim-preview': sfx.tap(); simSheet(el.getAttribute('data-from') || 'path'); break;
      case 'sim-start':
        sfx.tap();
        if (sim && sim.end) track('simulation_next', { sim_id: SIM.id, to: 'again', outcome: sim.end.e.id });
        simStart(el.getAttribute('data-from') || 'path');
        break;
      case 'sim-pick': simPick(id); break;
      case 'sim-next': simNext(); break;
      case 'sim-quit': if (!sim || sim.step < 0) { simLeave('quit'); setView('home'); } else simQuitSheet(); break;
      case 'sim-quit-confirm': simLeave('quit'); setView('home'); break;
      case 'sim-rate': simRate(el.getAttribute('data-v')); break;
      case 'sim-home':
        if (sim && sim.end) track('simulation_next', { sim_id: SIM.id, to: 'home', outcome: sim.end.e.id });
        simLeave('home'); setView('home');
        break;
      case 'sim-lesson': {
        var simL = currentLesson();
        if (sim && sim.end) track('simulation_next', { sim_id: SIM.id, to: 'lesson', outcome: sim.end.e.id, lesson_id: simL ? simL.id : null });
        simLeave('lesson');
        if (!simL || !enCanStart()) { setView('home'); break; }
        startFrom = 'simulation'; startLesson(simL.id); startFrom = null;
        if (view !== 'lesson') setView('home');
        break;
      }
      case 'quit-confirm': {
        // 0.54: what the exit question reports (read before the session is gone)
        var xc = session && session.held ? null : exitCtx(); // 0.76: nothing was done in it, so no "why did you stop?"
        leaveSession('quit');
        setView('home');
        // home's history step back (history.go) lands a moment later; a sheet opened before it would be popped with it
        if (xc) (function wait(tries) { if (ignorePops > 0 && tries < 20) { setTimeout(function () { wait(tries + 1); }, 50); return; } exitAskSheet(xc); })(0);
        break;
      }
      case 'xa-pick': {
        var xv = el.getAttribute('data-v');
        exitAskAnswer(xv, null);
        closeSheet();
        if (XA.thanks) toast(esc(XA.thanks));
        break;
      }
      case 'xa-skip': exitAskAnswer(null, 'skip'); closeSheet(); break;
      case 'home': session = null; chainPending = false; setView('home'); break;
      case 'pa-amount': paAmount(+el.getAttribute('data-v')); break;
      case 'pa-goal': paPick(el.getAttribute('data-v')); break;
      case 'pa-more': paMore(); break;
      case 'pa-answer': paAnswer(el.getAttribute('data-v')); break;
      case 'pa-late': paLateAnswer(el.getAttribute('data-v') === '1'); break;
      case 'pa-open': paLater = null; render(); break;
      case 'pa-lesson': paGoLesson('goal_card'); break;
      case 'pa-weeks': paWeeksTap(); break;
      case 'exit-rem-on': el.disabled = true; enableReminder('lesson_exit', true, function () { if (view === 'home' && document.querySelector('#sheet .xr-wrap')) closeSheet(); }); break;
      case 'exit-rem-no': exitRemNo(); break;
      case 'pa-skip': paSkip(); break;
      case 'pa-check': paCheck(el.getAttribute('data-v') === '1'); break;
      case 'pa-again': paAgain(); break;
      case 'mm-log': mmLogTap(el.getAttribute('data-v')); break;
      case 'mm-amount': mmAmountTap(+el.getAttribute('data-v')); break;
      case 'tm-pick': tmPick(+el.getAttribute('data-i')); break;
      case 'tm-skip': tmSkip(); break;
      case 'tm-more': tmMoreHours(); break; // 0.87: the three hours, from the one offer
      case 'tm-other': tmOtherOpen(el.getAttribute('data-v'), el); break; // 0.83: an exact hour
      case 'tm-other-go': tmOtherPick(el.getAttribute('data-v')); break;
      case 'sy-go': tmGo(); break;
      case 'sy-more': tmMore(); break;
      case 'land-answer': landAnswer(el.getAttribute('data-v')); break;
      case 'land-again': landAgain(); break;
      case 'land-next': landNext(); break;
      case 'land-home': landHome(); break;
      case 'tm-change': tmChangeSheet(); break;
      case 'tm-change-pick': tmChangePick(+el.getAttribute('data-i')); break;
      case 'pa-remind-on': paRemindOn(el); break;
      case 'pa-remind-no': paRemindNo(); break;
      case 'pa-finish':
        if (S.pa && S.pa.checked) track('practical_goal_ended', { action_id: PA.id, goal: S.pa.goal, ok: S.pa.checked.ok, n: S.pa.n });
        closeSheet(); render();
        break;
      case 'done-home': doneAsk(function () { session = null; setView('home'); }); break;
      case 'done-next': {
        sfx.tap();
        var dnId = session && session.lesson ? session.lesson.id : null;
        track('done_next_tapped', { lesson_id: dnId, lessons_done: doneCount(), status_set: !!S.status, focus: !!(session && session.focusShown) });
        // 0.45.2 (Jonathan, 2.12): the one reminder ask comes when lesson 1's done screen is left by any button, "next"
        // too.
        // Inside Instagram or TikTok the "open in the browser" sheet still waits, as before, so lesson 2 comes first there.
        if (doneCount() <= 1 && doneAskState() === 'browser') chainGo('done_next'); else doneAsk(function () { chainGo('done_next'); });
        break;
      }
      case 'done-lesson': sfx.tap(); doneAsk(function () { session = null; chainStart('practice_refill'); }); break;
      case 'done-ask-on': {
        var dBtn = el; dBtn.disabled = true;
        enableReminder('done', true, function () { doneAskGo(); });
        break;
      }
      case 'done-ask-skip': {
        var dv = el.getAttribute('data-v');
        if (dv === 'browser') track('inapp_prompt_later', { placement: 'done', in_app: IN_APP });
        else {
          // like "לא עכשיו" on the popup: the home reminder card waits a week (turning the reminder on clears it)
          S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() }; save();
          track('push_declined', { count: S.reminderNo.count, from: 'done', state: dv });
          askResult('not_now', 'done', { state: dv });
        }
        doneAskGo();
        break;
      }
      case 'open-browser': openInBrowser(el.getAttribute('data-from') || 'home'); break;
      case 'mission': if (MISSIONS_ON) missionSheet(id); break;
      case 'dcheck': checkSheet(id, el.getAttribute('data-from')); break;
      case 'dcheck-done': checkDoneNow(id); break;
      case 'mstep': {
        var ms = S.missions[id] || (S.missions[id] = { steps: [], done: false });
        ms.steps[+el.getAttribute('data-i')] = el.checked;
        save();
        if (el.checked) sfx.tap();
        var l = BY_ID[id], all = l.mission.steps.every(function (_, i) { return ms.steps[i]; });
        var btn = document.querySelector('[data-act="mission-done"]');
        if (btn) { btn.disabled = !all; btn.innerHTML = all ? 'סיימתי את המשימה · ' + plus(P.mission) : 'מסמנים את כל השלבים כדי לסיים'; }
        break;
      }
      case 'mission-done': {
        var m2 = S.missions[id] || (S.missions[id] = { steps: [], done: false });
        if (m2.done) break;
        var before = levelIndex(S.xp);
        m2.done = true;
        var grant = awardXp(P.mission);
        save();
        track('mission_completed', { lesson_id: id });
        closeSheet(true);
        render();
        if (levelIndex(S.xp) > before) {
          toolsUnlocked(toolsCrossed(before, levelIndex(S.xp)), 'level_up'); skinsLevelUp(before, levelIndex(S.xp)); save();
          track('level_up', levelUpProps(grant, before));
          levelUpSheet(grant, before); break;
        }
        sfx.done();
        confetti();
        openSheet('<h3>משימה בוצעה</h3><p class="lead">' + plus(P.mission) + ' נקודות. זה החלק שבאמת משנה את המצב הכלכלי.</p>' +
          '<button class="btn" data-act="close-sheet">יופי</button>');
        break;
      }
      case 'goal':
        S.goalXp = +el.getAttribute('data-xp'); save();
        track('goal_set', { goal_xp: S.goalXp, $set: { goal_xp: S.goalXp } });
        render(); if (sheetOpen) explainSheet('goal');
        break;
      case 'status': {
        var inStatusSheet = sheetOpen && !!el.closest('#sheet');
        setStatus(el.getAttribute('data-v'), el.getAttribute('data-source') || 'profile'); render();
        if (inStatusSheet) explainSheet('status'); // the sheet redraws with the new choice marked
        break;
      }
      case 'first-lesson': sfx.tap(); beginFirst('start_screen'); break;
      case 'pick-status': {
        sfx.tap();
        setStatus(el.getAttribute('data-v'), statusLate() ? 'before_lesson' : 'after_first_lesson');
        // 0.33: after "לשיעור הבא" on lesson 1's done screen, the lesson the status picked starts right away
        // 0.76: the same from wherever the next lesson was asked for (the path, the day-after screen, "עוד שיעור עכשיו")
        if (chainPending) {
          chainPending = false;
          var want = statusWant; statusWant = null;
          // a lesson a link asked for (?go=) is still the one that starts, when the new status shows it
          // (0.80: and so is the one the grant calculator led to)
          if (want && (want === JUMP || (calcDoor && calcDoor.id === want)) && shown(BY_ID[want]) && !isDone(want)) {
            startFrom = 'after_status'; startLesson(want); startFrom = null;
            if (view !== 'lesson') setView('home');
          } else chainStart('after_status');
          if (calcDoor) calcDoor.send();
          break;
        }
        setView('home');
        break;
      }
      case 'sound': S.sound = !S.sound; save(); render(); if (S.sound) sfx.right(0); break;
      case 'version-tap': versionTap(); break;
      case 'share':
        if (S.share) {
          // the web reminder is found through the usage data, so it goes off with it; the iPhone app's own reminder stays
          if (!IS_NATIVE) { if (S.reminder && S.reminder.on) disableReminder('analytics_off'); else notifNo('share_off'); }
          track('analytics_off', {}); flush();
        }
        else if (notifNoWhy() === 'share_off') notifNo(null); // sharing back on: the popup may ask again
        S.share = !S.share; save(); render();
        break;
      case 'install': installFlow(el.getAttribute('data-placement') || (view === 'profile' ? 'profile' : 'home')); break;
      case 'install-hide':
        S.installHidden = true; save();
        track('install_declined', { placement: el.getAttribute('data-placement') || 'home', lessons_done: doneCount() });
        render();
        break;
      case 'reminder-on': enableReminder(el.getAttribute('data-from') || 'home'); break;
      case 'popup-reminder-on':
        // from the install popup the popup stays, so "add to the home screen" is still there after the answer
        if (el.getAttribute('data-from') === 'install_popup') enableReminder('install_popup', true);
        else { closeSheet(); enableReminder('popup', true); }
        break;
      case 'fbinv-yes': {
        // the link itself opens WhatsApp with the ready text; the sheet changes a moment later (a link removed while it is
        // being tapped does not open)
        fbInviteAnswer('accepted', 'whatsapp');
        setTimeout(function () {
          if (!sheetOpen || !document.querySelector('#sheet [data-fbinv]')) return;
          openSheet('<div class="ask-ic">' + ICON.check + '</div><h3>תודה!</h3><p class="lead">' + esc(FI.thanks || '') + '</p>' +
            '<button class="btn" data-act="close-sheet">סגירה</button>');
        }, 400);
        break;
      }
      case 'fbinv-write': fbInviteAnswer('accepted', 'in_app'); feedbackSheet('recurring_invite'); break;
      case 'fbinv-later': fbInviteAnswer('dismissed', 'later'); closeSheet(); break;
      case 'popup-later': closeSheet(); track('push_declined', { count: S.reminderNo ? S.reminderNo.count : 1, from: 'popup' }); askResult('not_now', 'popup'); render(); break;
      case 'install-popup-go': {
        var ipPlace = el.getAttribute('data-stage') === 'welcome' ? 'welcome_popup' : 'open_popup';
        if (deferredInstall) { closeSheet(); installFlow(ipPlace); break; }
        track('install_clicked', { method: IS_IOS ? 'ios_pointer' : 'pointer', placement: ipPlace, lessons_done: doneCount() });
        pointerSheet(); // replaces the popup in place
        break;
      }
      case 'install-popup-later': {
        var ipStage = el.getAttribute('data-stage') === 'welcome' ? 'welcome' : 'home';
        track('install_popup_later', { variant: el.getAttribute('data-variant') || '', stage: ipStage });
        closeSheet(); // this open had its popup
        break;
      }
      case 'reminder-later':
        S.reminderNo = { count: ((S.reminderNo && S.reminderNo.count) || 0) + 1, day: dayKey() };
        save(); track('push_declined', { count: S.reminderNo.count }); askResult('not_now', 'card'); render();
        break;
      case 'rate-app':
        track('review_link_opened', { from: 'profile', lessons_done: doneCount() }); flush();
        nativeCall('open', { url: rateUrl() }).catch(function () { /* ignore */ });
        break;
      case 'native-settings': nativeCall('settings.open').catch(function () { /* ignore */ }); break;
      case 'reminder-toggle':
        if (pushState() === 'on') { disableReminder('user'); render(); toast(ICON.bell + '<b>התזכורת כבויה</b>', '', 1800); }
        else enableReminder('profile', true);
        break;
      case 'feedback': feedbackSheet(el.getAttribute('data-ctx'), id); break;
      case 'contact': {
        var ctOpen = document.getElementById('ct-text');
        if (ctOpen) { ctDraft = ctOpen.value; var ctRp = document.getElementById('ct-reply'); if (ctRp) ctReply = ctRp.value.trim(); }
        contactSheet(el.getAttribute('data-from'));
        break;
      }
      case 'contact-form':
        if (el.getAttribute('data-from')) { ctFrom = el.getAttribute('data-from'); track('contact_opened', { from: ctFrom, lessons_done: doneCount(), direct: 'form' }); }
        track('contact_channel', { channel: 'form', from: ctFrom });
        contactForm();
        break;
      case 'contact-out': {
        // the link itself opens WhatsApp or the mail app; this only counts it
        if (el.getAttribute('data-from')) ctFrom = el.getAttribute('data-from');
        track('contact_channel', { channel: el.getAttribute('data-ch'), from: ctFrom });
        flush();
        break;
      }
      case 'contact-topic': {
        ctTopic = el.getAttribute('data-v');
        sfx.tap();
        document.querySelectorAll('.ct-topics .chip-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === ctTopic)); });
        var ctT = contactTopics().filter(function (x) { return x.id === ctTopic; })[0], ctTa = document.getElementById('ct-text');
        if (ctTa && ctT && ctT.hint) ctTa.setAttribute('placeholder', ctT.hint);
        break;
      }
      case 'contact-send': contactSend(); break;
      case 'fb-rate': {
        fbRating = +el.getAttribute('data-v');
        sfx.tap();
        document.querySelectorAll('.face').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-v') === fbRating)); });
        break;
      }
      case 'fw-pick': whyPick(el.getAttribute('data-v')); break;
      case 'fw-q': whyQuestion(el.getAttribute('data-v')); break;
      case 'fw-send': whySend(); break;
      case 'fw-done': whyDone(); break;
      case 'feedback-send': {
        var ta = document.getElementById('fb-text'), text = ta ? ta.value.trim() : '';
        if (!fbRating && !text) { if (ta) { ta.classList.add('shake'); setTimeout(function () { ta.classList.remove('shake'); }, 400); } break; }
        var ctx = el.getAttribute('data-ctx'), lid = el.getAttribute('data-id'), via = feedbackViaWhatsApp();
        // 0.84: a low face about a lesson goes on to "מה הפריע?", with what was already written
        if (ctx === 'lesson' && fbRating && fbRating <= (FW.lowRating || 2) && fwOn(BY_ID[lid])) {
          track('feedback_sent', { rating: fbRating, text: text, context: ctx, lesson_id: lid, channel: 'email' });
          flush();
          whySheet(lid, fbRating, text);
          break;
        }
        // 0.54: the short form from the feedback invitation (received for real, unlike a tap on WhatsApp)
        if (ctx === 'recurring_invite') track('user_feedback_submitted', { channel: 'in_app', rating: fbRating || null, has_text: !!text });
        fbMessage = 'משוב על ' + CFG.appName + ' ' + CFG.version + (fbRating ? ' (' + fbRating + '/5)' : '') + (lid && BY_ID[lid] ? ' · שיעור "' + BY_ID[lid].title + '"' : '') + ':\n' + text;
        if (feedbackMailUrl()) {
          // email first; PostHog too when sharing is on. If the email can't go, the old way takes over.
          // 0.84: with the story of the lesson under the words. Never from the feedback invitation, which promises no id
          var mailRating = fbRating, story = FW.enabled && ctx !== 'recurring_invite' ? fwStory(ctx === 'lesson' ? lid : null).join('\n') : '';
          openSheet('<h3>שולחים…</h3><p class="lead">רגע אחד.</p>');
          mailFeedback({ kind: 'feedback', rating: mailRating || 0, text: (text + (story ? (text ? '\n\n' : '') + story : '')).slice(0, 1500), context: ctx || '', lesson: lid ? lid + (BY_ID[lid] ? ' ' + BY_ID[lid].title : '') : '',
            status: S.status || '', v: CFG.version, uid: S.share && ctx !== 'recurring_invite' ? S.uid : '' }).then(function (ok) {
            // track() sends nothing when sharing is off
            track('feedback_sent', { rating: mailRating || null, text: text, context: ctx, lesson_id: lid || null, channel: ok ? 'email' : 'posthog' });
            flush();
            if (ok || !via) { fbThanks(); return; }
            var wa2 = waNumber();
            openSheet('<h3>זה לא נשלח</h3><p class="lead">' + (wa2 ? 'אפשר לשלוח את אותה הודעה בוואטסאפ' + (contactName() ? ' ל' + esc(contactName()) : '') + '.' : 'העתיקו את ההודעה ושלחו אותה למי שהעביר לכם את ' + esc(CFG.appName) + '.') + '</p>' +
              (wa2 ? '<button class="btn" data-act="fb-wa">לשלוח בוואטסאפ</button>' : '') +
              '<button class="btn' + (wa2 ? ' ghost' : '') + '" data-act="fb-copy">להעתיק את ההודעה</button><button class="btn text" data-act="close-sheet">סגירה</button>');
          });
          break;
        }
        track('feedback_sent', { rating: fbRating || null, text: text, context: ctx, lesson_id: lid || null, channel: via ? 'whatsapp' : 'posthog' });
        flush();
        if (!via) { fbThanks(); break; }
        // WhatsApp: the message opens ready to send; without a number (or when the browser blocks the popup) it is copied by hand
        var wa = waNumber(), opened = null;
        if (wa) { try { opened = window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(fbMessage), '_blank'); } catch (e) { opened = null; } }
        var copyBtn = '<button class="btn" data-act="fb-copy">להעתיק את ההודעה</button><button class="btn text" data-act="close-sheet">סגירה</button>';
        if (wa && opened) openSheet('<h3>עוד לחיצה אחת</h3><p class="lead">וואטסאפ נפתח עם ההודעה מוכנה' + (contactName() ? ' ל' + esc(contactName()) : '') + '. לוחצים שם שליחה, וזהו.</p>' + copyBtn);
        else if (!wa) openSheet('<h3>תודה!</h3><p class="lead">עדיין אין מספר וואטסאפ בגרסה הזו. העתיקו את ההודעה ושלחו אותה למי שהעביר לכם את ' + esc(CFG.appName) + '.</p>' + copyBtn);
        else openSheet('<h3>הדפדפן חסם את וואטסאפ</h3><p class="lead">העתיקו את ההודעה ושלחו אותה בוואטסאפ למספר ' + ltr(esc(wa)) + '.</p>' + copyBtn);
        sfx.pair();
        break;
      }
      case 'fb-wa': {
        var waN = waNumber();
        if (waN) { try { window.open('https://wa.me/' + waN + '?text=' + encodeURIComponent(fbMessage), '_blank'); } catch (e) { /* ignore */ } }
        closeSheet();
        break;
      }
      case 'fb-copy':
        copyText(fbMessage, function (ok) {
          if (ok) toast(ICON.check + '<b>הועתק</b>', 'info', 1600);
          else manualCopy(fbMessage, 'לא הצלחנו להעתיק אוטומטית. מסמנים את ההודעה ומעתיקים ידנית:');
        });
        break;
      case 'rate':
        S.ratings[id] = el.getAttribute('data-v'); save();
        track('lesson_rated', { lesson_id: id, rating: S.ratings[id] });
        sfx.pair(); render();
        if (S.ratings[id] === 'hard') { if (fwOn(BY_ID[id])) whySheet(id); else feedbackSheet('lesson', id); }
        break;
      case 'intent':
        S.intent[id] = el.getAttribute('data-v'); save();
        offerFresh[id] = session; // the offer shows on this done screen only, not on later replays
        track('invest_intent', { lesson_id: id, answer: S.intent[id], $set: { invest_intent: S.intent[id] } });
        sfx.pair(); render();
        break;
      case 'amount': {
        var band = el.getAttribute('data-v');
        S.amount[id] = band; save();
        var ap = { lesson_id: id, band: band, skipped: band === 'skip', intent: S.intent[id] || null };
        if (band !== 'skip') ap.$set = { invest_amount: band };
        track('invest_amount', ap);
        sfx.pair(); render();
        break;
      }
      case 'partner-link': {
        var pp = partnerById(id);
        // 0.78: stand = the answer to the question above the offers at the tap (null = not answered), link_first = the layout
        track('partner_link_clicked', { option_id: el.getAttribute('data-option'), partner_id: id, partner: pp ? pp.name : null, place: el.getAttribute('data-place') || null, referral: !!(pp && pp.friendReferral), selfcheck: offerCheckAns[id] || null, stand: S.stand ? S.stand.a : null, link_first: linkFirst(), opening: openingOn(pp), unit_id: CFG.partner && CFG.partner.unitId, lesson_id: view === 'done' && session && session.lesson ? (el.getAttribute('data-place') === 'done_teaser' && session.teaseL) || session.lesson.id : null, $set: { partner_link_clicked: true } });
        partnerOut = { id: id, place: el.getAttribute('data-place') || null, at: Date.now() }; // 0.53: partner_link_returned when the person is back
        followTapped(id, el.getAttribute('data-place')); // 0.78: kept on the device, for "how did it go?"
        flush();
        break; // no preventDefault: the link opens
      }
      case 'partner-terms':
        track('partner_terms_clicked', { partner_id: id, place: el.getAttribute('data-place') || null });
        flush();
        break; // the link opens
      case 'partner-offer-open': // the <summary> of the folded tray: count opening only, the <details> toggles by itself
      case 'partner-more': {
        var dt = el.parentNode;
        if (dt && !dt.open) {
          track(act === 'partner-more' ? 'partner_more_opened' : 'partner_offer_opened', { partner_id: id, place: el.getAttribute('data-place') || null, opening: openingOn(partnerById(id)) });
          // 0.78: once it is open, the link is brought into sight
          if (act === 'partner-offer-open' && linkFirst()) setTimeout(function () { offerReveal(dt); }, 60);
        }
        break;
      }
      case 'partner-stand': {
        // 0.78 the question above the offers: the answer stays on the device, and every copy on the page is drawn again in place
        var sv = el.getAttribute('data-v'), sBox = el.closest('.stand');
        // 0.89: another answer, and the reminder that hung on the old one goes
        if (disRemClear()) track('discharge_reminder_off', { place: el.getAttribute('data-place') || null, by: 'answer_changed' });
        if (sv === 'undo') { standPrev = S.stand ? S.stand.a : standPrev; S.stand = null; }
        else if (optById(ST.options, sv)) {
          S.stand = { a: sv, fear: null, when: null, day: dayKey() };
          track('partner_stand_answered', { answer: sv, place: el.getAttribute('data-place') || null, prev: standPrev, lessons_done: doneCount(), $set: { partner_stand: sv } });
          standPrev = null;
        } else break;
        save(); sfx.pair(); standRedraw(sBox);
        break;
      }
      case 'partner-stand-fear': case 'partner-stand-when': {
        var fv = el.getAttribute('data-v'), isFear = act === 'partner-stand-fear', fBox = el.closest('.stand');
        if (!S.stand || !optById(isFear ? ST.afraid && ST.afraid.options : ST.later && ST.later.options, fv)) break;
        if (isFear) S.stand.fear = fv; else { if (S.stand.when !== fv && disRemClear()) track('discharge_reminder_off', { place: el.getAttribute('data-place') || null, by: 'answer_changed' }); S.stand.when = fv; }
        save();
        track(isFear ? 'partner_fear_answered' : 'partner_when_answered', { answer: fv, place: el.getAttribute('data-place') || null, $set: isFear ? { partner_fear: fv } : { partner_when: fv } });
        sfx.tap(); standRedraw(fBox);
        break;
      }
      case 'partner-stand-amount': {
        var ab = el.getAttribute('data-v'), aBox = el.closest('.stand');
        if (!S.stand || S.amount.stand || (ab !== 'skip' && !optById(CFG.investAmountBands, ab))) break;
        S.amount.stand = ab; save();
        var sa = { from: 'stand', place: el.getAttribute('data-place') || null, stand: S.stand.a, band: ab, skipped: ab === 'skip' };
        if (ab !== 'skip') sa.$set = { invest_amount: ab };
        track('invest_amount', sa);
        sfx.tap(); standRedraw(aBox);
        break;
      }
      case 'discharge-remind': {
        var rv = el.getAttribute('data-v'), rBox = el.closest('.stand'), rPlace = el.getAttribute('data-place') || null, known = rv === 'yes' ? disRemKnown() : null;
        if (rv === 'off') { disRemClear(); disRemOwn = true; track('discharge_reminder_off', { place: rPlace, by: 'button' }); }
        else {
          track('discharge_reminder_answered', { answer: rv === 'yes' ? 'yes' : 'no', known: !!known, place: rPlace });
          if (rv === 'no') { S.disRem = { no: true }; save(); }
          else if (known) disRemSet(known, true, rPlace);
          else disRemPick = 9;
        }
        sfx.tap(); standRedraw(rBox);
        break;
      }
      case 'discharge-month': {
        var mv = el.getAttribute('data-v'), mBox = el.closest('.stand');
        if (!disRemPick) break; // a second tap on a month that was already chosen
        if (mv === 'more') disRemPick = Math.min(36, disRemPick + 9);
        else disRemSet(mv, false, el.getAttribute('data-place') || null);
        sfx.tap(); standRedraw(mBox);
        // the long list is gone: keep the answer on the screen
        if (mv !== 'more') Array.prototype.forEach.call(document.querySelectorAll('.stand[data-place="' + mBox.getAttribute('data-place') + '"] .stand-date'), function (b) {
          var t = b.getBoundingClientRect();
          if (t.height && (t.top < 70 || t.bottom > innerHeight - 110)) b.scrollIntoView({ block: 'center' });
        });
        break;
      }
      case 'home-offer': sfx.tap(); homeOfferOpen(el.getAttribute('data-from')); break;
      case 'home-offer-hide': homeOfferHide(); track('partner_home_hidden', {}); render(); break;
      case 'partner-help':
        // the link itself opens WhatsApp; this only counts it
        track('partner_help_tapped', { from: el.getAttribute('data-from') || null, partner_id: S.ptap ? S.ptap.id : null, stand: S.stand ? S.stand.a : null });
        flush();
        break;
      case 'partner-follow': sfx.pair(); followAnswer(el.getAttribute('data-v')); break;
      case 'partner-follow-where': sfx.tap(); followWhere(el.getAttribute('data-v')); break;
      case 'partner-check': {
        // the self-check before the link: redraw only this block, so an open tray and the scroll stay as they are
        var pc = partnerById(id), v = el.getAttribute('data-v'), gate = el.closest('.offer-gate');
        if (!pc || !pc.offer || !gate) break;
        if (v === 'undo') delete offerCheckAns[id]; else offerCheckAns[id] = v === 'yes' ? 'yes' : 'no';
        if (v !== 'undo') track('partner_selfcheck', { partner_id: id, answer: offerCheckAns[id], place: el.getAttribute('data-place') || null });
        sfx.pair();
        gate.outerHTML = offerGate(pc, el.getAttribute('data-option'), el.getAttribute('data-place'));
        break;
      }
      case 'reset':
        openSheet('<h3>לאפס את כל ההתקדמות?</h3><p class="lead">הנקודות, הרצף, השיעורים והמשימות יימחקו מהמכשיר הזה.</p>' +
          '<div class="row"><button class="btn ghost" data-act="close-sheet">ביטול</button><button class="btn bad" data-act="reset-confirm">לאפס</button></div>');
        break;
      case 'reset-confirm': {
        var uid = S.uid, team = S.team, soc = S.social;
        if (S.reminder && S.reminder.on) disableReminder('reset');
        closeSheet(true); S = freshState(); S.uid = uid; S.team = team; S.social = soc; session = null;
        applySkin();
        track('progress_reset', {});
        save(); indexContent(); migrateContent(); setView('home');
        break;
      }
    }
  }

  function onInput(e) {
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'tool-num') { toolTyped(e.target, false); return; }
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'tm-time') { tmOtherTyped(e.target); return; }
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'tool-range') { leftRanged(e.target, false); return; }
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'grant-range') { grantRanged(e.target, false); return; }
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'grow-range') { storyScrub(e.target); return; }
    if (e.target.getAttribute && e.target.getAttribute('data-act') === 'grow-guess-range') { guessMoved(e.target); return; }
    if (e.target.classList && e.target.classList.contains('num') && session) {
      var st = step();
      st.input = e.target.value;
      var btn = root.querySelector('[data-act="check"]');
      if (btn) btn.disabled = st.input.trim() === '';
    }
  }

  function onKey(e) {
    if (tour && tourKey(e)) return;
    if (e.key === 'Escape' && sheetOpen) { closeSheet(); return; }
    if (e.key === 'Enter' && e.target.getAttribute && e.target.getAttribute('data-act') === 'tool-num') { e.preventDefault(); e.target.blur(); return; }
    if (e.key === 'Enter' && sheetOpen && e.target.closest && e.target.closest('.soc-form') && e.target.tagName === 'INPUT') {
      e.preventDefault();
      var go = document.querySelector('#sheet .soc-form .btn:not(.text)');
      if (go && !go.disabled) go.click();
      return;
    }
    if (view !== 'lesson' || !session || sheetOpen) return;
    if (session.opening) { if (e.key === 'Enter' && !e.target.closest('button, a')) { e.preventDefault(); openGo(); } return; }
    var st = step();
    var typing = e.target.classList && e.target.classList.contains('num');
    if (st.kind === 'q' && !st.checked && st.order && /^[1-4]$/.test(e.key) && !typing) {
      var pos = +e.key - 1;
      if (pos < st.order.length) { st.sel = st.order[pos]; render(); }
    } else if (e.key === 'Enter' && (typing || !e.target.closest('button, a'))) {
      e.preventDefault();
      if (st.kind === 'screen' || st.checked) { session.via = 'key'; next(); } else check();
    }
  }

  // ---------- 0.42: swipe to the next step ----------
  // Jonathan's playtest (24.11): people who live in TikTok and Instagram swipe. A sideways swipe on a card, or on a question
  // after its answer was checked, goes on to the next step, either way (no guessing which side is "forward" in RTL);
  // the card follows the finger and flies out to that side. "אחורה" stays a button. Before an answer was checked the card
  // only stretches a little and springs back, and the check button nudges.
  var SWIPED_KEY = 'dribit.swiped.v1', SWIPE_HINT_KEY = 'dribit.swipeHint.v1';
  var sw = null;
  function swiped() { try { return !!localStorage.getItem(SWIPED_KEY); } catch (e) { return true; } }
  function swipeHint() {
    if (swiped()) return '';
    var n = 0;
    try { n = +localStorage.getItem(SWIPE_HINT_KEY) || 0; } catch (e) { return ''; }
    if (session.shownIdx !== session.idx) { n++; try { localStorage.setItem(SWIPE_HINT_KEY, String(n)); } catch (e) { /* ignore */ } }
    if (n > 6) return ''; // the first 6 cards ever
    return '<div class="swipe-hint" aria-hidden="true"><i>' + ICON.swipe + '</i><span>אפשר גם להחליק הצידה</span></div>';
  }
  function swipeCan() {
    var st = session && step();
    return !!st && (st.kind === 'screen' ? !growLocked(st) : st.checked);
  }
  function swipeStart(e) {
    sw = null;
    if (view !== 'lesson' || !session || sheetOpen || tour || !e.touches || e.touches.length !== 1) return;
    var t = e.target;
    if (t.closest && (t.closest('input, textarea, select, .calc-screen, .match, .order-pool, .order-slots') || !t.closest('.player'))) return;
    var stage = root.querySelector('.player .stage');
    if (!stage) return;
    sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, axis: null, stage: stage, can: swipeCan(), idx: session.idx };
  }
  function swipeMove(e) {
    if (!sw || !e.touches || !e.touches.length) return;
    var dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (!sw.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      sw.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (sw.axis === 'x') sw.stage.classList.add('dragging');
    }
    if (sw.axis !== 'x') return;
    if (e.cancelable) e.preventDefault(); // no page scroll while the card moves
    sw.dx = dx;
    var shown = sw.can ? dx : dx * 0.22 / (1 + Math.abs(dx) / 300); // not yet: a short, stiff stretch
    if (!reducedMotion()) {
      sw.stage.style.transform = 'translateX(' + shown + 'px) rotate(' + (shown / 60) + 'deg)';
      sw.stage.style.opacity = sw.can ? String(Math.max(0.35, 1 - Math.abs(dx) / 500)) : '';
    }
  }
  function swipeEnd() {
    var g = sw;
    sw = null;
    if (!g || g.axis !== 'x') return;
    var dx = g.dx, v = Math.abs(dx) / Math.max(1, Date.now() - g.t), far = Math.abs(dx) > 70 || (Math.abs(dx) > 35 && v > 0.45);
    var stage = g.stage;
    stage.classList.remove('dragging');
    if (!far || !g.can || !session || session.idx !== g.idx) {
      stage.style.transform = ''; stage.style.opacity = '';
      if (far && !g.can) { // the answer is not checked yet: show where to go
        var btn = root.querySelector('.player-foot .btn, .player-foot .hint');
        if (btn) { btn.classList.remove('nudge-x'); void btn.offsetWidth; btn.classList.add('nudge-x'); }
      }
      return;
    }
    try { localStorage.setItem(SWIPED_KEY, dayKey()); } catch (e) { /* ignore */ }
    session.via = 'swipe';
    sfx.tap();
    var go = function () {
      if (!session || view !== 'lesson' || session.idx !== g.idx) return;
      session.swipeSide = dx > 0 ? 'l' : 'r'; // flew out to the right: the next one comes in from the left
      next();
    };
    if (reducedMotion()) { go(); return; }
    stage.classList.add('fly');
    stage.style.transform = 'translateX(' + (dx > 0 ? 1 : -1) * (window.innerWidth * 0.9) + 'px) rotate(' + (dx > 0 ? 8 : -8) + 'deg)';
    stage.style.opacity = '0';
    setTimeout(go, 170);
  }

  // ---------- 0.71.4: swipe sideways to go back ----------
  // Jonathan (25.12): "אם אני בתוך מסך כלשהו, ואני מחליק הצידה, אז זה עושה לי אחורה". Any screen above home follows the
  // finger and goes back to the one before it, and an open sheet closes; either side works, like the lesson's swipe. Not in
  // a lesson, a simulation or the done screen (a swipe there goes on, or would throw the screen away), and not from
  // something that uses a sideways drag itself. In a browser the outer edge is the phone's own back gesture (onPop).
  var bk = null;
  function backTo() { return view === 'group' ? 'friends' : view === 'lesson' || view === 'done' || view === 'sim' || view === 'home' ? null : 'home'; }
  function dragsSideways(t, end) {
    for (var el = t; el && el.nodeType === 1 && el !== end; el = el.parentNode) {
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
  }
  // while the screen moves, the part outside the phone's edge must not make the page wider (the bars would shift along)
  function backClip(on) { document.documentElement.classList.toggle('backing', on); }
  function backStart(e) {
    bk = null;
    if (!e.touches || e.touches.length !== 1 || tour || !inApp()) return;
    var t = e.target, x = e.touches[0].clientX;
    if (!t.closest || t.closest('input, textarea, select')) return;
    if (!IS_NATIVE && (x < 24 || x > window.innerWidth - 24)) return;
    var el = sheetOpen ? document.querySelector('#sheet .sheet') : backTo() ? root.querySelector('main.screen, .notes') : null;
    if (!el || (sheetOpen && !t.closest('#sheet')) || dragsSideways(t, el)) return;
    bk = { x: x, y: e.touches[0].clientY, t: Date.now(), dx: 0, axis: null, el: el, sheet: sheetOpen, view: view };
  }
  function backMove(e) {
    if (!bk || !e.touches) return;
    if (e.touches.length !== 1) { backReset(); return; }
    var dx = e.touches[0].clientX - bk.x, dy = e.touches[0].clientY - bk.y;
    if (!bk.axis) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.5) { bk = null; return; } // an ordinary scroll
      bk.axis = 'x';
      bk.el.style.animation = 'none'; bk.el.style.transition = 'none';
      backClip(true);
    }
    if (e.cancelable) e.preventDefault();
    bk.dx = dx;
    if (!reducedMotion()) { bk.el.style.transform = 'translateX(' + dx + 'px)'; bk.el.style.opacity = String(Math.max(0.4, 1 - Math.abs(dx) / 600)); }
  }
  // not far enough, a second finger, or the phone took the gesture: the screen slides back into place
  function backReset() {
    var g = bk; bk = null;
    if (!g || !g.axis) return;
    g.el.style.transition = 'transform .2s ease, opacity .2s ease';
    g.el.style.transform = ''; g.el.style.opacity = '';
    setTimeout(function () { g.el.style.transition = ''; if (!bk) backClip(false); }, 220);
  }
  function backEnd() {
    var g = bk;
    if (!g || !g.axis) { bk = null; return; }
    var far = Math.abs(g.dx), v = far / Math.max(1, Date.now() - g.t);
    if (!(far > 90 || (far > 45 && v > 0.45)) || view !== g.view || sheetOpen !== g.sheet) { backReset(); return; }
    bk = null;
    var go = function () {
      backClip(false);
      if (view !== g.view || sheetOpen !== g.sheet || !g.el.isConnected) return;
      lastAct = 'swipe-back'; lastActAt = Date.now();
      track('swipe_back', { from: g.sheet ? 'sheet' : g.view });
      if (g.sheet) { closeSheet(); return; }
      var to = backTo();
      if (!to) return;
      if (g.view === 'notes') notesId = null;
      setView(to);
      if (to === 'friends') socOpenFriends();
    };
    if (reducedMotion()) { go(); return; }
    g.el.style.transition = 'transform .15s ease-in, opacity .15s ease-in';
    g.el.style.transform = 'translateX(' + (g.dx > 0 ? 1 : -1) * window.innerWidth + 'px)';
    g.el.style.opacity = '0';
    setTimeout(go, 150);
  }

  var hiddenAt = 0, swCheckedAt = 0;
  function markHidden() {
    if (hiddenAt) return;
    hiddenAt = Date.now();
  }
  // 0.41: each time the app goes to the background: how long this stretch and the whole visit were, and what was done
  function sessionHidden(how) {
    cameBackSend(); // 0.79.2: put away within the first seconds of a return: send what is known
    if (!SESS || !SESS.shownAt) return;
    var stretch = Date.now() - SESS.shownAt;
    SESS.visibleMs += stretch; SESS.shownAt = 0;
    sessionTouch();
    var inLesson = view === 'lesson' && session;
    track('app_hidden', { how: how, visible_sec: Math.round(stretch / 1000), session_sec: sessionSec(), screens_in_session: SESS.screens,
      lessons_started_in_session: SESS.lessons, lessons_done_in_session: SESS.done, answers_in_session: SESS.answers, wrong_in_session: SESS.wrong,
      practice_in_session: SESS.practice, in_lesson: !!inLesson, lesson_id: inLesson && session.lesson ? session.lesson.id : null,
      step_index: inLesson ? session.idx : null, step_count: inLesson ? stepCount() : null, sheet: sheetInfo ? sheetInfo.by : null,
      // 0.69.1: where this person was the last time the app went away, kept on the person, so "the people who did not
      // come back: where were they when they left" is one table (last_seen_* on the person, not a search through events)
      $set: lastSeen(inLesson) });
  }
  function lastSeen(inLesson) {
    var st = null, l = inLesson ? session.lesson : null;
    try { st = inLesson ? step() : null; } catch (e) { st = null; }
    return { last_seen_view: root ? screenName() : view, last_seen_in_lesson: !!inLesson, last_seen_lesson_id: l ? l.id : null,
      last_seen_step_index: inLesson ? session.idx : null, last_seen_step_count: inLesson ? stepCount() : null,
      last_seen_step_kind: st ? (st.kind === 'screen' ? 'screen' : 'question') : null, last_seen_sheet: sheetInfo ? sheetInfo.by : null,
      last_seen_day_n: isDayKey(S.firstDay) ? daysBetween(S.firstDay, dayKey()) : null, last_seen_lessons_done: DATA ? doneCount() : null,
      last_seen_at_version: CFG.version };
  }
  function onHidden() {
    markHidden();
    sessionHidden('hidden');
    startLeft('hidden');
    if (view === 'lesson' && session) {
      clockStop();
      snapshot();
      if (session.mode === 'lesson' && !session.held) track('lesson_paused', { lesson_id: session.lesson.id, step_index: session.idx, step_count: stepCount(),
        question_id: step() && step().q ? step().q.id : null, lesson_sec: Math.round(elapsed() / 1000), wrong_so_far: session.wrong || 0 });
    }
    placeSave();
    fbdOut('יציאה מהאפליקציה', 'hide'); // 0.84
    flush();
  }
  function sheetHasText() {
    var t = document.querySelectorAll('#sheet textarea:not([readonly])');
    for (var i = 0; i < t.length; i++) if (t[i].value && t[i].value.trim()) return true;
    return false;
  }
  function onShown() {
    // back on the first screen after leaving it: count the time again from now
    if (startEnded && startAt && view !== 'lesson' && (!S.onboarded || !doneCount())) { startEnded = false; startAt = 0; startShown(); }
    // 0.76: back on a first question that nothing was done on yet: the same count again
    else if (startEnded && startAt && heldOn()) { startEnded = false; startAt = 0; session.heldAt = Date.now(); startShown(); }
    var away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    placeClear();
    sheetWake();
    if (SESS && !SESS.shownAt) { SESS.shownAt = Date.now(); sessionTouch(); }
    partnerBack(); // 0.53: back from a partner's page
    if (away >= OPEN_AWAY_MS) {
      newOpen();
      sessionNew('resume');
      lastScreen = null; // the first screen of the new visit counts as a screen view
      // 0.19.3: an app kept in memory (an iPhone home-screen app, a tab left open) never reloads, so coming back to it
      // the next day sent nothing and the return was missing from Retention. Back after 10 minutes is a new open.
      track('app_opened', { returning: S.onboarded, lessons_done: doneCount(), xp: S.xp, streak: currentStreak(), source: 'resume', away_min: Math.round(away / 60000),
        push_permission: notifPermission(), has_lesson_in_progress: !!S.inProgress, $set: openSet() });
      markActiveDay('resume');
      socQuiet(false);
    }
    checkForUpdate();
    if (S.onboarded) checkStreakBreak();
    // back after a while: start on home, like a fresh open (an iPhone app kept in memory never reloads by itself).
    // An unfinished lesson waits in the "להמשיך" card. Up to AWAY_HOME_MS every screen stays as it was left, and a
    // sheet with typed text is never thrown away.
    var limit = AWAY_HOME_MS;
    if (sheetOpen && sheetHasText()) limit = Infinity;
    if (away >= limit && inApp() && (view !== 'home' || sheetOpen)) {
      if (view === 'lesson' && session) leaveSession('away');
      else if (view === 'done') session = null;
      else if (view === 'sim') simLeave('away');
      else if (view === 'land') landLeft('away');
      else if (view === 'status') chainPending = false;
      setView('home');
    }
    else if (view === 'lesson' && session) clockStart();
    else if (view === 'home' && !sheetOpen) {
      if (pendingReload && !pushBusy) { reloadForUpdate(); return; } // a new version arrived while a sheet was open
      render(); // a new day may have started
      maybeAsk();
    }
    // 0.60 (E21): back on a later day in an app that was kept in memory
    if (retPending) { if (view === 'home' && !sheetOpen && !tour) { retPending.resume = true; returnLand(); } else retPending = null; }
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') onHidden(); else onShown();
  }
  // a page restored from the back-forward cache may skip visibilitychange; pagehide already set hiddenAt
  function onPageShow(e) {
    if (e && e.persisted && hiddenAt && document.visibilityState !== 'hidden') onShown();
  }
  // the browser looks for a new version only when the app is opened from scratch; an app resumed from memory
  // has to ask (at most once a minute). A new version then comes in at the next screen change (see registerSW).
  function checkForUpdate() {
    if (IN_FRAME || !('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
    if (Date.now() - swCheckedAt < 60 * 1000) return;
    swCheckedAt = Date.now();
    try {
      navigator.serviceWorker.getRegistration().then(function (r) { if (r) return r.update(); }).catch(function () { /* offline */ });
    } catch (e) { /* ignore */ }
  }

  // the one-time sheet for people who used the app before 0.9: what points are for now, and what they already got
  function daysOffIntro() {
    S.offIntroSeen = true; save();
    var k = S.offRetro || 0;
    track('days_off_intro_seen', { retro_days: k, held: S.daysOff });
    openSheet('<div class="eyebrow">חדש ב' + esc(CFG.appName) + '</div><h3>עכשיו יש לנקודות תפקיד</h3>' +
      '<p class="chain">נקודות ← שלב חדש ← יום חופש לרצף</p>' +
      '<p class="lead">כל שלב חדש נותן יום חופש לרצף: יום בלי שיעור שהרצף לא נשבר בו' + minStreakNote() + '. ' +
        (S.status === 'civ' ? 'מבחן, משמרת, טיול?' : 'שמירה, שטח, בסיס סגור?') + ' הוא נכנס לבד.</p>' +
      '<p class="lead off-line">' + ICON.dayoff + '<span><b>' + (k === 0 ? 'יום החופש הראשון לרצף מחכה לך בשלב 2.'
        : k === 1 ? 'על השלבים שכבר עברת קיבלת יום חופש אחד לרצף.'
        : 'על השלבים שכבר עברת קיבלת ' + k + ' ימי חופש לרצף' + (k >= DO.maxHeld ? ', המקסימום שאפשר לשמור.' : '.')) + '</b> ימי החופש שומרים על הרצף מהיום והלאה.</span></p>' +
      '<p class="fine">לשלבים כבר אין שמות של סכומי כסף. זה אף פעם לא היה כסף שלך, רק שם של שלב.</p>' +
      (DO.invite ? '<p class="fine">עוד יום חופש לרצף: משתפים קישור לחבר, פעם בשבוע.' + (DO.friendGift ? ' חבר חדש מקבל ' + DO.friendGift + ' ימי חופש.' : '') + '</p>' : '') +
      '<button class="btn" data-act="close-sheet">מעולה</button>');
  }

  // 0.40: ?pu= is the anonymous id a person had inside Instagram's or TikTok's browser (browserUrl). A browser that
  // opens for the first time continues with it, before its first event; anywhere else it only leaves the address.
  function adoptUid() {
    var m = /[?&]pu=([0-9a-f]{24})(?=&|$)/.exec(location.search || '');
    if (!m) return;
    try {
      var rest = (location.search || '').replace(/^\?/, '').split('&').filter(function (x) { return x && !/^pu=/.test(x); }).join('&');
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    } catch (e) { /* ignore */ }
    if (FRESH_LOAD && !IN_APP_BROWSER && !IS_NATIVE && !hasProgress() && OPEN_SOURCE === 'inapp_exit') { S.uid = m[1]; save(); }
  }
  // 0.40 (the fault check of 21.11: nothing reported a broken screen): a JavaScript error reaches the usage data with
  // its message and place only, at most 5 in one open
  var errSent = 0;
  function reportError(kind, msg, file, line, col) {
    if (errSent >= 5) return;
    errSent++;
    try {
      track('app_error', { kind: kind, message: String(msg || '').slice(0, 160), file: String(file || '').split('/').pop().split('?')[0].slice(0, 40),
        line: +line || null, col: +col || null, view: view, lessons_done: DATA ? doneCount() : null });
    } catch (e) { /* never an error about an error */ }
  }
  window.addEventListener('error', function (e) { if (e && e.message) reportError('error', e.message, e.filename, e.lineno, e.colno); });
  window.addEventListener('unhandledrejection', function (e) { var r = e && e.reason; reportError('promise', r && r.message ? r.message : r, r && r.fileName, r && r.lineNumber, r && r.columnNumber); });

  function boot(data) {
    DATA = data;
    adoptUid();
    sessionStart();
    indexContent();
    migrateContent();
    root = document.getElementById('app');
    document.documentElement.lang = 'he';
    document.documentElement.dir = 'rtl';
    document.addEventListener('pointerdown', pressDown, { capture: true, passive: true });
    document.addEventListener('pointerup', pressUp, { capture: true, passive: true });
    document.addEventListener('pointercancel', pressCancel, { capture: true, passive: true });
    document.addEventListener('click', pressClick, true);
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', function (e) {
      var ca = e.target.getAttribute && e.target.getAttribute('data-act');
      if (ca === 'tool-num') toolTyped(e.target, true);
      else if (ca === 'tm-time') tmOtherTyped(e.target);
      else if (ca === 'tool-range') leftRanged(e.target, true);
      else if (ca === 'grant-range') grantRanged(e.target, true);
      // 0.49: the enlistment month and year are plain <select>s (the phone's own wheel)
      else if (ca === 'tool-sel' && e.target.getAttribute('data-id') === 'left' && /^(ed|em|ey)$/.test(e.target.getAttribute('data-k') || '')) {
        var sk = e.target.getAttribute('data-k'), sv = +e.target.value || null;
        toolSet('left', function (c) { c[sk] = sv; });
      }
    });
    // 0.19 (Daniel: "שאי אפשר יהיה להעתיק טקסט"): no selecting, copying or long-press menu outside the boxes people type
    // in (the transfer code and the message to copy by hand stay copyable). styles.css turns off selection too.
    var typingBox = function (t) { return !!(t && t.closest && t.closest('input, textarea')); };
    ['copy', 'cut', 'selectstart', 'contextmenu', 'dragstart'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { if (!typingBox(e.target)) e.preventDefault(); });
    });
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', growDown, { passive: true });
    document.addEventListener('pointermove', growMove, { passive: true });
    ['pointerup', 'pointercancel', 'blur'].forEach(function (ev) { window.addEventListener(ev, growUp, { passive: true }); });
    document.addEventListener('touchstart', swipeStart, { passive: true });
    document.addEventListener('touchmove', swipeMove, { passive: false });
    document.addEventListener('touchstart', sheetTouchStart, { passive: true });
    document.addEventListener('touchmove', sheetTouchMove, { passive: false });
    document.addEventListener('touchend', swipeEnd, { passive: true });
    document.addEventListener('touchcancel', swipeEnd, { passive: true });
    document.addEventListener('touchstart', backStart, { passive: true });
    document.addEventListener('touchmove', backMove, { passive: false });
    document.addEventListener('touchend', backEnd, { passive: true });
    document.addEventListener('touchcancel', backReset, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerdown', function () { lastTouchAt = Date.now(); if (onStartScreen()) startTaps++; }, { capture: true, passive: true });
    // no pinch zoom (Jonathan, 18.10): iPhone ignores user-scalable=no in the viewport, so the gesture is stopped here
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) {
      document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
    });
    if (HIST) {
      try { history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }
      histReplace({ view: 'home' });
      window.addEventListener('popstate', onPop);
    }
    window.addEventListener('pagehide', function () { markHidden(); sessionHidden('pagehide'); fbdOut('יציאה מהאפליקציה', 'hide'); startLeft('pagehide'); if (view === 'lesson') { clockStop(); snapshot(); } placeSave(); flush(); });
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', flush);
    setInterval(enTick, 1000); // 0.14: battery countdowns
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; });
    if (IS_NATIVE) {
      window.addEventListener('dribitnative', function (e) { if (e.detail && (e.detail.type === 'notification_open' || e.detail.type === 'place_open')) nativeReminderTapped(); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { nativeReminderSync(); if (phoneSent['widget.set']) phoneSent['widget.set'] = null; phoneSoon(); } else { phoneSync(); quietPlan('hidden'); } }); // coming back asks again: a widget may have been added meanwhile. 0.79: leaving brings the quiet message's words up to date
    }
    window.addEventListener('appinstalled', function () { track('app_installed', { method: 'appinstalled' }); S.installHidden = true; S.installSeen = true; save(); if (view === 'home') render(); });
    // iOS starts audio only from a touch
    // wake the audio up on the first touch, so the first right answer sounds at once (0.59: also mouse and keys, and keep
    // trying until it is really running: on iPhone a touch that only starts a scroll may not count)
    var UNLOCK = ['touchstart', 'touchend', 'pointerdown', 'keydown'];
    var unlock = function () {
      if (!S.sound) return;
      var a = audio();
      if (a && a.state === 'running') UNLOCK.forEach(function (e) { document.removeEventListener(e, unlock, true); });
    };
    UNLOCK.forEach(function (e) { document.addEventListener(e, unlock, { passive: true, capture: true }); });
    // 0.28.1: ?team=1 marks this device as a team device (?team=0 undoes it); the parameter then leaves the address,
    // so a link copied from here does not carry it
    var teamIn = /[?&]team=([01])(?=&|$)/.exec(location.search || '');
    if (teamIn) {
      var teamOn = teamIn[1] === '1', teamChanged = setTeam(teamOn, 'link');
      try {
        var rest = (location.search || '').replace(/^\?/, '').split('&').filter(function (x) { return x && !/^team=/.test(x); }).join('&');
        history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
      } catch (e) { /* ignore */ }
      if (teamChanged || teamOn) setTimeout(function () {
        toast(teamOn ? ICON.check + '<b>מכשיר צוות</b><span>לא נספר בנתונים, והכול פתוח: שיעורים, כלים, צבעים, תיק מסחר וסוללה</span>' : '<b>הסימון בוטל</b><span>המכשיר נספר שוב בנתונים</span>', 'info', 3500);
      }, 600);
    }
    // 0.50: the link fields and the source are settled before the first event of this open (app_installed, deep_link_opened)
    if (OPEN_REF && !S.ref) { S.ref = OPEN_REF; save(); }
    // 0.31: a friend's personal link (?r=) counts only on a fresh device; a group link (?g=) waits for lesson 1 on any device
    if (socOn() && OPEN.r && !S.social.token && !hasProgress()) {
      S.social.from = OPEN.r;
      if (DO.enabled && DO.friendGift && !S.giftPending && !S.giftGot) S.giftPending = true;
      save();
    }
    if (socOn() && OPEN.g && !S.social.groups.some(function (x) { return x.code === OPEN.g; })) { S.social.group = OPEN.g; save(); }
    // a friend's invite link on a fresh device: the gift waits for the first lesson (nothing for someone with progress)
    if (DO.enabled && DO.friendGift && (OPEN_REF === 'share' || grantShareRef(OPEN_REF)) && !S.giftPending && !S.giftGot && !S.xp && !doneCount()) { S.giftPending = true; save(); }
    acqInit(FRESH_LOAD || (!hasProgress() && !S.onboarded)); // 0.50: where this person came from, kept from the first open
    checkStreakBreak();
    // iPhone has no appinstalled event: the first open from the home-screen icon is the install
    if (isStandalone() && !S.installSeen) {
      S.installSeen = true; S.installHidden = true; save();
      track('app_installed', { method: IS_NATIVE ? 'ios_app_store' : IS_IOS ? 'ios_first_standalone_open' : 'first_standalone_open', imported: !!S.importedAt });
    }
    // 0.30: ?go=<name> (config.deepLinks) opens that lesson's card; the parameter then leaves the address, like ?team=
    if (OPEN.go) {
      var goId = CFG.deepLinks && Object.prototype.hasOwnProperty.call(CFG.deepLinks, OPEN.go) ? CFG.deepLinks[OPEN.go] : null;
      if (goId && shown(BY_ID[goId])) { JUMP = goId; GO = OPEN.go; }
      try {
        var restGo = (location.search || '').replace(/^\?/, '').split('&').filter(function (x) { return x && !/^go=/.test(x); }).join('&');
        history.replaceState(history.state, '', location.pathname + (restGo ? '?' + restGo : '') + location.hash);
      } catch (e) { /* ignore */ }
      track('deep_link_opened', { go: OPEN.go, lesson_id: JUMP, known: !!JUMP, returning: S.onboarded, lessons_done: doneCount(), done_before: JUMP ? isDone(JUMP) : null });
    }
    track('app_opened', {
      returning: S.onboarded, lessons_done: doneCount(), xp: S.xp, streak: currentStreak(), source: OPEN_SOURCE, ref: OPEN_REF, kind: OPEN_KIND, landing_id: OPEN.lp, go: GO,
      friend_link: !!OPEN.r, group_link: !!OPEN.g,
      reminders: !!(S.reminder && S.reminder.on), days_off: S.daysOff, learned_days_7: learned7(),
      // 0.41: how long the app took to show (slow loads lose people), where the visit came from, the phone's settings
      load_ms: loadMs(), $referrer: refDomain(REFERRER) ? REFERRER.split(/[?#]/)[0].split('/').slice(0, 3).join('/') : '$direct',
      $referring_domain: refDomain(REFERRER) || '$direct', fresh_device: FRESH_LOAD, dark_mode: darkMode(), time_zone: timeZone(), lang: navigator.language || null,
      push_permission: notifPermission(), has_lesson_in_progress: !!S.inProgress,
      $set: openSet(),
      $set_once: { first_day: S.firstDay, first_ref: S.ref || 'none', first_surface: surface(), first_app_version: CFG.version, first_source: OPEN_SOURCE,
        first_in_app: IN_APP, first_referring_domain: refDomain(REFERRER) || '$direct', first_os: UA.os, first_go: GO || 'none',
        first_acquisition_source: S.acq && !S.acq.back ? S.acq.s : undefined, first_utm_source: UTM.utm_source || undefined, first_utm_campaign: UTM.utm_campaign || undefined,
        first_utm_medium: UTM.utm_medium || undefined, first_utm_content: UTM.utm_content || undefined } // 0.53: the medium and the creative of the link
    });
    abAssigned(); // 0.90: exp_assigned for every test this device was drawn into (once per test)
    var place = placeRead(), placed = false;
    if (!RELOAD_KIND && !(place && place.mode === 'lesson')) abandonedCheck(); // 0.50: a lesson left in the middle on an earlier visit (a reload is the same visit)
    if (FRESH_LOAD && !hasProgress()) {
      // 0.41: a device that never had the app before (moving out of TikTok's or Instagram's browser keeps the same person)
      track('first_open', { source: OPEN_SOURCE, ref: OPEN_REF, landing_id: OPEN.lp, go: GO, friend_link: !!OPEN.r, group_link: !!OPEN.g,
        referring_domain: refDomain(REFERRER) || '$direct', moved_from_in_app: OPEN_SOURCE === 'inapp_exit' });
    }
    markActiveDay(OPEN_SOURCE);
    if (OPEN_SOURCE === 'push') { var tp0 = remTapProps('daily-' + dayKey()); tp0.app_open = false; tp0.kind = OPEN_KIND; track('push_clicked', tp0); }
    // the app opens on home, and an unfinished lesson waits in the "להמשיך" card at the top (Jonathan, 18.10), unless it
    // was put away a moment ago (0.71.3, placeBack below)
    if (S.inProgress && !(S.onboarded && restoreSession(S.inProgress))) { S.inProgress = null; save(); }
    // 0.19: progress carried from Safari in the home-screen icon's address (#i=, see carryProgress). Taken in only by the
    // installed app with nothing in it yet; anywhere else (a shared link, Safari itself) it is just removed from the address.
    // 0.33: progress from Instagram's or TikTok's built-in browser (#x= or ?x=, see openInBrowser): taken in by a browser
    // with nothing in it yet; never inside such an app (there the address keeps it for the move out)
    var exitIn = /^#x=(.+)$/.exec(location.hash || '') || /[?&]x=([^&#]+)/.exec(location.search || ''), exitCode = '';
    if (exitIn && !IN_APP_BROWSER) {
      try {
        var restX = (location.search || '').replace(/^\?/, '').split('&').filter(function (x) { return x && !/^x=/.test(x); }).join('&');
        history.replaceState(history.state, '', location.pathname + (restX ? '?' + restX : ''));
      } catch (e) { /* ignore */ }
      if (!hasProgress()) { try { exitCode = decodeURIComponent(exitIn[1]); } catch (e) { exitCode = ''; } }
      else track('progress_import_skipped', { source: 'in_app_browser', lessons_done: doneCount() });
      if (exitCode && !parseCode(exitCode).ok) { track('progress_imported', { ok: false, reason: parseCode(exitCode).reason, source: 'in_app_browser' }); exitCode = ''; }
    }
    var carryIn = /^#i=(.+)$/.exec(location.hash || ''), carryCode = '';
    if (carryIn) {
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* ignore */ }
      if (isStandalone() && !hasProgress()) { try { carryCode = decodeURIComponent(carryIn[1]); } catch (e) { carryCode = ''; } }
      if (carryCode && !parseCode(carryCode).ok) carryCode = '';
    }
    // 0.12: no popup in an open from a reminder. 0.21: the first open of the home-screen app with carried progress does
    // ask (it is where notifications can be turned on).
    if (OPEN_SOURCE === 'push') openAsked = true;
    // existing users meet days off once, over home; one sheet per open, so no toast that day (none can apply on update day)
    var showIntro = DO.enabled && !carryCode && !exitCode && S.onboarded && S.status && doneCount() && !S.offIntroSeen;
    if (showIntro) offToast = null;
    if (place && !carryCode && !exitCode) placed = placeBack(place);
    // 0.76: a device with nothing on it opens on
    // the first question of the first lesson. Home comes after it; whoever leaves in the middle meets home, with the
    // lesson waiting in "להמשיך", at the next open.
    var auto = !placed && !carryCode && !exitCode && firstOpenDue();
    if (!placed && !auto) render();
    if (carryCode) importProgress(carryCode, 'install');
    else if (exitCode) importProgress(exitCode, 'in_app_browser');
    carrySoon();
    autoEscape();
    // 0.71.2: a group link: the group comes before everything else in this open
    if (placed) { /* back on the screen the app was put away on: nothing over it */ }
    else if (auto) {
      openAsked = true; // nothing over home in this open
      autoOpening = true;
      startShown(); // the first question is this device's first screen: start_screen_shown, screen 'lesson'
      track('first_open_lesson', { lesson_id: currentLesson().id, source: OPEN_SOURCE, ref: OPEN_REF, native: IS_NATIVE });
      beginFirst('first_open');
      autoOpening = false;
      if (view !== 'lesson') render(); // the lesson did not open: home, as before
    }
    else if (OPEN.g && socOn() && view === 'home' && !sheetOpen && !carryCode && !exitCode && socLand(OPEN.g)) openAsked = true;
    // the lesson card of a ?go= link comes first: no popup over it in this open
    else if (JUMP && view === 'home' && !sheetOpen && !carryCode && !exitCode) { openAsked = true; previewSheet(JUMP, 'deep_link'); }
    // 0.58: a new person from a friend's calculator card ("ולך?") gets the calculator first, once, as the card promised
    else if (leftShareRef(OPEN_REF) && leftShareOn() && view === 'home' && !sheetOpen && !carryCode && !exitCode && !hasProgress() && !(S.tools.left && S.tools.left.done) &&
      toolInfo('left_at_discharge') && toolInfo('left_at_discharge').open) { openAsked = true; openTool('left_at_discharge', 'share_link'); }
    // 0.85: the same for a friend's grant ("ולך?"): the grant calculator first, once
    else if (grantShareRef(OPEN_REF) && grantShareOn() && view === 'home' && !sheetOpen && !carryCode && !exitCode && !hasProgress() && !(S.calc && S.calc.type)) { openAsked = true; calcSheet('share_link'); }
    // 0.60 (E16): the 'value' arm of the value-first test: the calculator before the first lesson, once
    else if (valueFirstDue() && view === 'home' && !sheetOpen && !carryCode && !exitCode) { openAsked = true; track('value_first_shown', { ref: OPEN_REF, source: OPEN_SOURCE }); openTool('left_at_discharge', 'value_first'); }
    else if (showIntro && view === 'home' && !sheetOpen) { openAsked = true; daysOffIntro(); }
    else if (OPEN_SOURCE !== 'push') { if (!(view === 'home' && !sheetOpen && returnLand())) maybeAsk(); } // 0.60 (E21)
    else { returnLand(); reminderLand(); }
    retPending = null;
    registerSW();
    syncPush();
    phoneSoon();
    socQuiet(false);
    fbdBoot(); // 0.84
    flush();
    window.DRIBIT_UP = true; // 0.76.1: the app is up (index.html: a version that never gets here is replaced as soon as a newer one is on the phone)
  }

  // 0.64: data/review.json (the review bank) rides on the lessons as data.review. It is optional: any failure = no bank.
  // 0.76.1: it is asked for together with the lessons, not after them (one round trip less before the first screen).
  var reviewAsk = window.REVIEW_DATA || (window.LESSONS_DATA && window.LESSONS_DATA.review) ? null
    : fetch('data/review.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  var withReview = function (data) {
    if (data && window.REVIEW_DATA && !data.review) data.review = window.REVIEW_DATA;
    if (!data || data.review || !reviewAsk) return data;
    return reviewAsk.then(function (rv) { data.review = rv; return data; });
  };
  if (window.LESSONS_DATA) Promise.resolve(withReview(window.LESSONS_DATA)).then(boot);
  else fetch('data/lessons.json').then(function (r) { return r.json(); }).then(withReview).then(boot).catch(function () {
    document.getElementById('app').innerHTML = '<p class="gutter" style="padding-block:40px">לא הצלחתי לטעון את השיעורים. בודקים חיבור לאינטרנט ופותחים שוב.</p>';
  });
})();
