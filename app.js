/**
 * E-NOTES: Minimalist Vanilla JS Client
 * Dual-Mode Engine:
 * 1. Full REST API mode when running with Rust Backend (Local / Docker)
 * 2. Automatic LocalStorage Edge mode when deployed on Vercel / Static CDN
 */

// Crisp Vector Artwork Icons (Shared across UI)
const UI_SPEAKER_SVG = '<svg class="speaker-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
const UI_GEAR_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';

// Application State
const state = {
  classrooms: [],
  currentClassId: null,
  previewAsStudent: false,
  sessions: [],
  currentSessionId: null,
  currentDetail: null,
  activeTab: 'vocab',
  flashcardIdx: 0,
  flashcardFlipped: false,
  user: null, // Google OAuth User { sub, name, email, picture, verified }
};

let useLocalStore = false;

// Clean empty initial state — ready for user's own JSON import or new sessions
const SEED_DATA = {
  classrooms: [],
  sessions: [],
  vocabularies: [],
  grammars: []
};

// LocalStorage Controller with clean reset version
const CURRENT_CURRICULUM_VERSION = 'v7_clean_empty_redesign';

const localDb = {
  get(key) {
    const ver = localStorage.getItem('enotes_curriculum_version');
    if (ver !== CURRENT_CURRICULUM_VERSION) {
      // Auto-upgrade local storage to full curriculum
      localStorage.setItem('enotes_sessions', JSON.stringify(SEED_DATA.sessions));
      localStorage.setItem('enotes_vocabularies', JSON.stringify(SEED_DATA.vocabularies));
      localStorage.setItem('enotes_grammars', JSON.stringify(SEED_DATA.grammars));
      localStorage.setItem('enotes_curriculum_version', CURRENT_CURRICULUM_VERSION);
      return JSON.parse(JSON.stringify(SEED_DATA[key]));
    }

    const raw = localStorage.getItem('enotes_' + key);
    if (!raw) {
      if (SEED_DATA[key]) {
        localStorage.setItem('enotes_' + key, JSON.stringify(SEED_DATA[key]));
        return JSON.parse(JSON.stringify(SEED_DATA[key]));
      }
      return [];
    }
    try {
      return JSON.parse(raw);
    } catch (e) {
      return [];
    }
  },
  set(key, val) {
    localStorage.setItem('enotes_' + key, JSON.stringify(val));
  }
};

// LocalStorage API Emulator
function handleLocalApi(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

  // Stats
  if (path === '/api/stats') {
    const s = localDb.get('sessions');
    const v = localDb.get('vocabularies');
    const g = localDb.get('grammars');
    const mastered = v.filter(item => item.status === 'mastered').length;
    return {
      total_sessions: s.length,
      total_vocab: v.length,
      total_grammar: g.length,
      mastered_vocab: mastered,
      learning_vocab: v.length - mastered,
    };
  }

  // Sessions List / Create
  if (path === '/api/sessions') {
    const list = localDb.get('sessions');
    if (method === 'GET') {
      return list.sort((a, b) => b.session_number - a.session_number);
    }
    if (method === 'POST') {
      const targetClassId = body.class_id || state.currentClassId || null;
      const classSessions = targetClassId ? list.filter(i => i.class_id === targetClassId) : list;
      const nextId = list.length > 0 ? Math.max(...list.map(i => i.id)) + 1 : 1;
      const nextNum = body.session_number || (classSessions.length > 0 ? Math.max(...classSessions.map(i => i.session_number)) + 1 : 1);
      const myFriendCode = getOrCreateFriendCode(state.user);
      const newSession = {
        id: nextId,
        class_id: targetClassId,
        session_number: nextNum,
        title: body.title,
        date: body.date || new Date().toISOString().split('T')[0],
        teacher: body.teacher || (state.user ? state.user.name : null),
        goals: body.goals || null,
        notes: body.notes || null,
        owner_email: body.owner_email || (state.user ? state.user.email : 'teacher@enotes.edu'),
        participants: body.participants || [
          {
            id: state.user ? state.user.sub : 'teacher_host',
            name: state.user ? state.user.name : (body.teacher || 'Giáo viên'),
            email: state.user ? state.user.email : 'teacher@enotes.edu',
            avatar: state.user ? (state.user.picture || '') : '',
            role: 'teacher',
            friend_code: myFriendCode,
            joined_at: body.date || new Date().toISOString().split('T')[0]
          }
        ],
        created_at: now,
        updated_at: now,
      };
      list.push(newSession);
      localDb.set('sessions', list);
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        supabaseClient.from('sessions').insert(newSession).then();
      }
      return newSession;
    }
  }

  // Session Detail / Update / Delete
  const sessionMatch = path.match(/^\/api\/sessions\/(\d+)$/);
  if (sessionMatch) {
    const id = parseInt(sessionMatch[1]);
    const list = localDb.get('sessions');
    const idx = list.findIndex(i => i.id === id);

    if (method === 'GET') {
      if (idx === -1) throw new Error('Session not found');
      const vocab = localDb.get('vocabularies').filter(v => v.session_id === id);
      const grammar = localDb.get('grammars').filter(g => g.session_id === id);
      return {
        session: list[idx],
        vocabularies: vocab,
        grammars: grammar,
      };
    }
    if (method === 'PUT') {
      if (idx === -1) throw new Error('Session not found');
      list[idx] = { ...list[idx], ...body, updated_at: now };
      localDb.set('sessions', list);
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        supabaseClient.from('sessions').update(body).eq('id', id).then();
      }
      return list[idx];
    }
    if (method === 'DELETE') {
      if (idx !== -1) {
        list.splice(idx, 1);
        localDb.set('sessions', list);
        // Cascade delete vocab & grammar
        const vocab = localDb.get('vocabularies').filter(v => v.session_id !== id);
        localDb.set('vocabularies', vocab);
        const grammar = localDb.get('grammars').filter(g => g.session_id !== id);
        localDb.set('grammars', grammar);
        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
          supabaseClient.from('sessions').delete().eq('id', id).then();
        }
      }
      return { deleted: true, id };
    }
  }

  // Vocabularies Create with Duplicate Check
  if (path === '/api/vocabularies' && method === 'POST') {
    const list = localDb.get('vocabularies');
    const cleanWord = (body.word || '').trim().toLowerCase();
    const isDup = list.some(v => v.session_id === body.session_id && v.word.trim().toLowerCase() === cleanWord);
    if (isDup) {
      throw new Error(`Từ "${body.word}" đã tồn tại trong buổi học này.`);
    }

    const nextId = list.length > 0 ? Math.max(...list.map(i => i.id)) + 1 : 1;
    const newVocab = {
      id: nextId,
      session_id: body.session_id,
      word: body.word,
      ipa: body.ipa || null,
      pos: body.pos || null,
      meaning: body.meaning,
      example_en: body.example_en || null,
      example_vi: body.example_vi || null,
      status: body.status || 'learning',
      notes: body.notes || null,
      word_forms: Array.isArray(body.word_forms) ? body.word_forms : [],
      created_at: now,
    };
    list.push(newVocab);
    localDb.set('vocabularies', list);
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
      supabaseClient.from('vocabularies').insert(newVocab).then();
    }
    return newVocab;
  }

  // Vocabularies Update / Delete with Duplicate Check
  const vocabMatch = path.match(/^\/api\/vocabularies\/(\d+)$/);
  if (vocabMatch) {
    const id = parseInt(vocabMatch[1]);
    const list = localDb.get('vocabularies');
    const idx = list.findIndex(i => i.id === id);

    if (method === 'PUT') {
      if (idx === -1) throw new Error('Vocabulary not found');
      if (body.word) {
        const cleanWord = body.word.trim().toLowerCase();
        const isDup = list.some(v => v.session_id === list[idx].session_id && v.id !== id && v.word.trim().toLowerCase() === cleanWord);
        if (isDup) {
          throw new Error(`Từ "${body.word}" đã tồn tại trong buổi học này.`);
        }
      }
      list[idx] = { ...list[idx], ...body };
      localDb.set('vocabularies', list);
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        supabaseClient.from('vocabularies').update(body).eq('id', id).then();
      }
      return list[idx];
    }
    if (method === 'DELETE') {
      if (idx !== -1) {
        list.splice(idx, 1);
        localDb.set('vocabularies', list);
        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
          supabaseClient.from('vocabularies').delete().eq('id', id).then();
        }
      }
      return { deleted: true, id };
    }
  }

  // Grammars Create
  if (path === '/api/grammars' && method === 'POST') {
    const list = localDb.get('grammars');
    const nextId = list.length > 0 ? Math.max(...list.map(i => i.id)) + 1 : 1;
    const newGrammar = {
      id: nextId,
      session_id: body.session_id,
      title: body.title,
      structure: body.structure,
      explanation: body.explanation,
      examples: body.examples,
      tips: body.tips || null,
      created_at: now,
    };
    list.push(newGrammar);
    localDb.set('grammars', list);
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
      supabaseClient.from('grammars').insert(newGrammar).then();
    }
    return newGrammar;
  }

  // Grammars Update / Delete
  const grammarMatch = path.match(/^\/api\/grammars\/(\d+)$/);
  if (grammarMatch) {
    const id = parseInt(grammarMatch[1]);
    const list = localDb.get('grammars');
    const idx = list.findIndex(i => i.id === id);

    if (method === 'PUT') {
      if (idx === -1) throw new Error('Grammar not found');
      list[idx] = { ...list[idx], ...body };
      localDb.set('grammars', list);
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        supabaseClient.from('grammars').update(body).eq('id', id).then();
      }
      return list[idx];
    }
    if (method === 'DELETE') {
      if (idx !== -1) {
        list.splice(idx, 1);
        localDb.set('grammars', list);
        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
          supabaseClient.from('grammars').delete().eq('id', id).then();
        }
      }
      return { deleted: true, id };
    }
  }

  // Search
  if (path.startsWith('/api/search')) {
    const query = new URLSearchParams(path.split('?')[1] || '').get('q') || '';
    const q = query.toLowerCase();
    const sessions = localDb.get('sessions').filter(s =>
      (s.title && s.title.toLowerCase().includes(q)) ||
      (s.teacher && s.teacher.toLowerCase().includes(q)) ||
      (s.goals && s.goals.toLowerCase().includes(q)) ||
      (s.notes && s.notes.toLowerCase().includes(q))
    );
    const vocabularies = localDb.get('vocabularies').filter(v =>
      (v.word && v.word.toLowerCase().includes(q)) ||
      (v.meaning && v.meaning.toLowerCase().includes(q)) ||
      (v.example_en && v.example_en.toLowerCase().includes(q)) ||
      (v.example_vi && v.example_vi.toLowerCase().includes(q))
    );
    const grammars = localDb.get('grammars').filter(g =>
      (g.title && g.title.toLowerCase().includes(q)) ||
      (g.structure && g.structure.toLowerCase().includes(q)) ||
      (g.explanation && g.explanation.toLowerCase().includes(q)) ||
      (g.examples && g.examples.toLowerCase().includes(q))
    );
    return { sessions, vocabularies, grammars };
  }

  // Backup Import
  if (path === '/api/backup/import' && method === 'POST') {
    if (body.sessions && body.vocabularies && body.grammars) {
      localDb.set('sessions', body.sessions);
      localDb.set('vocabularies', body.vocabularies);
      localDb.set('grammars', body.grammars);
      return { success: true };
    }
    throw new Error('Dữ liệu sao lưu không đúng định dạng');
  }

  throw new Error(`Endpoint not supported in client mode: ${path}`);
}

// DOM Elements
const el = {
  // Sidebar & Stats
  searchInput: document.getElementById('searchInput'),
  sessionList: document.getElementById('sessionList'),
  sessionListCount: document.getElementById('sessionListCount'),
  btnNewSession: document.getElementById('btnNewSession'),
  btnWelcomeNewSession: document.getElementById('btnWelcomeNewSession'),
  statSessions: document.getElementById('statSessions'),
  statVocab: document.getElementById('statVocab'),
  statGrammar: document.getElementById('statGrammar'),
  statMastered: document.getElementById('statMastered'),
  btnExport: document.getElementById('btnExport'),
  btnImport: document.getElementById('btnImport'),
  importFileInput: document.getElementById('importFileInput'),

  // Views
  sessionView: document.getElementById('sessionView'),
  searchView: document.getElementById('searchView'),
  emptyWelcomeView: document.getElementById('emptyWelcomeView'),
  btnGoHome: document.getElementById('btnGoHome'),
  btnBrandHome: document.getElementById('btnBrandHome'),
  homeGreetingTitle: document.getElementById('homeGreetingTitle'),
  homeAuthPill: document.getElementById('homeAuthPill'),
  homeAuthPillText: document.getElementById('homeAuthPillText'),
  homeCloudPill: document.getElementById('homeCloudPill'),
  homeCloudPillText: document.getElementById('homeCloudPillText'),
  homeJsonDropzone: document.getElementById('homeJsonDropzone'),
  btnHomeImportJson: document.getElementById('btnHomeImportJson'),
  btnHomeSyncCloud: document.getElementById('btnHomeSyncCloud'),
  homeRecentSection: document.getElementById('homeRecentSection'),
  homeRecentCount: document.getElementById('homeRecentCount'),
  homeSessionGrid: document.getElementById('homeSessionGrid'),
  homeEmptyHint: document.getElementById('homeEmptyHint'),

  // Classroom & 3-Role RBAC Elements
  classroomSwitcherBox: document.getElementById('classroomSwitcherBox'),
  classroomSelect: document.getElementById('classroomSelect'),
  activeClassRoleBadge: document.getElementById('activeClassRoleBadge'),
  btnNewClassroom: document.getElementById('btnNewClassroom'),
  btnClassMembers: document.getElementById('btnClassMembers'),
  btnEditClassroom: document.getElementById('btnEditClassroom'),
  rolePreviewBar: document.getElementById('rolePreviewBar'),
  btnHomeCreateClass: document.getElementById('btnHomeCreateClass'),
  btnHomeJoinClass: document.getElementById('btnHomeJoinClass'),
  homeClassroomsSection: document.getElementById('homeClassroomsSection'),
  homeClassroomsCount: document.getElementById('homeClassroomsCount'),
  homeClassroomsGrid: document.getElementById('homeClassroomsGrid'),
  modalClassroom: document.getElementById('modalClassroom'),
  modalClassroomTitle: document.getElementById('modalClassroomTitle'),
  classFormId: document.getElementById('classFormId'),
  classFormName: document.getElementById('classFormName'),
  classFormDesc: document.getElementById('classFormDesc'),
  btnDeleteClassroom: document.getElementById('btnDeleteClassroom'),
  btnSubmitClassroom: document.getElementById('btnSubmitClassroom'),
  modalClassMembers: document.getElementById('modalClassMembers'),
  cmModalTitle: document.getElementById('cmModalTitle'),
  cmModalSubtitle: document.getElementById('cmModalSubtitle'),
  cmCodeVal: document.getElementById('cmCodeVal'),
  btnCopyClassCode: document.getElementById('btnCopyClassCode'),
  cmAddMemberBox: document.getElementById('cmAddMemberBox'),
  inputClassMemberEmail: document.getElementById('inputClassMemberEmail'),
  inputClassMemberName: document.getElementById('inputClassMemberName'),
  selectClassMemberFriend: document.getElementById('selectClassMemberFriend'),
  selectClassMemberRole: document.getElementById('selectClassMemberRole'),
  optRoleTeacher: document.getElementById('optRoleTeacher'),
  btnAddClassMember: document.getElementById('btnAddClassMember'),
  cmAddNotice: document.getElementById('cmAddNotice'),
  cmMembersCount: document.getElementById('cmMembersCount'),
  cmRoleHint: document.getElementById('cmRoleHint'),
  cmMembersList: document.getElementById('cmMembersList'),
  searchResultsList: document.getElementById('searchResultsList'),
  searchQueryLabel: document.getElementById('searchQueryLabel'),

  // Header
  viewSessionBadge: document.getElementById('viewSessionBadge'),
  viewSessionTitle: document.getElementById('viewSessionTitle'),
  viewSessionDate: document.getElementById('viewSessionDate'),
  viewSessionTeacher: document.getElementById('viewSessionTeacher'),
  viewSessionGoalsBox: document.getElementById('viewSessionGoalsBox'),
  viewSessionGoals: document.getElementById('viewSessionGoals'),
  btnEditSession: document.getElementById('btnEditSession'),
  btnDeleteSession: document.getElementById('btnDeleteSession'),

  // Tabs
  tabBtns: document.querySelectorAll('.tab-btn'),
  tabContentVocab: document.getElementById('tabContentVocab'),
  tabContentGrammar: document.getElementById('tabContentGrammar'),
  tabContentNotes: document.getElementById('tabContentNotes'),
  tabContentPractice: document.getElementById('tabContentPractice'),
  tabContentExercise: document.getElementById('tabContentExercise'),
  tabVocabCount: document.getElementById('tabVocabCount'),
  tabGrammarCount: document.getElementById('tabGrammarCount'),
  tabExerciseCount: document.getElementById('tabExerciseCount'),
  countVocabBadge: document.getElementById('countVocabBadge'),
  countGrammarBadge: document.getElementById('countGrammarBadge'),
  countExerciseBadge: document.getElementById('countExerciseBadge'),
  exerciseList: document.getElementById('exerciseList'),
  exerciseListView: document.getElementById('exerciseListView'),
  exerciseRunnerView: document.getElementById('exerciseRunnerView'),

  // Lists
  vocabList: document.getElementById('vocabList'),
  grammarList: document.getElementById('grammarList'),
  sessionNotesText: document.getElementById('sessionNotesText'),
  btnSaveNotes: document.getElementById('btnSaveNotes'),
  flashcardWrapper: document.getElementById('flashcardWrapper'),

  // Buttons for adding items
  btnAddVocab: document.getElementById('btnAddVocab'),
  btnAddGrammar: document.getElementById('btnAddGrammar'),

  // Google OAuth & User Profile Elements
  authSection: document.getElementById('authSection'),
  authLoggedOut: document.getElementById('authLoggedOut'),
  authLoggedIn: document.getElementById('authLoggedIn'),
  btnGoogleLogin: document.getElementById('btnGoogleLogin'),
  btnOAuthSettings: document.getElementById('btnOAuthSettings'),
  btnLogout: document.getElementById('btnLogout'),
  userAvatarImg: document.getElementById('userAvatarImg'),
  userAvatarFallback: document.getElementById('userAvatarFallback'),
  userNameDisplay: document.getElementById('userNameDisplay'),
  userEmailDisplay: document.getElementById('userEmailDisplay'),
  btnCopyFriendCode: document.getElementById('btnCopyFriendCode'),
  userFriendCodeDisplay: document.getElementById('userFriendCodeDisplay'),
  btnOpenFriends: document.getElementById('btnOpenFriends'),
  friendsBadgeCount: document.getElementById('friendsBadgeCount'),
  modalGoogleAuth: document.getElementById('modalGoogleAuth'),
  inputGoogleClientId: document.getElementById('inputGoogleClientId'),
  btnSaveClientId: document.getElementById('btnSaveClientId'),
  clientIdStatus: document.getElementById('clientIdStatus'),
  btnQuickDemoLogin: document.getElementById('btnQuickDemoLogin'),
  demoUserName: document.getElementById('demoUserName'),
  demoUserEmail: document.getElementById('demoUserEmail'),
  googleSignInButtonSlot: document.getElementById('googleSignInButtonSlot'),
  gisHint: document.getElementById('gisHint'),

  // Modern Auth Modal Elements
  authTabBar: document.getElementById('authTabBar'),
  tabBtnLogin: document.getElementById('tabBtnLogin'),
  tabBtnRegister: document.getElementById('tabBtnRegister'),
  formEmailLogin: document.getElementById('formEmailLogin'),
  formEmailRegister: document.getElementById('formEmailRegister'),
  formForgotPassword: document.getElementById('formForgotPassword'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  toggleLoginPw: document.getElementById('toggleLoginPw'),
  btnEmailLogin: document.getElementById('btnEmailLogin'),
  btnShowForgotPassword: document.getElementById('btnShowForgotPassword'),
  authLoginNotice: document.getElementById('authLoginNotice'),
  registerName: document.getElementById('registerName'),
  registerEmail: document.getElementById('registerEmail'),
  registerPassword: document.getElementById('registerPassword'),
  toggleRegPw: document.getElementById('toggleRegPw'),
  btnEmailRegister: document.getElementById('btnEmailRegister'),
  authRegisterNotice: document.getElementById('authRegisterNotice'),
  resetEmail: document.getElementById('resetEmail'),
  btnSendPasswordReset: document.getElementById('btnSendPasswordReset'),
  btnBackToLogin: document.getElementById('btnBackToLogin'),
  authResetNotice: document.getElementById('authResetNotice'),

  // Session Participants & Friend Modal Elements
  btnSessionParticipants: document.getElementById('btnSessionParticipants'),
  sessionParticipantsCount: document.getElementById('sessionParticipantsCount'),
  btnInviteFriendToSession: document.getElementById('btnInviteFriendToSession'),
  modalFriends: document.getElementById('modalFriends'),
  modalMyCodeVal: document.getElementById('modalMyCodeVal'),
  btnModalCopyCode: document.getElementById('btnModalCopyCode'),
  inputAddFriend: document.getElementById('inputAddFriend'),
  btnAddFriendSubmit: document.getElementById('btnAddFriendSubmit'),
  addFriendNotice: document.getElementById('addFriendNotice'),
  friendsCountModal: document.getElementById('friendsCountModal'),
  friendsUlList: document.getElementById('friendsUlList'),
  modalSessionParticipants: document.getElementById('modalSessionParticipants'),
  spModalSessionTitle: document.getElementById('spModalSessionTitle'),
  spModalSessionSub: document.getElementById('spModalSessionSub'),
  spInviteBox: document.getElementById('spInviteBox'),
  selectFriendToInvite: document.getElementById('selectFriendToInvite'),
  btnInviteFriendSubmit: document.getElementById('btnInviteFriendSubmit'),
  inviteFriendNotice: document.getElementById('inviteFriendNotice'),
  spParticipantsCount: document.getElementById('spParticipantsCount'),
  spParticipantsUlList: document.getElementById('spParticipantsUlList'),

  // Mobile Elements
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  appSidebar: document.getElementById('appSidebar'),
  btnMobileMenu: document.getElementById('btnMobileMenu'),
  btnSidebarClose: document.getElementById('btnSidebarClose'),
  mobileRolePill: document.getElementById('mobileRolePill'),

  // Supabase Elements
  btnSupabase: document.getElementById('btnSupabase'),
  modalSupabase: document.getElementById('modalSupabase'),
  inputSupabaseUrl: document.getElementById('inputSupabaseUrl'),
  inputSupabaseKey: document.getElementById('inputSupabaseKey'),
  btnTestSupabase: document.getElementById('btnTestSupabase'),
  btnDisconnectSupabase: document.getElementById('btnDisconnectSupabase'),
  btnSyncToCloud: document.getElementById('btnSyncToCloud'),
  btnPullFromCloud: document.getElementById('btnPullFromCloud'),
  btnCopySql: document.getElementById('btnCopySql'),

  // Modals
  modalSession: document.getElementById('modalSession'),
  modalVocab: document.getElementById('modalVocab'),
  modalGrammar: document.getElementById('modalGrammar'),

  // Forms
  formSession: document.getElementById('formSession'),
  btnSubmitSession: document.getElementById('btnSubmitSession'),
  formVocab: document.getElementById('formVocab'),
  vocabFormWord: document.getElementById('vocabFormWord'),
  vocabDuplicateWarning: document.getElementById('vocabDuplicateWarning'),
  btnSubmitVocab: document.getElementById('btnSubmitVocab'),
  formGrammar: document.getElementById('formGrammar'),
  btnSubmitGrammar: document.getElementById('btnSubmitGrammar'),
};

// API Helpers with automatic fallback
async function api(path, options = {}) {
  if (useLocalStore) {
    return handleLocalApi(path, options);
  }

  try {
    const res = await fetch(path, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    if (!res.ok) {
      // If serverless 404 / 500 on Vercel, switch to localStore automatically
      if (res.status === 404 || res.status === 405 || res.status >= 500) {
        console.warn('Backend unavailable, switching to local storage mode');
        useLocalStore = true;
        return handleLocalApi(path, options);
      }
      const err = await res.text();
      throw new Error(err || `Lỗi HTTP ${res.status}`);
    }
    return await res.json();
  } catch (e) {
    console.warn('Network error, activating client storage mode:', e);
    useLocalStore = true;
    return handleLocalApi(path, options);
  }
}

// Audio Pronunciation using native Web Speech API
let cachedSpeechVoices = [];
function loadSpeechVoices() {
  if ('speechSynthesis' in window) {
    cachedSpeechVoices = window.speechSynthesis.getVoices() || [];
  }
}
if ('speechSynthesis' in window) {
  loadSpeechVoices();
  window.speechSynthesis.onvoiceschanged = loadSpeechVoices;
}

function getVoicePrefs() {
  return {
    accent: localStorage.getItem('enotes_voice_accent') || 'en-US',
    gender: 'female'
  };
}

function initVoiceSelectors() {
  const prefs = getVoicePrefs();
  const accSel = document.getElementById('voiceAccentSelect');
  if (accSel) {
    accSel.value = prefs.accent;
    accSel.addEventListener('change', (e) => {
      localStorage.setItem('enotes_voice_accent', e.target.value);
    });
  }
}
initVoiceSelectors();

function pickBestVoice(accent) {
  if (cachedSpeechVoices.length === 0) loadSpeechVoices();
  const voices = cachedSpeechVoices;
  if (!voices || voices.length === 0) return null;

  const targetLang = (accent || 'en-US').toLowerCase(); // 'en-us' or 'en-gb'
  const femaleKeywords = ['female', 'aria', 'jenny', 'sonia', 'libby', 'samantha', 'victoria', 'karen', 'hazel', 'susan', 'zira', 'sara', 'michelle', 'monica', 'emma', 'amy', 'olivia', 'kate', 'google us english', 'google uk english female'];
  const maleKeywords = ['male', 'guy', 'ryan', 'davis', 'christopher', 'george', 'daniel', 'alex', 'david', 'mark', 'james', 'arthur', 'brian', 'oliver', 'google uk english male'];

  const langVoices = voices.filter(v => (v.lang || '').toLowerCase().replace('_', '-') === targetLang);
  const pool = langVoices.length > 0
    ? langVoices
    : voices.filter(v => (v.lang || '').toLowerCase().startsWith('en'));

  if (pool.length === 0) return null;

  const keywords = femaleKeywords;
  const oppositeKeywords = maleKeywords;

  const scoreVoice = (v) => {
    const name = (v.name || '').toLowerCase();
    let score = 0;
    if ((v.lang || '').toLowerCase().replace('_', '-') === targetLang) score += 40;
    if (name.includes('natural') || name.includes('online')) score += 20;
    if (name.includes('google')) score += 15;
    if (keywords.some(k => name.includes(k))) score += 35;
    if (oppositeKeywords.some(k => name.includes(k)) && !keywords.some(k => name.includes(k))) score -= 25;
    return score;
  };

  const sorted = [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return sorted[0] || null;
}

function speakWord(word, accentOverride = null) {
  if (!('speechSynthesis' in window)) {
    alert('Trình duyệt không hỗ trợ phát âm trực tiếp.');
    return;
  }
  const prefs = getVoicePrefs();
  const accent = accentOverride || prefs.accent;
  const gender = prefs.gender;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(word);
  utter.lang = accent;
  utter.rate = 0.92;

  const chosen = pickBestVoice(accent, gender);
  if (chosen) {
    utter.voice = chosen;
    const lowerName = (chosen.name || '').toLowerCase();
    // Gentle pitch adjustment only if OS voice doesn't explicitly match requested gender
    const looksFemale = ['female', 'aria', 'jenny', 'sonia', 'libby', 'samantha', 'zira', 'hazel', 'susan'].some(k => lowerName.includes(k));
    const looksMale = ['male', 'guy', 'ryan', 'george', 'daniel', 'david', 'mark'].some(k => lowerName.includes(k));
    if (gender === 'female' && looksMale) utter.pitch = 1.25;
    else if (gender === 'male' && looksFemale) utter.pitch = 0.78;
    else utter.pitch = 1.0;
  } else {
    utter.pitch = gender === 'female' ? 1.1 : 0.88;
  }

  window.speechSynthesis.speak(utter);
}
window.speakWord = speakWord;

// Load App Stats
async function loadStats() {
  try {
    const stats = await api('/api/stats');
    el.statSessions.textContent = stats.total_sessions;
    el.statVocab.textContent = stats.total_vocab;
    el.statGrammar.textContent = stats.total_grammar;
    const pct = stats.total_vocab > 0 
      ? Math.round((stats.mastered_vocab / stats.total_vocab) * 100) 
      : 0;
    el.statMastered.textContent = `${pct}%`;
    if (typeof updateSmartReviewBadge === 'function') updateSmartReviewBadge();
    if (typeof updateQuestionBankBadge === 'function') updateQuestionBankBadge();
  } catch (e) {
    console.error('Không thể tải thống kê', e);
  }
}

// Load Session List (filtered by active Classroom)
async function loadSessions(selectId = null) {
  try {
    const allSessions = await api('/api/sessions');
    ensureClassroomsLoaded(allSessions);
    renderClassroomSwitcher();
    applyClassroomPermissions();

    const sessions = state.currentClassId
      ? allSessions.filter(s => s.class_id === state.currentClassId)
      : allSessions;

    state.sessions = sessions;
    el.sessionListCount.textContent = sessions.length;

    renderSessionList();
    await loadStats();

    if (sessions.length > 0) {
      const targetId = selectId || state.currentSessionId || sessions[0].id;
      const found = sessions.find(s => s.id === targetId);
      if (found) {
        selectSession(targetId);
      } else {
        selectSession(sessions[0].id);
      }
    } else {
      showEmptyState();
    }
  } catch (e) {
    alert('Lỗi tải danh sách buổi học: ' + e.message);
  }
}

function renderSessionList() {
  el.sessionList.innerHTML = '';
  state.sessions.forEach(s => {
    const li = document.createElement('li');
    li.className = `session-item ${s.id === state.currentSessionId ? 'active' : ''}`;
    li.onclick = () => selectSession(s.id);

    li.innerHTML = `
      <div class="session-item-top">
        <span class="session-badge">#${s.session_number}</span>
        <span class="session-date">${s.date}</span>
      </div>
      <div class="session-item-title" title="${escapeHtml(s.title)}">${escapeHtml(s.title)}</div>
      <div class="session-item-meta">
        <span>${escapeHtml(s.teacher || 'Tự học')}</span>
      </div>
    `;
    el.sessionList.appendChild(li);
  });
}

// Select a Session
async function selectSession(sessionId) {
  state.currentSessionId = sessionId;
  renderSessionList();

  // Close mobile drawer if open
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');

  try {
    const detail = await api(`/api/sessions/${sessionId}`);
    state.currentDetail = detail;
    renderSessionDetail(detail);

    el.emptyWelcomeView.style.display = 'none';
    el.searchView.style.display = 'none';
    el.sessionView.style.display = 'block';
    if (typeof positionDesktopRightPanel === 'function' && activeRightPanelTab) {
      positionDesktopRightPanel();
    }
  } catch (e) {
    alert('Không thể tải chi tiết buổi học: ' + e.message);
  }
}

function renderSessionDetail(detail) {
  const { session, vocabularies, grammars } = detail;

  el.viewSessionBadge.textContent = `BUỔI #${session.session_number}`;
  el.viewSessionTitle.textContent = session.title;
  el.viewSessionDate.textContent = session.date;
  el.viewSessionTeacher.textContent = session.teacher || 'Chưa cập nhật';

  // Session Participants Roster
  if (!session.participants || !Array.isArray(session.participants)) {
    session.participants = [
      {
        id: 'host_teacher',
        name: session.teacher || (state.user ? state.user.name : 'Giảng viên'),
        email: session.owner_email || (state.user ? state.user.email : 'teacher@enotes.edu'),
        avatar: '',
        role: 'teacher',
        friend_code: 'EN-HOST',
        joined_at: session.date
      }
    ];
  }
  if (el.sessionParticipantsCount) {
    const activeCls = typeof getActiveClassroom === 'function' ? getActiveClassroom() : null;
    if (activeCls) {
      const mCount = (activeCls.members || []).length;
      el.sessionParticipantsCount.textContent = `${activeCls.name} · ${mCount} thành viên`;
    } else {
      el.sessionParticipantsCount.textContent = `${session.participants.length} thành viên`;
    }
  }

  if (session.goals && session.goals.trim()) {
    el.viewSessionGoals.textContent = session.goals;
    el.viewSessionGoalsBox.style.display = 'block';
  } else {
    el.viewSessionGoalsBox.style.display = 'none';
  }

  el.sessionNotesText.value = session.notes || '';

  // Tab counts
  el.tabVocabCount.textContent = vocabularies.length;
  el.tabGrammarCount.textContent = grammars.length;
  el.countVocabBadge.textContent = `${vocabularies.length} từ`;
  el.countGrammarBadge.textContent = `${grammars.length} điểm`;

  renderVocabList(vocabularies);
  renderGrammarList(grammars);
  if (typeof renderExerciseList === 'function') {
    const activeExId = typeof activeRunnerState !== 'undefined' ? activeRunnerState.exerciseId : null;
    const activeExStillInSession = activeExId && getSessionExercises(session.id).some(e => String(e.id) === String(activeExId));
    if (!activeExStillInSession) {
      closeExerciseRunner();
    }
    renderExerciseList();
  }
  renderFlashcardView(vocabularies);
  if (typeof applySavedHighlightsForSession === 'function') {
    applySavedHighlightsForSession();
  }
}

// Render Vocab List
function renderVocabList(vocabularies) {
  el.vocabList.innerHTML = '';
  if (vocabularies.length === 0) {
    el.vocabList.innerHTML = `
      <div class="empty-state" style="padding: 32px 0;">
        <p>Chưa có từ vựng nào trong buổi học này.</p>
        <button class="btn btn-secondary btn-sm" onclick="openVocabModal()">+ Thêm từ vựng đầu tiên</button>
      </div>
    `;
    return;
  }

  const sortedVocabs = [...vocabularies].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  sortedVocabs.forEach(v => {
    const card = document.createElement('div');
    card.className = 'vocab-card';

    const statusLabels = {
      learning: 'Đang học',
      reviewing: 'Cần ôn tập',
      mastered: 'Đã thuộc',
    };

const SPEAKER_ICON_SVG = '<svg class="speaker-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
const GEAR_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';

    card.innerHTML = `
      <div class="vocab-header">
        <div class="vocab-word-group">
          <span class="vocab-word">${escapeHtml(v.word)}</span>
          ${v.ipa ? `<span class="vocab-ipa">${escapeHtml(v.ipa)}</span>` : ''}
          ${v.pos ? `<span class="vocab-pos">${escapeHtml(v.pos)}</span>` : ''}
          <button class="audio-accent-btn" title="Nghe phát âm Anh-Mỹ (US)" onclick="speakWord('${escapeJsString(v.word)}', 'en-US')">
            ${SPEAKER_ICON_SVG}<span>US</span>
          </button>
          <button class="audio-accent-btn" title="Nghe phát âm Anh-Anh (UK)" onclick="speakWord('${escapeJsString(v.word)}', 'en-GB')">
            ${SPEAKER_ICON_SVG}<span>UK</span>
          </button>
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
          <span class="status-pill status-${v.status}" onclick="cycleVocabStatus(${v.id}, '${v.status}')" title="Nhấp để chuyển trạng thái">
            ${statusLabels[v.status] || v.status}
          </span>
          <div class="settings-dropdown-wrap teacher-only">
            <button type="button" class="btn btn-secondary btn-sm" style="padding: 0 8px; min-width: 30px;" title="Tùy chọn từ vựng" onclick="toggleCardSettingsMenu('vocabMenu-${v.id}', event)">${GEAR_ICON_SVG}</button>
            <div class="settings-dropdown-menu" id="vocabMenu-${v.id}" style="min-width: 145px;">
              <button type="button" class="settings-dropdown-item" onclick="closeAllDropdownMenus(); openVocabModal(${v.id})">Chỉnh sửa</button>
              <div class="settings-dropdown-divider"></div>
              <button type="button" class="settings-dropdown-item is-danger" onclick="closeAllDropdownMenus(); deleteVocab(${v.id})">Xóa từ này</button>
            </div>
          </div>
        </div>
      </div>
      <div class="vocab-meaning">${escapeHtml(v.meaning)}</div>
      ${v.example_en ? `
        <div class="vocab-example-box">
          <div class="example-en" style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
            <span><strong>Ví dụ: </strong>${escapeHtml(v.example_en)}</span>
            <button type="button" class="audio-accent-btn" style="flex-shrink: 0;" title="Nghe đọc câu ví dụ (theo giọng US/UK & Nữ/Nam đã chọn)" onclick="speakWord('${escapeJsString(v.example_en)}')">
              ${SPEAKER_ICON_SVG}<span>Nghe</span>
            </button>
          </div>
          ${v.example_vi ? `<div class="example-vi">${escapeHtml(v.example_vi)}</div>` : ''}
        </div>
      ` : ''}
      ${v.notes ? `
        <div class="vocab-footer">
          <span class="vocab-notes">Lưu ý: ${escapeHtml(v.notes)}</span>
        </div>
      ` : ''}
      ${renderVocabWordFormsHtml(v)}
    `;
    el.vocabList.appendChild(card);
  });
}

function getWfPosClass(pos) {
  const p = (pos || '').toLowerCase();
  if (p.startsWith('n')) return 'wf-pos-noun';
  if (p.startsWith('v')) return 'wf-pos-verb';
  if (p.startsWith('adj')) return 'wf-pos-adj';
  if (p.startsWith('adv')) return 'wf-pos-adv';
  return 'wf-pos-other';
}

function renderVocabWordFormsHtml(v) {
  const forms = Array.isArray(v.word_forms) ? v.word_forms : [];
  if (forms.length === 0) {
    return `
      <div class="vocab-wf-section">
        <button type="button" class="vocab-wf-enrich-btn" onclick="enrichExistingVocabWordForms(${v.id}, '${escapeJsString(v.word)}', this)">
          ✨ Tự động tìm Word Forms
        </button>
      </div>
    `;
  }

  const posSummary = [...new Set(forms.map(f => f.pos).filter(Boolean))].join(' · ');
  const rowsHtml = forms.map(f => `
    <div class="vocab-wf-row">
      <span class="wf-pos-badge ${getWfPosClass(f.pos)}">${escapeHtml(f.pos || 'other')}</span>
      <span class="wf-word-text">${escapeHtml(f.word)}</span>
      <button type="button" class="audio-btn" title="Nghe phát âm" onclick="speakWord('${escapeJsString(f.word)}')" style="width: 24px; height: 24px;">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
        </svg>
      </button>
      <span class="wf-meaning-text">${escapeHtml(f.meaning || '')}</span>
    </div>
  `).join('');

  return `
    <div class="vocab-wf-section">
      <button type="button" class="vocab-wf-tab-btn" id="wfTabBtn-${v.id}" onclick="toggleVocabWordForms(${v.id})">
        <span>🧩 Word Forms (${forms.length})</span>
        ${posSummary ? `<span style="opacity: 0.78; font-size: 11px; font-weight: 500;">${escapeHtml(posSummary)}</span>` : ''}
        <span class="wf-chevron">▾</span>
      </button>
      <div class="vocab-wf-panel" id="wfPanel-${v.id}">
        <div class="vocab-wf-grid">${rowsHtml}</div>
      </div>
    </div>
  `;
}

function toggleVocabWordForms(vocabId) {
  const btn = document.getElementById(`wfTabBtn-${vocabId}`);
  const panel = document.getElementById(`wfPanel-${vocabId}`);
  if (!btn || !panel) return;
  const open = !panel.classList.contains('is-open');
  panel.classList.toggle('is-open', open);
  btn.classList.toggle('is-open', open);
}
window.toggleVocabWordForms = toggleVocabWordForms;

// Format grammar structure to break lines cleanly instead of using pipe "|"
function formatGrammarText(text) {
  if (!text) return '';
  return text.split(/\s*\|\s*/g).join('\n');
}

// Render Grammar List
function renderGrammarList(grammars) {
  el.grammarList.innerHTML = '';
  if (grammars.length === 0) {
    el.grammarList.innerHTML = `
      <div class="empty-state" style="padding: 32px 0;">
        <p>Chưa có điểm ngữ pháp nào trong buổi học này.</p>
        <button class="btn btn-secondary btn-sm" onclick="openGrammarModal()">+ Thêm ngữ pháp</button>
      </div>
    `;
    return;
  }

  const sortedGrammars = [...grammars].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  sortedGrammars.forEach(g => {
    const card = document.createElement('div');
    card.className = 'grammar-card';

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start;">
        <h3 class="grammar-title">${escapeHtml(g.title)}</h3>
        <div style="display: flex; gap: 6px;">
          <div class="settings-dropdown-wrap teacher-only">
            <button type="button" class="btn btn-secondary btn-sm" style="padding: 0 8px; min-width: 30px;" title="Tùy chọn ngữ pháp" onclick="toggleCardSettingsMenu('grammarMenu-${g.id}', event)">⚙</button>
            <div class="settings-dropdown-menu" id="grammarMenu-${g.id}" style="min-width: 155px;">
              <button type="button" class="settings-dropdown-item" onclick="closeAllDropdownMenus(); openGrammarModal(${g.id})">✏️ Chỉnh sửa</button>
              <div class="settings-dropdown-divider"></div>
              <button type="button" class="settings-dropdown-item is-danger" onclick="closeAllDropdownMenus(); deleteGrammar(${g.id})">🗑️ Xóa ngữ pháp</button>
            </div>
          </div>
        </div>
      </div>
      <div class="grammar-structure-box">${escapeHtml(formatGrammarText(g.structure))}</div>
      <div class="grammar-explanation">${escapeHtml(g.explanation)}</div>
      <div class="grammar-examples-box">${escapeHtml(g.examples)}</div>
      ${g.tips ? `<div class="grammar-tips-box"><strong>Mẹo / Lưu ý:</strong> ${escapeHtml(g.tips)}</div>` : ''}
    `;
    el.grammarList.appendChild(card);
  });
}

let flashcardEnterDir = null;
let suppressNextFlashcardClick = false;
let flashcardSwipeTransitioning = false;
let flashcardQueueState = {
  key: null,
  queueIds: [],
  totalCount: 0,
  doneCount: 0
};

function getFlashcardVocabs() {
  if (typeof getPracticeVocabList === 'function') {
    return getPracticeVocabList();
  }
  return (state.currentDetail && Array.isArray(state.currentDetail.vocabularies))
    ? state.currentDetail.vocabularies
    : [];
}

function getFlashcardDeckKey() {
  const isSmart = typeof studioState !== 'undefined' && studioState.smartReviewActive;
  return isSmart ? 'smart_review' : `session_${state.currentSessionId || 'none'}`;
}

function resetFlashcardQueue(vocabsList = null) {
  const vocabs = vocabsList || getFlashcardVocabs();
  flashcardQueueState = {
    key: getFlashcardDeckKey(),
    queueIds: vocabs.map(v => String(v.id)),
    totalCount: vocabs.length,
    doneCount: 0
  };
  state.flashcardIdx = 0;
  state.flashcardFlipped = false;
  if (vocabsList === null && vocabs.length > 0) {
    renderFlashcardView(vocabs);
  }
}
window.resetFlashcardQueue = resetFlashcardQueue;

function syncFlashcardQueue(vocabs) {
  const deckKey = getFlashcardDeckKey();
  if (flashcardQueueState.key !== deckKey) {
    resetFlashcardQueue(vocabs);
  } else {
    const validIds = new Set(vocabs.map(v => String(v.id)));
    flashcardQueueState.queueIds = flashcardQueueState.queueIds.filter(id => validIds.has(id));
    flashcardQueueState.totalCount = vocabs.length;
  }
  const byId = new Map(vocabs.map(v => [String(v.id), v]));
  return flashcardQueueState.queueIds.map(id => byId.get(id)).filter(Boolean);
}

function attachFlashcardSwipeHandlers(cardEl) {
  if (!cardEl) return;
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let currentDx = 0;
  let isDragging = false;

  const cueLearning = document.getElementById('fcSwipeCueLearning');
  const cueMastered = document.getElementById('fcSwipeCueMastered');

  const resetCardVisuals = () => {
    cardEl.classList.remove('is-dragging', 'is-swipe-learning', 'is-swipe-mastered');
    cardEl.style.transform = '';
    cardEl.style.opacity = '';
    if (cueLearning) cueLearning.classList.remove('is-visible');
    if (cueMastered) cueMastered.classList.remove('is-visible');
  };

  cardEl.addEventListener('pointerdown', (e) => {
    if (flashcardSwipeTransitioning) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target && e.target.closest('button, a, input, textarea, select')) return;

    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = Date.now();
    currentDx = 0;
    isDragging = false;
  });

  cardEl.addEventListener('pointermove', (e) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!isDragging) {
      // Cancel tracking if the user intends vertical scroll
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        activePointerId = null;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        isDragging = true;
        cardEl.classList.add('is-dragging');
        if (typeof cardEl.setPointerCapture === 'function') {
          try { cardEl.setPointerCapture(e.pointerId); } catch (_) {}
        }
      } else {
        return;
      }
    }

    currentDx = dx;
    const rotateDeg = Math.max(-12, Math.min(12, dx * 0.035));
    const opacity = Math.max(0.48, 1 - Math.abs(dx) / 380);
    cardEl.style.transform = `translateX(${dx}px) rotate(${rotateDeg}deg)`;
    cardEl.style.opacity = String(opacity);

    // Left = Chưa thuộc (learning), Right = Đã thuộc (mastered)
    cardEl.classList.toggle('is-swipe-learning', dx <= -35);
    cardEl.classList.toggle('is-swipe-mastered', dx >= 35);
    if (cueLearning) cueLearning.classList.toggle('is-visible', dx < -24);
    if (cueMastered) cueMastered.classList.toggle('is-visible', dx > 24);
  });

  const finishPointer = (e) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    activePointerId = null;

    if (!isDragging) return;
    isDragging = false;

    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = Math.abs(currentDx) / elapsed; // px/ms
    const shouldDecide = Math.abs(currentDx) >= 55 || (velocity >= 0.35 && Math.abs(currentDx) >= 24);

    // Suppress click toggle right after any horizontal drag gesture
    suppressNextFlashcardClick = true;
    setTimeout(() => { suppressNextFlashcardClick = false; }, 120);

    if (shouldDecide) {
      const isMastered = currentDx > 0; // Right = Đã thuộc, Left = Chưa thuộc
      flashcardSwipeTransitioning = true;
      cardEl.classList.remove('is-dragging');
      cardEl.style.transform = `translateX(${isMastered ? 160 : -160}px) rotate(${isMastered ? 8 : -8}deg)`;
      cardEl.style.opacity = '0';
      setTimeout(() => {
        flashcardSwipeTransitioning = false;
        markCardStatus(isMastered ? 'mastered' : 'learning');
      }, 95);
    } else {
      resetCardVisuals();
    }
  };

  cardEl.addEventListener('pointerup', finishPointer);
  cardEl.addEventListener('pointercancel', (e) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    activePointerId = null;
    isDragging = false;
    resetCardVisuals();
  });
}

// Render Flashcard View
function renderFlashcardView(vocabularies) {
  if (vocabularies.length === 0) {
    el.flashcardWrapper.innerHTML = `
      <div class="empty-state">
        <p>Thêm từ vựng vào buổi học để bắt đầu ôn tập flashcard.</p>
      </div>
    `;
    return;
  }

  const queue = syncFlashcardQueue(vocabularies);
  if (queue.length === 0) {
    el.flashcardWrapper.innerHTML = `
      <div class="flashcard" style="cursor: default;">
        <div class="fc-word" style="font-size: 26px;">🎉 Hoàn thành lượt ôn tập!</div>
        <p style="color: var(--text-secondary); margin: 10px 0 18px; font-size: 14px;">
          Bạn đã đánh dấu <strong>Đã thuộc</strong> toàn bộ <strong>${flashcardQueueState.totalCount}</strong> thẻ trong hàng đợi.
        </p>
        <button type="button" class="btn btn-primary" onclick="resetFlashcardQueue()">
          🔄 Ôn lại tất cả thẻ
        </button>
      </div>
    `;
    return;
  }

  state.flashcardIdx = 0;
  const v = queue[0];
  const wfList = Array.isArray(v.word_forms) ? v.word_forms : [];
  const enterCls = flashcardEnterDir === 'right'
    ? ' enter-from-right'
    : (flashcardEnterDir === 'left' ? ' enter-from-left' : '');
  flashcardEnterDir = null;

  el.flashcardWrapper.innerHTML = `
    <div class="flashcard-progress" style="display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap;">
      <span>Còn <strong>${queue.length}</strong> / ${flashcardQueueState.totalCount} thẻ &bull; Đã thuộc lượt này: <strong>${flashcardQueueState.doneCount}</strong> &bull; Trạng thái: <strong>${v.status}</strong></span>
    </div>

    <div class="flashcard${enterCls}" id="activeFlashcard" onclick="toggleFlashcard()">
      <span class="fc-swipe-cue is-learning" id="fcSwipeCueLearning">&larr; Chưa thuộc (xếp lại)</span>
      <span class="fc-swipe-cue is-mastered" id="fcSwipeCueMastered">Đã thuộc &check; &rarr;</span>

      <div class="fc-word">${escapeHtml(v.word)}</div>
      ${v.ipa ? `<div class="fc-ipa">${escapeHtml(v.ipa)}</div>` : ''}
      <div style="display: flex; gap: 8px; justify-content: center; margin-bottom: 12px;">
        <button type="button" class="audio-accent-btn" style="height: 28px; padding: 0 10px; font-size: 12px;" onclick="event.stopPropagation(); speakWord('${escapeJsString(v.word)}', 'en-US')">
          ${UI_SPEAKER_SVG}<span>US</span>
        </button>
        <button type="button" class="audio-accent-btn" style="height: 28px; padding: 0 10px; font-size: 12px;" onclick="event.stopPropagation(); speakWord('${escapeJsString(v.word)}', 'en-GB')">
          ${UI_SPEAKER_SVG}<span>UK</span>
        </button>
      </div>

      <div class="fc-details" style="display: ${state.flashcardFlipped ? 'block' : 'none'};">
        <div class="fc-meaning">${escapeHtml(v.meaning)}</div>
        ${v.example_en ? `
          <div class="fc-example" style="display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap;">
            <span>"${escapeHtml(v.example_en)}"</span>
            <button type="button" class="audio-accent-btn" onclick="event.stopPropagation(); speakWord('${escapeJsString(v.example_en)}')" title="Nghe câu ví dụ">${UI_SPEAKER_SVG}<span>Nghe</span></button>
          </div>
        ` : ''}
        ${wfList.length > 0 ? `
          <div style="margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; justify-content: center;">
            ${wfList.map(f => `<span class="wf-pos-badge ${getWfPosClass(f.pos)}" style="padding: 3px 8px; font-size: 11px;">${escapeHtml(f.pos)}: ${escapeHtml(f.word)}</span>`).join('')}
          </div>
        ` : ''}
      </div>

      <div class="card-hint">
        &larr; Lướt trái: Chưa thuộc &middot; Nhấp để lật &middot; Lướt phải: Đã thuộc &rarr;
      </div>
    </div>

    <div class="flashcard-controls">
      <button class="btn btn-secondary" onclick="markCardStatus('learning')">&larr; Chưa thuộc</button>
      <button class="btn btn-primary" onclick="markCardStatus('mastered')">Đã thuộc &#10003; &rarr;</button>
    </div>
  `;

  attachFlashcardSwipeHandlers(document.getElementById('activeFlashcard'));
}

function toggleVoiceGenderFromFlashcard() {
  const prefs = getVoicePrefs();
  const next = prefs.gender === 'male' ? 'female' : 'male';
  localStorage.setItem('enotes_voice_gender', next);
  const genSel = document.getElementById('voiceGenderSelect');
  if (genSel) genSel.value = next;
  const vocabs = getFlashcardVocabs();
  if (vocabs.length > 0) renderFlashcardView(vocabs);
}
window.toggleVoiceGenderFromFlashcard = toggleVoiceGenderFromFlashcard;

function toggleFlashcard() {
  if (suppressNextFlashcardClick) {
    suppressNextFlashcardClick = false;
    return;
  }
  state.flashcardFlipped = !state.flashcardFlipped;
  const vocabs = getFlashcardVocabs();
  if (vocabs.length > 0) {
    renderFlashcardView(vocabs);
  }
}

function nextFlashcard() {
  markCardStatus('mastered');
}

function prevFlashcard() {
  markCardStatus('learning');
}

function markCardStatus(newStatus) {
  const vocabs = getFlashcardVocabs();
  const queue = syncFlashcardQueue(vocabs);
  if (queue.length === 0) return;
  const v = queue[0];

  // Update Tinder queue immediately for zero-lag swiping
  state.flashcardFlipped = false;
  v.status = newStatus;
  const currentId = flashcardQueueState.queueIds.shift();
  if (newStatus === 'learning') {
    // Not memorized yet: push to the back of the rotating queue
    if (currentId !== undefined) flashcardQueueState.queueIds.push(currentId);
    flashcardEnterDir = 'right';
  } else {
    // Mastered: remove from queue
    flashcardQueueState.doneCount += 1;
    flashcardEnterDir = 'left';
  }
  renderFlashcardView(vocabs);

  // Persist status & streak asynchronously
  api(`/api/vocabularies/${v.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: newStatus }),
  }).then(() => {
    broadcastRealtimeUpdate('STATUS_CHANGED');
    if (typeof recordStudyActivity === 'function') recordStudyActivity();
    loadStats();
  }).catch((e) => {
    console.warn('Lỗi cập nhật trạng thái flashcard:', e);
  });
}

async function cycleVocabStatus(id, currentStatus) {
  const nextMap = {
    learning: 'reviewing',
    reviewing: 'mastered',
    mastered: 'learning',
  };
  const newStatus = nextMap[currentStatus] || 'learning';

  try {
    await api(`/api/vocabularies/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: newStatus }),
    });
    broadcastRealtimeUpdate('STATUS_CHANGED');
    if (typeof recordStudyActivity === 'function') recordStudyActivity();
    await selectSession(state.currentSessionId);
  } catch (e) {
    alert('Lỗi cập nhật: ' + e.message);
  }
}

function updateHomeStatusPills() {
  if (typeof renderStudyStreakUI === 'function') renderStudyStreakUI();
  if (el.homeGreetingTitle) {
    el.homeGreetingTitle.textContent = state.user && state.user.name
      ? `Xin chào, ${state.user.name}!`
      : 'Chào mừng đến với E-Notes';
  }
  if (el.homeAuthPill && el.homeAuthPillText) {
    if (state.user && state.user.email) {
      el.homeAuthPill.classList.add('is-online');
      el.homeAuthPillText.textContent = `Google: ${state.user.email}`;
    } else {
      el.homeAuthPill.classList.remove('is-online');
      el.homeAuthPillText.textContent = 'Chưa đăng nhập Google';
    }
  }
  if (el.homeCloudPill && el.homeCloudPillText) {
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
      el.homeCloudPill.classList.add('is-online');
      el.homeCloudPillText.textContent = 'Cloud Sync đã kết nối';
    } else {
      el.homeCloudPill.classList.remove('is-online');
      el.homeCloudPillText.textContent = 'Đang kết nối Cloud Sync...';
    }
  }
}

function renderHomeDashboard() {
  updateHomeStatusPills();

  // Render Classrooms Grid on Homepage
  if (el.homeClassroomsSection && el.homeClassroomsGrid) {
    if (state.classrooms && state.classrooms.length > 0) {
      el.homeClassroomsSection.style.display = 'block';
      if (el.homeClassroomsCount) el.homeClassroomsCount.textContent = `${state.classrooms.length} lớp học`;
      el.homeClassroomsGrid.innerHTML = '';
      const allSessions = localDb.get('sessions');
      state.classrooms.forEach(cls => {
        const myRole = getUserRoleInClass(cls);
        const roleMeta = getRoleBadgeMeta(myRole);
        const sessionCount = allSessions.filter(s => s.class_id === cls.id).length;
        const memberCount = (cls.members || []).length;
        const card = document.createElement('div');
        card.className = 'home-session-card';
        card.onclick = () => selectClassroom(cls.id, false);
        card.innerHTML = `
          <div class="home-session-card-top">
            <span class="class-role-badge ${roleMeta.cls}">${roleMeta.html}</span>
            <span class="session-date" style="font-family: var(--font-mono); font-weight: 600;">${escapeHtml(cls.code)}</span>
          </div>
          <div class="home-session-card-title">${escapeHtml(cls.name)}</div>
          <div class="home-session-card-meta">${sessionCount} buổi học &bull; ${memberCount} thành viên</div>
        `;
        el.homeClassroomsGrid.appendChild(card);
      });
    } else {
      el.homeClassroomsSection.style.display = 'none';
    }
  }

  if (!el.homeRecentSection || !el.homeSessionGrid || !el.homeEmptyHint) return;
  if (state.sessions && state.sessions.length > 0) {
    el.homeRecentSection.style.display = 'block';
    el.homeEmptyHint.style.display = 'none';
    if (el.homeRecentCount) el.homeRecentCount.textContent = `${state.sessions.length} buổi học`;
    el.homeSessionGrid.innerHTML = '';
    state.sessions.forEach(s => {
      const card = document.createElement('div');
      card.className = 'home-session-card';
      card.onclick = () => selectSession(s.id);
      card.innerHTML = `
        <div class="home-session-card-top">
          <span class="session-badge">#${s.session_number}</span>
          <span class="session-date">${escapeHtml(s.date || '')}</span>
        </div>
        <div class="home-session-card-title">${escapeHtml(s.title)}</div>
        <div class="home-session-card-meta">${escapeHtml(s.teacher || 'Tự học')}</div>
      `;
      el.homeSessionGrid.appendChild(card);
    });
  } else {
    el.homeRecentSection.style.display = 'none';
    el.homeEmptyHint.style.display = (state.classrooms && state.classrooms.length > 0) ? 'none' : 'block';
  }
}

function showEmptyState() {
  state.currentSessionId = null;
  renderSessionList();
  renderHomeDashboard();
  el.emptyWelcomeView.style.display = 'block';
  el.sessionView.style.display = 'none';
  el.searchView.style.display = 'none';
  if (typeof positionDesktopRightPanel === 'function' && activeRightPanelTab) {
    positionDesktopRightPanel();
  }
}

// Home navigation & Dropzone wiring
el.btnGoHome?.addEventListener('click', () => {
  showEmptyState();
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
});

el.btnBrandHome?.addEventListener('click', () => {
  showEmptyState();
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
});

el.btnHomeImportJson?.addEventListener('click', (e) => {
  e.stopPropagation();
  el.importFileInput?.click();
});

el.btnHomeSyncCloud?.addEventListener('click', () => {
  if (!state.user) {
    openGoogleAuthModal();
  } else if (el.btnSupabase) {
    el.btnSupabase.click();
  }
});

if (el.homeJsonDropzone) {
  el.homeJsonDropzone.addEventListener('click', () => {
    el.importFileInput?.click();
  });
  el.homeJsonDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.homeJsonDropzone.classList.add('drag-over');
  });
  el.homeJsonDropzone.addEventListener('dragleave', () => {
    el.homeJsonDropzone.classList.remove('drag-over');
  });
  el.homeJsonDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.homeJsonDropzone.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) processImportJsonFile(file);
  });
}

// Tab Switching
el.tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    el.tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    state.activeTab = tab;

    el.tabContentVocab.style.display = tab === 'vocab' ? 'block' : 'none';
    el.tabContentGrammar.style.display = tab === 'grammar' ? 'block' : 'none';
    if (el.tabContentExercise) el.tabContentExercise.style.display = tab === 'exercise' ? 'block' : 'none';
    el.tabContentNotes.style.display = tab === 'notes' ? 'block' : 'none';
    el.tabContentPractice.style.display = tab === 'practice' ? 'block' : 'none';
    if (tab === 'exercise' && typeof renderExerciseList === 'function') {
      closeExerciseRunner();
      renderExerciseList();
    }
  });
});

// Modals Handling
function openModal(modal) {
  modal.style.display = 'flex';
  modal.classList.add('active');
}

function closeModal(modal) {
  modal.style.display = 'none';
  modal.classList.remove('active');
}

document.querySelectorAll('[data-close-modal]').forEach(btn => {
  btn.addEventListener('click', () => {
    closeModal(btn.closest('.modal-overlay'));
  });
});

// Session CRUD Modals
function openSessionModal(editSession = null) {
  const today = new Date().toISOString().split('T')[0];
  if (editSession) {
    document.getElementById('modalSessionTitle').textContent = 'Chỉnh sửa buổi học';
    document.getElementById('sessionFormId').value = editSession.id;
    document.getElementById('sessionFormNumber').value = editSession.session_number;
    document.getElementById('sessionFormDate').value = editSession.date;
    document.getElementById('sessionFormTitle').value = editSession.title;
    document.getElementById('sessionFormTeacher').value = editSession.teacher || '';
    document.getElementById('sessionFormGoals').value = editSession.goals || '';
    document.getElementById('sessionFormNotes').value = editSession.notes || '';
  } else {
    document.getElementById('modalSessionTitle').textContent = 'Tạo buổi học mới';
    document.getElementById('sessionFormId').value = '';
    const nextNum = state.sessions.length > 0 
      ? Math.max(...state.sessions.map(s => s.session_number)) + 1 
      : 1;
    document.getElementById('sessionFormNumber').value = nextNum;
    document.getElementById('sessionFormDate').value = today;
    document.getElementById('sessionFormTitle').value = `Buổi ${nextNum}: `;
    document.getElementById('sessionFormTeacher').value = '';
    document.getElementById('sessionFormGoals').value = '';
    document.getElementById('sessionFormNotes').value = '';
  }
  openModal(el.modalSession);
}

el.btnNewSession.onclick = () => openSessionModal();
el.btnWelcomeNewSession.onclick = () => openSessionModal();
el.btnEditSession.onclick = () => {
  if (state.currentDetail) openSessionModal(state.currentDetail.session);
};

let pendingDangerConfirmAction = null;

function showDangerConfirmModal({ title, message, confirmLabel = '🗑️ Xác nhận xóa', onConfirm }) {
  const modal = document.getElementById('modalConfirmDanger');
  const titleEl = document.getElementById('confirmDangerTitle');
  const msgEl = document.getElementById('confirmDangerMessage');
  const confirmBtn = document.getElementById('btnConfirmDanger');
  if (!modal) {
    if (confirm(`${title}\n\n${message}`)) onConfirm?.();
    return;
  }
  if (titleEl) titleEl.textContent = title || 'Cảnh báo xác nhận xóa';
  if (msgEl) msgEl.textContent = message || 'Hành động này không thể hoàn tác.';
  if (confirmBtn) confirmBtn.textContent = confirmLabel;
  pendingDangerConfirmAction = onConfirm || null;
  openModal(modal);
}

document.getElementById('btnCancelDanger')?.addEventListener('click', () => {
  pendingDangerConfirmAction = null;
  closeModal(document.getElementById('modalConfirmDanger'));
});

document.getElementById('btnConfirmDanger')?.addEventListener('click', async () => {
  const fn = pendingDangerConfirmAction;
  pendingDangerConfirmAction = null;
  closeModal(document.getElementById('modalConfirmDanger'));
  if (typeof fn === 'function') await fn();
});

function closeAllDropdownMenus() {
  document.querySelectorAll('.settings-dropdown-menu.is-open').forEach(m => m.classList.remove('is-open'));
}
window.closeAllDropdownMenus = closeAllDropdownMenus;

function clampDropdownMenuToViewport(menuEl) {
  if (!menuEl) return;
  menuEl.style.left = '';
  menuEl.style.right = '';
  const rect = menuEl.getBoundingClientRect();
  if (rect.left < 8) {
    menuEl.style.right = 'auto';
    menuEl.style.left = '0';
    const rect2 = menuEl.getBoundingClientRect();
    if (rect2.right > window.innerWidth - 8) {
      menuEl.style.left = `${Math.max(-rect2.left + 8, window.innerWidth - rect2.right - 8)}px`;
    }
  } else if (rect.right > window.innerWidth - 8) {
    menuEl.style.left = 'auto';
    menuEl.style.right = '0';
  }
}

function toggleCardSettingsMenu(menuId, ev) {
  if (ev) ev.stopPropagation();
  const target = document.getElementById(menuId);
  if (!target) return;
  const wasOpen = target.classList.contains('is-open');
  closeAllDropdownMenus();
  if (!wasOpen) {
    target.classList.add('is-open');
    clampDropdownMenuToViewport(target);
  }
}
window.toggleCardSettingsMenu = toggleCardSettingsMenu;

// Session Settings Dropdown Toggle
const btnSessionSettings = document.getElementById('btnSessionSettings');
const sessionSettingsMenu = document.getElementById('sessionSettingsMenu');
btnSessionSettings?.addEventListener('click', (e) => {
  e.stopPropagation();
  const wasOpen = sessionSettingsMenu?.classList.contains('is-open');
  closeAllDropdownMenus();
  if (!wasOpen && sessionSettingsMenu) {
    sessionSettingsMenu.classList.add('is-open');
    clampDropdownMenuToViewport(sessionSettingsMenu);
  }
});
sessionSettingsMenu?.addEventListener('click', () => {
  sessionSettingsMenu.classList.remove('is-open');
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.settings-dropdown-wrap')) {
    closeAllDropdownMenus();
  }
});

el.btnDeleteSession.onclick = () => {
  if (!state.currentSessionId) return;
  const sTitle = state.currentDetail?.session?.title || `Buổi #${state.currentSessionId}`;
  showDangerConfirmModal({
    title: '⚠️ Cảnh báo xóa buổi học',
    message: `Bạn có chắc chắn muốn xóa vĩnh viễn "${sTitle}" cùng toàn bộ từ vựng, ngữ pháp và bài tập bên trong không? Hành động này không thể hoàn tác.`,
    confirmLabel: '🗑️ Xóa buổi học',
    onConfirm: async () => {
      try {
        await api(`/api/sessions/${state.currentSessionId}`, { method: 'DELETE' });
        broadcastRealtimeUpdate('SESSION_DELETED');
        state.currentSessionId = null;
        await loadSessions();
      } catch (e) {
        alert('Lỗi xóa buổi học: ' + e.message);
      }
    }
  });
};

el.btnSubmitSession.onclick = async (e) => {
  e.preventDefault();
  const id = document.getElementById('sessionFormId').value;
  const num = parseInt(document.getElementById('sessionFormNumber').value) || null;
  const title = document.getElementById('sessionFormTitle').value.trim();
  const date = document.getElementById('sessionFormDate').value;
  const teacher = document.getElementById('sessionFormTeacher').value.trim() || null;
  const goals = document.getElementById('sessionFormGoals').value.trim() || null;
  const notes = document.getElementById('sessionFormNotes').value.trim() || null;

  if (!title) {
    alert('Vui lòng nhập tiêu đề buổi học.');
    return;
  }

  const payload = { session_number: num, title, date, teacher, goals, notes };

  try {
    let saved;
    if (id) {
      saved = await api(`/api/sessions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      saved = await api('/api/sessions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    closeModal(el.modalSession);
    broadcastRealtimeUpdate('SESSION_SAVED', { id: saved.id });
    await loadSessions(saved.id);
  } catch (err) {
    alert('Lỗi lưu buổi học: ' + err.message);
  }
};

// Check duplicate vocabulary word
function checkVocabDuplicate(word, editId = null) {
  if (!word || !word.trim()) return false;
  const clean = word.trim().toLowerCase();

  // Check against current session's vocabularies
  if (state.currentDetail && Array.isArray(state.currentDetail.vocabularies)) {
    return state.currentDetail.vocabularies.some(v =>
      v.word.trim().toLowerCase() === clean && String(v.id) !== String(editId)
    );
  }
  return false;
}

// Vocab Modals
function openVocabModal(id = null) {
  const statusEl = document.getElementById('lookupStatus');
  if (statusEl) statusEl.style.display = 'none';

  if (el.vocabDuplicateWarning) el.vocabDuplicateWarning.style.display = 'none';
  if (el.vocabFormWord) el.vocabFormWord.style.borderColor = '';

  if (id && state.currentDetail) {
    const v = state.currentDetail.vocabularies.find(item => item.id === id);
    if (!v) return;
    document.getElementById('modalVocabTitle').textContent = 'Chỉnh sửa từ vựng';
    document.getElementById('vocabFormId').value = v.id;
    document.getElementById('vocabFormWord').value = v.word;
    document.getElementById('vocabFormIpa').value = v.ipa || '';
    document.getElementById('vocabFormPos').value = v.pos || '';
    document.getElementById('vocabFormMeaning').value = v.meaning;
    document.getElementById('vocabFormExampleEn').value = v.example_en || '';
    document.getElementById('vocabFormExampleVi').value = v.example_vi || '';
    document.getElementById('vocabFormStatus').value = v.status || 'learning';
    document.getElementById('vocabFormNotes').value = v.notes || '';
    renderWordFormsEditor(Array.isArray(v.word_forms) ? v.word_forms : []);
  } else {
    document.getElementById('modalVocabTitle').textContent = 'Thêm từ vựng mới';
    document.getElementById('vocabFormId').value = '';
    document.getElementById('vocabFormWord').value = '';
    document.getElementById('vocabFormIpa').value = '';
    document.getElementById('vocabFormPos').value = '';
    document.getElementById('vocabFormMeaning').value = '';
    document.getElementById('vocabFormExampleEn').value = '';
    document.getElementById('vocabFormExampleVi').value = '';
    document.getElementById('vocabFormStatus').value = 'learning';
    document.getElementById('vocabFormNotes').value = '';
    renderWordFormsEditor([]);
  }
  openModal(el.modalVocab);
}

function hasVietnameseChars(str) {
  return /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i.test(String(str || ''));
}

// Quick Dictionary & Translation API Auto-Fill (supports both EN -> VI and VI -> EN)
async function lookupWordApi(word) {
  const statusEl = document.getElementById('lookupStatus');
  if (!word || !word.trim()) {
    alert('Vui lòng nhập từ tiếng Anh hoặc tiếng Việt cần tra cứu.');
    return;
  }
  const rawInput = word.trim();
  const isViInput = hasVietnameseChars(rawInput);

  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.style.color = 'var(--text-secondary)';
    statusEl.textContent = isViInput
      ? '⏳ Đang dịch tiếng Việt sang tiếng Anh & tra từ điển...'
      : '⏳ Đang tra cứu từ điển & dịch nghĩa...';
  }

  try {
    let cleanWord = rawInput.toLowerCase();

    // If user entered Vietnamese, translate VI -> EN first and populate both fields
    if (isViInput) {
      const viToEnRes = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(rawInput)}&langpair=vi|en`)
        .then(res => res.ok ? res.json() : null)
        .catch(() => null);
      const translatedEn = viToEnRes && viToEnRes.responseData && viToEnRes.responseData.translatedText
        ? String(viToEnRes.responseData.translatedText).trim()
        : '';
      if (!translatedEn || translatedEn.toLowerCase().includes('mymemory') || translatedEn.toLowerCase().includes('warning:')) {
        if (statusEl) {
          statusEl.style.color = '#D97706';
          statusEl.textContent = 'Không dịch được sang tiếng Anh. Vui lòng thử từ khác hoặc nhập thủ công.';
        }
        return;
      }
      cleanWord = translatedEn.replace(/[.!?]+$/g, '').trim().toLowerCase();
      const wordInput = document.getElementById('vocabFormWord');
      const meaningInput = document.getElementById('vocabFormMeaning');
      if (wordInput) wordInput.value = cleanWord;
      if (meaningInput && !meaningInput.value.trim()) meaningInput.value = rawInput;
    }

    const dictPromise = fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`)
      .then(res => res.ok ? res.json() : null)
      .catch(() => null);

    const transPromise = isViInput
      ? Promise.resolve(null)
      : fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanWord)}&langpair=en|vi`)
          .then(res => res.ok ? res.json() : null)
          .catch(() => null);

    const [dictData, transData, autoForms] = await Promise.all([
      dictPromise,
      transPromise,
      fetchWordForms(cleanWord).catch(() => [])
    ]);

    if (autoForms && autoForms.length > 0) {
      renderWordFormsEditor(autoForms);
    }

    let found = isViInput;
    let foundExampleEn = '';

    if (dictData && Array.isArray(dictData) && dictData.length > 0) {
      const entry = dictData[0];

      // IPA Phonetic
      let ipa = entry.phonetic || '';
      if (!ipa && entry.phonetics && entry.phonetics.length > 0) {
        const pWithText = entry.phonetics.find(p => p.text);
        if (pWithText) ipa = pWithText.text;
      }
      if (ipa) {
        document.getElementById('vocabFormIpa').value = ipa;
        found = true;
      }

      // Part of speech & definitions & search across ALL meanings/definitions for an example
      if (entry.meanings && entry.meanings.length > 0) {
        const firstMeaning = entry.meanings[0];
        if (firstMeaning.partOfSpeech) {
          document.getElementById('vocabFormPos').value = firstMeaning.partOfSpeech;
          found = true;
        }
        for (const m of entry.meanings) {
          if (!Array.isArray(m.definitions)) continue;
          for (const d of m.definitions) {
            if (!foundExampleEn && d.example && String(d.example).trim()) {
              foundExampleEn = String(d.example).trim();
            }
          }
          if (foundExampleEn) break;
        }
        if (foundExampleEn) {
          document.getElementById('vocabFormExampleEn').value = foundExampleEn;
          found = true;
        } else if (firstMeaning.definitions && firstMeaning.definitions[0] && firstMeaning.definitions[0].definition && !document.getElementById('vocabFormMeaning').value) {
          document.getElementById('vocabFormMeaning').value = firstMeaning.definitions[0].definition;
        }
      }
    }

    // Translation to Vietnamese (for English input) + Example translation
    const extraTransTasks = [];
    if (!isViInput && transData && transData.responseData && transData.responseData.translatedText) {
      const viMeaning = transData.responseData.translatedText.trim().toLowerCase();
      if (viMeaning && !viMeaning.includes('mymemory') && !viMeaning.includes('warning:')) {
        document.getElementById('vocabFormMeaning').value = viMeaning;
        found = true;
      }
    }

    if (foundExampleEn) {
      extraTransTasks.push(
        fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(foundExampleEn)}&langpair=en|vi`)
          .then(res => res.ok ? res.json() : null)
          .then(exTrans => {
            const viEx = exTrans && exTrans.responseData && exTrans.responseData.translatedText
              ? String(exTrans.responseData.translatedText).trim()
              : '';
            if (viEx && !viEx.toLowerCase().includes('mymemory') && !viEx.toLowerCase().includes('warning:')) {
              const exViEl = document.getElementById('vocabFormExampleVi');
              if (exViEl) exViEl.value = viEx;
            }
          })
          .catch(() => null)
      );
    }
    if (extraTransTasks.length > 0) await Promise.all(extraTransTasks);

    if (statusEl) {
      if (found) {
        statusEl.style.color = '#059669';
        statusEl.textContent = foundExampleEn
          ? '✓ Đã tự động điền từ, IPA, từ loại, ví dụ & nghĩa tiếng Việt!'
          : '✓ Đã tự động điền từ, IPA, từ loại & nghĩa (từ điển chưa có câu ví dụ mẫu cho từ này).';
      } else {
        statusEl.style.color = '#D97706';
        statusEl.textContent = 'Không tìm thấy dữ liệu tự động, bạn vui lòng nhập thủ công.';
      }
    }
  } catch (err) {
    if (statusEl) {
      statusEl.style.color = '#DC2626';
      statusEl.textContent = 'Lỗi tra cứu: ' + err.message;
    }
  }
}

document.getElementById('btnLookupFromVi')?.addEventListener('click', () => {
  const viText = document.getElementById('vocabFormMeaning')?.value.trim() || '';
  if (!viText) {
    alert('Vui lòng nhập nghĩa tiếng Việt trước khi tìm từ tiếng Anh.');
    return;
  }
  lookupWordApi(viText);
});

document.getElementById('btnQuickLookup')?.addEventListener('click', () => {
  const word = document.getElementById('vocabFormWord').value;
  lookupWordApi(word);
});

document.getElementById('vocabFormWord')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    lookupWordApi(e.target.value);
  }
});

// Realtime duplicate check on typing
document.getElementById('vocabFormWord')?.addEventListener('input', (e) => {
  const word = e.target.value.trim();
  const editId = document.getElementById('vocabFormId').value;
  const warnEl = document.getElementById('vocabDuplicateWarning');
  if (!warnEl) return;

  if (word && checkVocabDuplicate(word, editId)) {
    warnEl.style.display = 'block';
    warnEl.textContent = `⚠️ Từ "${word}" đã tồn tại trong buổi học này! Vui lòng không thêm trùng lặp.`;
    e.target.style.borderColor = '#DC2626';
  } else {
    warnEl.style.display = 'none';
    e.target.style.borderColor = '';
  }
});

el.btnAddVocab.onclick = () => openVocabModal();

async function deleteVocab(id) {
  if (confirm('Xóa từ vựng này?')) {
    try {
      await api(`/api/vocabularies/${id}`, { method: 'DELETE' });
      broadcastRealtimeUpdate('VOCAB_DELETED');
      await selectSession(state.currentSessionId);
    } catch (e) {
      alert('Lỗi xóa từ vựng: ' + e.message);
    }
  }
}

// ==========================================================================
// Word Forms Lookup & Editor Engine (Noun / Verb / Adjective / Adverb)
// ==========================================================================

const VALID_WF_SUFFIXES = new Set([
  '', 'e', 's', 'es', 'ed', 'd', 'ing', 'ingly', 'edly', 'edness',
  'er', 'or', 'ar', 'ee', 'eer', 'ist', 'ism', 'ize', 'ise', 'ify', 'fy',
  'ate', 'ated', 'ating', 'ation', 'ations', 'ative', 'atory',
  'ion', 'ions', 'tion', 'tions', 'ition', 'sion', 'ssion', 'ional', 'ionally',
  'al', 'ial', 'ual', 'ally', 'ially', 'ually', 'ic', 'ical', 'ically',
  'ive', 'ively', 'iveness', 'ous', 'ious', 'eous', 'ously', 'ousness',
  'ful', 'fully', 'fulness', 'less', 'lessly', 'lessness',
  'able', 'ible', 'ably', 'ibly', 'ability', 'ibility',
  'ment', 'ments', 'mental', 'ness', 'ance', 'ence', 'ancy', 'ency', 'ant', 'ent', 'antly', 'ently',
  'ity', 'ety', 'ty', 'ly', 'y', 'ily', 'iness', 'ier', 'iest', 'ied', 'ies',
  'ary', 'ory', 'ery', 'ry', 'age', 'ure', 'ture', 'ature',
  'ship', 'hood', 'ward', 'wards', 'wise', 'ization', 'isation'
]);

function extractWordStem(word) {
  let w = (word || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return { stem: w, isConsonantY: false };

  // Normalize common British/American spellings for broader match
  if (w.endsWith('our')) w = w.slice(0, -3) + 'or';
  if (w.endsWith('oural')) w = w.slice(0, -5) + 'oral';
  if (w.endsWith('ise')) w = w.slice(0, -3) + 'ize';

  const suffixes = [
    'ational', 'tional', 'ization', 'isation', 'fulness', 'ousness', 'iveness',
    'ability', 'ibility', 'ically', 'ously', 'ively', 'fully', 'lessly', 'ingly',
    'ation', 'ition', 'sion', 'tion', 'ment', 'ness', 'ance', 'ence',
    'able', 'ible', 'ical', 'ious', 'eous', 'less', 'ship', 'hood',
    'ize', 'ise', 'ify', 'ate', 'ful', 'ous', 'ive', 'ist', 'ism',
    'ity', 'ing', 'ary', 'ory', 'al', 'ly', 'ed', 'er', 'or', 'ic'
  ];

  for (const suf of suffixes) {
    if (w.endsWith(suf) && w.length - suf.length >= 4) {
      let stem = w.slice(0, -suf.length);
      // Handle doubled final consonant (e.g. 'stopping' -> 'stop')
      if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
        stem = stem.slice(0, -1);
      }
      return { stem, isConsonantY: false };
    }
  }

  // Only strip trailing -y if preceded by a CONSONANT (e.g. 'happy' -> 'happ', NOT 'annoy'/'enjoy')
  if (w.endsWith('y') && w.length >= 5 && !'aeiou'.includes(w[w.length - 2])) {
    return { stem: w.slice(0, -1), isConsonantY: true };
  }

  // Strip silent trailing -e after a consonant (e.g. 'create' -> 'creat', 'nerve' -> 'nerv')
  if (w.endsWith('e') && w.length >= 5 && !'aeiou'.includes(w[w.length - 2])) {
    return { stem: w.slice(0, -1), isConsonantY: false };
  }

  // Keep full root intact (never blindly chop last letter!)
  return { stem: w, isConsonantY: false };
}

function isMorphologicalFamily(candidate, stemInfo, cleanWord) {
  if (candidate === cleanWord) return true;
  const { stem, isConsonantY } = stemInfo;
  if (!candidate.startsWith(stem)) return false;

  let rem = candidate.slice(stem.length);

  // For consonant + y stems (e.g. happy -> happ), only allow y or i-linked suffixes (prevents happy -> happen)
  if (isConsonantY) {
    return rem === 'y' || (rem.startsWith('i') && VALID_WF_SUFFIXES.has(rem));
  }

  // Allow 1 doubled final consonant before vowel suffix (e.g. stop -> stopping, big -> bigger)
  if (rem.length >= 2 && rem[0] === stem[stem.length - 1] && VALID_WF_SUFFIXES.has(rem.slice(1))) {
    return true;
  }

  // Allow silent -e retained before consonant suffix (e.g. creat -> create, nerv -> nerve, care -> careful)
  if (rem.startsWith('e') && rem.length > 1 && VALID_WF_SUFFIXES.has(rem.slice(1))) {
    return true;
  }

  return VALID_WF_SUFFIXES.has(rem);
}

async function fetchWordForms(rawWord) {
  const clean = (rawWord || '').trim().toLowerCase();
  if (!clean || clean.includes(' ') || !/^[a-z-]+$/.test(clean)) {
    return [];
  }

  const stemInfo = extractWordStem(clean);
  const stem = stemInfo.stem;
  if (stem.length < 3) return [];

  try {
    const res = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(stem)}*&md=dpf&max=45`);
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items) || items.length === 0) return [];

    const posMap = { n: 'noun', v: 'verb', adj: 'adj', adv: 'adv' };
    const candidatesByPos = { noun: [], verb: [], adj: [], adv: [] };

    items.forEach(item => {
      const w = (item.word || '').toLowerCase();
      if (!w || w.includes(' ') || w.includes('-') || w.length < stem.length) return;
      // Strictly verify candidate is a real English morphological derivative of the stem
      if (!isMorphologicalFamily(w, stemInfo, clean)) return;

      const tags = item.tags || [];
      const freqTag = tags.find(t => t.startsWith('f:'));
      const freq = freqTag ? parseFloat(freqTag.slice(2)) : 0;

      // Skip ultra-rare archaic words unless it's the input word itself
      if (freq < 0.15 && w !== clean) return;

      const rawDef = (item.defs && item.defs[0]) ? item.defs[0].split('\t').slice(1).join(' ').trim() : '';
      const shortDef = rawDef.replace(/^\([^)]+\)\s*/, '').split(';')[0].trim();

      tags.forEach(t => {
        const mapped = posMap[t];
        if (!mapped) return;
        // Avoid duplicate word within the same POS
        if (!candidatesByPos[mapped].some(c => c.word === w)) {
          candidatesByPos[mapped].push({
            word: w,
            pos: mapped,
            freq,
            defEn: shortDef
          });
        }
      });
    });

    // Pick top 1-2 most frequent forms per POS (max 6 total)
    const selected = [];
    const seenWordPos = new Set();
    ['noun', 'verb', 'adj', 'adv'].forEach(pos => {
      const list = candidatesByPos[pos].sort((a, b) => b.freq - a.freq);
      let taken = 0;
      for (const c of list) {
        if (taken >= 2 || selected.length >= 6) break;
        // Skip trivial plural / -ing if we already have a strong form in this POS
        if (taken >= 1 && (c.word.endsWith('s') || c.word.endsWith('ing') || c.word.endsWith('ed'))) continue;
        const key = `${c.word}|${c.pos}`;
        if (!seenWordPos.has(key)) {
          seenWordPos.add(key);
          selected.push(c);
          taken++;
        }
      }
    });

    if (selected.length === 0) return [];

    // Translate meanings to Vietnamese in parallel (best-effort)
    const translated = await Promise.all(selected.map(async (item) => {
      let meaningVi = item.defEn || '';
      try {
        const q = item.word;
        const tRes = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|vi`);
        if (tRes.ok) {
          const tData = await tRes.json();
          if (tData?.responseData?.translatedText) {
            meaningVi = tData.responseData.translatedText;
          }
        }
      } catch (e) {}
      return {
        word: item.word,
        pos: item.pos,
        meaning: meaningVi
      };
    }));

    return translated;
  } catch (err) {
    console.warn('Lỗi tra cứu Word Forms:', err);
    return [];
  }
}

function renderWordFormsEditor(forms = []) {
  const container = document.getElementById('vocabWordFormsEditor');
  if (!container) return;
  container.innerHTML = '';

  if (!forms || forms.length === 0) {
    container.innerHTML = `<div style="font-size: 11.5px; color: var(--text-muted); padding: 4px 2px;">Chưa có Word Forms. Bấm <strong>✨ Tự tìm Word Forms</strong> hoặc hệ thống sẽ tự lấy khi bạn bấm <strong>Tra cứu từ vựng / Lưu</strong>.</div>`;
    return;
  }

  forms.forEach(f => appendWordFormEditorRow(f));
}

function appendWordFormEditorRow(f = { pos: 'noun', word: '', meaning: '' }) {
  const container = document.getElementById('vocabWordFormsEditor');
  if (!container) return;
  // Remove empty placeholder message if present
  if (container.querySelectorAll('.wf-editor-row').length === 0) {
    container.innerHTML = '';
  }

  const row = document.createElement('div');
  row.className = 'wf-editor-row';
  row.innerHTML = `
    <select class="form-select wf-input-pos">
      <option value="noun" ${f.pos === 'noun' ? 'selected' : ''}>noun</option>
      <option value="verb" ${f.pos === 'verb' ? 'selected' : ''}>verb</option>
      <option value="adj" ${f.pos === 'adj' || f.pos === 'adjective' ? 'selected' : ''}>adj</option>
      <option value="adv" ${f.pos === 'adv' || f.pos === 'adverb' ? 'selected' : ''}>adv</option>
    </select>
    <input type="text" class="form-input wf-input-word" placeholder="Từ..." value="${escapeHtml(f.word || '')}" style="flex: 1;">
    <input type="text" class="form-input wf-input-meaning" placeholder="Nghĩa tiếng Việt..." value="${escapeHtml(f.meaning || '')}" style="flex: 1.4;">
    <button type="button" class="wf-editor-del" title="Xóa dòng">&times;</button>
  `;
  row.querySelector('.wf-editor-del').onclick = () => {
    row.remove();
    if (container.querySelectorAll('.wf-editor-row').length === 0) {
      renderWordFormsEditor([]);
    }
  };
  container.appendChild(row);
}

function collectWordFormsFromEditor() {
  const container = document.getElementById('vocabWordFormsEditor');
  if (!container) return [];
  const rows = container.querySelectorAll('.wf-editor-row');
  const result = [];
  rows.forEach(row => {
    const pos = row.querySelector('.wf-input-pos')?.value || 'noun';
    const word = (row.querySelector('.wf-input-word')?.value || '').trim();
    const meaning = (row.querySelector('.wf-input-meaning')?.value || '').trim();
    if (word) {
      result.push({ pos, word, meaning });
    }
  });
  return result;
}

async function enrichExistingVocabWordForms(vocabId, word, btnEl) {
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ Đang tìm Word Forms...';
  }
  const forms = await fetchWordForms(word);
  if (!forms || forms.length === 0) {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Không tìm thấy Word Forms khác';
    }
    return;
  }
  try {
    await api(`/api/vocabularies/${vocabId}`, {
      method: 'PUT',
      body: JSON.stringify({ word_forms: forms })
    });
    broadcastRealtimeUpdate('VOCAB_SAVED');
    await selectSession(state.currentSessionId);
    setTimeout(() => toggleVocabWordForms(vocabId), 60);
  } catch (err) {
    alert('Lỗi lưu Word Forms: ' + err.message);
  }
}
window.enrichExistingVocabWordForms = enrichExistingVocabWordForms;

document.getElementById('btnAutoWordForms')?.addEventListener('click', async () => {
  const word = (document.getElementById('vocabFormWord')?.value || '').trim();
  const statusEl = document.getElementById('wfLookupStatus');
  if (!word) {
    alert('Vui lòng nhập từ tiếng Anh ở ô trên trước.');
    return;
  }
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.textContent = '⏳ Đang tìm tất cả Word Forms (n, v, adj, adv)...';
  }
  const forms = await fetchWordForms(word);
  if (forms.length > 0) {
    renderWordFormsEditor(forms);
    if (statusEl) statusEl.textContent = `✓ Đã tìm thấy ${forms.length} Word Forms cho "${word}".`;
  } else {
    if (statusEl) statusEl.textContent = `Không tìm thấy Word Forms tự động cho "${word}". Bạn có thể bấm "+ Thêm" để nhập tay.`;
  }
});

document.getElementById('btnAddManualWordForm')?.addEventListener('click', () => {
  appendWordFormEditorRow({ pos: 'noun', word: '', meaning: '' });
});

el.btnSubmitVocab.onclick = async (e) => {
  e.preventDefault();
  const id = document.getElementById('vocabFormId').value;
  const word = document.getElementById('vocabFormWord').value.trim();
  const meaning = document.getElementById('vocabFormMeaning').value.trim();

  if (!word || !meaning) {
    alert('Vui lòng nhập từ và nghĩa tiếng Việt.');
    return;
  }

  // Prevent saving duplicate word
  if (checkVocabDuplicate(word, id)) {
    if (el.vocabDuplicateWarning) {
      el.vocabDuplicateWarning.style.display = 'block';
      el.vocabDuplicateWarning.textContent = `⚠️ Từ "${word}" đã tồn tại trong bài học này! Vui lòng không thêm trùng lặp.`;
    }
    if (el.vocabFormWord) el.vocabFormWord.style.borderColor = '#DC2626';
    alert(`Từ "${word}" đã tồn tại trong bài học này. Vui lòng chỉnh sửa từ đã có hoặc nhập từ khác.`);
    return;
  }

  let wordForms = collectWordFormsFromEditor();
  // Auto-fetch Word Forms on new single-word creation if editor is empty
  if (!id && wordForms.length === 0 && /^[a-zA-Z-]+$/.test(word)) {
    const origLabel = el.btnSubmitVocab.textContent;
    el.btnSubmitVocab.disabled = true;
    el.btnSubmitVocab.textContent = '⏳ Đang lấy Word Forms...';
    try {
      wordForms = await fetchWordForms(word);
    } catch (wfErr) {
      wordForms = [];
    } finally {
      el.btnSubmitVocab.disabled = false;
      el.btnSubmitVocab.textContent = origLabel;
    }
  }

  const payload = {
    session_id: state.currentSessionId,
    word,
    ipa: document.getElementById('vocabFormIpa').value.trim() || null,
    pos: document.getElementById('vocabFormPos').value.trim() || null,
    meaning,
    example_en: document.getElementById('vocabFormExampleEn').value.trim() || null,
    example_vi: document.getElementById('vocabFormExampleVi').value.trim() || null,
    status: document.getElementById('vocabFormStatus').value,
    notes: document.getElementById('vocabFormNotes').value.trim() || null,
    word_forms: wordForms,
  };

  try {
    if (id) {
      await api(`/api/vocabularies/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await api('/api/vocabularies', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    closeModal(el.modalVocab);
    broadcastRealtimeUpdate('VOCAB_SAVED');
    await selectSession(state.currentSessionId);
  } catch (err) {
    alert('Lỗi lưu từ vựng: ' + err.message);
  }
};

// Grammar Modals
function openGrammarModal(id = null) {
  if (id && state.currentDetail) {
    const g = state.currentDetail.grammars.find(item => item.id === id);
    if (!g) return;
    document.getElementById('modalGrammarTitle').textContent = 'Chỉnh sửa ngữ pháp';
    document.getElementById('grammarFormId').value = g.id;
    document.getElementById('grammarFormTitle').value = g.title;
    document.getElementById('grammarFormStructure').value = g.structure;
    document.getElementById('grammarFormExplanation').value = g.explanation;
    document.getElementById('grammarFormExamples').value = g.examples;
    document.getElementById('grammarFormTips').value = g.tips || '';
  } else {
    document.getElementById('modalGrammarTitle').textContent = 'Thêm ngữ pháp mới';
    document.getElementById('grammarFormId').value = '';
    document.getElementById('grammarFormTitle').value = '';
    document.getElementById('grammarFormStructure').value = '';
    document.getElementById('grammarFormExplanation').value = '';
    document.getElementById('grammarFormExamples').value = '';
    document.getElementById('grammarFormTips').value = '';
  }
  openModal(el.modalGrammar);
}

el.btnAddGrammar.onclick = () => openGrammarModal();

async function deleteGrammar(id) {
  if (confirm('Xóa điểm ngữ pháp này?')) {
    try {
      await api(`/api/grammars/${id}`, { method: 'DELETE' });
      broadcastRealtimeUpdate('GRAMMAR_DELETED');
      await selectSession(state.currentSessionId);
    } catch (e) {
      alert('Lỗi xóa ngữ pháp: ' + e.message);
    }
  }
}

el.btnSubmitGrammar.onclick = async (e) => {
  e.preventDefault();
  const id = document.getElementById('grammarFormId').value;
  const title = document.getElementById('grammarFormTitle').value.trim();
  const structure = formatGrammarText(document.getElementById('grammarFormStructure').value.trim());
  const explanation = document.getElementById('grammarFormExplanation').value.trim();
  const examples = document.getElementById('grammarFormExamples').value.trim();

  if (!title || !structure || !explanation || !examples) {
    alert('Vui lòng điền đủ các trường bắt buộc của cấu trúc ngữ pháp.');
    return;
  }

  const payload = {
    session_id: state.currentSessionId,
    title,
    structure,
    explanation,
    examples,
    tips: document.getElementById('grammarFormTips').value.trim() || null,
  };

  try {
    if (id) {
      await api(`/api/grammars/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await api('/api/grammars', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    closeModal(el.modalGrammar);
    broadcastRealtimeUpdate('GRAMMAR_SAVED');
    await selectSession(state.currentSessionId);
  } catch (err) {
    alert('Lỗi lưu ngữ pháp: ' + err.message);
  }
};

// Save Session Notes
el.btnSaveNotes.onclick = async () => {
  if (!state.currentSessionId) return;
  const notes = el.sessionNotesText.value;
  try {
    await api(`/api/sessions/${state.currentSessionId}`, {
      method: 'PUT',
      body: JSON.stringify({ notes }),
    });
    alert('Đã lưu ghi chú thành công!');
  } catch (e) {
    alert('Lỗi lưu ghi chú: ' + e.message);
  }
};

// Search handling with debounce
let searchTimer = null;
el.searchInput.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (!q) {
    el.searchView.style.display = 'none';
    if (state.currentSessionId) {
      el.sessionView.style.display = 'block';
    } else {
      el.emptyWelcomeView.style.display = 'block';
    }
    return;
  }

  searchTimer = setTimeout(() => doSearch(q), 250);
});

async function doSearch(q) {
  try {
    const res = await api(`/api/search?q=${encodeURIComponent(q)}`);
    el.sessionView.style.display = 'none';
    el.emptyWelcomeView.style.display = 'none';
    el.searchView.style.display = 'block';
    el.searchQueryLabel.textContent = q;

    const { sessions, vocabularies, grammars } = res;
    const total = sessions.length + vocabularies.length + grammars.length;

    if (total === 0) {
      el.searchResultsList.innerHTML = `
        <div class="empty-state">
          <p>Không tìm thấy kết quả nào phù hợp.</p>
        </div>
      `;
      return;
    }

    let html = '';

    if (vocabularies.length > 0) {
      html += `<h3 style="font-size: 14px; margin: 16px 0 8px; color: var(--text-secondary);">Từ vựng (${vocabularies.length})</h3>`;
      html += '<div class="vocab-list">';
      const sortedVocabs = [...vocabularies].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  sortedVocabs.forEach(v => {
        html += `
          <div class="vocab-card" onclick="selectSession(${v.session_id})" style="cursor: pointer;">
            <div class="vocab-word-group">
              <span class="vocab-word">${escapeHtml(v.word)}</span>
              ${v.ipa ? `<span class="vocab-ipa">${escapeHtml(v.ipa)}</span>` : ''}
              <span class="vocab-pos">${escapeHtml(v.meaning)}</span>
            </div>
            ${v.example_en ? `<div class="example-en" style="margin-top: 4px; font-size: 12px;">${escapeHtml(v.example_en)}</div>` : ''}
          </div>
        `;
      });
      html += '</div>';
    }

    if (grammars.length > 0) {
      html += `<h3 style="font-size: 14px; margin: 20px 0 8px; color: var(--text-secondary);">Ngữ pháp (${grammars.length})</h3>`;
      html += '<div class="grammar-list">';
      const sortedGrammars = [...grammars].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  sortedGrammars.forEach(g => {
        html += `
          <div class="grammar-card" onclick="selectSession(${g.session_id})" style="cursor: pointer;">
            <div class="grammar-title">${escapeHtml(g.title)}</div>
            <div class="grammar-structure-box" style="margin-bottom: 4px;">${escapeHtml(formatGrammarText(g.structure))}</div>
            <div style="font-size: 12px; color: var(--text-secondary);">${escapeHtml(g.explanation)}</div>
          </div>
        `;
      });
      html += '</div>';
    }

    if (sessions.length > 0) {
      html += `<h3 style="font-size: 14px; margin: 20px 0 8px; color: var(--text-secondary);">Buổi học (${sessions.length})</h3>`;
      html += '<div style="display: flex; flex-direction: column; gap: 8px;">';
      sessions.forEach(s => {
        html += `
          <div class="vocab-card" onclick="selectSession(${s.id})" style="cursor: pointer;">
            <div style="font-weight: 700;">#${s.session_number}: ${escapeHtml(s.title)}</div>
            <div style="font-size: 12px; color: var(--text-muted);">${s.date} - ${escapeHtml(s.teacher || 'Tự học')}</div>
          </div>
        `;
      });
      html += '</div>';
    }

    el.searchResultsList.innerHTML = html;
  } catch (e) {
    alert('Lỗi tìm kiếm: ' + e.message);
  }
}

function downloadJsonFile(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function slugifyFileName(str) {
  return String(str || 'enotes')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'enotes';
}

// Classroom-level Export JSON (Outer sidebar button)
el.btnExport.onclick = () => {
  const activeCls = typeof getActiveClassroom === 'function' ? getActiveClassroom() : null;
  const allSessions = localDb.get('sessions') || [];
  const allVocabs = localDb.get('vocabularies') || [];
  const allGrammars = localDb.get('grammars') || [];
  const allExercises = localDb.get('exercises') || [];

  if (activeCls) {
    const classSessions = allSessions.filter(s => String(s.class_id) === String(activeCls.id));
    const sIds = new Set(classSessions.map(s => String(s.id)));
    const classVocabs = allVocabs.filter(v => sIds.has(String(v.session_id)));
    const classGrammars = allGrammars.filter(g => sIds.has(String(g.session_id)));
    const classExercises = allExercises.filter(ex => sIds.has(String(ex.session_id)));

    const payload = {
      type: 'enotes_classroom',
      classroom: activeCls,
      sessions: classSessions,
      vocabularies: classVocabs,
      grammars: classGrammars,
      exercises: classExercises,
      exported_at: new Date().toISOString()
    };
    downloadJsonFile(`lop_${slugifyFileName(activeCls.name)}.json`, payload);
  } else {
    const payload = {
      type: 'enotes_backup',
      classrooms: localDb.get('classrooms') || [],
      sessions: allSessions,
      vocabularies: allVocabs,
      grammars: allGrammars,
      exercises: allExercises,
      exported_at: new Date().toISOString()
    };
    downloadJsonFile('enotes_all_classes.json', payload);
  }
};

el.btnImport.onclick = () => {
  el.importFileInput.click();
};

async function processImportJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const raw = JSON.parse(ev.target.result);

      // CASE 1: Single Classroom JSON (type: 'enotes_classroom' or has raw.classroom)
      if (raw && raw.classroom && Array.isArray(raw.sessions)) {
        const srcCls = raw.classroom;
        const srcSessions = raw.sessions || [];
        const srcVocabs = Array.isArray(raw.vocabularies) ? raw.vocabularies : [];
        const srcGrammars = Array.isArray(raw.grammars) ? raw.grammars : [];
        const srcExercises = Array.isArray(raw.exercises) ? raw.exercises : [];

        if (!confirm(`Nhập lớp học "${srcCls.name}" (${srcSessions.length} buổi học, ${srcVocabs.length} từ vựng, ${srcGrammars.length} ngữ pháp, ${srcExercises.length} bài tập) vào tài khoản của bạn?`)) {
          if (el.importFileInput) el.importFileInput.value = '';
          return;
        }

        const myEmail = state.user ? state.user.email : (srcCls.owner_email || 'local@enotes.app');
        const myName = state.user ? state.user.name : (srcCls.owner_name || 'Giáo viên');
        const newClassId = Date.now();
        const newClass = {
          id: newClassId,
          name: srcCls.name || 'Lớp học đã nhập',
          code: generateClassCode(),
          description: srcCls.description || '',
          owner_email: myEmail,
          owner_name: myName,
          members: [
            {
              email: myEmail,
              name: myName,
              avatar: state.user ? (state.user.picture || '') : '',
              role: 'principal',
              joined_at: new Date().toISOString().split('T')[0]
            }
          ],
          created_at: new Date().toISOString()
        };

        const existingSessions = localDb.get('sessions') || [];
        const existingVocabs = localDb.get('vocabularies') || [];
        const existingGrammars = localDb.get('grammars') || [];
        const existingExercises = localDb.get('exercises') || [];

        let nextSId = existingSessions.length > 0 ? Math.max(...existingSessions.map(x => Number(x.id) || 0)) + 1 : 1;
        let nextVId = existingVocabs.length > 0 ? Math.max(...existingVocabs.map(x => Number(x.id) || 0)) + 1 : 1;
        let nextGId = existingGrammars.length > 0 ? Math.max(...existingGrammars.map(x => Number(x.id) || 0)) + 1 : 1;
        let nextEId = Date.now() + 100;

        const sessionIdMap = new Map();
        const seenSessionKeys = new Set();
        let skippedRepeats = 0;

        const addedSessions = [];
        srcSessions.forEach(s => {
          const sKey = `${(s.title || '').trim().toLowerCase()}|${s.session_number || ''}`;
          if (seenSessionKeys.has(sKey)) {
            skippedRepeats++;
            return;
          }
          seenSessionKeys.add(sKey);
          const newSId = nextSId++;
          sessionIdMap.set(String(s.id), newSId);
          addedSessions.push({ ...s, id: newSId, class_id: newClassId, owner_email: myEmail });
        });

        const seenVocabKeys = new Set();
        const addedVocabs = [];
        srcVocabs.forEach(v => {
          const mappedSId = sessionIdMap.get(String(v.session_id)) || (addedSessions[0]?.id || 1);
          const vKey = `${mappedSId}|${(v.word || '').trim().toLowerCase()}`;
          if (!v.word || seenVocabKeys.has(vKey)) {
            skippedRepeats++;
            return;
          }
          seenVocabKeys.add(vKey);
          addedVocabs.push({ ...v, id: nextVId++, session_id: mappedSId });
        });

        const seenGrammarKeys = new Set();
        const addedGrammars = [];
        srcGrammars.forEach(g => {
          const mappedSId = sessionIdMap.get(String(g.session_id)) || (addedSessions[0]?.id || 1);
          const gKey = `${mappedSId}|${(g.title || '').trim().toLowerCase()}`;
          if (!g.title || seenGrammarKeys.has(gKey)) {
            skippedRepeats++;
            return;
          }
          seenGrammarKeys.add(gKey);
          addedGrammars.push({ ...g, id: nextGId++, session_id: mappedSId });
        });

        const seenExKeys = new Set();
        const addedExercises = [];
        srcExercises.forEach(ex => {
          const mappedSId = sessionIdMap.get(String(ex.session_id)) || (addedSessions[0]?.id || 1);
          const eKey = `${mappedSId}|${(ex.title || '').trim().toLowerCase()}`;
          if (!ex.title || seenExKeys.has(eKey)) {
            skippedRepeats++;
            return;
          }
          seenExKeys.add(eKey);
          addedExercises.push({ ...ex, id: nextEId++, session_id: mappedSId });
        });

        state.classrooms.unshift(newClass);
        saveClassroomsLocal();
        localDb.set('sessions', [...existingSessions, ...addedSessions]);
        localDb.set('vocabularies', [...existingVocabs, ...addedVocabs]);
        localDb.set('grammars', [...existingGrammars, ...addedGrammars]);
        localDb.set('exercises', [...existingExercises, ...addedExercises]);

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
          await syncClassroomToSupabase(newClass, true);
          if (addedExercises.length > 0) {
            await supabaseClient.from('exercises').upsert(addedExercises);
          }
        }

        await selectClassroom(newClassId);
        const dupMsg = skippedRepeats > 0 ? ` (đã tự động xóa ${skippedRepeats} mục trùng lặp)` : '';
        alert(`✓ Đã nhập lớp học "${newClass.name}" thành công (${addedSessions.length} buổi học, ${addedVocabs.length} từ vựng, ${addedGrammars.length} ngữ pháp, ${addedExercises.length} bài tập)${dupMsg}!`);
        if (el.importFileInput) el.importFileInput.value = '';
        return;
      }

      // CASE 2: Legacy backup or array of sessions
      let normalized = null;
      if (raw && Array.isArray(raw.sessions)) {
        normalized = {
          sessions: raw.sessions,
          vocabularies: Array.isArray(raw.vocabularies) ? raw.vocabularies : [],
          grammars: Array.isArray(raw.grammars) ? raw.grammars : [],
          exercises: Array.isArray(raw.exercises) ? raw.exercises : []
        };
      } else if (Array.isArray(raw)) {
        const sessions = [];
        const vocabularies = [];
        const grammars = [];
        let vId = 1;
        let gId = 1;
        raw.forEach((s, idx) => {
          const sid = s.id || (idx + 1);
          sessions.push({
            id: sid,
            session_number: s.session_number || (idx + 1),
            title: s.title || `Buổi ${idx + 1}`,
            date: s.date || new Date().toISOString().split('T')[0],
            teacher: s.teacher || '',
            goals: s.goals || '',
            notes: s.notes || '',
            owner_email: s.owner_email || (state.user ? state.user.email : ''),
            participants: s.participants || [],
            created_at: s.created_at || new Date().toISOString()
          });
          if (Array.isArray(s.vocabularies)) {
            s.vocabularies.forEach(v => vocabularies.push({ ...v, id: v.id || vId++, session_id: sid }));
          }
          if (Array.isArray(s.grammars)) {
            s.grammars.forEach(g => grammars.push({ ...g, id: g.id || gId++, session_id: sid }));
          }
        });
        normalized = { sessions, vocabularies, grammars, exercises: [] };
      }

      if (!normalized || !Array.isArray(normalized.sessions)) {
        throw new Error('Định dạng file JSON không hợp lệ (cần file xuất lớp học hoặc mảng sessions).');
      }

      const hasExisting = state.sessions && state.sessions.length > 0;
      const shouldProceed = !hasExisting || confirm(
        `Nhập file "${file.name}" (${normalized.sessions.length} buổi học, ${normalized.vocabularies.length} từ vựng, ${normalized.grammars.length} ngữ pháp)? Dữ liệu hiện tại sẽ được thay thế.`
      );

      if (shouldProceed) {
        await api('/api/backup/import', {
          method: 'POST',
          body: JSON.stringify(normalized),
        });
        if (normalized.exercises && normalized.exercises.length > 0) {
          localDb.set('exercises', normalized.exercises);
        }
        broadcastRealtimeUpdate('BACKUP_IMPORTED');
        await loadSessions();
        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
          const activeCls = getActiveClassroom();
          if (activeCls) syncClassroomToSupabase(activeCls, true);
        }
        alert(`✓ Đã nhập thành công ${normalized.sessions.length} buổi học, ${normalized.vocabularies.length} từ vựng và ${normalized.grammars.length} ngữ pháp!`);
      }
    } catch (err) {
      alert('Lỗi đọc file JSON: ' + err.message);
    }
    if (el.importFileInput) el.importFileInput.value = '';
  };
  reader.readAsText(file);
}

el.importFileInput.onchange = async (e) => {
  const file = e.target.files[0];
  await processImportJsonFile(file);
};

// Keyboard navigation (Space for flashcard flip, Arrow keys)
window.addEventListener('keydown', (e) => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
  if (document.querySelector('.modal-overlay.active')) return;
  const isFlashcardMode = typeof studioState === 'undefined' || studioState.mode === 'flashcard';
  if (state.activeTab === 'practice' && isFlashcardMode) {
    if (e.code === 'Space') {
      e.preventDefault();
      toggleFlashcard();
    } else if (e.code === 'ArrowRight') {
      nextFlashcard();
    } else if (e.code === 'ArrowLeft') {
      prevFlashcard();
    }
  }
});

// Utilities
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeJsString(str) {
  if (!str) return '';
  return String(str).replace(/'/g, "\\'").replace(/"/g, '\\"');
}

// Cross-Tab & Cross-Client Realtime Synchronizer
const syncChannel = 'BroadcastChannel' in window ? new BroadcastChannel('enotes_realtime_sync') : null;

function broadcastRealtimeUpdate(action, payload = {}) {
  if (syncChannel) {
    syncChannel.postMessage({ action, payload, time: Date.now() });
  }
}

if (syncChannel) {
  syncChannel.onmessage = (event) => {
    // If another tab or window updated data, refresh current view seamlessly
    console.log('[Realtime Sync] Received broadcast:', event.data);
    loadSessions(state.currentSessionId);
  };
}

// Fallback storage event for older browsers
window.addEventListener('storage', (e) => {
  if (e.key && e.key.startsWith('enotes_')) {
    loadSessions(state.currentSessionId);
  }
});

// Periodic background sync (every 5 seconds) to keep data in sync if running backend server
setInterval(() => {
  if (!useLocalStore && document.visibilityState === 'visible') {
    loadStats();
  }
}, 5000);

// Role Management (Giáo viên / Học viên)
let currentRole = localStorage.getItem('enotes_current_role') || 'teacher';

function canManageActiveClass() {
  if (typeof getActiveClassroom !== 'function' || typeof getUserRoleInClass !== 'function') return true;
  const cls = getActiveClassroom();
  if (!cls) return true;
  const realRole = getUserRoleInClass(cls);
  return realRole === 'principal' || realRole === 'teacher';
}

function setRole(role) {
  // Strictly enforce Classroom RBAC: Students can NEVER switch to teacher/admin mode!
  if (!canManageActiveClass()) {
    role = 'student';
    state.previewAsStudent = false;
  } else {
    state.previewAsStudent = (role === 'student');
  }

  currentRole = role;
  localStorage.setItem('enotes_current_role', role);

  const btnTeacher = document.getElementById('roleBtnTeacher');
  const btnStudent = document.getElementById('roleBtnStudent');

  if (role === 'student') {
    document.body.classList.add('role-student', 'role-student-mode');
    document.body.classList.remove('role-teacher');
    if (btnStudent) btnStudent.classList.add('active');
    if (btnTeacher) btnTeacher.classList.remove('active');
    if (el.sessionNotesText) el.sessionNotesText.readOnly = true;
    if (el.mobileRolePill) {
      el.mobileRolePill.innerHTML = `${ROLE_ICONS_SVG.student}<span>${canManageActiveClass() ? 'Xem Học sinh' : 'Học sinh'}</span>`;
    }
  } else {
    document.body.classList.add('role-teacher');
    document.body.classList.remove('role-student', 'role-student-mode');
    if (btnTeacher) btnTeacher.classList.add('active');
    if (btnStudent) btnStudent.classList.remove('active');
    if (el.sessionNotesText) el.sessionNotesText.readOnly = false;
    const realRole = typeof getUserRoleInClass === 'function' ? getUserRoleInClass(getActiveClassroom()) : 'principal';
    if (el.mobileRolePill) {
      el.mobileRolePill.innerHTML = realRole === 'principal'
        ? `${ROLE_ICONS_SVG.principal}<span>Giáo viên</span>`
        : `${ROLE_ICONS_SVG.teacher}<span>Trợ giảng</span>`;
    }
  }
}

document.getElementById('roleBtnTeacher')?.addEventListener('click', () => {
  if (!canManageActiveClass()) return;
  setRole('teacher');
});
document.getElementById('roleBtnStudent')?.addEventListener('click', () => setRole('student'));
el.mobileRolePill?.addEventListener('click', () => {
  if (!canManageActiveClass()) return; // Students cannot toggle role on mobile!
  setRole(currentRole === 'teacher' ? 'student' : 'teacher');
});

// Mobile Drawer Controls
el.btnMobileMenu?.addEventListener('click', () => {
  if (el.appSidebar) el.appSidebar.classList.add('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.add('active');
});

el.btnSidebarClose?.addEventListener('click', () => {
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
});

el.sidebarBackdrop?.addEventListener('click', () => {
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
});

// Desktop Collapsible Left Sidebar
function setDesktopSidebarCollapsed(collapsed) {
  document.body.classList.toggle('desktop-sidebar-collapsed', !!collapsed);
  try {
    localStorage.setItem('enotes_desktop_sidebar_collapsed', collapsed ? '1' : '0');
  } catch (e) {}
}

document.getElementById('btnDesktopSidebarToggle')?.addEventListener('click', () => {
  setDesktopSidebarCollapsed(!document.body.classList.contains('desktop-sidebar-collapsed'));
});

document.getElementById('btnDesktopSidebarOpen')?.addEventListener('click', () => {
  setDesktopSidebarCollapsed(false);
});

try {
  if (localStorage.getItem('enotes_desktop_sidebar_collapsed') === '1') {
    document.body.classList.add('desktop-sidebar-collapsed');
  }
} catch (e) {}

// ==========================================================================
// Google OAuth 2.0 & User Authentication Engine
// ==========================================================================

function parseJwt(token) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error('Lỗi giải mã JWT Google:', e);
    return null;
  }
}

function handleCredentialResponse(response) {
  if (!response || !response.credential) return;
  const payload = parseJwt(response.credential);
  if (!payload) {
    alert('Không thể xác thực thông tin đăng nhập Google.');
    return;
  }

  const user = {
    sub: payload.sub,
    name: payload.name || payload.given_name || 'Người dùng Google',
    email: payload.email,
    picture: payload.picture || '',
    verified: payload.email_verified || true,
    auth_provider: 'google',
    friend_code: getOrCreateFriendCode(null),
    logged_in_at: new Date().toISOString()
  };

  setUserSession(user);
  closeModal(el.modalGoogleAuth);
  broadcastRealtimeUpdate('AUTH_STATE_CHANGED', { user });
  syncUserDataWithSupabase(user);
}

// Make handleCredentialResponse accessible to global window for Google GIS
window.handleCredentialResponse = handleCredentialResponse;

function setUserSession(user) {
  state.user = user;
  if (user) {
    localStorage.setItem('enotes_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('enotes_user');
  }
  renderAuthState();
}

function renderAuthState() {
  if (state.user) {
    if (el.authLoggedOut) el.authLoggedOut.style.display = 'none';
    if (el.authLoggedIn) el.authLoggedIn.style.display = 'block';

    if (el.userNameDisplay) el.userNameDisplay.textContent = state.user.name || 'Người dùng Google';
    if (el.userEmailDisplay) el.userEmailDisplay.textContent = state.user.email || '';

    if (state.user.picture && el.userAvatarImg) {
      el.userAvatarImg.src = state.user.picture;
      el.userAvatarImg.style.display = 'block';
      if (el.userAvatarFallback) el.userAvatarFallback.style.display = 'none';
      el.userAvatarImg.onerror = () => {
        el.userAvatarImg.style.display = 'none';
        if (el.userAvatarFallback) el.userAvatarFallback.style.display = 'flex';
      };
    } else {
      if (el.userAvatarImg) el.userAvatarImg.style.display = 'none';
      if (el.userAvatarFallback) {
        el.userAvatarFallback.style.display = 'flex';
        const initial = (state.user.name || state.user.email || 'U').trim().charAt(0).toUpperCase();
        el.userAvatarFallback.textContent = initial;
      }
    }
  } else {
    if (el.authLoggedOut) el.authLoggedOut.style.display = 'flex';
    if (el.authLoggedIn) el.authLoggedIn.style.display = 'none';
  }

  // Refresh Friend Code, Classroom RBAC & Friends UI
  renderFriendsUI();
  if (typeof renderClassroomSwitcher === 'function') renderClassroomSwitcher();
  if (typeof applyClassroomPermissions === 'function') applyClassroomPermissions();
  if (typeof updateHomeStatusPills === 'function') updateHomeStatusPills();
}

// ==========================================================================
// Friend & Study Buddy Management System
// ==========================================================================

function getOrCreateFriendCode(user) {
  if (user && user.friend_code) return user.friend_code;
  let code = localStorage.getItem('enotes_friend_code');
  if (!code) {
    const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
    code = 'EN-' + rand;
    localStorage.setItem('enotes_friend_code', code);
  }
  if (user && !user.friend_code) {
    user.friend_code = code;
    localStorage.setItem('enotes_user', JSON.stringify(user));
  }
  return code;
}

state.incomingRequests = [];
state.outgoingRequests = [];
state.acceptedFriends = [];

function renderAvatarHtml(avatar, name) {
  const initial = (name || 'U').trim().charAt(0).toUpperCase();
  if (avatar && avatar.startsWith('http')) {
    return `<img src="${escapeHtml(avatar)}" alt="${escapeHtml(initial)}" class="friend-avatar-img" referrerpolicy="no-referrer" onerror="this.remove();">`;
  }
  return escapeHtml(initial);
}

function getFriends() {
  if (Array.isArray(state.acceptedFriends) && state.acceptedFriends.length > 0) {
    return state.acceptedFriends;
  }
  const raw = localStorage.getItem('enotes_friends_v2');
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch (e) {
    return [];
  }
}

function saveFriends(friends) {
  state.acceptedFriends = friends;
  localStorage.setItem('enotes_friends_v2', JSON.stringify(friends));
  renderFriendsUI();
}

async function upsertMyProfileToSupabase() {
  if (!supabaseClient || !state.user || !state.user.email) return;
  try {
    await supabaseClient.from('users').upsert({
      email: state.user.email.trim().toLowerCase(),
      id: state.user.sub || '',
      name: state.user.name || state.user.email.split('@')[0],
      avatar: state.user.picture || '',
      friend_code: getOrCreateFriendCode(state.user),
      updated_at: new Date().toISOString()
    });
  } catch (err) {
    console.warn('Lỗi lưu hồ sơ users lên Supabase:', err);
  }
}

async function lookupUserProfileOnSupabase(query) {
  if (!supabaseClient || !query) return null;
  const q = query.trim();
  const qLower = q.toLowerCase();
  const qUpper = q.toUpperCase();
  try {
    let res = null;
    if (q.includes('@')) {
      const { data } = await supabaseClient.from('users').select('*').eq('email', qLower).limit(1);
      if (data && data.length > 0) res = data[0];
    } else {
      const { data } = await supabaseClient.from('users').select('*').eq('friend_code', qUpper).limit(1);
      if (data && data.length > 0) res = data[0];
    }
    return res;
  } catch (err) {
    return null;
  }
}

async function pullFriendRequestsFromSupabase() {
  if (!supabaseClient || !state.user || !state.user.email) return;
  const myEmail = state.user.email.trim().toLowerCase();
  try {
    const { data, error } = await supabaseClient
      .from('friend_requests')
      .select('*')
      .or(`from_email.eq.${myEmail},to_email.eq.${myEmail}`);
    if (error || !Array.isArray(data)) return;

    const incoming = [];
    const outgoing = [];
    const accepted = [];

    data.forEach(req => {
      const fromE = (req.from_email || '').toLowerCase();
      const toE = (req.to_email || '').toLowerCase();
      if (req.status === 'pending') {
        if (toE === myEmail) incoming.push(req);
        else if (fromE === myEmail) outgoing.push(req);
      } else if (req.status === 'accepted') {
        const isSender = fromE === myEmail;
        accepted.push({
          id: req.id,
          name: isSender ? (req.to_name || req.to_email.split('@')[0]) : (req.from_name || req.from_email.split('@')[0]),
          email: isSender ? req.to_email : req.from_email,
          friend_code: isSender ? (req.to_code || '') : (req.from_code || ''),
          avatar: isSender ? (req.to_avatar || '') : (req.from_avatar || ''),
          added_at: (req.updated_at || req.created_at || '').split('T')[0]
        });
      }
    });

    state.incomingRequests = incoming;
    state.outgoingRequests = outgoing;
    state.acceptedFriends = accepted;
    localStorage.setItem('enotes_friends_v2', JSON.stringify(accepted));
    renderFriendsUI();
  } catch (err) {
    console.warn('Lỗi tải friend_requests:', err);
  }
}

async function sendFriendRequest(query) {
  const q = (query || '').trim();
  if (!q) return { success: false, message: 'Vui lòng nhập Mã kết bạn hoặc Email Google.' };
  if (!state.user || !state.user.email) {
    return { success: false, message: 'Vui lòng đăng nhập Google trước khi gửi lời mời kết bạn.' };
  }
  if (!supabaseClient) {
    return { success: false, message: 'Chưa kết nối Supabase Cloud để gửi lời mời kết bạn.' };
  }

  const myEmail = state.user.email.trim().toLowerCase();
  const myCode = getOrCreateFriendCode(state.user);
  if (q.toUpperCase() === myCode || q.toLowerCase() === myEmail) {
    return { success: false, message: 'Bạn không thể tự kết bạn với chính mình.' };
  }

  // Ensure my own profile (with Google avatar!) is synced first
  await upsertMyProfileToSupabase();

  // Look up target user's real Google profile (Avatar, Name, Email, Code)
  const targetProfile = await lookupUserProfileOnSupabase(q);
  let targetEmail = '';
  let targetName = '';
  let targetAvatar = '';
  let targetCode = '';

  if (targetProfile) {
    targetEmail = (targetProfile.email || '').trim().toLowerCase();
    targetName = targetProfile.name || targetEmail.split('@')[0];
    targetAvatar = targetProfile.avatar || '';
    targetCode = targetProfile.friend_code || '';
  } else if (q.includes('@')) {
    targetEmail = q.toLowerCase();
    targetName = targetEmail.split('@')[0];
  } else {
    return {
      success: false,
      message: `Không tìm thấy người dùng có mã "${q.toUpperCase()}". Hãy bảo họ đăng nhập Google trên E-Notes trước, hoặc nhập trực tiếp Email Google của họ.`
    };
  }

  if (targetEmail === myEmail) {
    return { success: false, message: 'Bạn không thể tự kết bạn với chính mình.' };
  }

  // Check if already friends or pending
  if (state.acceptedFriends.some(f => (f.email || '').toLowerCase() === targetEmail)) {
    return { success: false, message: `Bạn và "${targetName}" đã là bạn bè rồi.` };
  }
  if (state.outgoingRequests.some(r => (r.to_email || '').toLowerCase() === targetEmail)) {
    return { success: false, message: `Bạn đã gửi lời mời kết bạn cho "${targetName}" rồi, đang chờ họ chấp nhận.` };
  }
  if (state.incomingRequests.some(r => (r.from_email || '').toLowerCase() === targetEmail)) {
    return { success: false, message: `"${targetName}" đã gửi lời mời cho bạn rồi — hãy bấm nút ✓ Chấp nhận ngay bên dưới!` };
  }

  const pairKey = [myEmail, targetEmail].sort().join('__');
  const reqRecord = {
    id: 'fr_' + pairKey,
    from_email: myEmail,
    from_name: state.user.name || myEmail.split('@')[0],
    from_avatar: state.user.picture || '',
    from_code: myCode,
    to_email: targetEmail,
    to_name: targetName,
    to_avatar: targetAvatar,
    to_code: targetCode,
    status: 'pending',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const { error } = await supabaseClient.from('friend_requests').upsert(reqRecord);
  if (error) {
    return { success: false, message: 'Lỗi gửi lời mời (hãy đảm bảo đã chạy file supabase_update.sql mới nhất): ' + error.message };
  }

  await pullFriendRequestsFromSupabase();
  return { success: true, message: `⏳ Đã gửi lời mời kết bạn tới "${targetName}" (${targetEmail}) — chờ họ bấm Chấp nhận!` };
}

async function acceptFriendRequest(reqId) {
  if (!supabaseClient || !state.user) return;
  await upsertMyProfileToSupabase();
  const { error } = await supabaseClient
    .from('friend_requests')
    .update({
      status: 'accepted',
      to_name: state.user.name || state.user.email.split('@')[0],
      to_avatar: state.user.picture || '',
      to_code: getOrCreateFriendCode(state.user),
      updated_at: new Date().toISOString()
    })
    .eq('id', reqId);
  if (error) {
    alert('Lỗi chấp nhận lời mời: ' + error.message);
    return;
  }
  await pullFriendRequestsFromSupabase();
}
window.acceptFriendRequest = acceptFriendRequest;

async function rejectOrCancelFriendRequest(reqId) {
  if (!supabaseClient) return;
  await supabaseClient.from('friend_requests').delete().eq('id', reqId);
  await pullFriendRequestsFromSupabase();
}
window.rejectOrCancelFriendRequest = rejectOrCancelFriendRequest;

async function removeFriend(friendId) {
  if (supabaseClient) {
    await supabaseClient.from('friend_requests').delete().eq('id', friendId);
    await pullFriendRequestsFromSupabase();
  } else {
    const friends = getFriends().filter(f => f.id !== friendId);
    saveFriends(friends);
  }
}

function renderFriendsUI() {
  const myCode = getOrCreateFriendCode(state.user);
  if (el.userFriendCodeDisplay) el.userFriendCodeDisplay.textContent = myCode;
  if (el.modalMyCodeVal) el.modalMyCodeVal.textContent = myCode;

  const friends = getFriends();
  const incoming = state.incomingRequests || [];
  const outgoing = state.outgoingRequests || [];

  if (el.friendsBadgeCount) {
    if (incoming.length > 0) {
      el.friendsBadgeCount.textContent = `+${incoming.length}`;
      el.friendsBadgeCount.classList.add('has-pending');
    } else {
      el.friendsBadgeCount.textContent = friends.length;
      el.friendsBadgeCount.classList.remove('has-pending');
    }
  }
  if (el.friendsCountModal) el.friendsCountModal.textContent = friends.length;

  // Render Incoming Requests (Must Accept)
  const incSec = document.getElementById('incomingRequestsSection');
  const incList = document.getElementById('incomingRequestsList');
  const incCount = document.getElementById('incomingRequestsCount');
  if (incSec && incList) {
    if (incoming.length > 0) {
      incSec.style.display = 'block';
      if (incCount) incCount.textContent = incoming.length;
      incList.innerHTML = incoming.map(r => `
        <li class="friend-item">
          <div class="friend-info">
            <div class="friend-avatar">${renderAvatarHtml(r.from_avatar, r.from_name || r.from_email)}</div>
            <div class="friend-details">
              <span class="friend-name">${escapeHtml(r.from_name || r.from_email)}</span>
              <span class="friend-meta">${escapeHtml(r.from_code ? r.from_code + ' • ' : '')}${escapeHtml(r.from_email)}</span>
            </div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn-accept-req" onclick="acceptFriendRequest('${escapeJsString(r.id)}')">✓ Chấp nhận</button>
            <button type="button" class="btn-reject-req" onclick="rejectOrCancelFriendRequest('${escapeJsString(r.id)}')">Từ chối</button>
          </div>
        </li>
      `).join('');
    } else {
      incSec.style.display = 'none';
    }
  }

  // Render Outgoing Pending Requests
  const outSec = document.getElementById('outgoingRequestsSection');
  const outList = document.getElementById('outgoingRequestsList');
  const outCount = document.getElementById('outgoingRequestsCount');
  if (outSec && outList) {
    if (outgoing.length > 0) {
      outSec.style.display = 'block';
      if (outCount) outCount.textContent = outgoing.length;
      outList.innerHTML = outgoing.map(r => `
        <li class="friend-item">
          <div class="friend-info">
            <div class="friend-avatar">${renderAvatarHtml(r.to_avatar, r.to_name || r.to_email)}</div>
            <div class="friend-details">
              <span class="friend-name">${escapeHtml(r.to_name || r.to_email)}</span>
              <span class="friend-meta">⏳ Đang chờ chấp nhận • ${escapeHtml(r.to_email)}</span>
            </div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn-reject-req" onclick="rejectOrCancelFriendRequest('${escapeJsString(r.id)}')">Hủy</button>
          </div>
        </li>
      `).join('');
    } else {
      outSec.style.display = 'none';
    }
  }

  // Render Accepted Friends
  if (el.friendsUlList) {
    el.friendsUlList.innerHTML = '';
    if (friends.length === 0) {
      el.friendsUlList.innerHTML = `
        <li style="text-align: center; padding: 20px 0; color: var(--text-muted); font-size: 12px;">
          Chưa có bạn bè nào. Nhập Email Google hoặc Mã kết bạn ở trên để gửi lời mời!
        </li>
      `;
    } else {
      friends.forEach(f => {
        const li = document.createElement('li');
        li.className = 'friend-item';
        li.innerHTML = `
          <div class="friend-info">
            <div class="friend-avatar">${renderAvatarHtml(f.avatar, f.name || f.email)}</div>
            <div class="friend-details">
              <span class="friend-name">${escapeHtml(f.name)}</span>
              <span class="friend-meta">${escapeHtml(f.friend_code ? f.friend_code + ' • ' : '')}${escapeHtml(f.email || '')}</span>
            </div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn btn-secondary btn-sm btn-invite-sp" data-friend-id="${escapeHtml(f.id)}" title="Mời vào lớp học hiện tại">
              + Mời vào lớp
            </button>
            <button type="button" class="btn btn-secondary btn-sm btn-danger-ghost btn-remove-friend" data-friend-id="${escapeHtml(f.id)}" title="Hủy kết bạn">
              &times;
            </button>
          </div>
        `;
        el.friendsUlList.appendChild(li);
      });

      el.friendsUlList.querySelectorAll('.btn-remove-friend').forEach(btn => {
        btn.onclick = () => {
          const fid = btn.getAttribute('data-friend-id');
          if (confirm('Bạn có chắc muốn hủy kết bạn với người này?')) {
            removeFriend(fid);
          }
        };
      });

      el.friendsUlList.querySelectorAll('.btn-invite-sp').forEach(btn => {
        btn.onclick = async () => {
          const fid = btn.getAttribute('data-friend-id');
          const friend = getFriends().find(f => f.id === fid);
          const activeCls = getActiveClassroom();
          if (friend && activeCls) {
            closeModal(el.modalFriends);
            openClassMembersModal();
            if (el.inputClassMemberEmail) el.inputClassMemberEmail.value = friend.email || '';
            if (el.inputClassMemberName) el.inputClassMemberName.value = friend.name || '';
          } else {
            alert('Vui lòng tạo hoặc chọn một lớp học trước khi mời bạn bè.');
          }
        };
      });
    }
  }
}

// ==========================================================================
// Session Participants Management System
// ==========================================================================

function openSessionParticipantsModal(sessionId) {
  const session = state.sessions.find(s => s.id === sessionId) || (state.currentDetail ? state.currentDetail.session : null);
  if (!session) return;

  if (!session.participants || !Array.isArray(session.participants)) {
    session.participants = [
      {
        id: 'host_' + (session.teacher ? session.teacher.replace(/\s+/g, '_').toLowerCase() : 'teacher'),
        name: session.teacher || (state.user ? state.user.name : 'Giảng viên'),
        email: session.owner_email || (state.user ? state.user.email : 'teacher@enotes.edu'),
        avatar: '',
        role: 'teacher',
        friend_code: 'EN-HOST',
        joined_at: session.date || new Date().toISOString().split('T')[0]
      }
    ];
  }

  if (el.spModalSessionTitle) el.spModalSessionTitle.textContent = session.title;
  if (el.spModalSessionSub) el.spModalSessionSub.textContent = `Giảng viên / Chủ phòng: ${session.teacher || 'Chưa cập nhật'} (Ngày: ${session.date})`;

  renderSessionParticipantsList(session);
  populateInviteFriendsSelect(session);
  openModal(el.modalSessionParticipants);
}

function renderSessionParticipantsList(session) {
  if (!el.spParticipantsUlList) return;
  el.spParticipantsUlList.innerHTML = '';

  const participants = session.participants || [];
  if (el.spParticipantsCount) el.spParticipantsCount.textContent = participants.length;
  if (el.sessionParticipantsCount) el.sessionParticipantsCount.textContent = `${participants.length} thành viên`;

  if (participants.length === 0) {
    el.spParticipantsUlList.innerHTML = `
      <li style="text-align: center; padding: 20px 0; color: var(--text-muted); font-size: 12px;">
        Chưa có thành viên nào tham gia phiên học này.
      </li>
    `;
    return;
  }

  const isTeacherRole = currentRole === 'teacher';

  participants.forEach(p => {
    const li = document.createElement('li');
    li.className = 'participant-item';
    const initial = (p.name || 'U').charAt(0).toUpperCase();
    const isHost = p.role === 'teacher';

    li.innerHTML = `
      <div class="participant-info">
        <div class="participant-avatar" style="${isHost ? 'background: #B45309;' : ''}">${escapeHtml(initial)}</div>
        <div class="participant-details">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="participant-name">${escapeHtml(p.name)}</span>
            <span class="role-tag ${p.role}">${isHost ? 'Giáo viên' : 'Học viên'}</span>
          </div>
          <span class="participant-meta">${escapeHtml(p.email || p.friend_code || '')} • Tham gia: ${escapeHtml(p.joined_at || session.date)}</span>
        </div>
      </div>
      <div class="participant-actions">
        ${isTeacherRole && !isHost ? `
          <button type="button" class="btn btn-secondary btn-sm btn-danger-ghost btn-remove-participant" data-participant-id="${p.id}" title="Xóa khỏi phiên học">
            &times;
          </button>
        ` : ''}
      </div>
    `;
    el.spParticipantsUlList.appendChild(li);
  });

  el.spParticipantsUlList.querySelectorAll('.btn-remove-participant').forEach(btn => {
    btn.onclick = () => {
      const pid = btn.getAttribute('data-participant-id');
      if (confirm('Bạn có chắc muốn xóa thành viên này khỏi buổi học?')) {
        removeParticipantFromSession(session.id, pid);
      }
    };
  });
}

function populateInviteFriendsSelect(session) {
  if (!el.selectFriendToInvite) return;
  el.selectFriendToInvite.innerHTML = '<option value="">-- Chọn bạn bè từ danh bạ --</option>';

  const friends = getFriends();
  const participants = session.participants || [];
  const currentParticipantIds = new Set(participants.map(p => p.id));
  const currentParticipantEmails = new Set(participants.map(p => (p.email || '').toLowerCase()));

  const availableFriends = friends.filter(f =>
    !currentParticipantIds.has(f.id) &&
    !currentParticipantEmails.has((f.email || '').toLowerCase())
  );

  if (availableFriends.length === 0) {
    const opt = document.createElement('option');
    opt.disabled = true;
    opt.textContent = '(Tất cả bạn bè đã tham gia phiên học này)';
    el.selectFriendToInvite.appendChild(opt);
  } else {
    availableFriends.forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = `${f.name} (${f.friend_code || f.email})`;
      el.selectFriendToInvite.appendChild(opt);
    });
  }
}

async function addParticipantToSession(sessionId, friend) {
  const session = state.sessions.find(s => s.id === sessionId) || (state.currentDetail ? state.currentDetail.session : null);
  if (!session) return;

  if (!session.participants) session.participants = [];

  const exists = session.participants.some(p => p.id === friend.id || (p.email && p.email.toLowerCase() === (friend.email || '').toLowerCase()));
  if (exists) {
    alert(`"${friend.name}" đã có trong phiên học này.`);
    return;
  }

  const newParticipant = {
    id: friend.id,
    name: friend.name,
    email: friend.email,
    avatar: friend.avatar || '',
    role: 'student',
    friend_code: friend.friend_code || '',
    joined_at: new Date().toISOString().split('T')[0]
  };

  session.participants.push(newParticipant);

  try {
    await api(`/api/sessions/${sessionId}`, {
      method: 'PUT',
      body: JSON.stringify({ participants: session.participants })
    });
  } catch (e) {
    console.warn('Lỗi cập nhật thành viên buổi học:', e);
  }

  if (supabaseClient) {
    try {
      await supabaseClient.from('sessions').update({ participants: session.participants }).eq('id', sessionId);
    } catch (sErr) {
      console.warn('Lỗi Supabase update participants:', sErr);
    }
  }

  renderSessionParticipantsList(session);
  populateInviteFriendsSelect(session);
  if (el.sessionParticipantsCount) el.sessionParticipantsCount.textContent = `${session.participants.length} thành viên`;
  broadcastRealtimeUpdate('PARTICIPANTS_CHANGED', { sessionId, count: session.participants.length });
  alert(`✓ Đã thêm "${friend.name}" vào phiên học thành công!`);
}

async function removeParticipantFromSession(sessionId, participantId) {
  const session = state.sessions.find(s => s.id === sessionId) || (state.currentDetail ? state.currentDetail.session : null);
  if (!session || !session.participants) return;

  session.participants = session.participants.filter(p => p.id !== participantId);

  try {
    await api(`/api/sessions/${sessionId}`, {
      method: 'PUT',
      body: JSON.stringify({ participants: session.participants })
    });
  } catch (e) {
    console.warn('Lỗi xóa thành viên:', e);
  }

  if (supabaseClient) {
    try {
      await supabaseClient.from('sessions').update({ participants: session.participants }).eq('id', sessionId);
    } catch (sErr) {
      console.warn('Lỗi Supabase remove participant:', sErr);
    }
  }

  renderSessionParticipantsList(session);
  populateInviteFriendsSelect(session);
  if (el.sessionParticipantsCount) el.sessionParticipantsCount.textContent = `${session.participants.length} thành viên`;
  broadcastRealtimeUpdate('PARTICIPANTS_CHANGED', { sessionId, count: session.participants.length });
}

const DEFAULT_GOOGLE_CLIENT_ID = '406392678559-sto40mqaf90bjd68hf2nfb0ptsajc1ov.apps.googleusercontent.com';

function initGoogleIdentityServices() {
  const clientId = DEFAULT_GOOGLE_CLIENT_ID;

  if (window.google && window.google.accounts && window.google.accounts.id) {
    try {
      google.accounts.id.initialize({
        client_id: clientId,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
      });

      if (el.googleSignInButtonSlot) {
        el.googleSignInButtonSlot.innerHTML = '';
        google.accounts.id.renderButton(el.googleSignInButtonSlot, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: 280
        });
      }
      if (el.gisHint) {
        el.gisHint.style.display = 'block';
        el.gisHint.textContent = 'Bấm nút Google phía trên để đăng nhập tài khoản chính thức';
      }
    } catch (e) {
      console.warn('Lỗi Google Identity Services:', e);
    }
  } else {
    setTimeout(initGoogleIdentityServices, 300);
  }
}

function openGoogleAuthModal() {
  initGoogleIdentityServices();
  openModal(el.modalGoogleAuth);
}

// Auto sync user session and study progress by Google email
async function syncUserDataWithSupabase(user) {
  if (!user || !user.email) return;
  try {
    if (!supabaseClient) await initSupabase();
    if (supabaseClient) {
      await supabaseClient.from('users').upsert({
        id: user.sub,
        email: user.email,
        name: user.name,
        avatar: user.picture || '',
        friend_code: user.friend_code,
        updated_at: new Date().toISOString()
      });

      // Pull classrooms, sessions and progress for this user email from Supabase
      await pullCloudDataForCurrentUser(true, true);
      loadSessions(state.currentSessionId);
    }
  } catch (err) {
    console.warn('Lỗi đồng bộ tài khoản Google với Supabase:', err);
  }
}

// Google Auth Event Handlers
el.btnGoogleLogin?.addEventListener('click', () => {
  openGoogleAuthModal();
});

el.btnOAuthSettings?.addEventListener('click', () => {
  openGoogleAuthModal();
});

el.btnLogout?.addEventListener('click', () => {
  showDangerConfirmModal({
    title: 'Bạn có muốn đăng xuất?',
    message: 'Bạn sẽ đăng xuất khỏi tài khoản Google trên thiết bị này. Dữ liệu đã đồng bộ lên đám mây vẫn được giữ nguyên an toàn.',
    confirmLabel: 'Đăng xuất',
    onConfirm: () => {
      setUserSession(null);
      if (window.google && window.google.accounts && window.google.accounts.id) {
        google.accounts.id.disableAutoSelect();
      }
      broadcastRealtimeUpdate('AUTH_STATE_CHANGED', { user: null });
    }
  });
});

// ==========================================================================
// Friend System & Session Participants Event Handlers
// ==========================================================================

function copyFriendCodeToClipboard() {
  const code = getOrCreateFriendCode(state.user);
  navigator.clipboard.writeText(code).then(() => {
    alert(`✓ Đã sao chép mã kết bạn: ${code}`);
  }).catch(() => {
    prompt('Sao chép mã kết bạn:', code);
  });
}

el.btnCopyFriendCode?.addEventListener('click', () => {
  copyFriendCodeToClipboard();
});

el.btnModalCopyCode?.addEventListener('click', () => {
  copyFriendCodeToClipboard();
});

el.btnOpenFriends?.addEventListener('click', () => {
  renderFriendsUI();
  openModal(el.modalFriends);
  pullFriendRequestsFromSupabase();
});

el.btnAddFriendSubmit?.addEventListener('click', async () => {
  const q = el.inputAddFriend ? el.inputAddFriend.value.trim() : '';
  const notice = el.addFriendNotice;
  if (el.btnAddFriendSubmit) {
    el.btnAddFriendSubmit.disabled = true;
    el.btnAddFriendSubmit.textContent = 'Đang gửi...';
  }
  const res = await sendFriendRequest(q);
  if (el.btnAddFriendSubmit) {
    el.btnAddFriendSubmit.disabled = false;
    el.btnAddFriendSubmit.textContent = '+ Gửi lời mời';
  }
  if (!res.success) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#DC2626';
      notice.textContent = res.message;
    }
  } else {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#065F46';
      notice.textContent = res.message;
    }
    if (el.inputAddFriend) el.inputAddFriend.value = '';
    setTimeout(() => {
      if (notice) notice.style.display = 'none';
    }, 5000);
  }
});

el.inputAddFriend?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    el.btnAddFriendSubmit?.click();
  }
});

// Open Classroom Members & RBAC modal (add friends into the Classroom, not individual session)
el.btnSessionParticipants?.addEventListener('click', () => {
  openClassMembersModal();
});

el.btnInviteFriendToSession?.addEventListener('click', () => {
  openClassMembersModal();
});

el.btnInviteFriendSubmit?.addEventListener('click', () => {
  const friendId = el.selectFriendToInvite ? el.selectFriendToInvite.value : '';
  const notice = el.inviteFriendNotice;
  if (!friendId) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#DC2626';
      notice.textContent = 'Vui lòng chọn bạn bè từ danh sách để mời.';
    }
    return;
  }
  const friend = getFriends().find(f => f.id === friendId);
  if (friend && state.currentSessionId) {
    addParticipantToSession(state.currentSessionId, friend);
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#065F46';
      notice.textContent = `✓ Đã mời "${friend.name}" vào phiên học thành công!`;
    }
    setTimeout(() => {
      if (notice) notice.style.display = 'none';
    }, 3000);
  }
});

// ==========================================================================
// Supabase Cloud Database & Synchronization Engine
// ==========================================================================

const DEFAULT_SUPABASE_URL = 'https://ybllgljenhwfcbjwspol.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_CvtUx3QeCmmnXkGXHR-Q7Q_b2jUb-e1';

function sanitizeSupabaseUrl(url) {
  if (!url) return '';
  return url.trim()
    .replace(/\/rest\/v1\/?$/, '')
    .replace(/\/+$/, '');
}

const SUPABASE_SCHEMA_SQL = `-- ========================================================
-- Chạy đoạn mã này trong SQL Editor của Supabase:
-- https://supabase.com/dashboard/project/ybllgljenhwfcbjwspol/sql/new
-- ========================================================

create table if not exists public.sessions (
  id bigint primary key,
  session_number int not null,
  title text not null,
  date text not null,
  teacher text,
  goals text,
  notes text,
  owner_email text,
  participants jsonb default '[]'::jsonb,
  created_at text,
  updated_at text
);

-- Tự động thêm cột nếu bảng sessions đã được tạo trước đó
alter table public.sessions add column if not exists owner_email text;
alter table public.sessions add column if not exists participants jsonb default '[]'::jsonb;

create table if not exists public.vocabularies (
  id bigint primary key,
  session_id bigint references public.sessions(id) on delete cascade,
  word text not null,
  ipa text,
  pos text,
  meaning text not null,
  example_en text,
  example_vi text,
  status text default 'learning',
  notes text,
  created_at text
);

create table if not exists public.grammars (
  id bigint primary key,
  session_id bigint references public.sessions(id) on delete cascade,
  title text not null,
  structure text not null,
  explanation text not null,
  examples text not null,
  tips text,
  created_at text
);

create table if not exists public.friends (
  id text primary key,
  user_email text not null,
  friend_name text not null,
  friend_email text,
  friend_code text,
  avatar text,
  created_at text
);

-- Bật Row Level Security & cho phép đọc/ghi công khai với anon key
alter table public.sessions enable row level security;
alter table public.vocabularies enable row level security;
alter table public.grammars enable row level security;
alter table public.friends enable row level security;

drop policy if exists "Anon all sessions" on public.sessions;
drop policy if exists "Anon all vocabularies" on public.vocabularies;
drop policy if exists "Anon all grammars" on public.grammars;
drop policy if exists "Anon all friends" on public.friends;

create policy "Anon all sessions" on public.sessions for all using (true) with check (true);
create policy "Anon all vocabularies" on public.vocabularies for all using (true) with check (true);
create policy "Anon all grammars" on public.grammars for all using (true) with check (true);
create policy "Anon all friends" on public.friends for all using (true) with check (true);
`;

let supabaseClient = null;

function getSupabaseConfig() {
  const url = localStorage.getItem('enotes_supabase_url') || DEFAULT_SUPABASE_URL;
  const key = localStorage.getItem('enotes_supabase_key') || DEFAULT_SUPABASE_KEY;
  return {
    url: sanitizeSupabaseUrl(url),
    key: key.trim(),
  };
}

function updateSupabaseUI(status, url = '', extraMsg = '') {
  const dot = document.getElementById('supabaseIndicator');
  const statusText = document.getElementById('supabaseStatusText');
  const badgePill = document.getElementById('supabaseBadgePill');
  if (typeof updateHomeStatusPills === 'function') updateHomeStatusPills();

  if (status === 'connected') {
    if (dot) dot.classList.add('connected');
    if (statusText) {
      const projName = url.replace(/^https?:\/\//, '').split('.')[0] || 'Cloud';
      statusText.textContent = `Đã kết nối (${projName})`;
      statusText.style.color = '#065F46';
    }
    if (badgePill) {
      badgePill.textContent = 'ONLINE';
      badgePill.style.background = '#ECFDF5';
      badgePill.style.color = '#065F46';
    }
  } else if (status === 'need_tables') {
    if (dot) dot.classList.remove('connected');
    if (statusText) {
      statusText.textContent = 'Đã nhận API Key, nhưng chưa tạo bảng trong SQL Editor';
      statusText.style.color = '#B45309';
    }
    if (badgePill) {
      badgePill.textContent = 'CẦN TẠO BẢNG';
      badgePill.style.background = '#FEF3C7';
      badgePill.style.color = '#92400E';
    }
  } else {
    if (dot) dot.classList.remove('connected');
    if (statusText) {
      statusText.textContent = extraMsg || 'Chưa kết nối';
      statusText.style.color = 'var(--text-secondary)';
    }
    if (badgePill) {
      badgePill.textContent = 'OFFLINE';
      badgePill.style.background = 'var(--bg-muted)';
      badgePill.style.color = 'var(--text-muted)';
    }
  }
}

let realtimePullTimer = null;
let cloudSyncInterval = null;
let lastCloudSignature = '';
let lastCloudPullTimestamp = 0;

async function pullCloudDataForCurrentUser(silent = true, includePersonal = false) {
  if (!supabaseClient) return false;
  const myEmail = (state.user && state.user.email ? state.user.email : '').trim().toLowerCase();
  if (!myEmail) return false;
  lastCloudPullTimestamp = Date.now();

  try {
    // 1. Fetch classrooms from Supabase and keep ones where user is owner or member
    const { data: allCloudClasses, error: cErr } = await supabaseClient.from('classrooms').select('*');
    if (cErr) {
      if (!silent) console.warn('Chưa có bảng classrooms trên Supabase:', cErr.message);
      return false;
    }

    const myCloudClasses = (allCloudClasses || []).filter(cls => {
      const isOwner = (cls.owner_email || '').trim().toLowerCase() === myEmail;
      const isMember = Array.isArray(cls.members) && cls.members.some(
        m => (m.email || '').trim().toLowerCase() === myEmail
      );
      return isOwner || isMember;
    });

    // Merge cloud classrooms with local classrooms owned by me (preserve unsynced local ones)
    const localClasses = localDb.get('classrooms') || [];
    const mergedClassMap = new Map();
    localClasses.forEach(c => {
      const isMine = (c.owner_email || '').trim().toLowerCase() === myEmail ||
                     (c.owner_email || '') === 'local@enotes.app';
      if (isMine) mergedClassMap.set(c.id, c);
    });
    myCloudClasses.forEach(c => mergedClassMap.set(c.id, c));
    const mergedClasses = Array.from(mergedClassMap.values());
    const myClassIds = mergedClasses.map(c => c.id);

    // 2. Fetch sessions belonging to my classrooms
    let cloudSessions = [];
    if (myClassIds.length > 0) {
      const { data: sData, error: sErr } = await supabaseClient
        .from('sessions')
        .select('*')
        .in('class_id', myClassIds);
      if (!sErr && Array.isArray(sData)) cloudSessions = sData;
    }

    const sessionIds = cloudSessions.map(s => s.id);
    let cloudVocabs = [];
    let cloudGrammars = [];
    let cloudExercises = [];
    let cloudAttempts = [];
    if (sessionIds.length > 0) {
      const [vRes, gRes, eRes, aRes] = await Promise.all([
        supabaseClient.from('vocabularies').select('*').in('session_id', sessionIds),
        supabaseClient.from('grammars').select('*').in('session_id', sessionIds),
        supabaseClient.from('exercises').select('*').in('session_id', sessionIds),
        supabaseClient.from('exercise_attempts').select('*').in('session_id', sessionIds)
      ]);
      if (!vRes.error && Array.isArray(vRes.data)) cloudVocabs = vRes.data;
      if (!gRes.error && Array.isArray(gRes.data)) cloudGrammars = gRes.data;
      if (!eRes.error && Array.isArray(eRes.data)) cloudExercises = eRes.data;
      if (!aRes.error && Array.isArray(aRes.data)) cloudAttempts = aRes.data;
    }

    // Merge sessions, vocabs, grammars, exercises, attempts
    const localSessions = localDb.get('sessions') || [];
    const localVocabs = localDb.get('vocabularies') || [];
    const localGrammars = localDb.get('grammars') || [];
    const localExercises = localDb.get('exercises') || [];
    const localAttempts = localDb.get('exercise_attempts') || [];

    const sMap = new Map();
    localSessions.forEach(s => sMap.set(s.id, s));
    cloudSessions.forEach(s => sMap.set(s.id, s));
    const mergedSessions = Array.from(sMap.values());

    const vMap = new Map();
    localVocabs.forEach(v => vMap.set(v.id, v));
    cloudVocabs.forEach(v => vMap.set(v.id, v));
    const mergedVocabs = Array.from(vMap.values());

    const gMap = new Map();
    localGrammars.forEach(g => gMap.set(g.id, g));
    cloudGrammars.forEach(g => gMap.set(g.id, g));
    const mergedGrammars = Array.from(gMap.values());

    const eMap = new Map();
    localExercises.forEach(ex => eMap.set(ex.id, ex));
    cloudExercises.forEach(ex => eMap.set(ex.id, ex));
    const mergedExercises = Array.from(eMap.values());

    const aMap = new Map();
    localAttempts.forEach(at => aMap.set(at.id, at));
    cloudAttempts.forEach(at => aMap.set(at.id, at));
    const mergedAttempts = Array.from(aMap.values());

    const newSig = JSON.stringify({
      c: mergedClasses.map(c => [c.id, c.name, (c.members || []).map(m => m.email + ':' + m.role)]),
      s: mergedSessions.map(s => [s.id, s.class_id, s.title, s.updated_at]),
      v: mergedVocabs.length,
      g: mergedGrammars.length,
      e: mergedExercises.length,
      a: mergedAttempts.length
    });

    if (newSig === lastCloudSignature) {
      if (includePersonal && typeof pullPersonalStudyDataFromSupabase === 'function') {
        await pullPersonalStudyDataFromSupabase();
      }
      return true;
    }
    lastCloudSignature = newSig;

    localDb.set('classrooms', mergedClasses);
    localDb.set('sessions', mergedSessions);
    localDb.set('vocabularies', mergedVocabs);
    localDb.set('grammars', mergedGrammars);
    localDb.set('exercises', mergedExercises);
    localDb.set('exercise_attempts', mergedAttempts);

    if (includePersonal && typeof pullPersonalStudyDataFromSupabase === 'function') {
      await pullPersonalStudyDataFromSupabase();
    }

    // Refresh UI live without interrupting active form typing
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
    if (!isTyping) {
      await loadSessions(state.currentSessionId);
      if (el.modalClassMembers && el.modalClassMembers.classList.contains('active')) {
        const activeCls = getActiveClassroom();
        if (activeCls) renderClassMembersList(activeCls);
      }
    }
    return true;
  } catch (err) {
    if (!silent) console.warn('Lỗi pull dữ liệu Supabase:', err);
    return false;
  }
}

function isRealtimePayloadRelevant(payload) {
  if (!payload || !payload.table) return true;
  const row = payload.new || payload.old || {};
  if (payload.table === 'sessions') {
    if (!row.class_id) return true;
    const myClassIds = new Set((localDb.get('classrooms') || []).map(c => String(c.id)));
    return myClassIds.has(String(row.class_id));
  }
  if (['vocabularies', 'grammars', 'exercises', 'exercise_attempts'].includes(payload.table)) {
    if (!row.session_id) return true;
    const mySessionIds = new Set((localDb.get('sessions') || []).map(s => String(s.id)));
    return mySessionIds.has(String(row.session_id));
  }
  return true;
}

function scheduleRealtimePull(payload) {
  if (!state.user || !state.user.email) return;
  if (!isRealtimePayloadRelevant(payload)) return;
  if (realtimePullTimer) clearTimeout(realtimePullTimer);
  realtimePullTimer = setTimeout(() => {
    pullCloudDataForCurrentUser(true, false);
  }, 1500);
}

async function initSupabase() {
  const { url, key } = getSupabaseConfig();
  const inputUrl = document.getElementById('inputSupabaseUrl');
  const inputKey = document.getElementById('inputSupabaseKey');
  if (inputUrl) inputUrl.value = url;
  if (inputKey) inputKey.value = key;

  const sqlEl = document.getElementById('supabaseSqlCode');
  if (sqlEl) sqlEl.value = SUPABASE_SCHEMA_SQL;

  if (!url || !key) {
    updateSupabaseUI(false);
    return false;
  }

  if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
    console.warn('Supabase JS SDK chưa được tải');
    return false;
  }

  try {
    supabaseClient = window.supabase.createClient(url.trim(), key.trim());
    const { data, error } = await supabaseClient.from('sessions').select('id').limit(1);
    if (error) {
      console.warn('Supabase test select error:', error);
      if (error.code === 'PGRST205' || (error.message && error.message.includes('schema cache'))) {
        updateSupabaseUI('need_tables', url);
      } else {
        updateSupabaseUI('error', url, error.message);
      }
      return false;
    }
    updateSupabaseUI('connected', url);

    // Upsert my Google profile (avatar, name, friend_code) & pull latest cloud data
    await upsertMyProfileToSupabase();
    await pullCloudDataForCurrentUser(true, true);
    await pullFriendRequestsFromSupabase();

    // Subscribe to realtime database changes across all tables
    try {
      supabaseClient.channel('enotes-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'classrooms' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'vocabularies' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'grammars' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exercises' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exercise_attempts' }, scheduleRealtimePull)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_requests' }, (payload) => {
          const myEmail = (state.user && state.user.email ? state.user.email : '').trim().toLowerCase();
          const row = payload && (payload.new || payload.old) ? (payload.new || payload.old) : null;
          if (!row || !myEmail || (row.from_email || '').toLowerCase() === myEmail || (row.to_email || '').toLowerCase() === myEmail) {
            pullFriendRequestsFromSupabase();
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, (payload) => {
          const myEmail = (state.user && state.user.email ? state.user.email : '').trim().toLowerCase();
          const row = payload && (payload.new || payload.old) ? (payload.new || payload.old) : null;
          if (!myEmail || (row && (row.email || '').trim().toLowerCase() !== myEmail)) return;
          if (typeof pullPersonalStudyDataFromSupabase === 'function') pullPersonalStudyDataFromSupabase();
        })
        .subscribe();
    } catch (subErr) {
      console.warn('Realtime subscription not active:', subErr);
    }

    // Low-egress fallback sync every 5 minutes (Realtime handles instant updates)
    if (!cloudSyncInterval) {
      cloudSyncInterval = setInterval(() => {
        if (document.visibilityState === 'visible' && state.user && state.user.email) {
          pullCloudDataForCurrentUser(true, false);
        }
      }, 300000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && state.user && state.user.email) {
          if (Date.now() - lastCloudPullTimestamp >= 60000) {
            pullCloudDataForCurrentUser(true, true);
          }
        }
      });
    }

    return true;
  } catch (err) {
    console.warn('Lỗi kết nối Supabase:', err);
    updateSupabaseUI(false);
    return false;
  }
}

// Push local data up to Supabase
async function syncLocalToSupabase() {
  if (!supabaseClient) {
    alert('Vui lòng kết nối Supabase trước khi đẩy dữ liệu.');
    return;
  }
  const syncMsg = document.getElementById('supabaseSyncMsg');
  if (syncMsg) {
    syncMsg.style.display = 'block';
    syncMsg.style.background = 'var(--bg-subtle)';
    syncMsg.style.color = 'var(--text-secondary)';
    syncMsg.textContent = '⏳ Đang đẩy dữ liệu lên Supabase Cloud...';
  }

  try {
    const classrooms = localDb.get('classrooms') || [];
    const sessions = localDb.get('sessions');
    const vocabularies = localDb.get('vocabularies');
    const grammars = localDb.get('grammars');

    if (classrooms.length > 0) {
      const { error: cErr } = await supabaseClient.from('classrooms').upsert(classrooms);
      if (cErr) throw cErr;
    }
    if (sessions.length > 0) {
      const { error: sErr } = await supabaseClient.from('sessions').upsert(sessions);
      if (sErr) throw sErr;
    }
    if (vocabularies.length > 0) {
      const { error: vErr } = await supabaseClient.from('vocabularies').upsert(vocabularies);
      if (vErr) throw vErr;
    }
    if (grammars.length > 0) {
      const { error: gErr } = await supabaseClient.from('grammars').upsert(grammars);
      if (gErr) throw gErr;
    }

    // Sync Friends list if any
    const friends = getFriends();
    if (friends.length > 0 && state.user && state.user.email) {
      try {
        const friendRecords = friends.map(f => ({
          id: f.id,
          user_email: state.user.email,
          friend_name: f.name,
          friend_email: f.email,
          friend_code: f.friend_code,
          avatar: f.avatar || '',
          created_at: f.added_at || new Date().toISOString()
        }));
        await supabaseClient.from('friends').upsert(friendRecords);
      } catch (fErr) {
        console.warn('Lỗi upsert friends lên Supabase:', fErr);
      }
    }

    if (syncMsg) {
      syncMsg.style.background = '#ECFDF5';
      syncMsg.style.color = '#065F46';
      syncMsg.textContent = `✓ Đã đẩy thành công: ${sessions.length} buổi học, ${vocabularies.length} từ vựng, ${grammars.length} ngữ pháp & danh sách bạn bè lên Cloud!`;
    }
  } catch (e) {
    if (syncMsg) {
      syncMsg.style.background = '#FEF2F2';
      syncMsg.style.color = '#DC2626';
      syncMsg.textContent = 'Lỗi đồng bộ: ' + (e.message || JSON.stringify(e));
    }
  }
}

// Pull data from Supabase to Local
async function pullSupabaseToLocal() {
  if (!supabaseClient) {
    alert('Vui lòng kết nối Supabase trước khi kéo dữ liệu.');
    return;
  }
  const syncMsg = document.getElementById('supabaseSyncMsg');
  if (syncMsg) {
    syncMsg.style.display = 'block';
    syncMsg.style.background = 'var(--bg-subtle)';
    syncMsg.style.color = 'var(--text-secondary)';
    syncMsg.textContent = '⏳ Đang kéo dữ liệu từ Supabase Cloud về...';
  }

  try {
    const { data: sessions, error: sErr } = await supabaseClient.from('sessions').select('*').order('session_number', { ascending: false });
    if (sErr) throw sErr;
    const { data: vocabularies, error: vErr } = await supabaseClient.from('vocabularies').select('*');
    if (vErr) throw vErr;
    const { data: grammars, error: gErr } = await supabaseClient.from('grammars').select('*');
    if (gErr) throw gErr;

    if (sessions && sessions.length > 0) {
      localDb.set('sessions', sessions);
      localDb.set('vocabularies', vocabularies || []);
      localDb.set('grammars', grammars || []);

      // Pull Friends if available
      try {
        const { data: cloudFriends } = await supabaseClient.from('friends').select('*');
        if (cloudFriends && cloudFriends.length > 0) {
          const localFriends = cloudFriends.map(f => ({
            id: f.id,
            name: f.friend_name,
            email: f.friend_email,
            friend_code: f.friend_code,
            avatar: f.avatar || '',
            added_at: f.created_at ? f.created_at.split('T')[0] : '2026-11-25'
          }));
          localStorage.setItem('enotes_friends', JSON.stringify(localFriends));
          renderFriendsUI();
        }
      } catch (fErr) {
        console.warn('Lỗi pull friends:', fErr);
      }

      if (syncMsg) {
        syncMsg.style.background = '#ECFDF5';
        syncMsg.style.color = '#065F46';
        syncMsg.textContent = `✓ Đã kéo thành công ${sessions.length} buổi học từ Supabase Cloud!`;
      }
      broadcastRealtimeUpdate('SUPABASE_PULLED');
      await loadSessions();
    } else {
      if (syncMsg) {
        syncMsg.style.background = '#FFFBEB';
        syncMsg.style.color = '#B45309';
        syncMsg.textContent = 'Supabase chưa có dữ liệu nào. Hãy bấm "Đẩy dữ liệu lên Cloud" để đưa dữ liệu hiện tại lên Cloud.';
      }
    }
  } catch (e) {
    if (syncMsg) {
      syncMsg.style.background = '#FEF2F2';
      syncMsg.style.color = '#DC2626';
      syncMsg.textContent = 'Lỗi kéo dữ liệu: ' + (e.message || JSON.stringify(e));
    }
  }
}

// Supabase UI Events
el.btnSupabase?.addEventListener('click', () => {
  initSupabase();
  openModal(el.modalSupabase);
});

el.btnTestSupabase?.addEventListener('click', async () => {
  const rawUrl = el.inputSupabaseUrl ? el.inputSupabaseUrl.value.trim() : '';
  const key = el.inputSupabaseKey ? el.inputSupabaseKey.value.trim() : '';
  const url = sanitizeSupabaseUrl(rawUrl);
  if (!url || !key) {
    alert('Vui lòng nhập cả Supabase Project URL và Anon API Key.');
    return;
  }
  localStorage.setItem('enotes_supabase_url', url);
  localStorage.setItem('enotes_supabase_key', key);
  if (el.inputSupabaseUrl) el.inputSupabaseUrl.value = url;
  const ok = await initSupabase();
  if (ok) {
    alert('✓ Kết nối Supabase Cloud thành công!');
  } else {
    alert('⚠️ Đã kết nối tới Supabase! Nếu đây là dự án mới, hãy copy đoạn mã SQL bên dưới dán vào Supabase SQL Editor và bấm Run để tạo bảng dữ liệu.');
  }
});

el.btnDisconnectSupabase?.addEventListener('click', () => {
  localStorage.removeItem('enotes_supabase_url');
  localStorage.removeItem('enotes_supabase_key');
  if (el.inputSupabaseUrl) el.inputSupabaseUrl.value = '';
  if (el.inputSupabaseKey) el.inputSupabaseKey.value = '';
  supabaseClient = null;
  updateSupabaseUI(false);
  alert('Đã ngắt kết nối Supabase.');
});

el.btnSyncToCloud?.addEventListener('click', () => syncLocalToSupabase());
el.btnPullFromCloud?.addEventListener('click', () => pullSupabaseToLocal());

el.btnCopySql?.addEventListener('click', () => {
  const sqlEl = document.getElementById('supabaseSqlCode');
  if (sqlEl) {
    navigator.clipboard.writeText(sqlEl.value).then(() => {
      alert('✓ Đã sao chép mã SQL tạo bảng vào clipboard!');
    }).catch(() => {
      sqlEl.select();
      document.execCommand('copy');
      alert('✓ Đã sao chép mã SQL!');
    });
  }
});

// ==========================================================================
// Classroom Hierarchy & 3-Role RBAC Engine (Principal / Teacher / Student)
// ==========================================================================

function generateClassCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'CLS-';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const ROLE_ICONS_SVG = {
  principal: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20L19 7l-5 5-2-7-2 7-5-5-3 11z"></path></svg>',
  teacher: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="m9 12 2 2 4-4"></path></svg>',
  student: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"></path><path d="M6 12v5c3 3 9 3 12 0v-5"></path></svg>'
};

function getRoleBadgeMeta(role) {
  if (role === 'principal') {
    return { label: 'Giáo viên', html: `${ROLE_ICONS_SVG.principal}<span>Giáo viên</span>`, cls: 'role-principal' };
  }
  if (role === 'teacher') {
    return { label: 'Trợ giảng', html: `${ROLE_ICONS_SVG.teacher}<span>Trợ giảng</span>`, cls: 'role-teacher' };
  }
  return { label: 'Học sinh', html: `${ROLE_ICONS_SVG.student}<span>Học sinh</span>`, cls: 'role-student' };
}

function getActiveClassroom() {
  if (!state.currentClassId) return null;
  return state.classrooms.find(c => String(c.id) === String(state.currentClassId)) || null;
}

function getUserRoleInClass(cls) {
  if (!cls) return 'principal';
  const myEmail = (state.user && state.user.email ? state.user.email : '').trim().toLowerCase();
  const ownerEmail = (cls.owner_email || '').trim().toLowerCase();

  if (!myEmail) {
    if (ownerEmail === 'local@enotes.app' || !ownerEmail) return 'principal';
    return 'student';
  }
  if (ownerEmail === myEmail || ownerEmail === 'local@enotes.app') return 'principal';

  const member = (cls.members || []).find(m => (m.email || '').trim().toLowerCase() === myEmail);
  if (member && member.role) return member.role;
  return 'student';
}

function saveClassroomsLocal() {
  localDb.set('classrooms', state.classrooms);
}

async function syncClassroomToSupabase(cls, includeChildren = true) {
  if (!cls || typeof supabaseClient === 'undefined' || !supabaseClient) return;
  try {
    const { error: cErr } = await supabaseClient.from('classrooms').upsert({
      id: cls.id,
      name: cls.name,
      code: cls.code,
      description: cls.description || '',
      owner_email: cls.owner_email,
      owner_name: cls.owner_name || '',
      members: cls.members || [],
      created_at: cls.created_at,
      updated_at: new Date().toISOString()
    });
    if (cErr) {
      console.warn('Lỗi upsert classroom lên Supabase:', cErr.message);
      return;
    }

    if (includeChildren) {
      const childSessions = (localDb.get('sessions') || []).filter(s => s.class_id === cls.id);
      if (childSessions.length > 0) {
        await supabaseClient.from('sessions').upsert(childSessions);
        const sIds = childSessions.map(s => s.id);
        const childVocabs = (localDb.get('vocabularies') || []).filter(v => sIds.includes(v.session_id));
        const childGrammars = (localDb.get('grammars') || []).filter(g => sIds.includes(g.session_id));
        if (childVocabs.length > 0) await supabaseClient.from('vocabularies').upsert(childVocabs);
        if (childGrammars.length > 0) await supabaseClient.from('grammars').upsert(childGrammars);
      }
    }
  } catch (err) {
    console.warn('Lỗi đồng bộ lớp học lên Supabase:', err);
  }
}

function ensureClassroomsLoaded(allSessions = []) {
  let classes = localDb.get('classrooms');
  if (!Array.isArray(classes)) classes = [];

  // Auto-group orphan sessions (e.g. from older JSON imports) into a default classroom
  const hasOrphanSessions = allSessions.some(s => !s.class_id);
  if (hasOrphanSessions) {
    let defaultCls = classes[0];
    if (!defaultCls) {
      const ownerEmail = state.user ? state.user.email : 'local@enotes.app';
      const ownerName = state.user ? state.user.name : 'Giáo viên';
      defaultCls = {
        id: Date.now(),
        name: 'Lớp học mặc định',
        code: generateClassCode(),
        description: 'Lớp học tự động tạo để chứa các buổi học đã nhập.',
        owner_email: ownerEmail,
        owner_name: ownerName,
        members: [
          {
            email: ownerEmail,
            name: ownerName,
            avatar: state.user ? (state.user.picture || '') : '',
            role: 'principal',
            joined_at: new Date().toISOString().split('T')[0]
          }
        ],
        created_at: new Date().toISOString()
      };
      classes.unshift(defaultCls);
      localDb.set('classrooms', classes);
    }
    const updatedSessions = allSessions.map(s => (s.class_id ? s : { ...s, class_id: defaultCls.id }));
    localDb.set('sessions', updatedSessions);
    allSessions.forEach((s, idx) => {
      if (!s.class_id) allSessions[idx].class_id = defaultCls.id;
    });
  }

  state.classrooms = classes;

  const savedClassId = Number(localStorage.getItem('enotes_current_class_id'));
  if (savedClassId && classes.some(c => c.id === savedClassId)) {
    state.currentClassId = savedClassId;
  } else if (state.currentClassId && classes.some(c => c.id === state.currentClassId)) {
    // keep current
  } else {
    state.currentClassId = classes.length > 0 ? classes[0].id : null;
  }
}

function renderClassroomSwitcher() {
  if (!el.classroomSelect) return;
  el.classroomSelect.innerHTML = '';

  if (state.classrooms.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- Chưa có lớp học --';
    el.classroomSelect.appendChild(opt);
    if (el.classroomQuickActions) el.classroomQuickActions.style.display = 'none';
  } else {
    state.classrooms.forEach(cls => {
      const opt = document.createElement('option');
      opt.value = cls.id;
      opt.textContent = cls.name;
      if (cls.id === state.currentClassId) opt.selected = true;
      el.classroomSelect.appendChild(opt);
    });
    if (el.classroomQuickActions) el.classroomQuickActions.style.display = 'flex';
  }
}

function applyClassroomPermissions() {
  const cls = getActiveClassroom();
  const realRole = getUserRoleInClass(cls);
  const meta = getRoleBadgeMeta(realRole);

  if (el.activeClassRoleBadge) {
    el.activeClassRoleBadge.innerHTML = cls ? meta.html : 'Sẵn sàng';
    el.activeClassRoleBadge.className = `class-role-badge ${cls ? meta.cls : 'role-principal'}`;
  }

  // Students cannot switch to teacher/admin mode; Principals & Teachers can preview Student mode
  if (realRole === 'student') {
    state.previewAsStudent = false;
    currentRole = 'student';
    if (el.rolePreviewBar) el.rolePreviewBar.style.display = 'none';
    document.body.classList.add('role-student', 'role-student-mode');
    document.body.classList.remove('role-teacher', 'role-teacher-only');
    if (el.sessionNotesText) el.sessionNotesText.readOnly = true;
    if (el.mobileRolePill) {
      el.mobileRolePill.innerHTML = `${ROLE_ICONS_SVG.student} Học sinh`;
      el.mobileRolePill.style.cursor = 'default';
    }
  } else {
    if (el.rolePreviewBar) el.rolePreviewBar.style.display = 'flex';
    if (el.mobileRolePill) el.mobileRolePill.style.cursor = 'pointer';
    const effectiveStudent = state.previewAsStudent;
    if (effectiveStudent) {
      document.body.classList.add('role-student', 'role-student-mode');
      document.body.classList.remove('role-teacher');
      if (el.sessionNotesText) el.sessionNotesText.readOnly = true;
      if (el.mobileRolePill) el.mobileRolePill.innerHTML = `${ROLE_ICONS_SVG.student} Xem Học sinh`;
    } else {
      document.body.classList.add('role-teacher');
      document.body.classList.remove('role-student', 'role-student-mode');
      if (el.sessionNotesText) el.sessionNotesText.readOnly = false;
      if (realRole === 'teacher') {
        document.body.classList.add('role-teacher-only');
        if (el.mobileRolePill) el.mobileRolePill.innerHTML = `${ROLE_ICONS_SVG.teacher} Trợ giảng`;
      } else {
        document.body.classList.remove('role-teacher-only');
        if (el.mobileRolePill) el.mobileRolePill.innerHTML = `${ROLE_ICONS_SVG.principal} Giáo viên`;
      }
    }
  }
}

async function selectClassroom(classId, keepHome = false) {
  state.currentClassId = classId ? Number(classId) : null;
  if (state.currentClassId) {
    localStorage.setItem('enotes_current_class_id', String(state.currentClassId));
  } else {
    localStorage.removeItem('enotes_current_class_id');
  }
  state.currentSessionId = null;
  renderClassroomSwitcher();
  applyClassroomPermissions();
  await loadSessions();
  if (keepHome) showEmptyState();
  if (typeof refreshDesktopRightPanelIfOpen === 'function') {
    refreshDesktopRightPanelIfOpen();
  }
}

function openClassroomModal(editClass = null) {
  if (!el.modalClassroom) return;
  if (editClass) {
    if (getUserRoleInClass(editClass) !== 'principal') {
      alert('Chỉ 👑 Giáo viên (người tạo lớp) mới có quyền chỉnh sửa hoặc xóa lớp học.');
      return;
    }
    el.modalClassroomTitle.textContent = '⚙ Chỉnh sửa lớp học';
    el.classFormId.value = editClass.id;
    el.classFormName.value = editClass.name || '';
    el.classFormDesc.value = editClass.description || '';
    if (el.btnDeleteClassroom) el.btnDeleteClassroom.style.display = 'inline-flex';
  } else {
    el.modalClassroomTitle.textContent = '🏫 Tạo lớp học mới';
    el.classFormId.value = '';
    el.classFormName.value = '';
    el.classFormDesc.value = '';
    if (el.btnDeleteClassroom) el.btnDeleteClassroom.style.display = 'none';
  }
  openModal(el.modalClassroom);
  setTimeout(() => el.classFormName?.focus(), 80);
}

async function saveClassroom() {
  const name = el.classFormName ? el.classFormName.value.trim() : '';
  const description = el.classFormDesc ? el.classFormDesc.value.trim() : '';
  const editId = el.classFormId && el.classFormId.value ? Number(el.classFormId.value) : null;

  if (!name) {
    alert('Vui lòng nhập tên lớp học.');
    return;
  }

  if (editId) {
    const cls = state.classrooms.find(c => c.id === editId);
    if (!cls) return;
    if (getUserRoleInClass(cls) !== 'principal') {
      alert('Chỉ Giáo viên mới có quyền sửa lớp học.');
      return;
    }
    cls.name = name;
    cls.description = description;
    saveClassroomsLocal();
    await syncClassroomToSupabase(cls);
    closeModal(el.modalClassroom);
    renderClassroomSwitcher();
    renderHomeDashboard();
    return;
  }

  // Create new classroom — creator automatically becomes 👑 Giáo viên (principal)
  const ownerEmail = state.user ? state.user.email : 'local@enotes.app';
  const ownerName = state.user ? state.user.name : 'Giáo viên';
  const newClass = {
    id: Date.now(),
    name,
    code: generateClassCode(),
    description,
    owner_email: ownerEmail,
    owner_name: ownerName,
    members: [
      {
        email: ownerEmail,
        name: ownerName,
        avatar: state.user ? (state.user.picture || '') : '',
        role: 'principal',
        joined_at: new Date().toISOString().split('T')[0]
      }
    ],
    created_at: new Date().toISOString()
  };

  state.classrooms.unshift(newClass);
  saveClassroomsLocal();
  await syncClassroomToSupabase(newClass);
  closeModal(el.modalClassroom);
  await selectClassroom(newClass.id);
}

async function deleteClassroom() {
  const rawId = el.classFormId ? el.classFormId.value : '';
  const editId = rawId ? String(rawId) : null;
  if (!editId) return;
  const cls = state.classrooms.find(c => String(c.id) === editId);
  if (!cls || getUserRoleInClass(cls) !== 'principal') {
    alert('Chỉ 👑 Giáo viên (người tạo lớp) mới có quyền xóa lớp học.');
    return;
  }
  showDangerConfirmModal({
    title: '⚠️ Xác nhận xóa lớp học',
    message: `Bạn có chắc chắn muốn xóa vĩnh viễn lớp "${cls.name}" cùng toàn bộ buổi học, từ vựng, ngữ pháp và bài tập bên trong không? Hành động này không thể hoàn tác.`,
    confirmLabel: '🗑️ Xóa lớp học',
    onConfirm: async () => {
      // Remove classroom locally
      state.classrooms = state.classrooms.filter(c => String(c.id) !== editId);
      saveClassroomsLocal();

      // Remove child sessions, vocabularies, grammars, exercises of this classroom locally
      const allSessions = localDb.get('sessions') || [];
      const removedSessionIds = allSessions
        .filter(s => String(s.class_id) === editId)
        .map(s => String(s.id));
      localDb.set('sessions', allSessions.filter(s => String(s.class_id) !== editId));
      localDb.set('vocabularies', (localDb.get('vocabularies') || []).filter(v => !removedSessionIds.includes(String(v.session_id))));
      localDb.set('grammars', (localDb.get('grammars') || []).filter(g => !removedSessionIds.includes(String(g.session_id))));
      localDb.set('exercises', (localDb.get('exercises') || []).filter(ex => !removedSessionIds.includes(String(ex.session_id))));

      // Clear saved active class ID & reset cloud signature
      const nextClassId = state.classrooms.length > 0 ? state.classrooms[0].id : null;
      state.currentClassId = nextClassId;
      state.currentSessionId = null;
      if (nextClassId) {
        localStorage.setItem('enotes_current_class_id', String(nextClassId));
      } else {
        localStorage.removeItem('enotes_current_class_id');
      }
      lastCloudSignature = '';

      // Delete classroom & its child sessions on Supabase Cloud
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
          await supabaseClient.from('sessions').delete().eq('class_id', cls.id);
          await supabaseClient.from('classrooms').delete().eq('id', cls.id);
        } catch (err) {
          console.warn('Lỗi xóa lớp học trên Supabase:', err);
        }
      }

      closeModal(el.modalClassroom);
      renderClassroomSwitcher();
      applyClassroomPermissions();
      await loadSessions();
    }
  });
}

function openClassMembersModal(forceOpen = false) {
  const cls = getActiveClassroom();
  if (!cls) {
    alert('Vui lòng tạo hoặc chọn một lớp học trước.');
    return;
  }
  const myRole = getUserRoleInClass(cls);
  if (el.cmModalTitle) el.cmModalTitle.textContent = `Thành viên & Phân quyền`;
  if (el.cmModalSubtitle) el.cmModalSubtitle.textContent = `Lớp: ${cls.name}`;
  if (el.cmCodeVal) el.cmCodeVal.textContent = cls.code;
  if (el.cmAddNotice) el.cmAddNotice.style.display = 'none';

  // Populate friend quick-pick dropdown
  if (el.selectClassMemberFriend) {
    el.selectClassMemberFriend.innerHTML = '<option value="">-- Hoặc chọn từ Bạn bè --</option>';
    const friends = getFriends();
    friends.forEach(f => {
      if (f.email) {
        const opt = document.createElement('option');
        opt.value = f.email;
        opt.dataset.name = f.name || '';
        opt.textContent = `${f.name} (${f.email})`;
        el.selectClassMemberFriend.appendChild(opt);
      }
    });
  }

  // RBAC controls inside modal
  if (el.cmAddMemberBox) {
    el.cmAddMemberBox.style.display = (myRole === 'principal' || myRole === 'teacher') ? 'block' : 'none';
  }
  if (el.optRoleTeacher) {
    el.optRoleTeacher.disabled = (myRole !== 'principal');
    el.optRoleTeacher.style.display = (myRole === 'principal') ? '' : 'none';
  }
  if (el.selectClassMemberRole && myRole !== 'principal') {
    el.selectClassMemberRole.value = 'student';
  }
  if (el.cmRoleHint) {
    el.cmRoleHint.textContent = myRole === 'principal'
      ? 'Bạn có quyền bổ nhiệm Trợ giảng dạy chung'
      : (myRole === 'teacher' ? 'Bạn có thể mời thêm Học sinh' : 'Chế độ xem Học sinh');
  }

  renderClassMembersList(cls);
  if (isDesktopInspectorMode()) {
    if (!forceOpen && activeRightPanelTab === 'members') {
      closeDesktopRightPanel();
    } else {
      dockModalBodyToRightPanel('members', el.modalClassMembers, `Lớp: ${cls.name}`);
    }
    return;
  }
  restoreDockedModalBody();
  openModal(el.modalClassMembers);
}

function renderClassMembersList(cls) {
  if (!el.cmMembersList || !cls) return;
  const myRole = getUserRoleInClass(cls);
  const members = cls.members || [];
  if (el.cmMembersCount) el.cmMembersCount.textContent = members.length;
  if (el.sessionParticipantsCount && state.currentClassId === cls.id) {
    el.sessionParticipantsCount.textContent = `${cls.name} · ${members.length} thành viên`;
  }

  el.cmMembersList.innerHTML = '';
  members.forEach(m => {
    const li = document.createElement('li');
    li.className = 'class-member-item';
    const meta = getRoleBadgeMeta(m.role);
    const initial = (m.name || m.email || 'U').trim().charAt(0).toUpperCase();
    const avatarHtml = m.avatar
      ? `<img src="${escapeHtml(m.avatar)}" alt="${escapeHtml(m.name)}" referrerpolicy="no-referrer">`
      : initial;

    const canEditThisMember = myRole === 'principal' || (myRole === 'teacher' && m.role === 'student');
    const editBtnHtml = canEditThisMember
      ? `<button type="button" class="btn-edit-member" data-edit-email="${escapeHtml(m.email)}" title="Chỉnh sửa thông tin thành viên"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>`
      : '';

    let controlsHtml = `<span class="class-role-badge ${meta.cls}">${meta.html}</span>${editBtnHtml}`;

    // Principal can change any non-principal member between Teacher & Student, or remove them
    if (myRole === 'principal' && m.role !== 'principal') {
      controlsHtml = `
        <select class="member-role-select" data-member-email="${escapeHtml(m.email)}" title="Đổi vai trò">
          <option value="teacher" ${m.role === 'teacher' ? 'selected' : ''}>Trợ giảng</option>
          <option value="student" ${m.role === 'student' ? 'selected' : ''}>Học sinh</option>
        </select>
        ${editBtnHtml}
        <button type="button" class="btn-remove-member" data-remove-email="${escapeHtml(m.email)}">Xóa</button>
      `;
    } else if (myRole === 'teacher' && m.role === 'student') {
      controlsHtml = `
        <span class="class-role-badge ${meta.cls}">${meta.html}</span>
        ${editBtnHtml}
        <button type="button" class="btn-remove-member" data-remove-email="${escapeHtml(m.email)}">Xóa</button>
      `;
    }

    li.innerHTML = `
      <div class="class-member-info">
        <div class="class-member-avatar">${avatarHtml}</div>
        <div style="min-width: 0;">
          <div class="class-member-name">${escapeHtml(m.name || m.email)}</div>
          <div class="class-member-email">${escapeHtml(m.email)}</div>
          ${m.note ? `<div class="class-member-note">${escapeHtml(m.note)}</div>` : ''}
        </div>
      </div>
      <div class="class-member-controls">${controlsHtml}</div>
    `;
    el.cmMembersList.appendChild(li);
  });

  // Bind role change dropdowns (Principal only)
  el.cmMembersList.querySelectorAll('.member-role-select').forEach(sel => {
    sel.addEventListener('change', async (e) => {
      const targetEmail = e.target.dataset.memberEmail;
      const newRole = e.target.value;
      await changeClassMemberRole(cls.id, targetEmail, newRole);
    });
  });

  // Bind edit member buttons
  el.cmMembersList.querySelectorAll('.btn-edit-member').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const targetEmail = e.currentTarget.dataset.editEmail;
      openEditClassMemberModal(cls.id, targetEmail);
    });
  });

  // Bind remove buttons
  el.cmMembersList.querySelectorAll('.btn-remove-member').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const targetEmail = e.currentTarget.dataset.removeEmail;
      await removeClassMember(cls.id, targetEmail);
    });
  });
}

function openEditClassMemberModal(classId, targetEmail) {
  const cls = state.classrooms.find(c => String(c.id) === String(classId));
  if (!cls) return;
  const myRole = getUserRoleInClass(cls);
  const member = (cls.members || []).find(m => (m.email || '').toLowerCase() === (targetEmail || '').toLowerCase());
  if (!member) return;
  if (myRole !== 'principal' && !(myRole === 'teacher' && member.role === 'student')) return;

  const modal = document.getElementById('modalEditClassMember');
  if (!modal) return;
  document.getElementById('editMemberClassId').value = String(cls.id);
  document.getElementById('editMemberOrigEmail').value = member.email || '';
  document.getElementById('editMemberEmail').value = member.email || '';
  document.getElementById('editMemberName').value = member.name || '';
  document.getElementById('editMemberNote').value = member.note || '';

  const roleGroup = document.getElementById('editMemberRoleGroup');
  const roleSelect = document.getElementById('editMemberRole');
  if (roleGroup && roleSelect) {
    if (myRole === 'principal' && member.role !== 'principal') {
      roleGroup.style.display = 'block';
      roleSelect.value = member.role === 'teacher' ? 'teacher' : 'student';
    } else {
      roleGroup.style.display = 'none';
    }
  }
  openModal(modal);
}

document.getElementById('formEditClassMember')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const classId = document.getElementById('editMemberClassId')?.value;
  const origEmail = (document.getElementById('editMemberOrigEmail')?.value || '').toLowerCase();
  const newName = (document.getElementById('editMemberName')?.value || '').trim();
  const newNote = (document.getElementById('editMemberNote')?.value || '').trim();
  const roleGroup = document.getElementById('editMemberRoleGroup');
  const roleSelect = document.getElementById('editMemberRole');

  const cls = state.classrooms.find(c => String(c.id) === String(classId));
  if (!cls || !newName) return;
  const myRole = getUserRoleInClass(cls);
  const member = (cls.members || []).find(m => (m.email || '').toLowerCase() === origEmail);
  if (!member) return;

  member.name = newName;
  member.note = newNote;
  if (myRole === 'principal' && member.role !== 'principal' && roleGroup && roleGroup.style.display !== 'none' && roleSelect) {
    member.role = roleSelect.value === 'teacher' ? 'teacher' : 'student';
  }

  saveClassroomsLocal();
  await syncClassroomToSupabase(cls);
  renderClassMembersList(cls);
  document.getElementById('modalEditClassMember')?.classList.remove('active');
  if (el.cmAddNotice) {
    el.cmAddNotice.style.display = 'block';
    el.cmAddNotice.style.color = '#059669';
    el.cmAddNotice.textContent = `✓ Đã cập nhật thông tin cho ${member.name}.`;
  }
});

async function addClassMember() {
  const cls = getActiveClassroom();
  if (!cls) return;
  const myRole = getUserRoleInClass(cls);
  if (myRole !== 'principal' && myRole !== 'teacher') return;

  const email = (el.inputClassMemberEmail?.value || '').trim().toLowerCase();
  const customName = (el.inputClassMemberName?.value || '').trim();
  let assignedRole = el.selectClassMemberRole ? el.selectClassMemberRole.value : 'student';

  // Enforce: Only Principal can assign Teacher role
  if (myRole !== 'principal' && assignedRole === 'teacher') {
    assignedRole = 'student';
  }

  if (!email || !email.includes('@')) {
    if (el.cmAddNotice) {
      el.cmAddNotice.style.display = 'block';
      el.cmAddNotice.style.color = '#dc2626';
      el.cmAddNotice.textContent = 'Vui lòng nhập địa chỉ Email Google hợp lệ.';
    }
    return;
  }

  if (!Array.isArray(cls.members)) cls.members = [];
  const exists = cls.members.find(m => (m.email || '').toLowerCase() === email);
  if (exists) {
    if (el.cmAddNotice) {
      el.cmAddNotice.style.display = 'block';
      el.cmAddNotice.style.color = '#b45309';
      el.cmAddNotice.textContent = 'Email này đã có trong lớp học rồi.';
    }
    return;
  }

  // Auto-fetch real Google avatar & name from Supabase users table or accepted friends
  const matchedFriend = getFriends().find(f => (f.email || '').toLowerCase() === email);
  const cloudProfile = await lookupUserProfileOnSupabase(email);
  const resolvedName = customName || (cloudProfile && cloudProfile.name) || (matchedFriend && matchedFriend.name) || email.split('@')[0];
  const resolvedAvatar = (cloudProfile && cloudProfile.avatar) || (matchedFriend && matchedFriend.avatar) || '';

  cls.members.push({
    email,
    name: resolvedName,
    avatar: resolvedAvatar,
    role: assignedRole,
    joined_at: new Date().toISOString().split('T')[0]
  });

  saveClassroomsLocal();
  await syncClassroomToSupabase(cls);
  renderClassMembersList(cls);
  renderHomeDashboard();

  if (el.inputClassMemberEmail) el.inputClassMemberEmail.value = '';
  if (el.inputClassMemberName) el.inputClassMemberName.value = '';
  if (el.selectClassMemberFriend) el.selectClassMemberFriend.value = '';
  if (el.cmAddNotice) {
    el.cmAddNotice.style.display = 'block';
    el.cmAddNotice.style.color = '#059669';
    el.cmAddNotice.textContent = `✓ Đã thêm ${email} vào lớp với vai trò ${getRoleBadgeMeta(assignedRole).label}!`;
  }
}

async function changeClassMemberRole(classId, targetEmail, newRole) {
  const cls = state.classrooms.find(c => c.id === classId);
  if (!cls || getUserRoleInClass(cls) !== 'principal') {
    alert('Chỉ 👑 Giáo viên mới được quyền thay đổi vai trò thành viên.');
    return;
  }
  const member = (cls.members || []).find(m => (m.email || '').toLowerCase() === targetEmail.toLowerCase());
  if (!member || member.role === 'principal') return;

  member.role = newRole === 'teacher' ? 'teacher' : 'student';
  saveClassroomsLocal();
  await syncClassroomToSupabase(cls);
  renderClassMembersList(cls);
  if (el.cmAddNotice) {
    el.cmAddNotice.style.display = 'block';
    el.cmAddNotice.style.color = '#059669';
    el.cmAddNotice.textContent = `✓ Đã cập nhật vai trò của ${member.name} thành ${getRoleBadgeMeta(member.role).label}.`;
  }
}

async function removeClassMember(classId, targetEmail) {
  const cls = state.classrooms.find(c => String(c.id) === String(classId));
  if (!cls) return;
  const myRole = getUserRoleInClass(cls);
  const member = (cls.members || []).find(m => (m.email || '').toLowerCase() === targetEmail.toLowerCase());
  if (!member || member.role === 'principal') return;
  if (myRole !== 'principal' && !(myRole === 'teacher' && member.role === 'student')) return;

  showDangerConfirmModal({
    title: 'Xóa thành viên khỏi lớp?',
    message: `Bạn có chắc chắn muốn xóa "${member.name}" (${member.email}) khỏi lớp "${cls.name}" không?`,
    confirmLabel: 'Xác nhận xóa',
    onConfirm: async () => {
      cls.members = cls.members.filter(m => (m.email || '').toLowerCase() !== targetEmail.toLowerCase());
      saveClassroomsLocal();
      await syncClassroomToSupabase(cls);
      renderClassMembersList(cls);
      renderHomeDashboard();
    }
  });
}

async function joinClassroomByCode() {
  const code = prompt('Nhập mã lớp học muốn tham gia (ví dụ: CLS-4829A):');
  if (!code || !code.trim()) return;
  const cleanCode = code.trim().toUpperCase();

  let targetClass = state.classrooms.find(c => (c.code || '').toUpperCase() === cleanCode);

  // Also check Supabase Cloud for classrooms created by other users!
  if (!targetClass && typeof supabaseClient !== 'undefined' && supabaseClient) {
    try {
      const { data } = await supabaseClient.from('classrooms').select('*').eq('code', cleanCode).limit(1);
      if (data && data.length > 0) {
        targetClass = data[0];
        state.classrooms.unshift(targetClass);
      }
    } catch (err) {
      console.warn('Lỗi tìm lớp học trên Supabase:', err);
    }
  }

  if (!targetClass) {
    alert(`Không tìm thấy lớp học với mã "${cleanCode}". Vui lòng kiểm tra lại mã lớp từ Giáo viên hoặc Trợ giảng.`);
    return;
  }

  const myEmail = state.user ? state.user.email : '';
  if (myEmail) {
    if (!Array.isArray(targetClass.members)) targetClass.members = [];
    const alreadyIn = targetClass.members.some(m => (m.email || '').toLowerCase() === myEmail.toLowerCase());
    if (!alreadyIn) {
      targetClass.members.push({
        email: myEmail,
        name: state.user.name || myEmail.split('@')[0],
        avatar: state.user.picture || '',
        role: 'student',
        joined_at: new Date().toISOString().split('T')[0]
      });
    }
  }

  saveClassroomsLocal();
  await syncClassroomToSupabase(targetClass);
  await selectClassroom(targetClass.id);
  alert(`✓ Đã tham gia lớp học "${targetClass.name}" thành công!`);
}

// Wire Classroom & RBAC Event Listeners
el.classroomSelect?.addEventListener('change', (e) => {
  selectClassroom(e.target.value);
});
el.btnNewClassroom?.addEventListener('click', () => openClassroomModal(null));
el.btnHomeCreateClass?.addEventListener('click', () => openClassroomModal(null));
el.btnHomeJoinClass?.addEventListener('click', () => joinClassroomByCode());
el.btnEditClassroom?.addEventListener('click', () => openClassroomModal(getActiveClassroom()));
el.btnSubmitClassroom?.addEventListener('click', saveClassroom);
el.btnDeleteClassroom?.addEventListener('click', deleteClassroom);
el.btnClassMembers?.addEventListener('click', () => openClassMembersModal(false));
el.btnAddClassMember?.addEventListener('click', addClassMember);

el.btnCopyClassCode?.addEventListener('click', () => {
  const cls = getActiveClassroom();
  if (!cls) return;
  navigator.clipboard.writeText(cls.code).then(() => {
    alert(`✓ Đã sao chép mã lớp: ${cls.code}`);
  }).catch(() => prompt('Sao chép mã lớp:', cls.code));
});

el.selectClassMemberFriend?.addEventListener('change', (e) => {
  const opt = e.target.options[e.target.selectedIndex];
  if (e.target.value && el.inputClassMemberEmail) {
    el.inputClassMemberEmail.value = e.target.value;
    if (el.inputClassMemberName && opt?.dataset?.name) {
      el.inputClassMemberName.value = opt.dataset.name;
    }
  }
});

// Sync Role Preview buttons with 3-Role RBAC
document.getElementById('roleBtnTeacher')?.addEventListener('click', () => {
  state.previewAsStudent = false;
  applyClassroomPermissions();
});
document.getElementById('roleBtnStudent')?.addEventListener('click', () => {
  state.previewAsStudent = true;
  applyClassroomPermissions();
});

// ==========================================================================
// Per-Session JSON Import Engine (Paste from AI Prompt or Upload .json)
// ==========================================================================

const AI_LESSON_JSON_PROMPT = `Hãy soạn nội dung buổi học tiếng Anh tiếp theo (chủ đề: [ĐIỀN CHỦ ĐỀ]) và trả về DUY NHẤT 1 khối JSON chuẩn theo định dạng sau để tôi nhập trực tiếp vào E-Notes:

{
  "vocabularies": [
    {
      "word": "từ tiếng Anh",
      "ipa": "/phiên âm/",
      "pos": "noun / verb / adj / adv",
      "meaning": "nghĩa tiếng Việt ngắn gọn",
      "example_en": "Câu ví dụ tiếng Anh tự nhiên.",
      "example_vi": "Dịch nghĩa tiếng Việt của câu ví dụ.",
      "notes": "Lưu ý / Collocation (nếu có)",
      "word_forms": [
        { "pos": "noun", "word": "...", "meaning": "..." },
        { "pos": "verb", "word": "...", "meaning": "..." },
        { "pos": "adj", "word": "...", "meaning": "..." }
      ]
    }
  ],
  "grammars": [
    {
      "title": "Tên điểm ngữ pháp",
      "structure": "Công thức (xuống dòng bằng \\n, không dùng dấu |)",
      "explanation": "Giải thích cách dùng rõ ràng",
      "examples": "+ Ví dụ 1\\n+ Ví dụ 2",
      "tips": "Mẹo ghi nhớ / lưu ý tránh sai"
    }
  ]
}`;

// Per-Session Export JSON (Exports only the currently open buổi học)
document.getElementById('btnExportSessionJson')?.addEventListener('click', () => {
  if (!state.currentSessionId || !state.currentDetail || !state.currentDetail.session) {
    alert('Vui lòng chọn một buổi học để xuất JSON.');
    return;
  }
  const s = state.currentDetail.session;
  const vocabs = state.currentDetail.vocabularies || [];
  const grammars = state.currentDetail.grammars || [];
  const exercises = typeof getSessionExercises === 'function' ? getSessionExercises(s.id) : [];

  const payload = {
    type: 'enotes_session',
    session: {
      session_number: s.session_number,
      title: s.title,
      date: s.date,
      teacher: s.teacher,
      goals: s.goals,
      notes: s.notes
    },
    vocabularies: vocabs,
    grammars: grammars,
    exercises: exercises,
    exported_at: new Date().toISOString()
  };
  downloadJsonFile(`buoi_${s.session_number}_${slugifyFileName(s.title)}.json`, payload);
});

const AI_VOCAB_JSON_PROMPT = `Hãy soạn danh sách từ vựng tiếng Anh (chủ đề: [ĐIỀN CHỦ ĐỀ]) và trả về DUY NHẤT 1 khối JSON chuẩn theo định dạng sau để tôi nhập trực tiếp vào tab Từ vựng của E-Notes:

{
  "vocabularies": [
    {
      "word": "từ tiếng Anh",
      "ipa": "/phiên âm/",
      "pos": "noun / verb / adj / adv",
      "meaning": "nghĩa tiếng Việt ngắn gọn",
      "example_en": "Câu ví dụ tiếng Anh tự nhiên.",
      "example_vi": "Dịch nghĩa tiếng Việt của câu ví dụ.",
      "notes": "Lưu ý / Collocation (nếu có)",
      "word_forms": [
        { "pos": "noun", "word": "...", "meaning": "..." },
        { "pos": "verb", "word": "...", "meaning": "..." },
        { "pos": "adj", "word": "...", "meaning": "..." }
      ]
    }
  ]
}`;

const AI_GRAMMAR_JSON_PROMPT = `Hãy soạn các điểm ngữ pháp tiếng Anh (chủ đề: [ĐIỀN CHỦ ĐỀ]) và trả về DUY NHẤT 1 khối JSON chuẩn theo định dạng sau để tôi nhập trực tiếp vào tab Ngữ pháp của E-Notes:

{
  "grammars": [
    {
      "title": "Tên điểm ngữ pháp",
      "structure": "Công thức (xuống dòng bằng \\n, không dùng dấu |)",
      "explanation": "Giải thích cách dùng rõ ràng, dễ hiểu",
      "examples": "+ Ví dụ 1\\n+ Ví dụ 2",
      "tips": "Mẹo ghi nhớ / lưu ý tránh sai"
    }
  ]
}`;

let activeSessionJsonMode = 'all'; // 'all' | 'vocab' | 'grammar'

function openSessionJsonImportModal(mode = 'all') {
  if (!state.currentSessionId || !state.currentDetail) {
    alert('Vui lòng chọn một buổi học trước khi nhập JSON.');
    return;
  }
  activeSessionJsonMode = mode;
  const modal = document.getElementById('modalImportSessionJson');
  const titleEl = modal?.querySelector('.modal-title');
  const subEl = document.getElementById('importSessionJsonSubtitle');
  const copyBtn = document.getElementById('btnCopyAiJsonPrompt');
  const ta = document.getElementById('sessionJsonTextarea');
  const notice = document.getElementById('sessionJsonNotice');

  if (mode === 'vocab') {
    if (titleEl) titleEl.textContent = '📥 Nhập JSON Từ vựng';
    if (copyBtn) copyBtn.textContent = '📋 Copy Prompt mẫu Từ vựng cho AI';
    if (ta) ta.placeholder = '{\n  "vocabularies": [\n    {\n      "word": "assess",\n      "ipa": "/əˈsɛs/",\n      "pos": "verb",\n      "meaning": "đánh giá",\n      "example_en": "He assessed the situation.",\n      "example_vi": "Anh ấy đã đánh giá tình hình.",\n      "word_forms": [{ "pos": "noun", "word": "assessment", "meaning": "sự đánh giá" }]\n    }\n  ]\n}';
  } else if (mode === 'grammar') {
    if (titleEl) titleEl.textContent = '📥 Nhập JSON Ngữ pháp';
    if (copyBtn) copyBtn.textContent = '📋 Copy Prompt mẫu Ngữ pháp cho AI';
    if (ta) ta.placeholder = '{\n  "grammars": [\n    {\n      "title": "Câu điều kiện loại 2",\n      "structure": "If + S + V2/ed, S + would + V0",\n      "explanation": "Diễn tả giả định không có thật ở hiện tại.",\n      "examples": "+ If I were you, I would take the job.",\n      "tips": "Dùng were cho mọi ngôi trong văn viết trang trọng."\n    }\n  ]\n}';
  } else {
    if (titleEl) titleEl.textContent = '📥 Nhập JSON vào buổi học này';
    if (copyBtn) copyBtn.textContent = '📋 Copy Prompt mẫu cho AI';
  }

  if (subEl) subEl.textContent = `Buổi học đang mở: ${state.currentDetail.session.title}`;
  if (ta) ta.value = '';
  if (notice) notice.style.display = 'none';
  openModal(modal);
  setTimeout(() => ta?.focus(), 80);
}

document.getElementById('btnImportSessionJson')?.addEventListener('click', () => openSessionJsonImportModal('all'));
document.getElementById('btnImportVocabJson')?.addEventListener('click', () => openSessionJsonImportModal('vocab'));
document.getElementById('btnImportGrammarJson')?.addEventListener('click', () => openSessionJsonImportModal('grammar'));

document.getElementById('btnPickSessionJsonFile')?.addEventListener('click', () => {
  document.getElementById('sessionJsonFileInput')?.click();
});

document.getElementById('sessionJsonFileInput')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const ta = document.getElementById('sessionJsonTextarea');
    if (ta) ta.value = ev.target.result || '';
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('btnCopyAiJsonPrompt')?.addEventListener('click', () => {
  const promptText = activeSessionJsonMode === 'vocab'
    ? AI_VOCAB_JSON_PROMPT
    : (activeSessionJsonMode === 'grammar' ? AI_GRAMMAR_JSON_PROMPT : AI_LESSON_JSON_PROMPT);
  navigator.clipboard.writeText(promptText).then(() => {
    const notice = document.getElementById('sessionJsonNotice');
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#059669';
      notice.textContent = '✓ Đã sao chép Prompt mẫu cho AI! Hãy dán cho AI, thay [ĐIỀN CHỦ ĐỀ] rồi dán kết quả JSON vào ô trên.';
    }
  }).catch(() => {
    prompt('Sao chép Prompt mẫu:', promptText);
  });
});

document.getElementById('btnSubmitSessionJson')?.addEventListener('click', async () => {
  const ta = document.getElementById('sessionJsonTextarea');
  const notice = document.getElementById('sessionJsonNotice');
  if (!state.currentSessionId) return;

  let rawText = (ta ? ta.value : '').trim();
  if (!rawText) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#dc2626';
      notice.textContent = 'Vui lòng dán nội dung JSON hoặc chọn file .json trước.';
    }
    return;
  }

  // Strip markdown code fences if copied directly from AI
  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#dc2626';
      notice.textContent = 'JSON không hợp lệ: ' + err.message;
    }
    return;
  }

  let vocabsToAdd = [];
  let grammarsToAdd = [];
  let exercisesToAdd = [];

  if (Array.isArray(parsed)) {
    parsed.forEach(item => {
      if (item && item.word && item.meaning) vocabsToAdd.push(item);
      else if (item && item.title && Array.isArray(item.questions)) exercisesToAdd.push(item);
      else if (item && item.title && (item.structure || item.explanation)) grammarsToAdd.push(item);
    });
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.vocabularies)) vocabsToAdd = parsed.vocabularies;
    if (Array.isArray(parsed.grammars)) grammarsToAdd = parsed.grammars;
    if (Array.isArray(parsed.exercises)) exercisesToAdd = parsed.exercises;
  }

  if (vocabsToAdd.length === 0 && grammarsToAdd.length === 0 && exercisesToAdd.length === 0) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#dc2626';
      notice.textContent = 'Không tìm thấy mục vocabularies, grammars hoặc exercises hợp lệ trong JSON.';
    }
    return;
  }

  let addedVocab = 0;
  let skippedRepeats = 0;
  let addedGrammar = 0;

  const existingGrammarTitles = new Set(
    (localDb.get('grammars') || [])
      .filter(g => String(g.session_id) === String(state.currentSessionId))
      .map(g => (g.title || '').trim().toLowerCase())
  );

  for (const v of vocabsToAdd) {
    const word = (v.word || '').trim();
    const meaning = (v.meaning || '').trim();
    if (!word || !meaning) continue;
    try {
      await api('/api/vocabularies', {
        method: 'POST',
        body: JSON.stringify({
          session_id: state.currentSessionId,
          word,
          ipa: v.ipa || null,
          pos: v.pos || null,
          meaning,
          example_en: v.example_en || null,
          example_vi: v.example_vi || null,
          status: v.status || 'learning',
          notes: v.notes || null,
          word_forms: Array.isArray(v.word_forms) ? v.word_forms : []
        })
      });
      addedVocab++;
    } catch (e) {
      skippedRepeats++;
    }
  }

  for (const g of grammarsToAdd) {
    const title = (g.title || '').trim();
    const structure = (g.structure || '').trim();
    const explanation = (g.explanation || '').trim();
    if (!title || (!structure && !explanation)) continue;
    const gKey = title.toLowerCase();
    if (existingGrammarTitles.has(gKey)) {
      skippedRepeats++;
      continue;
    }
    existingGrammarTitles.add(gKey);
    try {
      await api('/api/grammars', {
        method: 'POST',
        body: JSON.stringify({
          session_id: state.currentSessionId,
          title,
          structure: formatGrammarText(structure),
          explanation,
          examples: g.examples || '',
          tips: g.tips || null
        })
      });
      addedGrammar++;
    } catch (e) {
      console.warn('Lỗi nhập ngữ pháp JSON:', e);
    }
  }

  let addedExercise = 0;
  if (exercisesToAdd.length > 0) {
    const allEx = localDb.get('exercises') || [];
    const existingExTitles = new Set(
      allEx
        .filter(ex => String(ex.session_id) === String(state.currentSessionId))
        .map(ex => (ex.title || '').trim().toLowerCase())
    );
    const baseExId = Date.now();
    const toSyncEx = [];
    exercisesToAdd.forEach((item, idx) => {
      if (!item.title || !Array.isArray(item.questions) || item.questions.length === 0) return;
      const eKey = item.title.trim().toLowerCase();
      if (existingExTitles.has(eKey)) {
        skippedRepeats++;
        return;
      }
      existingExTitles.add(eKey);
      const rec = {
        id: baseExId + idx,
        session_id: state.currentSessionId,
        title: item.title,
        description: item.description || '',
        grammar_hint: item.grammar_hint || '',
        media_url: item.media_url || '',
        type: item.type || 'mcq',
        scoring_mode: item.scoring_mode === 'first' ? 'first' : 'highest',
        passage: item.passage || '',
        word_bank: Array.isArray(item.word_bank) ? item.word_bank : [],
        questions: item.questions,
        created_by: state.user ? state.user.email : '',
        created_at: new Date().toISOString()
      };
      allEx.unshift(rec);
      toSyncEx.push(rec);
      addedExercise++;
    });
    localDb.set('exercises', allEx);
    if (typeof supabaseClient !== 'undefined' && supabaseClient && toSyncEx.length > 0) {
      try { await supabaseClient.from('exercises').upsert(toSyncEx); } catch (e) {}
    }
  }

  closeModal(document.getElementById('modalImportSessionJson'));
  broadcastRealtimeUpdate('BACKUP_IMPORTED');
  await selectSession(state.currentSessionId);

  if (addedExercise > 0 && addedVocab === 0 && addedGrammar === 0) {
    document.querySelector('.tab-btn[data-tab="exercise"]')?.click();
  } else if (addedGrammar > 0 && addedVocab === 0) {
    document.querySelector('.tab-btn[data-tab="grammar"]')?.click();
  } else if (addedVocab > 0) {
    document.querySelector('.tab-btn[data-tab="vocab"]')?.click();
  }

  const parts = [];
  if (addedVocab > 0) parts.push(`${addedVocab} từ vựng`);
  if (addedGrammar > 0) parts.push(`${addedGrammar} điểm ngữ pháp`);
  if (addedExercise > 0) parts.push(`${addedExercise} bài tập`);
  const skipNote = skippedRepeats > 0 ? ` (đã tự động xóa ${skippedRepeats} mục trùng lặp)` : '';
  alert(`✓ Đã nhập thành công ${parts.length > 0 ? parts.join(', ') : '0 mục mới'} vào buổi học!${skipNote}`);
});

// ==========================================================================
// Interactive Exercise Engine (Inline Choice, Cloze MCQ, Word Bank, MCQ, Fill Blank)
// Auto-Grading, 2 Scoring Modes (Highest / First), Answer Key & Attempt History
// ==========================================================================

const EXERCISE_TYPE_LABELS = {
  inline_choice: 'Chọn từ trong đoạn văn',
  cloze_mcq: 'Đoạn văn đục lỗ (A/B/C/D)',
  word_bank: 'Hộp từ điền câu (Word Bank)',
  mcq: 'Trắc nghiệm (A/B/C/D)',
  fill_blank: 'Điền từ / Tự luận ngắn'
};

const AI_EXERCISE_JSON_PROMPT = `Hãy chuyển đổi đề bài tập tiếng Anh trong ảnh / văn bản dưới đây thành DUY NHẤT 1 mảng JSON chuẩn để tôi nhập trực tiếp vào ứng dụng E-Notes.

QUY TẮC BẮT BUỘC:
1. Chỉ trả về DUY NHẤT 1 khối JSON mảng [...], không viết thêm lời giải thích ngoài JSON.
2. Bỏ qua các bài luyện nói / thảo luận nhóm (Work in pairs, Discuss, Speak...). Chỉ trích xuất các bài tập có đáp án chấm điểm được.
3. Trường "type" PHẢI là 1 trong 5 giá trị sau:
   - "fill_blank": Điền từ / chia động từ / hoàn thành chữ cái (mỗi câu có "prompt", "answer").
   - "word_bank": Chọn từ từ hộp cho sẵn (có mảng "word_bank": [...], mỗi câu có "prompt", "answer"). Nếu đề cho phép bỏ trống bằng dấu "-", HÃY THÊM "-" vào mảng "word_bank".
   - "cloze_mcq": Đoạn văn đục lỗ trắc nghiệm A/B/C/D (có "passage" dùng [1], [2]... đánh dấu vị trí chỗ trống; mỗi câu trong "questions" có "options": [...] và "answer").
   - "inline_choice": Chọn 1 trong 2-3 từ trực tiếp trong đoạn văn (có "passage" dùng [1], [2]...; mỗi câu có "options": [...] và "answer").
   - "mcq": Trắc nghiệm từng câu độc lập (mỗi câu có "prompt", "options": [...], "answer").
4. QUAN TRỌNG VỀ "answer":
   - Với "mcq", "cloze_mcq", "inline_choice": "answer" PHẢI ghi ĐÚNG NGUYÊN VĂN chữ của đáp án trong "options" (VD: "drives"), TUYỆT ĐỐI KHÔNG ghi chữ cái "A", "B", "C", "D".
   - Nếu 1 câu có NHIỀU đáp án đúng (VD: viết tắt/đầy đủ, hoặc nhiều đại từ quan hệ/bỏ trống "-"), nối tất cả đáp án hợp lệ trong cùng 1 chuỗi "answer" bằng dấu gạch đứng "|". Ví dụ: "have been trying|'ve been trying" hoặc "that|which|-".
   - Trường "explanation": giải thích ngắn gọn bằng tiếng Việt vì sao chọn đáp án đó.
   - Trường "grammar_hint" (tùy chọn): gợi ý ngữ pháp tổng quát của bài, không tiết lộ đáp án.
5. Chế độ điểm "scoring_mode": "highest" (lấy điểm cao nhất) hoặc "first" (lấy điểm lần đầu).

MẪU JSON CHUẨN CHO CÁC DẠNG BÀI:
[
  {
    "title": "1A. Present Perfect Continuous",
    "description": "Complete the sentences with the present perfect continuous form of the verbs in brackets.",
    "type": "fill_blank",
    "scoring_mode": "highest",
    "questions": [
      { "num": 1, "prompt": "I ___ (try) some new ideas for recipes.", "answer": "have been trying|'ve been trying", "explanation": "Thì hiện tại hoàn thành tiếp diễn: have/has been + V-ing." }
    ]
  },
  {
    "title": "2A. Relative Clauses (Word Bank)",
    "description": "Complete the phrases with the words in the box. Put - if it's possible to leave the gap blank.",
    "type": "word_bank",
    "scoring_mode": "highest",
    "word_bank": ["that", "to", "when", "where", "which", "who", "whose", "-"],
    "questions": [
      { "num": 1, "prompt": "the last book ___ you read", "answer": "that|which|-", "explanation": "Đại từ quan hệ làm tân ngữ cho vật -> dùng that/which hoặc lược bỏ (-)." }
    ]
  },
  {
    "title": "4A. Taking the pain out of the wait (Cloze MCQ)",
    "description": "Choose the correct options (A-C) to complete the text.",
    "type": "cloze_mcq",
    "scoring_mode": "highest",
    "passage": "Waiting in a queue [1] most people crazy, and that's bad for business. So businesses [2] a lot of effort to solve this.",
    "questions": [
      { "num": 1, "options": ["causes", "gets", "drives"], "answer": "drives", "explanation": "Cụm cố định: drive someone crazy (làm ai phát điên)." },
      { "num": 2, "options": ["make", "do", "have"], "answer": "make", "explanation": "Collocation: make an effort / make a lot of effort (nỗ lực)." }
    ]
  },
  {
    "title": "1B. Narrative Tenses (Inline Choice)",
    "description": "Choose the correct words to complete the text.",
    "grammar_hint": "Dựa vào ngữ cảnh và cấu trúc câu; chú ý thì, từ loại, giới từ và các cụm từ cố định.",
    "type": "inline_choice",
    "scoring_mode": "highest",
    "passage": "My parents gave it to me the year after I [1] to walk.",
    "questions": [
      { "num": 1, "options": ["was learning", "had learnt"], "answer": "had learnt", "explanation": "Hành động xảy ra trước một mốc trong quá khứ -> dùng Quá khứ hoàn thành." }
    ]
  }
]`;

let activeRunnerState = {
  exerciseId: null,
  answers: {},
  openChoiceNum: null,
  startedAt: null,
  reviewAttempt: null,
  shuffledQuestions: null,
  countdownTimer: null,
  remainingSeconds: 0
};

function clearExerciseTimer() {
  if (activeRunnerState.countdownTimer) {
    clearInterval(activeRunnerState.countdownTimer);
    activeRunnerState.countdownTimer = null;
  }
}

function shuffleArrayCopy(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getSessionExercises(sessionId) {
  const all = localDb.get('exercises') || [];
  return all
    .filter(e => String(e.session_id) === String(sessionId))
    .sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
}

function getExerciseAttempts(exerciseId) {
  const all = localDb.get('exercise_attempts') || [];
  return all
    .filter(a => String(a.exercise_id) === String(exerciseId))
    .sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at));
}

function getOfficialAttempt(attempts, scoringMode) {
  if (!attempts || attempts.length === 0) return null;
  if (scoringMode === 'first') {
    return [...attempts].sort((a, b) => (a.attempt_number || 1) - (b.attempt_number || 1))[0];
  }
  // highest
  return [...attempts].sort((a, b) => (b.score - a.score) || (a.duration_seconds - b.duration_seconds))[0];
}

function formatDateTimeVi(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch (e) {
    return isoStr;
  }
}

function formatDurationVi(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}p ${r}s` : `${r}s`;
}

function normalizeAnswerText(val) {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isAnswerCorrect(userAns, correctAns) {
  const u = normalizeAnswerText(userAns);
  if (!u) return false;
  const accepted = String(correctAns || '').split('|').map(normalizeAnswerText).filter(Boolean);
  return accepted.includes(u);
}

function closeExerciseRunner() {
  clearExerciseTimer();
  activeRunnerState = {
    exerciseId: null,
    virtualExercise: null,
    answers: {},
    openChoiceNum: null,
    startedAt: null,
    reviewAttempt: null,
    shuffledQuestions: null,
    countdownTimer: null,
    remainingSeconds: 0
  };
  if (el.exerciseRunnerView) el.exerciseRunnerView.style.display = 'none';
  if (el.exerciseListView) el.exerciseListView.style.display = 'block';
  if (!state.currentSessionId && typeof showEmptyState === 'function') {
    showEmptyState();
  }
}
window.closeExerciseRunner = closeExerciseRunner;

let questionBankConfig = { sourceMode: 'all', limit: 20 };

function extractPassageSentenceForBlank(passage, qNum) {
  const token = `[${qNum}]`;
  const text = String(passage || '').replace(/\s+/g, ' ').trim();
  if (!text) return `Chọn đáp án đúng cho chỗ trống (${qNum})`;
  const idx = text.indexOf(token);
  if (idx === -1) return `Chọn đáp án đúng cho chỗ trống (${qNum})`;

  // Find surrounding sentence boundaries
  let start = 0;
  for (let i = idx - 1; i >= 0; i--) {
    if (text[i] === '.' || text[i] === '!' || text[i] === '?') {
      start = i + 1;
      break;
    }
  }
  let end = text.length;
  for (let i = idx + token.length; i < text.length; i++) {
    if (text[i] === '.' || text[i] === '!' || text[i] === '?') {
      end = i + 1;
      break;
    }
  }
  let snippet = text.slice(start, end).trim();
  if (snippet.length > 220) {
    const s = Math.max(0, idx - 90);
    const e = Math.min(text.length, idx + token.length + 90);
    snippet = (s > 0 ? '...' : '') + text.slice(s, e).trim() + (e < text.length ? '...' : '');
  }
  return snippet.split(token).join('______');
}

function buildQuestionBankData() {
  const allSessions = localDb.get('sessions') || [];
  const scopedSessions = state.currentClassId
    ? allSessions.filter(s => String(s.class_id) === String(state.currentClassId))
    : allSessions;
  const sessionMap = new Map(scopedSessions.map(s => [String(s.id), s.title || s.date || 'Buổi học']));

  // 1. Aggregate questions from exercises in scoped sessions
  const allExercises = localDb.get('exercises') || [];
  const exerciseQuestions = [];

  allExercises.forEach(ex => {
    if (!sessionMap.has(String(ex.session_id))) return;
    const sessionTitle = sessionMap.get(String(ex.session_id));
    const qs = Array.isArray(ex.questions) ? ex.questions : [];
    const wordBank = Array.isArray(ex.word_bank) ? ex.word_bank : [];

    qs.forEach((q, idx) => {
      if (!q || !String(q.answer || '').trim()) return;
      const qNum = q.num || (idx + 1);
      let prompt = String(q.prompt || '').trim();
      if (!prompt && ex.passage) {
        prompt = extractPassageSentenceForBlank(ex.passage, qNum);
      }
      if (!prompt) prompt = `Câu hỏi từ "${ex.title || 'Bài tập'}"`;

      let kind = 'fill_blank';
      let options = [];

      if (Array.isArray(q.options) && q.options.length >= 2) {
        kind = 'mcq';
        options = [...q.options];
      } else if (ex.type === 'word_bank' && wordBank.length >= 2) {
        kind = 'mcq';
        const distractors = shuffleArrayCopy(
          wordBank.filter(w => normalizeAnswerText(w) !== normalizeAnswerText(q.answer))
        ).slice(0, 3);
        options = shuffleArrayCopy([q.answer, ...distractors]);
      }

      exerciseQuestions.push({
        kind,
        prompt,
        options,
        answer: q.answer,
        explanation: q.explanation || '',
        sourceType: 'exercise',
        sourceLabel: `${ex.title || 'Bài tập'} (${sessionTitle})`
      });
    });
  });

  // 2. Aggregate vocabularies from scoped sessions into quiz questions
  const allVocabs = localDb.get('vocabularies') || [];
  const seenWords = new Set();
  const scopedVocabs = [];
  allVocabs.forEach(v => {
    if (!sessionMap.has(String(v.session_id))) return;
    const word = String(v.word || '').trim();
    const meaning = String(v.meaning || '').trim();
    if (!word || !meaning) return;
    const key = word.toLowerCase();
    if (seenWords.has(key)) return;
    seenWords.add(key);
    scopedVocabs.push({ ...v, word, meaning, sessionTitle: sessionMap.get(String(v.session_id)) });
  });

  const vocabQuestions = scopedVocabs.map((v, idx) => {
    const askMeaning = idx % 2 === 0;
    const otherVocabs = scopedVocabs.filter(o => o.word.toLowerCase() !== v.word.toLowerCase());
    let prompt = '';
    let answer = '';
    let distractors = [];

    if (askMeaning) {
      prompt = `Nghĩa của từ "${v.word}"${v.ipa ? ` (${v.ipa})` : ''} là gì?`;
      answer = v.meaning;
      const pool = Array.from(new Set(otherVocabs.map(o => o.meaning).filter(m => normalizeAnswerText(m) !== normalizeAnswerText(answer))));
      distractors = shuffleArrayCopy(pool).slice(0, 3);
    } else {
      prompt = `Từ tiếng Anh nào có nghĩa là "${v.meaning}"?`;
      answer = v.word;
      const pool = Array.from(new Set(otherVocabs.map(o => o.word).filter(w => normalizeAnswerText(w) !== normalizeAnswerText(answer))));
      distractors = shuffleArrayCopy(pool).slice(0, 3);
    }

    const kind = distractors.length >= 1 ? 'mcq' : 'fill_blank';
    const options = kind === 'mcq' ? shuffleArrayCopy([answer, ...distractors]) : [];
    const explParts = [];
    if (v.example_en) explParts.push(`Ví dụ: "${v.example_en}"`);
    if (Array.isArray(v.word_forms) && v.word_forms.length > 0) {
      explParts.push(`Word forms: ${v.word_forms.map(f => `${f.pos}: ${f.word}`).join(' · ')}`);
    }

    return {
      kind,
      prompt,
      options,
      answer,
      explanation: explParts.join(' | '),
      sourceType: 'vocab',
      sourceLabel: `Từ vựng (${v.sessionTitle})`
    };
  });

  return {
    exerciseQuestions,
    vocabQuestions,
    allQuestions: [...exerciseQuestions, ...vocabQuestions]
  };
}

function updateQuestionBankBadge() {
  const badge = document.getElementById('questionBankCount');
  if (!badge) return;
  const bank = buildQuestionBankData();
  badge.textContent = bank.allQuestions.length;
}

function findExerciseById(exId) {
  if (String(exId) === '__question_bank__' && activeRunnerState.virtualExercise) {
    return activeRunnerState.virtualExercise;
  }
  const all = localDb.get('exercises') || [];
  return all.find(e => String(e.id) === String(exId));
}

function openQuestionBankRunner(sourceMode = questionBankConfig.sourceMode, limit = questionBankConfig.limit) {
  const bank = buildQuestionBankData();
  const mode = ['all', 'exercise', 'vocab'].includes(sourceMode) ? sourceMode : 'all';
  const numLimit = Number.isFinite(Number(limit)) ? Number(limit) : 20;
  questionBankConfig = { sourceMode: mode, limit: numLimit };

  let pool = bank.allQuestions;
  if (mode === 'exercise') pool = bank.exerciseQuestions;
  else if (mode === 'vocab') pool = bank.vocabQuestions;

  if (pool.length === 0) {
    alert('Chưa có câu hỏi hoặc từ vựng nào trong các buổi học của lớp hiện tại để tạo ngân hàng đề.');
    return;
  }

  const shuffled = shuffleArrayCopy(pool);
  const picked = (numLimit > 0 ? shuffled.slice(0, numLimit) : shuffled).map((q, idx) => ({
    ...q,
    num: idx + 1
  }));

  const modeTitleMap = {
    all: 'Tất cả (Bài tập + Từ vựng)',
    exercise: 'Chỉ câu hỏi Bài tập',
    vocab: 'Chỉ câu hỏi Từ vựng'
  };

  const virtualEx = {
    id: '__question_bank__',
    session_id: state.currentSessionId || null,
    title: 'Ngân hàng câu hỏi & từ vựng tổng hợp',
    description: `Nguồn: ${modeTitleMap[mode]} · Hiển thị ${picked.length}/${pool.length} câu ngẫu nhiên từ các buổi học.`,
    type: 'mixed_bank',
    scoring_mode: 'highest',
    time_limit_minutes: 0,
    shuffle_questions: false,
    questions: picked,
    bankMeta: {
      totalAll: bank.allQuestions.length,
      exerciseCount: bank.exerciseQuestions.length,
      vocabCount: bank.vocabQuestions.length,
      poolCount: pool.length,
      sourceMode: mode,
      limit: numLimit
    }
  };

  // Ensure sessionView + exercise tab are visible even if opened from homepage or another tab
  document.querySelector('.tab-btn[data-tab="exercise"]')?.click();
  if (el.emptyWelcomeView) el.emptyWelcomeView.style.display = 'none';
  if (el.searchView) el.searchView.style.display = 'none';
  if (el.sessionView) el.sessionView.style.display = 'block';
  if (el.tabContentExercise) el.tabContentExercise.style.display = 'block';
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');

  openExerciseRunner('__question_bank__', null, virtualEx);
}
window.openQuestionBankRunner = openQuestionBankRunner;

function renderExerciseList() {
  if (!state.currentSessionId) return;
  const exercises = getSessionExercises(state.currentSessionId);
  if (el.tabExerciseCount) el.tabExerciseCount.textContent = exercises.length;
  if (el.countExerciseBadge) el.countExerciseBadge.textContent = `${exercises.length} bài`;
  if (!el.exerciseList) return;

  el.exerciseList.innerHTML = '';

  // Auto-aggregated Question Bank + Vocab Bank Card
  const bank = buildQuestionBankData();
  if (bank.allQuestions.length > 0) {
    const bankCard = document.createElement('div');
    bankCard.className = 'exercise-card ex-bank-card';
    bankCard.innerHTML = `
      <div class="ex-card-header">
        <div style="flex: 1; min-width: 220px;">
          <h3 class="ex-card-title">🏛️ Ngân hàng câu hỏi &amp; từ vựng tổng hợp</h3>
          <p class="ex-card-desc">Tự động tổng hợp ngẫu nhiên từ toàn bộ bài tập và từ vựng đã thêm trong các buổi học của lớp.</p>
        </div>
        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="openQuestionBankRunner()">
            ▶ Luyện Ngân hàng đề
          </button>
        </div>
      </div>
      <div class="ex-badges-row">
        <span class="ex-type-badge">Tổng ${bank.allQuestions.length} câu</span>
        <span class="ex-type-badge" style="background: #eef2ff; color: #3730a3;">📝 ${bank.exerciseQuestions.length} câu bài tập</span>
        <span class="ex-type-badge" style="background: #ecfdf5; color: #065f46;">📖 ${bank.vocabQuestions.length} câu từ vựng</span>
      </div>
    `;
    el.exerciseList.appendChild(bankCard);
  }

  if (exercises.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'empty-state';
    emptyDiv.style.padding = '28px 0';
    emptyDiv.innerHTML = `
      <p>Chưa có bài tập riêng trong buổi học này.</p>
      <div class="teacher-only" style="display: flex; gap: 8px; justify-content: center; margin-top: 10px;">
        <button class="btn btn-secondary btn-sm" onclick="openImportExerciseJsonModal()">📥 Nhập JSON bài tập</button>
        <button class="btn btn-primary btn-sm" onclick="openExerciseModal()">+ Tạo bài tập đầu tiên</button>
      </div>
    `;
    el.exerciseList.appendChild(emptyDiv);
    return;
  }

  const myEmail = (state.user && state.user.email ? state.user.email : '').toLowerCase();

  exercises.forEach(ex => {
    const allAttempts = getExerciseAttempts(ex.id);
    const myAttempts = myEmail
      ? allAttempts.filter(a => (a.user_email || '').toLowerCase() === myEmail)
      : allAttempts;
    const official = getOfficialAttempt(myAttempts, ex.scoring_mode);
    const qCount = Array.isArray(ex.questions) ? ex.questions.length : 0;
    const modeLabel = ex.scoring_mode === 'first' ? '1️⃣ Lấy điểm lần đầu' : '🏆 Lấy điểm cao nhất';

    const card = document.createElement('div');
    card.className = 'exercise-card';
    card.innerHTML = `
      <div class="ex-card-header">
        <div style="flex: 1; min-width: 200px;">
          <h3 class="ex-card-title">${escapeHtml(ex.title)}</h3>
          ${ex.description ? `<p class="ex-card-desc">${escapeHtml(ex.description)}</p>` : ''}
        </div>
        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="openExerciseRunner(${ex.id})">
            ${myAttempts.length > 0 ? '🔄 Làm lại bài' : '▶ Bắt đầu làm bài'}
          </button>
          <div class="settings-dropdown-wrap teacher-only">
            <button type="button" class="btn btn-secondary btn-sm" style="padding: 0 8px; min-width: 30px;" title="Tùy chọn bài tập" onclick="toggleCardSettingsMenu('exMenu-${ex.id}', event)">${UI_GEAR_SVG}</button>
            <div class="settings-dropdown-menu" id="exMenu-${ex.id}" style="min-width: 150px;">
              <button type="button" class="settings-dropdown-item" onclick="closeAllDropdownMenus(); openExerciseModal(${ex.id})">Chỉnh sửa</button>
              <div class="settings-dropdown-divider"></div>
              <button type="button" class="settings-dropdown-item is-danger" onclick="closeAllDropdownMenus(); deleteExercise(${ex.id})">Xóa bài tập</button>
            </div>
          </div>
        </div>
      </div>
      <div class="ex-badges-row">
        <span class="ex-type-badge">${escapeHtml(EXERCISE_TYPE_LABELS[ex.type] || ex.type)}</span>
        <span class="ex-type-badge" style="background: #f1f5f9; color: #334155;">${qCount} câu hỏi</span>
        ${ex.media_url ? `<span class="ex-type-badge" style="background: #ecfeff; color: #0e7490;">🎧 Có file nghe</span>` : ''}
        <span class="ex-mode-badge">${modeLabel}</span>
        ${official ? `<span class="ex-score-chip">Điểm của bạn: ${official.score}/${official.total} (${official.percentage}%) · ${myAttempts.length} lần làm</span>` : `<span style="font-size: 11.5px; color: #94a3b8;">Chưa làm bài</span>`}
        ${canManageActiveClass() && allAttempts.length > 0 ? `<span style="font-size: 11.5px; color: #4f46e5; font-weight: 600;">· ${allAttempts.length} lượt nộp của lớp</span>` : ''}
      </div>
    `;
    el.exerciseList.appendChild(card);
  });
}

// ---- EXERCISE DRAFT AUTO-SAVE ENGINE ----
function getExerciseDraftKey(exId) {
  const email = (state.user && state.user.email ? state.user.email : 'guest').toLowerCase();
  return `enotes_ex_draft_${exId}_${email}`;
}

function saveExerciseDraft(exId, answers) {
  if (!exId || String(exId) === '__question_bank__') return;
  try {
    const clean = {};
    let count = 0;
    Object.entries(answers || {}).forEach(([k, v]) => {
      if (String(v || '').trim() !== '') {
        clean[k] = v;
        count++;
      }
    });
    const key = getExerciseDraftKey(exId);
    if (count > 0) {
      localStorage.setItem(key, JSON.stringify({ answers: clean, updatedAt: Date.now() }));
    } else {
      localStorage.removeItem(key);
    }
  } catch (e) {}
}

function loadExerciseDraft(exId) {
  if (!exId || String(exId) === '__question_bank__') return null;
  try {
    const raw = localStorage.getItem(getExerciseDraftKey(exId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.answers && Object.keys(parsed.answers).length > 0) {
      return parsed;
    }
  } catch (e) {}
  return null;
}

function clearExerciseDraft(exId) {
  if (!exId) return;
  try {
    localStorage.removeItem(getExerciseDraftKey(exId));
  } catch (e) {}
}

function discardCurrentExerciseDraft(exId) {
  clearExerciseDraft(exId);
  activeRunnerState.answers = {};
  activeRunnerState.restoredFromDraft = false;
  const ex = findExerciseById(exId);
  if (ex) renderExerciseRunnerView(ex);
}
window.discardCurrentExerciseDraft = discardCurrentExerciseDraft;


window.adjustReadingFont = function(delta) {
  const elText = document.getElementById('exReadingText');
  if (!elText) return;
  const cur = parseFloat(window.getComputedStyle(elText).fontSize) || 17;
  const next = Math.min(24, Math.max(13, cur + delta * 1.5));
  elText.style.fontSize = next + 'px';
  try { localStorage.setItem('enotes_reading_font_px', String(next)); } catch (e) {}
};

function openExerciseRunner(exId, reviewAttemptId = null, virtualExObj = null) {
  clearExerciseTimer();
  const ex = virtualExObj || findExerciseById(exId);
  if (!ex || !el.exerciseRunnerView) return;

  const isTeacher = canManageActiveClass() && !state.previewAsStudent;
  const attempts = virtualExObj ? [] : getExerciseAttempts(ex.id);
  const reviewAttempt = (reviewAttemptId && isTeacher)
    ? attempts.find(a => String(a.id) === String(reviewAttemptId))
    : null;

  // Prepare questions (shuffle options & standalone questions if shuffle_questions is enabled and not reviewing)
  let preparedQuestions = (ex.questions || []).map(q => ({
    ...q,
    options: Array.isArray(q.options) ? [...q.options] : []
  }));
  if (!reviewAttempt && ex.shuffle_questions) {
    preparedQuestions = preparedQuestions.map(q => ({
      ...q,
      options: q.options.length > 1 ? shuffleArrayCopy(q.options) : q.options
    }));
    // Only shuffle question order for standalone types (keep passage-indexed blanks [1], [2] aligned)
    if (ex.type === 'mcq' || ex.type === 'fill_blank' || ex.type === 'word_bank') {
      preparedQuestions = shuffleArrayCopy(preparedQuestions);
    }
  }

  const timeLimitSec = (!reviewAttempt && Number(ex.time_limit_minutes) > 0)
    ? Number(ex.time_limit_minutes) * 60
    : 0;

  const savedDraft = (!reviewAttempt && !virtualExObj) ? loadExerciseDraft(ex.id) : null;

  activeRunnerState = {
    exerciseId: ex.id,
    virtualExercise: virtualExObj || null,
    answers: reviewAttempt
      ? { ...(reviewAttempt.answers || {}) }
      : (savedDraft ? { ...savedDraft.answers } : {}),
    openChoiceNum: null,
    restoredFromDraft: !reviewAttempt && !!savedDraft,
    startedAt: Date.now(),
    reviewAttempt: reviewAttempt || null,
    shuffledQuestions: preparedQuestions,
    countdownTimer: null,
    remainingSeconds: timeLimitSec
  };

  if (el.exerciseListView) el.exerciseListView.style.display = 'none';
  el.exerciseRunnerView.style.display = 'block';
  renderExerciseRunnerView(ex);

  if (timeLimitSec > 0) {
    activeRunnerState.countdownTimer = setInterval(() => {
      activeRunnerState.remainingSeconds--;
      const pill = document.getElementById('examTimerPill');
      if (pill) {
        const m = Math.floor(Math.max(0, activeRunnerState.remainingSeconds) / 60);
        const s = Math.max(0, activeRunnerState.remainingSeconds) % 60;
        pill.textContent = `⏱ ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        if (activeRunnerState.remainingSeconds <= 60) pill.classList.add('is-urgent');
      }
      if (activeRunnerState.remainingSeconds <= 0) {
        clearExerciseTimer();
        alert('⏰ Hết giờ làm bài! Hệ thống tự động nộp bài của bạn.');
        submitExerciseAttempt(ex.id);
      }
    }, 1000);
  }
}
window.openExerciseRunner = openExerciseRunner;

function selectRunnerAnswer(qNum, value) {
  if (activeRunnerState.reviewAttempt) return; // locked in review mode
  activeRunnerState.answers[String(qNum)] = value;
  activeRunnerState.openChoiceNum = null;
  saveExerciseDraft(activeRunnerState.exerciseId, activeRunnerState.answers);
  const ex = findExerciseById(activeRunnerState.exerciseId);
  if (ex) renderExerciseRunnerView(ex);
}
window.selectRunnerAnswer = selectRunnerAnswer;

function toggleRunnerChoice(qNum) {
  if (activeRunnerState.reviewAttempt) return;
  activeRunnerState.openChoiceNum = activeRunnerState.openChoiceNum === qNum ? null : qNum;
  const ex = findExerciseById(activeRunnerState.exerciseId);
  if (ex) renderExerciseRunnerView(ex);
}
window.toggleRunnerChoice = toggleRunnerChoice;

function updateRunnerTextAnswer(qNum, value) {
  if (activeRunnerState.reviewAttempt) return;
  activeRunnerState.answers[String(qNum)] = value;
  saveExerciseDraft(activeRunnerState.exerciseId, activeRunnerState.answers);
  const draftCountEl = document.getElementById('exDraftCountText');
  if (draftCountEl) {
    const answered = Object.values(activeRunnerState.answers).filter(v => String(v || '').trim() !== '').length;
    draftCountEl.textContent = String(answered);
  }
}
window.updateRunnerTextAnswer = updateRunnerTextAnswer;

function renderExerciseRunnerView(ex) {
  if (!el.exerciseRunnerView) return;
  const isReview = !!activeRunnerState.reviewAttempt;
  const review = activeRunnerState.reviewAttempt;
  const questions = Array.isArray(activeRunnerState.shuffledQuestions)
    ? activeRunnerState.shuffledQuestions
    : (Array.isArray(ex.questions) ? ex.questions : []);
  const modeLabel = ex.scoring_mode === 'first' ? '1️⃣ Lấy điểm lần đầu tiên' : '🏆 Lấy điểm lần cao nhất';
  const timerHtml = (!isReview && activeRunnerState.remainingSeconds > 0)
    ? `<span class="exam-timer-pill ${activeRunnerState.remainingSeconds <= 60 ? 'is-urgent' : ''}" id="examTimerPill">⏱ ${String(Math.floor(activeRunnerState.remainingSeconds / 60)).padStart(2, '0')}:${String(activeRunnerState.remainingSeconds % 60).padStart(2, '0')}</span>`
    : '';

  let resultBannerHtml = '';
  if (isReview && review) {
    resultBannerHtml = `
      <div class="ex-result-banner">
        <div>
          <div style="font-size: 12px; font-weight: 700; color: var(--accent-primary); text-transform: uppercase;">
            KẾT QUẢ LẦN LÀM #${review.attempt_number} · ${escapeHtml(review.user_name || review.user_email)}
          </div>
          <div style="font-size: 24px; font-weight: 800; color: var(--text-primary); margin: 2px 0;">
            ${review.score} / ${review.total} điểm <span style="font-size: 16px; color: #10b981;">(${review.percentage}%)</span>
          </div>
          <div style="font-size: 12px; color: var(--text-secondary);">
            Nộp lúc: <strong>${formatDateTimeVi(review.submitted_at)}</strong> &bull; Thời gian làm: <strong>${formatDurationVi(review.duration_seconds)}</strong>
          </div>
          <div style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">
            Hãy xem đáp án &amp; giải thích chi tiết bên dưới rồi bấm <strong>Xác nhận &amp; Quay về</strong> khi xong.
          </div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="openExerciseRunner(${ex.id})">
            Làm lại bài này
          </button>
          <button type="button" class="btn btn-primary btn-sm" onclick="closeExerciseRunner()">
            ✓ Xác nhận &amp; Quay về
          </button>
        </div>
      </div>
    `;
  }

  let bodyHtml = '';
  const grammarHintHtml = renderExerciseGrammarHint(ex);

  // 1. INLINE CHOICE inside passage (Ex 1A & 4A)
  if (ex.type === 'inline_choice' && ex.passage) {
    let renderedPassage = escapeHtml(ex.passage);
    questions.forEach((q, idx) => {
      const qNum = q.num || (idx + 1);
      const userAns = activeRunnerState.answers[String(qNum)] || '';
      const opts = Array.isArray(q.options) ? q.options : [];
      const pillsHtml = opts.map(opt => {
        let cls = 'ex-inline-opt';
        const isSel = normalizeAnswerText(userAns) === normalizeAnswerText(opt);
        if (isReview) {
          if (isAnswerCorrect(opt, q.answer)) cls += ' is-correct';
          else if (isSel) cls += ' is-wrong';
        } else if (isSel) {
          cls += ' selected';
        }
        return `<button type="button" class="${cls}" onclick="selectRunnerAnswer(${qNum}, '${escapeJsString(opt)}')">${escapeHtml(opt)}</button>`;
      }).join('<span style="color:#94a3b8;font-size:11px;">/</span>');

      const token = `[${qNum}]`;
      const groupHtml = `<span class="ex-inline-group"><span class="ex-inline-num">${qNum}</span>${pillsHtml}</span>`;
      renderedPassage = renderedPassage.split(token).join(groupHtml);
    });
    bodyHtml += `<div class="ex-passage-box">${renderedPassage}</div>`;

    if (isReview) {
      bodyHtml += `<div style="margin-top: 12px;">` + questions.map((q, idx) => {
        const qNum = q.num || (idx + 1);
        const userAns = activeRunnerState.answers[String(qNum)] || '(Chưa chọn)';
        const ok = isAnswerCorrect(userAns, q.answer);
        return `
          <div class="ex-q-card ${ok ? 'is-correct' : 'is-wrong'}" style="padding: 10px 14px;">
            <div style="font-size: 13px;">
              <strong>Câu ${qNum}:</strong> Bạn chọn <strong>${escapeHtml(userAns)}</strong>
              ${ok ? ' <span style="color:#15803d;font-weight:700;">✓ Đúng</span>' : ` <span style="color:#b91c1c;font-weight:700;">✕ Sai</span> &rarr; Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
            </div>
            ${q.explanation ? `<div class="ex-q-feedback">💡 ${escapeHtml(q.explanation)}</div>` : ''}
          </div>
        `;
      }).join('') + `</div>`;
    }
  }
  // 2. CLOZE MCQ inside passage (Ex 5A)
  else if (ex.type === 'cloze_mcq') {
    if (ex.passage) {
      let renderedPassage = escapeHtml(ex.passage);
      questions.forEach((q, idx) => {
        const qNum = q.num || (idx + 1);
        const userAns = activeRunnerState.answers[String(qNum)] || '';
        const opts = Array.isArray(q.options) ? q.options : [];
        let bCls = 'ex-cloze-choice';
        let label = userAns || '______';
        if (isReview) {
          const ok = isAnswerCorrect(userAns, q.answer);
          bCls += ok ? ' is-correct' : ' is-wrong';
          label = ok ? `${userAns} ✓` : `${userAns || 'trống'} → ${q.answer}`;
        }
        const menuHtml = !isReview && activeRunnerState.openChoiceNum === qNum
          ? `<span class="ex-cloze-choice-menu">${opts.map((opt, optIdx) => `
              <button type="button" class="ex-cloze-choice-option ${normalizeAnswerText(userAns) === normalizeAnswerText(opt) ? 'selected' : ''}" onclick="selectRunnerAnswer(${qNum}, '${escapeJsString(opt)}')">
                <strong>${['A', 'B', 'C', 'D', 'E', 'F'][optIdx] || (optIdx + 1)}.</strong> ${escapeHtml(opt)}
              </button>
            `).join('')}</span>`
          : '';
        const choiceHtml = `<span class="${bCls}"><button type="button" class="ex-cloze-choice-trigger" ${isReview ? 'disabled' : `onclick="toggleRunnerChoice(${qNum})"`}>${escapeHtml(label)}</button>${menuHtml}</span>`;
        renderedPassage = renderedPassage.split(`[${qNum}]`).join(choiceHtml);
      });
      bodyHtml += `<div class="ex-passage-box cloze-theme">${renderedPassage}</div>`;
    }
    if (isReview) {
      bodyHtml += questions.map((q, idx) => {
        const qNum = q.num || (idx + 1);
        const userAns = activeRunnerState.answers[String(qNum)] || '(Chưa chọn)';
        const ok = isAnswerCorrect(userAns, q.answer);
        return `
          <div class="ex-q-card ${ok ? 'is-correct' : 'is-wrong'}">
            <div class="ex-q-prompt"><strong>Câu ${qNum}:</strong> ${ok ? '✓ Chính xác!' : `✕ Bạn chọn ${escapeHtml(userAns)}. Đáp án đúng: ${escapeHtml(q.answer)}`}</div>
            ${q.explanation ? `<div class="ex-q-feedback">💡 ${escapeHtml(q.explanation)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
  // 3. WORD BANK (Ex 3A)
  else if (ex.type === 'word_bank') {
    const bank = Array.isArray(ex.word_bank) ? ex.word_bank : [];
    if (bank.length > 0) {
      bodyHtml += `
        <div class="ex-word-bank">
          <span style="font-size: 12px; font-weight: 700; color: #475569; align-self: center; margin-right: 4px;">📦 Hộp từ:</span>
          ${bank.map(w => `<span class="ex-wb-chip">${escapeHtml(w)}</span>`).join('')}
        </div>
      `;
    }
    bodyHtml += questions.map((q, idx) => {
      const qNum = q.num || (idx + 1);
      const userAns = activeRunnerState.answers[String(qNum)] || '';
      const ok = isReview ? isAnswerCorrect(userAns, q.answer) : false;
      const cardCls = isReview ? (ok ? 'ex-q-card is-correct' : 'ex-q-card is-wrong') : 'ex-q-card';
      return `
        <div class="${cardCls}">
          <div class="ex-q-prompt"><strong>${qNum}.</strong> ${escapeHtml(q.prompt || '')}</div>
          <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
            <select class="form-select" style="max-width: 240px;" ${isReview ? 'disabled' : ''} onchange="selectRunnerAnswer(${qNum}, this.value)">
              <option value="">-- Chọn từ trong hộp --</option>
              ${bank.map(w => `<option value="${escapeHtml(w)}" ${normalizeAnswerText(userAns) === normalizeAnswerText(w) ? 'selected' : ''}>${escapeHtml(w)}</option>`).join('')}
            </select>
          </div>
          ${isReview ? `
            <div class="ex-q-feedback">
              ${ok ? '<strong style="color:#15803d;">✓ Chính xác!</strong>' : `<strong style="color:#b91c1c;">✕ Chưa đúng.</strong> Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
              ${q.explanation ? `<br>💡 ${escapeHtml(q.explanation)}` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }
  // 4. MIXED QUESTION + VOCABULARY BANK
  else if (ex.type === 'mixed_bank') {
    const meta = ex.bankMeta || {};
    const srcMode = meta.sourceMode || questionBankConfig.sourceMode || 'all';
    const lim = meta.limit !== undefined ? meta.limit : questionBankConfig.limit;
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

    bodyHtml += `
      <div class="ex-bank-filter-bar">
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Nguồn:</span>
          <button type="button" class="btn btn-sm ${srcMode === 'all' ? 'btn-primary' : 'btn-secondary'}" onclick="openQuestionBankRunner('all', ${lim})">Tất cả (${meta.totalAll || questions.length})</button>
          <button type="button" class="btn btn-sm ${srcMode === 'exercise' ? 'btn-primary' : 'btn-secondary'}" onclick="openQuestionBankRunner('exercise', ${lim})">Bài tập (${meta.exerciseCount || 0})</button>
          <button type="button" class="btn btn-sm ${srcMode === 'vocab' ? 'btn-primary' : 'btn-secondary'}" onclick="openQuestionBankRunner('vocab', ${lim})">Từ vựng (${meta.vocabCount || 0})</button>
        </div>
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Số câu:</span>
          ${[10, 20, 30, 0].map(n => `
            <button type="button" class="btn btn-sm ${lim === n ? 'btn-primary' : 'btn-secondary'}" onclick="openQuestionBankRunner('${srcMode}', ${n})">${n === 0 ? 'Tất cả' : n}</button>
          `).join('')}
          <button type="button" class="btn btn-secondary btn-sm" onclick="openQuestionBankRunner('${srcMode}', ${lim})" title="Trộn ngẫu nhiên bộ câu hỏi mới">🎲 Trộn lại</button>
        </div>
      </div>
    `;

    bodyHtml += questions.map((q, idx) => {
      const qNum = q.num || (idx + 1);
      const userAns = activeRunnerState.answers[String(qNum)] || '';
      const ok = isReview ? isAnswerCorrect(userAns, q.answer) : false;
      const cardCls = isReview ? (ok ? 'ex-q-card is-correct' : 'ex-q-card is-wrong') : 'ex-q-card';
      const sourceTagHtml = q.sourceLabel ? `<span class="ex-bank-source-tag">${escapeHtml(q.sourceLabel)}</span>` : '';

      if (q.kind === 'mcq' && Array.isArray(q.options) && q.options.length >= 2) {
        const stackedCls = shouldStackMcqOptions(q.options) ? ' is-stacked' : '';
        return `
          <div class="${cardCls}">
            <div class="ex-q-prompt" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
              <span><strong>Câu ${qNum}:</strong> ${escapeHtml(q.prompt || '')}</span>
              ${sourceTagHtml}
            </div>
            <div class="ex-mcq-options${stackedCls}">
              ${q.options.map((opt, oIdx) => {
                let oCls = 'ex-mcq-opt';
                const isSel = normalizeAnswerText(userAns) === normalizeAnswerText(opt);
                if (isReview) {
                  if (isAnswerCorrect(opt, q.answer)) oCls += ' is-correct';
                  else if (isSel) oCls += ' is-wrong';
                } else if (isSel) {
                  oCls += ' selected';
                }
                return `
                  <button type="button" class="${oCls}" onclick="selectRunnerAnswer(${qNum}, '${escapeJsString(opt)}')">
                    <strong style="color: inherit;">${letters[oIdx] || (oIdx + 1)}.</strong>
                    <span>${escapeHtml(opt)}</span>
                  </button>
                `;
              }).join('')}
            </div>
            ${isReview ? `
              <div class="ex-q-feedback">
                ${ok ? '<strong style="color:#15803d;">✓ Chính xác!</strong>' : `<strong style="color:#b91c1c;">✕ Sai.</strong> Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
                ${q.explanation ? `<br>💡 ${escapeHtml(q.explanation)}` : ''}
              </div>
            ` : ''}
          </div>
        `;
      }

      return `
        <div class="${cardCls}">
          <div class="ex-q-prompt" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
            <span><strong>Câu ${qNum}:</strong> ${escapeHtml(q.prompt || '')}</span>
            ${sourceTagHtml}
          </div>
          <input type="text" class="form-input" placeholder="Nhập câu trả lời của bạn..." value="${escapeHtml(userAns)}" ${isReview ? 'disabled' : ''} oninput="updateRunnerTextAnswer(${qNum}, this.value)">
          ${isReview ? `
            <div class="ex-q-feedback">
              ${ok ? '<strong style="color:#15803d;">✓ Chính xác!</strong>' : `<strong style="color:#b91c1c;">✕ Chưa đúng.</strong> Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
              ${q.explanation ? `<br>💡 ${escapeHtml(q.explanation)}` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }
  // 5. STANDARD MCQ
  else if (ex.type === 'mcq') {
    bodyHtml += renderMcqQuestionsHtml(questions, isReview);
  }
  // 6. FILL IN THE BLANK / SHORT ANSWER
  else {
    bodyHtml += questions.map((q, idx) => {
      const qNum = q.num || (idx + 1);
      const userAns = activeRunnerState.answers[String(qNum)] || '';
      const ok = isReview ? isAnswerCorrect(userAns, q.answer) : false;
      const cardCls = isReview ? (ok ? 'ex-q-card is-correct' : 'ex-q-card is-wrong') : 'ex-q-card';
      return `
        <div class="${cardCls}">
          <div class="ex-q-prompt"><strong>${qNum}.</strong> ${escapeHtml(q.prompt || '')}</div>
          <input type="text" class="form-input" placeholder="Nhập câu trả lời của bạn..." value="${escapeHtml(userAns)}" ${isReview ? 'disabled' : ''} oninput="updateRunnerTextAnswer(${qNum}, this.value)">
          ${isReview ? `
            <div class="ex-q-feedback">
              ${ok ? '<strong style="color:#15803d;">✓ Chính xác!</strong>' : `<strong style="color:#b91c1c;">✕ Chưa đúng.</strong> Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
              ${q.explanation ? `<br>💡 ${escapeHtml(q.explanation)}` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  const isQuestionBank = String(ex.id) === '__question_bank__';
  const safeExIdJs = escapeJsString(String(ex.id));

  // Attempt History Table: ONLY teachers / principals can see the attempt history table! Students must NOT see attempt history.
  const isTeacherOrManager = !isQuestionBank && canManageActiveClass() && !state.previewAsStudent;
  let historyHtml = '';
  if (isTeacherOrManager) {
    const allAttempts = getExerciseAttempts(ex.id);
    const visibleAttempts = allAttempts;

    // Compute official attempt IDs per user
    const officialIds = new Set();
    const byUser = {};
    visibleAttempts.forEach(a => {
      const key = (a.user_email || 'guest').toLowerCase();
      if (!byUser[key]) byUser[key] = [];
      byUser[key].push(a);
    });
    Object.values(byUser).forEach(list => {
      const off = getOfficialAttempt(list, ex.scoring_mode);
      if (off) officialIds.add(off.id);
    });

    historyHtml = `
      <div class="ex-history-box">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
          <h3 style="margin: 0; font-size: 14px; font-weight: 700;">📊 Lịch sử làm bài (${visibleAttempts.length} lượt)</h3>
          <span class="ex-mode-badge">${modeLabel}</span>
        </div>
        ${visibleAttempts.length === 0 ? `<p style="font-size: 12.5px; color: var(--text-muted); margin: 10px 0 0;">Chưa có lượt nộp bài nào.</p>` : `
          <div style="overflow-x: auto;">
            <table class="ex-history-table">
              <thead>
                <tr>
                  <th>Lần</th>
                  <th>Học viên</th>
                  <th>Điểm số</th>
                  <th>Ngày giờ làm bài</th>
                  <th>Thời gian</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${visibleAttempts.map(a => `
                  <tr>
                    <td><strong>#${a.attempt_number}</strong></td>
                    <td>
                      <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-weight: 600;">${escapeHtml(a.user_name || a.user_email)}</span>
                      </div>
                    </td>
                    <td>
                      <strong>${a.score}/${a.total}</strong> (${a.percentage}%)
                      ${officialIds.has(a.id) ? `<span class="ex-score-chip" style="margin-left: 6px; font-size: 10px; white-space: nowrap;">Điểm tính</span>` : ''}
                    </td>
                    <td>${formatDateTimeVi(a.submitted_at)}</td>
                    <td>${formatDurationVi(a.duration_seconds)}</td>
                    <td style="text-align: right;">
                      <button type="button" class="btn btn-secondary btn-sm" style="font-size: 11.5px; height: 28px; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px; padding: 0 10px;" onclick="openExerciseRunner('${safeExIdJs}', '${escapeJsString(a.id)}')">
                        <span>👁</span><span>Xem đáp án</span>
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;
  }

  const answeredCount = Object.values(activeRunnerState.answers || {}).filter(v => String(v || '').trim() !== '').length;
  const draftBannerHtml = (!isReview && !isQuestionBank && (activeRunnerState.restoredFromDraft || answeredCount > 0))
    ? `
      <div class="ex-draft-banner">
        <span class="ex-draft-banner-left">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
          <span>${activeRunnerState.restoredFromDraft ? 'Đã khôi phục bài làm dở tự động' : 'Đã tự động lưu nháp'} (<strong id="exDraftCountText">${answeredCount}</strong>/${questions.length} câu)</span>
        </span>
        <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11.5px;" onclick="discardCurrentExerciseDraft('${safeExIdJs}')">Xóa nháp</button>
      </div>
    `
    : '';

  const mediaPlayerHtml = (!isQuestionBank && ex.media_url) ? renderExerciseMediaPlayer(ex.media_url) : '';

  el.exerciseRunnerView.innerHTML = `
    <div class="ex-runner-header">
      <div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="closeExerciseRunner()">← Quay lại danh sách bài tập</button>
        <h2 style="margin: 10px 0 4px; font-size: 18px; font-weight: 800; color: var(--text-primary);">${escapeHtml(ex.title)}</h2>
        ${ex.description ? (ex.description.length > 180 ? `
          <div class="ex-reading-box" id="exReadingBox">
            <div class="ex-reading-toolbar">
              <span class="ex-reading-label">📖 Đoạn đọc / Reading Passage</span>
              <div class="ex-reading-font-controls">
                <button type="button" class="btn btn-secondary btn-sm" onclick="adjustReadingFont(-1)" title="Giảm cỡ chữ">A-</button>
                <button type="button" class="btn btn-secondary btn-sm" onclick="adjustReadingFont(1)" title="Tăng cỡ chữ">A+</button>
              </div>
            </div>
            <div class="ex-player-desc is-reading-passage" id="exReadingText">${escapeHtml(ex.description)}</div>
          </div>
        ` : `<p class="ex-player-desc">${escapeHtml(ex.description)}</p>`) : ''}
      </div>
      <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
        ${timerHtml}
        ${ex.shuffle_questions ? '<span class="ex-type-badge">🔀 Đã xáo trộn</span>' : ''}
        <span class="ex-mode-badge">${isQuestionBank ? '🏛️ Ngân hàng đề' : modeLabel}</span>
      </div>
    </div>

    ${draftBannerHtml}
    ${resultBannerHtml}
    ${isQuestionBank ? '' : grammarHintHtml}
    ${mediaPlayerHtml}
    ${bodyHtml}

    ${!isReview ? `
      <div style="margin-top: 16px; display: flex; justify-content: flex-end; gap: 10px;">
        <button type="button" class="btn btn-primary" style="height: 40px; padding: 0 24px; font-size: 14px;" onclick="submitExerciseAttempt('${safeExIdJs}')">
          ✓ Nộp bài &amp; Xem đáp án
        </button>
      </div>
    ` : `
      <div style="margin-top: 18px; display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
        ${isQuestionBank ? `
          <button type="button" class="btn btn-secondary" style="height: 40px; padding: 0 18px; font-size: 13.5px;" onclick="openQuestionBankRunner()">
            🎲 Làm lượt mới
          </button>
        ` : `
          <button type="button" class="btn btn-secondary" style="height: 40px; padding: 0 18px; font-size: 13.5px;" onclick="openExerciseRunner('${safeExIdJs}')">
            Làm lại bài này
          </button>
        `}
        <button type="button" class="btn btn-primary" style="height: 40px; padding: 0 24px; font-size: 14px;" onclick="closeExerciseRunner()">
          ✓ Đã xem xong · Quay về danh sách bài tập
        </button>
      </div>
    `}

    ${historyHtml}
  `;
  const savedReadPx = (() => { try { return parseFloat(localStorage.getItem('enotes_reading_font_px') || '0'); } catch (e) { return 0; } })();
  if (savedReadPx >= 13) {
    const rt = document.getElementById('exReadingText');
    if (rt) rt.style.fontSize = savedReadPx + 'px';
  }
  if (typeof applySavedHighlightsForSession === 'function') {
    applySavedHighlightsForSession();
  }
}

function inferTopicGrammarHints(ex) {
  const hay = `${ex.title || ''} ${ex.description || ''} ${Array.isArray(ex.word_bank) ? ex.word_bank.join(' ') : ''}`.toLowerCase();

  if (hay.includes('present perfect continuous')) {
    return [
      'Cấu trúc: S + have / has + been + V-ing (I/We/You/They + have; He/She/It + has).',
      'Dùng cho hành động bắt đầu trong quá khứ và kéo dài liên tục đến hiện tại (hoặc vừa kết thúc, còn dấu hiệu ở hiện tại).',
      'Lưu ý chính tả khi thêm -ing (VD: bỏ -e câm nếu có); hỗ trợ cả dạng đầy đủ (have/has been ...) lẫn viết tắt (\'ve/\'s been ...).'
    ];
  }
  if (hay.includes('relative clause') || (hay.includes('whose') && hay.includes('which'))) {
    return [
      'Chọn đại từ quan hệ theo danh từ đứng trước: Người (who/that) · Vật (which/that) · Sở hữu + N (whose) · Nơi chốn (where) · Thời gian (when).',
      'Sau số thứ tự (the first/last...) hoặc danh từ chỉ mục đích (places...): dùng to + V nguyên mẫu.',
      'Dùng dấu "-" (lược bỏ) được khi đại từ quan hệ làm TÂN NGỮ (theo sau là S + V); KHÔNG bỏ được khi làm CHỦ NGỮ (theo sau là V).'
    ];
  }
  if (hay.includes('vowel') || hay.includes('add vowels')) {
    return [
      'Điền các nguyên âm (a, e, i, o, u) vào các vị trí "_" để hoàn thiện collocation / cụm từ vựng.',
      'Có thể nhập riêng từ còn thiếu (VD: achieve) hoặc gõ cả cụm hoàn chỉnh (VD: achieve goals).'
    ];
  }
  if (hay.includes('apart') && hay.includes('except')) {
    return [
      'Cụm cố định diễn tả sự loại trừ ("ngoại trừ..."): apart from ... và except for ...',
      '"even" (thậm chí cả) dùng để nhấn mạnh chi tiết bất ngờ đứng ngay sau nó; chú ý có 1 từ gây nhiễu không dùng.'
    ];
  }
  if (hay.includes('narrative tense') || hay.includes('had learnt')) {
    return [
      'Quá khứ đơn (V2/-ed): sự việc hoàn tất, chuỗi hành động kể nối tiếp nhau hoặc hành động bất ngờ xen vào.',
      'Quá khứ tiếp diễn (was/were + V-ing): hành động đang diễn ra tại một thời điểm / bối cảnh, bị hành động khác xen vào.',
      'Quá khứ hoàn thành (had + V3/-ed): hành động xảy ra TRƯỚC một mốc hoặc hành động khác trong quá khứ (lưu ý state verbs như want, be able to không chia tiếp diễn).'
    ];
  }
  if (hay.includes('material') || hay.includes('personal object')) {
    return [
      'Chú ý chất liệu đi với đồ vật (cotton, silver, leather, glass...) và tính từ mô tả trạng thái (worn, heavy, fragile...).',
      'Phân biệt belong to + người (thuộc về ai) và own (sở hữu thứ gì).'
    ];
  }
  if (hay.includes('conditional') || hay.includes('unless') || hay.includes('even if') || hay.includes('in case')) {
    return [
      'unless = if ... not (trừ phi / nếu không); mệnh đề sau "unless" chia ở dạng khẳng định.',
      'even if = ngay cả khi / dù cho (nhấn mạnh kết quả ở mệnh đề chính không đổi).',
      'in case + S + V = phòng khi...; còn in case of + Danh từ / V-ing = trong trường hợp...',
      'if = nếu (điều kiện thông thường loại 1 hoặc giả định loại 2: If + S + V2/could, S + would/could + V).'
    ];
  }
  if (hay.includes('work phrases') || hay.includes('3b') || hay.includes('get a lot done') || hay.includes('fall behind schedule')) {
    return [
      'Sau modal verb (should, will / \'ll): dùng V nguyên mẫu (get it out of the way, meet the deadline).',
      'Sau enjoy: dùng V-ing (dealing with a challenge); sau trying to: dùng V nguyên mẫu (avoid distractions).',
      'Sau have / we\'ve (Hiện tại hoàn thành): dùng V3/ed (fallen behind schedule); hỏi ngày đã qua (How was your day?): dùng quá khứ đơn (got a lot done).'
    ];
  }
  if (hay.includes('not what it seemed') || hay.includes('personal experience') || hay.includes('5a') || hay.includes('5b') || hay.includes('feelings')) {
    return [
      'Chú ý dấu câu & vị trí chỗ trống: sau dấu phẩy giữa câu dùng cụm phân từ (feeling quite relaxed,); đứng giữa hai câu độc lập dùng một câu hoàn chỉnh (We all felt relieved.).',
      'Trạng từ chỉ cách thức (nervously, angrily) thường đứng sau động từ để bổ nghĩa cho hành động (moved away nervously, walked angrily).'
    ];
  }
  if (hay.includes('necessity') || hay.includes('obligation') || hay.includes('supposed to') || hay.includes('allowed to')) {
    return [
      'need to V (chủ động) vs need to be V3/ed / need + V-ing (bị động với chủ ngữ là vật).',
      'have/has got to + V (hiện tại), quá khứ/tương lai đổi sang had to / will have to.',
      'be supposed to + V (được cho là phải làm) và be allowed to + V (được phép làm) nhớ chia đúng động từ to be.'
    ];
  }
  if (hay.includes('cloze') || ex.type === 'cloze_mcq') {
    return [
      'Đọc cả câu chứa chỗ trống [1], [2]... để xác định từ loại cần điền (danh từ, động từ, trạng từ hay V-ing/to-V).',
      'Kiểm tra cụm từ cố định (collocation) và mạch ý nghĩa giữa các câu liền kề.'
    ];
  }
  return [];
}

function renderExerciseGrammarHint(ex) {
  const cleanHintText = s => String(s || '').replace(/```[\s\S]*?$/g, '').replace(/\[cite:[^\]]*\]/gi, '').trim();
  const splitHintLines = s => cleanHintText(s)
    .split(/\n+|\s+—\s+|\s+-\s+(?=[A-Za-zÀ-ỹ"'])/)
    .map(item => item.trim())
    .filter(Boolean);

  const explicitHint = cleanHintText(ex.grammar_hint || ex.grammar_tip || '');
  let hints = explicitHint ? splitHintLines(explicitHint) : [];
  if (!hints.length) {
    hints = inferTopicGrammarHints(ex);
  }
  if (!hints.length) {
    const grammars = state.currentDetail && Array.isArray(state.currentDetail.grammars)
      ? state.currentDetail.grammars
      : [];
    hints = grammars.slice(0, 2).map(grammar => {
      const structure = splitHintLines(grammar.structure || '')[0] || '';
      return `${grammar.title || 'Ngữ pháp'}${structure ? `: ${structure}` : ''}`;
    }).filter(Boolean);
  }
  if (!hints.length) {
    const typeHints = {
      inline_choice: 'Dựa vào ngữ cảnh để chọn cấu trúc phù hợp; chú ý thì, từ loại và cách kết hợp từ.',
      cloze_mcq: 'Xét cấu trúc câu, từ loại cần điền, dấu hiệu thời gian và các cụm từ/collocation.',
      mcq: 'Đọc cả câu để xác định cấu trúc, từ loại và dấu hiệu ngữ pháp trước khi chọn.',
      word_bank: 'Xét từ đứng trước/sau chỗ trống, chức năng ngữ pháp và ý nghĩa của cả câu.',
      fill_blank: 'Xác định chủ ngữ, dấu hiệu thời gian và dạng động từ; kiểm tra chính tả trước khi nộp.'
    };
    hints = [typeHints[ex.type] || 'Đọc ngữ cảnh, xác định cấu trúc câu và kiểm tra từ loại trước khi trả lời.'];
  }
  hints = hints.slice(0, 4);
  return `<aside class="ex-grammar-hint"><strong><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -2px; margin-right: 5px;"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>Gợi ý ngữ pháp</strong><ul>${hints.map(hint => `<li>${escapeHtml(hint)}</li>`).join('')}</ul></aside>`;
}

function shouldStackMcqOptions(opts) {
  if (!Array.isArray(opts) || opts.length === 0) return false;
  return opts.some(o => String(o || '').trim().length > 26);
}

function renderMcqQuestionsHtml(questions, isReview) {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  return questions.map((q, idx) => {
    const qNum = q.num || (idx + 1);
    const userAns = activeRunnerState.answers[String(qNum)] || '';
    const opts = Array.isArray(q.options) ? q.options : [];
    const ok = isReview ? isAnswerCorrect(userAns, q.answer) : false;
    const cardCls = isReview ? (ok ? 'ex-q-card is-correct' : 'ex-q-card is-wrong') : 'ex-q-card';
    const stackedCls = shouldStackMcqOptions(opts) ? ' is-stacked' : '';

    return `
      <div class="${cardCls}">
        <div class="ex-q-prompt"><strong>Câu ${qNum}:</strong> ${escapeHtml(q.prompt || `Chọn đáp án đúng cho chỗ trống (${qNum})`)}</div>
        <div class="ex-mcq-options${stackedCls}">
          ${opts.map((opt, oIdx) => {
            let oCls = 'ex-mcq-opt';
            const isSel = normalizeAnswerText(userAns) === normalizeAnswerText(opt);
            if (isReview) {
              if (isAnswerCorrect(opt, q.answer)) oCls += ' is-correct';
              else if (isSel) oCls += ' is-wrong';
            } else if (isSel) {
              oCls += ' selected';
            }
            return `
              <button type="button" class="${oCls}" onclick="selectRunnerAnswer(${qNum}, '${escapeJsString(opt)}')">
                <strong style="color: inherit;">${letters[oIdx] || (oIdx + 1)}.</strong>
                <span>${escapeHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>
        ${isReview ? `
          <div class="ex-q-feedback">
            ${ok ? '<strong style="color:#15803d;">✓ Chính xác!</strong>' : `<strong style="color:#b91c1c;">✕ Sai.</strong> Đáp án đúng: <strong style="color:#15803d;">${escapeHtml(q.answer)}</strong>`}
            ${q.explanation ? `<br>💡 ${escapeHtml(q.explanation)}` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

async function submitExerciseAttempt(exId) {
  clearExerciseTimer();
  const ex = findExerciseById(exId);
  if (!ex) return;

  const isQuestionBank = String(ex.id) === '__question_bank__';
  const questions = (Array.isArray(activeRunnerState.shuffledQuestions) && activeRunnerState.shuffledQuestions.length > 0)
    ? activeRunnerState.shuffledQuestions
    : (Array.isArray(ex.questions) ? ex.questions : []);
  if (questions.length === 0) return;

  let score = 0;
  questions.forEach((q, idx) => {
    const qNum = q.num || (idx + 1);
    const userAns = activeRunnerState.answers[String(qNum)] || '';
    if (isAnswerCorrect(userAns, q.answer)) score++;
  });

  const total = questions.length;
  const percentage = Math.round((score / total) * 100);
  const durationSeconds = activeRunnerState.startedAt
    ? Math.max(1, Math.round((Date.now() - activeRunnerState.startedAt) / 1000))
    : 0;

  const myEmail = state.user ? state.user.email : 'guest@enotes.app';
  const myName = state.user ? state.user.name : 'Học viên';
  const myAvatar = state.user ? (state.user.picture || '') : '';

  if (typeof recordStudyActivity === 'function') recordStudyActivity();

  let attempt;
  if (isQuestionBank) {
    attempt = {
      id: `att_qbank_${Date.now()}`,
      exercise_id: ex.id,
      session_id: ex.session_id,
      user_email: myEmail,
      user_name: myName,
      user_avatar: myAvatar,
      score,
      total,
      percentage,
      attempt_number: 1,
      duration_seconds: durationSeconds,
      answers: { ...activeRunnerState.answers },
      submitted_at: new Date().toISOString()
    };
  } else {
    const allAttempts = localDb.get('exercise_attempts') || [];
    clearExerciseDraft(ex.id);
    const prevCount = allAttempts.filter(
      a => String(a.exercise_id) === String(ex.id) && (a.user_email || '').toLowerCase() === myEmail.toLowerCase()
    ).length;

    attempt = {
      id: `att_${ex.id}_${Date.now()}`,
      exercise_id: ex.id,
      session_id: ex.session_id,
      user_email: myEmail,
      user_name: myName,
      user_avatar: myAvatar,
      score,
      total,
      percentage,
      attempt_number: prevCount + 1,
      duration_seconds: durationSeconds,
      answers: { ...activeRunnerState.answers },
      submitted_at: new Date().toISOString()
    };

    allAttempts.unshift(attempt);
    localDb.set('exercise_attempts', allAttempts);

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
      try {
        await supabaseClient.from('exercise_attempts').insert(attempt);
      } catch (err) {
        console.warn('Lỗi lưu lịch sử bài làm lên Supabase:', err);
      }
    }
  }

  activeRunnerState.reviewAttempt = attempt;
  renderExerciseRunnerView(ex);
  if (!isQuestionBank) renderExerciseList();
  el.exerciseRunnerView?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.submitExerciseAttempt = submitExerciseAttempt;

// Manual Exercise Builder Modal
function updateExModalTypeFields() {
  const type = document.getElementById('exFormType')?.value || 'mcq';
  const passageGroup = document.getElementById('exPassageGroup');
  const wordBankGroup = document.getElementById('exWordBankGroup');
  if (passageGroup) passageGroup.style.display = (type === 'inline_choice' || type === 'cloze_mcq') ? 'block' : 'none';
  if (wordBankGroup) wordBankGroup.style.display = (type === 'word_bank') ? 'block' : 'none';
}

function appendExQuestionBuilderRow(q = {}) {
  const container = document.getElementById('exQuestionsBuilder');
  if (!container) return;
  const idx = container.querySelectorAll('.ex-q-builder-row').length + 1;
  const row = document.createElement('div');
  row.className = 'ex-q-builder-row';
  const optsStr = Array.isArray(q.options) ? q.options.join(' | ') : (q.options || '');
  row.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <strong style="font-size: 12px; color: #4338ca;">Câu #${q.num || idx}</strong>
      <button type="button" class="wf-editor-del" style="height: 24px; width: 24px;" title="Xóa câu">&times;</button>
    </div>
    <input type="text" class="form-input ex-qb-prompt" placeholder="Nội dung câu hỏi (bỏ trống nếu dùng [1] trong đoạn văn)..." value="${escapeHtml(q.prompt || '')}" style="height: 32px; font-size: 12px;">
    <input type="text" class="form-input ex-qb-options" placeholder="Các đáp án cách nhau bởi dấu | (VD: was learning | had learnt)" value="${escapeHtml(optsStr)}" style="height: 32px; font-size: 12px;">
    <div style="display: flex; gap: 6px;">
      <input type="text" class="form-input ex-qb-answer" placeholder="Đáp án đúng *" value="${escapeHtml(q.answer || '')}" style="flex: 1; height: 32px; font-size: 12px;">
      <input type="text" class="form-input ex-qb-exp" placeholder="Giải thích (tùy chọn)" value="${escapeHtml(q.explanation || '')}" style="flex: 1.4; height: 32px; font-size: 12px;">
    </div>
  `;
  row.querySelector('.wf-editor-del').onclick = () => {
    row.remove();
    updateExQCountLabel();
  };
  container.appendChild(row);
  updateExQCountLabel();
}

function updateExQCountLabel() {
  const c = document.getElementById('exFormQCount');
  const rows = document.querySelectorAll('#exQuestionsBuilder .ex-q-builder-row');
  if (c) c.textContent = rows.length;
}

function openExerciseModal(editId = null) {
  if (!canManageActiveClass()) {
    alert('Chỉ Giáo viên hoặc Trợ giảng mới có quyền tạo/sửa bài tập.');
    return;
  }
  const container = document.getElementById('exQuestionsBuilder');
  if (container) container.innerHTML = '';

  if (editId) {
    const ex = (localDb.get('exercises') || []).find(e => String(e.id) === String(editId));
    if (!ex) return;
    document.getElementById('modalExerciseTitle').textContent = '⚙ Chỉnh sửa bài tập';
    document.getElementById('exFormId').value = ex.id;
    document.getElementById('exFormTitle').value = ex.title || '';
    document.getElementById('exFormType').value = ex.type || 'mcq';
    document.getElementById('exFormScoringMode').value = ex.scoring_mode || 'highest';
    document.getElementById('exFormTimeLimit').value = ex.time_limit_minutes || 0;
    document.getElementById('exFormShuffle').checked = !!ex.shuffle_questions;
    document.getElementById('exFormDesc').value = ex.description || '';
    document.getElementById('exFormGrammarHint').value = ex.grammar_hint || '';
    if (document.getElementById('exFormMediaUrl')) document.getElementById('exFormMediaUrl').value = ex.media_url || '';
    document.getElementById('exFormPassage').value = ex.passage || '';
    document.getElementById('exFormWordBank').value = Array.isArray(ex.word_bank) ? ex.word_bank.join(', ') : '';
    (ex.questions || []).forEach(q => appendExQuestionBuilderRow(q));
  } else {
    document.getElementById('modalExerciseTitle').textContent = '📝 Tạo bài tập mới';
    document.getElementById('exFormId').value = '';
    document.getElementById('exFormTitle').value = '';
    document.getElementById('exFormType').value = 'inline_choice';
    document.getElementById('exFormScoringMode').value = 'highest';
    document.getElementById('exFormTimeLimit').value = 0;
    document.getElementById('exFormShuffle').checked = false;
    document.getElementById('exFormDesc').value = '';
    document.getElementById('exFormGrammarHint').value = '';
    if (document.getElementById('exFormMediaUrl')) document.getElementById('exFormMediaUrl').value = '';
    document.getElementById('exFormPassage').value = '';
    document.getElementById('exFormWordBank').value = '';
    appendExQuestionBuilderRow({ num: 1 });
  }
  const uploadStatusEl = document.getElementById('exMediaUploadStatus');
  if (uploadStatusEl) uploadStatusEl.style.display = 'none';
  updateExerciseMediaPreview();
  updateExModalTypeFields();
  openModal(document.getElementById('modalExercise'));
}
window.openExerciseModal = openExerciseModal;

async function saveExerciseFromModal() {
  if (!state.currentSessionId) return;
  const editId = document.getElementById('exFormId').value;
  const title = document.getElementById('exFormTitle').value.trim();
  const type = document.getElementById('exFormType').value;
  const scoring_mode = document.getElementById('exFormScoringMode').value;
  const time_limit_minutes = Math.max(0, parseInt(document.getElementById('exFormTimeLimit')?.value || '0', 10) || 0);
  const shuffle_questions = !!document.getElementById('exFormShuffle')?.checked;
  const description = document.getElementById('exFormDesc').value.trim();
  const grammar_hint = document.getElementById('exFormGrammarHint').value.trim();
  const media_url = (document.getElementById('exFormMediaUrl')?.value || '').trim();
  const passage = document.getElementById('exFormPassage').value.trim();
  const wordBankRaw = document.getElementById('exFormWordBank').value.trim();
  const word_bank = wordBankRaw ? wordBankRaw.split(',').map(s => s.trim()).filter(Boolean) : [];

  if (!title) {
    alert('Vui lòng nhập tiêu đề bài tập.');
    return;
  }

  const rows = document.querySelectorAll('#exQuestionsBuilder .ex-q-builder-row');
  const questions = [];
  rows.forEach((row, idx) => {
    const prompt = (row.querySelector('.ex-qb-prompt')?.value || '').trim();
    const optsRaw = (row.querySelector('.ex-qb-options')?.value || '').trim();
    const options = optsRaw ? optsRaw.split('|').map(s => s.trim()).filter(Boolean) : [];
    const answer = (row.querySelector('.ex-qb-answer')?.value || '').trim();
    const explanation = (row.querySelector('.ex-qb-exp')?.value || '').trim();
    if (answer) {
      questions.push({ num: idx + 1, prompt, options, answer, explanation });
    }
  });

  if (questions.length === 0) {
    alert('Vui lòng thêm ít nhất 1 câu hỏi có đáp án đúng.');
    return;
  }

  const all = localDb.get('exercises') || [];
  let record;
  if (editId) {
    const idx = all.findIndex(e => String(e.id) === String(editId));
    if (idx === -1) return;
    record = { ...all[idx], title, description, grammar_hint, media_url, type, scoring_mode, time_limit_minutes, shuffle_questions, passage, word_bank, questions };
    all[idx] = record;
  } else {
    record = {
      id: Date.now(),
      session_id: state.currentSessionId,
      title,
      description,
      grammar_hint,
      media_url,
      type,
      scoring_mode,
      time_limit_minutes,
      shuffle_questions,
      passage,
      word_bank,
      questions,
      created_by: state.user ? state.user.email : '',
      created_at: new Date().toISOString()
    };
    all.unshift(record);
  }

  localDb.set('exercises', all);
  if (typeof supabaseClient !== 'undefined' && supabaseClient) {
    try {
      await supabaseClient.from('exercises').upsert(record);
    } catch (err) {
      console.warn('Lỗi lưu bài tập lên Supabase:', err);
    }
  }

  closeModal(document.getElementById('modalExercise'));
  renderExerciseList();
}

function extractListeningStoragePath(mediaUrl) {
  const marker = '/storage/v1/object/public/listening-media/';
  const str = String(mediaUrl || '');
  const idx = str.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(str.slice(idx + marker.length).split('?')[0]);
}

function deleteExercise(exId) {
  if (!canManageActiveClass()) return;
  const target = (localDb.get('exercises') || []).find(e => String(e.id) === String(exId));
  const titleLabel = target && target.title ? `"${target.title}"` : 'bài tập này';

  showDangerConfirmModal({
    title: 'Xóa bài tập',
    message: `Bạn có chắc muốn xóa ${titleLabel} cùng toàn bộ lịch sử làm bài? Hành động này không thể hoàn tác.`,
    confirmLabel: '🗑️ Xóa bài tập',
    onConfirm: async () => {
      localDb.set('exercises', (localDb.get('exercises') || []).filter(e => String(e.id) !== String(exId)));
      localDb.set('exercise_attempts', (localDb.get('exercise_attempts') || []).filter(a => String(a.exercise_id) !== String(exId)));
      if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
          await supabaseClient.from('exercises').delete().eq('id', exId);
        } catch (err) {
          console.warn('Lỗi xóa bài tập trên Supabase:', err);
        }
        const storagePath = target && target.media_url ? extractListeningStoragePath(target.media_url) : null;
        if (storagePath) {
          try {
            await supabaseClient.storage.from('listening-media').remove([storagePath]);
          } catch (stErr) {
            console.warn('Lỗi xóa file nghe trên Storage:', stErr);
          }
        }
      }
      closeExerciseRunner();
      renderExerciseList();
    }
  });
}
window.deleteExercise = deleteExercise;

// ---- LISTENING MEDIA: PLAYER + MP4->M4A CONVERTER + SUPABASE STORAGE UPLOAD ----
function isVideoMediaUrl(url) {
  const clean = String(url || '').split('?')[0].toLowerCase();
  return clean.endsWith('.mp4') || clean.endsWith('.webm');
}

function renderExerciseMediaPlayer(mediaUrl) {
  const safeUrl = escapeHtml(mediaUrl);
  const mediaTag = isVideoMediaUrl(mediaUrl)
    ? `<video id="exActiveMediaEl" controls playsinline preload="metadata" src="${safeUrl}"></video>`
    : `<audio id="exActiveMediaEl" controls preload="metadata" src="${safeUrl}"></audio>`;

  return `
    <div class="ex-media-player-box">
      <div class="ex-media-player-head">
        <span class="ex-media-player-title">🎧 File nghe bài tập</span>
        <div class="ex-media-speed-controls">
          <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11px; padding: 0 8px;" onclick="seekExerciseMedia(-5)">&#8634; 5s</button>
          <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11px; padding: 0 8px;" onclick="seekExerciseMedia(5)">5s &#8635;</button>
          <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11px; padding: 0 8px;" onclick="setExerciseMediaSpeed(0.75)">0.75x</button>
          <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11px; padding: 0 8px;" onclick="setExerciseMediaSpeed(1)">1x</button>
          <button type="button" class="btn btn-secondary btn-sm" style="height: 26px; font-size: 11px; padding: 0 8px;" onclick="setExerciseMediaSpeed(1.25)">1.25x</button>
        </div>
      </div>
      ${mediaTag}
    </div>
  `;
}

function setExerciseMediaSpeed(rate) {
  const mediaEl = document.getElementById('exActiveMediaEl');
  if (mediaEl) mediaEl.playbackRate = Number(rate) || 1;
}
window.setExerciseMediaSpeed = setExerciseMediaSpeed;

function seekExerciseMedia(deltaSec) {
  const mediaEl = document.getElementById('exActiveMediaEl');
  if (!mediaEl) return;
  const dur = Number.isFinite(mediaEl.duration) ? mediaEl.duration : Infinity;
  mediaEl.currentTime = Math.max(0, Math.min(dur, (mediaEl.currentTime || 0) + Number(deltaSec || 0)));
}
window.seekExerciseMedia = seekExerciseMedia;

function updateExerciseMediaPreview() {
  const input = document.getElementById('exFormMediaUrl');
  const wrap = document.getElementById('exMediaPreviewWrap');
  const clearBtn = document.getElementById('btnClearExMedia');
  if (!input || !wrap) return;
  const url = input.value.trim();
  if (!url) {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }
  if (clearBtn) clearBtn.style.display = 'inline-flex';
  wrap.style.display = 'block';
  const safeUrl = escapeHtml(url);
  wrap.innerHTML = isVideoMediaUrl(url)
    ? `<video controls playsinline preload="metadata" src="${safeUrl}" style="width: 100%; max-height: 180px; border-radius: 8px; background: #000;"></video>`
    : `<audio controls preload="metadata" src="${safeUrl}" style="width: 100%;"></audio>`;
}

function clearExerciseMediaInput() {
  const input = document.getElementById('exFormMediaUrl');
  const statusEl = document.getElementById('exMediaUploadStatus');
  if (input) input.value = '';
  if (statusEl) statusEl.style.display = 'none';
  updateExerciseMediaPreview();
}
window.clearExerciseMediaInput = clearExerciseMediaInput;

async function ensureMp4MuxerLoaded() {
  if (window.Mp4Muxer) return window.Mp4Muxer;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.min.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Không tải được thư viện chuyển đổi M4A.'));
    document.head.appendChild(script);
  });
  return window.Mp4Muxer;
}

async function convertMp4ToM4aFile(file, setStatus) {
  if (typeof AudioEncoder === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ WebCodecs AudioEncoder.');
  }
  setStatus('⏳ Đang tách & giải mã âm thanh từ file .mp4...', 'var(--text-secondary)');
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('Trình duyệt không hỗ trợ AudioContext.');

  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioCtx();
  let audioBuffer;
  try {
    audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
  } finally {
    try { await audioCtx.close(); } catch (_) {}
  }

  const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const sampleRate = audioBuffer.sampleRate;
  const support = await AudioEncoder.isConfigSupported({
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128000
  });
  if (!support || !support.supported) {
    throw new Error('Trình duyệt không hỗ trợ mã hóa AAC (.m4a).');
  }

  const Mp4Muxer = await ensureMp4MuxerLoaded();
  setStatus('⏳ Đang chuyển đổi sang .m4a (AAC 128kbps)...', 'var(--text-secondary)');

  const muxer = new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    audio: {
      codec: 'aac',
      numberOfChannels: channels,
      sampleRate
    },
    fastStart: 'in-memory'
  });

  let encodeError = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => { encodeError = err; }
  });

  encoder.configure({
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128000
  });

  const totalFrames = audioBuffer.length;
  const chunkFrames = 4096;
  const channelArrays = [];
  for (let ch = 0; ch < channels; ch++) {
    channelArrays.push(audioBuffer.getChannelData(ch));
  }

  for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
    if (encodeError) throw encodeError;
    const frames = Math.min(chunkFrames, totalFrames - offset);
    const planar = new Float32Array(frames * channels);
    for (let ch = 0; ch < channels; ch++) {
      planar.set(channelArrays[ch].subarray(offset, offset + frames), ch * frames);
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset / sampleRate) * 1000000),
      data: planar
    });
    encoder.encode(audioData);
    audioData.close();
  }

  await encoder.flush();
  encoder.close();
  if (encodeError) throw encodeError;
  muxer.finalize();

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
  return new File([muxer.target.buffer], `${baseName}.m4a`, { type: 'audio/mp4' });
}

async function uploadExerciseMediaFile(file) {
  const statusEl = document.getElementById('exMediaUploadStatus');
  const uploadBtn = document.getElementById('btnUploadExMedia');
  const urlInput = document.getElementById('exFormMediaUrl');
  const convertCheck = document.getElementById('exFormConvertMp4');

  const setStatus = (msg, color = 'var(--text-secondary)') => {
    if (!statusEl) return;
    statusEl.style.display = 'block';
    statusEl.style.color = color;
    statusEl.textContent = msg;
  };

  if (typeof supabaseClient === 'undefined' || !supabaseClient) {
    alert('Vui lòng kết nối Supabase trước khi tải file nghe lên cloud.');
    return;
  }

  let fileToUpload = file;
  const isMp4 = /\.mp4$/i.test(file.name) || file.type === 'video/mp4';
  const shouldConvert = isMp4 && convertCheck && convertCheck.checked;
  let conversionNote = '';

  if (uploadBtn) uploadBtn.disabled = true;
  try {
    if (shouldConvert) {
      try {
        const origMb = (file.size / (1024 * 1024)).toFixed(1);
        fileToUpload = await convertMp4ToM4aFile(file, setStatus);
        const newMb = (fileToUpload.size / (1024 * 1024)).toFixed(2);
        conversionNote = ` (đã nén .mp4 ${origMb}MB → .m4a ${newMb}MB)`;
      } catch (convErr) {
        console.warn('Chuyển đổi mp4 -> m4a không khả dụng, tải trực tiếp mp4:', convErr);
        conversionNote = ' (tải trực tiếp .mp4)';
      }
    }

    if (fileToUpload.size > 50 * 1024 * 1024) {
      setStatus('✕ File vượt quá giới hạn 50MB của Supabase Free.', '#dc2626');
      return;
    }

    setStatus(`⏳ Đang tải lên Supabase Storage...${conversionNote}`, 'var(--text-secondary)');
    const safeName = fileToUpload.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `class_${state.currentClassId || 'general'}/${Date.now()}_${safeName}`;

    const { error } = await supabaseClient.storage
      .from('listening-media')
      .upload(storagePath, fileToUpload, {
        cacheControl: '3600',
        upsert: false,
        contentType: fileToUpload.type || 'audio/mp4'
      });

    if (error) {
      setStatus(`✕ Lỗi upload: ${error.message}. Hãy chắc chắn bạn đã chạy SQL tạo bucket listening-media trên Supabase.`, '#dc2626');
      return;
    }

    const { data: pubData } = supabaseClient.storage.from('listening-media').getPublicUrl(storagePath);
    if (pubData && pubData.publicUrl && urlInput) {
      urlInput.value = pubData.publicUrl;
      updateExerciseMediaPreview();
      setStatus(`✓ Đã tải lên thành công${conversionNote}`, '#059669');
    }
  } catch (err) {
    console.error('Upload listening media error:', err);
    setStatus(`✕ Lỗi tải file: ${err.message || err}`, '#dc2626');
  } finally {
    if (uploadBtn) uploadBtn.disabled = false;
  }
}

document.getElementById('exMediaFileInput')?.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) await uploadExerciseMediaFile(file);
  e.target.value = '';
});

document.getElementById('exFormMediaUrl')?.addEventListener('input', updateExerciseMediaPreview);

function openImportExerciseJsonModal() {
  if (!canManageActiveClass()) return;
  const ta = document.getElementById('exJsonTextarea');
  const notice = document.getElementById('exJsonNotice');
  if (ta) ta.value = '';
  if (notice) notice.style.display = 'none';
  openModal(document.getElementById('modalImportExerciseJson'));
}
window.openImportExerciseJsonModal = openImportExerciseJsonModal;

document.getElementById('btnAddExercise')?.addEventListener('click', () => openExerciseModal(null));
document.getElementById('btnImportExerciseJson')?.addEventListener('click', openImportExerciseJsonModal);
document.getElementById('exFormType')?.addEventListener('change', updateExModalTypeFields);
document.getElementById('btnAddExQuestion')?.addEventListener('click', () => appendExQuestionBuilderRow({}));
document.getElementById('btnSubmitExercise')?.addEventListener('click', saveExerciseFromModal);

document.getElementById('btnPickExJsonFile')?.addEventListener('click', () => {
  document.getElementById('exJsonFileInput')?.click();
});

document.getElementById('exJsonFileInput')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const ta = document.getElementById('exJsonTextarea');
    if (ta) ta.value = ev.target.result || '';
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('btnCopyExAiPrompt')?.addEventListener('click', () => {
  navigator.clipboard.writeText(AI_EXERCISE_JSON_PROMPT).then(() => {
    const notice = document.getElementById('exJsonNotice');
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#059669';
      notice.textContent = '✓ Đã sao chép Prompt mẫu tạo Bài tập! Bạn chỉ cần gửi kèm ảnh đề bài hoặc yêu cầu cho AI rồi dán JSON vào ô trên.';
    }
  }).catch(() => prompt('Copy Prompt:', AI_EXERCISE_JSON_PROMPT));
});

document.getElementById('btnSubmitExJson')?.addEventListener('click', async () => {
  if (!state.currentSessionId) return;
  const ta = document.getElementById('exJsonTextarea');
  const notice = document.getElementById('exJsonNotice');
  let raw = (ta ? ta.value : '').trim();
  if (!raw) return;

  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#dc2626';
      notice.textContent = 'JSON không hợp lệ: ' + err.message;
    }
    return;
  }

  let list = [];
  if (Array.isArray(parsed)) list = parsed;
  else if (parsed && Array.isArray(parsed.exercises)) list = parsed.exercises;
  else if (parsed && parsed.title && Array.isArray(parsed.questions)) list = [parsed];

  if (list.length === 0) {
    if (notice) {
      notice.style.display = 'block';
      notice.style.color = '#dc2626';
      notice.textContent = 'Không tìm thấy bài tập hợp lệ (cần có title và questions).';
    }
    return;
  }

  const all = localDb.get('exercises') || [];
  const existingTitles = new Set(
    all
      .filter(ex => String(ex.session_id) === String(state.currentSessionId))
      .map(ex => (ex.title || '').trim().toLowerCase())
  );
  let added = 0;
  let skipped = 0;
  const baseId = Date.now();
  const toSync = [];

  list.forEach((item, idx) => {
    if (!item.title || !Array.isArray(item.questions) || item.questions.length === 0) return;
    const key = item.title.trim().toLowerCase();
    if (existingTitles.has(key)) {
      skipped++;
      return;
    }
    existingTitles.add(key);
    const rec = {
      id: baseId + idx,
      session_id: state.currentSessionId,
      title: item.title,
      description: item.description || '',
      type: item.type || 'mcq',
      scoring_mode: item.scoring_mode === 'first' ? 'first' : 'highest',
      passage: item.passage || '',
      word_bank: Array.isArray(item.word_bank) ? item.word_bank : [],
      questions: item.questions.map((q, qIdx) => ({
        num: q.num || (qIdx + 1),
        prompt: q.prompt || '',
        options: Array.isArray(q.options) ? q.options : [],
        answer: q.answer || '',
        explanation: q.explanation || ''
      })),
      created_by: state.user ? state.user.email : '',
      created_at: new Date().toISOString()
    };
    all.unshift(rec);
    toSync.push(rec);
    added++;
  });

  localDb.set('exercises', all);
  if (typeof supabaseClient !== 'undefined' && supabaseClient && toSync.length > 0) {
    try {
      await supabaseClient.from('exercises').upsert(toSync);
    } catch (err) {
      console.warn('Lỗi đồng bộ bài tập JSON lên Supabase:', err);
    }
  }

  closeModal(document.getElementById('modalImportExerciseJson'));
  renderExerciseList();
  const dupNote = skipped > 0 ? ` (đã tự động xóa ${skipped} bài tập trùng lặp)` : '';
  alert(`✓ Đã nhập thành công ${added} bài tập vào buổi học!${dupNote}`);
});

// ==========================================================================
// ==========================================================================
// 1. Practice Studio (Dictation + Speaking Mic)
// 2. Smart Review (Whole-Class Unmastered Words)
// 3. Teacher Class Progress & Homework Attendance Dashboard
// ==========================================================================

const studioState = {
  mode: 'flashcard', // 'flashcard' | 'dictation' | 'speaking'
  smartReviewActive: false,
  smartReviewVocabs: [],
  dictIdx: 0,
  dictTargetType: 'word', // 'word' | 'example'
  dictRate: 0.92,
  dictLastResult: null,
  speakIdx: 0,
  speakTargetType: 'word', // 'word' | 'example'
  speakListening: false,
  speakResult: null
};

function getPracticeVocabList() {
  if (studioState.smartReviewActive) {
    return studioState.smartReviewVocabs || [];
  }
  return (state.currentDetail && Array.isArray(state.currentDetail.vocabularies))
    ? state.currentDetail.vocabularies
    : [];
}

function getSmartReviewVocabs() {
  const allSessions = localDb.get('sessions') || [];
  const classSessionIds = state.currentClassId
    ? new Set(allSessions.filter(s => String(s.class_id) === String(state.currentClassId)).map(s => String(s.id)))
    : new Set(allSessions.map(s => String(s.id)));

  const allVocabs = localDb.get('vocabularies') || [];
  return allVocabs.filter(
    v => classSessionIds.has(String(v.session_id)) && v.status !== 'mastered'
  );
}

function updateSmartReviewBadge() {
  const due = getSmartReviewVocabs();
  const badge = document.getElementById('smartReviewCount');
  if (badge) badge.textContent = due.length;
}

function startSmartReview() {
  const due = getSmartReviewVocabs();
  if (due.length === 0) {
    alert('🎉 Tuyệt vời! Bạn đã thuộc tất cả từ vựng trong lớp học này rồi!');
    return;
  }
  studioState.smartReviewActive = true;
  studioState.smartReviewVocabs = due;
  studioState.dictIdx = 0;
  studioState.speakIdx = 0;
  state.flashcardIdx = 0;
  state.flashcardFlipped = false;
  resetFlashcardQueue(due);

  const banner = document.getElementById('smartReviewBanner');
  const bCount = document.getElementById('smartReviewBannerCount');
  if (banner) banner.style.display = 'flex';
  if (bCount) bCount.textContent = due.length;

  // Show sessionView & switch straight to Practice Studio tab
  if (el.emptyWelcomeView) el.emptyWelcomeView.style.display = 'none';
  if (el.searchView) el.searchView.style.display = 'none';
  if (el.sessionView) el.sessionView.style.display = 'block';
  document.querySelector('.tab-btn[data-tab="practice"]')?.click();
  renderActivePracticeMode();
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
}

function exitSmartReview() {
  studioState.smartReviewActive = false;
  const banner = document.getElementById('smartReviewBanner');
  if (banner) banner.style.display = 'none';
  if (state.currentSessionId) {
    selectSession(state.currentSessionId);
  } else {
    showEmptyState();
  }
}

document.getElementById('btnSmartReview')?.addEventListener('click', startSmartReview);
document.getElementById('btnExitSmartReview')?.addEventListener('click', exitSmartReview);
document.getElementById('btnQuestionBank')?.addEventListener('click', () => openQuestionBankRunner());

function switchPracticeMode(mode) {
  studioState.mode = mode;
  document.querySelectorAll('#practiceModePills .pm-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pm === mode);
  });
  if (el.flashcardWrapper) el.flashcardWrapper.style.display = mode === 'flashcard' ? 'flex' : 'none';
  const dWrap = document.getElementById('dictationWrapper');
  const sWrap = document.getElementById('speakingWrapper');
  if (dWrap) dWrap.style.display = mode === 'dictation' ? 'block' : 'none';
  if (sWrap) sWrap.style.display = mode === 'speaking' ? 'block' : 'none';
  renderActivePracticeMode();
}

function renderActivePracticeMode() {
  const vocabs = getPracticeVocabList();
  if (studioState.mode === 'flashcard') {
    renderFlashcardView(vocabs);
  } else if (studioState.mode === 'dictation') {
    renderDictationView(vocabs);
  } else if (studioState.mode === 'speaking') {
    renderSpeakingView(vocabs);
  }
}

document.querySelectorAll('#practiceModePills .pm-pill').forEach(btn => {
  btn.addEventListener('click', () => switchPracticeMode(btn.dataset.pm));
});

// ---- DICTATION (Nghe - Chép chính tả) ----
function speakWithRate(text, rate = 0.92) {
  if (!('speechSynthesis' in window)) return;
  const prefs = getVoicePrefs();
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = prefs.accent;
  utter.rate = rate;
  const chosen = pickBestVoice(prefs.accent, prefs.gender);
  if (chosen) utter.voice = chosen;
  window.speechSynthesis.speak(utter);
}
window.speakWithRate = speakWithRate;

function computeWordDiff(targetText, userText) {
  const cleanTokens = s => String(s || '').toLowerCase().replace(/[.,!?;:"'()]/g, '').trim().split(/\s+/).filter(Boolean);
  const tWords = cleanTokens(targetText);
  const uWords = cleanTokens(userText);
  if (tWords.length === 0) return { pct: 0, html: '' };

  let matched = 0;
  const html = tWords.map((tw, idx) => {
    const uw = uWords[idx] || '';
    if (uw === tw) {
      matched++;
      return `<span class="diff-ok">${escapeHtml(tw)}</span>`;
    }
    return `<span class="diff-bad" title="Bạn gõ: ${escapeHtml(uw || '(thiếu)')}">${escapeHtml(tw)}</span>`;
  }).join(' ');

  return { pct: Math.round((matched / tWords.length) * 100), html };
}

function renderDictationView(vocabs) {
  const wrap = document.getElementById('dictationWrapper');
  if (!wrap) return;
  if (!vocabs || vocabs.length === 0) {
    wrap.innerHTML = `<div class="empty-state"><p>Thêm từ vựng vào buổi học để bắt đầu luyện Nghe – Chép chính tả.</p></div>`;
    return;
  }
  if (studioState.dictIdx >= vocabs.length) studioState.dictIdx = 0;
  const v = vocabs[studioState.dictIdx];
  const hasExample = !!(v.example_en && v.example_en.trim());
  const useExample = studioState.dictTargetType === 'example' && hasExample;
  const targetText = useExample ? v.example_en.trim() : v.word.trim();

  wrap.innerHTML = `
    <div class="studio-card">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <span style="font-size: 12.5px; font-weight: 700; color: var(--text-secondary);">
          🎧 Câu ${studioState.dictIdx + 1} / ${vocabs.length}
        </span>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <button type="button" class="audio-accent-btn" onclick="setDictTargetType('word')" style="${!useExample ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">Từ vựng</button>
          ${hasExample ? `<button type="button" class="audio-accent-btn" onclick="setDictTargetType('example')" style="${useExample ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">Câu ví dụ</button>` : ''}
          <button type="button" class="audio-accent-btn" onclick="setDictRate(0.72)" style="${studioState.dictRate < 0.8 ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">🐢 0.7x</button>
          <button type="button" class="audio-accent-btn" onclick="setDictRate(0.95)" style="${studioState.dictRate >= 0.8 ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">⚡ 1.0x</button>
        </div>
      </div>

      <div style="text-align: center; padding: 10px 0;">
        <button type="button" class="btn btn-primary" style="height: 44px; padding: 0 24px; font-size: 14px; display: inline-flex; align-items: center; gap: 7px;" onclick="speakWithRate('${escapeJsString(targetText)}', ${studioState.dictRate})">
          ${UI_SPEAKER_SVG}<span>Bấm để nghe (${useExample ? 'Câu ví dụ' : 'Từ vựng'})</span>
        </button>
        <div style="font-size: 12px; color: var(--text-muted); margin-top: 8px;">
          Gợi ý nghĩa: <strong>${escapeHtml(useExample ? (v.example_vi || v.meaning) : v.meaning)}</strong>
        </div>
      </div>

      <div style="display: flex; gap: 8px;">
        <input type="text" id="dictInput" class="form-input" placeholder="Gõ chính xác những gì bạn nghe được..." autocomplete="off" style="flex: 1; height: 42px; font-size: 14px;">
        <button type="button" class="btn btn-primary" onclick="checkDictationAnswer()">Kiểm tra</button>
      </div>

      ${studioState.dictLastResult ? `
        <div class="dict-diff-box">
          <div style="font-size: 12px; margin-bottom: 6px; color: ${studioState.dictLastResult.pct === 100 ? '#059669' : '#b45309'};">
            ${studioState.dictLastResult.pct === 100 ? '🎉 Chính xác 100%!' : `Độ chính xác: ${studioState.dictLastResult.pct}% — Đáp án đúng:`}
          </div>
          <div>${studioState.dictLastResult.html}</div>
          <div style="font-size: 12px; color: var(--text-secondary); margin-top: 6px;">
            Bạn đã gõ: <em>${escapeHtml(studioState.dictLastResult.typed)}</em>
          </div>
        </div>
      ` : ''}

      <div style="display: flex; justify-content: space-between; margin-top: 4px;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="navDictation(-1)">← Câu trước</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="navDictation(1)">Câu tiếp →</button>
      </div>
    </div>
  `;

  const inp = document.getElementById('dictInput');
  inp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      checkDictationAnswer();
    }
  });
  setTimeout(() => inp?.focus(), 40);
}

window.setDictTargetType = (t) => { studioState.dictTargetType = t; studioState.dictLastResult = null; renderDictationView(getPracticeVocabList()); };
window.setDictRate = (r) => { studioState.dictRate = r; renderDictationView(getPracticeVocabList()); };
window.navDictation = (delta) => {
  const vocabs = getPracticeVocabList();
  if (!vocabs.length) return;
  studioState.dictIdx = (studioState.dictIdx + delta + vocabs.length) % vocabs.length;
  studioState.dictLastResult = null;
  renderDictationView(vocabs);
};
window.checkDictationAnswer = () => {
  const vocabs = getPracticeVocabList();
  const v = vocabs[studioState.dictIdx];
  if (!v) return;
  const typed = (document.getElementById('dictInput')?.value || '').trim();
  if (!typed) return;
  const useExample = studioState.dictTargetType === 'example' && v.example_en;
  const target = useExample ? v.example_en.trim() : v.word.trim();
  const diff = computeWordDiff(target, typed);
  studioState.dictLastResult = { ...diff, typed };
  renderDictationView(vocabs);
};

// ---- SPEAKING CHECK (Chấm phát âm trực tiếp bằng Micro) ----
function renderSpeakingView(vocabs) {
  const wrap = document.getElementById('speakingWrapper');
  if (!wrap) return;
  if (!vocabs || vocabs.length === 0) {
    wrap.innerHTML = `<div class="empty-state"><p>Thêm từ vựng vào buổi học để luyện phát âm với Micro.</p></div>`;
    return;
  }
  if (studioState.speakIdx >= vocabs.length) studioState.speakIdx = 0;
  const v = vocabs[studioState.speakIdx];
  const hasExample = !!(v.example_en && v.example_en.trim());
  const useExample = studioState.speakTargetType === 'example' && hasExample;
  const targetText = useExample ? v.example_en.trim() : v.word.trim();

  wrap.innerHTML = `
    <div class="studio-card" style="text-align: center;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <span style="font-size: 12.5px; font-weight: 700; color: var(--text-secondary);">
          🎙️ Thẻ ${studioState.speakIdx + 1} / ${vocabs.length}
        </span>
        <div style="display: flex; gap: 6px;">
          <button type="button" class="audio-accent-btn" onclick="setSpeakTargetType('word')" style="${!useExample ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">Đọc Từ</button>
          ${hasExample ? `<button type="button" class="audio-accent-btn" onclick="setSpeakTargetType('example')" style="${useExample ? 'border-color:#4f46e5;color:#4f46e5;' : ''}">Đọc Câu ví dụ</button>` : ''}
        </div>
      </div>

      <div style="padding: 8px 0;">
        <div style="font-size: ${useExample ? '18px' : '26px'}; font-weight: 800; color: var(--text-primary); line-height: 1.4;">
          ${escapeHtml(targetText)}
        </div>
        ${!useExample && v.ipa ? `<div style="font-size: 14px; color: var(--text-muted); margin-top: 4px;">${escapeHtml(v.ipa)}</div>` : ''}
        <div style="font-size: 13px; color: var(--text-secondary); margin-top: 6px;">${escapeHtml(useExample ? (v.example_vi || v.meaning) : v.meaning)}</div>
        <div style="display: flex; gap: 8px; justify-content: center; margin-top: 10px;">
          <button type="button" class="audio-accent-btn" onclick="speakWord('${escapeJsString(targetText)}', 'en-US')">${UI_SPEAKER_SVG}<span>Nghe mẫu US</span></button>
          <button type="button" class="audio-accent-btn" onclick="speakWord('${escapeJsString(targetText)}', 'en-GB')">${UI_SPEAKER_SVG}<span>Nghe mẫu UK</span></button>
        </div>
      </div>

      <div style="padding: 10px 0;">
        <button type="button" class="mic-btn-big ${studioState.speakListening ? 'is-listening' : ''}" onclick="startSpeakingCheck()">
          🎙️
        </button>
        <div style="font-size: 12.5px; color: var(--text-muted); margin-top: 8px;">
          ${studioState.speakListening ? '🔴 Đang nghe giọng bạn... Hãy đọc to rõ ràng!' : 'Bấm biểu tượng Micro và đọc to câu/từ ở trên'}
        </div>
      </div>

      ${studioState.speakResult ? `
        <div class="dict-diff-box" style="text-align: left;">
          <div style="font-size: 13px; font-weight: 700; margin-bottom: 6px; color: ${studioState.speakResult.pct >= 80 ? '#059669' : '#dc2626'};">
            ${studioState.speakResult.pct >= 80 ? '🌟 Phát âm rất chuẩn!' : '⚠️ Cần luyện thêm!'} — Độ chính xác: ${studioState.speakResult.pct}%
          </div>
          <div>${studioState.speakResult.html}</div>
          <div style="font-size: 12px; color: var(--text-secondary); margin-top: 6px;">
            Micro nghe được: "<strong>${escapeHtml(studioState.speakResult.heard)}</strong>"
          </div>
        </div>
      ` : ''}

      <div style="display: flex; justify-content: space-between; margin-top: 4px;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="navSpeaking(-1)">← Trước</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="navSpeaking(1)">Tiếp →</button>
      </div>
    </div>
  `;
}

window.setSpeakTargetType = (t) => { studioState.speakTargetType = t; studioState.speakResult = null; renderSpeakingView(getPracticeVocabList()); };
window.navSpeaking = (delta) => {
  const vocabs = getPracticeVocabList();
  if (!vocabs.length) return;
  studioState.speakIdx = (studioState.speakIdx + delta + vocabs.length) % vocabs.length;
  studioState.speakResult = null;
  renderSpeakingView(vocabs);
};

window.startSpeakingCheck = () => {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    alert('Trình duyệt của bạn chưa hỗ trợ nhận diện giọng nói (Web Speech API). Hãy dùng Chrome hoặc Microsoft Edge để dùng tính năng Micro nhé!');
    return;
  }
  const vocabs = getPracticeVocabList();
  const v = vocabs[studioState.speakIdx];
  if (!v) return;
  const useExample = studioState.speakTargetType === 'example' && v.example_en;
  const targetText = useExample ? v.example_en.trim() : v.word.trim();

  const rec = new SpeechRec();
  rec.lang = getVoicePrefs().accent || 'en-US';
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  studioState.speakListening = true;
  studioState.speakResult = null;
  renderSpeakingView(vocabs);

  rec.onresult = (event) => {
    const heard = event.results[0][0].transcript || '';
    const diff = computeWordDiff(targetText, heard);
    studioState.speakListening = false;
    studioState.speakResult = { ...diff, heard };
    renderSpeakingView(vocabs);
  };
  rec.onerror = (err) => {
    studioState.speakListening = false;
    renderSpeakingView(vocabs);
    if (err.error === 'not-allowed') {
      alert('Vui lòng cho phép trình duyệt truy cập Micro để chấm phát âm.');
    }
  };
  rec.onend = () => {
    if (studioState.speakListening) {
      studioState.speakListening = false;
      renderSpeakingView(vocabs);
    }
  };
  rec.start();
};

// ---- DESKTOP RIGHT SIDE INSPECTOR PANEL (Members & Class Progress) ----
let activeRightPanelTab = null; // null | 'members' | 'progress'
let dockedModalState = null;

function isDesktopInspectorMode() {
  return window.innerWidth >= 1180 && !!document.getElementById('desktopRightPanel');
}

function restoreDockedModalBody() {
  if (!dockedModalState) return;
  const { node, parent, nextSibling } = dockedModalState;
  if (parent && node) {
    node.style.padding = '';
    node.style.maxHeight = '';
    node.style.overflow = '';
    if (nextSibling && nextSibling.parentNode === parent) {
      parent.insertBefore(node, nextSibling);
    } else {
      parent.appendChild(node);
    }
  }
  dockedModalState = null;
}

function positionDesktopRightPanel() {
  const panel = document.getElementById('desktopRightPanel');
  if (!panel) return;
  const sessionView = document.getElementById('sessionView');
  const sessionBodySplit = document.getElementById('sessionBodySplit');
  const appContainer = document.querySelector('.app-container');
  const isSessionVisible = sessionView && sessionView.style.display !== 'none';

  if (isSessionVisible && sessionBodySplit) {
    if (panel.parentNode !== sessionBodySplit) {
      sessionBodySplit.appendChild(panel);
    }
    panel.classList.add('is-inline-panel');
  } else if (appContainer) {
    if (panel.parentNode !== appContainer) {
      appContainer.appendChild(panel);
    }
    panel.classList.remove('is-inline-panel');
  }
}

function dockModalBodyToRightPanel(tab, modalEl, subtitleText) {
  const panel = document.getElementById('desktopRightPanel');
  const body = document.getElementById('desktopRightPanelBody');
  const tabMembers = document.getElementById('drpTabMembers');
  const tabProgress = document.getElementById('drpTabProgress');
  if (!panel || !body || !modalEl) return;

  positionDesktopRightPanel();
  restoreDockedModalBody();
  body.innerHTML = '';

  if (subtitleText) {
    const sub = document.createElement('div');
    sub.className = 'drp-section-subtitle';
    sub.textContent = subtitleText;
    body.appendChild(sub);
  }

  const modalBody = modalEl.querySelector('.modal-body');
  if (modalBody) {
    dockedModalState = {
      node: modalBody,
      parent: modalBody.parentNode,
      nextSibling: modalBody.nextSibling
    };
    modalBody.style.padding = '0';
    modalBody.style.maxHeight = 'none';
    modalBody.style.overflow = 'visible';
    body.appendChild(modalBody);
  }

  activeRightPanelTab = tab;
  panel.style.display = 'flex';
  if (tabMembers) tabMembers.classList.toggle('active', tab === 'members');
  if (tabProgress) tabProgress.classList.toggle('active', tab === 'progress');
}

function closeDesktopRightPanel() {
  restoreDockedModalBody();
  activeRightPanelTab = null;
  const panel = document.getElementById('desktopRightPanel');
  const body = document.getElementById('desktopRightPanelBody');
  if (body) body.innerHTML = '';
  if (panel) panel.style.display = 'none';
}

function refreshDesktopRightPanelIfOpen() {
  if (!activeRightPanelTab) return;
  if (!isDesktopInspectorMode() || !getActiveClassroom()) {
    closeDesktopRightPanel();
    return;
  }
  if (activeRightPanelTab === 'members') {
    openClassMembersModal(true);
  } else if (activeRightPanelTab === 'progress') {
    if (canManageActiveClass()) openClassProgressModal(true);
    else openClassMembersModal(true);
  }
}

document.getElementById('drpTabMembers')?.addEventListener('click', () => openClassMembersModal(true));
document.getElementById('drpTabProgress')?.addEventListener('click', () => openClassProgressModal(true));
document.getElementById('btnCloseRightPanel')?.addEventListener('click', closeDesktopRightPanel);

// Isolate mouse-wheel scrolling inside Desktop Right Panel & convert wheel to horizontal scroll on Progress table
document.getElementById('desktopRightPanel')?.addEventListener('wheel', (e) => {
  if (!isDesktopInspectorMode()) return;
  const drpBody = document.getElementById('desktopRightPanelBody');
  const cpMatrix = document.getElementById('cpMatrixContainer');

  // If hovering inside the Class Progress matrix and it overflows horizontally, scroll it left/right with mouse wheel
  if (cpMatrix && cpMatrix.contains(e.target) && cpMatrix.scrollWidth > cpMatrix.clientWidth) {
    if (e.deltaY !== 0 && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      e.preventDefault();
      cpMatrix.scrollLeft += e.deltaY;
      return;
    }
  }

  // Otherwise lock outer page and scroll only the right panel's own body
  if (drpBody && e.deltaY !== 0) {
    e.preventDefault();
    drpBody.scrollTop += e.deltaY;
  }
}, { passive: false });

window.addEventListener('resize', () => {
  if (activeRightPanelTab && !isDesktopInspectorMode()) {
    closeDesktopRightPanel();
  }
});

// ---- TEACHER CLASS PROGRESS & HOMEWORK ATTENDANCE DASHBOARD ----
function openClassProgressModal(forceOpen = false) {
  if (!canManageActiveClass()) {
    alert('Chỉ Giáo viên hoặc Trợ giảng mới xem được Bảng tiến độ cả lớp.');
    return;
  }
  const cls = getActiveClassroom();
  if (!cls) {
    alert('Vui lòng chọn một lớp học trước.');
    return;
  }

  const allSessions = (localDb.get('sessions') || []).filter(s => String(s.class_id) === String(cls.id));
  const sIds = new Set(allSessions.map(s => String(s.id)));
  const classExercises = (localDb.get('exercises') || []).filter(ex => sIds.has(String(ex.session_id)));
  const allAttempts = localDb.get('exercise_attempts') || [];
  const members = cls.members || [];

  document.getElementById('cpModalTitle').textContent = `Tiến độ & Điểm danh bài tập`;
  document.getElementById('cpModalSubtitle').textContent = `Lớp: ${cls.name} (${members.length} thành viên · ${classExercises.length} bài tập)`;

  let totalPossible = members.length * classExercises.length;
  let totalDone = 0;
  let sumPct = 0;

  const rowsHtml = members.map(m => {
    const email = (m.email || '').toLowerCase();
    const roleMeta = getRoleBadgeMeta(m.role);
    let memberDone = 0;
    let memberPctSum = 0;

    const exCells = classExercises.map(ex => {
      const mAtts = allAttempts.filter(
        a => String(a.exercise_id) === String(ex.id) && (a.user_email || '').toLowerCase() === email
      );
      const off = getOfficialAttempt(mAtts, ex.scoring_mode);
      if (off) {
        memberDone++;
        totalDone++;
        memberPctSum += off.percentage;
        sumPct += off.percentage;
        return `<td><span class="cp-status-done">✓ ${off.score}/${off.total} (${off.percentage}%)</span></td>`;
      }
      return `<td><span class="cp-status-missing">Chưa làm</span></td>`;
    }).join('');

    const avg = memberDone > 0 ? Math.round(memberPctSum / memberDone) : 0;
    return `
      <tr>
        <td>
          <div style="display: flex; align-items: center; gap: 8px;">
            <div class="class-member-avatar" style="width: 28px; height: 28px; font-size: 11px;">${renderAvatarHtml(m.avatar, m.name || m.email)}</div>
            <div>
              <div style="font-weight: 700; font-size: 12.5px;">${escapeHtml(m.name || m.email)}</div>
              <span class="class-role-badge ${roleMeta.cls}" style="font-size: 9.5px; padding: 1px 5px;">${roleMeta.html}</span>
            </div>
          </div>
        </td>
        <td><strong>${memberDone}/${classExercises.length}</strong></td>
        <td><strong>${memberDone > 0 ? avg + '%' : '-'}</strong></td>
        ${exCells}
      </tr>
    `;
  }).join('');

  const completionRate = totalPossible > 0 ? Math.round((totalDone / totalPossible) * 100) : 0;
  const classAvg = totalDone > 0 ? Math.round(sumPct / totalDone) : 0;

  document.getElementById('cpKpiGrid').innerHTML = `
    <div class="cp-kpi-card"><div class="cp-kpi-val">${members.length}</div><div class="cp-kpi-lbl">Thành viên</div></div>
    <div class="cp-kpi-card"><div class="cp-kpi-val">${classExercises.length}</div><div class="cp-kpi-lbl">Tổng bài tập</div></div>
    <div class="cp-kpi-card"><div class="cp-kpi-val" style="color:#4f46e5;">${completionRate}%</div><div class="cp-kpi-lbl">Tỉ lệ hoàn thành</div></div>
    <div class="cp-kpi-card"><div class="cp-kpi-val" style="color:#059669;">${classAvg}%</div><div class="cp-kpi-lbl">Điểm TB cả lớp</div></div>
  `;

  document.getElementById('cpMatrixContainer').innerHTML = classExercises.length === 0
    ? `<p style="text-align: center; color: var(--text-muted); padding: 20px 0;">Lớp này chưa có bài tập nào. Hãy thêm bài tập trong tab Bài tập để theo dõi tiến độ học viên!</p>`
    : `
      <table class="ex-history-table">
        <thead>
          <tr>
            <th>Thành viên</th>
            <th>Đã nộp</th>
            <th>Điểm TB</th>
            ${classExercises.map(ex => `<th style="min-width: 110px;">${escapeHtml(ex.title.slice(0, 22))}${ex.title.length > 22 ? '…' : ''}</th>`).join('')}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;

  const cpModal = document.getElementById('modalClassProgress');
  if (isDesktopInspectorMode()) {
    if (!forceOpen && activeRightPanelTab === 'progress') {
      closeDesktopRightPanel();
    } else {
      dockModalBodyToRightPanel('progress', cpModal, `Lớp: ${cls.name} (${members.length} thành viên · ${classExercises.length} bài tập)`);
    }
    return;
  }
  restoreDockedModalBody();
  openModal(cpModal);
}

document.getElementById('btnClassProgress')?.addEventListener('click', () => openClassProgressModal(false));

// Dark Mode / Light Mode Theme Toggle Engine
// ==========================================================================
const THEME_ICON_SUN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FBBF24" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>';
const THEME_ICON_MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';

function applyTheme(theme) {
  const isDark = theme === 'dark';
  if (isDark) {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  localStorage.setItem('enotes_theme', isDark ? 'dark' : 'light');
  const iconSvg = isDark ? THEME_ICON_SUN_SVG : THEME_ICON_MOON_SVG;
  const deskIcon = document.getElementById('themeIconDesktop');
  const mobIcon = document.getElementById('themeIconMobile');
  if (deskIcon) deskIcon.innerHTML = iconSvg;
  if (mobIcon) mobIcon.innerHTML = iconSvg;
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

document.getElementById('btnToggleTheme')?.addEventListener('click', toggleTheme);
document.getElementById('btnToggleThemeMobile')?.addEventListener('click', toggleTheme);
applyTheme(localStorage.getItem('enotes_theme') === 'dark' ? 'dark' : 'light');

// Daily Study Streak Engine (Local per-user streak tracking)
// ==========================================================================
function getLocalYmd(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getStudyStreakKey() {
  const email = (state.user && state.user.email ? state.user.email : 'guest').toLowerCase();
  return `enotes_study_streak_${email}`;
}

function getStudyStreakData() {
  const today = getLocalYmd(new Date());
  const yestDate = new Date();
  yestDate.setDate(yestDate.getDate() - 1);
  const yesterday = getLocalYmd(yestDate);

  let data = { count: 0, best: 0, lastDate: '' };
  try {
    const raw = localStorage.getItem(getStudyStreakKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        data = {
          count: Number(parsed.count) || 0,
          best: Number(parsed.best) || 0,
          lastDate: String(parsed.lastDate || '')
        };
      }
    }
  } catch (e) {}

  const activeToday = data.lastDate === today;
  const stillAlive = activeToday || data.lastDate === yesterday;
  return {
    count: stillAlive ? data.count : 0,
    best: data.best,
    lastDate: data.lastDate,
    activeToday
  };
}

function recordStudyActivity() {
  const today = getLocalYmd(new Date());
  const yestDate = new Date();
  yestDate.setDate(yestDate.getDate() - 1);
  const yesterday = getLocalYmd(yestDate);

  const cur = getStudyStreakData();
  if (cur.activeToday) {
    renderStudyStreakUI();
    return;
  }

  const nextCount = cur.lastDate === yesterday ? cur.count + 1 : 1;
  const nextBest = Math.max(cur.best, nextCount);
  try {
    localStorage.setItem(getStudyStreakKey(), JSON.stringify({
      count: nextCount,
      best: nextBest,
      lastDate: today
    }));
  } catch (e) {}
  renderStudyStreakUI();
}

function renderStudyStreakUI() {
  const card = document.getElementById('streakBarSidebar');
  const countEl = document.getElementById('streakCountSidebar');
  const bestEl = document.getElementById('streakBestSidebar');
  if (!card || !countEl) return;

  const s = getStudyStreakData();
  card.classList.toggle('is-active-today', s.activeToday);
  countEl.textContent = `${s.count} ngày`;
  if (bestEl) {
    bestEl.textContent = s.best > s.count ? `(Kỷ lục ${s.best})` : (s.activeToday ? '· Đã học hôm nay' : '');
  }
}

// Load Stored User Session
try {
  const savedUser = localStorage.getItem('enotes_user');
  if (savedUser) {
    state.user = JSON.parse(savedUser);
  }
} catch (e) {
  state.user = null;
}
renderAuthState();
renderStudyStreakUI();

// ---- JSON Export Helpers (Vocab, Grammar, Exercise, Mini Notebook) ----
function downloadJsonFile(filename, data) {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getSessionExportSlug() {
  const title = (state.currentDetail && state.currentDetail.session && state.currentDetail.session.title) || 'buoi-hoc';
  return String(title).toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'buoi-hoc';
}

function exportVocabJson() {
  const vocabs = (state.currentDetail && Array.isArray(state.currentDetail.vocabularies))
    ? state.currentDetail.vocabularies
    : [];
  if (vocabs.length === 0) {
    alert('Chưa có từ vựng nào trong buổi học này để xuất JSON.');
    return;
  }
  const payload = vocabs.map(v => ({
    word: v.word || '',
    ipa: v.ipa || '',
    pos: v.pos || '',
    meaning: v.meaning || '',
    example_en: v.example_en || '',
    example_vi: v.example_vi || '',
    word_forms: Array.isArray(v.word_forms) ? v.word_forms : [],
    status: v.status || 'learning'
  }));
  downloadJsonFile(`tu-vung-${getSessionExportSlug()}.json`, payload);
}
window.exportVocabJson = exportVocabJson;

function exportGrammarJson() {
  const grammars = (state.currentDetail && Array.isArray(state.currentDetail.grammars))
    ? state.currentDetail.grammars
    : [];
  if (grammars.length === 0) {
    alert('Chưa có điểm ngữ pháp nào trong buổi học này để xuất JSON.');
    return;
  }
  const payload = grammars.map(g => ({
    title: g.title || '',
    structure: g.structure || '',
    explanation: g.explanation || '',
    examples: g.examples || '',
    tips: g.tips || ''
  }));
  downloadJsonFile(`ngu-phap-${getSessionExportSlug()}.json`, payload);
}
window.exportGrammarJson = exportGrammarJson;

function exportExerciseJson() {
  if (!state.currentSessionId) return;
  const exercises = typeof getSessionExercises === 'function' ? getSessionExercises(state.currentSessionId) : [];
  if (exercises.length === 0) {
    alert('Chưa có bài tập nào trong buổi học này để xuất JSON.');
    return;
  }
  const payload = exercises.map(ex => ({
    title: ex.title || '',
    description: ex.description || '',
    grammar_hint: ex.grammar_hint || '',
    media_url: ex.media_url || '',
    type: ex.type || 'mcq',
    scoring_mode: ex.scoring_mode || 'highest',
    time_limit_minutes: Number(ex.time_limit_minutes || 0),
    shuffle_questions: !!ex.shuffle_questions,
    passage: ex.passage || '',
    word_bank: Array.isArray(ex.word_bank) ? ex.word_bank : [],
    questions: Array.isArray(ex.questions) ? ex.questions : []
  }));
  downloadJsonFile(`bai-tap-${getSessionExportSlug()}.json`, payload);
}
window.exportExerciseJson = exportExerciseJson;

function exportMiniNotebookJson() {
  const entries = typeof getMiniNotebookEntries === 'function' ? getMiniNotebookEntries() : [];
  if (entries.length === 0) {
    alert('Sổ tay mini đang trống, chưa có từ nào để xuất JSON.');
    return;
  }
  const payload = entries.map(e => ({
    word: e.word || '',
    meaning: e.meaning || '',
    createdAt: e.createdAt || Date.now()
  }));
  downloadJsonFile(`so-tay-mini-${new Date().toISOString().slice(0, 10)}.json`, payload);
}
window.exportMiniNotebookJson = exportMiniNotebookJson;

function importMiniNotebookJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed && parsed.entries) ? parsed.entries : null);
      if (!list) {
        alert('File JSON sổ tay không đúng định dạng (cần mảng [{ "word": "...", "meaning": "..." }]).');
        return;
      }
      const existing = typeof getMiniNotebookEntries === 'function' ? getMiniNotebookEntries() : [];
      const byWord = new Map(existing.map(item => [String(item.word || '').toLowerCase(), item]));
      let added = 0;
      let updated = 0;
      list.forEach((item, idx) => {
        if (!item || !item.word || !item.meaning) return;
        const word = String(item.word).trim();
        const meaning = String(item.meaning).trim();
        if (!word || !meaning) return;
        const key = word.toLowerCase();
        if (byWord.has(key)) {
          const prev = byWord.get(key);
          prev.meaning = meaning;
          prev.updatedAt = Date.now();
          updated++;
        } else {
          const entry = { id: `${Date.now()}_${idx}`, word, meaning, createdAt: item.createdAt || Date.now() };
          existing.unshift(entry);
          byWord.set(key, entry);
          added++;
        }
      });
      localStorage.setItem(getMiniNotebookStorageKey(), JSON.stringify(existing));
      renderMiniNotebookList();
      if (typeof markPersonalStudyDirty === 'function') markPersonalStudyDirty();
      if (typeof pushPersonalStudyDataToSupabase === 'function') pushPersonalStudyDataToSupabase();
      const status = document.getElementById('miniNotebookStatus');
      if (status) {
        status.style.color = '#059669';
        status.textContent = `Đã nhập ${added} từ mới${updated > 0 ? `, cập nhật ${updated} từ` : ''}.`;
      }
    } catch (err) {
      alert('Không thể đọc file JSON: ' + err.message);
    }
  };
  reader.readAsText(file);
}

document.getElementById('miniNotebookImportInput')?.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) importMiniNotebookJsonFile(file);
  e.target.value = '';
});

// Try initializing Google SDK & Supabase when ready
window.addEventListener('load', () => {
  setTimeout(() => {
    initGoogleIdentityServices();
    initSupabase();
  }, 400);
});

// Initialize Application & Classroom RBAC
loadSessions();

let miniNotebookSelectedText = '';
let miniNotebookLastRange = null;
let miniNotebookLastBounds = null;
let activeHighlightMarkId = null;
let quickTranslateCachedWord = '';
let quickTranslateCachedMeaning = '';

function getMiniNotebookStorageKey() {
  const email = state.user && state.user.email ? state.user.email.toLowerCase() : 'guest';
  return `enotes_mini_notebook_${encodeURIComponent(email)}`;
}

function getMiniNotebookEntries() {
  try {
    const stored = localStorage.getItem(getMiniNotebookStorageKey());
    const entries = stored ? JSON.parse(stored) : [];
    return Array.isArray(entries) ? entries : [];
  } catch (error) {
    console.warn('Không thể đọc sổ tay mini:', error);
    return [];
  }
}

function renderMiniNotebookList() {
  const list = document.getElementById('miniNotebookList');
  if (!list) return;
  const entries = getMiniNotebookEntries();
  list.innerHTML = entries.length
    ? entries.map(entry => `
        <div class="mini-notebook-card">
          <strong>${escapeHtml(entry.word)}</strong>
          <span>${escapeHtml(entry.meaning)}</span>
          <button type="button" class="mini-notebook-remove" onclick="removeMiniNotebookWord('${escapeJsString(entry.id)}')" aria-label="Xóa ${escapeHtml(entry.word)}">&times;</button>
        </div>
      `).join('')
    : '<div class="mini-notebook-empty">Chưa có từ nào được lưu.</div>';
}

function toggleMiniNotebook(forceOpen) {
  const panel = document.getElementById('miniNotebookPanel');
  if (!panel) return;
  const shouldOpen = typeof forceOpen === 'boolean'
    ? forceOpen
    : panel.style.display === 'none';
  panel.style.display = shouldOpen ? 'flex' : 'none';
  if (shouldOpen) renderMiniNotebookList();
}
window.toggleMiniNotebook = toggleMiniNotebook;

function toggleMiniNotebookSize() {
  const panel = document.getElementById('miniNotebookPanel');
  const button = document.getElementById('miniNotebookExpandBtn') || document.querySelector('.mini-notebook-expand');
  if (!panel || !button) return;
  const expanded = panel.classList.toggle('is-expanded');
  button.innerHTML = expanded
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';
  button.setAttribute('aria-label', expanded ? 'Thu nhỏ sổ tay' : 'Phóng to sổ tay');
  button.title = expanded ? 'Thu nhỏ sổ tay' : 'Phóng to sổ tay';
}
window.toggleMiniNotebookSize = toggleMiniNotebookSize;

async function fetchTranslation(text, fromLang = 'en', toLang = 'vi') {
  const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${fromLang}|${toLang}`);
  if (!response.ok) throw new Error(`Dịch thất bại (HTTP ${response.status}).`);
  const data = await response.json();
  const translation = data && data.responseData && data.responseData.translatedText
    ? String(data.responseData.translatedText).trim()
    : '';
  if (!translation || translation.toLowerCase().includes('warning:')) {
    throw new Error('Không tìm thấy bản dịch phù hợp. Bạn có thể nhập nghĩa thủ công.');
  }
  return translation;
}

async function fetchAutoTranslation(text) {
  const isVi = typeof hasVietnameseChars === 'function' && hasVietnameseChars(text);
  const fromLang = isVi ? 'vi' : 'en';
  const toLang = isVi ? 'en' : 'vi';
  const translated = await fetchTranslation(text, fromLang, toLang);
  return { translated, fromLang, toLang };
}

async function translateMiniNotebookWord() {
  const wordInput = document.getElementById('miniNotebookWord');
  const meaningInput = document.getElementById('miniNotebookMeaning');
  const status = document.getElementById('miniNotebookStatus');
  const wordVal = wordInput ? wordInput.value.trim() : '';
  const meaningVal = meaningInput ? meaningInput.value.trim() : '';

  if (!wordVal && !meaningVal) {
    if (status) {
      status.style.color = '#dc2626';
      status.textContent = 'Hãy chọn hoặc nhập từ tiếng Anh / tiếng Việt cần dịch.';
    }
    return;
  }
  if (status) {
    status.style.color = 'var(--text-secondary)';
    status.textContent = 'Đang dịch...';
  }
  try {
    if (!wordVal && meaningVal) {
      // User typed Vietnamese in meaning box -> translate VI -> EN into word box
      const enWord = await fetchTranslation(meaningVal, 'vi', 'en');
      if (wordInput) wordInput.value = enWord;
    } else if (typeof hasVietnameseChars === 'function' && hasVietnameseChars(wordVal)) {
      // User typed Vietnamese in word box -> translate VI -> EN into word box & keep VI in meaning box
      const enWord = await fetchTranslation(wordVal, 'vi', 'en');
      if (wordInput) wordInput.value = enWord;
      if (meaningInput && !meaningVal) meaningInput.value = wordVal;
    } else {
      // Standard EN -> VI
      const viMeaning = await fetchTranslation(wordVal, 'en', 'vi');
      if (meaningInput) meaningInput.value = viMeaning;
    }
    if (status) {
      status.style.color = '#059669';
      status.textContent = 'Đã dịch xong. Bạn có thể chỉnh sửa trước khi lưu.';
    }
  } catch (error) {
    if (status) {
      status.style.color = '#dc2626';
      status.textContent = error.message || 'Không thể dịch từ này.';
    }
  }
}
window.translateMiniNotebookWord = translateMiniNotebookWord;

function saveMiniNotebookWord() {
  const wordInput = document.getElementById('miniNotebookWord');
  const meaningInput = document.getElementById('miniNotebookMeaning');
  const status = document.getElementById('miniNotebookStatus');
  const word = wordInput ? wordInput.value.trim() : '';
  const meaning = meaningInput ? meaningInput.value.trim() : '';
  if (!word || !meaning) {
    if (status) {
      status.style.color = '#dc2626';
      status.textContent = 'Cần có từ và nghĩa tiếng Việt trước khi lưu.';
    }
    return;
  }

  const entries = getMiniNotebookEntries();
  const existing = entries.find(entry => String(entry.word).toLowerCase() === word.toLowerCase());
  if (existing) {
    existing.meaning = meaning;
    existing.updatedAt = Date.now();
  } else {
    entries.unshift({ id: String(Date.now()), word, meaning, createdAt: Date.now() });
  }
  try {
    localStorage.setItem(getMiniNotebookStorageKey(), JSON.stringify(entries));
    if (status) {
      status.style.color = '#059669';
      status.textContent = 'Đã lưu vào sổ tay mini.';
    }
    renderMiniNotebookList();
    if (typeof markPersonalStudyDirty === 'function') markPersonalStudyDirty();
    if (typeof pushPersonalStudyDataToSupabase === 'function') pushPersonalStudyDataToSupabase();
  } catch (error) {
    console.error('Không thể lưu sổ tay mini:', error);
    if (status) {
      status.style.color = '#dc2626';
      status.textContent = 'Không thể lưu sổ tay. Vui lòng kiểm tra dung lượng trình duyệt.';
    }
  }
}
window.saveMiniNotebookWord = saveMiniNotebookWord;

function removeMiniNotebookWord(id) {
  const entries = getMiniNotebookEntries().filter(entry => String(entry.id) !== String(id));
  try {
    localStorage.setItem(getMiniNotebookStorageKey(), JSON.stringify(entries));
    renderMiniNotebookList();
    if (typeof markPersonalStudyDirty === 'function') markPersonalStudyDirty();
    if (typeof pushPersonalStudyDataToSupabase === 'function') pushPersonalStudyDataToSupabase();
  } catch (error) {
    console.error('Không thể cập nhật sổ tay mini:', error);
  }
}
window.removeMiniNotebookWord = removeMiniNotebookWord;

function getPersonalDirtyKey(email) {
  return `enotes_personal_dirty_${encodeURIComponent(String(email || '').trim().toLowerCase())}`;
}

function markPersonalStudyDirty() {
  if (!state.user || !state.user.email) return;
  try { localStorage.setItem(getPersonalDirtyKey(state.user.email), '1'); } catch (e) {}
}

async function pushPersonalStudyDataToSupabase() {
  if (typeof supabaseClient === 'undefined' || !supabaseClient || !state.user || !state.user.email) return;
  const email = state.user.email.trim().toLowerCase();
  const notebook = getMiniNotebookEntries();
  const hlPrefix = `enotes_highlights_${encodeURIComponent(email)}_s_`;
  const allHighlights = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(hlPrefix)) {
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(parsed) && parsed.length > 0) {
          allHighlights[k] = parsed;
        }
      } catch (e) {}
    }
  }
  try {
    const { error } = await supabaseClient.from('users').upsert({
      email,
      id: state.user.sub || '',
      name: state.user.name || email.split('@')[0],
      avatar: state.user.picture || '',
      friend_code: typeof getOrCreateFriendCode === 'function' ? getOrCreateFriendCode(state.user) : '',
      mini_notebook: notebook,
      highlights: allHighlights,
      updated_at: new Date().toISOString()
    }, { onConflict: 'email' });
    if (error) {
      console.warn('Push mini_notebook/highlights error:', error.message || error);
    } else {
      try { localStorage.removeItem(getPersonalDirtyKey(email)); } catch (e) {}
    }
  } catch (err) {
    console.warn('Push mini_notebook/highlights error:', err);
  }
}

async function pullPersonalStudyDataFromSupabase() {
  if (typeof supabaseClient === 'undefined' || !supabaseClient || !state.user || !state.user.email) return;
  const email = state.user.email.trim().toLowerCase();
  try {
    if (localStorage.getItem(getPersonalDirtyKey(email)) === '1') {
      await pushPersonalStudyDataToSupabase();
      return;
    }

    const { data, error } = await supabaseClient
      .from('users')
      .select('mini_notebook, highlights')
      .eq('email', email)
      .limit(1);
    if (error || !data || !data[0]) return;
    const row = data[0];

    if (Array.isArray(row.mini_notebook)) {
      const sorted = [...row.mini_notebook].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const nextJson = JSON.stringify(sorted);
      const prevJson = localStorage.getItem(getMiniNotebookStorageKey()) || '[]';
      if (nextJson !== prevJson) {
        localStorage.setItem(getMiniNotebookStorageKey(), nextJson);
        renderMiniNotebookList();
      }
    }

    if (row.highlights && typeof row.highlights === 'object') {
      const hlPrefix = `enotes_highlights_${encodeURIComponent(email)}_s_`;
      let highlightsChanged = false;

      // Remove local highlight keys that were cleared on cloud
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(hlPrefix) && !(k in row.highlights)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach(k => {
        localStorage.removeItem(k);
        highlightsChanged = true;
      });

      Object.entries(row.highlights).forEach(([k, v]) => {
        if (k.startsWith(hlPrefix) && Array.isArray(v)) {
          const nextJson = JSON.stringify(v);
          if ((localStorage.getItem(k) || '[]') !== nextJson) {
            localStorage.setItem(k, nextJson);
            highlightsChanged = true;
          }
        }
      });

      if (highlightsChanged) {
        // Re-sync DOM highlight marks cleanly
        document.querySelectorAll('mark.enotes-user-highlight').forEach(unwrapHighlightMark);
        applySavedHighlightsForSession();
      }
    }
  } catch (err) {
    console.warn('Pull mini_notebook/highlights error:', err);
  }
}

// ---- Quick Translate Popover (Separated from Save Notebook) ----
function positionFloatingBox(boxEl, bounds) {
  if (!boxEl || !bounds) return;
  const w = boxEl.offsetWidth || 280;
  const h = boxEl.offsetHeight || 120;
  const left = Math.max(8, Math.min(bounds.left, window.innerWidth - w - 8));
  let top = bounds.bottom + 8;
  if (top + h > window.innerHeight - 8) {
    top = Math.max(8, bounds.top - h - 8);
  }
  boxEl.style.left = `${left}px`;
  boxEl.style.top = `${top}px`;
}

function closeQuickTranslatePopover() {
  const pop = document.getElementById('quickTranslatePopover');
  if (pop) pop.style.display = 'none';
}
window.closeQuickTranslatePopover = closeQuickTranslatePopover;

async function quickTranslateSelection() {
  const action = document.getElementById('miniNotebookSelectionAction');
  const pop = document.getElementById('quickTranslatePopover');
  const wordEl = document.getElementById('qtWordText');
  const resultEl = document.getElementById('qtResultText');
  const speakBtn = document.getElementById('btnQtSpeak');
  const text = (miniNotebookSelectedText || '').trim();
  if (action) action.style.display = 'none';
  if (!text || !pop) return;

  quickTranslateCachedWord = text;
  quickTranslateCachedMeaning = '';
  if (wordEl) wordEl.textContent = text;
  if (resultEl) {
    resultEl.style.color = 'var(--text-secondary)';
    resultEl.textContent = 'Đang dịch...';
  }
  if (speakBtn) {
    speakBtn.onclick = (e) => {
      e.stopPropagation();
      speakWord(text);
    };
  }

  pop.style.display = 'block';
  positionFloatingBox(pop, miniNotebookLastBounds);

  try {
    const { translated } = await fetchAutoTranslation(text);
    quickTranslateCachedMeaning = translated;
    if (resultEl) {
      resultEl.style.color = 'var(--text-primary)';
      resultEl.textContent = translated;
    }
    positionFloatingBox(pop, miniNotebookLastBounds);
  } catch (error) {
    if (resultEl) {
      resultEl.style.color = '#dc2626';
      resultEl.textContent = error.message || 'Không thể dịch đoạn chữ này.';
    }
  }
}
window.quickTranslateSelection = quickTranslateSelection;

function saveQuickTranslateToNotebook() {
  closeQuickTranslatePopover();
  const wordInput = document.getElementById('miniNotebookWord');
  const meaningInput = document.getElementById('miniNotebookMeaning');
  const status = document.getElementById('miniNotebookStatus');
  toggleMiniNotebook(true);
  if (wordInput && quickTranslateCachedWord) wordInput.value = quickTranslateCachedWord;
  if (meaningInput) meaningInput.value = quickTranslateCachedMeaning || '';
  if (status) {
    status.style.color = 'var(--text-secondary)';
    status.textContent = quickTranslateCachedMeaning ? 'Đã điền nghĩa từ bản dịch, bấm Lưu vào sổ tay.' : '';
  }
  if (meaningInput && !quickTranslateCachedMeaning) meaningInput.focus();
}
window.saveQuickTranslateToNotebook = saveQuickTranslateToNotebook;

function openMiniNotebookForSelection(shouldTranslate = false) {
  const action = document.getElementById('miniNotebookSelectionAction');
  const wordInput = document.getElementById('miniNotebookWord');
  const meaningInput = document.getElementById('miniNotebookMeaning');
  const status = document.getElementById('miniNotebookStatus');
  if (action) action.style.display = 'none';
  closeQuickTranslatePopover();
  toggleMiniNotebook(true);
  if (wordInput && miniNotebookSelectedText) {
    wordInput.value = miniNotebookSelectedText;
    if (meaningInput) meaningInput.value = '';
    if (status) status.textContent = '';
    if (shouldTranslate) {
      translateMiniNotebookWord();
    } else if (meaningInput) {
      meaningInput.focus();
    }
  }
}
window.openMiniNotebookForSelection = openMiniNotebookForSelection;

// ---- Text Highlighting / Bôi đen Engine (Persistent per User & Session) ----
function getHighlightsStorageKey() {
  const email = (state.user && state.user.email ? state.user.email : 'guest').toLowerCase();
  const sid = state.currentSessionId || 'global';
  return `enotes_highlights_${encodeURIComponent(email)}_s_${sid}`;
}

function getSavedHighlights() {
  try {
    const raw = localStorage.getItem(getHighlightsStorageKey());
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveHighlightsList(list) {
  try {
    localStorage.setItem(getHighlightsStorageKey(), JSON.stringify(list));
    if (typeof markPersonalStudyDirty === 'function') markPersonalStudyDirty();
    if (typeof pushPersonalStudyDataToSupabase === 'function') pushPersonalStudyDataToSupabase();
  } catch (e) {}
}

function isHighlightableTextNode(node) {
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.nodeValue || !node.nodeValue.trim()) return false;
  const parent = node.parentElement;
  if (!parent) return false;
  if (parent.closest('button, input, textarea, select, script, style, .settings-dropdown-menu, #miniNotebookSelectionAction, #quickTranslatePopover, #miniNotebookPanel')) {
    return false;
  }
  return !!parent.closest('.content-body, #searchResultsList, .home-container');
}

function unwrapHighlightMark(markEl) {
  if (!markEl || !markEl.parentNode) return;
  const parent = markEl.parentNode;
  while (markEl.firstChild) {
    parent.insertBefore(markEl.firstChild, markEl);
  }
  parent.removeChild(markEl);
  parent.normalize();
}

function removeHighlightById(hlId) {
  if (!hlId) return;
  document.querySelectorAll(`mark.enotes-user-highlight[data-hl-id="${CSS.escape(String(hlId))}"]`).forEach(unwrapHighlightMark);
  const next = getSavedHighlights().filter(item => String(item.id) !== String(hlId));
  saveHighlightsList(next);
}

function wrapTextNodesInRange(range, hlId) {
  if (!range || range.collapsed) return false;
  const container = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
    ? range.commonAncestorContainer.parentNode
    : range.commonAncestorContainer;
  if (!container) return false;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  const targets = [];
  let node;
  while ((node = walker.nextNode())) {
    if (!isHighlightableTextNode(node)) continue;
    if (node.parentElement && node.parentElement.closest('mark.enotes-user-highlight')) continue;
    if (typeof range.intersectsNode === 'function' && !range.intersectsNode(node)) continue;
    const startOffset = (node === range.startContainer) ? range.startOffset : 0;
    const endOffset = (node === range.endContainer) ? range.endOffset : node.nodeValue.length;
    if (endOffset > startOffset) {
      targets.push({ node, startOffset, endOffset });
    }
  }

  if (targets.length === 0) return false;
  targets.forEach(({ node: tNode, startOffset, endOffset }) => {
    const val = tNode.nodeValue;
    const before = val.slice(0, startOffset);
    const middle = val.slice(startOffset, endOffset);
    const after = val.slice(endOffset);
    if (!middle.trim()) return;

    const mark = document.createElement('mark');
    mark.className = 'enotes-user-highlight';
    mark.dataset.hlId = hlId;
    mark.textContent = middle;

    const frag = document.createDocumentFragment();
    if (before) frag.appendChild(document.createTextNode(before));
    frag.appendChild(mark);
    if (after) frag.appendChild(document.createTextNode(after));
    tNode.parentNode.replaceChild(frag, tNode);
  });
  return true;
}

function applySavedHighlightsForSession() {
  const list = getSavedHighlights();
  if (!list.length) return;
  const roots = [document.querySelector('.content-body'), document.getElementById('searchResultsList')].filter(Boolean);
  if (!roots.length) return;

  list.forEach(item => {
    if (!item || !item.text || !item.id) return;
    if (document.querySelector(`mark.enotes-user-highlight[data-hl-id="${CSS.escape(String(item.id))}"]`)) return;

    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let node;
      let matched = false;
      while ((node = walker.nextNode())) {
        if (!isHighlightableTextNode(node)) continue;
        if (node.parentElement && node.parentElement.closest('mark.enotes-user-highlight')) continue;
        const val = node.nodeValue;
        const idx = val.indexOf(item.text);
        if (idx === -1) continue;
        const beforeSlice = val.slice(Math.max(0, idx - 14), idx);
        const afterSlice = val.slice(idx + item.text.length, idx + item.text.length + 14);
        const ctxMatch = (!item.prefix || beforeSlice.endsWith(item.prefix.slice(-Math.min(item.prefix.length, beforeSlice.length))))
          && (!item.suffix || afterSlice.startsWith(item.suffix.slice(0, Math.min(item.suffix.length, afterSlice.length))));
        if (!ctxMatch && val !== item.text) continue;

        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + item.text.length);
        wrapTextNodesInRange(r, item.id);
        matched = true;
        break;
      }
      if (matched) break;
    }
  });
}

function toggleHighlightSelection() {
  const action = document.getElementById('miniNotebookSelectionAction');
  if (action) action.style.display = 'none';

  // Case 1: Removing an existing highlight
  if (activeHighlightMarkId) {
    removeHighlightById(activeHighlightMarkId);
    activeHighlightMarkId = null;
    window.getSelection()?.removeAllRanges();
    return;
  }

  // Case 2: Adding a new highlight from saved/current selection range
  let range = miniNotebookLastRange;
  const sel = window.getSelection();
  if ((!range || range.collapsed) && sel && sel.rangeCount > 0) {
    range = sel.getRangeAt(0).cloneRange();
  }
  if (!range || range.collapsed) return;

  const text = range.toString().trim();
  if (!text || text.length > 400) return;

  let prefix = '';
  let suffix = '';
  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    const startStr = range.startContainer.nodeValue || '';
    prefix = startStr.slice(Math.max(0, range.startOffset - 14), range.startOffset);
  }
  if (range.endContainer.nodeType === Node.TEXT_NODE) {
    const endStr = range.endContainer.nodeValue || '';
    suffix = endStr.slice(range.endOffset, range.endOffset + 14);
  }

  const hlId = `hl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ok = wrapTextNodesInRange(range, hlId);
  if (ok) {
    const list = getSavedHighlights();
    list.push({ id: hlId, text, prefix, suffix, createdAt: Date.now() });
    saveHighlightsList(list);
  }
  miniNotebookLastRange = null;
  sel?.removeAllRanges();
}
window.toggleHighlightSelection = toggleHighlightSelection;

function setHighlightButtonMode(isRemoveMode) {
  const btn = document.getElementById('btnSelectionHighlight');
  const lbl = document.getElementById('btnSelectionHighlightLabel');
  if (btn) btn.classList.toggle('is-remove', !!isRemoveMode);
  if (lbl) lbl.textContent = isRemoveMode ? 'Bỏ bôi' : 'Bôi đen';
}

function showSelectionToolbarAt(bounds) {
  const action = document.getElementById('miniNotebookSelectionAction');
  if (!action || !bounds) return;
  action.style.display = 'flex';
  positionFloatingBox(action, bounds);
}

function updateMiniNotebookSelectionAction(event) {
  const action = document.getElementById('miniNotebookSelectionAction');
  if (!action) return;
  const target = event ? event.target : null;
  if (target && typeof target.closest === 'function') {
    if (target.closest('#miniNotebookSelectionAction, #quickTranslatePopover')) return;
    if (target.closest('#miniNotebookPanel, #miniNotebookFab, input, textarea, select, button')) {
      action.style.display = 'none';
      return;
    }
  }

  const selection = window.getSelection();
  const selectedText = selection ? selection.toString().trim() : '';

  // Guard: if the selection anchor is inside the Mini Notebook panel, suppress toolbar
  if (selectedText && selection && selection.anchorNode) {
    const anchorEl = selection.anchorNode.nodeType === Node.TEXT_NODE
      ? selection.anchorNode.parentElement
      : selection.anchorNode;
    if (anchorEl && typeof anchorEl.closest === 'function' && anchorEl.closest('#miniNotebookPanel')) {
      action.style.display = 'none';
      return;
    }
  }

  // Allow clicking directly on an existing highlight to translate / save / unhighlight it
  if (!selectedText && target && typeof target.closest === 'function') {
    const clickedMark = target.closest('mark.enotes-user-highlight');
    if (clickedMark) {
      activeHighlightMarkId = clickedMark.dataset.hlId || null;
      miniNotebookSelectedText = clickedMark.textContent.trim();
      miniNotebookLastBounds = clickedMark.getBoundingClientRect();
      miniNotebookLastRange = null;
      setHighlightButtonMode(true);
      showSelectionToolbarAt(miniNotebookLastBounds);
      return;
    }
  }

  if (!selectedText || selectedText.length > 300 || !selection || selection.rangeCount === 0) {
    action.style.display = 'none';
    activeHighlightMarkId = null;
    return;
  }

  const range = selection.getRangeAt(0);
  const startNode = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
  // Guard: if range starts inside Mini Notebook panel, suppress toolbar
  if (startNode && typeof startNode.closest === 'function' && startNode.closest('#miniNotebookPanel')) {
    action.style.display = 'none';
    return;
  }
  const existingMark = startNode && typeof startNode.closest === 'function' ? startNode.closest('mark.enotes-user-highlight') : null;

  activeHighlightMarkId = existingMark ? (existingMark.dataset.hlId || null) : null;
  miniNotebookSelectedText = selectedText;
  miniNotebookLastRange = range.cloneRange();
  miniNotebookLastBounds = range.getBoundingClientRect();

  setHighlightButtonMode(!!activeHighlightMarkId);
  showSelectionToolbarAt(miniNotebookLastBounds);
}

let selectionDebounceTimer = null;
const miniNotebookSelectionAction = document.getElementById('miniNotebookSelectionAction');
miniNotebookSelectionAction?.addEventListener('mousedown', event => event.preventDefault());
document.getElementById('quickTranslatePopover')?.addEventListener('mousedown', event => event.stopPropagation());

document.addEventListener('mouseup', (event) => {
  setTimeout(() => updateMiniNotebookSelectionAction(event), 10);
});
document.addEventListener('touchend', (event) => {
  setTimeout(() => updateMiniNotebookSelectionAction(event), 180);
});
document.addEventListener('selectionchange', () => {
  clearTimeout(selectionDebounceTimer);
  selectionDebounceTimer = setTimeout(() => {
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) {
      const anchorEl = sel.anchorNode && (sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode);
      if (anchorEl && typeof anchorEl.closest === 'function' && anchorEl.closest('#miniNotebookPanel')) return;
      updateMiniNotebookSelectionAction({ target: anchorEl });
    }
  }, 160);
});
document.addEventListener('mousedown', (event) => {
  const target = event.target;
  if (target && typeof target.closest === 'function') {
    if (!target.closest('#quickTranslatePopover, #miniNotebookSelectionAction')) {
      closeQuickTranslatePopover();
    }
  }
});
document.addEventListener('keyup', event => {
  if (event.shiftKey || (event.key && event.key.startsWith('Arrow'))) updateMiniNotebookSelectionAction(event);
});
renderMiniNotebookList();
applySavedHighlightsForSession();

// ==========================================================================
// Standalone Bidirectional Dictionary Modal (Việt <-> Anh)
// ==========================================================================
let dictDirection = 'auto'; // 'auto' | 'en|vi' | 'vi|en'
let lastDictResult = null; // { word, meaning }

function getDictHistory() {
  try {
    const raw = localStorage.getItem('enotes_dict_history');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function addDictHistory(query) {
  const q = String(query || '').trim();
  if (!q) return;
  const list = getDictHistory().filter(item => item.toLowerCase() !== q.toLowerCase());
  list.unshift(q);
  try {
    localStorage.setItem('enotes_dict_history', JSON.stringify(list.slice(0, 8)));
  } catch (e) {}
  renderDictHistoryChips();
}

function renderDictHistoryChips() {
  const wrap = document.getElementById('dictHistoryChips');
  if (!wrap) return;
  const list = getDictHistory();
  if (list.length === 0) {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }
  wrap.style.display = 'flex';
  wrap.innerHTML = `<span style="font-size: 11px; color: var(--text-muted); font-weight: 600;">Gần đây:</span>` +
    list.map(w => `<button type="button" class="dict-history-chip" onclick="runDictionaryLookup('${escapeJsString(w)}')">${escapeHtml(w)}</button>`).join('');
}

function setDictionaryDirection(dir) {
  dictDirection = ['auto', 'en|vi', 'vi|en'].includes(dir) ? dir : 'auto';
  document.querySelectorAll('#dictDirPills .dict-dir-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.dir === dictDirection);
  });
}
window.setDictionaryDirection = setDictionaryDirection;

function openDictionaryModal(initialWord = '') {
  const modal = document.getElementById('modalDictionary');
  if (!modal) return;
  if (el.appSidebar) el.appSidebar.classList.remove('mobile-open');
  if (el.sidebarBackdrop) el.sidebarBackdrop.classList.remove('active');
  renderDictHistoryChips();
  openModal(modal);
  const input = document.getElementById('dictSearchInput');
  if (input) {
    if (initialWord) input.value = initialWord;
    setTimeout(() => input.focus(), 60);
  }
  if (initialWord) runDictionaryLookup(initialWord);
}
window.openDictionaryModal = openDictionaryModal;

function saveDictResultToMiniNotebook() {
  if (!lastDictResult || !lastDictResult.word || !lastDictResult.meaning) return;
  const wordInput = document.getElementById('miniNotebookWord');
  const meaningInput = document.getElementById('miniNotebookMeaning');
  if (wordInput) wordInput.value = lastDictResult.word;
  if (meaningInput) meaningInput.value = lastDictResult.meaning;
  saveMiniNotebookWord();
  const btn = document.getElementById('btnDictSaveNotebook');
  if (btn) {
    btn.textContent = '✓ Đã lưu vào Sổ tay';
    btn.disabled = true;
  }
}
window.saveDictResultToMiniNotebook = saveDictResultToMiniNotebook;

async function runDictionaryLookup(queryOverride = null, forceDir = null) {
  const input = document.getElementById('dictSearchInput');
  const body = document.getElementById('dictResultBody');
  const btn = document.getElementById('btnRunDictSearch');
  if (!body) return;

  const rawQuery = (queryOverride !== null ? String(queryOverride) : (input ? input.value : '')).trim();
  if (!rawQuery) {
    body.innerHTML = `<div class="dict-empty-hint">Vui lòng nhập từ tiếng Anh hoặc tiếng Việt cần tra cứu.</div>`;
    return;
  }
  if (input && queryOverride !== null) input.value = rawQuery;
  addDictHistory(rawQuery);

  const effectiveDir = forceDir || (
    dictDirection === 'auto'
      ? (typeof hasVietnameseChars === 'function' && hasVietnameseChars(rawQuery) ? 'vi|en' : 'en|vi')
      : dictDirection
  );
  const isViToEn = effectiveDir === 'vi|en';

  if (btn) btn.disabled = true;
  body.innerHTML = `<div class="dict-empty-hint">⏳ Đang tra cứu từ điển (${isViToEn ? 'Việt → Anh' : 'Anh → Việt'})...</div>`;

  try {
    const transRes = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(rawQuery)}&langpair=${effectiveDir}`)
      .then(r => r.ok ? r.json() : null)
      .catch(() => null);

    const primaryTrans = transRes && transRes.responseData && transRes.responseData.translatedText
      ? String(transRes.responseData.translatedText).trim()
      : '';
    const cleanPrimary = primaryTrans && !primaryTrans.toLowerCase().includes('warning:') && !primaryTrans.toLowerCase().includes('mymemory')
      ? primaryTrans.replace(/[.!?]+$/g, '').trim()
      : '';

    const altSet = new Set();
    if (transRes && Array.isArray(transRes.matches)) {
      transRes.matches.forEach(m => {
        const t = m && m.translation ? String(m.translation).replace(/[.!?]+$/g, '').trim() : '';
        if (t && t.toLowerCase() !== cleanPrimary.toLowerCase() && t.toLowerCase() !== rawQuery.toLowerCase() && !t.toLowerCase().includes('mymemory')) {
          altSet.add(t);
        }
      });
    }
    const alternatives = Array.from(altSet).slice(0, 5);

    const englishHeadword = isViToEn ? (cleanPrimary || '') : rawQuery;
    const cleanEn = englishHeadword.toLowerCase().trim();

    let dictEntries = null;
    let wordForms = [];
    if (cleanEn && !hasVietnameseChars(cleanEn)) {
      const [dRes, wfRes] = await Promise.all([
        fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanEn)}`)
          .then(r => r.ok ? r.json() : null)
          .catch(() => null),
        typeof fetchWordForms === 'function' ? fetchWordForms(cleanEn).catch(() => []) : Promise.resolve([])
      ]);
      if (Array.isArray(dRes) && dRes.length > 0) dictEntries = dRes;
      if (Array.isArray(wfRes)) wordForms = wfRes;
    }

    const entry = dictEntries ? dictEntries[0] : null;
    let ipa = entry ? (entry.phonetic || '') : '';
    if (!ipa && entry && Array.isArray(entry.phonetics)) {
      const pText = entry.phonetics.find(p => p.text);
      if (pText) ipa = pText.text;
    }

    const nbWord = isViToEn ? (cleanPrimary || rawQuery) : rawQuery;
    const nbMeaning = isViToEn ? rawQuery : (cleanPrimary || '');
    lastDictResult = (nbWord && nbMeaning) ? { word: nbWord, meaning: nbMeaning } : null;

    const dirBadge = isViToEn ? 'Việt → Anh' : 'Anh → Việt';
    const speakTarget = cleanEn || rawQuery;

    const meaningsHtml = entry && Array.isArray(entry.meanings)
      ? entry.meanings.slice(0, 3).map(m => `
          <div class="dict-def-group">
            <span class="dict-pos-label">${escapeHtml(m.partOfSpeech || '')}</span>
            <ol class="dict-def-list">
              ${(m.definitions || []).slice(0, 3).map(d => `
                <li>
                  <div>${escapeHtml(d.definition || '')}</div>
                  ${d.example ? `
                    <div class="dict-example-line">
                      <span>"${escapeHtml(d.example)}"</span>
                      <button type="button" class="audio-accent-btn" onclick="speakWord('${escapeJsString(d.example)}')" title="Nghe ví dụ">${UI_SPEAKER_SVG}<span>Nghe</span></button>
                    </div>
                  ` : ''}
                </li>
              `).join('')}
            </ol>
          </div>
        `).join('')
      : '';

    const wfHtml = wordForms.length > 0
      ? `<div style="display: flex; flex-wrap: wrap; gap: 6px;">
          ${wordForms.map(f => `<span class="wf-pos-badge ${getWfPosClass(f.pos)}" style="padding: 3px 9px; font-size: 11.5px;">${escapeHtml(f.pos)}: ${escapeHtml(f.word)}</span>`).join('')}
         </div>`
      : '';

    const altHtml = alternatives.length > 0
      ? `<div class="dict-alt-row">
          <span style="font-size: 11.5px; color: var(--text-muted); align-self: center;">Gợi ý khác:</span>
          ${alternatives.map(alt => isViToEn
            ? `<button type="button" class="dict-alt-chip" onclick="runDictionaryLookup('${escapeJsString(alt)}', 'en|vi')" title="Tra chi tiết từ '${escapeHtml(alt)}'">${escapeHtml(alt)}</button>`
            : `<span class="dict-alt-chip" style="cursor: default;">${escapeHtml(alt)}</span>`
          ).join('')}
         </div>`
      : '';

    body.innerHTML = `
      <div class="dict-result-card">
        <div class="dict-head-row">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span class="dict-headword">${escapeHtml(isViToEn ? (cleanPrimary || rawQuery) : rawQuery)}</span>
              <span class="ex-type-badge">${dirBadge}</span>
            </div>
            ${ipa ? `<div class="dict-ipa">${escapeHtml(ipa)}</div>` : ''}
          </div>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            ${!hasVietnameseChars(speakTarget) ? `
              <button type="button" class="audio-accent-btn" onclick="speakWord('${escapeJsString(speakTarget)}', 'en-US')">${UI_SPEAKER_SVG}<span>US</span></button>
              <button type="button" class="audio-accent-btn" onclick="speakWord('${escapeJsString(speakTarget)}', 'en-GB')">${UI_SPEAKER_SVG}<span>UK</span></button>
            ` : ''}
            ${lastDictResult ? `
              <button type="button" class="btn btn-secondary btn-sm" id="btnDictSaveNotebook" onclick="saveDictResultToMiniNotebook()">💾 Lưu sổ tay</button>
            ` : ''}
          </div>
        </div>

        <div class="dict-meaning-box">
          <div style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; margin-bottom: 3px;">
            ${isViToEn ? `Từ tiếng Việt: "${escapeHtml(rawQuery)}"` : 'Nghĩa tiếng Việt'}
          </div>
          <div class="dict-meaning-main">${escapeHtml(cleanPrimary || 'Không tìm thấy bản dịch trực tiếp')}</div>
          ${altHtml}
        </div>

        ${wfHtml}
        ${meaningsHtml}
      </div>
    `;
  } catch (err) {
    body.innerHTML = `<div class="dict-empty-hint" style="color: #dc2626;">Lỗi tra cứu từ điển: ${escapeHtml(err.message || err)}</div>`;
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.runDictionaryLookup = runDictionaryLookup;

document.getElementById('dictSearchInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runDictionaryLookup();
  }
});
