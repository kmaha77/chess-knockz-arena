import React, { useState } from 'react';
import './LearnAcademyEnhancements.css';
import { Chess } from 'chess.js';
import {
  ArrowLeft, ArrowRight, BookOpen, CheckCircle2,
  ChevronDown, ChevronRight, Clock3, Lightbulb,
  Shield, Swords, Target
} from 'lucide-react';

const PROGRESS_KEY = 'chessknockz.academyProgress.v1';
const FILES = 'abcdefgh';
const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: null };
const PIECE_NAMES = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
const GLYPHS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟'
};

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function safeCreateChess(fen) {
  try {
    return new Chess(fen);
  } catch (err) {
    console.warn('[Academy] Invalid FEN fallback:', fen, err);
    return new Chess(START_FEN);
  }
}

const BOARD_DEMOS = {
  'what-is-chess': { moves: [
    { from: 'e2', to: 'e4', note: 'White moves first. The pawn advances two squares.' },
    { from: 'e7', to: 'e5', note: 'Black replies. Players alternate one move at a time.' },
    { from: 'g1', to: 'f3', note: 'White develops a knight. The goal is checkmate.' }
  ] },
  'board-coordinates': { moves: [
    { from: 'e2', to: 'e4', note: 'File e, rank 4 → square e4.' },
    { from: 'b8', to: 'c6', note: 'File c, rank 6 → square c6.' }
  ] },
  'starting-setup': { moves: [
    { from: 'e2', to: 'e4', note: 'Rooks in corners, knights, bishops, queen on own colour, king on e1/e8.' }
  ] },
  'turns-legal-moves': { moves: [
    { from: 'e2', to: 'e4', note: 'White plays one legal move.' },
    { from: 'e7', to: 'e5', note: 'Black replies on their turn.' },
    { from: 'g1', to: 'f3', note: 'Legal moves must always keep your king safe.' }
  ] },
  'piece-values': {
    fen: '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1',
    moves: [{ from: 'e4', to: 'd5', note: 'Equal 1-for-1 pawn exchange (1 point each).' }]
  },
  'king-moves': {
    fen: 'k7/8/8/8/3K4/8/8/8 w - - 0 1',
    moves: [{ from: 'd4', to: 'e4', note: 'The king moves one square in any safe direction.' }]
  },
  'queen-moves': {
    fen: 'k7/8/8/8/3Q4/8/8/7K w - - 0 1',
    moves: [{ from: 'd4', to: 'h8', note: 'The queen glides diagonally, horizontally, or vertically.' }]
  },
  'rook-moves': {
    fen: 'k7/3p4/8/8/3R4/8/8/7K w - - 0 1',
    moves: [{ from: 'd4', to: 'd7', note: 'The rook moves along files and ranks without jumping.' }]
  },
  'bishop-moves': {
    fen: 'k7/6p1/8/8/3B4/8/8/7K w - - 0 1',
    moves: [{ from: 'd4', to: 'g7', note: 'The bishop moves diagonally on its starting square colour.' }]
  },
  'knight-moves': {
    fen: 'k7/8/8/4p3/3N4/4P3/8/7K w - - 0 1',
    moves: [{ from: 'd4', to: 'f5', note: 'The knight jumps in an L-shape over surrounding pieces.' }]
  },
  'pawn-moves': {
    fen: 'k7/8/8/8/8/3p1p2/4P3/7K w - - 0 1',
    moves: [{ from: 'e2', to: 'e3', note: 'Pawns step straight forward and capture diagonally.' }]
  },
  'capture-and-check': {
    fen: 'k7/8/3p4/8/3Q4/8/8/7K w - - 0 1',
    moves: [
      { from: 'd4', to: 'd6', note: 'The queen captures the pawn on d6 along the d-file.' },
      { from: 'a8', to: 'b7', note: 'Black moves the king to b7.' },
      { from: 'd6', to: 'd7', note: 'Check! Black must answer the attack on the king.' }
    ]
  },
  'checkmate-stalemate': { moves: [
    { from: 'e2', to: 'e4', note: 'White opens the centre.' },
    { from: 'e7', to: 'e5', note: 'Black replies.' },
    { from: 'd1', to: 'h5', note: 'Queen targets f7.' },
    { from: 'b8', to: 'c6', note: 'Black develops.' },
    { from: 'f1', to: 'c4', note: 'Bishop joins the attack on f7.' },
    { from: 'g8', to: 'f6', note: 'Black misses the threat on f7.' },
    { from: 'h5', to: 'f7', note: 'Checkmate! The king is in check with no legal escape.' }
  ] },
  'castling': {
    fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
    moves: [{ from: 'e1', to: 'g1', note: 'Kingside castling (O-O): king moves e1→g1, rook jumps h1→f1.' }]
  },
  'en-passant': {
    fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    moves: [{ from: 'e5', to: 'd6', note: 'En passant: e5 pawn captures d5 pawn by landing on d6.' }]
  },
  'promotion': {
    fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
    moves: [{ from: 'a7', to: 'a8', promotion: 'q', note: 'Pawn reaches rank 8 and promotes to a Queen.' }]
  },
  'draws-and-results': {
    fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1',
    moves: [],
    note: 'Stalemate: Black has 0 legal moves and is NOT in check → Draw.'
  },
  'notation': { moves: [
    { from: 'e2', to: 'e4', note: '1. e4 (pawn moves omit a piece letter).' },
    { from: 'e7', to: 'e5', note: '1... e5.' },
    { from: 'g1', to: 'f3', note: '2. Nf3 (N = Knight, K = King).' },
    { from: 'b8', to: 'c6', note: '2... Nc6.' }
  ] },
  'game-stages': { moves: [
    { from: 'e2', to: 'e4', note: 'Opening: control the centre.' },
    { from: 'e7', to: 'e5', note: 'Black contests the centre.' },
    { from: 'g1', to: 'f3', note: 'Develop minor pieces early.' },
    { from: 'b8', to: 'c6', note: 'Prepare castling before launching middlegame plans.' }
  ] },
  'basic-tactics': {
    fen: '3k1q2/8/8/2N5/8/8/8/4K3 w - - 0 1',
    moves: [{ from: 'c5', to: 'e6', note: 'Knight fork on e6 attacks King (d8) and Queen (f8) simultaneously.' }]
  },
  // Chapters 7-10: Intermediate (rich multi-step demonstrations)
  'int-pins-skewers': {
    fen: '4k3/8/4n3/8/8/8/8/R3K3 w - - 0 1',
    moves: [
      { from: 'a1', to: 'e1', note: 'Re1 creates an absolute pin: the Black knight on e6 cannot legally move.' },
      { from: 'e8', to: 'd7', note: 'Black steps the king off the e-file to unpin the knight.' },
      { from: 'e1', to: 'e6', note: 'Rxe6 wins the pinned piece cleanly before it can escape.' }
    ]
  },
  'int-forks-double-attacks': {
    fen: 'r3k3/8/8/8/3Q4/8/8/4K3 w - - 0 1',
    moves: [
      { from: 'd4', to: 'e4', note: 'Qe4+ delivers check to the king on e8 while simultaneously attacking the rook on a8.' },
      { from: 'e8', to: 'f7', note: 'Black is forced to deal with the check first.' },
      { from: 'e4', to: 'a8', note: 'Qxa8 captures the undefended rook.' }
    ]
  },
  'int-discovered-double-check': {
    fen: '4k3/4q3/8/8/4N3/8/8/4R1K1 w - - 0 1',
    moves: [
      { from: 'e4', to: 'd6', note: 'Nd6+ gives check while uncovering the e1 rook’s attack along the e-file.' },
      { from: 'e8', to: 'd8', note: 'Black must answer the knight check by moving the king.' },
      { from: 'e1', to: 'e7', note: 'Rxe7 wins Black’s queen.' }
    ]
  },
  'int-deflection-decoy': {
    fen: '4k3/4q3/8/8/8/8/4R3/4K3 w - - 0 1',
    moves: [
      { from: 'e2', to: 'e7', note: 'Rxe7+ forces Black’s king to capture and abandon its defensive post.' },
      { from: 'e8', to: 'e7', note: 'Kxe7 completes the deflection.' },
      { from: 'e1', to: 'e2', note: 'White’s king steps forward with clear central control.' }
    ]
  },
  'int-removing-defender': {
    fen: '4k3/4n3/4q3/8/8/4B3/4R3/4K3 w - - 0 1',
    moves: [
      { from: 'e3', to: 'c5', note: 'Bc5 targets the e7 knight that is guarding Black’s queen.' },
      { from: 'e8', to: 'd7', note: 'Black tries to reinforce the position.' },
      { from: 'c5', to: 'e7', note: 'Bxe7 eliminates the defender of the queen.' }
    ]
  },
  'int-overloading-interference': {
    fen: '3r2k1/5ppp/8/8/8/8/4R1PP/3R2K1 w - - 0 1',
    moves: [
      { from: 'd1', to: 'd8', note: 'Rxd8+ forces Black’s overloaded back-rank defence to collapse.' },
      { from: 'e2', to: 'e8', note: 'Re8# delivers back-rank checkmate.' }
    ]
  },
  'int-outposts-strong-squares': {
    fen: 'r1bqk2r/pp3ppp/2n1pn2/2pp4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w kq - 0 7',
    moves: [
      { from: 'f3', to: 'e5', note: 'Ne5 lands on a central outpost supported by d4, where no enemy pawn can chase it away.' },
      { from: 'f8', to: 'd6', note: 'Black develops a bishop to challenge the knight.' },
      { from: 'f2', to: 'f4', note: 'f4 reinforces the e5 outpost with a second pawn.' }
    ]
  },
  'int-open-files-seventh-rank': {
    fen: '3r2k1/pp3ppp/8/8/8/8/PP3PPP/R5K1 w - - 0 1',
    moves: [
      { from: 'a1', to: 'c1', note: 'Rc1 takes control of the open c-file.' },
      { from: 'g8', to: 'f8', note: 'Black brings the king toward the centre.' },
      { from: 'c1', to: 'c7', note: 'Rc7 invades the 7th rank, attacking Black’s base pawns sideways.' }
    ]
  },
  'int-pawn-structure': {
    fen: '4k3/pp3ppp/8/3P4/8/8/PP3PPP/4K3 w - - 0 1',
    moves: [
      { from: 'd5', to: 'd6', note: 'The passed d-pawn advances with no opposing pawns on c-, d-, or e-files to stop it.' },
      { from: 'e8', to: 'd7', note: 'Black’s king tries to blockade on d7.' },
      { from: 'e1', to: 'e2', note: 'White brings the king up to support the passed pawn.' }
    ]
  },
  'int-king-pawn-opposition': {
    fen: '4k3/8/8/8/4K3/8/8/8 w - - 0 1',
    moves: [
      { from: 'e4', to: 'e5', note: 'Ke5 takes direct opposition with one square between the kings.' },
      { from: 'e8', to: 'd7', note: 'Black is forced to step aside and yield key squares.' },
      { from: 'e5', to: 'f6', note: 'White outflanks toward the promotion zone.' }
    ]
  },
  'int-rook-endgames': {
    fen: '4k3/4P3/4K3/8/8/8/8/3R4 w - - 0 1',
    moves: [
      { from: 'd1', to: 'd4', note: 'Rd4 prepares a rook "bridge" on the 4th rank to shield the king from checks.' },
      { from: 'e8', to: 'f7', note: 'Black’s king tries to approach the e7 pawn.' },
      { from: 'e6', to: 'd7', note: 'Kd7 steps out so the e7 pawn can promote on e8.' }
    ]
  },
  'int-bishop-vs-knight': {
    fen: '4k3/p6p/8/8/8/8/P6P/2B1K1N1 w - - 0 1',
    moves: [
      { from: 'c1', to: 'a3', note: 'In open endgames with pawns on both flanks, the long-range bishop controls both sides.' },
      { from: 'e8', to: 'f7', note: 'Black centralises the king.' },
      { from: 'a3', to: 'c5', note: 'Bc5 attacks a7 while simultaneously guarding the kingside.' }
    ]
  }
};

function getBoardDemo(lesson) {
  const configured = BOARD_DEMOS[lesson.id] || {};
  return {
    fen: configured.fen || lesson.fen || START_FEN,
    moves: configured.moves || [],
    note: configured.note || ''
  };
}

// Chapter 6: Chess Dictionary (6.1 Basic Terms, 6.2 Attack Terms, 6.3 Defence Terms)
const DICTIONARY_SECTIONS = [
  {
    id: 'dict-basic-terms',
    code: '6.1',
    chapter: 'Chess Dictionary',
    title: '6.1 Basic Terms',
    level: 'Reference',
    minutes: '5 min',
    isDictionarySection: true,
    intro: 'Board geometry, piece movement, special rules and game results.',
    terms: [
      { term: 'Chessboard', fen: START_FEN, highlights: ['h1', 'a8'], definition: 'The 64-square playing grid (8 files × 8 ranks) placed with a light square in each player’s bottom-right corner (h1 for White).' },
      { term: 'Square', fen: '4k3/8/8/8/4P3/8/8/4K3 w - - 0 1', highlights: ['e4'], definition: 'One of the 64 spaces on the board, named by file letter + rank number (highlighted: e4).' },
      { term: 'Rank', fen: '4k3/8/8/8/8/8/PPPPPPPP/4K3 w - - 0 1', highlights: ['a2','b2','c2','d2','e2','f2','g2','h2'], definition: 'A horizontal row of 8 squares numbered 1 to 8 (highlighted: White’s 2nd rank).' },
      { term: 'File', fen: '4k3/8/8/8/4R3/8/8/4K3 w - - 0 1', highlights: ['e1','e2','e3','e4','e5','e6','e7','e8'], definition: 'A vertical column of 8 squares labelled a through h (highlighted: the e-file).' },
      { term: 'Centre', fen: '4k3/8/8/3pp3/3PP3/8/8/4K3 w - - 0 1', highlights: ['d4','e4','d5','e5'], definition: 'The four central squares (d4, e4, d5, e5) that give pieces maximum reach across the board.' },
      { term: 'Diagonal', fen: '4k3/8/8/8/8/8/8/B3K3 w - - 0 1', highlights: ['a1','b2','c3','d4','e5','f6','g7','h8'], definition: 'A slanted line of same-coloured squares used by bishops and queens (highlighted: a1–h8).' },
      { term: 'Back Rank', fen: 'rnbqkbnr/8/8/8/8/8/8/RNBQKBNR w KQkq - 0 1', highlights: ['a1','b1','c1','d1','e1','f1','g1','h1'], definition: 'A player’s home row (rank 1 for White, rank 8 for Black) where major pieces start.' },
      { term: 'Open File', fen: '4k3/ppp2ppp/8/8/8/8/PPP2PPP/R3K3 w - - 0 1', move: { from: 'a1', to: 'd1' }, highlights: ['d1','d2','d3','d4','d5','d6','d7','d8'], definition: 'A vertical file with no pawns of either colour, ideal for rooks (Rd1 seizes the open d-file).' },
      { term: 'Minor Piece', fen: '4k3/8/8/8/2B5/8/8/4K1N1 w - - 0 1', move: { from: 'g1', to: 'f3' }, highlights: ['c4','f3'], definition: 'A bishop or a knight, each worth about 3 pawns (Nf3 develops White’s second minor piece).' },
      { term: 'Check', fen: '4k3/8/8/8/8/8/8/4R1K1 w - - 0 1', move: { from: 'e1', to: 'e8' }, highlights: ['e8'], definition: 'A direct attack on the enemy king. The opponent must immediately answer the check.' },
      { term: 'Checkmate', fen: '4k3/8/4K3/7Q/8/8/8/8 w - - 0 1', move: { from: 'h5', to: 'f7' }, highlights: ['e8','f7'], definition: 'The king is in check and has no legal move to escape (Qf7# ends the game immediately).' },
      { term: 'Stalemate', fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1', highlights: ['h8'], definition: 'The side to move has zero legal moves, but their king is NOT in check → Draw.' },
      { term: 'Castling', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', move: { from: 'e1', to: 'g1' }, highlights: ['g1','f1'], definition: 'King moves two squares toward a rook (e1→g1) while the rook jumps over to f1 (O-O).' },
      { term: 'Promotion', fen: '7k/P7/8/8/8/8/8/7K w - - 0 1', move: { from: 'a7', to: 'a8', promotion: 'q' }, highlights: ['a8'], definition: 'A pawn reaching the last rank transforms into a Queen, Rook, Bishop, or Knight.' },
      { term: 'Underpromotion', fen: '5r1k/6P1/8/8/8/8/8/7K w - - 0 1', move: { from: 'g7', to: 'f8', promotion: 'n' }, highlights: ['f8','h8'], definition: 'Promoting a pawn to a Knight, Rook, or Bishop instead of a Queen (here, gxf8=N+ gives check!).' },
      { term: 'En Passant', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', move: { from: 'e5', to: 'd6' }, highlights: ['d6','d5'], definition: 'Immediate diagonal pawn capture to d6 after Black’s d7–d5 two-square advance.' },
      { term: 'Passed Pawn', fen: '4k3/8/8/3P4/8/8/8/4K3 w - - 0 1', move: { from: 'd5', to: 'd6' }, highlights: ['d6','d7','d8'], definition: 'A pawn with no opposing pawns ahead on its file or adjacent files to block promotion (d6 advances).' },
      { term: 'Opposition', fen: '4k3/8/8/8/4K3/8/8/8 w - - 0 1', move: { from: 'e4', to: 'e5' }, highlights: ['e5','e8'], definition: 'Two kings facing each other on the same file/rank with an odd number of squares between them.' },
      { term: 'Draw', fen: '4k3/4p3/4K3/8/8/8/8/8 w - - 0 1', move: { from: 'e6', to: 'e7' }, highlights: ['e7','e8'], definition: 'A tied result where neither player wins (Kxe7 leaves bare kings — insufficient mating material).' }
    ]
  },
  {
    id: 'dict-attack-terms',
    code: '6.2',
    chapter: 'Chess Dictionary',
    title: '6.2 Attack Terms',
    level: 'Reference',
    minutes: '4 min',
    isDictionarySection: true,
    intro: 'Forcing tactics and multi-target attacks used to win material or deliver mate.',
    terms: [
      { term: 'Attack', fen: '4k3/5p2/8/8/8/8/8/4KB2 w - - 0 1', move: { from: 'f1', to: 'c4' }, highlights: ['c4','f7'], definition: 'Threatening an enemy piece or square (Bc4 targets Black’s vulnerable f7 pawn).' },
      { term: 'Double Attack', fen: 'r3k3/8/8/8/3Q4/8/8/4K3 w - - 0 1', move: { from: 'd4', to: 'e4' }, highlights: ['e4','e8','a8'], definition: 'One move creates two simultaneous threats (Qe4+ checks the king on e8 and attacks the rook on a8).' },
      { term: 'Fork', fen: '3k1q2/8/8/2N5/8/8/8/4K3 w - - 0 1', move: { from: 'c5', to: 'e6' }, highlights: ['e6','d8','f8'], definition: 'One piece attacks two or more targets at once (Ne6+ forks Black’s King and Queen).' },
      { term: 'Pin', fen: '4k3/8/4n3/8/8/8/8/R3K3 w - - 0 1', move: { from: 'a1', to: 'e1' }, highlights: ['e1','e6','e8'], definition: 'An attack freezing a piece because moving it exposes a more valuable piece or king behind it (Re1 pins Ne6).' },
      { term: 'Skewer', fen: '4k3/8/8/8/8/8/4q3/4R1K1 w - - 0 1', move: { from: 'e1', to: 'e8' }, highlights: ['e8','e2'], definition: 'A reverse pin: checking the king on e8 forces it to move and wins the queen behind it on e2.' },
      { term: 'Discovered Attack', fen: '4k3/4q3/8/8/4N3/8/8/4R1K1 w - - 0 1', move: { from: 'e4', to: 'd6' }, highlights: ['e1','e7','d6'], definition: 'Moving the knight (Nd6+) gives check while uncovering the e1 rook’s attack on Black’s queen on e7.' },
      { term: 'Double Check', fen: '4k3/8/8/5N2/8/8/8/4R1K1 w - - 0 1', move: { from: 'f5', to: 'd6' }, highlights: ['d6','e1','e8'], definition: 'Two pieces check the king at once (Nd6+ checks while uncovering the e1 rook check); the king must move.' },
      { term: 'Sacrifice', fen: '6k1/5ppp/8/8/8/2B5/6PP/6K1 w - - 0 1', move: { from: 'c3', to: 'g7' }, highlights: ['g7','g8'], definition: 'Intentionally giving up material (Bxg7) to expose the enemy king or force a winning attack.' },
      { term: 'Gambit', fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq d6 0 2', move: { from: 'c2', to: 'c4' }, highlights: ['c4','d5'], definition: 'Offering a pawn in the opening (2. c4 — the Queen’s Gambit) for rapid development and centre control.' },
      { term: 'Zugzwang', fen: '4k3/4p3/3K4/8/8/8/8/8 w - - 0 1', move: { from: 'd6', to: 'e6' }, highlights: ['e6','e8','e7'], definition: 'Forcing the opponent into a position where any legal move worsens their game (Ke6 puts Black in Zugzwang).' }
    ]
  },
  {
    id: 'dict-defence-terms',
    code: '6.3',
    chapter: 'Chess Dictionary',
    title: '6.3 Defence Terms',
    level: 'Reference',
    minutes: '4 min',
    isDictionarySection: true,
    intro: 'Protecting pieces, answering checks, blocking lines and keeping your king safe.',
    terms: [
      { term: 'Defence', fen: '4k3/3r4/8/8/3N4/8/8/R3K3 w - - 0 1', move: { from: 'a1', to: 'd1' }, highlights: ['d1','d4','d7'], definition: 'Guarding threatened squares and pieces so the opponent cannot capture profitably (Rd1 defends Nd4).' },
      { term: 'Protecting a Piece', fen: '4k3/8/8/4r3/4P3/8/3P4/4K3 w - - 0 1', move: { from: 'd2', to: 'd3' }, highlights: ['d3','e4'], definition: 'Supporting an attacked piece with a pawn or defender (d3 solidly protects the e4 pawn).' },
      { term: 'Blocking an Attack', fen: '4r1k1/8/8/8/8/8/3R4/4K3 w - - 0 1', move: { from: 'd2', to: 'e2' }, highlights: ['e2','e8','e1'], definition: 'Placing a piece directly in the path of a long-range attacker (Re2 blocks the e8 rook check).' },
      { term: 'Capturing an Attacker', fen: '4k3/8/8/4n3/8/3B4/8/4K3 w - - 0 1', move: { from: 'd3', to: 'e5' }, highlights: ['e5'], definition: 'Removing the threatening enemy piece directly (Bxe5 eliminates the attacking knight).' },
      { term: 'Escape Square', fen: '6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', move: { from: 'h2', to: 'h3' }, highlights: ['h2','g1'], definition: 'Creating a flight square (luft on h2 via h3) so a castled king cannot be trapped on the back rank.' },
      { term: 'King Safety', fen: 'r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', move: { from: 'e1', to: 'g1' }, highlights: ['g1','f2','g2','h2'], definition: 'Castling early (O-O) to shelter the king behind intact pawns away from open central files.' },
      { term: 'Interposition', fen: '6k1/8/8/1b6/8/8/2B5/4K3 w - - 0 1', move: { from: 'c2', to: 'd3' }, highlights: ['d3','b5','e1'], definition: 'Stepping a piece (Bd3) between an attacking bishop (b5) and your king (e1) to shield the diagonal.' },
      { term: 'Counterattack', fen: '4k3/8/4q3/8/2B5/8/8/4R1K1 w - - 0 1', move: { from: 'c4', to: 'e6' }, highlights: ['e6','e8'], definition: 'Answering an opponent’s threat by creating a stronger immediate threat of your own.' },
      { term: 'Defending Against a Fork', fen: '4k3/8/2n5/8/8/8/R3Q3/6K1 w - - 0 1', move: { from: 'e2', to: 'b2' }, highlights: ['b2','a2','c6'], definition: 'Saving two forked pieces by moving one to defend the other (Qb2 protects Ra2) or giving a counter-check.' }
    ]
  }
];

// Chapters 1-5: Beginner Foundations
const BEGINNER_LESSONS = [
  {
    id: 'what-is-chess', chapter: 'Chess foundations', title: 'What is chess?', level: 'Beginner', minutes: '4 min',
    intro: 'Two players alternate moves to checkmate the opponent’s king.',
    steps: [
      'White makes the first move. After that, players take turns, one move at a time.',
      'Each player starts with 16 pieces: 1 king, 1 queen, 2 rooks, 2 bishops, 2 knights and 8 pawns.',
      'You win by checkmating the opponent’s king—never by capturing the king itself.',
      'A game can also end in a draw where neither side wins.'
    ],
    mistake: 'A legal move can give check, but the king is never taken off the board.',
    quiz: { q: 'What is the main objective of chess?', options: ['Capture every enemy piece', 'Checkmate the opponent’s king', 'Move the queen to the centre'], answer: 1, explain: 'Checkmate means the king is in check and has no legal move to escape.' }
  },
  {
    id: 'board-coordinates', chapter: 'Chess foundations', title: 'The chessboard and coordinates', level: 'Beginner', minutes: '6 min',
    intro: '64 squares arranged in 8 files (a–h) and 8 ranks (1–8).',
    steps: [
      'Vertical columns are files labelled a through h from White’s left to right.',
      'Horizontal rows are ranks numbered 1 through 8 from White’s side to Black’s side.',
      'Name every square with file first and rank second (for example, e4).',
      'Place the board with a light square in each player’s bottom-right corner (h1 for White).'
    ],
    mistake: 'Always write the file letter before the rank number: e4, not 4e.',
    quiz: { q: 'What does the square c6 mean?', options: ['File 6, rank c', 'File c, rank 6', 'The sixth diagonal'], answer: 1, explain: 'The letter names the vertical file; the number names the horizontal rank.' }
  },
  {
    id: 'starting-setup', chapter: 'Chess foundations', title: 'How to set up the pieces', level: 'Beginner', minutes: '6 min',
    intro: 'Every standard game starts with the exact same piece arrangement.',
    steps: [
      'Place rooks in the corners, knights beside them, and bishops next to the knights.',
      'The queen starts on her own colour: White queen on d1 (light), Black queen on d8 (dark).',
      'The king takes the remaining central square: e1 for White and e8 for Black.',
      'Place all eight pawns on rank 2 for White and rank 7 for Black.'
    ],
    mistake: 'Queen starts on her own colour (d1/d8), with the king beside her on e1/e8.',
    quiz: { q: 'Where does the White queen start?', options: ['e1', 'd1', 'd8'], answer: 1, explain: 'White’s queen starts on d1 (a light square), beside the king on e1.' }
  },
  {
    id: 'turns-legal-moves', chapter: 'Chess foundations', title: 'Turns and legal moves', level: 'Beginner', minutes: '6 min',
    intro: 'Players alternate one legal move per turn while keeping their king safe.',
    steps: [
      'White moves first, then Black replies. Turns strictly alternate.',
      'You cannot land on a square occupied by your own piece.',
      'Only the knight can jump over other pieces; all other pieces need clear paths.',
      'You may never make a move that leaves or puts your own king in check.'
    ],
    mistake: 'An empty square is still illegal if moving there exposes your king to check.',
    quiz: { q: 'Which chess piece can jump over other pieces?', options: ['Bishop', 'Rook', 'Knight'], answer: 2, explain: 'The knight jumps in an L-shape and is the only piece able to jump over blockers.' }
  },
  {
    id: 'piece-values', chapter: 'Chess foundations', title: 'Piece values and material', level: 'Beginner', minutes: '7 min',
    intro: 'Relative teaching values help compare trades during a game.',
    steps: [
      'Pawn = 1, Knight = 3, Bishop = 3, Rook = 5, Queen = 9.',
      'The king has no trade value because it can never be captured or traded.',
      'A trade exchanges pieces; activity and king safety matter alongside material count.',
      'A sacrifice gives up material intentionally for an attack or checkmate.'
    ],
    mistake: 'Piece values are evaluation guides, not tournament match points.',
    tool: 'material',
    quiz: { q: 'What is the usual teaching value of a rook?', options: ['3 points', '5 points', '9 points'], answer: 1, explain: 'A rook is valued at roughly 5 pawns as a material comparison guide.' }
  },
  {
    id: 'king-moves', chapter: 'Learn the six pieces', title: 'The King', level: 'Beginner', minutes: '7 min', fen: 'k7/8/8/8/3K4/8/8/8 w - - 0 1',
    intro: 'Moves one square in any direction onto any safe square.',
    steps: [
      'The king steps one square horizontally, vertically, or diagonally.',
      'It may capture an undefended enemy piece one square away.',
      'A king can never move onto an attacked square or stand next to the enemy king.',
      'Castling is the only move where the king moves two squares.'
    ],
    mistake: 'Never move the king onto a square controlled by an enemy piece.',
    quiz: { q: 'How far does the king move in an ordinary move?', options: ['One square in any direction', 'Any number of squares diagonally', 'Exactly two squares'], answer: 0, explain: 'An ordinary king move is one square in any safe direction.' }
  },
  {
    id: 'queen-moves', chapter: 'Learn the six pieces', title: 'The Queen', level: 'Beginner', minutes: '7 min', fen: 'k7/8/8/8/3Q4/8/8/7K w - - 0 1',
    intro: 'Combines rook and bishop movement along ranks, files and diagonals.',
    steps: [
      'The queen travels any number of empty squares straight or diagonally.',
      'She cannot jump over friendly or enemy pieces.',
      'She captures by landing on the first enemy piece in her path.',
      'Avoid bringing the queen out too early when minor pieces can chase her.'
    ],
    mistake: 'The queen cannot jump like a knight.',
    quiz: { q: 'Which directions can a queen use?', options: ['Only diagonally', 'Horizontally, vertically and diagonally', 'Only in an L-shape'], answer: 1, explain: 'The queen combines rook and bishop movement.' }
  },
  {
    id: 'rook-moves', chapter: 'Learn the six pieces', title: 'The Rook', level: 'Beginner', minutes: '6 min', fen: 'k7/3p4/8/8/3R4/8/8/7K w - - 0 1',
    intro: 'Moves any number of empty squares horizontally or vertically.',
    steps: [
      'A rook moves straight along ranks (rows) and files (columns).',
      'It cannot jump over pieces blocking its line.',
      'It captures by replacing an enemy piece along an open rank or file.',
      'Rooks work best on open files and when connected on the back rank.'
    ],
    mistake: 'A rook never moves diagonally.',
    quiz: { q: 'Which movement belongs to a rook?', options: ['Diagonal only', 'Horizontal and vertical', 'L-shaped'], answer: 1, explain: 'A rook moves along ranks and files only.' }
  },
  {
    id: 'bishop-moves', chapter: 'Learn the six pieces', title: 'The Bishop', level: 'Beginner', minutes: '6 min', fen: 'k7/6p1/8/8/3B4/8/8/7K w - - 0 1',
    intro: 'Moves any number of empty squares diagonally on one square colour.',
    steps: [
      'A bishop moves diagonally in all four diagonal directions.',
      'It cannot jump over pieces in its path.',
      'Each bishop stays on its starting square colour for the entire game.',
      'Together, your light-square and dark-square bishops cover all 64 squares.'
    ],
    mistake: 'A bishop cannot move straight horizontally or vertically.',
    quiz: { q: 'What colour squares can one bishop use throughout a game?', options: ['Both colours', 'Only the colour it started on', 'Only the centre squares'], answer: 1, explain: 'Diagonal moves always stay on the same square colour.' }
  },
  {
    id: 'knight-moves', chapter: 'Learn the six pieces', title: 'The Knight', level: 'Beginner', minutes: '8 min', fen: 'k7/8/8/4p3/3N4/4P3/8/7K w - - 0 1',
    intro: 'Jumps in an L-shape and is the only piece that leaps over blockers.',
    steps: [
      'Move two squares in one direction and one square at a right angle (L-shape).',
      'The knight jumps directly over any pieces in between.',
      'It captures only the enemy piece on its final landing square.',
      'Central knights control up to 8 squares; corner knights control only 2.'
    ],
    mistake: 'A knight does not capture pieces it jumps over—only the piece on its destination square.',
    quiz: { q: 'What makes the knight different from every other chess piece?', options: ['It can jump over pieces', 'It can move any number of squares', 'It can move only forward'], answer: 0, explain: 'The knight is the only piece permitted to jump over other pieces.' }
  },
  {
    id: 'pawn-moves', chapter: 'Learn the six pieces', title: 'The Pawn', level: 'Beginner', minutes: '9 min', fen: 'k7/8/8/8/8/3p1p2/4P3/7K w - - 0 1',
    intro: 'Moves straight forward, captures one square diagonally forward.',
    steps: [
      'A pawn moves one square straight forward into an empty square.',
      'On its very first move, a pawn may advance two empty squares.',
      'A pawn captures one square diagonally forward—never straight ahead.',
      'Pawns never move backwards and can promote on the final rank.'
    ],
    mistake: 'A pawn cannot capture a piece directly in front of it.',
    quiz: { q: 'How does a pawn capture?', options: ['Straight forward', 'One square diagonally forward', 'In an L-shape'], answer: 1, explain: 'Pawns move straight ahead but capture diagonally forward.' }
  },
  {
    id: 'capture-and-check', chapter: 'Rules of the game', title: 'Captures, attacks and check', level: 'Beginner', minutes: '7 min', fen: 'k7/8/3p4/8/3Q4/8/8/7K w - - 0 1',
    intro: 'How pieces capture and the three ways to answer a check.',
    steps: [
      'Capture by moving onto an enemy piece’s square and removing it.',
      'Check is a direct attack on the enemy king.',
      'Answer check by: (1) moving the king, (2) capturing the attacker, or (3) blocking the line.',
      'A knight check cannot be blocked because knights jump.'
    ],
    mistake: 'You can never ignore check to play a move elsewhere.',
    quiz: { q: 'What must you do when your king is in check?', options: ['Ignore it if you are winning', 'Make a legal move that removes the check', 'Capture the enemy king'], answer: 1, explain: 'Every check must be answered immediately with a legal move.' }
  },
  {
    id: 'checkmate-stalemate', chapter: 'Rules of the game', title: 'Checkmate and stalemate', level: 'Beginner', minutes: '8 min',
    intro: 'Checkmate wins the game; stalemate ends the game in a draw.',
    steps: [
      'Checkmate: the king is in check and no legal move can remove the threat.',
      'Stalemate: the player to move has no legal moves, and their king is NOT in check.',
      'Checkmate is an immediate win for the attacking player.',
      'Stalemate is an immediate draw, even if one side is ahead by a queen.'
    ],
    mistake: 'No legal moves without check is stalemate (draw), not checkmate.',
    quiz: { q: 'A player has no legal move, and their king is not in check. What is the result?', options: ['Checkmate', 'Stalemate — draw', 'The player wins'], answer: 1, explain: 'Zero legal moves while not in check is stalemate (a draw).' }
  },
  {
    id: 'castling', chapter: 'Special moves', title: 'Castling', level: 'Beginner', minutes: '7 min', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
    intro: 'Safeguard your king and activate your rook in a single turn.',
    steps: [
      'The king moves two squares toward the rook; the rook jumps over to the adjacent square.',
      'Kingside castling is O-O; queenside castling is O-O-O.',
      'Neither the king nor the chosen rook may have moved earlier, and squares between must be empty.',
      'You cannot castle out of check, through an attacked square, or into check.'
    ],
    mistake: 'You cannot castle while in check or across a square attacked by an enemy piece.',
    quiz: { q: 'Can a king castle while it is in check?', options: ['Yes, if the rook is safe', 'No', 'Only on the queenside'], answer: 1, explain: 'Castling is illegal when in check, through check, or into check.' }
  },
  {
    id: 'en-passant', chapter: 'Special moves', title: 'En passant', level: 'Beginner', minutes: '6 min', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    intro: 'Special pawn capture right after an opponent’s two-square pawn advance.',
    steps: [
      'Your pawn must be on its 5th rank (rank 5 for White, rank 4 for Black).',
      'An adjacent enemy pawn advances two squares in one move, landing beside your pawn.',
      'On your very next move only, capture diagonally behind it (e.g., e5×d6) and remove the d5 pawn.',
      'If you play any other move first, the en passant right expires.'
    ],
    mistake: 'En passant must be played immediately on the next turn or the right is lost.',
    quiz: { q: 'When can you capture en passant?', options: ['At any later time', 'Only on the move immediately after the opponent’s two-square pawn advance', 'Only after castling'], answer: 1, explain: 'En passant is legal only on the immediate reply.' }
  },
  {
    id: 'promotion', chapter: 'Special moves', title: 'Pawn promotion', level: 'Beginner', minutes: '6 min', fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
    intro: 'A pawn reaching the last rank becomes a Queen, Rook, Bishop or Knight.',
    steps: [
      'White pawns promote on rank 8; Black pawns promote on rank 1.',
      'You must choose a Queen, Rook, Bishop, or Knight—you cannot stay a pawn or become a King.',
      'You can promote to a second Queen even if your original Queen is still on the board.',
      'Underpromoting to a Knight can occasionally deliver an immediate check or fork.'
    ],
    mistake: 'Promotion is mandatory upon reaching the final rank.',
    quiz: { q: 'Which piece may a pawn NOT become when promoted?', options: ['Queen', 'Knight', 'King'], answer: 2, explain: 'A pawn promotes to Queen, Rook, Bishop, or Knight—never a King.' }
  },
  {
    id: 'draws-and-results', chapter: 'Rules of the game', title: 'Draws and game results', level: 'Beginner', minutes: '8 min',
    intro: 'All official ways a chess game ends in a win or a draw.',
    steps: [
      'Wins occur by checkmate, opponent resignation, or timeout when opponent has mating material.',
      'Draws occur by stalemate, mutual agreement, or insufficient mating material.',
      'Threefold repetition and the 50-move rule allow a draw claim.',
      'Fivefold repetition and the 75-move rule are automatic draws.'
    ],
    mistake: 'Threefold repetition is a claim; fivefold repetition is an automatic draw.',
    quiz: { q: 'Which is automatically a draw under the FIDE Laws?', options: ['Threefold repetition', 'Fivefold repetition', 'A player offers a draw'], answer: 1, explain: 'Fivefold repetition is automatic; threefold repetition is normally claimed.' }
  },
  {
    id: 'notation', chapter: 'Playing a complete game', title: 'Chess notation', level: 'Beginner', minutes: '7 min',
    intro: 'Read and write moves using standard algebraic notation.',
    steps: [
      'Piece letters: K = King, Q = Queen, R = Rook, B = Bishop, N = Knight. Pawns use no letter.',
      'Write piece letter + destination square (e.g., Nf3).',
      'Use x for captures (exd5), + for check, # for checkmate, and O-O / O-O-O for castling.'
    ],
    mistake: 'N stands for Knight because K is reserved for the King.',
    quiz: { q: 'Which letter represents a knight in standard English algebraic notation?', options: ['K', 'N', 'H'], answer: 1, explain: 'N represents Knight; K represents King.' }
  },
  {
    id: 'game-stages', chapter: 'Playing a complete game', title: 'Opening, middlegame and endgame', level: 'Beginner', minutes: '6 min',
    intro: 'The three strategic phases of a chess game.',
    steps: [
      'Opening: develop knights and bishops, control the centre, and castle early.',
      'Middlegame: coordinate pieces, create plans, and look for tactical combinations.',
      'Endgame: activate your king and push passed pawns toward promotion.'
    ],
    mistake: 'Avoid moving the same piece repeatedly in the opening instead of developing new pieces.',
    quiz: { q: 'What is a key opening goal for a beginner?', options: ['Move the same queen repeatedly', 'Develop pieces and make the king safe', 'Try to avoid moving pawns'], answer: 1, explain: 'Develop pieces, fight for the centre, and castle your king to safety.' }
  },
  {
    id: 'basic-tactics', chapter: 'Playing a complete game', title: 'Checks, captures and threats', level: 'Beginner', minutes: '7 min',
    intro: 'A three-step safety and tactics checklist before every move.',
    steps: [
      'Scan forcing moves first: Checks, Captures, and Threats.',
      'Check if any of your own pieces are undefended (hanging).',
      'Ask what your opponent threatens before committing your move.'
    ],
    mistake: 'Always check your opponent’s forcing replies before capturing a piece.',
    quiz: { q: 'Which question is useful before every move?', options: ['Can I ignore my opponent?', 'What is my opponent threatening?', 'Can I move twice?'], answer: 1, explain: 'Checking opponent threats prevents blunders and keeps your pieces safe.' }
  }
];

// Chapters 7-10: Intermediate Tutorials (4-5 detailed teaching ideas per lesson)
const INTERMEDIATE_LESSONS = [
  // Chapter 7: Core Tactical Patterns
  {
    id: 'int-pins-skewers', chapter: 'Core tactical patterns', title: 'Pins and skewers', level: 'Intermediate', minutes: '8 min',
    intro: 'Exploit line-ups along files, ranks and diagonals.',
    steps: [
      'A pin happens when a long-range piece (Bishop, Rook, or Queen) attacks an enemy piece that cannot move without exposing a more valuable target behind it.',
      'An absolute pin shields the King—moving the pinned piece is strictly illegal under the rules of chess.',
      'A relative pin shields a Queen, Rook, or undefended piece—moving is legal, but usually loses heavy material.',
      'A skewer is a reverse pin: you attack the more valuable piece first (often with check), forcing it to step away so you capture the piece behind it.',
      'When you pin an enemy piece, pile up pressure with pawns or other pieces rather than capturing immediately.'
    ],
    mistake: 'Do not capture a pinned piece right away if you can attack it a second time with a pawn or minor piece.',
    quiz: { q: 'What is the main difference between a pin and a skewer?', options: ['In a skewer, the more valuable piece is attacked first', 'Skewers are only done by knights', 'Pins cannot happen on diagonals'], answer: 0, explain: 'A pin hits a lesser piece in front of a greater one; a skewer hits the greater piece first.' }
  },
  {
    id: 'int-forks-double-attacks', chapter: 'Core tactical patterns', title: 'Forks and double attacks', level: 'Intermediate', minutes: '8 min',
    intro: 'Create two simultaneous threats that cannot both be met.',
    steps: [
      'A fork is a tactic in which a single piece attacks two or more enemy targets at the exact same time.',
      'Knights are ideal forking pieces because they jump in an L-shape and can attack Queens, Rooks, and Bishops without being attacked back along the same line.',
      'Pawns create deadly low-cost forks against two minor pieces or rooks standing side by side on the same rank.',
      'A Queen double attack often combines a direct check to the enemy king with a simultaneous threat against an undefended piece across the board.',
      'Always scan for loose (undefended) enemy pieces—they are the primary building blocks of double attacks.'
    ],
    mistake: 'Before jumping in for a fork, always verify that the forking square itself is not guarded by an enemy pawn or piece.',
    quiz: { q: 'Why are knight forks particularly dangerous?', options: ['The knight can jump and attacked pieces cannot strike back along its path', 'Knights move twice per turn', 'Knights can pin pieces'], answer: 0, explain: 'Unless the opponent has a knight, forked queens/rooks/bishops cannot capture the knight.' }
  },
  {
    id: 'int-discovered-double-check', chapter: 'Core tactical patterns', title: 'Discovered attacks and double check', level: 'Intermediate', minutes: '8 min',
    intro: 'Unleash hidden battery power by moving a blocking piece with tempo.',
    steps: [
      'A discovered attack occurs when moving one piece out of the way opens a line for a Rook, Bishop, or Queen behind it.',
      'Because the moving piece can create its own threat while the rear piece unleashes a second threat, the opponent faces two problems in one move.',
      'A discovered check happens when the uncovered line attacks the enemy king, giving the moving piece a "free" move to capture material.',
      'In a double check, both the moving piece and the uncovered piece attack the king simultaneously.',
      'Double check is the most forcing tactic in chess: the opponent cannot capture either attacker or block—only a king move is legal.'
    ],
    mistake: 'Never try to block or capture against a double check—only moving the king can answer two simultaneous checks.',
    quiz: { q: 'How can a player respond to a double check?', options: ['Move the king', 'Block both checks with one pawn', 'Capture one checking piece'], answer: 0, explain: 'Because two pieces give check simultaneously, only moving the king resolves both.' }
  },
  // Chapter 8: Tactical Combinations
  {
    id: 'int-deflection-decoy', chapter: 'Tactical combinations', title: 'Deflection and decoy', level: 'Intermediate', minutes: '8 min',
    intro: 'Force a key defender away or lure a piece onto a fatal square.',
    steps: [
      'Deflection forces an opponent’s key defender to leave its post, abandoning the piece or square it was protecting.',
      'To execute a deflection, offer a sacrifice or forcing threat that the defending piece cannot afford to ignore.',
      'A decoy is the mirror image: instead of chasing a piece away, you lure the enemy King or Queen onto a specific vulnerable square.',
      'Once lured onto that square, the target falls into a waiting knight fork, pin, or back-rank checkmate.',
      'Both deflection and decoy rely on forcing moves—checks and capture threats—so the opponent has no time to defend.'
    ],
    mistake: 'Always check whether your opponent can decline your deflection sacrifice by playing an in-between check (Zwischenzug).',
    quiz: { q: 'What does a deflection tactic achieve?', options: ['Draws a defender away from protecting a key square or piece', 'Trades all pawns', 'Forces stalemate'], answer: 0, explain: 'Deflection removes a defender from its post so your main threat succeeds.' }
  },
  {
    id: 'int-removing-defender', chapter: 'Tactical combinations', title: 'Removing the defender', level: 'Intermediate', minutes: '7 min',
    intro: 'Eliminate the piece holding your opponent’s position together.',
    steps: [
      'Many pieces appear safely defended, but rely on a single guardian to keep them protected.',
      'Step 1: Identify which enemy piece is guarding the target you want to win.',
      'Step 2: Capture, trade off, or drive away that guardian first.',
      'Step 3: Once the guardian is removed, capture the newly undefended piece on the following move.',
      'Check if the guardian is also defending a checkmate square—removing it can end the game immediately.'
    ],
    mistake: 'Count total attackers versus defenders carefully before starting a capture sequence.',
    quiz: { q: 'What is the first step in removing the defender?', options: ['Identify which enemy piece guards your target and eliminate or chase it', 'Move your king to the centre', 'Offer a draw'], answer: 0, explain: 'Neutralizing the guard leaves the primary target defenseless.' }
  },
  {
    id: 'int-overloading-interference', chapter: 'Tactical combinations', title: 'Overloading and interference', level: 'Intermediate', minutes: '8 min',
    intro: 'Exploit pieces given too many jobs or cut communication lines.',
    steps: [
      'A piece is overloaded when it is forced to defend two separate threats at the exact same time.',
      'When you attack both of those targets simultaneously, the overloaded piece can save only one, leaving the other to fall.',
      'Back-rank weaknesses frequently occur when a single Rook or Queen must guard both the back rank and an advanced piece.',
      'Interference severs the connection between two defending enemy pieces by placing one of your own pieces directly between them.',
      'Even if the interfering piece can be captured, doing so blocks one defensive line long enough for your main attack to land.'
    ],
    mistake: 'Verify that the overloaded defender has no counter-check that solves both threats at once.',
    quiz: { q: 'When is a chess piece overloaded?', options: ['When it must defend two critical threats simultaneously and cannot answer both', 'When it reaches the 8th rank', 'When it is in the corner'], answer: 0, explain: 'Attacking both responsibilities forces one defensive duty to collapse.' }
  },
  // Chapter 9: Positional & Pawn Play
  {
    id: 'int-outposts-strong-squares', chapter: 'Positional and pawn play', title: 'Outposts and strong squares', level: 'Intermediate', minutes: '7 min',
    intro: 'Anchor knights and bishops on squares enemy pawns cannot attack.',
    steps: [
      'An outpost is a square—typically on the 4th, 5th, or 6th rank—that can no longer be attacked by any enemy pawn.',
      'Because pawns are the most effective defenders for chasing away pieces, a piece on an outpost cannot be easily dislodged.',
      'Support your outpost piece with a pawn of your own; if the opponent trades for it, your recapturing pawn becomes a strong passer.',
      'Knights are especially powerful on central outposts (like e5 or d5), where they attack 8 squares deep inside enemy territory.',
      'Look for holes in your opponent’s pawn structure created when they push flank pawns prematurely.'
    ],
    mistake: 'Do not allow your opponent to trade off your strong outpost knight without gaining a structural or positional benefit in return.',
    quiz: { q: 'What defines a classic outpost square?', options: ['A square that cannot be attacked by enemy pawns', 'Any corner square', 'Your own back rank'], answer: 0, explain: 'Without enemy pawns able to chase it away, an outpost piece exerts lasting control.' }
  },
  {
    id: 'int-open-files-seventh-rank', chapter: 'Positional and pawn play', title: 'Open files and the seventh rank', level: 'Intermediate', minutes: '7 min',
    intro: 'Activate rooks by seizing open columns and invading the 7th rank.',
    steps: [
      'Rooks need open lines to exert power: place them on open files (no pawns) or semi-open files (only enemy pawns).',
      'Doubling two rooks on the same open file creates a battery that controls every entry square along that column.',
      'Use the open file as a highway to invade the opponent’s 7th rank (or 2nd rank for Black).',
      'A rook on the 7th rank attacks unmoved enemy pawns sideways and traps the opposing king on the back rank.',
      'Two connected rooks on the 7th rank ("pigs on the seventh") often force perpetual check or decisive material gain.'
    ],
    mistake: 'Before sending both rooks up an open file, make sure your own king has a back-rank escape square (luft).',
    quiz: { q: 'Why is placing a rook on the 7th rank so effective?', options: ['It attacks base pawns and restricts the enemy king to the back rank', 'It promotes the rook', 'It allows castling'], answer: 0, explain: 'The 7th rank targets sideways pawns and hems in the opposing king.' }
  },
  {
    id: 'int-pawn-structure', chapter: 'Positional and pawn play', title: 'Isolated, doubled and passed pawns', level: 'Intermediate', minutes: '8 min',
    intro: 'Understand pawn strengths and structural weaknesses.',
    steps: [
      'A passed pawn has no enemy pawns ahead on its own file or adjacent files to stop it from reaching promotion.',
      'Passed pawns become stronger as pieces are traded off and must be blockaded early by the defender.',
      'An isolated pawn has no friendly pawns on neighbouring files to protect it, so pieces must defend it.',
      'In the middlegame, an isolated central pawn can provide open files and outposts; in the endgame, it often becomes a target.',
      'Doubled pawns sit on the same file; they cannot defend each other, though they can control extra central squares.'
    ],
    mistake: 'Blockade an opponent’s isolated or passed pawn with a knight directly in front of it so it cannot advance.',
    quiz: { q: 'Which pawn structure is a major endgame asset?', options: ['A well-supported passed pawn', 'Tripled isolated pawns', 'Unmoved rook pawns'], answer: 0, explain: 'Passed pawns tie down enemy pieces to prevent promotion.' }
  },
  // Chapter 10: Essential Endgames
  {
    id: 'int-king-pawn-opposition', chapter: 'Essential endgames', title: 'King and pawn opposition', level: 'Intermediate', minutes: '8 min',
    intro: 'Master key squares and direct opposition to promote pawns.',
    steps: [
      'In king-and-pawn endgames, your King must lead the way in front of the pawn to clear safe squares.',
      'Direct opposition occurs when both kings face each other on the same file or rank with exactly one square between them.',
      'The player who does NOT have to move holds the opposition, forcing the rival king to step aside.',
      'Once the defending king yields ground, your king steps forward diagonally (outflanking) to seize the promotion path.',
      'If your pawn reaches the 6th rank with your king in front of it, the pawn promotes regardless of whose turn it is.'
    ],
    mistake: 'Never push your pawn ahead of your king too early—a pawn standing alongside or ahead of its king often allows a draw.',
    quiz: { q: 'In a king-and-pawn endgame, which piece should lead the advance?', options: ['The king ahead of the pawn', 'The pawn far ahead of the king', 'Keep the king on rank 1'], answer: 0, explain: 'Your king must clear the path and secure key squares in front of the pawn.' }
  },
  {
    id: 'int-rook-endgames', chapter: 'Essential endgames', title: 'Lucena and Philidor rook endgames', level: 'Intermediate', minutes: '9 min',
    intro: 'The two most important rook endgame techniques in chess.',
    steps: [
      'Rook endgames are the most common endgames in practical chess, and two positions form their foundation.',
      'Lucena Position (winning): when your pawn is on the 7th rank and your king is in front of it, advance your rook to the 4th rank to build a "bridge" that blocks vertical checks.',
      'Philidor Position (drawing): when defending a pawn down, keep your rook passive on the 3rd rank to prevent the enemy king from crossing.',
      'As soon as the attacker pushes their pawn to the 6th rank, move your rook behind the pawn and give endless checks from behind.',
      'General rule: place your rook behind passed pawns—both to support your own pawn and to restrain your opponent’s.'
    ],
    mistake: 'In the Philidor defence, never retreat your rook to the back rank before the opponent’s pawn reaches the 6th rank.',
    quiz: { q: 'Where should a rook ideally stand relative to a passed pawn?', options: ['Behind the passed pawn', 'Directly in front of your own pawn', 'On the corner square'], answer: 0, explain: 'Rooks belong behind passed pawns—both your own and your opponent’s.' }
  },
  {
    id: 'int-bishop-vs-knight', chapter: 'Essential endgames', title: 'Bishop vs Knight endgames', level: 'Intermediate', minutes: '7 min',
    intro: 'Choose the right minor piece for open versus closed endgames.',
    steps: [
      'Bishops and knights are both worth about 3 pawns, but their endgame strength depends on pawn structure.',
      'Bishops dominate open positions with passed pawns on both sides of the board because they cross all 8 ranks in one move.',
      'Knights excel in closed positions where pawns are locked and all play happens on one side of the board.',
      'When playing with a bishop, place your pawns on the opposite square colour so they do not block your bishop’s diagonals.',
      'When fighting against a bishop, fix your opponent’s pawns onto the same square colour as their bishop ("bad bishop").'
    ],
    mistake: 'Avoid placing your own pawns on the same colour squares as your remaining bishop.',
    quiz: { q: 'When does a bishop usually outperform a knight in the endgame?', options: ['When the position is open with pawns on both flanks', 'When the centre is completely locked with pawns on one side', 'When there are no pawns'], answer: 0, explain: 'Long-range bishops can operate on both flanks simultaneously.' }
  }
];

const LESSONS = [
  ...BEGINNER_LESSONS,
  ...DICTIONARY_SECTIONS,
  ...INTERMEDIATE_LESSONS
];

function readProgress() {
  try {
    if (typeof window === 'undefined') return [];
    const value = JSON.parse(window.localStorage.getItem(PROGRESS_KEY) || '[]');
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}

function saveProgress(ids) {
  try { window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(ids)); } catch {}
}

function MiniTermBoard({ entry }) {
  const [played, setPlayed] = useState(false);

  let fenToShow = entry.fen || START_FEN;
  let lastMove = null;

  if (entry.move && played) {
    try {
      const probe = safeCreateChess(entry.fen || START_FEN);
      const res = probe.move({
        from: entry.move.from,
        to: entry.move.to,
        ...(entry.move.promotion ? { promotion: entry.move.promotion } : {})
      });
      if (res) {
        fenToShow = probe.fen();
        lastMove = { from: res.from, to: res.to };
      }
    } catch {}
  }

  const game = safeCreateChess(fenToShow);
  const board = game.board();
  const highlights = entry.highlights || [];

  return (
    <div className="academy-dict-board-box">
      <div className="academy-board-wrap">
        <div className="academy-board" role="img" aria-label={`Board diagram for ${entry.term}`}>
          {board.map((row, r) => row.map((piece, c) => {
            const square = `${FILES[c]}${8 - r}`;
            const isLight = (r + c) % 2 === 0;
            const isHighlighted = highlights.includes(square);
            const isLast = lastMove?.from === square || lastMove?.to === square;
            return (
              <div
                key={square}
                className={`academy-square ${isLight ? 'light' : 'dark'} ${isHighlighted ? 'selected' : ''} ${isLast ? 'last' : ''}`}
              >
                {piece && (
                  <span className={`academy-piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`}>
                    {GLYPHS[`${piece.color}${piece.type.toUpperCase()}`]}
                  </span>
                )}
                {c === 0 && <small className="academy-rank-label">{8 - r}</small>}
                {r === 7 && <small className="academy-file-label">{FILES[c]}</small>}
              </div>
            );
          }))}
        </div>
      </div>
      {entry.move && (
        <div className="academy-dict-demo-bar">
          <button
            type="button"
            className="academy-primary-button"
            onClick={() => setPlayed(v => !v)}
          >
            {played ? 'Reset position' : `Show ${entry.term} move`} <ArrowRight size={13}/>
          </button>
        </div>
      )}
    </div>
  );
}

function PracticeBoard({ fen, lessonTitle, demo, initialMode = null, compact = false }) {
  const startFen = demo?.fen || fen || START_FEN;
  const demoMoves = demo?.moves || [];
  const [game, setGame] = useState(() => safeCreateChess(startFen));
  const [selected, setSelected] = useState('');
  const [lastMove, setLastMove] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);
  const [mode, setMode] = useState(() => initialMode || (demoMoves.length ? 'guided' : 'practice'));
  const [demoStep, setDemoStep] = useState(0);
  const [history, setHistory] = useState([startFen]);
  const [message, setMessage] = useState(demo?.note || (demoMoves.length ? 'Tap Next move to see the example.' : 'Tap a piece to see legal moves.'));
  const board = game.board();
  const targets = selected ? game.moves({ square: selected, verbose: true }).map(move => move.to) : [];
  const legalCount = game.moves().length;
  const isFinished = game.isCheckmate() || game.isStalemate() || (game.isDraw() && !game.isInsufficientMaterial());

  function resetBoard(nextMode = 'guided') {
    setGame(safeCreateChess(startFen));
    setSelected('');
    setLastMove(null);
    setPendingPromotion(null);
    setDemoStep(0);
    setHistory([startFen]);
    setMode(nextMode);
    setMessage(demo?.note || (nextMode === 'guided' && demoMoves.length ? 'Tap Next move to see the example.' : 'Tap a piece and move to a highlighted square.'));
  }

  function replayToStep(step) {
    const next = safeCreateChess(startFen);
    let applied = 0;
    let previousMove = null;
    for (let index = 0; index < step; index += 1) {
      const spec = demoMoves[index];
      try {
        const result = next.move({ from: spec.from, to: spec.to, ...(spec.promotion ? { promotion: spec.promotion } : {}) });
        if (!result) break;
        applied += 1;
        previousMove = { from: result.from, to: result.to };
      } catch {
        break;
      }
    }
    setGame(next);
    setSelected('');
    setLastMove(previousMove);
    setPendingPromotion(null);
    setDemoStep(applied);
    setHistory([startFen]);
    setMode('guided');
    const note = applied > 0 ? demoMoves[applied - 1]?.note : demo?.note;
    setMessage(note || (applied === demoMoves.length ? 'Demo complete. Switch to Practise to try it yourself.' : 'Tap Next move to continue.'));
  }

  function nextDemoMove() {
    if (demoStep >= demoMoves.length) {
      setMessage('Demo complete. Switch to Practise to try it yourself.');
      return;
    }
    const spec = demoMoves[demoStep];
    const next = safeCreateChess(game.fen());
    try {
      const result = next.move({ from: spec.from, to: spec.to, ...(spec.promotion ? { promotion: spec.promotion } : {}) });
      if (!result) throw new Error('Move is not legal in this position.');
      setGame(next);
      setLastMove({ from: result.from, to: result.to });
      setDemoStep(value => value + 1);
      setSelected('');
      setMessage(spec.note || `Move: ${result.san}.`);
    } catch {
      setMessage('Could not play step. Tap Replay.');
    }
  }

  function makeMove(from, to, promotion) {
    const next = safeCreateChess(game.fen());
    try {
      const result = next.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!result) return;
      setHistory(items => [...items, game.fen()]);
      setGame(next);
      setLastMove({ from, to });
      setSelected('');
      setPendingPromotion(null);
      const captured = result.captured ? ` Captured ${PIECE_NAMES[result.captured]}.` : '';
      const suffix = next.isCheckmate() ? ' Checkmate!' : next.isCheck() ? ' Check!' : next.isStalemate() ? ' Stalemate (Draw).' : '';
      setMessage(`Played ${result.san}.${captured}${suffix}`);
    } catch {
      setMessage('Illegal move. Choose a highlighted square.');
    }
  }

  function clickSquare(square) {
    if (mode !== 'practice' || pendingPromotion || isFinished) return;
    const piece = game.get(square);
    if (!selected) {
      if (piece && piece.color === game.turn()) {
        setSelected(square);
        setMessage(`${PIECE_NAMES[piece.type]} selected. Choose a highlighted square.`);
      }
      return;
    }
    const candidateMoves = game.moves({ square: selected, verbose: true }).filter(move => move.to === square);
    if (!candidateMoves.length) {
      if (piece && piece.color === game.turn()) {
        setSelected(square);
        setMessage(`${PIECE_NAMES[piece.type]} selected. Choose a highlighted square.`);
      } else {
        setSelected('');
        setMessage('Not a legal destination. Select a piece.');
      }
      return;
    }
    if (candidateMoves.some(move => move.promotion)) {
      setPendingPromotion({ from: selected, to: square });
      return;
    }
    makeMove(selected, square, undefined);
  }

  function undoPracticeMove() {
    if (history.length < 2) return;
    const previousFen = history[history.length - 1];
    const prior = safeCreateChess(previousFen);
    setGame(prior);
    setHistory(items => items.slice(0, -1));
    setSelected('');
    setPendingPromotion(null);
    setLastMove(null);
    setMessage('Move undone.');
  }

  return <div className={`academy-practice academy-interactive-board ${compact ? 'academy-practice-compact' : ''}`}>
    <div className="academy-board-stage">
      <div className="academy-board-wrap">
        <div className="academy-board" role="group" aria-label={`Chessboard for ${lessonTitle}`}>
          {board.map((row, r) => row.map((piece, c) => {
            const square = `${FILES[c]}${8 - r}`;
            const isLight = (r + c) % 2 === 0;
            const isTarget = targets.includes(square);
            const isSelected = selected === square;
            const isLast = lastMove?.from === square || lastMove?.to === square;
            return <button
              key={square}
              type="button"
              className={`academy-square ${isLight ? 'light' : 'dark'} ${isSelected ? 'selected' : ''} ${isLast ? 'last' : ''} ${isTarget ? 'target' : ''}`}
              onClick={() => clickSquare(square)}
              disabled={mode !== 'practice' || isFinished}
              aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[piece.type]}` : ''}${isTarget ? ', legal destination' : ''}`}
            >
              {piece && <span className={`academy-piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`}>{GLYPHS[`${piece.color}${piece.type.toUpperCase()}`]}</span>}
              {isTarget && <span className={`academy-target ${piece ? 'capture' : ''}`}/>} 
              {c === 0 && <small className="academy-rank-label">{8 - r}</small>}
              {r === 7 && <small className="academy-file-label">{FILES[c]}</small>}
            </button>;
          }))}
        </div>
      </div>
      <div className="academy-board-caption">
        <div className="academy-board-turn"><span className={`academy-turn-dot ${game.turn() === 'w' ? 'white' : 'black'}`}/>{isFinished ? (game.isCheckmate() ? 'Checkmate' : 'Draw') : `${game.turn() === 'w' ? 'White' : 'Black'} to move`}</div>
        {mode === 'guided' && demoMoves.length > 0 && <div className="academy-demo-counter">STEP {demoStep}/{demoMoves.length}</div>}
        {mode === 'practice' && <div className="academy-demo-counter">{legalCount} legal moves</div>}
      </div>
    </div>
    {pendingPromotion && <div className="academy-promotion"><span>Promote to:</span>{['q', 'r', 'b', 'n'].map(type => <button key={type} onClick={() => makeMove(pendingPromotion.from, pendingPromotion.to, type)}>{PIECE_NAMES[type]}</button>)}</div>}
    <div className="academy-board-message" aria-live="polite"><Lightbulb size={15}/><span>{message}</span></div>
    {mode === 'guided' ? <div className="academy-demo-controls">
      <button type="button" className="academy-quiet-button" onClick={() => replayToStep(Math.max(0, demoStep - 1))} disabled={demoStep === 0}>Previous</button>
      <button type="button" className="academy-primary-button" onClick={nextDemoMove} disabled={demoStep >= demoMoves.length || isFinished}>Next move <ArrowRight size={13}/></button>
      <button type="button" className="academy-quiet-button" onClick={() => replayToStep(0)}>Replay</button>
    </div> : <div className="academy-demo-controls">
      <button type="button" className="academy-quiet-button" onClick={undoPracticeMove} disabled={history.length < 2}>Undo</button>
      <button type="button" className="academy-primary-button" onClick={() => resetBoard('practice')}>Reset board</button>
    </div>}
  </div>;
}

function MaterialTool() {
  const [captured, setCaptured] = useState('r');
  const [lost, setLost] = useState('n');
  const gained = PIECE_VALUE[captured];
  const lostValue = PIECE_VALUE[lost];
  const net = (gained ?? 0) - (lostValue ?? 0);
  const options = ['p', 'n', 'b', 'r', 'q'];
  return <div className="academy-tool-card">
    <div className="academy-eyebrow">MATERIAL CALCULATOR</div>
    <h3>Compare captured vs lost material</h3>
    <div className="academy-select-grid">
      <label>Captured piece<select value={captured} onChange={event => setCaptured(event.target.value)}>{options.map(type => <option key={type} value={type}>{PIECE_NAMES[type]} (+{PIECE_VALUE[type]})</option>)}</select></label>
      <label>Lost piece<select value={lost} onChange={event => setLost(event.target.value)}>{options.map(type => <option key={type} value={type}>{PIECE_NAMES[type]} (−{PIECE_VALUE[type]})</option>)}</select></label>
    </div>
    <div className="academy-calculation"><div><small>GAINED</small><b>+{gained}</b></div><div><small>LOST</small><b>−{lostValue}</b></div><div><small>NET</small><b className={net >= 0 ? 'positive' : 'negative'}>{net > 0 ? '+' : ''}{net}</b></div></div>
  </div>;
}

function DictionarySectionPage({ section, progress, onBack, onComplete, onNext, onSelectLesson }) {
  const [termIdx, setTermIdx] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerChapter, setPickerChapter] = useState(section.chapter);
  const done = progress.includes(section.id);
  const chapters = [...new Set(LESSONS.map(item => item.chapter))];
  const lessonIndex = LESSONS.findIndex(item => item.id === section.id);
  const nextItem = LESSONS[lessonIndex + 1] || null;
  const activeTerm = section.terms[termIdx] || section.terms[0];

  function chooseLesson(id) {
    setPickerOpen(false);
    if (id !== section.id) onSelectLesson(id);
  }

  return <div className="academy-fixed-lesson academy-dict-lesson">
    <header className="academy-fixed-header">
      <button type="button" className="academy-fixed-back" onClick={onBack} aria-label="Back to Chess Academy"><ArrowLeft size={18}/></button>
      <div className="academy-fixed-heading">
        <div className="academy-fixed-eyebrow">CHAPTER 06 <span>·</span> CHESS DICTIONARY</div>
        <h1>{section.title}</h1>
      </div>
      <button type="button" className="academy-fixed-picker-trigger" onClick={() => { setPickerChapter(section.chapter); setPickerOpen(true); }}>
        <span>{termIdx + 1}/{section.terms.length}</span><ChevronDown size={14}/>
      </button>
    </header>

    <nav className="academy-dict-subtabs" aria-label="Chess Dictionary subcategories">
      {DICTIONARY_SECTIONS.map(item => (
        <button
          key={item.id}
          type="button"
          className={item.id === section.id ? 'active' : ''}
          onClick={() => onSelectLesson(item.id)}
        >
          {item.code === '6.1' && <BookOpen size={13}/>}
          {item.code === '6.2' && <Swords size={13}/>}
          {item.code === '6.3' && <Shield size={13}/>}
          <span>{item.title}</span>
        </button>
      ))}
    </nav>

    <main className="academy-dict-stage">
      <div className="academy-dict-term-bar">
        <span className="academy-dict-index">{section.code}.{termIdx + 1}</span>
        <h2>{activeTerm.term}</h2>
        <select
          aria-label="Select term"
          value={termIdx}
          onChange={e => setTermIdx(Number(e.target.value))}
          className="academy-dict-term-select"
        >
          {section.terms.map((t, i) => (
            <option key={t.term} value={i}>{section.code}.{i + 1} {t.term}</option>
          ))}
        </select>
      </div>

      <MiniTermBoard key={`${section.id}-${activeTerm.term}`} entry={activeTerm} />

      <div className="academy-dict-definition-box">
        <p>{activeTerm.definition}</p>
      </div>

      <div className="academy-dict-term-nav">
        <button
          type="button"
          className="academy-quiet-button"
          disabled={termIdx === 0}
          onClick={() => setTermIdx(i => Math.max(0, i - 1))}
        >
          <ArrowLeft size={14}/> Previous term
        </button>
        <span>{termIdx + 1} of {section.terms.length}</span>
        <button
          type="button"
          className="academy-quiet-button"
          disabled={termIdx >= section.terms.length - 1}
          onClick={() => setTermIdx(i => Math.min(section.terms.length - 1, i + 1))}
        >
          Next term <ArrowRight size={14}/>
        </button>
      </div>
    </main>

    <footer className="academy-fixed-footer">
      <button type="button" className="academy-fixed-secondary" onClick={onBack}>All chapters</button>
      {!done ? (
        <button type="button" className="academy-fixed-primary" onClick={() => onComplete(section.id)}>
          <CheckCircle2 size={15}/> Complete {section.code}
        </button>
      ) : (
        <button type="button" className="academy-fixed-primary" onClick={onNext}>
          {nextItem ? <>Next: {nextItem.title} <ArrowRight size={15}/></> : <>Finish Course <CheckCircle2 size={15}/></>}
        </button>
      )}
    </footer>

    {pickerOpen && <div className="academy-picker-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPickerOpen(false); }}>
      <section className="academy-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="academy-picker-title">
        <header className="academy-picker-dialog-head"><div><span>CHESS KNOCKZ ACADEMY</span><h2 id="academy-picker-title">Choose a lesson</h2></div><button type="button" aria-label="Close lesson selector" onClick={() => setPickerOpen(false)}>×</button></header>
        <div className="academy-picker-chapters">{chapters.map((chapter, index) => {
          const items = LESSONS.filter(item => item.chapter === chapter);
          const count = items.filter(item => progress.includes(item.id)).length;
          return <button type="button" key={chapter} className={pickerChapter === chapter ? 'active' : ''} onClick={() => setPickerChapter(chapter)}><span>{String(index + 1).padStart(2, '0')}</span><b>{chapter}</b><small>{count}/{items.length}</small></button>;
        })}</div>
        <div className="academy-picker-lessons">{LESSONS.filter(item => item.chapter === pickerChapter).map(item => {
          const isCurrent = item.id === section.id;
          const isDone = progress.includes(item.id);
          return <button type="button" key={item.id} className={`${isCurrent ? 'current' : ''} ${isDone ? 'completed' : ''}`} onClick={() => chooseLesson(item.id)}>
            <span className="academy-picker-lesson-state">{isDone ? <CheckCircle2 size={17}/> : <span>{String(LESSONS.findIndex(entry => entry.id === item.id) + 1).padStart(2, '0')}</span>}</span>
            <b>{item.title}</b><small>{isCurrent ? 'Current' : isDone ? 'Completed' : item.minutes}</small><ChevronRight size={15}/>
          </button>;
        })}</div>
      </section>
    </div>}
  </div>;
}

function LessonPage({ lesson, progress, onBack, onComplete, onNext, onSelectLesson }) {
  const [stage, setStage] = useState('learn');
  const [ideaIndex, setIdeaIndex] = useState(0);
  const [answer, setAnswer] = useState(null);
  const [checked, setChecked] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerChapter, setPickerChapter] = useState(lesson.chapter);
  const [materialToolOpen, setMaterialToolOpen] = useState(false);
  const done = progress.includes(lesson.id);
  const correct = checked && answer === lesson.quiz.answer;
  const boardDemo = getBoardDemo(lesson);
  const chapters = [...new Set(LESSONS.map(item => item.chapter))];
  const completion = Math.round((progress.length / LESSONS.length) * 100);
  const ideaCount = lesson.steps.length;

  function chooseLesson(id) {
    setPickerOpen(false);
    if (id !== lesson.id) onSelectLesson(id);
  }
  function changeStage(next) {
    setStage(next);
    setAnswer(null);
    setChecked(false);
  }
  function finishCheck() {
    setChecked(true);
    if (answer === lesson.quiz.answer) onComplete(lesson.id);
  }

  return <div className="academy-fixed-lesson">
    <header className="academy-fixed-header">
      <button type="button" className="academy-fixed-back" onClick={onBack} aria-label="Back to lessons"><ArrowLeft size={18}/></button>
      <div className="academy-fixed-heading">
        <div className="academy-fixed-eyebrow">{lesson.chapter} <span>·</span> {lesson.level.toUpperCase()}</div>
        <h1>{lesson.title}</h1>
      </div>
      <span className="academy-fixed-duration"><Clock3 size={12}/>{lesson.minutes}</span>
    </header>

    <section className="academy-fixed-coursebar" aria-label="Course progress and lesson selector">
      <div className="academy-fixed-coursebar-top">
        <button type="button" className={`academy-fixed-picker-trigger ${pickerOpen ? 'is-open' : ''}`} onClick={() => { setPickerChapter(lesson.chapter); setPickerOpen(true); }} aria-haspopup="dialog" aria-expanded={pickerOpen}>
          <BookOpen size={14}/><span>Jump to lesson</span><ChevronDown size={14}/>
        </button>
        <div className="academy-fixed-count"><b>{progress.length}/{LESSONS.length}</b><span>done</span></div>
      </div>
      <div className="academy-fixed-progress"><span style={{ width: `${completion}%` }}/></div>
    </section>

    <nav className="academy-fixed-stepper" aria-label="Lesson stages">
      {[
        { id: 'learn', number: '1', label: 'Learn' },
        { id: 'practice', number: '2', label: 'Practise' },
        { id: 'check', number: '3', label: 'Check' }
      ].map((item, index) => <button type="button" key={item.id} className={`academy-fixed-step ${stage === item.id ? 'active' : ''} ${['learn','practice','check'].indexOf(stage) > index ? 'visited' : ''}`} aria-current={stage === item.id ? 'step' : undefined} onClick={() => changeStage(item.id)}>
        <span className="academy-fixed-step-number">{item.number}</span><span>{item.label}</span>
      </button>)}
    </nav>

    <main className={`academy-fixed-stage academy-fixed-stage-${stage}`}>
      {stage === 'learn' && <>
        <div className="academy-fixed-concept">
          <div className="academy-fixed-concept-top">
            <span>KEY IDEA {ideaIndex + 1}/{ideaCount}</span>
            <div className="academy-fixed-idea-dots">{lesson.steps.map((_, i) => <button key={i} type="button" aria-label={`Show idea ${i + 1}`} className={i === ideaIndex ? 'active' : ''} onClick={() => setIdeaIndex(i)}/>)}</div>
          </div>
          <p>{lesson.steps[ideaIndex]}</p>
          <div className="academy-fixed-idea-actions">
            <button type="button" onClick={() => setIdeaIndex(i => Math.max(0, i - 1))} disabled={ideaIndex === 0}>Previous idea</button>
            <span>{ideaIndex + 1} of {ideaCount}</span>
            <button type="button" onClick={() => setIdeaIndex(i => Math.min(ideaCount - 1, i + 1))} disabled={ideaIndex === ideaCount - 1}>Next idea <ChevronRight size={13}/></button>
          </div>
        </div>
        <PracticeBoard key={`${lesson.id}-learn`} fen={boardDemo.fen} demo={boardDemo} lessonTitle={lesson.title} initialMode="guided" compact/>
      </>}

      {stage === 'practice' && <>
        {lesson.tool === 'material' && <div className="academy-fixed-tool-switch"><button type="button" className={!materialToolOpen ? 'active' : ''} onClick={() => setMaterialToolOpen(false)}>Board practice</button><button type="button" className={materialToolOpen ? 'active' : ''} onClick={() => setMaterialToolOpen(true)}>Material calculator</button></div>}
        {materialToolOpen && lesson.tool === 'material' ? <div className="academy-fixed-material-tool"><MaterialTool/></div> : (
          <PracticeBoard key={`${lesson.id}-practice`} fen={boardDemo.fen} demo={boardDemo} lessonTitle={lesson.title} initialMode="practice" compact/>
        )}
      </>}

      {stage === 'check' && <div className="academy-fixed-check-wrap">
        <section className="academy-fixed-quiz">
          <div className="academy-fixed-quiz-heading"><span>QUICK KNOWLEDGE CHECK</span><b>1 question</b></div>
          <h2>{lesson.quiz.q}</h2>
          <div className="academy-fixed-quiz-options">{lesson.quiz.options.map((option, index) => <button type="button" key={option} className={`${answer === index ? 'selected' : ''} ${checked && index === lesson.quiz.answer ? 'correct' : checked && answer === index ? 'incorrect' : ''}`} onClick={() => { setAnswer(index); setChecked(false); }} disabled={checked && correct}>
            <span>{String.fromCharCode(65 + index)}</span><b>{option}</b>{checked && index === lesson.quiz.answer && <CheckCircle2 size={17}/>}
          </button>)}</div>
          {!checked ? <button type="button" className="academy-fixed-primary" disabled={answer === null} onClick={finishCheck}>Check answer <ArrowRight size={15}/></button> : <div className={`academy-fixed-feedback ${correct ? 'success' : 'error'}`}><b>{correct ? 'Correct — nicely done!' : 'Not quite. Let’s review.'}</b><p>{lesson.quiz.explain}</p>{!correct && <button type="button" onClick={() => { setAnswer(null); setChecked(false); }}>Try again</button>}</div>}
          {done && <div className="academy-fixed-done"><CheckCircle2 size={15}/> Lesson completed</div>}
        </section>
        <section className="academy-fixed-recap"><b>Remember</b><p>{lesson.mistake}</p><button type="button" onClick={() => changeStage('learn')}><BookOpen size={14}/> Review the board lesson</button></section>
      </div>}
    </main>

    <footer className="academy-fixed-footer">
      {stage === 'learn' && <><button type="button" className="academy-fixed-secondary" onClick={onBack}>All lessons</button><button type="button" className="academy-fixed-primary" onClick={() => changeStage('practice')}>Practise this lesson <ArrowRight size={15}/></button></>}
      {stage === 'practice' && <><button type="button" className="academy-fixed-secondary" onClick={() => changeStage('learn')}>Back to learn</button><button type="button" className="academy-fixed-primary" onClick={() => changeStage('check')}>Take quick check <ArrowRight size={15}/></button></>}
      {stage === 'check' && <><button type="button" className="academy-fixed-secondary" onClick={() => changeStage('practice')}>Back to practise</button><button type="button" className="academy-fixed-primary" onClick={onNext} disabled={!done}>Next lesson <ArrowRight size={15}/></button></>}
    </footer>

    {pickerOpen && <div className="academy-picker-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPickerOpen(false); }}>
      <section className="academy-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="academy-picker-title">
        <header className="academy-picker-dialog-head"><div><span>CHESS KNOCKZ ACADEMY</span><h2 id="academy-picker-title">Choose a lesson</h2></div><button type="button" aria-label="Close lesson selector" onClick={() => setPickerOpen(false)}>×</button></header>
        <div className="academy-picker-chapters">{chapters.map((chapter, index) => {
          const items = LESSONS.filter(item => item.chapter === chapter);
          const count = items.filter(item => progress.includes(item.id)).length;
          return <button type="button" key={chapter} className={pickerChapter === chapter ? 'active' : ''} onClick={() => setPickerChapter(chapter)}><span>{String(index + 1).padStart(2, '0')}</span><b>{chapter}</b><small>{count}/{items.length}</small></button>;
        })}</div>
        <div className="academy-picker-lessons">{LESSONS.filter(item => item.chapter === pickerChapter).map(item => {
          const isCurrent = item.id === lesson.id;
          const isDone = progress.includes(item.id);
          return <button type="button" key={item.id} className={`${isCurrent ? 'current' : ''} ${isDone ? 'completed' : ''}`} onClick={() => chooseLesson(item.id)}>
            <span className="academy-picker-lesson-state">{isDone ? <CheckCircle2 size={17}/> : <span>{String(LESSONS.findIndex(entry => entry.id === item.id) + 1).padStart(2, '0')}</span>}</span>
            <b>{item.title}</b><small>{isCurrent ? 'Current' : isDone ? 'Completed' : item.minutes}</small><ChevronRight size={15}/>
          </button>;
        })}</div>
      </section>
    </div>}
  </div>;
}

export default function LearnAcademy({ boardTheme = 'classic', onBack }) {
  const [activeLessonId, setActiveLessonId] = useState('');
  const [lastLessonId, setLastLessonId] = useState(() => {
    try { return window.localStorage.getItem('chessknockz.academyLastLesson.v1') || ''; }
    catch { return ''; }
  });
  const [progress, setProgress] = useState(readProgress);
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const [selectedChapter, setSelectedChapter] = useState(LESSONS[0].chapter);

  const activeLesson = LESSONS.find(lesson => lesson.id === activeLessonId);
  const completedCount = progress.filter(id => LESSONS.some(lesson => lesson.id === id)).length;
  const chapters = [...new Set(LESSONS.map(lesson => lesson.chapter))];
  const chapterLessons = LESSONS.filter(lesson => lesson.chapter === selectedChapter);
  const selectedChapterIndex = Math.max(0, chapters.indexOf(selectedChapter));
  const chapterDone = chapterLessons.filter(lesson => progress.includes(lesson.id)).length;
  const resumeLesson = LESSONS.find(lesson => lesson.id === lastLessonId)
    || LESSONS.find(lesson => !progress.includes(lesson.id))
    || LESSONS[0];
  const completionPercent = Math.round((completedCount / LESSONS.length) * 100);

  function openLesson(id) {
    const selected = LESSONS.find(lesson => lesson.id === id);
    if (!selected) return;
    setSelectedChapter(selected.chapter);
    setActiveLessonId(id);
    setLastLessonId(id);
    setChapterMenuOpen(false);
    try { window.localStorage.setItem('chessknockz.academyLastLesson.v1', id); }
    catch {}
  }

  function completeLesson(id) {
    const next = [...new Set([...progress, id])];
    setProgress(next);
    saveProgress(next);
  }

  function nextLesson() {
    const index = LESSONS.findIndex(lesson => lesson.id === activeLessonId);
    const next = LESSONS[index + 1];
    if (next) openLesson(next.id);
    else setActiveLessonId('');
  }

  if (activeLesson) {
    if (activeLesson.isDictionarySection) {
      return <div className="page-content academy-root academy-fixed-root" data-board-theme={boardTheme}>
        <DictionarySectionPage
          key={activeLesson.id}
          section={activeLesson}
          progress={progress}
          onBack={() => setActiveLessonId('')}
          onComplete={completeLesson}
          onNext={nextLesson}
          onSelectLesson={openLesson}
        />
      </div>;
    }

    return <div className="page-content academy-root academy-fixed-root" data-board-theme={boardTheme}>
      <LessonPage
        key={activeLesson.id}
        lesson={activeLesson}
        progress={progress}
        onBack={() => setActiveLessonId('')}
        onComplete={completeLesson}
        onNext={nextLesson}
        onSelectLesson={openLesson}
      />
    </div>;
  }

  return <div className="page-content academy-root academy-landing-fixed-root" data-board-theme={boardTheme}>
    <div className="academy-landing-fixed">
      <header className="academy-landing-heading">
        {onBack && (
          <button type="button" className="academy-fixed-back" onClick={onBack} aria-label="Back to Home">
            <ArrowLeft size={18}/>
          </button>
        )}
        <div className="academy-landing-heading-copy">
          <span className="academy-eyebrow">CHESS KNOCKZ ACADEMY</span>
          <h1>Learn to play</h1>
        </div>
        <div className="academy-landing-completion" aria-label={`${completedCount} of ${LESSONS.length} items completed`}>
          <b>{completedCount}<span>/{LESSONS.length}</span></b>
          <small>COMPLETED</small>
        </div>
      </header>

      <section className="academy-landing-progress" aria-label="Course progress">
        <div className="academy-landing-progress-track"><span style={{ width: `${completionPercent}%` }}/></div>
        <div><b>{completionPercent}%</b><span>{LESSONS.length - completedCount} items left</span></div>
      </section>

      <button type="button" className="academy-landing-resume" onClick={() => openLesson(resumeLesson.id)}>
        <span className="academy-landing-resume-mark"><BookOpen size={19}/></span>
        <span className="academy-landing-resume-copy">
          <small>{completedCount === LESSONS.length ? 'REVIEW COURSE' : 'CONTINUE LEARNING'}</small>
          <b>{resumeLesson.title}</b>
          <em>{resumeLesson.chapter} <span>·</span> {resumeLesson.minutes}</em>
        </span>
        <span className="academy-landing-resume-action">{completedCount === LESSONS.length ? 'Review' : 'Continue'} <ArrowRight size={16}/></span>
      </button>

      <section className="academy-landing-path" aria-label="Academy curriculum path">
        <header className="academy-landing-path-head">
          <div>
            <span>CHAPTER {String(selectedChapterIndex + 1).padStart(2, '0')} OF {String(chapters.length).padStart(2, '0')}</span>
            <h2>{selectedChapter}</h2>
          </div>
          <button type="button" className="academy-landing-chapter-trigger" onClick={() => setChapterMenuOpen(true)} aria-haspopup="dialog" aria-expanded={chapterMenuOpen}>
            <span>CHAPTER {String(selectedChapterIndex + 1).padStart(2, '0')}</span>
            <ChevronDown size={15}/>
          </button>
        </header>
        <div className="academy-landing-chapter-meta">
          <span>{chapterDone} of {chapterLessons.length} {selectedChapter === 'Chess Dictionary' ? 'categories' : 'lessons'} complete</span>
          <span>{Math.round(chapterDone / Math.max(1, chapterLessons.length) * 100)}%</span>
        </div>
        <div className="academy-landing-lesson-list">
          {chapterLessons.map(lesson => {
            const lessonNumber = LESSONS.findIndex(item => item.id === lesson.id) + 1;
            const isDone = progress.includes(lesson.id);
            const isResume = lesson.id === resumeLesson.id;
            return <button
              type="button"
              key={lesson.id}
              className={`academy-landing-lesson-row ${isDone ? 'completed' : ''} ${isResume ? 'resume' : ''}`}
              onClick={() => openLesson(lesson.id)}
            >
              <span className="academy-landing-lesson-number">{lesson.code || String(lessonNumber).padStart(2, '0')}</span>
              <span className="academy-landing-lesson-copy">
                <b>{lesson.title}</b>
                <small>{lesson.isDictionarySection ? `${lesson.terms.length} visual board terms` : lesson.level} <span>·</span> {lesson.minutes}</small>
              </span>
              <span className="academy-landing-lesson-state">{isDone ? <CheckCircle2 size={18}/> : <ChevronRight size={18}/>}</span>
            </button>;
          })}
        </div>
      </section>
    </div>

    {chapterMenuOpen && <div className="academy-chapter-menu-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setChapterMenuOpen(false); }}>
      <section className="academy-chapter-menu" role="dialog" aria-modal="true" aria-labelledby="academy-chapter-menu-title">
        <header>
          <div><span>CHESS KNOCKZ ACADEMY (10 CHAPTERS)</span><h2 id="academy-chapter-menu-title">Choose a chapter</h2></div>
          <button type="button" aria-label="Close chapter menu" onClick={() => setChapterMenuOpen(false)}>×</button>
        </header>
        <div className="academy-chapter-menu-list">
          {chapters.map((chapter, index) => {
            const lessons = LESSONS.filter(lesson => lesson.chapter === chapter);
            const done = lessons.filter(lesson => progress.includes(lesson.id)).length;
            const tierLabel = index < 5 ? 'Beginner' : index === 5 ? 'Dictionary' : 'Intermediate';
            return <button type="button" key={chapter} className={selectedChapter === chapter ? 'active' : ''} onClick={() => { setSelectedChapter(chapter); setChapterMenuOpen(false); }}>
              <span className="academy-chapter-menu-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="academy-chapter-menu-copy">
                <b>{chapter}</b>
                <small>{tierLabel} · {chapter === 'Chess Dictionary' ? '3 subcategories' : `${lessons.length} lessons`}</small>
              </span>
              <span className="academy-chapter-menu-progress">{done}/{lessons.length}</span>
              {selectedChapter === chapter && <CheckCircle2 size={17}/>}
            </button>;
          })}
        </div>
      </section>
    </div>}
  </div>;
}
