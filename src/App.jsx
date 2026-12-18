import LearnAcademy from './LearnAcademy.jsx';
import BoardThemesModule from './BoardThemesModule.jsx';
import { ChessPiece2D } from './ChessPieces2D';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom'; import OpenSourceLicensesModal from './OpenSourceLicensesModal.jsx'; import { CountryFlag, normalizeCountryLabel } from './countryFlags.jsx'; import { Chess } from 'chess.js'; import { restoreOnlineGame } from './online-game-state.js'; import { io } from 'socket.io-client'; import { AuthModals } from './AuthModals';
import { auth, saveUserProfileToCloud, loadUserProfileFromCloud, signOutFirebaseUser } from './firebaseClient'; import { initAdMob, showBanner, moveBannerToTop, restoreBannerToBottom, showInterstitial, hasAdPrivacyOptions, openAdPrivacyOptions } from './admob.js'; import {   ArrowLeft, ArrowRight, Bot, Brain, Check, CheckCircle2, Flame, House, UserRound,   ChevronDown, ChevronRight, CircleHelp, Clock3, Copy, Crown, Download,   Flag, Gem, Handshake, History, Lightbulb, Menu, MessageCircle, Minus, Moon, Plus, RotateCcw, GraduationCap,   Settings, Shield, ShieldCheck, Sparkles, Sun, Swords, Target, Trophy, Undo2, Users, Volume2, VolumeX, Wifi, X, Zap } from 'lucide-react'; import { bestMove, stopEngine } from './stockfish.js'; import { boardThemes, pieceThemes, dailyPuzzle } from './data.js'; import { Capacitor } from '@capacitor/core'; import { showRewardedAd } from './admob.js'; import { INITIAL_ARENA_RATING, ARENA_RATING_SYSTEM, ELO_K_FACTOR, getRatingDivision, getRatingTitleProgress, normalizeLegacyGender, RATING_TITLE_STAGES } from '../shared/progression.js'; import { calculateMaterialDifference, materialAdvantageForColor } from '../shared/chess-material.js';  function createOnlineMoveEventId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

const API = (import.meta.env.VITE_MULTIPLAYER_URL || (import.meta.env.DEV ? 'http://localhost:3001' : '')).replace(/\/+$/, ''); const SESSION_KEY = 'chessknockz.session'; const DEFAULT_PROFILE = {   name: 'Guest Player', rating: INITIAL_ARENA_RATING, peakRating: INITIAL_ARENA_RATING, wins: 0, losses: 0, draws: 0, gems: 0,   puzzlesSolved: 0, completedPuzzles: [], unlockedThemes: ['classic'], theme: 'classic', unlockedPieceThemes: ['classic'], pieceTheme: 'classic',   legacyGender: 'male', darkMode: false, sound: true, musicEnabled: true, musicVolume: 18, showMoveHints: true, streak: 0, lastActive: '', history: [] }; const TIME_CONTROLS = [   { id: '1+0', label: 'Bullet', seconds: 60, increment: 0 },   { id: '3+2', label: 'Blitz', seconds: 180, increment: 2 },   { id: '5+0', label: 'Rapid', seconds: 300, increment: 0 },   { id: '10+0', label: 'Rapid', seconds: 600, increment: 0 },   { id: '15+10', label: 'Classical', seconds: 900, increment: 10 } ];

// Short-lived in-memory cache avoids re-downloading standings on repeated tab visits.
const leaderboardResponseCache = new Map();

function isNonGuestPlayer(player) {
  if (!player || typeof player !== 'object') return false;
  if (player.isGuest === true || player.guest === true) return false;
  const accountType = String(player.accountType || player.authType || '').trim().toLowerCase();
  if (accountType === 'email' || accountType === 'firebase') return true;
  if (accountType) return false;
  // Safe fallback for older API payloads; unknown records are not ranked.
  return Boolean(player.passwordHash || player.firebaseUid);
}

function sanitizeLeaderboard(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(isNonGuestPlayer)
    .map((player, index) => ({ ...player, rank: Number.isInteger(Number(player.rank)) && Number(player.rank) > 0 ? Number(player.rank) : index + 1 }));
}

const puzzleSyncStorageKey = playerId => `chessknockz.pendingPuzzleSync.v1.${String(playerId || 'unknown')}`;
function readPendingPuzzleIds(playerId) {
  try {
    const value = JSON.parse(localStorage.getItem(puzzleSyncStorageKey(playerId)) || '[]');
    return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))] : [];
  } catch { return []; }
}
function writePendingPuzzleIds(playerId, ids) {
  try { localStorage.setItem(puzzleSyncStorageKey(playerId), JSON.stringify([...new Set(ids)])); }
  catch (error) { console.warn('Could not persist pending puzzle progress:', error); }
}

function stripLegacyXpFields(profileValue) {
  if (!profileValue || typeof profileValue !== 'object' || Array.isArray(profileValue)) return {};
  const {
    practiceXp: _practiceXp, aiRewardDate: _aiRewardDate, aiRewardGames: _aiRewardGames,
    streakRewardMilestones: _streakRewardMilestones, rankedXp: _rankedXp,
    rankedRewardDate: _rankedRewardDate, rankedRewardGames: _rankedRewardGames,
    ...cleanProfile
  } = profileValue;
  if (Array.isArray(cleanProfile.history)) {
    cleanProfile.history = cleanProfile.history.map(item => {
      if (!item || typeof item !== 'object') return item;
      const { xpAwarded: _xpAwarded, rankedXpAward: _rankedXpAward, ...cleanItem } = item;
      return cleanItem;
    });
  }
  return cleanProfile;
}

function readProfile() {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!session || typeof session !== 'object') return DEFAULT_PROFILE;
    const playerId = String(session.playerId || session.player?.id || '');
    const registered = ['email', 'firebase'].includes(session.accountType) && playerId;
    const saved = JSON.parse(localStorage.getItem(registered ? `chessknockz.account.${playerId}` : 'chessknockz.profile') || 'null');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { ...DEFAULT_PROFILE, name: session.player?.name || 'Guest Player' };
    const { completedLessons: _retiredLessons, practiceXp: _retiredPracticeXp, aiRewardDate: _retiredAiRewardDate, aiRewardGames: _retiredAiRewardGames, streakRewardMilestones: _retiredStreakXpMilestones, ...savedProfile } = saved;
    const savedRating = Number(savedProfile.rating);
    const rating = Number.isFinite(savedRating) ? Math.max(100, savedRating) : INITIAL_ARENA_RATING;
    const savedPeak = Number(savedProfile.peakRating);
    return { ...DEFAULT_PROFILE, ...savedProfile, rating, peakRating: Math.max(rating, Number.isFinite(savedPeak) ? savedPeak : rating), completedPuzzles: Array.isArray(saved.completedPuzzles) ? saved.completedPuzzles : [], unlockedThemes: Array.isArray(saved.unlockedThemes) ? saved.unlockedThemes : ['classic'], history: Array.isArray(saved.history) ? saved.history.map(item => { if (!item || typeof item !== 'object') return item; const { xpAwarded: _oldXpAward, rankedXpAward: _oldRankedXpAward, ...cleanItem } = item; return cleanItem; }) : [] };
  } catch { return DEFAULT_PROFILE; }
}  function readSession() {   try {     const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');     return value && typeof value.deviceKey === 'string' ? value : null;   } catch { return null; } }  function createDeviceKey() {   if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();   const bytes = new Uint8Array(24);   if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);   return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('') || `${Date.now()}-${Math.random()}-${Math.random()}`; }  const CHESS_SOUND_FILES = {
  move: { src: '/sounds/sfxmint-chess-06.wav', volume: 0.56 },
  capture: { src: '/sounds/sfxmint-chess-capture-single.wav', volume: 0.64 },
  castle: { src: '/sounds/sfxmint-chess-06.wav', volume: 0.56 },
  promotion: { src: '/sounds/sfxmint-chess-10.wav', volume: 0.64 },
  check: { src: '/sounds/sfxmint-chess-10.wav', volume: 0.52 },
  doubleAttack: { src: '/sounds/sfxmint-chess-10.wav', volume: 0.56 },
  checkmate: { src: '/sounds/sfxmint-chess-10.wav', volume: 0.68 },
  result: { src: '/sounds/sfxmint-chess-10.wav', volume: 0.56 }
};

const recentChessMoveSoundKeys = new Map();

function playChessSound(enabled, kind = 'move', moveKey = '') {
  if (!enabled || typeof window === 'undefined' || typeof Audio === 'undefined') return;

  // Human, AI and authoritative server state can all report the same online
  // move. Deduplicate by the resulting position + UCI move for a short window.
  if (moveKey) {
    const now = Date.now();
    for (const [key, timestamp] of recentChessMoveSoundKeys) {
      if (now - timestamp > 2500) recentChessMoveSoundKeys.delete(key);
    }
    const previous = recentChessMoveSoundKeys.get(moveKey);
    if (previous && now - previous < 2500) return;
    recentChessMoveSoundKeys.set(moveKey, now);
    while (recentChessMoveSoundKeys.size > 64) {
      recentChessMoveSoundKeys.delete(recentChessMoveSoundKeys.keys().next().value);
    }
  }

  const sound = kind === 'castle' ? CHESS_SOUND_FILES.move : (CHESS_SOUND_FILES[kind] || CHESS_SOUND_FILES.move);
  try {
    // A fresh player per accepted move keeps rapid consecutive moves from
    // restarting or cutting off a previous cue. Exactly one instance per move.
    const player = new Audio(sound.src);
    player.preload = 'auto';
    player.volume = sound.volume;
    const playback = player.play();
    if (playback && typeof playback.catch === 'function') {
      playback.catch(error => console.warn('[Chess audio] Playback unavailable:', error?.message || error));
    }
  } catch (error) {
    console.warn('[Chess audio] Could not start playback:', error?.message || error);
  }
}

function getChessMoveSoundKey(chessAfterMove, move) {
  if (!move) return '';
  return `${move.color || ''}:${move.from || ''}${move.to || ''}${move.promotion || ''}:${chessAfterMove.fen()}`;
}
function getMoveSoundKind(chessAfterMove, move) {
  if (!move) return 'move';
  if (chessAfterMove.isCheckmate() || move.san?.includes('#')) return 'checkmate';
  if (move.flags?.includes('k') || move.flags?.includes('q')) return 'castle';
  if (move.promotion) return 'promotion';
  if (move.captured) return 'capture';

  try {
    const attackerColor = move.color;
    const enemyColor = attackerColor === 'w' ? 'b' : 'w';
    const fenParts = chessAfterMove.fen().split(' ');
    fenParts[1] = attackerColor;
    fenParts[3] = '-';
    const probe = new Chess(fenParts.join(' '));
    const attacks = probe.moves({ square: move.to, verbose: true });
    const threatenedTargets = new Set();
    for (const candidate of attacks) {
      const targetPiece = probe.get(candidate.to);
      if (targetPiece && targetPiece.color === enemyColor && targetPiece.type !== 'p') {
        threatenedTargets.add(candidate.to);
      }
    }
    if (chessAfterMove.isCheck()) {
      const board = chessAfterMove.board();
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          const square = board[row][col];
          if (square && square.type === 'k' && square.color === enemyColor) {
            threatenedTargets.add(`${'abcdefgh'[col]}${8 - row}`);
          }
        }
      }
    }
    if (threatenedTargets.size >= 2) return 'doubleAttack';
  } catch { /* Fall back to the ordinary move cue. */ }

  if (chessAfterMove.isCheck() || move.san?.includes('+')) return 'check';
  return 'move';
}
function formatClock(seconds) {   const safe = Math.max(0, Number(seconds) || 0);   const m = Math.floor(safe / 60), s = safe % 60;   return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }  function formatDate(value) {   try { return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }   catch { return '-'; } }  function statusText(game) {   if (game.isCheckmate()) return 'Checkmate';   if (game.isStalemate()) return 'Stalemate';   if (game.isThreefoldRepetition()) return 'Threefold repetition';   if (game.isInsufficientMaterial()) return 'Insufficient material';   if (game.isDraw()) return 'Draw';   if (game.isCheck()) return `${game.turn() === 'w' ? 'White' : 'Black'} is in check`;   return `${game.turn() === 'w' ? 'White' : 'Black'} to move`; }  function createRecordedGame({ white = 'Player', black = 'AI', timeControl = '5+0' } = {}) {   const game = new Chess();   const now = new Date();   const date = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;   game.header('Event', 'Chess Knockz - Duel Arena');   game.header('Site', 'Chess Knockz');   game.header('Date', date);   game.header('Round', '1');   game.header('White', white);   game.header('Black', black);   game.header('TimeControl', timeControl);   game.header('Result', '*');   return game; }  function cloneRecordedChess(sourceGame, nextMoveSpec = null) {   const priorHistory = sourceGame.history ? sourceGame.history({ verbose: true }) : [];   const cloned = priorHistory.length > 0 ? new Chess() : new Chess(sourceGame.fen());   const headers = sourceGame.header ? sourceGame.header() : {};   for (const [key, value] of Object.entries(headers || {})) {     if (value !== undefined && value !== null) {       cloned.header(key, String(value));     }   }    for (const m of priorHistory) {     cloned.move({       from: m.from,       to: m.to,       ...(m.promotion ? { promotion: m.promotion } : {})     });   }    if (nextMoveSpec) {     try {       const made = cloned.move(nextMoveSpec);       if (!made) return null;     } catch {       return null;     }   }    return cloned; }  function moveGroups(game) {   const moves = game.history();   const rows = [];   for (let i = 0; i < moves.length; i += 2) rows.push({ number: i / 2 + 1, white: moves[i], black: moves[i + 1] || '...' });   return rows; }  async function getCapacitorAppPlugin() {
  try {
    if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) {
      return { app: null };
    }
    const capModule = await import('@capacitor/app');
    return { app: capModule?.App || null };
  } catch {
    return { app: null };
  }
}const PUZZLE_HINT_USAGE_STORAGE_KEY = 'chessknockz.puzzleHintFreeUsed.v1';

function puzzleHintIdentity(puzzle) {
  if (!puzzle) return '';
  return `${String(puzzle.id ?? 'position')}|${String(puzzle.fen ?? '')}`;
}

function readPuzzleHintUsage() {
  try {
    const saved = JSON.parse(localStorage.getItem(PUZZLE_HINT_USAGE_STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(value => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function hasUsedFreePuzzleHint(puzzle) {
  const identity = puzzleHintIdentity(puzzle);
  return Boolean(identity) && readPuzzleHintUsage().includes(identity);
}

function rememberFreePuzzleHint(puzzle) {
  const identity = puzzleHintIdentity(puzzle);
  if (!identity) return false;
  try {
    const entries = new Set(readPuzzleHintUsage());
    entries.add(identity);
    // Bound storage growth while keeping the most recently encountered puzzles.
    localStorage.setItem(PUZZLE_HINT_USAGE_STORAGE_KEY, JSON.stringify(Array.from(entries)));
    return true;
  } catch {
    return false;
  }
}

function App() {
   const [profile, setProfile] = useState(readProfile);   const [sessionReady, setSessionReady] = useState(false);   const [sessionStatus, setSessionStatus] = useState('connecting');   const [multiplayerError, setMultiplayerError] = useState('');   const [serverPlayer, setServerPlayer] = useState(null);   const [serverMatches, setServerMatches] = useState([]);   const [serverLeaderboard, setServerLeaderboard] = useState([]);   const [arenaStats, setArenaStats] = useState({ onlinePlayers: 0, queuedPlayers: 0, activeGames: 0 });   const [page, setPage] = useState('home'); const [privacyOptionsAvailable, setPrivacyOptionsAvailable] = useState(false);   const [backConfirmModal, setBackConfirmModal] = useState(null);   const [splash, setSplash] = useState(true);   const [splashTip, setSplashTip] = useState(0);   const [matchmaking, setMatchmaking] = useState(false); const [matchmakingOffer, setMatchmakingOffer] = useState(null);   const [toast, setToast] = useState('');   const [mobileMenu, setMobileMenu] = useState(false); const [accountMenuOpen, setAccountMenuOpen] = useState(false); const accountMenuRef = useRef(null);   const [game, setGame] = useState(() => createRecordedGame());   const [gameMode, setGameMode] = useState('ai');   const [skill, setSkill] = useState(8);   const [aiUndoEnabled, setAiUndoEnabled] = useState(false);   const [timeControl, setTimeControl] = useState('5+0');   const [clocks, setClocks] = useState({ white: 300, black: 300 });   const [clockStarted, setClockStarted] = useState(false);   const [thinking, setThinking] = useState(false);   const [engineStatus, setEngineStatus] = useState('Ready');   const [engineError, setEngineError] = useState('');   const [selected, setSelected] = useState(null);   const [pendingPromotion, setPendingPromotion] = useState(null);   const [orientation, setOrientation] = useState('white');   const [winner, setWinner] = useState('');   const [gameMessage, setGameMessage] = useState('');   const [outcomePopup, setOutcomePopup] = useState(null);   const [confettiBurst, setConfettiBurst] = useState(null);   const [onlineConnected, setOnlineConnected] = useState(false);   const [roomCode, setRoomCode] = useState('');   const [roomInput, setRoomInput] = useState('');   const [opponentName, setOpponentName] = useState('Waiting for player'); const [opponentCountry, setOpponentCountry] = useState('');   const [onlineMatchType, setOnlineMatchType] = useState('private');   const [chat, setChat] = useState([]);   const [chatText, setChatText] = useState('');   const [myColor, setMyColor] = useState('w');   const [puzzleBank, setPuzzleBank] = useState([]);   const [puzzleLoadError, setPuzzleLoadError] = useState('');   const [puzzleIndex, setPuzzleIndex] = useState(0);   const [puzzleGame, setPuzzleGame] = useState(() => new Chess(dailyPuzzle.fen));   const [puzzleSelected, setPuzzleSelected] = useState(null);   const [puzzleFeedback, setPuzzleFeedback] = useState('');   const [puzzleSolved, setPuzzleSolved] = useState(false); const [puzzleWrongAttempts, setPuzzleWrongAttempts] = useState(0); const [puzzleFailed, setPuzzleFailed] = useState(false);   const [puzzleSolutionIndex, setPuzzleSolutionIndex] = useState(0);   const [puzzleFilter, setPuzzleFilter] = useState('All');   const [puzzleTheme, setPuzzleTheme] = useState('All');   const [puzzleHintMove, setPuzzleHintMove] = useState(null); const [puzzleHintBusy, setPuzzleHintBusy] = useState(false); const [puzzleFreeHintUsed, setPuzzleFreeHintUsed] = useState(false); const puzzleHintBusyRef = useRef(false);   const [puzzleAttempts, setPuzzleAttempts] = useState(0);
  const puzzleInterstitialProgressRef = useRef(null);
  if (puzzleInterstitialProgressRef.current === null) {
    try {
      const savedProgress = Number.parseInt(localStorage.getItem('chessknockz.puzzleInterstitialProgress.v1') || '0', 10);
      puzzleInterstitialProgressRef.current = Number.isFinite(savedProgress) ? Math.min(5, Math.max(0, savedProgress)) : 0;
    } catch {
      puzzleInterstitialProgressRef.current = 0;
    }
  }
  const puzzleSolveRecordedRef = useRef(null);
  const pendingPuzzleIdsRef = useRef([]);
  const puzzleSyncInFlightRef = useRef(null);
  const puzzleSyncTimerRef = useRef(null);
  const guestPuzzleSyncNoticeRef = useRef(false);
  const arenaStatsFetchedAtRef = useRef(0);
  const matchHistoryFetchedAtRef = useRef(0);
  const [profileName, setProfileName] = useState(profile.name);   const [gameHistoryExpanded, setGameHistoryExpanded] = useState(false);   const [accountMode, setAccountMode] = useState(() => (readSession()?.accountType === 'email' || readSession()?.accountType === 'firebase') ? 'email' : 'guest');   const [authModalStep, setAuthModalStep] = useState(null);
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (event) => {
      const target = event.target;
      if (accountMenuRef.current?.contains(target) || target?.closest?.('.ck-account-trigger')) return;
      setAccountMenuOpen(false);
    };
    const handleKeyDown = (event) => { if (event.key === 'Escape') setAccountMenuOpen(false); };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);   const endWatcherKeyRef = useRef('');   const launchEndCelebration = useCallback((customTitle = '', customTag = '') => {     const colors = ['#facc15', '#38bdf8', '#f43f5e', '#4ade80', '#c084fc', '#fb923c', '#22d3ee', '#fde047'];     const pieces = Array.from({ length: 64 }, (_, idx) => ({       id: idx,       left: `${((idx * 17) % 97) + 1}%`,       width: `${9 + (idx % 6)}px`,       height: `${13 + (idx % 8)}px`,       color: colors[idx % colors.length],       delay: `${(idx % 10) * 0.05}s`,       duration: `${2.6 + (idx % 7) * 0.25}s`,       driftX: `${((idx % 2 === 0 ? 1 : -1) * (24 + (idx % 6) * 18))}px`,       spinDeg: `${(idx % 2 === 0 ? 1 : -1) * (360 + (idx % 6) * 140)}deg`,     }));     const burstId = Date.now() + Math.random();     setConfettiBurst({ id: burstId, pieces });     if (customTitle) {       setOutcomePopup({ id: burstId, tag: customTag || 'MATCH RESULT', title: customTitle });       setTimeout(() => setOutcomePopup(prev => (prev?.id === burstId ? null : prev)), 4500);     }     setTimeout(() => setConfettiBurst(prev => (prev?.id === burstId ? null : prev)), 5600);   }, []);    useEffect(() => {     if (page !== 'game') {       endWatcherKeyRef.current = '';       return;     }     const isOver = Boolean(winner) || clocks?.white === 0 || clocks?.black === 0 || Boolean(game?.isGameOver?.());     if (!isOver) {       endWatcherKeyRef.current = '';       return;     }     const endKey = `${winner || ''}|${clocks?.white ?? ''}|${clocks?.black ?? ''}|${game?.fen?.() || ''}`;     if (endWatcherKeyRef.current === endKey) return;     endWatcherKeyRef.current = endKey;      const pName = (profile?.name || serverPlayer?.name || 'You').trim() || 'You';     const oppLabel = gameMode === 'online' ? (opponentName || 'Opponent') : 'AI';     const wLower = String(winner || '').toLowerCase();     const userSide = orientation === 'black' ? 'black' : 'white';     let title = 'Game Over';     let tag = 'GAME OVER';     if (/draw|stalemate/i.test(wLower) || game?.isDraw?.() || game?.isStalemate?.()) {       title = 'Match Drawn';       tag = 'DRAW';     } else if (wLower === 'win') {       title = `${pName} Won`;       tag = 'VICTORY';     } else if (wLower === 'loss') {       title = `${oppLabel} Won`;       tag = 'DEFEAT';     } else if (clocks?.white === 0 || clocks?.black === 0) {       const userLostOnTime = (userSide === 'white' && clocks?.white === 0) || (userSide === 'black' && clocks?.black === 0);       title = userLostOnTime ? `${oppLabel} Won` : `${pName} Won`;       tag = userLostOnTime ? 'DEFEAT' : 'VICTORY';     }     launchEndCelebration(title, tag);   }, [page, winner, clocks?.white, clocks?.black, game, profile?.name, serverPlayer?.name, gameMode, opponentName, orientation, launchEndCelebration]);     const socketRef = useRef(null);   const matchmakingIntentRef = useRef(null);   const pendingOnlineMoveRef = useRef(null);   const sessionRef = useRef(readSession());   const sessionPromiseRef = useRef(null);   const gameRef = useRef(game);   const profileRef = useRef(profile);
   const musicPlayerRef = useRef(null);
   const musicWasPlayingRef = useRef(false);
   const musicUnlockedRef = useRef(false);   const pageRef = useRef(page);   const backStateRef = useRef({ page, gameMode, winner, game, roomCode, matchmaking, authModalStep, backConfirmModal });   const completedGameRef = useRef('');
  const gameExitPenaltyAppliedRef = useRef(false);   const toastRef = useRef(null); const keyboardOpenRef = useRef(false);   const activeGameRef = useRef(false);   const engineRunRef = useRef(0);   const recordFinishedGameRef = useRef(null);   const myColorRef = useRef('w');   const activeClockSideRef = useRef('white');   const clockLastTickRef = useRef(Date.now());   const clockRemainderMsRef = useRef(0);   const clockExpiredRef = useRef(false);    useEffect(() => { profileRef.current = profile; }, [profile, accountMode]);
   useEffect(() => {
     if (typeof window === 'undefined' || typeof Audio === 'undefined') return undefined;
     const player = new Audio('/audio/chess-knockz-bg.mp3');
     player.loop = true;
     player.preload = 'auto';
     player.volume = Math.min(1, Math.max(0, Number(profileRef.current.musicVolume ?? 18) / 100));
     musicPlayerRef.current = player;

     const removeUnlockListeners = () => {
       document.removeEventListener('pointerdown', startOnFirstInteraction, true);
       document.removeEventListener('keydown', startOnFirstInteraction, true);
     };
     const startOnFirstInteraction = () => {
       if (profileRef.current.musicEnabled === false || !player.paused) return;
       player.volume = Math.min(1, Math.max(0, Number(profileRef.current.musicVolume ?? 18) / 100));
       const playback = player.play();
       if (playback && typeof playback.then === 'function') {
         playback.then(() => {
           musicUnlockedRef.current = true;
           removeUnlockListeners();
         }).catch(error => console.info('[Chess music] Waiting for user interaction:', error?.message || error));
       } else {
         musicUnlockedRef.current = true;
         removeUnlockListeners();
       }
     };
     document.addEventListener('pointerdown', startOnFirstInteraction, true);
     document.addEventListener('keydown', startOnFirstInteraction, true);

     const handleVisibilityChange = () => {
       if (document.hidden) {
         musicWasPlayingRef.current = !player.paused && profileRef.current.musicEnabled !== false;
         player.pause();
       } else if (musicWasPlayingRef.current && profileRef.current.musicEnabled !== false) {
         player.volume = Math.min(1, Math.max(0, Number(profileRef.current.musicVolume ?? 18) / 100));
         const playback = player.play();
         if (playback && typeof playback.catch === 'function') {
           playback.catch(error => console.warn('[Chess music] Resume unavailable:', error?.message || error));
         }
       }
     };
     document.addEventListener('visibilitychange', handleVisibilityChange);

     return () => {
       removeUnlockListeners();
       document.removeEventListener('visibilitychange', handleVisibilityChange);
       player.pause();
       player.removeAttribute('src');
       player.load();
       if (musicPlayerRef.current === player) musicPlayerRef.current = null;
       musicWasPlayingRef.current = false;
       musicUnlockedRef.current = false;
     };
   }, []);

   useEffect(() => {
     const player = musicPlayerRef.current;
     if (player) player.volume = Math.min(1, Math.max(0, Number(profile.musicVolume ?? 18) / 100));
   }, [profile.musicVolume]);   useLayoutEffect(() => {     pageRef.current = page;     backStateRef.current = { page, gameMode, winner, game, roomCode, matchmaking, authModalStep, backConfirmModal, clocks };   }, [page, gameMode, winner, game, roomCode, matchmaking, authModalStep, backConfirmModal, clocks]);    const notify = useCallback((message) => {     setToast(message);     if (toastRef.current) clearTimeout(toastRef.current);     toastRef.current = setTimeout(() => setToast(''), 2700);   }, []);    const updateProfile = useCallback((patch) => setProfile(previous => ({ ...stripLegacyXpFields(previous), ...stripLegacyXpFields(patch) })), []);
   const handleMusicToggle = useCallback((enabled) => {
     updateProfile({ musicEnabled: Boolean(enabled) });
     const player = musicPlayerRef.current;
     if (!player) return;
     if (!enabled) {
       player.pause();
       musicWasPlayingRef.current = false;
       return;
     }
     player.volume = Math.min(1, Math.max(0, Number(profileRef.current.musicVolume ?? 18) / 100));
     const playback = player.play();
     if (playback && typeof playback.then === 'function') {
       playback.then(() => { musicUnlockedRef.current = true; })
         .catch(error => console.warn('[Chess music] Playback unavailable:', error?.message || error));
     } else {
       musicUnlockedRef.current = true;
     }
   }, [updateProfile]);
  const syncPendingPuzzleCompletions = useCallback(async () => {
    const session = sessionRef.current || readSession();
    const accountType = String(session?.accountType || session?.player?.accountType || '').toLowerCase();
    const playerId = session?.playerId || session?.player?.id;
    const token = session?.token || '';
    if (!API || !playerId || !token || String(token).startsWith('local_') || !['email', 'firebase'].includes(accountType)) return false;
    if (puzzleSyncTimerRef.current) {
      window.clearTimeout(puzzleSyncTimerRef.current);
      puzzleSyncTimerRef.current = null;
    }
    if (puzzleSyncInFlightRef.current) return puzzleSyncInFlightRef.current;

    const work = (async () => {
      let totalRecorded = 0;
      let latestPlayer = null;
      while (true) {
        const queuedIds = readPendingPuzzleIds(playerId);
        pendingPuzzleIdsRef.current = queuedIds;
        if (!queuedIds.length) break;
        const batchIds = queuedIds.slice(0, 50);
        const response = await fetch(`${API}/api/puzzles/complete-batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ puzzleIds: batchIds })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data?.ok !== true) {
          const message = data?.error || `Puzzle progress sync failed (${response.status}).`;
          throw new Error(message);
        }

        // Remove only IDs acknowledged by the server. New solves queued while
        // the request was in flight remain stored for the next loop iteration.
        const latestQueue = readPendingPuzzleIds(playerId);
        const acknowledgedIds = new Set(batchIds);
        const remaining = latestQueue.filter(id => !acknowledgedIds.has(id));
        writePendingPuzzleIds(playerId, remaining);
        pendingPuzzleIdsRef.current = remaining;
        totalRecorded += Number(data.recorded) || 0;
        if (data.player) latestPlayer = data.player;
        else if (data.puzzlesSolved != null) latestPlayer = { ...(latestPlayer || {}), puzzlesSolved: Number(data.puzzlesSolved) || 0 };
      }

      if (latestPlayer) {
        leaderboardResponseCache.clear();
        setServerPlayer(previous => previous ? { ...previous, ...latestPlayer } : latestPlayer);
        if (latestPlayer.id) {
          setServerLeaderboard(previous => previous.map(player => player.id === latestPlayer.id
            ? { ...player, ...latestPlayer, rank: player.rank }
            : player));
        }
      }
      return { ok: true, recorded: totalRecorded };
    })();

    puzzleSyncInFlightRef.current = work;
    try { return await work; }
    catch (error) {
      // Keep the queue intact. It is retried on the next app start, Rankings
      // visit, screen exit from Puzzles, or subsequent batch threshold.
      console.warn('Puzzle progress remains queued for retry:', error?.message || error);
      if (pageRef.current === 'rankings') notify(`Puzzle progress is still waiting to sync: ${error?.message || 'server unavailable'}`);
      return false;
    } finally {
      puzzleSyncInFlightRef.current = null;
    }
  }, []);

  const queuePuzzleCompletion = useCallback((puzzleId) => {
    const session = sessionRef.current || readSession();
    const accountType = String(session?.accountType || session?.player?.accountType || '').toLowerCase();
    const playerId = session?.playerId || session?.player?.id;
    const token = session?.token || '';
    if (!API || !playerId || !token || String(token).startsWith('local_')) return;
    if (!['email', 'firebase'].includes(accountType)) {
      if (accountType === 'guest' && !guestPuzzleSyncNoticeRef.current) {
        guestPuzzleSyncNoticeRef.current = true;
        notify('Sign in with Email or Google to sync puzzle solves to Rankings.');
      }
      return;
    }

    const id = String(puzzleId || '').trim();
    if (!id) return;
    const queued = readPendingPuzzleIds(playerId);
    if (!queued.includes(id)) queued.push(id);
    writePendingPuzzleIds(playerId, queued);
    pendingPuzzleIdsRef.current = queued;

    // Persist locally immediately; debounce only the background network sync.
    // Rapid solves are combined into batches of up to 50 without affecting play.
    if (puzzleSyncTimerRef.current) window.clearTimeout(puzzleSyncTimerRef.current);
    puzzleSyncTimerRef.current = window.setTimeout(() => {
      puzzleSyncTimerRef.current = null;
      syncPendingPuzzleCompletions().catch(error => console.warn('Puzzle batch sync deferred:', error));
    }, 1200);
  }, [syncPendingPuzzleCompletions]);
    function disconnectOnline() {     matchmakingIntentRef.current = null; setMatchmakingOffer(null);     if (socketRef.current) {       socketRef.current.emit('cancel-match');       if (roomCode) socketRef.current.emit('leave-room');     }     setMatchmaking(false); setOnlineMatchType('private'); setRoomCode(''); setChat([]);     setOpponentName('Waiting for player'); setOpponentCountry(''); myColorRef.current = 'w'; setClockStarted(false);   }    function leaveActiveGame(nextPage = 'home') {     activeGameRef.current = false;     engineRunRef.current += 1;     stopEngine();     setThinking(false);     setClockStarted(false);     if (gameMode === 'online') disconnectOnline();     setPage(nextPage);   }    const cancelOnlineMatch = useCallback(() => {     matchmakingIntentRef.current = null; setMatchmakingOffer(null);     socketRef.current?.emit('cancel-match');     setMatchmaking(false);     setMultiplayerError('');   }, []);    const applyGameExitPenalty = useCallback(() => {     const active = backStateRef.current;     const currentGame = active.game;     const isFinished = Boolean(active.winner) || Boolean(currentGame?.isGameOver?.()) || active.clocks?.white === 0 || active.clocks?.black === 0;     const hasMoves = (currentGame?.history?.().length || 0) > 0;      if (!isFinished && hasMoves) {       if (gameExitPenaltyAppliedRef.current) return;       gameExitPenaltyAppliedRef.current = true;       if (active.gameMode === 'online') {         socketRef.current?.emit('resign', { room: active.roomCode });         notify('Match forfeited due to early exit.');       } else {         const previous = profileRef.current || readProfile();         const nextProfile = {           ...previous,           losses: (Number(previous.losses) || 0) + 1,           rating: previous.rating, peakRating: previous.peakRating         };         profileRef.current = nextProfile;         setProfile(nextProfile);         try { localStorage.setItem('chessknockz.profile', JSON.stringify(nextProfile)); } catch { /* Storage unavailable */ }         notify('Exited game early. No Arena Rating change.');       }     }   }, [notify]);    const exitApplication = useCallback(async () => {     try {       const pluginResult = await getCapacitorAppPlugin();
      const CapApp = pluginResult?.app || null;       if (CapApp?.exitApp) {         await CapApp.exitApp();         return;       }       if (typeof window !== 'undefined') window.close();     } catch {       notify('Unable to close the app. Please try Android Back again.');     }   }, [notify]);    const lastBackHandledRef = useRef(0);   const handleBackButtonAction = useCallback(() => {
    const now = Date.now();
    if (now - lastBackHandledRef.current < 450) return;
    lastBackHandledRef.current = now;

    const snapshot = backStateRef.current;

    // Back dismisses an already-open confirmation or authentication modal only.
    if (snapshot.backConfirmModal) {
      setBackConfirmModal(null);
      return;
    }
    if (snapshot.authModalStep) {
      setAuthModalStep(null);
      return;
    }

    // An active match always asks first. The user's choice determines whether
    // the match is resumed unchanged or forfeited and returned to the Arena.
    if (snapshot.page === 'game') {
      setBackConfirmModal('end-game');
      return;
    }

    setMobileMenu(false);

    // Back from every secondary screen returns to Home. It must never also
    // trigger the Home exit confirmation during the same Back press.
    if (snapshot.page !== 'home') {
      if (snapshot.matchmaking) cancelOnlineMatch();
      setPage('home');
      return;
    }

    // Only a Back press made while already on Home can request app exit.
    setBackConfirmModal('exit-app');
  }, [cancelOnlineMatch]);    useEffect(() => {     if (typeof window === 'undefined') return undefined;      const trapState = { ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}), chessKnockzBackTrap: true };     if (!window.history.state?.chessKnockzBackTrap) {       window.history.replaceState(trapState, '');
       window.history.pushState(trapState, '');
     }      const onPopState = () => {
       const nextTrapState = { ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}), chessKnockzBackTrap: true };
       window.history.pushState(nextTrapState, '');
       handleBackButtonAction();
     };

     window.addEventListener('popstate', onPopState);
     return () => window.removeEventListener('popstate', onPopState);
   }, [handleBackButtonAction]);

   useEffect(() => {
     let listenerHandle = null;
     let disposed = false;

     const registerBackListener = async () => {
       try {
         const pluginResult = await getCapacitorAppPlugin();
      const CapApp = pluginResult?.app || null;
         if (disposed || !CapApp?.addListener) return;
         const handle = await CapApp.addListener('backButton', () => handleBackButtonAction());
         if (disposed) {
           await handle?.remove?.();
           return;
         }
         listenerHandle = handle;
       } catch { /* Browser builds may not have the native App plugin. */ }
     };

     registerBackListener();
     return () => {
       disposed = true;
       if (listenerHandle?.remove) Promise.resolve(listenerHandle.remove()).catch(() => {});
     };
   }, [handleBackButtonAction]);    const navigateTo = useCallback((nextPage) => {     if (page === 'online' && nextPage !== 'online' && matchmaking) cancelOnlineMatch();     if (page === 'game' && nextPage !== 'game' && activeGameRef.current && !winner && game.history().length > 0) {       const confirmed = window.confirm(gameMode === 'online' ? 'Leave this online match? It will be recorded as a resignation.' : 'Leave this unfinished match? Exiting now will deduct points.');       if (!confirmed) return;       applyGameExitPenalty();     }     if (page === 'game' && nextPage !== 'game') leaveActiveGame(nextPage);     else setPage(nextPage);     setMobileMenu(false);   }, [page, matchmaking, winner, game, gameMode, applyGameExitPenalty, cancelOnlineMatch]);    const openOnline = useCallback(() => {     if (accountMode !== 'email') setAuthModalStep('required');     else navigateTo('online');   }, [accountMode, navigateTo]);    useEffect(() => {     let alive = true;     fetch('/puzzles/puzzle-bank.json')       .then(response => {         if (!response.ok) throw new Error('Puzzle bank is not installed yet.');         return response.json();       })       .then(payload => {         if (!alive) return;         const rows = Array.isArray(payload.puzzles) ? payload.puzzles : [];         setPuzzleBank(rows);         if (rows.length > 0) {           const startIdx = Math.floor(Math.random() * rows.length);           try {             setPuzzleGame(new Chess(rows[startIdx].fen));             setPuzzleIndex(startIdx);             setPuzzleSolutionIndex(0);             setPuzzleFeedback('Find the best move.');           } catch {             setPuzzleLoadError('The first puzzle could not be loaded.');           }         }         if (rows.length !== 25000) {
          setPuzzleLoadError(`Puzzle bank contains ${rows.length.toLocaleString()} puzzles; exactly 25,000 are required. Rebuild the offline puzzle bank.`);
        }       })       .catch(() => {         if (alive) setPuzzleLoadError('Puzzle library is unavailable. Run the puzzle build script and try again.');       });     return () => { alive = false; };   }, []);    function switchActiveClockSide(side) {     activeClockSideRef.current = side;     clockLastTickRef.current = Date.now();     clockRemainderMsRef.current = 0;   }    useEffect(() => { gameRef.current = game; }, [game]);    useEffect(() => {     try { localStorage.setItem('chessknockz.profile', JSON.stringify(profile)); }     catch { /* Storage unavailable */ }   
    const session = sessionRef.current;
    const playerId = session?.playerId || session?.player?.id || '';
    const firebaseUid = session?.accountType === 'firebase' ? session.firebaseUid : '';
    const isRegisteredUser = accountMode === 'email' || (playerId && !String(playerId).startsWith('guest'));
    if (isRegisteredUser && playerId) {
      try { localStorage.setItem(`chessknockz.account.${playerId}`, JSON.stringify(profile)); } catch { /* ignore */ }
    }
    if (firebaseUid) saveUserProfileToCloud(firebaseUid, profile);
  }, [profile, accountMode]);    useEffect(() => { setProfileName(profile.name || 'Guest Player'); }, [profile.name]);    useEffect(() => {     const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;     const today = localDateKey(new Date());     if (profile.lastActive !== today) {       const yesterday = localDateKey(new Date(Date.now() - 86400000));       const continuedStreak = profile.lastActive === yesterday;       const nextStreak = continuedStreak ? (profile.streak || 0) + 1 : 1;       updateProfile({ lastActive: today, streak: nextStreak, gems: (Number(profile.gems) || 0) + 25 });     }   }, []);    useEffect(() => {     const tipTimer = setInterval(() => setSplashTip(value => (value + 1) % 4), 1250);     const timer = setTimeout(() => setSplash(false), 300);     return () => { clearInterval(tipTimer); clearTimeout(timer); };   }, []);    useEffect(() => () => {     stopEngine();     if (socketRef.current) socketRef.current.disconnect();     if (toastRef.current) clearTimeout(toastRef.current);   }, []);    useEffect(() => { ensurePlayerSession().catch(() => {}); }, []);
  useEffect(() => {
    let cancelled = false;

    // Do not let page navigation restore the banner while an input owns the keyboard.
    if (keyboardOpenRef.current || document.documentElement.classList.contains('ck-keyboard-open')) {
      return () => { cancelled = true; };
    }

    initAdMob()
      .then(() => {
        if (cancelled) return;
        setPrivacyOptionsAvailable(hasAdPrivacyOptions());
        // Always make the banner attempt after initialization settles. If the
        // first UMP request failed transiently, showBanner() can retry initAdMob.
        if (!keyboardOpenRef.current &&
            !document.documentElement.classList.contains('ck-keyboard-open')) {
          showBanner().catch(err =>
            console.warn('AdMob banner request failed:', err)
          );
        }
      })
      .catch(err =>
        console.warn('AdMob initialization failed:', err)
      );

    return () => {
      cancelled = true;
    };
  }, [page]);

  // Keep the native AdMob banner alive and reposition it when the IME opens.
  // The Android activity uses adjustNothing, so the app layout itself never resizes or pans.
  useEffect(() => {
    const html = document.documentElement;
    let restoreTimer = null;

    const isEditable = (node) => {
      if (!(node instanceof HTMLElement)) return false;
      if (node.isContentEditable) return true;
      if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) return true;
      if (node instanceof HTMLInputElement) {
        return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes((node.type || 'text').toLowerCase());
      }
      return false;
    };

    const moveBannerAboveKeyboard = () => {
      // Puzzle filters are native selects, not text-entry fields. Keep the banner
      // anchored at the bottom while the puzzle module is open.
      if (pageRef.current === 'puzzles') return;
      if (restoreTimer) window.clearTimeout(restoreTimer);
      restoreTimer = null;
      const alreadyOpen = keyboardOpenRef.current && html.classList.contains('ck-keyboard-open');
      keyboardOpenRef.current = true;
      html.classList.add('ck-keyboard-open');
      if (!alreadyOpen) {
        moveBannerToTop().catch(err => console.warn('AdMob keyboard reposition failed:', err));
      }
    };

    const restoreBannerAfterKeyboard = () => {
      if (pageRef.current === 'puzzles') return;
      if (restoreTimer) window.clearTimeout(restoreTimer);
      restoreTimer = window.setTimeout(() => {
        restoreTimer = null;
        keyboardOpenRef.current = false;
        html.classList.remove('ck-keyboard-open');
        restoreBannerToBottom().catch(err => console.warn('AdMob bottom restore failed:', err));
      }, 180);
    };

    const onFocusIn = (event) => {
      if (isEditable(event.target)) moveBannerAboveKeyboard();
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isEditable(document.activeElement)) restoreBannerAfterKeyboard();
      }, 0);
    };

    // Capacitor Keyboard dispatches these compatibility events on window on Android.
    window.addEventListener('keyboardWillShow', moveBannerAboveKeyboard);
    window.addEventListener('keyboardDidShow', moveBannerAboveKeyboard);
    window.addEventListener('keyboardDidHide', restoreBannerAfterKeyboard);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);

    return () => {
      window.removeEventListener('keyboardWillShow', moveBannerAboveKeyboard);
      window.removeEventListener('keyboardDidShow', moveBannerAboveKeyboard);
      window.removeEventListener('keyboardDidHide', restoreBannerAfterKeyboard);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      if (restoreTimer) window.clearTimeout(restoreTimer);
      keyboardOpenRef.current = false;
      html.classList.remove('ck-keyboard-open');
      restoreBannerToBottom().catch(err => console.warn('AdMob cleanup restore failed:', err));
    };
  }, []);
  // Entering Puzzles always restores the native banner to its bottom anchor;
  // the difficulty/theme selects never participate in keyboard repositioning.
  useEffect(() => {
    if (page !== 'puzzles') return;
    keyboardOpenRef.current = false;
    document.documentElement.classList.remove('ck-keyboard-open');
    restoreBannerToBottom().catch(error => console.warn('Puzzle banner restore failed:', error));
  }, [page]);
  // Arena counters are intentionally fetched only when Home is opened and the
  // cached value is older than 90 seconds. No app-wide polling is needed.
  useEffect(() => {
    if (!API || page !== 'home' || Date.now() - arenaStatsFetchedAtRef.current < 90_000) return undefined;
    let cancelled = false;
    arenaStatsFetchedAtRef.current = Date.now();
    fetch(`${API}/api/stats`)
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Arena stats unavailable')))
      .then(data => {
        if (cancelled || typeof data?.onlinePlayers !== 'number') return;
        setArenaStats({ onlinePlayers: data.onlinePlayers, queuedPlayers: data.queuedPlayers || 0, activeGames: data.activeGames || 0 });
      })
      .catch(() => { if (!cancelled) arenaStatsFetchedAtRef.current = 0; });
    return () => { cancelled = true; };
  }, [page]);

  useEffect(() => {
    if (!['online', 'friend'].includes(page)) return;
    if (sessionReady) getSocket();
    else ensurePlayerSession().then(() => getSocket()).catch(() => {});
  }, [page, sessionReady]);

  // Match history is fetched lazily when the user actually opens Profile.
  useEffect(() => {
    if (!API || page !== 'profile' || !sessionReady || !sessionRef.current?.token || Date.now() - matchHistoryFetchedAtRef.current < 60_000) return undefined;
    let cancelled = false;
    matchHistoryFetchedAtRef.current = Date.now();
    fetch(`${API}/api/matches?limit=20`, { headers: { Authorization: `Bearer ${sessionRef.current.token}` } })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Match history unavailable')))
      .then(data => { if (!cancelled) setServerMatches(Array.isArray(data.matches) ? data.matches : []); })
      .catch(error => { if (!cancelled) matchHistoryFetchedAtRef.current = 0; console.warn('Profile match history could not be refreshed:', error?.message || error); });
    return () => { cancelled = true; };
  }, [page, sessionReady, serverPlayer?.id]);

  // Restore the durable puzzle queue after sign-in/session recovery. It is sent
  // immediately, one compact database insert per solved puzzle.
  useEffect(() => {
    if (!sessionReady) return;
    const session = sessionRef.current;
    const type = String(session?.accountType || session?.player?.accountType || '').toLowerCase();
    const playerId = session?.playerId || session?.player?.id;
    if (!playerId || !['email', 'firebase'].includes(type)) return;
    const queued = readPendingPuzzleIds(playerId);
    pendingPuzzleIdsRef.current = queued;
    if (queued.length) syncPendingPuzzleCompletions().catch(error => console.warn('Restored puzzle sync deferred:', error));
  }, [sessionReady, serverPlayer?.id, syncPendingPuzzleCompletions]);

  useEffect(() => {
    const retryQueuedPuzzleProgress = () => {
      syncPendingPuzzleCompletions().catch(error => console.warn('Reconnected puzzle sync deferred:', error));
    };
    window.addEventListener('online', retryQueuedPuzzleProgress);
    return () => window.removeEventListener('online', retryQueuedPuzzleProgress);
  }, [syncPendingPuzzleCompletions]);

  const previousPageForPuzzleSyncRef = useRef(page);
  useEffect(() => {
    const previousPage = previousPageForPuzzleSyncRef.current;
    previousPageForPuzzleSyncRef.current = page;
    if (previousPage === 'puzzles' && page !== 'puzzles') {
      if (puzzleSyncTimerRef.current) { window.clearTimeout(puzzleSyncTimerRef.current); puzzleSyncTimerRef.current = null; }
      syncPendingPuzzleCompletions().catch(error => console.warn('Leaving-puzzles sync deferred:', error));
    }
  }, [page, syncPendingPuzzleCompletions]);  useEffect(() => {
    const session = sessionRef.current;
    if (!API || !sessionReady || !session?.token || !profile.name || !serverPlayer?.id || serverPlayer.name === profile.name) return undefined;
    let cancelled = false;
    fetch(`${API}/api/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ name: profile.name })
    })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Profile name sync failed')))
      .then(data => {
        if (!cancelled && data?.player) {
          setServerPlayer(data.player);
          leaderboardResponseCache.clear();
        }
      })
      .catch(error => console.warn('Profile name could not be synced:', error?.message || error));
    return () => { cancelled = true; };
  }, [profile.name, sessionReady, serverPlayer?.id, serverPlayer?.name]);    async function ensurePlayerSession(guestName = profileRef.current?.name || 'Guest Player') {
    if (typeof window === 'undefined') return null;
    if (!API) {
      const storedRaw = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } })();
      const prior = sessionRef.current || storedRaw || {};
      if ((prior.accountType === 'email' || prior.accountType === 'firebase') && prior.token) {
        sessionRef.current = prior;
        setServerPlayer(prior.player || null);
        setSessionReady(true);
        setSessionStatus('ready');
        setAccountMode('email');
        return prior;
      }
      const deviceKey = prior.deviceKey || createDeviceKey();
      const guestPlayer = { id: `guest_${deviceKey.slice(0, 12)}`, name: guestName };
      const guestSession = { deviceKey, playerId: guestPlayer.id, token: `local_${deviceKey}`, accountType: 'guest', player: guestPlayer };
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(guestSession)); } catch { /* Storage unavailable */ }
      sessionRef.current = guestSession;
      setServerPlayer(guestPlayer);
      setSessionReady(true);
      setSessionStatus('ready');
      setAccountMode('guest');
      return guestSession;
    }
    if (sessionPromiseRef.current) return sessionPromiseRef.current;

    const promise = (async () => {
      const storedRaw = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } })();
      const prior = sessionRef.current || storedRaw || {};
      const deviceKey = prior.deviceKey || createDeviceKey();
      setSessionStatus('connecting');

      // Reuse valid server JWTs for both registered and guest accounts.
      // A Firebase ID token itself is not a Chess Knockz server JWT.
      if (['email', 'firebase', 'guest'].includes(prior.accountType) && prior.token && !String(prior.token).startsWith('local_')) {
        try {
          const existing = await fetch(`${API}/api/me`, { headers: { Authorization: `Bearer ${prior.token}` } });
          if (existing.ok) {
            const data = await existing.json();
            const merged = { ...prior, playerId: data.player?.id || prior.playerId, player: data.player || prior.player };
            localStorage.setItem(SESSION_KEY, JSON.stringify(merged));
            sessionRef.current = merged;
            setServerPlayer(data.player || null);
            setSessionReady(true);
            setSessionStatus('ready');
            setAccountMode(merged.accountType === 'guest' ? 'guest' : 'email');
            return merged;
          }
        } catch (error) {
          // A transport failure is not an authentication failure. Preserve the
          // registered identity and retry when connectivity returns.
          if (error instanceof TypeError || !navigator.onLine) {
            sessionRef.current = prior;
            setServerPlayer(prior.player || null);
            setSessionReady(true);
            setSessionStatus('offline');
            setAccountMode('email');
            return prior;
          }
          console.warn('Existing multiplayer session validation failed:', error?.message || error);
        }
      }

      // Older builds stored a Firebase ID token as if it were the multiplayer JWT.
      // Exchange the current Firebase token for a server-issued Chess Knockz JWT.
      if (prior.accountType === 'firebase' && prior.firebaseUid && auth.currentUser?.uid === prior.firebaseUid) {
        const idToken = await auth.currentUser.getIdToken(true);
        const response = await fetch(`${API}/api/auth/firebase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.token || !data?.player?.id) {
          throw new Error(data.error || 'Could not restore Google sign-in with the multiplayer server.');
        }
        const refreshed = { ...prior, playerId: data.player.id, token: data.token, accountType: 'firebase', firebaseUid: data.firebaseUid || prior.firebaseUid, player: data.player };
        localStorage.setItem(SESSION_KEY, JSON.stringify(refreshed));
        sessionRef.current = refreshed;
        setServerPlayer(data.player);
        setSessionReady(true);
        setSessionStatus('ready');
        setAccountMode('email');
        return refreshed;
      }

      // Never silently downgrade a registered account to a guest session.
      if (['email', 'firebase'].includes(prior.accountType)) {
        sessionRef.current = prior;
        setServerPlayer(prior.player || null);
        setSessionReady(true);
        setSessionStatus('offline');
        setAccountMode('email');
        return prior;
      }

      // Reconnect an expired guest session using the existing device key.
      try {
        const response = await fetch(`${API}/api/session/guest`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceKey, name: guestName }),
        });
        const rawText = await response.text();
        let data = {};
        try { data = rawText ? JSON.parse(rawText) : {}; } catch { data = {}; }
        if (response.ok && data?.player && data?.token) {
          const session = { deviceKey, playerId: data.player.id, token: data.token, accountType: 'guest', player: data.player };
          localStorage.setItem(SESSION_KEY, JSON.stringify(session));
          sessionRef.current = session;
          setServerPlayer(data.player);
          setSessionReady(true);
          setSessionStatus('ready');
          setAccountMode('guest');
          return session;
        }
        throw new Error(data.error || 'Guest session could not be created.');
      } catch (error) {
        const fallbackPlayer = { id: `guest_${deviceKey.slice(0, 12)}`, name: guestName };
        const fallbackSession = { deviceKey, playerId: fallbackPlayer.id, token: `local_${deviceKey}`, accountType: 'guest', player: fallbackPlayer };
        try { localStorage.setItem(SESSION_KEY, JSON.stringify(fallbackSession)); } catch { /* Storage unavailable */ }
        sessionRef.current = fallbackSession;
        setServerPlayer(fallbackPlayer);
        setSessionReady(true);
        setSessionStatus('offline');
        setAccountMode('guest');
        return fallbackSession;
      }
    })();

    sessionPromiseRef.current = promise;
    try { return await promise; }
    finally { sessionPromiseRef.current = null; }
  }

  const acceptAccountSession = useCallback((data) => {
    const storedRaw = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } })();
    const prior = sessionRef.current || storedRaw || {};
    const accountType = data.accountType === 'firebase' ? 'firebase' : 'email';
    const session = {
      ...prior,
      playerId: data.player.id,
      token: data.token,
      accountType,
      firebaseUid: accountType === 'firebase' ? data.firebaseUid : undefined,
      player: data.player,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    sessionRef.current = session;
    setServerPlayer(data.player);
    setSessionReady(true);
    setSessionStatus('ready');
    setAccountMode('email');
    leaderboardResponseCache.clear();

    const playerId = data.player?.id;
    let restored = null;
    if (playerId) {
      try {
        const localSaved = JSON.parse(localStorage.getItem(`chessknockz.account.${playerId}`) || 'null');
        if (localSaved && typeof localSaved === 'object') restored = localSaved;
      } catch { /* ignore */ }
    }
    const safeRestored = stripLegacyXpFields(restored);
    setProfile({ ...DEFAULT_PROFILE, ...safeRestored, name: safeRestored.name || data.player?.name || 'Player' });

    if (accountType === 'firebase' && data.firebaseUid) {
      loadUserProfileFromCloud(data.firebaseUid).then(cloudProf => {
        if (cloudProf && typeof cloudProf === 'object') {
          const { updatedAt: _updatedAt, ...cleanCloud } = cloudProf;
          setProfile(prev => ({ ...prev, ...stripLegacyXpFields(cleanCloud) }));
        }
      });
    }
  }, []);

  const deleteAccount = useCallback(async () => {
    const session = sessionRef.current || readSession();
    const playerId = session?.playerId || session?.player?.id || '';
    const token = session?.token || '';
    const accountType = session?.accountType || 'guest';

    if (accountType !== 'guest' && !API) {
      throw new Error('The account server is not configured. Your account has not been deleted.');
    }
    const hasServerToken = Boolean(API && token && !String(token).startsWith('local_'));
    if (API && !hasServerToken) {
      throw new Error('A live Chess Knockz server session is required before deletion. Reconnect to the internet and retry; no account data was cleared.');
    }

    if (hasServerToken) {
      const headers = { Authorization: `Bearer ${token}` };
      if (accountType === 'firebase') {
        const firebaseUser = auth.currentUser;
        const expectedUid = session?.firebaseUid;
        if (!firebaseUser || !expectedUid || firebaseUser.uid !== expectedUid) {
          throw new Error('Please sign in again with the same Google account, then retry Delete Account.');
        }
        headers['X-Firebase-ID-Token'] = await firebaseUser.getIdToken(true);
      }

      let response;
      try {
        response = await fetch(`${API}/api/me`, { method: 'DELETE', headers });
      } catch {
        throw new Error('Could not reach the account server. Your account has not been confirmed as deleted. Please retry.');
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || 'The server could not confirm account deletion. Your local profile was kept.');
      }
    }

    // Local state is cleared only after the server explicitly confirms deletion.
    try { await signOutFirebaseUser(); } catch { /* Firebase identity may already have been removed server-side. */ }
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    try {
      localStorage.removeItem('chessknockz.profile');
      localStorage.removeItem(SESSION_KEY);
      if (playerId) localStorage.removeItem(`chessknockz.account.${playerId}`);
    } catch { /* Storage unavailable */ }

    sessionRef.current = null;
    sessionPromiseRef.current = null;
    setSessionReady(false);
    setSessionStatus('connecting');
    setServerPlayer(null);
    setServerMatches([]);
    setAccountMode('guest');
    const guestProfile = { ...DEFAULT_PROFILE, history: [], completedPuzzles: [], unlockedThemes: ['classic'], unlockedPieceThemes: ['classic'] };
    profileRef.current = guestProfile;
    setProfile(guestProfile);
    setProfileName('Guest Player');
    try { await ensurePlayerSession('Guest Player'); } catch { setSessionStatus('offline'); }
    notify(hasServerToken
      ? 'Account and associated server data deleted.'
      : 'Offline guest profile cleared from this device only.');
  }, [notify]);
  const logoutAccount = useCallback(async () => {     const token = sessionRef.current?.token;     try { await signOutFirebaseUser(); } catch { /* No Firebase session to sign out. */ }     try {       if (token && API) await fetch(API + '/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
     } catch { /* Local logout must still complete if the server is unavailable. */ }
     localStorage.removeItem(SESSION_KEY);
     localStorage.removeItem('chessknockz.profile');
     sessionRef.current = null;
     sessionPromiseRef.current = null;
     setSessionReady(false);
     setSessionStatus('connecting');
     setServerPlayer(null);
     setServerMatches([]);
     setAccountMode('guest');
     const guestProfile = { ...DEFAULT_PROFILE, history: [], completedPuzzles: [], unlockedThemes: ['classic'], unlockedPieceThemes: ['classic'] };
     profileRef.current = guestProfile;
     setProfile(guestProfile);
     setProfileName('Guest Player');
     try { await ensurePlayerSession('Guest Player'); } catch { setSessionStatus('offline'); }
   }, []);    const activeTime = TIME_CONTROLS.find(item => item.id === timeControl) || TIME_CONTROLS[2];   const currentStatus = statusText(game);   const historyRows = useMemo(() => moveGroups(game), [game]);   const legalMoves = selected ? game.moves({ square: selected, verbose: true }) : [];   const selectedMoves = legalMoves.map(move => move.to);   const visibleBoard = useMemo(() => {     const rows = game.board().map((row, r) => row.map((piece, c) => ({ piece, square: `${'abcdefgh'[c]}${8 - r}` })));     if (orientation === 'black') return rows.reverse().map(row => row.reverse());     return rows;   }, [game, orientation]);    const puzzleThemesList = useMemo(() => {     return Array.from(new Set(       puzzleBank.flatMap(item => Array.isArray(item.themes) ? item.themes : String(item.themes || '').split(' ')).filter(Boolean)     )).sort();   }, [puzzleBank]);    function resetBoard(nextMode = gameMode) {     engineRunRef.current += 1;     activeGameRef.current = true;     stopEngine();     const newGame = createRecordedGame({ white: profile.name || 'Player', black: nextMode === 'ai' ? 'AI' : 'Black Player', timeControl });     setGame(newGame); gameRef.current = newGame;     setSelected(null); setPendingPromotion(null); setThinking(false); setEngineStatus('Ready'); setEngineError('');     setWinner(''); setGameMessage(''); setClocks({ white: activeTime.seconds, black: activeTime.seconds });     setClockStarted(false); switchActiveClockSide('white'); clockExpiredRef.current = false; completedGameRef.current = '';     gameExitPenaltyAppliedRef.current = false;     setOrientation(nextMode === 'online' && myColor === 'b' ? 'black' : 'white');   }    function startGame(nextMode) {     activeGameRef.current = true;     if (nextMode !== 'online') disconnectOnline();     setGameMode(nextMode);     resetBoard(nextMode);     setPage('game');     if (nextMode === 'online') setGameMessage('Private room');   }    function recordFinishedGame(finalGame, explicitWinner = '', onlineStats = null) {     const fingerprint = `${gameMode}:${finalGame.fen()}:${finalGame.history().join(',')}:${explicitWinner}`;     if (completedGameRef.current === fingerprint) return;     completedGameRef.current = fingerprint;     activeGameRef.current = false;     engineRunRef.current += 1;     stopEngine();     setThinking(false);     const didWin = explicitWinner ? explicitWinner === 'Win' : finalGame.isCheckmate() && (gameMode === 'online' ? (myColor === 'w' ? finalGame.turn() === 'b' : finalGame.turn() === 'w') : finalGame.turn() === 'b');     const didDraw = explicitWinner ? explicitWinner === 'Draw' : (finalGame.isDraw() || finalGame.isStalemate());     // A checkmate move already played its dedicated move cue; avoid stacking
    // the same weighted-piece sample again on the result transition.
    if (!finalGame.isCheckmate()) playChessSound(profileRef.current.sound, 'result');     const historyResult = explicitWinner || (finalGame.isDraw() || finalGame.isStalemate() ? 'Draw' : finalGame.isCheckmate() ? (gameMode === 'online' ? (myColor === 'w' ? (finalGame.turn() === 'b' ? 'Win' : 'Loss') : (finalGame.turn() === 'w' ? 'Win' : 'Loss')) : (finalGame.turn() === 'b' ? 'Win' : 'Loss')) : 'Loss');     finalGame.header('Result', historyResult === 'Win' ? (gameMode === 'online' && myColor === 'b' ? '0-1' : '1-0') : historyResult === 'Loss' ? (gameMode === 'online' && myColor === 'b' ? '1-0' : '0-1') : '1/2-1/2');     const historyItem = {       id: `${Date.now()}`, date: new Date().toISOString(), mode: gameMode === 'online' ? (onlineMatchType === 'public' ? 'online' : 'friend') : gameMode,       result: didDraw ? 'Draw' : didWin ? 'Win' : 'Loss', pgn: finalGame.pgn(),       moves: finalGame.history().length, finalFen: finalGame.fen()     };     setProfile(previous => ({       ...previous,       wins: onlineStats?.wins ?? previous.wins + (historyItem.result === 'Win' ? 1 : 0),       losses: onlineStats?.losses ?? previous.losses + (historyItem.result === 'Loss' ? 1 : 0),       draws: onlineStats?.draws ?? previous.draws + (historyItem.result === 'Draw' ? 1 : 0),       rating: onlineStats?.rating ?? previous.rating,
      peakRating: onlineStats?.peakRating ?? Math.max(Number(previous.peakRating) || Number(previous.rating) || INITIAL_ARENA_RATING, Number(onlineStats?.rating) || 0),              gems: previous.gems + (historyItem.result === 'Win' ? 20 : historyItem.result === 'Draw' ? 8 : 3),       history: [historyItem, ...previous.history].slice(0, 40)     }));     if (onlineStats) setServerPlayer(onlineStats);     setWinner(historyItem.result);     setTimeout(() => showInterstitial(), 900);     const resultMessage = historyItem.result === 'Win' ? 'Victory.' : historyItem.result === 'Draw' ? 'Game drawn.' : 'Game complete.';
    setGameMessage(resultMessage);   }    recordFinishedGameRef.current = recordFinishedGame;    function finishByResignation() {     if (game.isGameOver()) return;     if (gameMode === 'online') { socketRef.current?.emit('resign', { room: roomCode }); return; }     recordFinishedGame(game, 'Loss');   }    useEffect(() => {     if (!clockStarted || gameMode === 'online' || winner) return undefined;     clockLastTickRef.current = Date.now();     const interval = setInterval(() => {       if (clockExpiredRef.current) return;       const now = Date.now();       const elapsedMs = Math.max(0, now - clockLastTickRef.current);       clockLastTickRef.current = now;       const side = activeClockSideRef.current;       clockRemainderMsRef.current += elapsedMs;       const elapsedSeconds = Math.floor(clockRemainderMsRef.current / 1000);       if (elapsedSeconds < 1) return;       clockRemainderMsRef.current -= elapsedSeconds * 1000;       setClocks(previous => {         const nextValue = Math.max(0, previous[side] - elapsedSeconds);         if (nextValue === 0 && !clockExpiredRef.current) {           clockExpiredRef.current = true;           queueMicrotask(() => recordFinishedGameRef.current?.(gameRef.current, side === 'white' ? 'Loss' : 'Win'));         }         return { ...previous, [side]: nextValue };       });     }, 100);     return () => clearInterval(interval);   }, [clockStarted, gameMode, winner]);    async function askComputer(position) {     if (!activeGameRef.current || gameRef.current.fen() !== position.fen()) return;     const runId = ++engineRunRef.current;     setThinking(true); setEngineStatus('Thinking'); setEngineError('');     try {       const rawSkill = Math.max(0, Math.min(20, Number(skill) ?? 8));
      const thinkStart = Date.now();
      let uci = null;
      if (rawSkill <= 6) {
        const legal = position.moves({ verbose: true });
        if (legal.length > 0 && Math.random() < (0.42 - rawSkill * 0.04)) {
          const pick = legal[Math.floor(Math.random() * legal.length)];
          uci = `${pick.from}${pick.to}${pick.promotion || ''}`;
        } else {
          uci = await bestMove(position.fen(), 0, rawSkill <= 3 ? 1 : 2);
        }
      } else if (rawSkill <= 13) {
        const midSkill = Math.max(2, Math.min(9, Math.round((rawSkill - 5) * 1.1)));
        const midDepth = Math.max(3, Math.min(6, Math.round(rawSkill / 2)));
        uci = await bestMove(position.fen(), midSkill, midDepth);
      } else {
        const hardDepth = Math.max(7, Math.min(12, rawSkill - 7));
        uci = await bestMove(position.fen(), rawSkill, hardDepth);
      }
      const isBullet = timeControl === '1+0';
     const targetThinkMs = isBullet
  ? Math.floor((1200 + Math.random() * 1000) * 0.7)
  : Math.floor((1500 + Math.random() * 1500) * 0.7);
      const elapsedThink = Date.now() - thinkStart;
      if (elapsedThink < targetThinkMs) {
        await new Promise(resolve => setTimeout(resolve, targetThinkMs - elapsedThink));
      }       if (runId !== engineRunRef.current || !activeGameRef.current || gameRef.current.fen() !== position.fen()) return;       if (!uci || uci.length < 4) throw new Error('No engine move returned');       const next = cloneRecordedChess(position, { from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4] } : {}) });       if (!next) throw new Error('Engine returned an illegal move');       const made = next.history({ verbose: true }).slice(-1)[0];       playChessSound(profileRef.current.sound, getMoveSoundKind(next, made), getChessMoveSoundKey(next, made));       setGame(next); gameRef.current = next; switchActiveClockSide(next.turn() === 'w' ? 'white' : 'black'); setEngineStatus('Ready');       if (next.isGameOver()) recordFinishedGame(next);     } catch (error) {       if (runId !== engineRunRef.current || !activeGameRef.current) return;       setEngineStatus('Unavailable'); setEngineError(error?.message || 'Engine failed to start');       notify('AI engine could not start. Please retry.');     } finally { if (runId === engineRunRef.current) setThinking(false); }   }    function performMove(from, to, promotion = 'q') {     if (game.isGameOver() || winner || thinking) return;     if (gameMode === 'ai' && game.turn() !== 'w') return;     if (gameMode === 'online' && (game.turn() !== myColor || opponentName === 'Waiting for player')) return;     if (gameMode === 'online') {
      if (pendingOnlineMoveRef.current) { notify('Please wait for the previous move to be confirmed.'); return; }
      if (!socketRef.current?.connected) { notify('Reconnecting to the game server. Please wait before moving.'); return; }
    }
    const next = cloneRecordedChess(game, { from, to, promotion });
    if (!next) return;
    const move = next.history({ verbose: true }).slice(-1)[0];
    let onlinePayload = null;
    if (gameMode === 'online') {
      const eventId = createOnlineMoveEventId();
      onlinePayload = { room: roomCode, from, to, promotion, eventId };
      pendingOnlineMoveRef.current = { eventId, room: String(roomCode || '').toUpperCase(), payload: onlinePayload, sentAt: performance.now() }; // CHESS_KNOCKZ_MOVE_LATENCY_DIAGNOSTICS_V1
    }
    playChessSound(profileRef.current.sound, getMoveSoundKind(next, move), getChessMoveSoundKey(next, move));
    setGame(next); gameRef.current = next; switchActiveClockSide(next.turn() === 'w' ? 'white' : 'black'); setSelected(null); setPendingPromotion(null);
    if (!clockStarted) setClockStarted(true);
    if (gameMode !== 'online' && activeTime.increment > 0) {
      const moverClock = game.turn() === 'w' ? 'white' : 'black';
      setClocks(previous => ({ ...previous, [moverClock]: previous[moverClock] + activeTime.increment }));
    }
    if (gameMode === 'online') socketRef.current.emit('move', onlinePayload);    if (next.isGameOver()) {       if (gameMode === 'online') setGameMessage('Final move sent. Waiting for server confirmation...');       else recordFinishedGame(next);       return;     }     if (gameMode === 'ai' && next.turn() === 'b') askComputer(next);   }    function onSquareClick(square) {     if (thinking || winner || game.isGameOver()) return;     if (gameMode === 'ai' && game.turn() !== 'w') return;     if (gameMode === 'online' && game.turn() !== myColor) return;     if (gameMode === 'online' && opponentName === 'Waiting for player') { notify('Waiting for your opponent to join the room.'); return; }     const piece = game.get(square);     if (selected && selectedMoves.includes(square)) {       const candidate = legalMoves.find(move => move.to === square);       if (candidate?.flags?.includes('p')) {         setPendingPromotion({ from: selected, to: square });       } else performMove(selected, square);       return;     }     if (piece && piece.color === game.turn()) setSelected(square);     else setSelected(null);   }    function startFreshGame() {     if (!winner && game.history().length > 0 && !window.confirm('Start a new game and discard this unfinished match?')) return;     resetBoard(gameMode);   }    function undoMove() {     if (gameMode === 'online' || (gameMode === 'ai' && !aiUndoEnabled) || game.history().length === 0 || thinking || winner) return;     engineRunRef.current += 1;     const next = cloneRecordedChess(game);     next.undo();     if (gameMode === 'ai' && next.turn() === 'b' && next.history().length) next.undo();     setGame(next); gameRef.current = next; switchActiveClockSide(next.turn() === 'w' ? 'white' : 'black'); setSelected(null); setWinner(''); setGameMessage(''); completedGameRef.current = '';     stopEngine(); setEngineStatus('Ready'); setClockStarted(next.history().length > 0); clockExpiredRef.current = false;   }    function restoreOnlineSnapshot(snapshot) {
    try {
      return restoreOnlineGame(snapshot, gameRef.current);
    } catch (error) {
      console.error('Authoritative online game history could not be restored:', error);
      setMultiplayerError('The server game history could not be verified. Reconnect before continuing.');
      notify('Game history could not be verified. Please reconnect before continuing.');
      return null;
    }
  }

  function applyRoomConnection(data, resumed = false) {     if (document.activeElement instanceof HTMLElement) document.activeElement.blur();     keyboardOpenRef.current = false;     document.documentElement.classList.remove('ck-keyboard-open');     restoreBannerToBottom().catch(err => console.warn('AdMob room-transition restore failed:', err));     const state = data.state || data;     const fen = state.fen || data.fen;     const joinedGame = fen ? restoreOnlineSnapshot({ fen, pgn: state.pgn ?? data.pgn }) : null;     if (!joinedGame) return false;     matchmakingIntentRef.current = null;     setMatchmaking(false);     setRoomCode(data.room || state.room);     setOnlineMatchType(data.matchType === 'public' || state.matchType === 'public' ? 'public' : 'private');     setMyColor(data.color); myColorRef.current = data.color;     completedGameRef.current = '';     setOpponentName(data.opponent || 'Waiting for player'); setOpponentCountry(state.players?.find(item => item.color !== data.color)?.country || '');     setGame(joinedGame); gameRef.current = joinedGame;     if (state.clock) setClocks({ white: Math.ceil(state.clock.wMs / 1000), black: Math.ceil(state.clock.bMs / 1000) });     setClockStarted(Boolean(state.started));     if (state.timeControl) setTimeControl(state.timeControl);     setGameMode('online'); setPage('game'); setWinner('');     setGameMessage(resumed ? 'Connection restored. Game state synchronised.' : 'Online duel connected.');     setOrientation(data.color === 'b' ? 'black' : 'white');     if (resumed) notify('Reconnected to your game.');     else notify(`Joined room ${data.room}`);     return true;   }    function getSocket() {     if (socketRef.current) return socketRef.current;     const session = sessionRef.current;     if (!session?.token) {       ensurePlayerSession().then(() => { if (page === 'online') getSocket(); }).catch(() => notify('Multiplayer server is unavailable.'));       return null;     }     if (!API) {       setOnlineConnected(false); setSessionStatus('offline');       setMultiplayerError('Multiplayer server URL is not configured.');       notify('Multiplayer server URL is not configured.');       return null;     }     const socket = io(API, {
      auth: { token: session.token },
      transports: ['websocket', 'polling'], timeout: 20000,
      reconnection: true, reconnectionAttempts: Infinity,
      reconnectionDelay: 1000, reconnectionDelayMax: 8000,
      randomizationFactor: 0.5
    });
    socketRef.current = socket;
    socket.on('connect', () => {
      setOnlineConnected(true);
      setSessionStatus('ready');
      setMultiplayerError('');
      socket.__authRetried = false;
      const intent = matchmakingIntentRef.current;
      if (intent?.timeControl) socket.emit('find-match', { timeControl: intent.timeControl });
    });
    socket.on('disconnect', reason => {
      setMatchmakingOffer(null);
      setOnlineConnected(false);
      if (matchmakingIntentRef.current) setMultiplayerError('Connection interrupted. Reconnecting to the arena…');
      else if (reason !== 'io client disconnect') setMultiplayerError('Arena connection lost. Use Retry connection to reconnect.');
    });
    socket.on('arena-stats', stats => {       if (stats && typeof stats.onlinePlayers === 'number') {         setArenaStats({           onlinePlayers: stats.onlinePlayers,           queuedPlayers: stats.queuedPlayers || 0,           activeGames: stats.activeGames || 0,           pendingOffers: stats.pendingOffers || 0         });       }     });     socket.on('connect_error', error => {
      setOnlineConnected(false);
      if (error?.message === 'Unauthorized player session.' && !socket.__authRetried) {
        socket.__authRetried = true;
        (async () => {
          try {
            const refreshedSession = await ensurePlayerSession();
            if (!refreshedSession?.token || String(refreshedSession.token).startsWith('local_')) {
              throw new Error('A valid server session is not available. Sign in again to use multiplayer.');
            }
            socket.auth = { token: refreshedSession.token };
            socket.connect();
            return;
          } catch (refreshError) {
            setMultiplayerError(refreshError?.message || 'Your session could not be refreshed.');
            notify('Could not refresh your arena session.');
          }
        })();
        return;
      }
      setMultiplayerError(`Arena connection failed: ${error?.message || 'Check your network connection.'}`);
      // connect_error can fire on every automatic retry; avoid repeated toast spam.
      if (error?.message === 'Unauthorized player session.') notify('Your arena session expired. Please sign in again.');
    });
    socket.on('authenticated', data => { if (data.player) setServerPlayer(data.player); });
    socket.on('matchmaking-queued', data => {
      setMatchmaking(true);
      setMultiplayerError('');
      if (data?.timeControl) matchmakingIntentRef.current = { ...(matchmakingIntentRef.current || {}), timeControl: data.timeControl };
      if (!data?.offerPending) notify('Searching for an opponent...');
    });
    socket.on('matchmaking-offer', offer => {
      if (!offer?.offerId || !offer?.opponent) return;
      setMatchmaking(true);
      setMultiplayerError('');
      setMatchmakingOffer({ ...offer, myResponse: offer.yourResponse || null, statusMessage: offer.yourResponse ? 'You already accepted. Waiting for the other player.' : offer.opponentAccepted ? 'The other player accepted. Your response is still needed.' : '' });
      notify('A rating-gap match offer is available.');
    });
    socket.on('matchmaking-offer-status', data => {
      setMatchmakingOffer(previous => {
        if (!previous || previous.offerId !== data?.offerId) return previous;
        return {
          ...previous,
          myResponse: data.status === 'accepted_waiting' || data.status === 'both_accepted' ? 'accepted' : previous.myResponse,
          statusMessage: data.message || (data.status === 'opponent_accepted' ? 'The other player accepted. Your decision is still needed.' : '')
        };
      });
    });
    socket.on('matchmaking-offer-ended', data => {
      setMatchmakingOffer(previous => previous?.offerId === data?.offerId ? null : previous);
      if (data?.requeued) {
        setMatchmaking(true);
        notify(data.message || 'Both players are back in the queue. Searching for another opponent...');
      } else {
        matchmakingIntentRef.current = null;
        setMatchmaking(false);
        notify(data?.message || 'Your search has stopped.');
      }
    });
    socket.on('matchmaking-cancelled', () => {
      matchmakingIntentRef.current = null;
      setMatchmakingOffer(null);
      setMatchmaking(false);
    });
    socket.on('matchmaking-error', data => {
      const preserveSearchForRetry = data?.requeue === true && Boolean(matchmakingIntentRef.current);
      if (!preserveSearchForRetry) { matchmakingIntentRef.current = null; setMatchmakingOffer(null); }
      setMatchmaking(preserveSearchForRetry);
      const message = data?.message || 'Matchmaking stopped. Please try again.';
      setMultiplayerError(message);
      notify(message);
      if (data?.reconnect) {
        // Re-open the authenticated session. If the ambiguous room write did
        // not commit, the retained intent safely re-enters the queue instead.
        if (socket.connected) socket.disconnect();
        socket.connect();
      }
    });
    socket.on('room-joined', data => {
      const pending = pendingOnlineMoveRef.current;
      const joinedRoom = String(data?.room || data?.state?.room || '').toUpperCase();
      if (pending && pending.room !== joinedRoom) pendingOnlineMoveRef.current = null;
      applyRoomConnection(data, false);
    });
    socket.on('room-resumed', data => {
      matchmakingIntentRef.current = null;
      if (!applyRoomConnection(data, true)) return;
      const pending = pendingOnlineMoveRef.current;
      const resumedRoom = String(data?.room || data?.state?.room || '').toUpperCase();
      if (pending && pending.room === resumedRoom && socket.connected) socket.emit('move', pending.payload);
    });
    socket.on('move-accepted', data => {
      const pending = pendingOnlineMoveRef.current;
      if (pending && data?.eventId === pending.eventId) pendingOnlineMoveRef.current = null;
    });     socket.on('room-closed', data => {
      pendingOnlineMoveRef.current = null;
      matchmakingIntentRef.current = null;
      setMatchmakingOffer(null);
      setMatchmaking(false);
      setRoomCode('');
      setChat([]);
      setClockStarted(false);
      setOnlineConnected(false);
      if (pageRef.current === 'game' && gameMode === 'online') setPage('home');
      notify(data?.message || 'This online room has closed.');
    });     socket.on('player-joined', data => { setOpponentName(data.name || 'Opponent'); setOpponentCountry(data.country || ''); notify('Your opponent joined the room.'); });     socket.on('room-presence', data => {       const syncedGame = restoreOnlineSnapshot(data); if (!syncedGame) return; setGame(syncedGame); gameRef.current = syncedGame;       const rival = data.players?.find(item => item.color !== myColorRef.current);       if (rival) { setOpponentName(!rival.connected && data.started ? `${rival.name} · reconnecting` : rival.name); setOpponentCountry(rival.country || ''); }       if (data.clock) setClocks({ white: Math.ceil(data.clock.wMs / 1000), black: Math.ceil(data.clock.bMs / 1000) });       setClockStarted(Boolean(data.started));     });     socket.on('state', data => {       const prevFen = gameRef.current?.fen();       const serverGame = restoreOnlineSnapshot(data); if (!serverGame) return;
      // CHESS_KNOCKZ_MOVE_LATENCY_DIAGNOSTICS_V1: server timings are opt-in via CHESS_MOVE_DIAGNOSTICS.
      if (data.moveDiagnostics?.eventId) {
        const pendingMove = pendingOnlineMoveRef.current;
        const clientElapsedMs = pendingMove?.eventId === data.moveDiagnostics.eventId && Number.isFinite(pendingMove.sentAt)
          ? Math.max(0, performance.now() - pendingMove.sentAt)
          : null;
        console.info('[ChessKnockz move latency]', {
          ...data.moveDiagnostics,
          clientElapsedMs,
          perspective: clientElapsedMs == null ? 'opponent-or-unmatched' : 'moving-player',
        });
      }       if (prevFen && prevFen !== serverGame.fen()) {         const lastVerbose = serverGame.history({ verbose: true }).slice(-1)[0];         /* CHESS_KNOCKZ_REMOTE_SOUND_ECHO_GUARD_V4 */
        if (lastVerbose && lastVerbose.color !== myColorRef.current) {
          playChessSound(profileRef.current.sound, getMoveSoundKind(serverGame, lastVerbose), getChessMoveSoundKey(serverGame, lastVerbose));
        }       }       setGame(serverGame); gameRef.current = serverGame;       if (data.clock) setClocks({ white: Math.ceil(data.clock.wMs / 1000), black: Math.ceil(data.clock.bMs / 1000) });       setClockStarted(Boolean(data.started));     });     socket.on('clock', data => {       setClocks({ white: Math.ceil(data.wMs / 1000), black: Math.ceil(data.bMs / 1000) });       setClockStarted(Boolean(data.started));     });     socket.on('chat', message => setChat(previous => [...previous.slice(-39), message]));     socket.on('game-ended', data => {       leaderboardResponseCache.clear();
      matchHistoryFetchedAtRef.current = 0;
      const playerId = sessionRef.current?.playerId;       const onlineStats = playerId ? data.playerStats?.[playerId] : null;       const outcome = data.winnerColor ? (data.winnerColor === myColorRef.current ? 'Win' : 'Loss') : 'Draw';       const finalGame = data?.fen ? restoreOnlineSnapshot(data) : gameRef.current;       if (finalGame) { setGame(finalGame); gameRef.current = finalGame; recordFinishedGameRef.current?.(finalGame, outcome, onlineStats); }       const ratingDelta = playerId ? data.ratingChanges?.[playerId] : undefined;
      const verifiedArenaElo = data.rated === true
        && data.match?.ratingSystem === ARENA_RATING_SYSTEM
        && Number(data.match?.ratingKFactor) === ELO_K_FACTOR;
      const rankedResultText = !data.rated
        ? ' Friend match: unranked; no Arena Elo awarded.'
        : verifiedArenaElo
          ? ` Arena Elo ${ratingDelta === undefined ? 'updated' : `${ratingDelta >= 0 ? '+' : ''}${ratingDelta}`}.`
          : ' Ranked result completed. Rating system not verified; check your Profile before relying on the result.';       setGameMessage(`${data.message || 'The game has ended.'}${rankedResultText}`);
      /* The socket event already carries authoritative playerStats. Avoid
         immediately downloading match history and the full leaderboard;
         Profile and Rankings refresh on demand when opened. */     });     socket.on('draw-offer', data => { const accept = window.confirm(`${data.from || 'Your opponent'} offers a draw. Accept?`); socket.emit('draw-response', { room: data.room, accept }); });     socket.on('draw-offer-sent', () => notify('Draw offer sent to your opponent.'));     socket.on('draw-declined', () => notify('Your opponent declined the draw.'));     socket.on('rematch-status', data => notify(data.accepted === 1 ? 'Rematch requested. Waiting for your opponent.' : 'Both players ready.'));     socket.on('rematch-started', () => { activeGameRef.current = true; setWinner(''); setGameMessage('Rematch started'); completedGameRef.current = ''; setClockStarted(true); });     socket.on('room-error', error => {
      const hasRoomState = Boolean(error?.state?.fen || error?.fen);
      if (hasRoomState) {
        const syncedGame = restoreOnlineSnapshot(error.state || { fen: error.fen, pgn: error.pgn });
        if (syncedGame) { pendingOnlineMoveRef.current = null; setGame(syncedGame); gameRef.current = syncedGame; }
        if (error.state?.clock) setClocks({ white: Math.ceil(error.state.clock.wMs / 1000), black: Math.ceil(error.state.clock.bMs / 1000) });
      } else if (matchmakingIntentRef.current) {
        matchmakingIntentRef.current = null;
        setMatchmaking(false);
        setMultiplayerError(error?.message || 'Matchmaking stopped. Please try again.');
      }
      notify(error.message || 'Room error.');
    });     return socket;   }    function retryMultiplayerConnection() {
    ensurePlayerSession().then(refreshedSession => {
      const socket = getSocket();
      if (!socket) return;
      const token = refreshedSession?.token || sessionRef.current?.token;
      if (token) socket.auth = { token };
      setMultiplayerError('Reconnecting to the arena…');
      // A connected transport can still have failed its room-resume request;
      // a deliberate disconnect/connect reruns authenticated server recovery.
      if (socket.connected) socket.disconnect();
      socket.connect();
    }).catch(error => {
      const message = error?.message || 'Arena server is still unavailable.';
      setMultiplayerError(message);
      notify(message);
    });
  }

  function respondToMatchmakingOffer(accept) {
    const offer = matchmakingOffer;
    const socket = socketRef.current;
    if (!offer?.offerId || !socket?.connected) {
      notify('Reconnect to the arena before responding to this offer.');
      return;
    }
    if (offer.myResponse) return;
    setMatchmakingOffer(previous => previous?.offerId === offer.offerId
      ? { ...previous, myResponse: accept ? 'accepted' : 'declined', statusMessage: accept ? 'You accepted. Waiting for the other player.' : 'Declining this offer returns both players to the queue.' }
      : previous);
    socket.emit('matchmaking-offer-response', { offerId: offer.offerId, accept: Boolean(accept) });
  }

  function findOnlineMatch() {
    matchmakingIntentRef.current = { timeControl };
    setMatchmaking(true);
    setMultiplayerError('');
    const socket = getSocket();
    if (!socket) {
      matchmakingIntentRef.current = null;
      setMatchmaking(false);
      return;
    }
    if (socket.connected) socket.emit('find-match', { timeControl });
    else socket.connect(); // connect handler submits retained intent after recovery
  }    function createRoom() {     const socket = getSocket();     if (!socket) return;     const create = () => socket.emit('create-room', { timeControl });     if (socket.connected) create(); else socket.once('connect', create);   }    function joinRoom() {     const code = roomInput.trim().toUpperCase();     if (!/^[A-Z0-9]{8}$/.test(code)) { notify('Enter the full 8-character room code.'); return; }     const socket = getSocket();     if (!socket) return;     if (document.activeElement instanceof HTMLElement) document.activeElement.blur();     const join = () => socket.emit('join-room', { room: code });     if (socket.connected) join(); else socket.once('connect', join);   }    function sendChat() {     const message = chatText.trim();     if (!message || !roomCode) return;     socketRef.current?.emit('chat', { room: roomCode, text: message }); setChatText('');   }    async function copyRoomInvite() {     if (!roomCode) return;     try { await navigator.clipboard.writeText(roomCode); notify(`Invite code ${roomCode} copied.`); }     catch { notify(`Share this invite code: ${roomCode}`); }   }    function exportLocalData() {     const payload = {       product: 'Chess Knockz - Duel Arena',       version: '0.6.0',       exportedAt: new Date().toISOString(),       profile     };     const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });     const url = URL.createObjectURL(blob);     const link = document.createElement('a');     link.href = url; link.download = `chess-knockz-profile-${new Date().toISOString().slice(0, 10)}.json`;     document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);     notify('Profile backup exported.');   }    const activePuzzle = puzzleBank[puzzleIndex] || null;    function loadPuzzle(index) {
    puzzleSolveRecordedRef.current = null;     const item = puzzleBank[index];     if (!item) return;     try {       const pGame = new Chess(item.fen);       setPuzzleIndex(index); setPuzzleGame(pGame); setPuzzleSelected(null); setPuzzleFeedback('Find the best move.'); setPuzzleHintMove(null); setPuzzleHintBusy(false); puzzleHintBusyRef.current = false; setPuzzleFreeHintUsed(hasUsedFreePuzzleHint(item));       setPuzzleSolved(false); setPuzzleFailed(false); setPuzzleAttempts(0); setPuzzleFailed(false); setPuzzleFailed(false); setPuzzleWrongAttempts(0); setPuzzleSolutionIndex(0); setPuzzleAttempts(0);     } catch { setPuzzleFeedback('This puzzle could not be loaded. Choose another puzzle.'); }   }    function puzzleMatchesFilters(item, difficulty = puzzleFilter, theme = puzzleTheme) {     if (!item) return false;     const rating = Number(item.rating) || 0;     const tier = rating < 1000 ? 'Easy' : rating < 1500 ? 'Medium' : rating < 2000 ? 'Hard' : 'Expert';     if (difficulty !== 'All' && tier !== difficulty) return false;     const themes = Array.isArray(item.themes) ? item.themes : String(item.themes || '').split(' ');     return theme === 'All' || themes.includes(theme);   }    function changePuzzleFilter(value) {     setPuzzleFilter(value);     const first = puzzleBank.findIndex(item => puzzleMatchesFilters(item, value, puzzleTheme));     if (first >= 0) loadPuzzle(first);   }    function changePuzzleTheme(value) {     setPuzzleTheme(value);     const first = puzzleBank.findIndex(item => puzzleMatchesFilters(item, puzzleFilter, value));     if (first >= 0) loadPuzzle(first);   }    async function nextPuzzle() {
    if (!puzzleBank.length) return;
    const matching = puzzleBank.map((item, index) => ({ item, index })).filter(({ item }) => puzzleMatchesFilters(item));
    if (!matching.length) return;
    const current = matching.findIndex(entry => entry.index === puzzleIndex);
    const nextIndex = matching[(current + 1) % matching.length].index;

    // Only interrupt at a completed-puzzle transition, never during a puzzle or after a failed attempt.
    if (puzzleSolved && puzzleInterstitialProgressRef.current >= 5) {
      const adShown = await showInterstitial();
      if (adShown) {
        puzzleInterstitialProgressRef.current = 0;
        try { localStorage.setItem('chessknockz.puzzleInterstitialProgress.v1', '0'); } catch { /* Storage unavailable */ }
      }
    }
    // If no ad is loaded, continue immediately and retain the pending count for the next solved-puzzle transition.
    loadPuzzle(nextIndex);
  }    function clickPuzzleSquare(square) {     if (puzzleSolved || puzzleFailed || !activePuzzle || puzzleHintBusyRef.current) return;     const moves = puzzleSelected ? puzzleGame.moves({ square: puzzleSelected, verbose: true }) : [];     const piece = puzzleGame.get(square);     if (puzzleSelected && moves.some(move => move.to === square)) {       const candidate = moves.find(move => move.to === square);       const uci = `${candidate.from}${candidate.to}${candidate.promotion || ''}`;       const expected = activePuzzle.moves[puzzleSolutionIndex];       if (uci === expected) {         const next = new Chess(puzzleGame.fen());         next.move({ from: candidate.from, to: candidate.to, promotion: candidate.promotion || 'q' });         let nextIndex = puzzleSolutionIndex + 1;         if (nextIndex < activePuzzle.moves.length) {           const reply = activePuzzle.moves[nextIndex];           const from = reply.slice(0, 2), to = reply.slice(2, 4), promotion = reply[4];           try { next.move({ from, to, promotion: promotion || 'q' }); nextIndex += 1; } catch {}         }         setPuzzleGame(next); setPuzzleSelected(null); setPuzzleHintMove(null); setPuzzleSolutionIndex(nextIndex);         if (nextIndex >= activePuzzle.moves.length || next.isCheckmate()) {           setPuzzleSolved(true); setPuzzleFeedback('Puzzle solved! Well calculated.');
          if (puzzleSolveRecordedRef.current !== activePuzzle.id) {
            puzzleSolveRecordedRef.current = activePuzzle.id;
            puzzleInterstitialProgressRef.current = Math.min(5, (Number(puzzleInterstitialProgressRef.current) || 0) + 1);
            try { localStorage.setItem('chessknockz.puzzleInterstitialProgress.v1', String(puzzleInterstitialProgressRef.current)); } catch { /* Storage unavailable */ }
          }
          // Update local progress immediately; sync IDs in batches in the
          // background. The next Rankings load will pull the confirmed count.
          queuePuzzleCompletion(String(activePuzzle.id));
          if (!profile.completedPuzzles?.includes(activePuzzle.id)) {             updateProfile({ puzzlesSolved: (Number(profile.puzzlesSolved) || 0) + 1, gems: (Number(profile.gems) || 0) + 15, completedPuzzles: [...(profile.completedPuzzles || []), activePuzzle.id] });
            notify('Puzzle solved! +15 cosmetic gems.');           }         } else setPuzzleFeedback('Correct. Find the next move.');       } else {
          const nextWrong = (Number(puzzleAttempts) || 0) + 1;
          setPuzzleAttempts(nextWrong);
          setPuzzleSelected(null);
          if (nextWrong >= 3) {
            setPuzzleFailed(true);
            setPuzzleFeedback('You lost this round. Move to next puzzle.');
          } else {
            setPuzzleFeedback(`Not the best move (${nextWrong}/3 chances used). Try again.`);
          }
        }       return;     }     if (piece && piece.color === puzzleGame.turn()) setPuzzleSelected(square); else setPuzzleSelected(null);   }    async function hintPuzzle() {
    if (!activePuzzle || puzzleSolved || puzzleFailed || puzzleHintBusyRef.current) return;

    // Puzzle-bank FEN is already after the opponent setup move; the current
    // solution index is the next legal solver move. Keep this validation intact.
    const rawMove = activePuzzle.moves?.[puzzleSolutionIndex];
    if (typeof rawMove !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(rawMove)) {
      setPuzzleFeedback('A hint is not available for this position. Try reloading the puzzle.');
      return;
    }

    const move = rawMove.toLowerCase();
    const from = move.slice(0, 2);
    const to = move.slice(2, 4);
    const promotion = move.slice(4);
    const piece = puzzleGame.get(from);
    const legalMove = piece && piece.color === puzzleGame.turn()
      ? puzzleGame.moves({ square: from, verbose: true }).find(candidate =>
          candidate.to === to && (candidate.promotion || '') === promotion
        )
      : null;

    if (!legalMove) {
      setPuzzleSelected(null);
      setPuzzleHintMove(null);
      setPuzzleFeedback('The saved hint does not match this board position. Please reload this puzzle.');
      console.warn('Puzzle hint/solution mismatch:', activePuzzle.id, puzzleGame.fen(), move);
      return;
    }

    puzzleHintBusyRef.current = true;
    setPuzzleHintBusy(true);
    setPuzzleHintMove(null);
    try {
      const freeHintAlreadyUsed = puzzleFreeHintUsed || hasUsedFreePuzzleHint(activePuzzle);
      if (freeHintAlreadyUsed) {
        const reward = await showRewardedAd();
        if (!reward?.ok) {
          setPuzzleFeedback(reward?.reason || 'The rewarded video is not available yet. Please try again.');
          return;
        }
      } else {
        rememberFreePuzzleHint(activePuzzle);
        setPuzzleFreeHintUsed(true);
      }

      // The travelling piece is a visual guide only; the puzzle FEN is not changed.
      setPuzzleSelected(null);
      setPuzzleHintMove({ from, to, promotion, id: `${Date.now()}-${Math.random()}` });
      const pieceNames = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
      const promotionNames = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
      const instruction = `Move the ${pieceNames[piece.type] || 'piece'} from ${from.toUpperCase()} to ${to.toUpperCase()}`;
      setPuzzleFeedback(promotion
        ? `${instruction}, then promote to a ${promotionNames[promotion]}.`
        : `${instruction}.`);
    } finally {
      puzzleHintBusyRef.current = false;
      setPuzzleHintBusy(false);
    }
  }  function resetPuzzle() { if (puzzleFailed) return;     if (activePuzzle) loadPuzzle(puzzleIndex);     else { setPuzzleGame(new Chess(dailyPuzzle.fen)); setPuzzleSelected(null); setPuzzleHintMove(null); setPuzzleFeedback(''); setPuzzleSolved(false); setPuzzleFailed(false); setPuzzleAttempts(0); setPuzzleFailed(false); setPuzzleFailed(false); setPuzzleWrongAttempts(0); }   }    function buyTheme(theme) {     if (profile.unlockedThemes.includes(theme.id)) { updateProfile({ theme: theme.id }); return; }     if (profile.gems < theme.price) { notify('Not enough gems yet.'); return; }     updateProfile({ gems: profile.gems - theme.price, theme: theme.id, unlockedThemes: [...profile.unlockedThemes, theme.id] });     notify(`${theme.name} board unlocked`);   }    const navItems = [     { id: 'online', label: 'Battle online', icon: Wifi },     { id: 'friend', label: 'Battle with Friend', icon: Users },     { id: 'ai', label: 'Battle with AI', icon: Bot },     { id: 'puzzles', label: 'Puzzles', icon: Target },     { id: 'rankings', label: 'Rankings', icon: Trophy }   ];   async function watchAdForGems() { const res = await showRewardedAd(); if (res && res.ok) { const cur = Number(profileRef.current?.gems ?? profile.gems ?? 0) || 0; updateProfile({ gems: cur + 25 }); notify('+ earned!'); } else { notify((res && res.reason) || 'Ad not ready yet. Try again shortly.'); } }   function buyPieceTheme(pt) { const owned = profile.unlockedPieceThemes || ['classic']; if (owned.includes(pt.id)) { updateProfile({ pieceTheme: pt.id }); return; } if (profile.gems < pt.price) { notify('Not enough gems yet.'); return; } updateProfile({ gems: profile.gems - pt.price, pieceTheme: pt.id, unlockedPieceThemes: [...owned, pt.id] }); notify(pt.name + ' pieces unlocked!'); }   const currentTheme = boardThemes.find(item => item.id === profile.theme) || boardThemes[0];    return <div className={`app-shell ${profile.darkMode ? 'dark' : 'light'} ${page !== 'game' ? 'with-mobile-nav' : ''} piece-theme-${profile.pieceTheme || 'classic'}`}>     {splash && <div className="splash-screen"><div className="splash-emblem"><img src="/chess-knockz-logo-transparent.png" alt="Chess Knockz Duel Arena"/><i/><b/></div><div className="splash-tagline">THE ARENA IS YOURS</div><div className="splash-loading"><span/></div><div className="splash-tip"><small>QUICK CHESS TIP</small><b>{['Control the centre before attacking.','Develop your knights and bishops early.','Keep your king safe. Castle when it is sound.','Look for checks, captures and threats.'][splashTip]}</b></div><small className="splash-preparing">PREPARING YOUR ARENA</small></div>}     <aside className={`sidebar ${mobileMenu ? 'open' : ''}`}>       <button className="brand-lockup" onClick={() => navigateTo('home')}><span className="brand-shield"><img src="/chess-knockz-emblem.webp" alt=""/></span><span><b>CHESS KNOCKZ</b><small>DUEL ARENA</small></span></button>       <div className="nav-label">CHOOSE YOUR BATTLE</div>       <nav className="side-nav">{navItems.map(item => <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => (item.id === 'online' ? openOnline() : navigateTo(item.id))}><item.icon size={18}/><span>{item.label}</span>{item.id === 'puzzles' && <span className="nav-dot"/>}</button>)}</nav>     </aside>      <main className="main-area">       <header className="topbar">         <div className="topbar-leading">           <button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Open navigation"><Menu size={20}/></button>           <div className="breadcrumb"><span>DUEL ARENA</span><i>/</i>{page.replace('-', ' ').toUpperCase()}</div>           <button type="button" className="mobile-player-chip ck-account-trigger" onClick={() => setAccountMenuOpen(open => !open)} aria-label="Open account menu" aria-haspopup="menu" aria-expanded={accountMenuOpen}>             <span className="mobile-player-avatar">{(profile.name || 'G').slice(0, 1).toUpperCase()}</span>             <span className="mobile-player-copy"><b>{profile.name || 'Guest Player'}</b><small>{Number(serverPlayer?.rating ?? profile.rating ?? INITIAL_ARENA_RATING).toLocaleString()} ARENA ELO</small></span>           </button>         </div>         <div className="topbar-actions">           <span className="streak-pill" title="Consecutive daily visits"><Flame size={14}/><b>{profile.streak || 0}</b></span>           <button className="gem-pill" onClick={() => navigateTo('rewards')}><Gem size={16}/><b>{profile.gems.toLocaleString()}</b><small>GEMS</small><Plus size={14}/></button>           <button className="icon-button" aria-label="Leaderboard & Rankings" title="Leaderboard & Rankings" onClick={() => navigateTo('rankings')}><Trophy size={18}/></button>           <button className="icon-button" aria-label="Settings" onClick={() => navigateTo('settings')}><Settings size={18}/></button>           <button type="button" className="top-avatar desktop-top-avatar ck-account-trigger" aria-label="Open account menu" aria-haspopup="menu" aria-expanded={accountMenuOpen} onClick={() => setAccountMenuOpen(open => !open)}>{(profile.name || 'G').slice(0, 1).toUpperCase()}</button>
         </div>
         {accountMenuOpen && <div ref={accountMenuRef} className="ck-account-popover" role="menu" aria-label="Player account">
           <div className="ck-account-popover-head">
             <span className="ck-account-popover-avatar">{(profile.name || 'G').slice(0, 1).toUpperCase()}</span>
             <div className="ck-account-popover-identity">
               <strong>{profile.name || 'Guest Player'}</strong>
               <small>{accountMode === 'guest' ? 'GUEST ACCOUNT' : 'SIGNED-IN ACCOUNT'}</small>
             </div>
             <button type="button" className="ck-account-popover-close" aria-label="Close account menu" onClick={() => setAccountMenuOpen(false)}><X size={16}/></button>
           </div>
           <div className="ck-account-popover-actions">
             <button type="button" className="ck-account-menu-item" role="menuitem" onClick={() => {   setAccountMenuOpen(false); navigateTo('profile'); }}><UserRound size={17}/> My Profile</button>
             {accountMode === 'guest' ? <>
               <button type="button" className="ck-account-menu-item ck-account-menu-primary" role="menuitem" onClick={() => {   setAccountMenuOpen(false); setAuthModalStep('signin'); }}><ShieldCheck size={17}/> Sign in / Create account</button>
               <button type="button" className="ck-account-menu-item" role="menuitem" onClick={() => {   setAccountMenuOpen(false); navigateTo('online'); }}><Users size={17}/> Continue as Guest</button>
             </> : <button type="button" className="ck-account-menu-item ck-account-menu-logout" role="menuitem" onClick={async () => { setAccountMenuOpen(false); await logoutAccount(); }}><ArrowLeft size={17}/> Log out</button>}
           </div>
         </div>}
       </header>        {page === 'learn' && <LearnAcademy boardTheme={currentTheme.id} onBack={() => navigateTo('home')} />}        {page === 'home' && <HomePage profile={profile} arenaStats={arenaStats} timeControl={timeControl} setTimeControl={setTimeControl} onOnline={openOnline} onFriend={() => navigateTo('friend')} onAI={() => navigateTo('ai')} onQuickAI={() => navigateTo('ai')} onPuzzle={() => navigateTo('puzzles')} onLearn={() => navigateTo('learn')} onRankings={() => navigateTo('rankings')} onSettings={() => navigateTo('settings')} />}       {page === 'rankings' && <RankingsPage serverLeaderboard={serverLeaderboard} setServerLeaderboard={setServerLeaderboard} setArenaStats={setArenaStats} serverPlayer={serverPlayer} sessionToken={sessionRef.current?.token || ''} onBeforeLoad={syncPendingPuzzleCompletions} onBack={() => navigateTo('home')} onPlayOnline={openOnline} />}       {page === 'online' && <BattleOnlinePage connected={onlineConnected} arenaStats={arenaStats} connectionError={multiplayerError} onRetry={retryMultiplayerConnection} searching={matchmaking} matchmakingOffer={matchmakingOffer} onOfferResponse={respondToMatchmakingOffer} timeControl={timeControl} setTimeControl={setTimeControl} onFind={findOnlineMatch} onCancel={cancelOnlineMatch} onBack={() => { cancelOnlineMatch(); navigateTo('home'); }} />}       {page === 'friend' && <OnlinePage connected={onlineConnected} connectionError={multiplayerError} onRetry={retryMultiplayerConnection} timeControl={timeControl} setTimeControl={setTimeControl} roomInput={roomInput} setRoomInput={setRoomInput} onCreate={createRoom} onJoin={joinRoom} onBack={() => navigateTo('home')} />}       {page === 'ai' && <AiSetupPage skill={skill} setSkill={setSkill} timeControl={timeControl} setTimeControl={setTimeControl} undoEnabled={aiUndoEnabled} setUndoEnabled={setAiUndoEnabled} onStart={() => startGame('ai')} onBack={() => navigateTo('home')} />}       {page === 'game' && <GamePage game={game} allowUndo={gameMode !== 'ai' || aiUndoEnabled} showMoveHints={profile.showMoveHints !== false} boardTheme={currentTheme.id} playerName={profile.name} onCopyRoomCode={copyRoomInvite} gameMode={gameMode} skill={skill} thinking={thinking} engineStatus={engineStatus} engineError={engineError} currentStatus={currentStatus} historyRows={historyRows} selected={selected} selectedMoves={selectedMoves} visibleBoard={visibleBoard} orientation={orientation} setOrientation={setOrientation} clocks={clocks} timeControl={timeControl} activeTime={activeTime} clockStarted={clockStarted} winner={winner} gameMessage={gameMessage} roomCode={roomCode} opponentName={opponentName} opponentCountry={opponentCountry} playerCountry={serverPlayer?.country || profile.country || ''} myColor={myColor} onlineMatchType={onlineMatchType} chat={chat} chatText={chatText} setChatText={setChatText} onChat={sendChat} onSquare={onSquareClick} onUndo={undoMove} onReset={() => gameMode === 'online' ? socketRef.current?.emit('rematch', { room: roomCode }) : startFreshGame()} onResign={finishByResignation} onBack={() => setBackConfirmModal('end-game')} onDraw={() => { if (gameMode === 'online') socketRef.current?.emit('offer-draw', { room: roomCode }); else if (window.confirm(gameMode === 'local' ? 'Do both players agree to end this local match as a draw?' : 'End this practice game and record it as a draw?')) { recordFinishedGame(game, 'Draw'); } }} onPromotion={piece => pendingPromotion && performMove(pendingPromotion.from, pendingPromotion.to, piece)} pendingPromotion={pendingPromotion} />}       {page === 'puzzles' && <PuzzlePage boardTheme={currentTheme.id} puzzleGame={puzzleGame} puzzle={activePuzzle} bankCount={puzzleBank.length} loadError={puzzleLoadError} selected={puzzleSelected} solved={puzzleSolved} feedback={puzzleFeedback} onSquare={clickPuzzleSquare} onReset={resetPuzzle} onNext={nextPuzzle} onHint={hintPuzzle} hintMove={puzzleHintMove} hintBusy={puzzleHintBusy} freeHintUsed={puzzleFreeHintUsed} attempts={puzzleAttempts} completedCount={['email','firebase'].includes(String(sessionRef.current?.accountType || sessionRef.current?.player?.accountType || '').toLowerCase()) ? (Number(serverPlayer?.puzzlesSolved) || 0) : (profile.completedPuzzles?.length || 0)} solvedCount={['email','firebase'].includes(String(sessionRef.current?.accountType || sessionRef.current?.player?.accountType || '').toLowerCase()) ? (Number(serverPlayer?.puzzlesSolved) || 0) : (Number(profile.puzzlesSolved) || 0)} difficultyFilter={puzzleFilter} themeFilter={puzzleTheme} themes={puzzleThemesList} onDifficultyFilter={changePuzzleFilter} onThemeFilter={changePuzzleTheme} onHome={() => setPage('home')}/>}       {page === 'profile' && <ProfilePage profile={profile} serverPlayer={serverPlayer} serverMatches={serverMatches} serverLeaderboard={serverLeaderboard} setProfile={updateProfile} name={profileName} setName={setProfileName} expanded={gameHistoryExpanded} setExpanded={setGameHistoryExpanded} />}       {page === 'rewards' && <RewardsPage profile={profile} themes={boardThemes} pieceThemes={pieceThemes} onTheme={buyTheme} onPieceTheme={buyPieceTheme} onWatchAd={null} />}       {page === 'settings' && <SettingsPage profile={profile} onChange={updateProfile} onMusicToggle={handleMusicToggle} onBack={() => setPage('home')} onRewards={() => setPage('rewards')} onExport={exportLocalData} onDeleteAccount={deleteAccount} onPrivacyOptions={privacyOptionsAvailable ? async () => { try { await openAdPrivacyOptions(); setPrivacyOptionsAvailable(hasAdPrivacyOptions()); } catch (error) { console.warn('Ad privacy choices could not be opened:', error); } } : undefined} />}       <footer className="app-footer"><span>CHESS KNOCKZ</span><i>•</i> PLAY WITH PURPOSE <small>BUILD 0.6.0 · DUEL ARENA</small></footer>     </main>     {<><div className="admob-banner-slot" aria-hidden="true"></div>
      <nav className="mobile-bottom-nav" aria-label="Quick navigation">       <button className={page === 'home' || ['online','friend','ai'].includes(page) ? 'active' : ''} onClick={() => navigateTo('home')}><House size={19}/><span>Home</span></button>       <button className={page === 'puzzles' ? 'active' : ''} onClick={() => navigateTo('puzzles')}><Target size={19}/><span>Puzzles</span></button>       <button className={page === 'rankings' ? 'active' : ''} onClick={() => navigateTo('rankings')}><Trophy size={19}/><span>Rankings</span></button>       <button className={page === 'profile' ? 'active' : ''} onClick={() => navigateTo('profile')}><UserRound size={19}/><span>Profile</span></button>     </nav></>}     {mobileMenu && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileMenu(false)}/>}     {pendingPromotion && <div className="modal-backdrop"><div className="promotion-modal"><div className="eyebrow">PAWN PROMOTION</div><h3>Choose your piece</h3><div className="promotion-options">{['q', 'r', 'b', 'n'].map(piece => <button key={piece} onClick={() => performMove(pendingPromotion.from, pendingPromotion.to, piece)}><img src={`/pieces/${game.turn()}-${piece}.webp`} alt={`${({ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' })[piece]} promotion`}/><small>{({ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' })[piece]}</small></button>)}</div></div></div>}      {backConfirmModal === 'end-game' && <div className="modal-backdrop" role="presentation"><div className="promotion-modal" role="dialog" aria-modal="true" aria-labelledby="back-exit-game-title"><div className="eyebrow">GAME IN PROGRESS</div><h3 id="back-exit-game-title">Are you sure you want to exit?</h3><p style={{ fontSize: 12, opacity: 0.85, margin: '8px 0 18px' }}>
          {(!winner && !game.isGameOver() && clocks.white !== 0 && clocks.black !== 0 && game.history().length > 0)
            ? (gameMode === 'online'
              ? 'Leaving this online match will count as a resignation. Any rating change is handled by the game server.'
              : gameMode === 'ai'
                ? 'Leaving this unranked game will count as a local loss. No Arena Elo will change.'
                : 'Leaving this unranked game will count as a local loss. No Arena Elo will change.')
            : (!winner && !game.isGameOver() && clocks.white !== 0 && clocks.black !== 0)
              ? 'You have not made a move yet. Exiting now will not change Arena Elo.'
              : 'This match has already finished. No early-exit penalty will be applied.'}
        </p><div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}><button type="button" className="primary-button" onClick={() => {   setBackConfirmModal(null); applyGameExitPenalty(); leaveActiveGame('home'); }}>Yes, exit</button><button type="button" className="secondary-button" onClick={() => setBackConfirmModal(null)}>Stay in game</button></div></div></div>}      {backConfirmModal === 'exit-app' && typeof document !== 'undefined' && createPortal(<div className="modal-backdrop ck-exit-app-backdrop" role="presentation"><div className="promotion-modal ck-exit-app-modal" role="dialog" aria-modal="true" aria-labelledby="back-exit-app-title"><div className="eyebrow">DUEL ARENA</div><h3 id="back-exit-app-title">Are you sure you want to exit?</h3><div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}><button type="button" className="primary-button" onClick={() => {   setBackConfirmModal(null); exitApplication(); }}>Yes, exit</button><button type="button" className="secondary-button" onClick={() => setBackConfirmModal(null)}>Stay in app</button></div></div></div>, document.body)}      {toast && <div className="toast"><Sparkles size={16}/>{toast}</div>}     {outcomePopup && (       <div key={outcomePopup.id} className="ck-outcome-popup" role="status" aria-live="polite" style={{ zIndex: 9999 }}>         <div className="ck-outcome-popup__tag">{outcomePopup.tag}</div>         <div className="ck-outcome-popup__title">{outcomePopup.title}</div>       </div>     )}     {confettiBurst && (       <div className="ck-confetti-layer" aria-hidden="true" style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 9998, overflow: 'hidden' }}>         {confettiBurst.pieces.map(p => (           <span             key={`${confettiBurst.id}-${p.id}`}             className="ck-confetti-piece"             style={{               position: 'fixed',               top: '-18px',               left: p.left,               width: p.width,               height: p.height,               backgroundColor: p.color,               animationDelay: p.delay,               animationDuration: p.duration,               '--drift-x': p.driftX,               '--spin-deg': p.spinDeg,             }}           />         ))}       </div>     )}     <AuthModals       apiBase={API}       step={authModalStep}       onClose={() => setAuthModalStep(null)}       onSessionReady={(data) => {         acceptAccountSession(data);         setAuthModalStep(null);       }}       onGuestContinue={() => {         setAuthModalStep(null);         navigateTo('online');       }}       onLogout={logoutAccount} onDeleteAccount={deleteAccount}       initialPlayer={profile}     />   </div>; }  function AnimatedCount({ value }) {
  const target = Math.max(0, Number(value) || 0);
  const [displayValue, setDisplayValue] = useState(0);
  useEffect(() => {
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) { setDisplayValue(target); return undefined; }
    let frame = 0;
    const startedAt = performance.now();
    const duration = 1050;
    const tick = now => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(target * eased));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);
  return <>{displayValue.toLocaleString()}</>;
}

function triggerCkHaptic(action) {
  try { if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(10); } catch { /* Haptics are optional on Android/WebView. */ }
  if (typeof action === 'function') action();
}

function PageIntro({ eyebrow, title, description, action }) {   return <div className="page-intro"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>; }  function HomePage({ profile, arenaStats, onOnline, onFriend, onAI, onPuzzle, onLearn }) {
  const openingTitles = ["QUEEN'S GAMBIT", "KING'S INDIAN DEFENCE", "SICILIAN DEFENCE", "FRENCH DEFENCE", "RUY LOPEZ"];
  const [openingTitleIndex, setOpeningTitleIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setOpeningTitleIndex(index => (index + 1) % openingTitles.length);
    }, 3800);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="page-content ck-arena-home">
      <div className="ck-home-stage">
        <div className="ck-stage-board" aria-hidden="true">
          {Array.from({ length: 64 }, (_, index) => (
            <span
              key={index}
              className={(Math.floor(index / 8) + (index % 8)) % 2 === 0 ? "ck-sq-light" : "ck-sq-dark"}
            />
          ))}
        </div>

        <div className="ck-clash-bg" aria-hidden="true">
          <span className="ck-clash-piece ck-clash-left">&#9822;</span>
          <span className="ck-clash-piece ck-clash-right">&#9822;</span>
          <span className="ck-clash-spark" />
          <span className="ck-clash-ring" />
        </div>

        <div className="ck-home-brand">
          <span className="ck-home-logo-wrap"><img src="/chess-knockz-logo-transparent.png" alt="Chess Knockz" className="ck-home-logo" /></span>
          <h1>CHESS KNOCKZ</h1>
          <p>DUEL ARENA</p>
        </div>
      </div>

      <div className="ck-title-showcase" aria-live="polite">
        <div key={openingTitleIndex} className="ck-title-text-only ck-title-animated">
          <b>{openingTitles[openingTitleIndex]}</b>
          <small>PLAY SMART. BUILD YOUR KINGDOM.</small>
        </div>
      </div>
      <div className="ck-home-live">
        <span><i className="green-dot" /> <b>{(arenaStats.onlinePlayers || 0).toLocaleString()}</b> Online</span>
        <span className="ck-sep">·</span>
        <span><b>{(arenaStats.activeGames || 0).toLocaleString()}</b> Live Duels</span>
      </div>

      <div className="ck-home-grid">
        <button type="button" className="ck-mode-btn ck-m-online" onClick={() => triggerCkHaptic(onOnline)}>
          <span className="ck-m-icon"><Wifi size={26} /></span>
          <span className="ck-m-copy">
            <b>Battle Online</b>
            <small>Live ranked duel</small>
          </span>
        </button>

        <button type="button" className="ck-mode-btn ck-m-ai" onClick={() => triggerCkHaptic(onAI)}>
          <span className="ck-m-icon"><Bot size={26} /></span>
          <span className="ck-m-copy">
            <b>Battle with AI</b>
            <small>Practice vs engine</small>
          </span>
        </button>

        <button type="button" className="ck-mode-btn ck-m-friend" onClick={() => triggerCkHaptic(onFriend)}>
          <span className="ck-m-icon"><Users size={26} /></span>
          <span className="ck-m-copy">
            <b>Battle with Friend</b>
            <small>Private 1v1 room</small>
          </span>
        </button>

        <button type="button" className="ck-mode-btn ck-m-puzzles" onClick={() => triggerCkHaptic(onPuzzle)}>
          <span className="ck-m-icon"><Target size={26} /></span>
          <span className="ck-m-copy">
            <b>Puzzles</b>
            <small>Daily tactics</small>
          </span>
        </button>
      </div>
      <button type="button" className="ck-academy-entry" onClick={onLearn}>
        <span className="ck-academy-entry-icon"><GraduationCap size={22}/></span>
        <span className="ck-academy-entry-copy"><b>Learn Chess · Chess Knockz Academy</b><small>Start from zero · Interactive lessons · FIDE and tournament guide</small></span>
        <span className="ck-academy-entry-action">Explore Academy <ArrowRight size={15}/></span>
      </button>
    </div>
  );
}
function RankingsPage({ serverLeaderboard, setServerLeaderboard, setArenaStats, serverPlayer, sessionToken, onBeforeLoad, onBack, onPlayOnline }) {
  const [scope, setScope] = useState('worldwide');
  const [selectedCountry, setSelectedCountry] = useState(() => serverPlayer?.country || 'India');
  const [countryOptions, setCountryOptions] = useState([]);
  const [countryRows, setCountryRows] = useState([]);
  const [myRankData, setMyRankData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);

  const worldwideRows = useMemo(() => sanitizeLeaderboard(serverLeaderboard), [serverLeaderboard]);
  const requestHeaders = useMemo(() => sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}, [sessionToken]);

  const forceRefreshRef = useRef(false);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadSelectedLeaderboard() {
      setLoading(true);
      setLoadError('');
      try {
        // Commit any queued solves before loading standings.
        if (onBeforeLoad) await onBeforeLoad();
        if (!active) return;
        const cacheKey = `elo:${scope === 'country' ? `country:${selectedCountry.toLocaleLowerCase()}` : 'worldwide'}`;
        const cached = leaderboardResponseCache.get(cacheKey);
        const force = forceRefreshRef.current;
        forceRefreshRef.current = false;
        if (!force && cached && Date.now() - cached.savedAt < 60_000) {
          if (scope === 'country') setCountryRows(sanitizeLeaderboard(cached.data.players));
          else setServerLeaderboard?.(sanitizeLeaderboard(cached.data.players));
          if (Array.isArray(cached.data.countries)) setCountryOptions(cached.data.countries);
          setMyRankData(cached.data.personal || null);
          if (cached.data.stats && typeof cached.data.stats.onlinePlayers === 'number') {
            setArenaStats?.({ onlinePlayers: cached.data.stats.onlinePlayers, queuedPlayers: cached.data.stats.queuedPlayers || 0, activeGames: cached.data.stats.activeGames || 0 });
          }
          return;
        }
        const params = new URLSearchParams();
        if (scope === 'country' && selectedCountry) params.set('country', selectedCountry);
        const query = `?${params.toString()}`;
        const response = await fetch(`${API}/api/leaderboard${query}`, { headers: requestHeaders, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Leaderboard request failed (${response.status}).`);
        if (!active) return;
        leaderboardResponseCache.set(cacheKey, { data, savedAt: Date.now() });
        const rows = sanitizeLeaderboard(data.players);
        if (scope === 'country') setCountryRows(rows);
        else setServerLeaderboard?.(rows);
        if (Array.isArray(data.countries)) setCountryOptions(data.countries);
        setMyRankData(data.personal || null);
        if (data.stats && typeof data.stats.onlinePlayers === 'number') {
          setArenaStats?.({ onlinePlayers: data.stats.onlinePlayers, queuedPlayers: data.stats.queuedPlayers || 0, activeGames: data.stats.activeGames || 0 });
        }
      } catch (error) {
        if (active && error?.name !== 'AbortError') setLoadError(error?.message || 'Unable to load rankings.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadSelectedLeaderboard();
    return () => { active = false; controller.abort(); };
  }, [scope, selectedCountry, requestHeaders, refreshVersion, onBeforeLoad, setServerLeaderboard, setArenaStats]);

  const availableCountries = useMemo(() => {
    const byKey = new Map();
    const addCountry = value => {
      const raw = String(value || '').trim();
      if (raw && !byKey.has(raw.toLocaleLowerCase())) byKey.set(raw.toLocaleLowerCase(), raw);
    };
    countryOptions.forEach(addCountry);
    worldwideRows.forEach(player => addCountry(player.country));
    addCountry(serverPlayer?.country);
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [countryOptions, worldwideRows, serverPlayer?.country]);

  useEffect(() => {
    if (!availableCountries.length) return;
    const exists = availableCountries.some(country => country.toLocaleLowerCase() === String(selectedCountry).toLocaleLowerCase());
    if (!exists) setSelectedCountry(availableCountries[0]);
  }, [availableCountries, selectedCountry]);

  const rankedList = scope === 'country' ? countryRows : worldwideRows;
  const visiblePlayers = rankedList;
  const personalRank = myRankData?.rank || null;

  return (
    <div className="page-content bento-page ranking-page">
      <div className="ranking-topbar">
        <button className="back-button" onClick={onBack}><ArrowLeft size={15} /> Back</button>
        <div className="ranking-title-block"><span className="eyebrow">ARENA ELO LEADERBOARD</span><h1>Chess Knockz Rankings</h1></div>
        <button type="button" className="icon-button" title="Refresh rankings" aria-label="Refresh rankings" onClick={() => {   forceRefreshRef.current = true; setRefreshVersion(value => value + 1); }}><RotateCcw size={16}/></button>
        <button className="primary-button ranking-play-button" onClick={onPlayOnline}><Swords size={15} /> Play ranked</button>
      </div>

      <div className="ranking-filterbar">
        <div className="choice-pair ranking-scope">
          <button type="button" className={scope === 'worldwide' ? 'selected' : ''} onClick={() => setScope('worldwide')}>Worldwide</button>
          <button type="button" className={scope === 'country' ? 'selected' : ''} onClick={() => setScope('country')}>Country</button>
        </div>
        {scope === 'country' && <label className="ranking-country-select"><CountryFlag country={selectedCountry} size={16}/><select value={selectedCountry} onChange={event => setSelectedCountry(event.target.value)}>{(availableCountries.length ? availableCountries : ['India']).map(country => <option key={country} value={country}>{normalizeCountryLabel(country)}</option>)}</select></label>}
      </div>

      <section className="bento-card ranking-board">
        <div className="ranking-board-header"><div><span className="eyebrow">{scope === 'country' ? 'COUNTRY STANDINGS' : 'WORLDWIDE STANDINGS'}</span><h2>{scope === 'country' ? normalizeCountryLabel(selectedCountry) : 'Top players worldwide'}</h2></div><span className="ranking-count">{scope === 'country' ? 'ALL PLAYERS' : 'TOP 50'}</span></div>

        {serverPlayer && isNonGuestPlayer(serverPlayer) && <div className="ranking-self-strip">
          <div className="ranking-self-rating"><small>YOUR ARENA ELO</small><strong>{Number(myRankData?.player?.rating ?? serverPlayer?.rating ?? INITIAL_ARENA_RATING).toLocaleString()} <em>ELO</em></strong></div>
          <div className="ranking-self-position"><strong>{loading ? '…' : personalRank ? `#${personalRank}` : '—'}</strong><small>{personalRank ? `Your actual rank · ${myRankData?.totalPlayers || 0} players` : scope === 'country' ? 'Not ranked in this country' : 'Your rank unavailable'}</small></div>
          <div className="ranking-self-position"><strong>{Number(myRankData?.player?.puzzlesSolved ?? serverPlayer.puzzlesSolved ?? 0).toLocaleString()}</strong><small>Lifetime puzzles solved</small></div>
        </div>}

        {loading && !visiblePlayers.length ? <div className="ranking-state">Loading rankings…</div>
          : loadError && !visiblePlayers.length ? <div className="ranking-state ranking-error">{loadError}</div>
          : visiblePlayers.length ? <>
            {loadError && <div className="ranking-state ranking-error">{loadError} Showing the last available results.</div>}
            <div className="ranking-columns" aria-hidden="true"><span>RANK</span><span>PLAYER</span><span>ARENA ELO</span><span>WINS</span><span>PUZZLES</span></div>
            <div className="ranking-list">{visiblePlayers.map((player, index) => {
              const displayRank = Number(player.rank) > 0 ? Number(player.rank) : index + 1;
              const isMe = serverPlayer?.id === player.id && isNonGuestPlayer(serverPlayer);
              const rankTier = displayRank <= 3 ? `rank-tier-${displayRank}` : '';
              return <div className={`ranking-row ${rankTier} ${isMe ? 'is-self' : ''}`} key={player.id}>
                <span className="ranking-position">#{displayRank}</span>
                <div className="ranking-player-copy"><strong><CountryFlag country={player.country} size={15}/><span>{player.name}</span>{isMe && <em className="you-chip">YOU</em>}</strong><small>{player.country ? normalizeCountryLabel(player.country) : '—'}</small></div>
                <div className="ranking-rating"><strong>{Number(player.rating || 0).toLocaleString()}</strong></div>
                <div className="ranking-stat"><strong>{Number(player.wins) || 0}</strong></div>
                <div className="ranking-stat"><strong>{Number(player.puzzlesSolved) || 0}</strong></div>
              </div>;
            })}</div>
          </> : <div className="ranking-state">{scope === 'country' ? `No ranked players are listed for ${normalizeCountryLabel(selectedCountry)} yet.` : 'No registered players are available yet. Create an account and complete a public online match to enter the worldwide Top 50.'}</div>}
        <div className="ranking-pagination"><span>{rankedList.length ? `${rankedList.length} players · Scroll to explore` : 'No entries'}</span><span>{loading ? 'Updating…' : 'On-demand updates'}</span></div>
      </section>
    </div>
  );
}
function AiSetupPage({ skill, setSkill, timeControl, setTimeControl, undoEnabled, setUndoEnabled, onStart, onBack }) {
  return <div className="page-content ai-setup-page">
    <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Back to battles</button>
    <div className="ai-setup-intro"><div className="eyebrow">BATTLE WITH AI</div></div>
    <section className="setup-panel ai-setup-panel">
      <div className="setup-heading">
        <div><div className="eyebrow">OPPONENT STRENGTH</div><h3>Set the AI difficulty</h3></div>
        <div className="skill-badge">{skill}<small>/ 20</small></div>
      </div>
      <input className="range-input" type="range" min="0" max="20" step="1" value={skill} aria-label="AI difficulty" onChange={event => setSkill(Number(event.target.value) || 0)}/>
      <div className="range-captions"><span>Beginner</span><span>Club player</span><span>Expert</span></div>
      <p className="setup-note"><ShieldCheck size={15}/> Difficulty controls engine strength; it is not a verified rating.</p>
    </section>
    <section className="setup-panel time-panel">
      <div className="eyebrow">TIME CONTROL</div><h3>Choose your clock</h3>
      <div className="time-choice-grid">{TIME_CONTROLS.map(item => <button type="button" key={item.id} className={timeControl === item.id ? 'chosen' : ''} aria-pressed={timeControl === item.id} onClick={() => setTimeControl(item.id)}><b>{item.id}</b><small>{item.label}</small></button>)}</div>
    </section>
    <section className="setup-panel ai-undo-panel">
      <div className="ai-undo-copy"><span className="ai-undo-icon"><Undo2 size={18}/></span><span><b>Undo moves</b><small>Allow taking back your last move and the AI reply during this practice match.</small></span></div>
      <span className={`ai-undo-state ${undoEnabled ? 'enabled' : ''}`}>{undoEnabled ? 'ENABLED' : 'DISABLED'}</span>
      <button type="button" className={`switch ai-undo-switch ${undoEnabled ? 'on' : ''}`} role="switch" aria-checked={undoEnabled} aria-label="Enable undo moves" onClick={() => setUndoEnabled(value => !value)}><span/></button>
    </section>
    <div className="start-match-row"><button className="primary-button large" onClick={onStart}><Swords size={18}/> Start AI battle <ChevronRight size={17}/></button></div>
  </div>;
}
function TimeControlPicker({ timeControl, setTimeControl, disabled = false }) {   return <div className="online-time-picker"><div className="eyebrow">MATCH CLOCK</div><div className="time-choice-grid">{TIME_CONTROLS.map(item => <button key={item.id} disabled={disabled} className={timeControl === item.id ? 'chosen' : ''} onClick={() => setTimeControl(item.id)}><b>{item.id}</b><small>{item.label}</small></button>)}</div></div>; }  function BattleOnlinePage({ connected, arenaStats, connectionError, onRetry, searching, matchmakingOffer, onOfferResponse, timeControl, setTimeControl, onFind, onCancel, onBack }) {
  const [searchSeconds, setSearchSeconds] = useState(0);
  useEffect(() => {
    if (!searching) { setSearchSeconds(0); return undefined; }
    const startedAt = Date.now();
    setSearchSeconds(0);
    const timerId = window.setInterval(() => setSearchSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timerId);
  }, [searching]);
  const searchTimeLabel = `${String(Math.floor(searchSeconds / 60)).padStart(2, '0')}:${String(searchSeconds % 60).padStart(2, '0')}`;
  return <div className="page-content">
    <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Back to battles</button>
    <PageIntro eyebrow="BATTLE ONLINE" title="Find your next rival."
      description={`Matched duels · ${arenaStats.onlinePlayers.toLocaleString()} players online · ${arenaStats.queuedPlayers.toLocaleString()} in queue · ${arenaStats.activeGames.toLocaleString()} active games.`}
      action={<span className={`status-tag ${connected ? '' : 'offline-tag'}`}><span className={connected ? 'green-dot' : 'amber-dot'}/>{connected ? `CONNECTED · ${arenaStats.onlinePlayers} ONLINE` : 'OFFLINE'}</span>}/>
    <section className={`matchmaking-card ${searching ? 'searching' : ''}`}>
      <div className="matchmaking-orbit">{searching && <span className="ck-radar-rings" aria-hidden="true"><i className="ck-radar-ring"/><i className="ck-radar-ring"/><i className="ck-radar-ring"/></span>}<div className="matchmaking-emblem"><Swords size={44}/></div><i/><b/></div>
      <div className="eyebrow">RANKED QUICK MATCH</div>
      <h2>{searching ? (connected ? 'Searching for an opponent...' : 'Reconnecting to matchmaking...') : 'Ready for a real-time duel?'}</h2>
      <p>{searching
        ? (connected ? 'Your search is active. We are checking the closest-rated players on the selected clock.' : 'Your search will resume automatically when the arena connection returns.')
        : 'Challenge another player on the same clock. Your Arena Rating updates when the match concludes.'}</p>
      {!searching ? <TimeControlPicker timeControl={timeControl} setTimeControl={setTimeControl}/> : <div className="ck-search-timer" role="status" aria-live="polite"><span className="ck-search-timer-label">SEARCH TIME</span><strong>{searchTimeLabel}</strong></div>}
      {matchmakingOffer && <div className="matchmaking-offer-overlay" role="presentation"><section className="matchmaking-offer-card" role="dialog" aria-modal="true" aria-live="polite" aria-labelledby="matchmaking-offer-title">
        <div className="eyebrow">OPPONENT AVAILABLE · CONSENT REQUIRED</div>
        <h3 id="matchmaking-offer-title">A wider-rating match is available</h3>
        <p>{matchmakingOffer.opponent?.name || 'Another Chess Knockz player'} wants to play on the same clock. Review the rating difference before accepting.</p>
        <div className="matchmaking-offer-ratings">
          <div><small>YOUR RATING</small><b>{Number(matchmakingOffer.yourRating || 0).toLocaleString()}</b></div>
          <div><small>OPPONENT RATING</small><b>{Number(matchmakingOffer.opponent?.rating || 0).toLocaleString()}</b></div>
          <div><small>DIFFERENCE</small><b>{Number(matchmakingOffer.ratingDifference || 0).toLocaleString()} pts</b></div>
        </div>
        <div className="matchmaking-offer-clock">Clock: <b>{matchmakingOffer.timeControl}</b> · This offer is time-limited. Please respond before it expires.</div>
        {matchmakingOffer.statusMessage && <p className="matchmaking-offer-status">{matchmakingOffer.statusMessage}</p>}
        <div className="matchmaking-offer-actions">
          <button className="primary-button" disabled={Boolean(matchmakingOffer.myResponse) || !connected} onClick={() => onOfferResponse(true)}>{matchmakingOffer.myResponse === 'accepted' ? 'Accepted · Waiting' : 'Accept match'}</button>
          <button className="secondary-button" disabled={Boolean(matchmakingOffer.myResponse) || !connected} onClick={() => onOfferResponse(false)}>Decline & keep searching</button>
        </div>
        <small className="matchmaking-offer-footnote">Declining or letting the offer expire puts both players back in the queue. We will try the next closest-rated opponent.</small>
      </section></div>}
      {searching && <button className="secondary-button large" onClick={onCancel}><X size={17}/> Cancel search</button>}
      {!searching && <button className="primary-button large ck-find-opponent-button" disabled={!connected} onClick={() => triggerCkHaptic(onFind)}><Swords size={18}/> Find opponent <ChevronRight size={17}/></button>}
      {!connected && <div className="matchmaking-note"><small>{connectionError || 'Unable to connect to the arena server. Check your network and try again.'}</small><button className="secondary-button" onClick={onRetry}>Retry connection</button></div>}
    </section>
  </div>;
}
function OnlinePage({ connected, connectionError, onRetry, timeControl, setTimeControl, roomInput, setRoomInput, onCreate, onJoin, onBack }) {
  return (
    <div className="page-content friend-lobby-page">
      <div className="friend-lobby-toolbar">
        <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Back to battles</button>
        <div className={`friend-connection-pill ${connected ? 'is-connected' : 'is-offline'}`} role="status">
          <span className={connected ? 'green-dot' : 'amber-dot'} />
          <b>{connected ? 'CONNECTED' : 'OFFLINE'}</b>
        </div>
      </div>

      {!connected && (
        <div className="friend-connection-error">
          <small>{connectionError || 'Unable to reach the arena server. Check your network and retry.'}</small>
          <button className="text-button" onClick={onRetry}>Retry connection <RotateCcw size={13}/></button>
        </div>
      )}

      <TimeControlPicker timeControl={timeControl} setTimeControl={setTimeControl}/>

      <div className="friend-room-grid">
        <article className="friend-room-card friend-create-card">
          <div className="friend-room-card-top">
            <span className="friend-room-icon friend-room-icon-gold"><Plus size={21}/></span>
            <span className="eyebrow">HOST A GAME</span>
          </div>
          <h2>Create room</h2>
          <p>Create an 8-character invite code for your friend.</p>
          <button className="primary-button full-width" disabled={!connected} onClick={onCreate}>Create room <ChevronRight size={16}/></button>
        </article>

        <article className="friend-room-card friend-join-card">
          <div className="friend-room-card-top">
            <span className="friend-room-icon friend-room-icon-blue"><Users size={21}/></span>
            <span className="eyebrow">JOIN A GAME</span>
          </div>
          <h2>Join with code</h2>
          <p>Enter your friend's 8-character invite code.</p>
          <input className="room-code-input friend-room-code-input" value={roomInput} onChange={event => setRoomInput(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} placeholder="8-CHARACTER CODE" maxLength={8} aria-label="8-character room code" />
          <button className="secondary-button full-width friend-join-button" disabled={roomInput.trim().length !== 8 || !connected} onClick={onJoin}>Join private duel <ChevronRight size={16}/></button>
        </article>
      </div>

    </div>
  );
}  function ChessBoard({ board, selected, legalTargets, onSquare, orientation, theme = 'classic', interactive = true, lastMove, hintMove, checkSquare = null, captureSquare = null, moveAnimation = null }) {
  const hintPiece = hintMove
    ? board.flat().find(cell => cell.square === hintMove.from)?.piece || null
    : null;
  const getHintCenter = (square) => {
    if (!square) return null;
    for (let rowIndex = 0; rowIndex < board.length; rowIndex += 1) {
      const colIndex = board[rowIndex].findIndex(cell => cell.square === square);
      if (colIndex >= 0) {
        return {
          x: `${((colIndex + 0.5) / 8) * 100}%`,
          y: `${((rowIndex + 0.5) / 8) * 100}%`,
        };
      }
    }
    return null;
  };
  const hintFrom = hintMove ? getHintCenter(hintMove.from) : null;
  const hintTo = hintMove ? getHintCenter(hintMove.to) : null;
  const chessboardRef = useRef(null);
  useLayoutEffect(() => {
    if (!moveAnimation?.from || !moveAnimation?.to) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const root = chessboardRef.current;
    const fromNode = root?.querySelector(`[data-square="${moveAnimation.from}"]`);
    const toNode = root?.querySelector(`[data-square="${moveAnimation.to}"]`);
    const pieceNode = toNode?.querySelector('.board-piece');
    if (!fromNode || !toNode || !pieceNode || typeof pieceNode.animate !== 'function') return;
    const fromRect = fromNode.getBoundingClientRect();
    const toRect = toNode.getBoundingClientRect();
    const offsetX = fromRect.left - toRect.left;
    const offsetY = fromRect.top - toRect.top;
    pieceNode.animate(
      [{ transform: `translate(${offsetX}px, ${offsetY}px) scale(.96)` }, { transform: 'translate(0, 0) scale(1)' }],
      { duration: 175, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'both' },
    );
  }, [moveAnimation?.from, moveAnimation?.to, moveAnimation?.color, moveAnimation?.piece]);

  return <div ref={chessboardRef} className={`chessboard board-${theme} ${interactive ? '' : 'read-only'}`}>
     {board.map((row, rowIndex) => row.map(({ piece, square }, colIndex) => {       const rank = orientation === 'black' ? rowIndex + 1 : 8 - rowIndex;       const file = orientation === 'black' ? 'hgfedcba'[colIndex] : 'abcdefgh'[colIndex];       const isLight = ((orientation === 'black' ? 7 - rowIndex : rowIndex) + (orientation === 'black' ? 7 - colIndex : colIndex)) % 2 === 0;       return <button type="button" key={square} data-square={square} className={`board-square ${isLight ? 'light-square' : 'dark-square'} ${selected === square ? 'selected-square' : ''} ${legalTargets.includes(square) ? 'legal-square' : ''} ${lastMove?.includes(square) ? 'last-move-square' : ''} ${hintMove?.from === square ? 'puzzle-hint-source' : ''} ${hintMove?.to === square ? 'puzzle-hint-target' : ''} ${checkSquare === square ? 'ck-king-in-check' : ''} ${captureSquare === square ? 'ck-capture-square' : ''}`} onClick={() => interactive && onSquare(square)} disabled={!interactive}>         {colIndex === 0 && <span className="coordinate rank-coordinate">{rank}</span>}         {rowIndex === 7 && <span className="coordinate file-coordinate">{file}</span>}         {piece && <span className={`board-piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`}>{<ChessPiece2D code={piece.color + piece.type} />}</span>}         {legalTargets.includes(square) && !piece && <span className="legal-dot"/>}         {legalTargets.includes(square) && piece && <span className="capture-ring"/>}       </button>;     }))}
    {hintMove && hintPiece && hintFrom && hintTo && <div className="puzzle-hint-travel-layer" aria-hidden="true">
      <span
        className={`board-piece puzzle-hint-travelling-piece ${hintPiece.color === 'w' ? 'white-piece' : 'black-piece'}`}
        style={{
          '--hint-from-x': hintFrom.x,
          '--hint-from-y': hintFrom.y,
          '--hint-to-x': hintTo.x,
          '--hint-to-y': hintTo.y,
        }}
      >
        <ChessPiece2D code={`${hintPiece.color}${hintPiece.type}`} />
      </span>
    </div>}
  </div>;
}  function GamePage({ game, boardTheme = 'classic', playerName, onCopyRoomCode, gameMode, onlineMatchType = 'private', skill, allowUndo = true, thinking, engineStatus, engineError, currentStatus, historyRows, selected, selectedMoves, showMoveHints = true, visibleBoard, orientation, setOrientation, clocks, timeControl, activeTime, clockStarted, winner, gameMessage, roomCode, opponentName, opponentCountry = '', playerCountry = '', myColor, chat, chatText, setChatText, onChat, onSquare, onUndo, onReset, onResign, onBack, onDraw, onPromotion, pendingPromotion }) {   const lastMove = game.history({ verbose: true }).slice(-1)[0];   const [showMoveList, setShowMoveList] = useState(false);   const moveNumber = game.history().length;   const isCheckmateGlow = game.isCheckmate() || winner === 'Win' || winner === 'Loss';
  const materialDifference = calculateMaterialDifference(game.board());
  const checkedKingSquare = game.isCheck() ? (Array.isArray(visibleBoard) ? visibleBoard.flat().find(cell => cell.piece?.type === 'k' && cell.piece.color === game.turn())?.square : null) : null;
  const capturedSquare = lastMove?.captured ? lastMove.to : null;
  const topPlayerColor = gameMode === 'online' ? (myColor === 'w' ? 'b' : 'w') : 'b';
  const bottomPlayerColor = gameMode === 'online' ? myColor : 'w';
  const topMaterialAdvantage = materialAdvantageForColor(materialDifference, topPlayerColor);
  const bottomMaterialAdvantage = materialAdvantageForColor(materialDifference, bottomPlayerColor);
  const materialBadge = value => <span
    title="Material points only; they do not affect Arena Rating"
    aria-label={`Material ${value > 0 ? 'advantage' : value < 0 ? 'disadvantage' : 'equal'} ${Math.abs(value)} points`}
    style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 7, padding: '2px 7px', borderRadius: 999, fontSize: 10, lineHeight: '16px', fontWeight: 800, fontVariantNumeric: 'tabular-nums', verticalAlign: 'middle', color: value > 0 ? '#64D7A7' : value < 0 ? '#F2B36E' : '#AAB6C8', background: value > 0 ? 'rgba(66,190,137,.13)' : value < 0 ? 'rgba(226,151,78,.13)' : 'rgba(148,163,184,.12)', border: '1px solid currentColor' }}
  >{value > 0 ? '+' : ''}{value}</span>;    return <div className={`page-content game-page ${gameMode === 'online' && onlineMatchType === 'private' ? 'friend-game-page' : ''}`}>     <div className="game-topline">       <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Leave game</button>       {gameMode === 'online' && onlineMatchType === 'private' && roomCode && <button className="secondary-button room-share-button" onClick={onCopyRoomCode}><Copy size={14}/> Copy invite</button>}       <div className="game-mode-chip"><span className="pulse-dot"/>{gameMode === 'ai' ? 'ENGINE MATCH' : gameMode === 'online' ? onlineMatchType === 'public' ? 'ONLINE QUICK MATCH' : 'PRIVATE FRIEND DUEL' : 'LOCAL MATCH'}</div>       <button className="icon-button" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} title="Flip board">⇄</button>     </div>     <div className="game-workspace">       <section className="board-section">         <div className="opponent-strip">           <span className="opponent-avatar">{gameMode === 'ai' ? '♞' : '♞'}</span>           <div><b>{gameMode === 'ai' ? 'AI' : gameMode === 'online' ? <><CountryFlag country={opponentCountry} size={15}/>{opponentName}</> : 'Black player'}{materialBadge(topMaterialAdvantage)}</b><small>{gameMode === 'ai' ? `Difficulty ${skill}/20` : gameMode === 'online' ? `${roomCode || 'Connecting'} · ${timeControl}` : 'Local opponent'}</small></div>           <div className={`clock ${(gameMode === 'online' ? game.turn() === (myColor === 'w' ? 'b' : 'w') : game.turn() === 'b') && clockStarted && !winner ? 'clock-active' : ''}`}>{formatClock(gameMode === 'online' && myColor === 'b' ? clocks.white : clocks.black)}</div>         </div>         <ChessBoard board={visibleBoard} selected={selected} legalTargets={showMoveHints ? selectedMoves : []} onSquare={onSquare} orientation={orientation} theme={boardTheme} lastMove={lastMove ? [lastMove.from, lastMove.to] : []} checkSquare={checkedKingSquare} captureSquare={capturedSquare} moveAnimation={lastMove}/>         <div className="opponent-strip bottom-player">           <span className="opponent-avatar self-avatar">{gameMode === 'online' && myColor === 'b' ? 'B' : 'W'}</span>           <div><b>{gameMode === 'online' ? <><CountryFlag country={playerCountry} size={15}/>{`You · ${myColor === 'w' ? 'White' : 'Black'}`}</> : gameMode === 'local' ? 'White player' : 'You · White'}{materialBadge(bottomMaterialAdvantage)}</b><small>{gameMode === 'online' ? playerName : 'Arena profile'}</small></div>           <div className={`clock ${(gameMode === 'online' ? game.turn() === myColor : game.turn() === 'w') && clockStarted && !winner ? 'clock-active' : ''}`}>{formatClock(gameMode === 'online' && myColor === 'b' ? clocks.black : clocks.white)}</div>         </div>         <div className="board-toolbar">           <button onClick={onUndo} disabled={gameMode === 'online' || moveNumber === 0 || (gameMode === 'ai' && !allowUndo)} title={gameMode === 'ai' && !allowUndo ? 'Undo is disabled for this AI match' : 'Undo last move'}><Undo2 size={15}/> Undo</button>           <button onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}>⇄ Flip</button>           <button onClick={onDraw}><Handshake size={15}/> Draw</button>           <button onClick={onResign}><Flag size={15}/> Resign</button>           <button onClick={onReset} disabled={gameMode === 'online' && !winner}><RotateCcw size={15}/>{gameMode === 'online' ? 'Rematch' : 'New game'}</button>         </div>       </section>       <aside className="game-sidebar">         <section className={`game-status-panel ${isCheckmateGlow ? 'checkmate-heartbeat-glow' : ''}`}>           <div className="eyebrow">POSITION STATUS</div>           <h2>{winner ? winner === 'Win' ? 'Victory!' : winner === 'Loss' ? 'Game over' : winner : currentStatus}</h2>           <p>{winner ? gameMessage : thinking ? 'Calculating response...' : game.isGameOver() ? 'This position is final.' : 'Look for checks, captures and threats before committing.'}</p>           <div className="engine-state"><span className={thinking ? 'amber-dot' : 'green-dot'}/>{thinking ? 'Opponent is thinking' : engineStatus}</div>           {engineError && <small className="error-note">{engineError}</small>}           {winner && <button className="primary-button full-width" onClick={onReset}><RotateCcw size={16}/> Play again</button>}         </section>         {gameMode === 'ai' && <section className="game-side-panel"><div className="panel-title-row"><div><div className="eyebrow">OPPONENT STRENGTH</div><h3>Difficulty</h3></div><Brain size={19}/></div><div className="side-skill">{skill}<small>/20</small></div><div className="side-note">Strength can be adjusted before a new match.</div></section>}         <section className="game-side-panel moves-panel">           <div className="panel-title-row"><div><div className="eyebrow">GAME RECORD</div><h3>Move history</h3></div><span className="move-count">{Math.ceil(moveNumber / 2)} moves · {moveNumber} plies</span></div>           <div className="move-table">{historyRows.length ? historyRows.map(row => <div className="move-line" key={row.number}><span>{row.number}.</span><b>{row.white}</b><b>{row.black}</b></div>) : <div className="empty-state-small">Your moves appear here as the game develops.</div>}</div>           <button className="subtle-action" onClick={() => setShowMoveList(!showMoveList)}>{showMoveList ? 'Hide' : 'Show'} complete notation <ChevronDown size={14}/></button>           {showMoveList && <pre className="notation-box">{game.pgn() || 'No moves yet.'}</pre>}         </section>         {gameMode === 'online' && <section className="game-side-panel chat-panel"><div className="panel-title-row"><h3>Room chat</h3><MessageCircle size={17}/></div><div className="chat-messages">{chat.map((message, index) => <p key={`${index}-${message.text}`}><b>{message.name}:</b> {message.text}</p>)}</div><div className="chat-compose"><input value={chatText} onChange={event => setChatText(event.target.value)} onKeyDown={event => event.key === 'Enter' && onChat()} placeholder="Message your opponent" maxLength={200}/><button onClick={onChat}><ArrowRight size={15}/></button></div></section>}         <div className="game-side-footer"><span><Clock3 size={14}/> {`${timeControl} ${activeTime.label}`} · match clock</span><span><Shield size={14}/> {gameMode === 'online' ? 'Server validated' : 'Standard chess rules'}</span></div>       </aside>     </div>     {pendingPromotion && <p className="notice-line promotion-hint">Choose a promotion piece from the dialog.</p>}   </div>; }  function PuzzlePage({ puzzleGame, boardTheme = 'classic', puzzle, bankCount, loadError, selected, solved, feedback, onSquare, onReset, onNext, onHint, hintMove, hintBusy = false, freeHintUsed = false, attempts, completedCount, solvedCount, difficultyFilter, themeFilter, themes: puzzleThemes, onDifficultyFilter, onThemeFilter, onHome , failed = false }) {   const board = puzzleGame.board().map((row, r) => row.map((piece, c) => ({ piece, square: `${'abcdefgh'[c]}${8-r}` })));   const targets = selected ? puzzleGame.moves({ square: selected, verbose: true }).map(move => move.to) : [];   const rating = puzzle?.rating || 0;   const difficulty = rating < 1000 ? 'Easy' : rating < 1500 ? 'Medium' : rating < 2000 ? 'Hard' : 'Expert';   const themes = (Array.isArray(puzzle?.themes) ? puzzle.themes : String(puzzle?.themes || '').split(' ')).filter(Boolean).slice(0, 4).join(' · ');    return <div className="page-content"><PageIntro eyebrow="TACTICAL TRAINING LIBRARY" title="Train your instincts." description="Practice curated tactical positions across multiple difficulty tiers and themes." action={<span className="difficulty-chip">{bankCount.toLocaleString()} PUZZLES</span>}/>     <div className="puzzle-filter-row" aria-label="Puzzle filters">       <label className="puzzle-theme-filter puzzle-diff-filter">Level <select value={difficultyFilter} onChange={event => onDifficultyFilter(event.target.value)}>{['All', 'Easy', 'Medium', 'Hard', 'Expert'].map(value => <option key={value} value={value}>{value}</option>)}</select></label>       <label className="puzzle-theme-filter">Theme <select value={themeFilter} onChange={event => onThemeFilter(event.target.value)}><option value="All">All themes</option>{puzzleThemes.map(theme => <option value={theme} key={theme}>{theme.replace(/([A-Z])/g, ' $1')}</option>)}</select></label>     </div>     <div className="puzzle-layout"><section className="puzzle-board-card"><div className="puzzle-card-top"><div><div className="eyebrow">{puzzleGame.turn() === 'b' ? 'BLACK TO MOVE' : 'WHITE TO MOVE'}</div><h3>{difficulty} · {rating ? `Rating ${rating}` : 'Daily challenge'}</h3></div><span className="puzzle-number">♞</span></div>       <div className="puzzle-instruction"><Target size={17}/><span>{puzzle ? `Find the best continuation${themes ? ` · ${themes}` : ''}` : (loadError || 'Loading puzzle library...')}</span></div>       <ChessBoard board={board} selected={selected} legalTargets={targets} onSquare={onSquare} orientation={puzzleGame.turn() === 'b' ? 'black' : 'white'} theme={boardTheme} hintMove={hintMove} interactive={!hintBusy}/>       <div className={`puzzle-feedback ${solved ? 'success' : ''} ${!solved && /not quite|incorrect|wrong move|try again/i.test(feedback || '') ? 'ck-puzzle-wrong' : ''}`}>{solved ? <CheckCircle2 size={18}/> : <Lightbulb size={18}/>}<span>{feedback || 'Find the strongest forcing move: check, capture or threat.'}</span></div>       <div className="puzzle-controls"><button className="secondary-button" onClick={onHint} disabled={!puzzle || solved || failed || hintBusy} title={freeHintUsed ? 'Watch a rewarded video to reveal another hint' : 'One free animated hint per puzzle'}><Lightbulb size={15}/> {hintBusy ? 'Please wait…' : 'Hint'}</button><button className="secondary-button" onClick={onReset} disabled={failed || failed} style={failed ? { display: 'none' } : undefined}><RotateCcw size={15}/> Retry</button><button className="primary-button" onClick={onNext} disabled={!bankCount}>Next puzzle <ArrowRight size={14}/></button><button className="text-button" onClick={onHome}>Back</button></div>     </section><aside className="puzzle-info-column"><div className="feature-panel puzzle-tip"><div className="tile-icon gold-icon"><Lightbulb size={21}/></div><div className="eyebrow">PUZZLE DETAILS</div><h3>{themes || 'Tactical calculation'}</h3><p>Look for checks, captures, loose pieces and king safety. Forced replies play automatically and verify your full tactical line.</p></div><div className="feature-panel reward-panel"><div className="reward-gem"><Gem size={24}/></div><div className="eyebrow">REWARD</div><h3>+15 Gems</h3><p>First-time puzzle completions grant cosmetic gems. Puzzles do not change Arena Elo.</p></div><div className="feature-panel puzzle-progress"><div className="eyebrow">YOUR PUZZLE RECORD</div><h3>{completedCount.toLocaleString()} completed</h3><p>{solvedCount.toLocaleString()} lifetime solves · {attempts.toLocaleString()} wrong attempts this puzzle. Chess Knockz Tactical Library.</p></div></aside></div>   </div>; }  function ProfilePage({ profile, serverPlayer, serverMatches, serverLeaderboard, setProfile, name, setName, expanded, setExpanded }) {
  const [savedNotice, setSavedNotice] = useState(false);
  const arenaRating = serverPlayer ? Number(serverPlayer.rating) || INITIAL_ARENA_RATING : Number(profile.rating) || INITIAL_ARENA_RATING;
  const peakRating = Math.max(arenaRating, Number(serverPlayer?.peakRating) || 0, Number(profile.peakRating) || 0);
  const legacyGender = normalizeLegacyGender(profile.legacyGender);
  const ratingTitleProgress = getRatingTitleProgress(peakRating, legacyGender);
  const arenaDivision = getRatingDivision(arenaRating);
  const country = serverPlayer?.country || profile.country || '';
  const currentStageIdx = Math.max(0, RATING_TITLE_STAGES.findIndex(stage => stage.rating === ratingTitleProgress.current?.rating));
  const progressPercent = Math.max(0, Math.min(100, Number(ratingTitleProgress.percent) || 0));
  const currentTitleName = ratingTitleProgress.current?.name || 'No title yet';

  function saveName() {
    const clean = name.trim().replace(/[<>]/g, '').slice(0, 24);
    if (clean.length < 2) return;
    setProfile({ name: clean });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  }

  function timestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value < 1000000000000 ? value * 1000 : value;
    const parsed = Date.parse(value || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  const latestLocalGame = (Array.isArray(profile.history) ? profile.history : [])
    .map(item => ({
      source: 'local',
      timestamp: timestamp(item.date),
      date: item.date,
      result: item.result || '—',
      mode: item.mode === 'ai' ? 'Battle with AI' : item.mode === 'local' ? 'Pass & Play' : item.mode === 'friend' ? 'Friend Duel' : 'Online Battle',
      detail: `${Number(item.moves) || 0} moves`,
      id: item.id || item.date || 'local-last-game',
    }))
    .sort((a, b) => b.timestamp - a.timestamp)[0] || null;

  const latestOnlineGame = (Array.isArray(serverMatches) ? serverMatches : [])
    .map(match => {
      const playerId = serverPlayer?.id;
      const isWhite = Boolean(playerId && match.white?.id === playerId);
      const isBlack = Boolean(playerId && match.black?.id === playerId);
      const result = match.result === '1/2-1/2'
        ? 'Draw'
        : ((match.result === '1-0') === isWhite ? 'Win' : 'Loss');
      const rival = isWhite ? match.black?.name : isBlack ? match.white?.name : 'Opponent';
      const isCurrentArenaElo = match.ratingSystem === ARENA_RATING_SYSTEM;
      const ratingDelta = isCurrentArenaElo ? match.ratingChanges?.[playerId] : undefined;
      return {
        source: 'server',
        timestamp: timestamp(match.completedAt),
        date: match.completedAt,
        result,
        mode: match.type === 'public' ? 'Ranked Online' : 'Friend Duel',
        detail: [rival || 'Opponent', match.timeControl].filter(Boolean).join(' · '),
        ratingDelta: ratingDelta !== undefined && ratingDelta !== null && Number.isFinite(Number(ratingDelta)) ? Number(ratingDelta) : null,
        ratingSystem: match.ratingSystem || 'legacy-rating',
        rated: Boolean(match.rated),
        id: match.id || match.completedAt || 'server-last-game',
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp)[0] || null;

  // Prefer server match data when timestamps tie: it includes the opponent and authoritative rating change.
  const lastPlayed = latestOnlineGame && (!latestLocalGame || latestOnlineGame.timestamp >= latestLocalGame.timestamp)
    ? latestOnlineGame
    : latestLocalGame;

  const record = serverPlayer ? {
    wins: Math.max(0, Number(serverPlayer.wins) || 0),
    losses: Math.max(0, Number(serverPlayer.losses) || 0),
    draws: Math.max(0, Number(serverPlayer.draws) || 0),
    label: 'MULTIPLAYER RECORD',
  } : {
    wins: Math.max(0, Number(profile.wins) || 0),
    losses: Math.max(0, Number(profile.losses) || 0),
    draws: Math.max(0, Number(profile.draws) || 0),
    label: 'PLAYER RECORD',
  };

  return (
    <div className="page-content bento-page ck-profile-v2">
      <PageIntro
        eyebrow="PLAYER IDENTITY & PROGRESSION"
        title="Player Profile"
        description="Your current Arena Rating, highest unlocked title and match performance." 
      />

      <section className="bento-card ck-profile-identity">
        <div className="ck-profile-identity-main">
          <div className="profile-emblem ck-profile-avatar">{(profile.name || 'G').slice(0, 1).toUpperCase()}</div>
          <div className="ck-profile-identity-copy">
            <div className="eyebrow">CHESS KNOCKZ · DUEL ARENA</div>
            <h2>{profile.name || 'Guest Player'}</h2>
            <p>{country ? <><CountryFlag country={country} size={15}/> {normalizeCountryLabel(country)}</> : 'Chess player'}</p>
          </div>
          <span className="ck-profile-account-tag">{serverPlayer ? 'ARENA PLAYER' : 'LOCAL PLAYER'}</span>
        </div>
        <div className="ck-profile-edit">
          <label htmlFor="ck-profile-name">PLAYER NAME</label>
          <div className="profile-name-row">
            <input id="ck-profile-name" value={name} maxLength={24} onChange={event => setName(event.target.value)} placeholder="Enter player name" />
            <button type="button" className="primary-button" onClick={saveName}>Save <Check size={15}/></button>
          </div>
          {savedNotice && <small className="saved-message">Display name updated.</small>}
        </div>
      </section>

      <div className="ck-profile-metrics">
        <section className="bento-card ck-profile-metric ck-profile-rating">
          <span className="micro-label">CURRENT ARENA ELO</span>
          <strong><AnimatedCount value={arenaRating}/></strong>
          <small>{arenaDivision.name} · changes through ranked online results</small>
        </section>
        <section className="bento-card ck-profile-metric ck-profile-xp-total">
          <span className="micro-label">PEAK ARENA ELO</span>
          <strong>{peakRating.toLocaleString()}</strong>
          <small>Used to unlock and retain King titles</small>
        </section>
      </div>

      <section className="bento-card ck-profile-kingdom">
        <div className="ck-profile-section-heading">
          <div>
            <span className="micro-label">ROYAL TITLE PROGRESSION</span>
            <h3>Your royal journey</h3>
          </div>
          <strong className="ck-profile-xp-value">{peakRating.toLocaleString()} <small>ELO peak</small></strong>
        </div>
        <div className="kingdom-progress-track ck-profile-progress-track" role="progressbar" aria-label="Title unlock progress from Peak Arena Elo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent)}>
          <span style={{ width: `${progressPercent}%` }}/>
        </div>
        <div className="ck-profile-progress-caption">
          <span>{ratingTitleProgress.next ? `${Number(ratingTitleProgress.remainingRating || 0).toLocaleString()} ELO to ${ratingTitleProgress.next.name}` : 'All titles unlocked · no rating cap'}</span>
          <strong>{Math.round(progressPercent)}%</strong>
        </div>
        <div className="ck-profile-current-title">
          {ratingTitleProgress.current && (
            <div className="ck-profile-title-art">
              <img src={`/legacy/${legacyGender}-${currentStageIdx + 1}.png`} alt={`${currentTitleName} title artwork`} />
            </div>
          )}
          <div className="ck-profile-current-title-copy">
            <span className="micro-label">HIGHEST TITLE UNLOCKED</span>
            <h3>{currentTitleName}</h3>
            <small>{ratingTitleProgress.current ? `Unlocked at ${Number(ratingTitleProgress.current.rating).toLocaleString()} Arena Elo` : `Reach ${RATING_TITLE_STAGES[0].rating.toLocaleString()} Arena Elo to unlock Squire`}</small>
          </div>
          <div className="ck-profile-title-gender" aria-label="Title style">
            <button type="button" className={legacyGender === 'male' ? 'active' : ''} onClick={() => setProfile({ legacyGender: 'male' })} aria-pressed={legacyGender === 'male'}>Male</button>
            <button type="button" className={legacyGender === 'female' ? 'active' : ''} onClick={() => setProfile({ legacyGender: 'female' })} aria-pressed={legacyGender === 'female'}>Female</button>
          </div>
        </div>
      </section>

      <section className="bento-card ck-profile-last-played">
        <div className="ck-profile-section-heading">
          <div>
            <span className="micro-label">RECENT ACTIVITY</span>
            <h3>Last Played</h3>
          </div>
          {lastPlayed && <span className={`ck-profile-result ck-result-${String(lastPlayed.result).toLowerCase()}`}>{lastPlayed.result}</span>}
        </div>
        {lastPlayed ? (
          <div className="ck-profile-last-row">
            <div className="ck-profile-last-icon"><Crown size={19}/></div>
            <div className="ck-profile-last-copy">
              <strong>{lastPlayed.mode}</strong>
              <span>{lastPlayed.detail || 'Completed match'} · {formatDate(lastPlayed.date)}</span>
              {lastPlayed.ratingDelta !== null && lastPlayed.ratingDelta !== undefined && <small>{lastPlayed.ratingDelta >= 0 ? '+' : ''}{lastPlayed.ratingDelta} Arena Elo</small>}
            </div>
            <div className="ck-profile-last-xp">
              {lastPlayed.rated
                ? lastPlayed.ratingSystem === ARENA_RATING_SYSTEM
                  ? <><strong className={Number(lastPlayed.ratingDelta) >= 0 ? 'earned' : ''}>{lastPlayed.ratingDelta === null || lastPlayed.ratingDelta === undefined ? 'Rating updated' : `${Number(lastPlayed.ratingDelta) > 0 ? '+' : ''}${Number(lastPlayed.ratingDelta)} ELO`}</strong><small>Ranked Arena Elo result</small></>
                  : <><strong>Previous rating system</strong><small>Historical ranked result · archived rating</small></>
                : <><strong>Unranked</strong><small>No Arena Elo change</small></>}
            </div>
          </div>
        ) : (
          <div className="empty-state-small ck-profile-empty">Your latest completed match will appear here.</div>
        )}
      </section>

      <section className="ck-profile-record-section">
        <div className="ck-profile-section-heading">
          <div>
            <span className="micro-label">CAREER PERFORMANCE</span>
            <h3>Match Record</h3>
          </div>
          <span className="ck-profile-record-label">{record.label}</span>
        </div>
        <div className="ck-profile-record-grid">
          <div className="bento-card ck-profile-record-tile is-win">
            <strong>{record.wins.toLocaleString()}</strong>
            <span>WINS</span>
          </div>
          <div className="bento-card ck-profile-record-tile is-loss">
            <strong>{record.losses.toLocaleString()}</strong>
            <span>LOSSES</span>
          </div>
          <div className="bento-card ck-profile-record-tile is-draw">
            <strong>{record.draws.toLocaleString()}</strong>
            <span>DRAWS</span>
          </div>
        </div>
      </section>

    </div>
  );
}

function RewardsPage({ profile, themes = [], onTheme }) { return <div className="page-content"><BoardThemesModule activeBoard={profile?.theme || 'grandmaster'} onSelectBoard={(id) => { const chosen = themes.find((t) => t.id === id) || { id, name: id, price: 0, cost: 0, gems: 0, unlocked: true }; onTheme(chosen); }} /></div>; }  function SettingsPage({
  profile,
  onChange,
  onMusicToggle,
  onBack,
  onRewards,
  onExport,
  onDeleteAccount,
  onPrivacyOptions
}) {
  const [showLicenses, setShowLicenses] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  return (
    <div className="page-content settings-page">
      <button type="button" className="back-button" onClick={onBack}>
        <ArrowLeft size={16} /> Back to arena
      </button>

      <PageIntro
        eyebrow="PREFERENCES"
        title="Set up your arena."
        description="Personalise your appearance, sound cues, board hints, and account preferences."
      />

      <section className="settings-list">
        <div className="settings-row settings-theme-row">
          <div className="settings-icon">
            {profile.darkMode ? <Moon size={18} /> : <Sun size={18} />}
          </div>
          <div>
            <b>Application theme</b>
            <small>Royal Midnight Dark or Royal Porcelain Light</small>
          </div>
          <div className="choice-pair theme-choice-pair">
            <button
              type="button"
              title="Royal Midnight Dark"
              aria-label="Royal Midnight Dark"
              className={profile.darkMode ? 'selected' : ''}
              onClick={() => onChange({ darkMode: true })}
            >
              <Moon size={14} /> Midnight
            </button>
            <button
              type="button"
              title="Royal Porcelain Light"
              aria-label="Royal Porcelain Light"
              className={!profile.darkMode ? 'selected' : ''}
              onClick={() => onChange({ darkMode: false })}
            >
              <Sun size={14} /> Porcelain
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-icon">
            {profile.showMoveHints !== false ? <Target size={18} /> : <CircleHelp size={18} />}
          </div>
          <div>
            <b>Possible-move indicators</b>
            <small>Show legal destination dots and capture rings when selecting a piece</small>
          </div>
          <button
            type="button"
            className={`switch ${profile.showMoveHints !== false ? 'on' : ''}`}
            aria-pressed={profile.showMoveHints !== false}
            onClick={() => onChange({ showMoveHints: profile.showMoveHints === false })}
          >
            <span />
          </button>
        </div>

        <div className="settings-row">
          <div className="settings-icon">
            {profile.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </div>
          <div>
            <b>Sound effects</b>
            <small>Move, capture, double attack, check, and checkmate sound effects</small>
          </div>
          <button
            type="button"
            className={`switch ${profile.sound ? 'on' : ''}`}
            aria-pressed={Boolean(profile.sound)}
            onClick={() => onChange({ sound: !profile.sound })}
          >
            <span />
          </button>
        </div>

        <div className="settings-row ck-music-row">
          <div className="settings-icon">
            {profile.musicEnabled !== false ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </div>
          <div className="ck-music-details">
            <b>Background music</b>
            <small>Continuous gameplay music · loops automatically</small>
            <div className="ck-music-volume-control">
              <div className="ck-music-volume-label">
                <span>Music volume</span>
                <b>{Math.round(Number(profile.musicVolume ?? 18))}%</b>
              </div>
              <input
                type="range"
                className="ck-music-volume-slider"
                min="0"
                max="100"
                step="1"
                value={Math.min(100, Math.max(0, Number(profile.musicVolume ?? 18)))}
                disabled={profile.musicEnabled === false}
                aria-label="Background music volume"
                onChange={event => onChange({ musicVolume: Number(event.target.value) })}
              />
            </div>
          </div>
          <button
            type="button"
            className={`switch ${profile.musicEnabled !== false ? 'on' : ''}`}
            aria-label="Toggle background music"
            aria-pressed={profile.musicEnabled !== false}
            onClick={() => onMusicToggle(profile.musicEnabled === false)}
          >
            <span />
          </button>
        </div>

        <div className="settings-row">
          <div className="settings-icon"><Target size={18} /></div>
          <div>
            <b>Board theme</b>
            <small>Current theme: {profile.theme}</small>
          </div>
          <button type="button" className="text-button" onClick={onRewards}>
            Change theme <ChevronRight size={15} />
          </button>
        </div>

        <div className="settings-row">
          <div className="settings-icon"><ShieldCheck size={18} /></div>
          <div>
            <b>Profile backup</b>
            <small>Download a JSON backup of your local preferences and practice history</small>
          </div>
          <button type="button" className="text-button" onClick={onExport}>
            Export profile <Download size={15} />
          </button>
        </div>

        {onPrivacyOptions && (
          <div className="settings-row">
            <div className="settings-icon"><ShieldCheck size={18} /></div>
            <div>
              <b>Ad privacy choices</b>
              <small>Review or change your advertising consent preferences</small>
            </div>
            <button type="button" className="text-button" onClick={onPrivacyOptions}>
              Privacy options <ChevronRight size={15} />
            </button>
          </div>
        )}

        <div className="settings-row">
          <div className="settings-icon"><Shield size={18} /></div>
          <div>
            <b>Open Source Licenses</b>
            <small>Stockfish 19 Lite (GPLv3), React &amp; Capacitor (MIT), Lichess Puzzles (CC0-1.0)</small>
          </div>
          <button type="button" className="text-button" onClick={() => setShowLicenses(true)}>
            View licenses <ChevronRight size={15} />
          </button>
        </div>

        <div className="settings-row">
          <div>
            <b>Delete Account</b>
            <small>Permanently remove your account and saved profile data</small>
          </div>
          <button
            type="button"
            className="primary-button"
            style={{ background: '#b91c1c', color: '#fff' }}
            disabled={deleteBusy}
            onClick={async () => {
              if (!onDeleteAccount || deleteBusy) return;
              if (!window.confirm('Permanently delete this Chess Knockz account and associated server data? This cannot be undone.')) return;
              setDeleteError('');
              setDeleteBusy(true);
              try {
                await onDeleteAccount();
              } catch (error) {
                setDeleteError(error?.message || 'Account deletion failed. Your data has been kept.');
              } finally {
                setDeleteBusy(false);
              }
            }}
          >
            {deleteBusy ? 'Deleting...' : 'Delete Account'}
          </button>
        </div>

        {deleteError && (
          <p role="alert" style={{ color: '#b91c1c', margin: '8px 0 0', fontSize: 13 }}>
            {deleteError}
          </p>
        )}
      </section>

      <div
        className="ck-settings-developer-credit"
        style={{
          flex: '0 0 auto',
          margin: '14px 0 8px',
          padding: '10px 0 6px',
          textAlign: 'center',
          color: 'var(--muted, #9ca3af)',
          fontSize: '10px',
          lineHeight: 1.4,
          letterSpacing: '0.04em',
          fontWeight: 600
        }}
      >
        Developed by <strong style={{ color: 'var(--gold, #c7a45b)', fontWeight: 800 }}>M3 Dimensions</strong>
      </div>
      <OpenSourceLicensesModal open={showLicenses} onClose={() => setShowLicenses(false)} />
    </div>
  );
}

export default App;

/* CHESS_KNOCKZ_PREMIUM_MOBILE_UI_V1 — JSX hooks and visual-only state */
