const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

const initData = tg?.initData || '';
let personas = [];
let plans = [];
let currentUser = null;
let selectedGender = 'all';

const ageGateView = document.getElementById('ageGateView');
const mainView = document.getElementById('mainView');
const quotaPill = document.getElementById('quotaPill');
const personaGrid = document.getElementById('personaGrid');
const chatHeader = document.getElementById('chatHeader');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const chatError = document.getElementById('chatError');

// Live Voice Elements
const voiceOverlay = document.getElementById('voiceOverlay');
const voiceOrbWrap = document.getElementById('voiceOrbWrap');
const voiceAvatar = document.getElementById('voiceAvatar');
const voicePersonaName = document.getElementById('voicePersonaName');
const voiceStatus = document.getElementById('voiceStatus');
const voiceTranscript = document.getElementById('voiceTranscript');
const voiceMicBtn = document.getElementById('voiceMicBtn');

let liveCallActive = false;
let recognition = null;
let mediaRecorder = null;
let recordedChunks = [];
let isRecordingAudio = false;
let cachedVoices = [];

if ('speechSynthesis' in window) {
  cachedVoices = window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    cachedVoices = window.speechSynthesis.getVoices();
  };
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-telegram-init-data': initData,
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function updateQuotaUI(tokenBalance) {
  const formatted = Number(tokenBalance ?? 0).toLocaleString();
  quotaPill.textContent = `${formatted} ${t('tokensWord')}`;
  document.getElementById('remainingCount').textContent = formatted;
}

async function syncBalanceFromServer() {
  try {
    const me = await api('/api/me');
    if (me?.user) {
      currentUser = me.user;
      updateQuotaUI(currentUser.tokenBalance);
    }
  } catch {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentUser) {
    syncBalanceFromServer();
  }
});

function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.getElementById('discoverTab').classList.toggle('hidden', tabName !== 'discover');
  document.getElementById('chatTab').classList.toggle('hidden', tabName !== 'chat');
  document.getElementById('danceTab')?.classList.toggle('hidden', tabName !== 'dance');
  document.getElementById('plansTab').classList.toggle('hidden', tabName !== 'plans');
  document.getElementById('inviteTab').classList.toggle('hidden', tabName !== 'invite');
  if (currentUser) syncBalanceFromServer();
}

function escapeHtml(str) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function getActivePersona() {
  return personas.find((p) => p.id === currentUser?.activePersonaId) || personas[0];
}

const LANG_BCP47 = {
  en: 'en-US',
  ru: 'ru-RU',
  es: 'es-ES',
  hi: 'hi-IN',
  de: 'de-DE',
  ch: 'de-CH',
  ar: 'ar-SA',
};

const TRANSLATIONS = {
  en: {
    gateTitle: '18+ Age Verification',
    gateDesc: 'Lolabab features fictional 18+ AI personas for friendly social chat and live voice calls. Please confirm your date of birth to continue.',
    dobLabel: 'Date of Birth',
    termsText: 'I confirm I am 18+ and agree to friendly, non-explicit social chat rules.',
    verifyBtn: 'Verify & Enter',
    tabDiscover: 'Discover',
    tabChat: 'Chat',
    tabPlans: 'Plans',
    tabInvite: 'Invite',
    filterAll: 'All',
    filterGirls: 'Girls',
    filterBoys: 'Boys',
    chatPlaceholder: 'Say something...',
    sendBtn: 'Send',
    chatVoiceBtn: 'Chat & Voice',
    liveVoiceBtn: '🎙️ Live Voice',
    saleBannerTitle: '🔥 BIG SALE — UP TO 60% OFF',
    saleEndsIn: 'Flash offer ends in',
    limitedPill: 'LIMITED',
    monthlyTimerLabel: '🎁 Next +1,000 free monthly tokens in:',
    plansTitle: 'AI Token Packs',
    plansDesc: 'Top up your token balance with Telegram Stars to chat and use Live Voice with any 18+ persona.',
    inviteTitle: 'Invite Friends, Get Free Tokens',
    inviteDesc: 'Every friend who joins with your link gives both of you +250 tokens, plus you earn 20% of whatever pack they buy.',
    friendsInvited: 'Friends Invited',
    tokensLeft: 'Tokens Left',
    copyInviteBtn: 'Copy Invite Link',
    copiedBtn: 'Copied!',
    startVoiceBtn: '🎙️ Start Live Talk',
    endCallBtn: 'End Call',
    tokensWord: 'tokens',
    aiBadge: 'AI Persona • 18+',
    aiShortBadge: 'AI Persona',
    voiceTopTag: 'LIVE VOICE • AI PERSONA',
    voiceTapHint: 'Tap Mic to start talking',
    voiceLabel: 'Voice:',
    voiceSultry: 'Sultry & Intimate (Recommended)',
    voiceWarm: 'Warm & Soft',
    voicePlayful: 'Playful & Bright',
    quickPrompt1: "Hey! How's your day?",
    quickPrompt2: 'Tell me about yourself',
    greetingText: 'Hey {user}! I\'m {persona}. Say hi or tap Live Voice!',
    moodPlayful: '😜 Playful',
    moodCaring: '💛 Caring',
    moodFlirty: '😉 Flirty',
    moodAngry: '😤 Angry',
    moodDeep: '🌙 Deep',
    dailyClaimBtn: '🎁 Claim Daily Streak Bonus',
    memoryModalTitle: 'Saved Memories',
    memoryDesc: 'Facts remembered across chats. Add or remove anything anytime.',
    memoryPlaceholder: 'e.g. I work in tech, love sushi...',
    noMemories: 'No saved facts yet. Chat naturally or add one above!',
    bondLabel: '💖 Bond:',
    ptsLabel: 'pts',
    getTokensBtn: 'Get Tokens',
  },
  ru: {
    gateTitle: 'Проверка возраста 18+',
    gateDesc: 'Lolabab — это чат и голосовые звонки 18+ с ИИ-персонажами. Подтвердите дату рождения.',
    dobLabel: 'Дата рождения',
    termsText: 'Мне есть 18 лет, и я согласен с правилами дружеского общения без откровенного контента.',
    verifyBtn: 'Подтвердить и войти',
    tabDiscover: 'Анкеты',
    tabChat: 'Чат',
    tabPlans: 'Тарифы',
    tabInvite: 'Друзья',
    filterAll: 'Все',
    filterGirls: 'Девушки',
    filterBoys: 'Парни',
    chatPlaceholder: 'Напиши сообщение...',
    sendBtn: 'Отправить',
    chatVoiceBtn: 'Чат и голос',
    liveVoiceBtn: '🎙️ Голос',
    saleBannerTitle: '🔥 БОЛЬШАЯ РАСПРОДАЖА — ДО 60%',
    saleEndsIn: 'До конца акции:',
    limitedPill: 'АКЦИЯ',
    monthlyTimerLabel: '🎁 Следующие +1,000 токенов через:',
    plansTitle: 'Пакеты ИИ-токенов',
    plansDesc: 'Пополняйте баланс через Telegram Stars для чата и голосовых звонков.',
    inviteTitle: 'Пригласи друзей — получи токены',
    inviteDesc: 'За каждого друга +250 токенов обоим + 20% от его покупок!',
    friendsInvited: 'Приглашено друзей',
    tokensLeft: 'Осталось токенов',
    copyInviteBtn: 'Скопировать ссылку',
    copiedBtn: 'Скопировано!',
    startVoiceBtn: '🎙️ Начать разговор',
    endCallBtn: 'Завершить',
    tokensWord: 'токенов',
    aiBadge: 'ИИ Персона • 18+',
    aiShortBadge: 'ИИ Персона',
    voiceTopTag: 'ГОЛОС • ИИ ПЕРСОНА',
    voiceTapHint: 'Нажми микрофон, чтобы говорить',
    voiceLabel: 'Голос:',
    voiceSultry: 'Нежный и томный (Рекомендуем)',
    voiceWarm: 'Тёплый и мягкий',
    voicePlayful: 'Игривый и яркий',
    quickPrompt1: 'Привет! Как проходит день?',
    quickPrompt2: 'Расскажи о себе',
    greetingText: 'Привет, {user}! Я {persona}. Напиши мне или включи голос!',
    moodPlayful: '😜 Игривая',
    moodCaring: '💛 Заботливая',
    moodFlirty: '😉 Флирт',
    moodAngry: '😤 Злая',
    moodDeep: '🌙 По душам',
    dailyClaimBtn: '🎁 Забрать ежедневный бонус',
    memoryModalTitle: 'Сохранённая память',
    memoryDesc: 'Факты, которые персонаж помнит о тебе.',
    memoryPlaceholder: 'напр. Я дизайнер, люблю суши...',
    noMemories: 'Пока нет фактов. Просто общайся или добавь выше!',
    bondLabel: '💖 Связь:',
    ptsLabel: 'очк.',
    getTokensBtn: 'Купить токены',
  },
  es: {
    gateTitle: 'Verificación 18+',
    gateDesc: 'Lolabab ofrece personajes de IA 18+ para chatear y hablar por voz. Confirma tu fecha de nacimiento.',
    dobLabel: 'Fecha de nacimiento',
    termsText: 'Confirmo que tengo 18+ años y acepto las reglas de chat amigable.',
    verifyBtn: 'Verificar y entrar',
    tabDiscover: 'Descubrir',
    tabChat: 'Chat',
    tabPlans: 'Planes',
    tabInvite: 'Invitar',
    filterAll: 'Todos',
    filterGirls: 'Chicas',
    filterBoys: 'Chicos',
    chatPlaceholder: 'Escribe algo...',
    sendBtn: 'Enviar',
    chatVoiceBtn: 'Chat y Voz',
    liveVoiceBtn: '🎙️ Voz en vivo',
    saleBannerTitle: '🔥 GRAN OFERTA — HASTA 60% DTO',
    saleEndsIn: 'La oferta termina en',
    limitedPill: 'LIMITADO',
    monthlyTimerLabel: '🎁 Próximos +1,000 tokens gratis en:',
    plansTitle: 'Paquetes de Tokens IA',
    plansDesc: 'Recarga tu saldo con Telegram Stars para chatear y usar Voz en vivo.',
    inviteTitle: 'Invita amigos, gana tokens',
    inviteDesc: 'Cada amigo da +250 tokens a ambos, más el 20% de lo que compre.',
    friendsInvited: 'Amigos invitados',
    tokensLeft: 'Tokens disponibles',
    copyInviteBtn: 'Copiar enlace',
    copiedBtn: '¡Copiado!',
    startVoiceBtn: '🎙️ Hablar en vivo',
    endCallBtn: 'Colgar',
    tokensWord: 'tokens',
    aiBadge: 'Persona IA • 18+',
    aiShortBadge: 'Persona IA',
    voiceTopTag: 'VOZ EN VIVO • IA',
    voiceTapHint: 'Toca el micrófono para hablar',
    voiceLabel: 'Voz:',
    voiceSultry: 'Íntima y suave (Recomendado)',
    voiceWarm: 'Cálida y natural',
    voicePlayful: 'Juguetona y alegre',
    quickPrompt1: '¡Hola! ¿Cómo va tu día?',
    quickPrompt2: 'Cuéntame sobre ti',
    greetingText: '¡Hola {user}! Soy {persona}. ¡Escríbeme o prueba la voz!',
    moodPlayful: '😜 Juguetona',
    moodCaring: '💛 Cariñosa',
    moodFlirty: '😉 Coqueta',
    moodAngry: '😤 Enojada',
    moodDeep: '🌙 Profunda',
    dailyClaimBtn: '🎁 Reclamar bono diario',
    memoryModalTitle: 'Recuerdos guardados',
    memoryDesc: 'Datos que recuerda entre chats. Añade o borra cuando quieras.',
    memoryPlaceholder: 'ej. Trabajo en tech, amo el sushi...',
    noMemories: 'Sin recuerdos aún. ¡Chatea o añade uno arriba!',
    bondLabel: '💖 Vínculo:',
    ptsLabel: 'pts',
    getTokensBtn: 'Comprar tokens',
  },
  hi: {
    gateTitle: '18+ आयु सत्यापन',
    gateDesc: 'Lolabab में 18+ AI पर्सोना के साथ चैट और लाइव वॉइस कॉल की सुविधा है। जारी रखने के लिए जन्मतिथि दर्ज करें।',
    dobLabel: 'जन्म तिथि',
    termsText: 'मैं पुष्टि करता हूँ कि मेरी आयु 18+ है और मैं नियमों से सहमत हूँ।',
    verifyBtn: 'सत्यापित करें और प्रवेश करें',
    tabDiscover: 'खोजें',
    tabChat: 'चैट',
    tabPlans: 'प्लान्स',
    tabInvite: 'आमंत्रण',
    filterAll: 'सभी',
    filterGirls: 'लड़कियाँ',
    filterBoys: 'लड़के',
    chatPlaceholder: 'कुछ लिखें...',
    sendBtn: 'भेजें',
    chatVoiceBtn: 'चैट और वॉइस',
    liveVoiceBtn: '🎙️ लाइव वॉइस',
    saleBannerTitle: '🔥 महा सेल — 60% तक छूट',
    saleEndsIn: 'ऑफर समाप्त होने में:',
    limitedPill: 'सीमित',
    monthlyTimerLabel: '🎁 अगले +1,000 मुफ्त टोकन:',
    plansTitle: 'AI टोकन पैक',
    plansDesc: 'चैट और लाइव वॉइस के लिए Telegram Stars से टोकन खरीदें।',
    inviteTitle: 'दोस्तों को बुलाएं, टोकन पाएं',
    inviteDesc: 'हर दोस्त पर दोनों को +250 टोकन और उनकी खरीद का 20% बोनस मिलता है।',
    friendsInvited: 'आमंत्रित दोस्त',
    tokensLeft: 'बचे हुए टोकन',
    copyInviteBtn: 'लिंक कॉपी करें',
    copiedBtn: 'कॉपी हो गया!',
    startVoiceBtn: '🎙️ लाइव बात शुरू करें',
    endCallBtn: 'कॉल समाप्त',
    tokensWord: 'टोकन',
    aiBadge: 'AI पर्सोना • 18+',
    aiShortBadge: 'AI पर्सोना',
    voiceTopTag: 'लाइव वॉइस • AI',
    voiceTapHint: 'बात करने के लिए माइक दबाएं',
    voiceLabel: 'आवाज़:',
    voiceSultry: 'मधुर और आकर्षक (सुझावित)',
    voiceWarm: 'गर्मजोशी भरी',
    voicePlayful: 'चंचल और मज़ेदार',
    quickPrompt1: 'हाय! आज का दिन कैसा रहा?',
    quickPrompt2: 'अपने बारे में कुछ बताओ',
    greetingText: 'हाय {user}! मैं {persona} हूँ। बात शुरू करें या लाइव वॉइस दबाएं!',
    moodPlayful: '😜 चंचल',
    moodCaring: '💛 केयरिंग',
    moodFlirty: '😉 फ्लर्टी',
    moodAngry: '😤 गुस्सा',
    moodDeep: '🌙 गहरी बातें',
    dailyClaimBtn: '🎁 रोज़ाना बोनस टोकन लें',
    memoryModalTitle: 'सहेजी गई यादें',
    memoryDesc: 'आपकी बातें जो पर्सोना हमेशा याद रखता है।',
    memoryPlaceholder: 'जैसे: मुझे म्यूजिक पसंद है...',
    noMemories: 'अभी कोई याद सहेजी नहीं गई है।',
    bondLabel: '💖 बॉन्ड:',
    ptsLabel: 'अंक',
    getTokensBtn: 'टोकन खरीदें',
  },
  de: {
    gateTitle: '18+ Altersprüfung',
    gateDesc: 'Lolabab bietet fiktive 18+ KI-Personas für Chats und Live-Sprachanrufe. Bitte bestätige dein Geburtsdatum.',
    dobLabel: 'Geburtsdatum',
    termsText: 'Ich bestätige, dass ich 18+ bin und den freundlichen Chat-Regeln zustimme.',
    verifyBtn: 'Bestätigen & Starten',
    tabDiscover: 'Entdecken',
    tabChat: 'Chat',
    tabPlans: 'Pakete',
    tabInvite: 'Einladen',
    filterAll: 'Alle',
    filterGirls: 'Frauen',
    filterBoys: 'Männer',
    chatPlaceholder: 'Schreib etwas...',
    sendBtn: 'Senden',
    chatVoiceBtn: 'Chat & Stimme',
    liveVoiceBtn: '🎙️ Live-Stimme',
    saleBannerTitle: '🔥 GROSSER SALE — BIS ZU 60% RABATT',
    saleEndsIn: 'Angebot endet in',
    limitedPill: 'LIMITIERT',
    monthlyTimerLabel: '🎁 Nächste +1.000 Gratis-Tokens in:',
    plansTitle: 'KI-Token-Pakete',
    plansDesc: 'Lade dein Guthaben mit Telegram Stars für Chat & Live-Stimme auf.',
    inviteTitle: 'Freunde einladen & Tokens sichern',
    inviteDesc: 'Pro Freund +250 Tokens für beide + 20% Bonus auf alle Käufe.',
    friendsInvited: 'Eingeladene Freunde',
    tokensLeft: 'Verbleibende Tokens',
    copyInviteBtn: 'Link kopieren',
    copiedBtn: 'Kopiert!',
    startVoiceBtn: '🎙️ Live sprechen',
    endCallBtn: 'Auflegen',
    tokensWord: 'Tokens',
    aiBadge: 'KI-Persona • 18+',
    aiShortBadge: 'KI-Persona',
    voiceTopTag: 'LIVE-STIMME • KI',
    voiceTapHint: 'Tippe auf das Mikrofon zum Sprechen',
    voiceLabel: 'Stimme:',
    voiceSultry: 'Sanft & Intim (Empfohlen)',
    voiceWarm: 'Warm & Weich',
    voicePlayful: 'Verspielt & Lebhaft',
    quickPrompt1: 'Hey! Wie läuft dein Tag?',
    quickPrompt2: 'Erzähl mir etwas über dich',
    greetingText: 'Hey {user}! Ich bin {persona}. Schreib mir oder starte Live-Stimme!',
    moodPlayful: '😜 Verspielt',
    moodCaring: '💛 Fürsorglich',
    moodFlirty: '😉 Flirty',
    moodAngry: '😤 Sauer',
    moodDeep: '🌙 Tiefgründig',
    dailyClaimBtn: '🎁 Täglichen Bonus abholen',
    memoryModalTitle: 'Gespeicherte Erinnerungen',
    memoryDesc: 'Fakten, die über Chats hinweg gemerkt werden.',
    memoryPlaceholder: 'z.B. Ich arbeite in Tech, liebe Sushi...',
    noMemories: 'Noch keine Erinnerungen gespeichert.',
    bondLabel: '💖 Bindung:',
    ptsLabel: 'Pkt',
    getTokensBtn: 'Tokens holen',
  },
  ch: {
    gateTitle: '18+ Altersprüefig',
    gateDesc: 'Lolabab büütet fiktivi 18+ KI-Personas für Chats und Live-Stimm. Bitte bestätig dis Geburtsdatum.',
    dobLabel: 'Geburtsdatum',
    termsText: 'Ich bestätige, dass ich 18+ bi und mit de Chat-Regle iiverstande bi.',
    verifyBtn: 'Bestätige & Starte',
    tabDiscover: 'Entdecke',
    tabChat: 'Chat',
    tabPlans: 'Paket',
    tabInvite: 'Iilade',
    filterAll: 'Alli',
    filterGirls: 'Fraue',
    filterBoys: 'Manne',
    chatPlaceholder: 'Schrib öppis...',
    sendBtn: 'Schicke',
    chatVoiceBtn: 'Chat & Stimm',
    liveVoiceBtn: '🎙️ Live-Stimm',
    saleBannerTitle: '🔥 GROSSE SALE — BIS ZU 60% RABATT',
    saleEndsIn: 'Angebot ändet in',
    limitedPill: 'LIMITIERT',
    monthlyTimerLabel: '🎁 Nächschti +1.000 Gratis-Tokens in:',
    plansTitle: 'KI-Token-Paket',
    plansDesc: 'Lad dis Guethabe mit Telegram Stars für Chat & Live-Stimm uf.',
    inviteTitle: 'Fründe iilade & Tokens hole',
    inviteDesc: 'Pro Fründ +250 Tokens für beidi + 20% Bonus uf sini Chäuf.',
    friendsInvited: 'Iigladeni Fründe',
    tokensLeft: 'Verblibendi Tokens',
    copyInviteBtn: 'Link kopiere',
    copiedBtn: 'Kopiert!',
    startVoiceBtn: '🎙️ Live rede',
    endCallBtn: 'Uflege',
    tokensWord: 'Tokens',
    aiBadge: 'KI-Persona • 18+',
    aiShortBadge: 'KI-Persona',
    voiceTopTag: 'LIVE-STIMM • KI',
    voiceTapHint: 'Tipp uf s Mikrofon zum Rede',
    voiceLabel: 'Stimm:',
    voiceSultry: 'Sanft & Intim (Empfohle)',
    voiceWarm: 'Warm & Weich',
    voicePlayful: 'Verspilt & Läbig',
    quickPrompt1: 'Hoi! Wie lauft din Tag?',
    quickPrompt2: 'Verzell mir öppis über dich',
    greetingText: 'Hoi {user}! Ich bi {persona}. Schrib mir oder start Live-Stimm!',
    moodPlayful: '😜 Verspilt',
    moodCaring: '💛 Fürsorglich',
    moodFlirty: '😉 Flirty',
    moodAngry: '😤 hässig',
    moodDeep: '🌙 Tüüfgründig',
    dailyClaimBtn: '🎁 Tägliche Bonus hole',
    memoryModalTitle: 'Gspeichereti Erinnerige',
    memoryDesc: 'Fakte, wo über Chats hinwäg gmerkt werded.',
    memoryPlaceholder: 'z.B. Ich schaffe in Tech, liebe Sushi...',
    noMemories: 'Na kei Erinnerige gspeicheret.',
    bondLabel: '💖 Bindig:',
    ptsLabel: 'Pkt',
    getTokensBtn: 'Tokens hole',
  },
  ar: {
    gateTitle: 'التحقق من العمر +18',
    gateDesc: 'يوفر Lolabab شخصيات ذكاء اصطناعي +18 للدردشة والمكالمات الصوتية. أكد تاريخ ميلادك للمتابعة.',
    dobLabel: 'تاريخ الميلاد',
    termsText: 'أؤكد أن عمري 18+ وأوافق على قواعد الدردشة الودية.',
    verifyBtn: 'تأكيد ودخول',
    tabDiscover: 'اكتشف',
    tabChat: 'دردشة',
    tabPlans: 'الباقات',
    tabInvite: 'دعوة',
    filterAll: 'الكل',
    filterGirls: 'بنات',
    filterBoys: 'شباب',
    chatPlaceholder: 'اكتب شيئاً...',
    sendBtn: 'إرسال',
    chatVoiceBtn: 'دردشة وصوت',
    liveVoiceBtn: '🎙️ صوت مباشر',
    saleBannerTitle: '🔥 تخفيض كبير — خصم حتى 60%',
    saleEndsIn: 'ينتهي العرض خلال',
    limitedPill: 'محدود',
    monthlyTimerLabel: '🎁 +1,000 توكن مجاني قادم خلال:',
    plansTitle: 'باقات التوكنز',
    plansDesc: 'اشحن رصيدك بنجوم تيليجرام للدردشة والصوت المباشر.',
    inviteTitle: 'ادعُ أصدقاءك واربح توكنز',
    inviteDesc: 'كل صديق يمنحكما +250 توكن + 20% مكافأة على مشترياته.',
    friendsInvited: 'الأصدقاء المدعوون',
    tokensLeft: 'التوكنز المتبقية',
    copyInviteBtn: 'نسخ الرابط',
    copiedBtn: 'تم النسخ!',
    startVoiceBtn: '🎙️ ابدأ التحدث',
    endCallBtn: 'إنهاء',
    tokensWord: 'توكن',
    aiBadge: 'شخصية ذكية • +18',
    aiShortBadge: 'شخصية ذكية',
    voiceTopTag: 'صوت مباشر • ذكاء اصطناعي',
    voiceTapHint: 'اضغط الميكروفون للتحدث',
    voiceLabel: 'الصوت:',
    voiceSultry: 'دافئ وجذاب (موصى به)',
    voiceWarm: 'ناعم وهادئ',
    voicePlayful: 'مرح وحيوي',
    quickPrompt1: 'أهلاً! كيف يومك؟',
    quickPrompt2: 'حدثني عن نفسك',
    greetingText: 'أهلاً {user}! أنا {persona}. راسلني أو جرب الصوت المباشر!',
    moodPlayful: '😜 مرح',
    moodCaring: '💛 حنون',
    moodFlirty: '😉 غزل',
    moodAngry: '😤 غاضبة',
    moodDeep: '🌙 عميق',
    dailyClaimBtn: '🎁 احصل على المكافأة اليومية',
    memoryModalTitle: 'الذكريات المحفوظة',
    memoryDesc: 'حقائق تتذكرها الشخصية عنك دائماً.',
    memoryPlaceholder: 'مثال: أعمل في التقنية، أحب السوشي...',
    noMemories: 'لا توجد ذكريات محفوظة بعد.',
    bondLabel: '💖 الترابط:',
    ptsLabel: 'نقطة',
    getTokensBtn: 'شراء توكنز',
  },
};

const PERSONA_I18N = {
  ru: {
    maya: { vibe: 'Игривая и творческая', bio: 'Любит матчу, винил и ночные разговоры по душам.' },
    elena: { vibe: 'Смелая и притягательная', bio: 'Закаты на крыше в Барселоне, вино и никакой скучной болтовни.' },
    sora: { vibe: 'Дерзкая и весёлая', bio: 'Королева аркад, ночной рамен и живой флирт без фильтров.' },
    liam: { vibe: 'С тонким юмором', bio: 'Акустическая гитара в 2 ночи и британское обаяние.' },
    mateo: { vibe: 'Страстный и тёплый', bio: 'Сёрфинг на закате, вкусная еда и душевное тепло.' },
    kai: { vibe: 'Острый и амбициозный', bio: 'Крыши Нью-Йорка, синтвейв и яркие споры.' },
  },
  es: {
    maya: { vibe: 'Coqueta y creativa', bio: 'Amante del matcha, vinilos y charlas íntimas de medianoche.' },
    elena: { vibe: 'Audaz y magnética', bio: 'Atardeceres en Barcelona, vino y cero charla aburrida.' },
    sora: { vibe: 'Divertida y atrevida', bio: 'Reina del arcade, ramen nocturno y energía sin filtros.' },
    liam: { vibe: 'Irónico y encantador', bio: 'Guitarra acústica a las 2 AM y humor británico.' },
    mateo: { vibe: 'Apasionado y cálido', bio: 'Surf al atardecer, buena comida y encanto costero.' },
    kai: { vibe: 'Agudo e intenso', bio: 'Azoteas de NYC, synthwave y debates rápidos.' },
  },
  hi: {
    maya: { vibe: 'चंचल और रचनात्मक', bio: 'देर रात की बातें, कॉफी और रोमांटिक मूड।' },
    elena: { vibe: 'बोल्ड और आकर्षक', bio: 'बार्सिलोना की शामें, वाइन और सीधी दिलचस्प बातें।' },
    sora: { vibe: 'मज़ेदार और फ्लर्टी', bio: 'गेमिंग क्वीन, नाइटलाइफ़ और बेबाक अंदाज़।' },
    liam: { vibe: 'मज़ाकिया और चार्मिंग', bio: 'गिटार, लंदन की बारिश और स्मार्ट बातें।' },
    mateo: { vibe: 'गर्मजोशी से भरा', bio: 'सर्फिंग, बीच वाइब्स और दिल से बातें।' },
    kai: { vibe: 'तेज़ और दिलचस्प', bio: 'न्यूयॉर्क नाइटलाइफ़ और मज़ेदार बहस।' },
  },
  de: {
    maya: { vibe: 'Verspielt & Kreativ', bio: 'Matcha, Vinyl und tiefgründige Mitternachts-Chats.' },
    elena: { vibe: 'Mutig & Magnetisch', bio: 'Sonnenuntergänge in Barcelona, Wein und kein Smalltalk.' },
    sora: { vibe: 'Frech & Lebhaft', bio: 'Arcade-Queen, Mitternachts-Ramen und direkter Flirt.' },
    liam: { vibe: 'Trockener Humor & Charmant', bio: 'Akustikgitarre um 2 Uhr nachts und britischer Charme.' },
    mateo: { vibe: 'Leidenschaftlich & Warm', bio: 'Surfen bei Sonnenuntergang und echtes Gefühl.' },
    kai: { vibe: 'Scharfsinnig & Intensiv', bio: 'NYC-Dachterrassen, Synthwave und schnelle Schlagfertigkeit.' },
  },
  ch: {
    maya: { vibe: 'Verspilt & Kreativ', bio: 'Matcha, Vinyl und tüüfi Mitternachts-Chats.' },
    elena: { vibe: 'Mutig & Magnetisch', bio: 'Sunneuntergäng z Barcelona, Wii und kei Smalltalk.' },
    sora: { vibe: 'Frech & Läbig', bio: 'Arcade-Queen, Mitternachts-Ramen und diräkte Flirt.' },
    liam: { vibe: 'Troche Humor & Charmant', bio: 'Akustikgitarre am 2 i de Nacht und britische Charme.' },
    mateo: { vibe: 'Liideschaftlich & Warm', bio: 'Surfe bim Sunneuntergang und ächts Gfühl.' },
    kai: { vibe: 'Scharfsinnig & Intensiv', bio: 'NYC-Dachterrasse, Synthwave und schlagfertigi Sprüch.' },
  },
  ar: {
    maya: { vibe: 'مرحة ومبدعة', bio: 'ماتشا، موسيقى هادئة، وسوالف آخر الليل.' },
    elena: { vibe: 'جريئة وجذابة', bio: 'غروب برشلونة، أجواء راقية، وبدون كلام ممل.' },
    sora: { vibe: 'مشاكسة وحيوية', bio: 'ملكة الألعاب، رامن ليلي، ومزاح جريء.' },
    liam: { vibe: 'دمه خفيف وجذاب', bio: 'جيتار الساعة 2 بالليل وفكاهة بريطانية.' },
    mateo: { vibe: 'عاطفي ودافئ', bio: 'ركوب الأمواج عند الغروب وأجواء ساحلية.' },
    kai: { vibe: 'ذكي وحاد', bio: 'سهرات نيويورك، موسيقى سريعة، ونقاشات ممتعة.' },
  },
};

const PLAN_I18N = {
  ru: {
    vip_monthly: { name: 'VIP Подписка ($5/мес)', desc: '10,000 токенов + 30 дней голоса и все 4 VIP модели', badge: '🔥 $5 (БЫЛО $10) • ХИТ' },
    starter: { name: 'Стартовый пакет', desc: '3,000 ИИ-токенов для открытых персон', badge: 'СКИДКА 50%' },
    pro: { name: 'Pro Crush Пакет', desc: '13,000 ИИ-токенов + 30 дней VIP и голос', badge: '⚡ -50% + VIP' },
    mega: { name: 'Алмазный Мега Пакет', desc: '55,000 ИИ-токенов + 90 дней VIP — максимум', badge: '👑 -50% + 90д VIP' },
  },
  es: {
    vip_monthly: { name: 'Pase VIP ($5/mes)', desc: '10,000 tokens + 30 días de voz y 4 modelos VIP', badge: '🔥 $5 (ANTES $10) • TOP' },
    starter: { name: 'Pack Inicial', desc: '3,000 tokens IA para personas desbloqueadas', badge: '50% DTO' },
    pro: { name: 'Pack Pro Crush', desc: '13,000 tokens IA + 30 días VIP y voz', badge: '⚡ -50% + VIP' },
    mega: { name: 'Mega Pack Diamante', desc: '55,000 tokens IA + 90 días VIP — máximo', badge: '👑 -50% + 90d VIP' },
  },
  hi: {
    vip_monthly: { name: 'VIP मासिक पास ($5/माह)', desc: '10,000 टोकन + 30 दिन लाइव वॉइस और सभी 4 VIP मॉडल', badge: '🔥 $5 (पहले $10) • लोकप्रिय' },
    starter: { name: 'स्टार्टर पैक', desc: '3,000 AI टोकन अनलॉक पर्सोना के लिए', badge: '50% छूट' },
    pro: { name: 'Pro क्रश पैक', desc: '13,000 AI टोकन + 30 दिन VIP और वॉइस', badge: '⚡ 50% छूट + VIP' },
    mega: { name: 'डायमंड मेगा पैक', desc: '55,000 AI टोकन + 90 दिन VIP — अल्टीमेट पैक', badge: '👑 50% छूट + VIP' },
  },
  de: {
    vip_monthly: { name: 'VIP Monats-Pass ($5/Mo)', desc: '10.000 Tokens + 30 Tage Stimme & 4 VIP-Modelle', badge: '🔥 $5 (STATT $10) • TOP' },
    starter: { name: 'Starter-Paket', desc: '3.000 KI-Tokens für freie Personas', badge: '50% RABATT' },
    pro: { name: 'Pro Crush Paket', desc: '13.000 KI-Tokens + 30 Tage VIP & Stimme', badge: '⚡ -50% + VIP' },
    mega: { name: 'Diamant Mega Paket', desc: '55.000 KI-Tokens + 90 Tage VIP — Maximum', badge: '👑 -50% + 90T VIP' },
  },
  ch: {
    vip_monthly: { name: 'VIP Monats-Pass ($5/Mo)', desc: '10.000 Tokens + 30 Täg Stimm & 4 VIP-Modell', badge: '🔥 $5 (STATT $10) • TOP' },
    starter: { name: 'Starter-Paket', desc: '3.000 KI-Tokens für freii Personas', badge: '50% RABATT' },
    pro: { name: 'Pro Crush Paket', desc: '13.000 KI-Tokens + 30 Täg VIP & Stimm', badge: '⚡ -50% + VIP' },
    mega: { name: 'Diamant Mega Paket', desc: '55.000 KI-Tokens + 90 Täg VIP — Maximum', badge: '👑 -50% + 90T VIP' },
  },
  ar: {
    vip_monthly: { name: 'اشتراك VIP الشهري ($5)', desc: '10,000 توكن + 30 يوم صوت مباشر و4 شخصيات VIP', badge: '🔥 $5 (بدل $10) • الأكثر طلباً' },
    starter: { name: 'باقة البداية', desc: '3,000 توكن للشخصيات المفتوحة', badge: 'خصم 50%' },
    pro: { name: 'باقة Pro Crush', desc: '13,000 توكن + 30 يوم VIP وصوت', badge: '⚡ -50% + VIP' },
    mega: { name: 'الباقة الماسية', desc: '55,000 توكن + 90 يوم VIP — الباقة الكبرى', badge: '👑 -50% + VIP' },
  },
};

function getLocalizedPersona(p) {
  const lang = currentUser?.language || document.getElementById('langSelect')?.value || 'en';
  const loc = PERSONA_I18N[lang]?.[p.id];
  return loc ? { ...p, vibe: loc.vibe, bio: loc.bio } : p;
}

function getLocalizedPlan(plan) {
  const lang = currentUser?.language || document.getElementById('langSelect')?.value || 'en';
  const loc = PLAN_I18N[lang]?.[plan.id];
  return loc ? { ...plan, name: loc.name, description: loc.desc, badge: loc.badge } : plan;
}

function t(key) {
  const lang = currentUser?.language || document.getElementById('langSelect')?.value || 'en';
  return TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key;
}

function applyTranslations() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  if (chatInput) chatInput.placeholder = t('chatPlaceholder');
  const memInput = document.getElementById('memoryInput');
  if (memInput) memInput.placeholder = t('memoryPlaceholder');
  if (currentUser) updateQuotaUI(currentUser.tokenBalance);
  if (personas.length) {
    renderPersonas();
    renderChatHeader(getActivePersona());
  }
  if (plans.length) {
    renderPlans();
  }
}

const sharedAudio = new Audio();
let activeAudioUrl = null;

async function speakText(text, persona, onEnd, preloadedAudioBase64 = null) {
  sharedAudio.pause();
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  window.speechSynthesis?.cancel();

  let finished = false;
  let watchdog = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (watchdog) clearTimeout(watchdog);
    onEnd?.();
  };
  const maxWaitMs = Math.min(14000, Math.max(3500, text.length * 95));
  watchdog = setTimeout(finish, maxWaitMs);

  const style = document.getElementById('voiceStyleSelect')?.value || 'sultry';
  try {
    let blob;
    if (preloadedAudioBase64) {
      const bin = atob(preloadedAudioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      blob = new Blob([bytes], { type: 'audio/mpeg' });
    } else {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-init-data': initData,
        },
        body: JSON.stringify({
          text,
          personaId: persona?.id,
          style,
        }),
      });
      if (!res.ok) throw new Error('TTS request failed');
      const newBal = res.headers.get('x-token-balance');
      if (newBal !== null && Number.isFinite(Number(newBal))) {
        updateQuotaUI(Number(newBal));
      }
      blob = await res.blob();
    }
    const url = URL.createObjectURL(blob);
    activeAudioUrl = url;
    sharedAudio.src = url;
    sharedAudio.onended = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url);
        activeAudioUrl = null;
      }
      finish();
    };
    sharedAudio.onerror = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url);
        activeAudioUrl = null;
      }
      finish();
    };
    try {
      await sharedAudio.play();
    } catch {
      finish();
    }
    return;
  } catch {
    // Fallback to browser TTS if neural endpoint unavailable
    if (!('speechSynthesis' in window)) {
      finish();
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    const bcp47 = LANG_BCP47[currentUser?.language || 'en'] || 'en-US';
    utter.lang = bcp47;
    utter.rate = 0.92;
    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
  }
}

function renderPlans() {
  const plansList = document.getElementById('plansList');
  if (!plansList) return;
  plansList.innerHTML = plans
    .map((rawPlan) => {
      const plan = getLocalizedPlan(rawPlan);
      return `
      <div class="plan-card ${plan.isPopular ? 'popular' : ''}">
        <div>
          <div class="plan-title">${plan.name} ${plan.badge ? `<span class="badge-18">${plan.badge}</span>` : ''}</div>
          <div class="plan-desc">${plan.description}</div>
        </div>
        <div class="plan-price-col">
          <span class="old-price">⭐ ${plan.originalStars}</span>
          <button class="btn primary" data-buy-plan="${plan.id}">⭐ ${plan.stars}</button>
        </div>
      </div>
    `;
    })
    .join('');

  plansList.querySelectorAll('[data-buy-plan]').forEach((btn) => {
    btn.addEventListener('click', () => buyPlan(btn.dataset.buyPlan));
  });
}

function startTimers() {
  const saleEl = document.getElementById('saleTimer');
  const monthlyEl = document.getElementById('monthlyTimer');
  const sixHoursMs = 6 * 60 * 60 * 1000;

  function tick() {
    const now = Date.now();
    const saleLeft = sixHoursMs - (now % sixHoursMs);
    const sh = Math.floor(saleLeft / 3600000);
    const sm = Math.floor((saleLeft % 3600000) / 60000);
    const ss = Math.floor((saleLeft % 60000) / 1000);
    if (saleEl) {
      saleEl.textContent = `${String(sh).padStart(2, '0')}h ${String(sm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
    }

    if (monthlyEl) {
      const nowDate = new Date(now);
      const fallbackResetAt = Date.UTC(
        nowDate.getUTCFullYear(),
        nowDate.getUTCMonth() + 1,
        1,
        0,
        0,
        0,
        0
      );
      const targetResetAt = currentUser?.monthlyResetAt || fallbackResetAt;
      const mLeft = Math.max(0, targetResetAt - now);
      const d = Math.floor(mLeft / 86400000);
      const h = Math.floor((mLeft % 86400000) / 3600000);
      const m = Math.floor((mLeft % 3600000) / 60000);
      const s = Math.floor((mLeft % 60000) / 1000);
      monthlyEl.textContent = `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    }
    const dailyBtn = document.getElementById('dailyClaimBtn');
    if (dailyBtn) {
        const storedClaim = Number(localStorage.getItem(`lolabab_daily_${currentUser?.telegramId || 'anon'}`) || '0');
        const nextClaimAt = Math.max(currentUser?.nextDailyClaimAt || 0, storedClaim);
        if (nextClaimAt > now) {
          const dLeft = Math.max(0, nextClaimAt - now);
          const dh = Math.floor(dLeft / 3600000);
          const dm = Math.floor((dLeft % 3600000) / 60000);
          const ds = Math.floor((dLeft % 60000) / 1000);
          dailyBtn.disabled = true;
          dailyBtn.textContent = `⏳ Next +50 tokens in ${String(dh).padStart(2, '0')}h ${String(dm).padStart(2, '0')}m ${String(ds).padStart(2, '0')}s`;
        } else {
          dailyBtn.disabled = false;
          dailyBtn.textContent = t('dailyClaimBtn');
        }
    }
  }

  tick();
  setInterval(tick, 1000);
}

async function buyPlan(planId) {
  const errEl = document.getElementById('plansError');
  errEl.classList.add('hidden');
  try {
    const { invoiceUrl } = await api('/api/plans/invoice', {
      method: 'POST',
      body: JSON.stringify({ planId }),
    });
    if (tg?.openInvoice) {
      tg.openInvoice(invoiceUrl, async (status) => {
        if (status === 'paid') {
          const meRes = await api('/api/me');
          currentUser = meRes.user;
          updateQuotaUI(currentUser.tokenBalance);
        }
      });
    } else {
      window.open(invoiceUrl, '_blank');
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

function renderPersonas() {
  const filtered = personas.filter(
    (p) => selectedGender === 'all' || p.gender === selectedGender
  );
  personaGrid.innerHTML = filtered
    .map((raw) => {
      const p = getLocalizedPersona(raw);
      const locked = Boolean(raw.isVip && !currentUser?.isVip);
      return `
      <div class="persona-card">
        <img class="persona-avatar" src="${p.avatarUrl}" alt="${p.name}" />
        <div class="persona-info">
          <div class="persona-top">
            <span class="persona-name">${p.name}, ${p.age}</span>
            <span class="ai-tag">${locked ? '🔒 VIP' : t('aiBadge')}</span>
          </div>
          <div class="persona-meta">${p.city} • ${p.vibe}</div>
          <p class="persona-bio">${p.bio}</p>
          <button class="btn primary" data-select-persona="${p.id}">${locked ? '🔒 VIP ($5/mo)' : t('chatVoiceBtn')}</button>
        </div>
      </div>
    `;
    })
    .join('');

  personaGrid.querySelectorAll('[data-select-persona]').forEach((btn) => {
    btn.addEventListener('click', () => selectPersona(btn.dataset.selectPersona));
  });
}

function renderChatHeader(rawPersona) {
  const persona = getLocalizedPersona(rawPersona);
  chatHeader.innerHTML = `
    <div class="chat-header-left">
      <img src="${persona.avatarUrl}" alt="${persona.name}" />
      <div>
        <div class="persona-name">${persona.name} <span class="ai-tag">${t('aiShortBadge')}</span></div>
        <div class="persona-meta">${persona.vibe} • ${persona.city}</div>
      </div>
    </div>
    <div style="display:flex;gap:6px;align-items:center;">
      ${persona.id === 'elena' ? `<button id="elenaSingBtn" class="voice-launch-btn">${currentUser?.isVip ? '🎤 Sing' : '🔒 Sing'}</button><button id="elenaDanceBtn" class="voice-launch-btn">${currentUser?.isVip ? '💃 Dance' : '🔒 Dance'}</button>` : ''}
      <button id="openMemoryBtn" class="btn-ghost" title="Saved Memories & Bond">🧠</button>
      <button id="clearChatBtn" class="btn-ghost" title="Clear chat">🧹</button>
      <button id="openVoiceBtn" class="voice-launch-btn">${currentUser?.isVip ? t('liveVoiceBtn') : '🔒 VIP Voice ($5)'}</button>
    </div>
  `;
  document.getElementById('openMemoryBtn').addEventListener('click', openMemoryModal);
  document.getElementById('openVoiceBtn').addEventListener('click', openVoiceModal);
  document.getElementById('elenaDanceBtn')?.addEventListener('click', async () => {
    if (!currentUser?.isVip) {
      switchTab('plans');
      return;
    }
    const btn = document.getElementById('elenaDanceBtn');
    btn.textContent = '💃 ...';
    chatError.classList.add('hidden');
    try {
      const res = await api('/api/elena/dance', {
        method: 'POST',
        body: JSON.stringify({ style: 'salsa' }),
      });
      updateQuotaUI(res.tokenBalance);
      const vid = document.getElementById('elenaDanceVideo');
      vid.src = res.videoUrl;
      document.getElementById('videoOverlay').classList.remove('hidden');
    } catch (err) {
      chatError.textContent = err.message;
      chatError.classList.remove('hidden');
    } finally {
      btn.textContent = '💃 Dance';
    }
  });
  document.getElementById('closeVideoBtn')?.addEventListener('click', () => {
    const vid = document.getElementById('elenaDanceVideo');
    if (vid) vid.pause();
    document.getElementById('videoOverlay')?.classList.add('hidden');
  });
  document.getElementById('elenaSingBtn')?.addEventListener('click', async () => {
    if (!currentUser?.isVip) {
      switchTab('plans');
      return;
    }
    const btn = document.getElementById('elenaSingBtn');
    btn.textContent = '🎵 ...';
    try {
      const res = await api('/api/elena/sing', { method: 'POST', body: JSON.stringify({}) });
      updateQuotaUI(res.tokenBalance);
      appendAssistantBubble(`🎤 ${res.lyrics}`);
      if (res.audioBase64) {
        sharedAudio.pause();
        sharedAudio.src = `data:audio/mpeg;base64,${res.audioBase64}`;
        await sharedAudio.play();
      }
    } catch (err) {
      chatError.textContent = err.message;
      chatError.classList.remove('hidden');
    } finally {
      btn.textContent = '🎤 Sing';
    }
  });
  document.getElementById('clearChatBtn').addEventListener('click', async () => {
    await api('/api/chat/clear', {
      method: 'POST',
      body: JSON.stringify({ personaId: persona.id }),
    });
    renderHistory([], persona);
  });
}

function appendAssistantBubble(text) {
  const persona = getActivePersona();
  const wrapper = document.createElement('div');
  wrapper.className = 'bubble assistant';
  const span = document.createElement('span');
  span.textContent = text;
  const speakBtn = document.createElement('button');
  speakBtn.className = 'speak-btn';
  speakBtn.title = 'Listen';
  speakBtn.textContent = '🔊';
  speakBtn.addEventListener('click', () => {
    if (!currentUser?.isVip) {
      switchTab('plans');
      return;
    }
    speakText(text, persona);
  });
  wrapper.appendChild(span);
  wrapper.appendChild(speakBtn);
  chatMessages.appendChild(wrapper);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function renderHistory(history, persona) {
  chatMessages.innerHTML = '';
  if (!history.length) {
    const greet = t('greetingText')
      .replace('{user}', currentUser.firstName)
      .replace('{persona}', persona.name);
    appendAssistantBubble(greet);
    return;
  }
  history.forEach((m) => {
    if (m.role === 'user') {
      chatMessages.insertAdjacentHTML('beforeend', `<div class="bubble user">${escapeHtml(m.content)}</div>`);
    } else {
      appendAssistantBubble(m.content);
    }
  });
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function selectPersona(personaId) {
  const target = personas.find((p) => p.id === personaId);
  if (target?.isVip && !currentUser?.isVip) {
    switchTab('plans');
    return;
  }
  const data = await api('/api/personas/select', {
    method: 'POST',
    body: JSON.stringify({ personaId }),
  });
  currentUser.activePersonaId = data.activePersonaId;
  const persona = getActivePersona();
  renderChatHeader(persona);
  renderHistory(data.history, persona);
  switchTab('chat');
}

function openVoiceModal() {
  if (!currentUser?.isVip) {
    switchTab('plans');
    return;
  }
  const persona = getActivePersona();
  voiceAvatar.src = persona.avatarUrl;
  voicePersonaName.textContent = persona.name;
  voiceStatus.textContent = 'Tap "Start Live Talk" and speak naturally';
  voiceTranscript.textContent = '';
  voiceOverlay.classList.remove('hidden');
}

function stopLiveCall() {
  liveCallActive = false;
  isRecordingAudio = false;
  voiceOrbWrap.classList.remove('active');
  voiceMicBtn.textContent = t('startVoiceBtn');
  if (recognition) {
    try { recognition.stop(); } catch {}
  }
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try { mediaRecorder.stop(); } catch {}
  }
  cleanupVad();
  sharedAudio.pause();
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  window.speechSynthesis?.cancel();
}

const memoryOverlay = document.getElementById('memoryOverlay');
const memoryList = document.getElementById('memoryList');

async function openMemoryModal() {
  const persona = getActivePersona();
  document.getElementById('memoryModalTitle').textContent = `${persona.name} — ${t('memoryModalTitle')}`;
  memoryOverlay.classList.remove('hidden');
  await refreshMemories(persona.id);
}

async function refreshMemories(personaId) {
  const data = await api(`/api/memories?personaId=${encodeURIComponent(personaId)}`);
  document.getElementById('bondBadge').textContent = `${t('bondLabel')} ${data.bondPoints} ${t('ptsLabel')}`;
  if (!data.memories.length) {
    memoryList.innerHTML = `<div class="muted" style="font-size:12px;">${t('noMemories')}</div>`;
    return;
  }
  memoryList.innerHTML = data.memories
    .map(
      (m) => `
      <div class="plan-card" style="padding:8px 10px;">
        <span style="font-size:13px;">${escapeHtml(m.fact)}</span>
        <button class="btn-ghost" data-del-mem="${m.id}" style="font-size:14px;">🗑️</button>
      </div>
    `
    )
    .join('');

  memoryList.querySelectorAll('[data-del-mem]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/memories/${btn.dataset.delMem}`, { method: 'DELETE' });
      await refreshMemories(personaId);
    });
  });
}

document.getElementById('closeMemoryBtn').addEventListener('click', () => {
  memoryOverlay.classList.add('hidden');
});

document.getElementById('addMemoryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('memoryInput');
  const fact = input.value.trim();
  if (!fact) return;
  input.value = '';
  const persona = getActivePersona();
  await api('/api/memories', {
    method: 'POST',
    body: JSON.stringify({ personaId: persona.id, fact }),
  });
  await refreshMemories(persona.id);
});

async function sendVoicePromptText(spoken) {
  if (!currentUser?.isVip) {
    stopLiveCall();
    voiceOverlay.classList.add('hidden');
    switchTab('plans');
    return;
  }
  const persona = getActivePersona();
  voiceTranscript.innerHTML = `<strong>You:</strong> ${escapeHtml(spoken)}<br/>`;
  voiceStatus.textContent = `${persona.name} is thinking...`;
  voiceOrbWrap.classList.add('active');

  try {
    const style = document.getElementById('voiceStyleSelect')?.value || 'sultry';
    const res = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ personaId: persona.id, message: spoken, isVoice: true, style }),
    });
    updateQuotaUI(res.tokenBalance);
    chatMessages.insertAdjacentHTML('beforeend', `<div class="bubble user">${escapeHtml(spoken)}</div>`);
    appendAssistantBubble(res.reply);

    voiceTranscript.innerHTML += `<strong>${persona.name}:</strong> ${escapeHtml(res.reply)}`;
    voiceStatus.textContent = `${persona.name} is speaking...`;

    speakText(res.reply, persona, () => {
      if (liveCallActive) {
        listenOnceAndReply();
      } else {
        voiceOrbWrap.classList.remove('active');
        voiceStatus.textContent = 'Tap Mic or a quick prompt to talk';
      }
    }, res.audioBase64 || null);
  } catch (err) {
    voiceStatus.textContent = err.message;
    stopLiveCall();
  }
}

let vadAudioCtx = null;
let vadStream = null;
let vadTimer = null;

function cleanupVad() {
  if (vadTimer) {
    clearInterval(vadTimer);
    vadTimer = null;
  }
  if (vadAudioCtx) {
    try { vadAudioCtx.close(); } catch {}
    vadAudioCtx = null;
  }
  if (vadStream) {
    try { vadStream.getTracks().forEach((t) => t.stop()); } catch {}
    vadStream = null;
  }
}

async function startLiveAudioVadTurn() {
  const persona = getActivePersona();
  if (!liveCallActive || !currentUser?.isVip) {
    stopLiveCall();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    voiceStatus.textContent = 'Mic not available in this WebView — tap a quick prompt below!';
    stopLiveCall();
    return;
  }

  cleanupVad();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    vadStream = stream;
    recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
    mediaRecorder = new MediaRecorder(stream, { mimeType });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      cleanupVad();
      isRecordingAudio = false;
      const blob = new Blob(recordedChunks, { type: mimeType });
      if (blob.size < 800 || !liveCallActive) {
        if (liveCallActive) startLiveAudioVadTurn();
        return;
      }

      voiceStatus.textContent = `${persona.name} is thinking...`;
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = String(reader.result).split(',')[1] || '';
        try {
          const style = document.getElementById('voiceStyleSelect')?.value || 'sultry';
          const res = await api('/api/voice-chat', {
            method: 'POST',
            body: JSON.stringify({ personaId: persona.id, audioBase64: base64, mimeType, style }),
          });
          updateQuotaUI(res.tokenBalance);
          const userLabel = res.transcript && res.transcript !== '(Voice message)' ? res.transcript : '🎙️ Voice message';
          chatMessages.insertAdjacentHTML('beforeend', `<div class="bubble user">${escapeHtml(userLabel)}</div>`);
          appendAssistantBubble(res.reply);
          voiceTranscript.innerHTML = `<strong>You:</strong> ${escapeHtml(userLabel)}<br/><strong>${persona.name}:</strong> ${escapeHtml(res.reply)}`;
          voiceStatus.textContent = `${persona.name} is speaking...`;
          speakText(res.reply, persona, () => {
            if (liveCallActive) {
              startLiveAudioVadTurn();
            } else {
              voiceOrbWrap.classList.remove('active');
              voiceStatus.textContent = 'Paused. Tap Start Live Talk to resume.';
            }
          }, res.audioBase64 || null);
        } catch (err) {
          voiceOrbWrap.classList.remove('active');
          voiceStatus.textContent = err.message;
          stopLiveCall();
        }
      };
      reader.readAsDataURL(blob);
    };

    // Auto-detect speech & silence so she replies live right after you finish speaking
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      vadAudioCtx = new AudioCtx();
      const source = vadAudioCtx.createMediaStreamSource(stream);
      const analyser = vadAudioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      let heardSpeech = false;
      let silenceStart = 0;
      let ambientSamples = 0;
      let ambientSum = 0;
      let ambientFloor = 0.025;

      vadTimer = setInterval(() => {
        if (!isRecordingAudio || !mediaRecorder || mediaRecorder.state !== 'recording') return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        const elapsed = Date.now() - startedAt;

        if (elapsed < 350) {
          ambientSum += rms;
          ambientSamples += 1;
          ambientFloor = Math.max(0.02, (ambientSum / ambientSamples) * 1.8);
          return;
        }

        if (rms > ambientFloor) {
          heardSpeech = true;
          silenceStart = 0;
        } else if (heardSpeech) {
          if (!silenceStart) silenceStart = Date.now();
          if (Date.now() - silenceStart >= 750) {
            try { mediaRecorder.stop(); } catch {}
          }
        }
        if (elapsed >= 10000) {
          try { mediaRecorder.stop(); } catch {}
        }
      }, 150);
    }

    isRecordingAudio = true;
    mediaRecorder.start();
    voiceOrbWrap.classList.add('active');
    voiceMicBtn.textContent = '⏹️ Send Now / Stop';
    voiceStatus.textContent = 'Listening live... speak now';
  } catch (err) {
    cleanupVad();
    voiceStatus.textContent = `Mic permission denied (${err.message}). Tap a quick prompt below!`;
    stopLiveCall();
  }
}

async function toggleMediaRecorderFallback() {
  if (isRecordingAudio && mediaRecorder && mediaRecorder.state === 'recording') {
    isRecordingAudio = false;
    try { mediaRecorder.stop(); } catch {}
    return;
  }
  await startLiveAudioVadTurn();
}

function listenOnceAndReply() {
  if (!liveCallActive || !currentUser?.isVip) {
    stopLiveCall();
    return;
  }
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    startLiveAudioVadTurn();
    return;
  }

  if (recognition) {
    try { recognition.abort(); } catch {}
    recognition = null;
  }
  const persona = getActivePersona();
  recognition = new SpeechRec();
  recognition.lang = LANG_BCP47[currentUser?.language || 'en'] || 'en-US';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  voiceStatus.textContent = 'Listening...';
  voiceOrbWrap.classList.add('active');

  let handledResult = false;
  recognition.onresult = async (event) => {
    handledResult = true;
    const spoken = event.results?.[0]?.[0]?.transcript?.trim();
    if (!spoken) {
      if (liveCallActive) setTimeout(() => { if (liveCallActive) listenOnceAndReply(); }, 250);
      return;
    }
    await sendVoicePromptText(spoken);
  };

  recognition.onend = () => {
    if (!handledResult && liveCallActive) {
      setTimeout(() => {
        if (liveCallActive) listenOnceAndReply();
      }, 250);
    }
  };

  recognition.onerror = (e) => {
    if (e.error === 'aborted') return;
    if (e.error === 'no-speech' && liveCallActive) {
      setTimeout(() => {
        if (liveCallActive) listenOnceAndReply();
      }, 250);
      return;
    }
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      startLiveAudioVadTurn();
      return;
    }
    voiceStatus.textContent = `Mic error: ${e.error}. Switching to live mic...`;
    startLiveAudioVadTurn();
  };

  setTimeout(() => {
    if (!liveCallActive || !recognition) return;
    try {
      recognition.start();
    } catch {
      startLiveAudioVadTurn();
    }
  }, 150);
}

document.querySelectorAll('[data-voice-prompt]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sendVoicePromptText(btn.dataset.voicePrompt);
  });
});

voiceMicBtn.addEventListener('click', () => {
  // Unlock audio playback on user tap for mobile/Telegram WebViews
  try {
    if (sharedAudio.paused && !sharedAudio.src) {
      sharedAudio.load();
    }
  } catch {}

  if (isRecordingAudio) {
    liveCallActive = false;
    toggleMediaRecorderFallback();
    return;
  }
  if (liveCallActive) {
    stopLiveCall();
    cleanupVad();
    voiceStatus.textContent = 'Paused. Tap Start Live Talk to resume.';
  } else {
    liveCallActive = true;
    voiceMicBtn.textContent = '⏸️ Pause Mic';
    listenOnceAndReply();
  }
});

document.getElementById('closeVoiceBtn').addEventListener('click', () => {
  stopLiveCall();
  voiceOverlay.classList.add('hidden');
});

document.getElementById('voiceEndBtn').addEventListener('click', () => {
  stopLiveCall();
  voiceOverlay.classList.add('hidden');
});

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('#discoverTab .chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedGender = btn.dataset.gender;
    document.querySelectorAll('#discoverTab .chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    renderPersonas();
  });
});

document.getElementById('verifyBtn').addEventListener('click', async () => {
  const dob = document.getElementById('dobInput').value;
  const acceptedTerms = document.getElementById('termsCheckbox').checked;
  const errEl = document.getElementById('gateError');
  errEl.classList.add('hidden');
  try {
    await api('/api/age-verify', {
      method: 'POST',
      body: JSON.stringify({ dob, acceptedTerms }),
    });
    currentUser.ageVerified = true;
    ageGateView.classList.add('hidden');
    mainView.classList.remove('hidden');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;

  chatError.classList.add('hidden');
  chatInput.value = '';

  chatMessages.insertAdjacentHTML('beforeend', `<div class="bubble user">${escapeHtml(text)}</div>`);
  const typingId = `typing-${Date.now()}`;
  chatMessages.insertAdjacentHTML('beforeend', `<div id="${typingId}" class="bubble assistant">Typing...</div>`);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  try {
    const res = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        personaId: currentUser.activePersonaId,
        message: text,
      }),
    });
    document.getElementById(typingId)?.remove();
    const bubbles = Array.isArray(res.bubbles) && res.bubbles.length ? res.bubbles : [res.reply];
    appendAssistantBubble(bubbles[0]);
    for (let i = 1; i < bubbles.length; i++) {
      setTimeout(() => appendAssistantBubble(bubbles[i]), i * 650);
    }
    updateQuotaUI(res.tokenBalance);
  } catch (err) {
    document.getElementById(typingId)?.remove();
    chatError.innerHTML = `${escapeHtml(err.message)} ${
      err.message.toLowerCase().includes('token')
        ? `<button type="button" id="goPlansBtn" class="chip active" style="margin-left:6px;">${t('getTokensBtn')}</button>`
        : ''
    }`;
    chatError.classList.remove('hidden');
    document.getElementById('goPlansBtn')?.addEventListener('click', () => switchTab('plans'));
  }
});

document.getElementById('copyInviteBtn').addEventListener('click', async () => {
  const input = document.getElementById('referralLinkInput');
  await navigator.clipboard.writeText(input.value);
  document.getElementById('copyInviteBtn').textContent = t('copiedBtn');
  setTimeout(() => {
    document.getElementById('copyInviteBtn').textContent = t('copyInviteBtn');
  }, 1500);
});

document.querySelectorAll('#moodBar .chip').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const mood = btn.dataset.mood;
    document.querySelectorAll('#moodBar .chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    if (currentUser) currentUser.personaMood = mood;
    await api('/api/mood', { method: 'POST', body: JSON.stringify({ mood }) });
  });
});

document.getElementById('dailyClaimBtn').addEventListener('click', async () => {
  const btn = document.getElementById('dailyClaimBtn');
  try {
    const res = await api('/api/daily-claim', { method: 'POST' });
    if (res.nextClaimAt) {
      if (currentUser) {
        currentUser.nextDailyClaimAt = res.nextClaimAt;
        currentUser.dailyStreak = res.streak;
      }
      try {
        localStorage.setItem(`lolabab_daily_${currentUser?.telegramId || 'anon'}`, String(res.nextClaimAt));
      } catch {}
    }
    if (!res.claimed) {
      return;
    }
    updateQuotaUI(res.tokenBalance);
    btn.disabled = true;
    btn.textContent = `🎉 +${res.tokensAdded} tokens! (Streak: ${res.streak}/7)`;
  } catch (err) {
    btn.textContent = err.message;
  }
});

function playSynthBeat(durationMs = 5000) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const startTime = ctx.currentTime;
    const steps = Math.floor(durationMs / 350);
    for (let i = 0; i < steps; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(i % 2 === 0 ? 110 : 220, startTime + i * 0.35);
      gain.gain.setValueAtTime(0.14, startTime + i * 0.35);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + i * 0.35 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime + i * 0.35);
      osc.stop(startTime + i * 0.35 + 0.28);
    }
    setTimeout(() => ctx.close().catch(() => {}), durationMs + 500);
  } catch {}
}

let selectedDanceStyle = 'salsa';
document.querySelectorAll('#danceStyleBar .chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedDanceStyle = btn.dataset.dance;
    document.querySelectorAll('#danceStyleBar .chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
  });
});

document.getElementById('dancePersonaSelect')?.addEventListener('change', (e) => {
  const p = personas.find((x) => x.id === e.target.value);
  if (p) document.getElementById('danceAvatar').src = p.avatarUrl;
});

document.getElementById('startDanceBtn')?.addEventListener('click', async () => {
  if (!currentUser?.isVip) {
    switchTab('plans');
    return;
  }
  const personaId = document.getElementById('dancePersonaSelect')?.value || getActivePersona()?.id;
  const stage = document.getElementById('danceStage');
  const caption = document.getElementById('danceCaption');
  try {
    const res = await api('/api/dance', {
      method: 'POST',
      body: JSON.stringify({ personaId, style: selectedDanceStyle }),
    });
    updateQuotaUI(res.tokenBalance);
    caption.textContent = res.line;
    stage.classList.add('dancing');
    playSynthBeat(5500);
    setTimeout(() => stage.classList.remove('dancing'), 5600);
  } catch (err) {
    caption.textContent = err.message;
    if (err.message.toLowerCase().includes('vip') || err.message.toLowerCase().includes('token')) {
      setTimeout(() => switchTab('plans'), 900);
    }
  }
});

document.getElementById('langSelect').addEventListener('change', async (e) => {
  const language = e.target.value;
  if (currentUser) currentUser.language = language;
  applyTranslations();
  try {
    await api('/api/language', {
      method: 'POST',
      body: JSON.stringify({ language }),
    });
  } catch (err) {
    console.error('Failed to update language:', err);
  }
});

async function bootstrap() {
  try {
    const [pRes, plansRes] = await Promise.all([
      api('/api/personas'),
      api('/api/plans'),
    ]);
    personas = pRes.personas;
    plans = plansRes.plans;
    renderPersonas();
    renderPlans();
    const danceSel = document.getElementById('dancePersonaSelect');
    if (danceSel) {
      danceSel.innerHTML = personas
        .map((p) => `<option value="${p.id}">${p.name} (${p.vibe})</option>`)
        .join('');
    }
    mainView.classList.remove('hidden');

    const meRes = await api('/api/me');
    currentUser = meRes.user;
    const danceBadge = document.getElementById('danceVipBadge');
    if (danceBadge) {
      danceBadge.textContent = currentUser.isVip ? '✨ VIP UNLOCKED' : '🔒 PRO / VIP';
    }

    document.getElementById('langSelect').value = currentUser.language || 'en';
    const activeMood = currentUser.personaMood || 'playful';
    document.querySelectorAll('#moodBar .chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.mood === activeMood);
    });
    applyTranslations();

    updateQuotaUI(currentUser.tokenBalance);
    document.getElementById('referralCount').textContent = String(currentUser.referralCount);
    document.getElementById('referralLinkInput').value = currentUser.referralLink;

    startTimers();
    const active = getActivePersona();
    renderChatHeader(active);
    const hist = await api(`/api/chat/history?personaId=${encodeURIComponent(active.id)}`);
    renderHistory(hist.history, active);
  } catch (err) {
    mainView.classList.remove('hidden');
    if (personas.length) renderChatHeader(personas[0]);
    chatError.textContent = `${err.message} (Open from @lolababbot in Telegram to chat.)`;
    chatError.classList.remove('hidden');
  }
}

bootstrap();
