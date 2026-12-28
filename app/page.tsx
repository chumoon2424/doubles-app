'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users,
  Settings,
  History,
  Play,
  Plus,
  Trash2,
  Trophy,
  RotateCcw,
  Link as LinkIcon,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
  Type,
  AlertCircle,
  Download,
  Upload,
  GripVertical,
  SortAsc,
  Save,
  StickyNote,
  ChevronDown,
  UserCheck,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Info
} from 'lucide-react';

// --- 型定義 ---
type LevelPattern = 'A/B/C' | 'A' | 'A/B' | 'B' | 'B/C' | 'C';
type LevelPriority = 'none' | 'weak' | 'strong' | 'forced' | 'perCourt';
type TabId = 'dashboard' | 'members' | 'history' | 'settings' | 'info';

interface Member {
  id: number;
  name: string;
  level: LevelPattern;
  isActive: boolean;
  playCount: number;
  imputedPlayCount: number;
  lastPlayedTime: number;
  matchHistory: Record<number, number>;
  pairHistory: Record<number, number>;
  fixedPairMemberId: number | null;
  lastPairMemberId: number | null;
  sortOrder: number;
  memo: string;
}

interface Match {
  p1: number;
  p2: number;
  p3: number;
  p4: number;
  levelPattern?: LevelPattern;
}

interface Court {
  id: number;
  match: Match | null;
}

interface MatchRecord {
  id: string;
  timestamp: string;
  courtId: number;
  players: string[];
  playerIds: number[];
  levelPattern?: LevelPattern;
}

interface AppConfig {
  courtCount: number;
  levelPriority: LevelPriority;
  zoomLevel: number;
  nameFontSizeModifier: number;
  bulkOnlyMode: boolean;
  showWaitingInBulkMode: boolean;
  orderFirstMatchByList: boolean;
  memoDefault: 'none' | 'yyyymm';
  resetHistoryOnDayChange: boolean;
  pairEnabled: boolean;
  courtLevels: LevelPattern[];
  showLevelInMatch: boolean;
}

interface Snapshot {
  courts: Court[];
  timestamp: string;
}

interface SwapTarget {
  memberId: number;
  courtId?: number;
  position?: 'p1' | 'p2' | 'p3' | 'p4';
  isPlanned?: boolean;
}

type StoredMember = { id: number } & Partial<Omit<Member, 'id'>>;
type StoredConfig = Partial<AppConfig & { levelStrict: boolean }>;
type StoredData = {
  members?: StoredMember[];
  courts?: Court[];
  nextMatches?: Court[];
  matchHistory?: MatchRecord[];
  config?: StoredConfig;
  nextMemberId?: number;
  pastSnapshots?: Snapshot[];
};

const PLAYERS_PER_MATCH = 4;
const NUM_SIMULATIONS = 50;
const COST_EMPTY_COURT = 5_000_000;
const COST_PLAY_COUNT_SPREAD_FACTOR = 5000;
const COST_FIXED_PAIR_VIOLATION = 100_000;
const COST_FORCED_LEVEL_VIOLATION = 1_000_000;
const MAX_SNAPSHOT_COUNT = 20;
const MAX_HISTORY_COUNT = 500;
const TOP_CANDIDATES_LIMIT = 16;
const STABLE_COUNT_LIMIT = 10;
const LEVEL_PATTERNS: LevelPattern[] = ['A/B/C', 'A', 'A/B', 'B', 'B/C', 'C'];

const NEW_APP_URL = 'https://doubles-app.chumoon.workers.dev';
const OFUSE_WIDGET_SRC = 'https://cdn.ofuse.me/system/platform/widget.js';

const FEATURE_SECTIONS: { title: string; items: (string | { text: string; subItems: string[] })[] }[] = [
  {
    title: '組合せ作成',
    items: [
      'ダブルス（4人1組）の対戦を自動で作成します（コート数は1～8面）。',
      '試合数ができるだけ均等になるように選び、ペアや対戦相手の偏りも抑えます。',
      'コートごとの「割当」と、全コートの「一括更新」に対応しています。',
      '「1巡目の試合は名簿順」を有効にすると、未出場者が4人以上いる場合は名簿の上から割り当てます。',
    ],
  },
  {
    title: '進行管理',
    items: [
      '「×」ボタンで、コートごとに試合を終了できます（一括進行モードがOFFの場合）。',
      '一括進行モードでは「次回の予定」を表示し、条件が変わると自動で組み直します。',
      '一括進行モードでは待機中のメンバーと、それぞれの試合数を表示できます。',
      '名前をタップすると、試合中のメンバー同士や、待機中のメンバーと入れ替えられます。',
      '一括更新前のコート状況を、最大20回分さかのぼって確認できます。',
    ],
  },
  {
    title: 'レベル設定',
    items: [
      '選手ごとに A、B、C、A/B、B/C、A/B/C を設定できます。',
      {
        text: 'レベル優先モードは次の5種類です。',
        subItems: [
          'なし：レベルを考慮しません。',
          '弱：組合せの分散を優先しつつ、レベルも考慮します。',
          '強：レベルの一致を優先します。',
          '強制：共通レベルを持つ4人で組みます。',
          'コート毎：コートごとに受け入れるレベルを指定します。',
        ],
      },
    ],
  },
  {
    title: '固定ペア',
    items: [
      '参加中で同じレベル設定の選手同士を、固定ペアにできます。',
      '固定ペア機能は、全体で有効・無効を切り替えられます。',
      'ペアの一方のレベルを変えると、相手のレベルも連動して変わります。',
    ],
  },
  {
    title: '名簿管理',
    items: [
      '選手の追加、削除、名前の編集、「参加」「休み」の切り替えができます。',
      'メモ欄（12文字まで）があり、初期値に追加した年月（例：2612）を自動入力できます。',
      '名前、メモ、レベル、参加状況、ペア有無で並べ替えられます。',
      'ドラッグで順番を入れ替え、並び順を保存できます。',
      '途中参加者や休憩者の試合数は平均に合わせて補正し、補正分をかっこ内に表示します。',
    ],
  },
  {
    title: '履歴・データ',
    items: [
      '対戦履歴を、時刻とともに最大500件表示します。',
      'データはブラウザ内に自動保存されます。',
      '名簿はJSONファイルに退避し、復元できます（復元すると試合データと履歴はリセットされます）。',
      '日付が変わった後にアプリを開くと、試合数と履歴を自動でリセットできます。',
    ],
  },
  {
    title: '表示調整',
    items: [
      'コートの高さと名前の文字サイズを拡大・縮小できます。',
      '横向きの画面では、コートを2列で表示します。',
    ],
  },
];

const matchPlayerIds = (match: Match): number[] =>
  [match.p1, match.p2, match.p3, match.p4];

const collectPlayingIds = (courts: Court[]): Set<number> => {
  const ids = new Set<number>();
  courts.forEach(c => {
    if (c.match) matchPlayerIds(c.match).forEach(id => ids.add(id));
  });
  return ids;
};

const getLevelDistance = (l1: LevelPattern, l2: LevelPattern): number => {
  const levelRank: Record<string, number> = { A: 1, B: 2, C: 3 };
  let minDist = 999;
  for (const seg1 of l1.split('/')) {
    for (const seg2 of l2.split('/')) {
      const d = Math.abs(levelRank[seg1] - levelRank[seg2]);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
};

const getCommonLevel = (pIds: number[], currentMembers: Member[]): LevelPattern | undefined => {
  const players = pIds.map(id => currentMembers.find(m => m.id === id)).filter((m): m is Member => !!m);
  if (players.length < PLAYERS_PER_MATCH) return undefined;
  const levelSets = players.map(p => new Set(p.level.split('/')));
  const common = ['A', 'B', 'C'].filter(lvl => levelSets.every(set => set.has(lvl)));
  if (common.length === 0) return undefined;
  if (common.length === 2 && common.includes('A') && common.includes('C') && !common.includes('B')) return undefined;
  return common.join('/') as LevelPattern;
};

// メンバーのレベルと、コートに設定された許容レベルが1つでも重なるかを判定する（部分一致）
const hasLevelOverlap = (memberLevel: LevelPattern, courtLevel: LevelPattern): boolean =>
  memberLevel.split('/').some(seg => courtLevel.split('/').includes(seg));

const calcAvgPairHistory = (candidates: Member[]): number => {
  const values: number[] = [];
  for (let i = 0; i < candidates.length - 1; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i], b = candidates[j];
      if (a.fixedPairMemberId !== b.id) {
        values.push(a.pairHistory[b.id] || 0);
      }
    }
  }
  return values.length > 0
    ? values.reduce((s, v) => s + v, 0) / values.length
    : 0;
};

const calculateNextMemberState = (
  currentMembers: Member[],
  p1: number, p2: number, p3: number, p4: number
): Member[] => {
  const now = Math.floor(Date.now() / 1000);
  const playerIds = [p1, p2, p3, p4];
  const updated = currentMembers.map(m => {
    if (!playerIds.includes(m.id)) return m;
    const newMatchH = { ...(m.matchHistory || {}) };
    const newPairH = { ...(m.pairHistory || {}) };
    let partnerId = 0;
    let opponents: number[] = [];
    if (m.id === p1) { partnerId = p2; opponents = [p3, p4]; }
    else if (m.id === p2) { partnerId = p1; opponents = [p3, p4]; }
    else if (m.id === p3) { partnerId = p4; opponents = [p1, p2]; }
    else if (m.id === p4) { partnerId = p3; opponents = [p1, p2]; }
    newPairH[partnerId] = (newPairH[partnerId] || 0) + 1;
    opponents.forEach(oid => { newMatchH[oid] = (newMatchH[oid] || 0) + 1; });
    return { ...m, playCount: m.playCount + 1, lastPlayedTime: now, matchHistory: newMatchH, pairHistory: newPairH };
  });
  const activeMembers = updated.filter(m => m.isActive);
  if (activeMembers.length === 0) return updated;
  const avgPlays = Math.floor(activeMembers.reduce((sum, m) => sum + m.playCount, 0) / activeMembers.length);
  return updated.map(m => {
    if (!m.isActive && m.playCount < avgPlays) {
      const diff = avgPlays - m.playCount;
      return { ...m, playCount: avgPlays, imputedPlayCount: (m.imputedPlayCount || 0) + diff };
    }
    return m;
  });
};

// Note: calculateNextMemberState の副作用として非参加メンバーの
// imputedPlayCount・playCount が補正されるが、ここではその逆算を行わない。
// スワップ操作後に軽微な累積誤差が生じうるが、playCount は
// 次回 calculateNextMemberState 実行時に正しく補正される。
const revertMemberState = (
  currentMembers: Member[],
  p1: number, p2: number, p3: number, p4: number
): Member[] => {
  const playerIds = [p1, p2, p3, p4];
  return currentMembers.map(m => {
    if (!playerIds.includes(m.id)) return m;
    const newMatchH = { ...(m.matchHistory || {}) };
    const newPairH = { ...(m.pairHistory || {}) };
    let partnerId = 0;
    let opponents: number[] = [];
    if (m.id === p1) { partnerId = p2; opponents = [p3, p4]; }
    else if (m.id === p2) { partnerId = p1; opponents = [p3, p4]; }
    else if (m.id === p3) { partnerId = p4; opponents = [p1, p2]; }
    else if (m.id === p4) { partnerId = p3; opponents = [p1, p2]; }
    newPairH[partnerId] = Math.max(0, (newPairH[partnerId] || 0) - 1);
    opponents.forEach(oid => { newMatchH[oid] = Math.max(0, (newMatchH[oid] || 0) - 1); });
    return { ...m, playCount: Math.max(0, m.playCount - 1), matchHistory: newMatchH, pairHistory: newPairH };
  });
};

const getMatchWithPriority = (candidates: Member[], priority: 'weak' | 'strong'): Match | null => {
  const minPlayCount = Math.min(...candidates.map(m => m.playCount));
  const filteredCandidates = candidates.filter(m => m.playCount <= minPlayCount + 1);
  const shuffled = [...filteredCandidates].sort(() => Math.random() - 0.5);
  const sortedByUrgency = shuffled.sort((a, b) => {
    if (a.playCount !== b.playCount) return a.playCount - b.playCount;
    if (a.imputedPlayCount !== b.imputedPlayCount) return b.imputedPlayCount - a.imputedPlayCount;
    return a.lastPlayedTime - b.lastPlayedTime;
  });
  const topCandidates = sortedByUrgency.slice(0, TOP_CANDIDATES_LIMIT);
  let bestMatch: Match | null = null;
  let bestScore = Infinity;
  const avgPairH = calcAvgPairHistory(candidates);

  for (let i = 0; i < topCandidates.length - 3; i++) {
    for (let j = i + 1; j < topCandidates.length - 2; j++) {
      for (let k = j + 1; k < topCandidates.length - 1; k++) {
        for (let l = k + 1; l < topCandidates.length; l++) {
          const combo = [topCandidates[i], topCandidates[j], topCandidates[k], topCandidates[l]];
          const common = getCommonLevel([combo[0].id, combo[1].id, combo[2].id, combo[3].id], candidates);
          const pairings = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]];
          pairings.forEach(pairing => {
            const m1 = combo[pairing[0]], m2 = combo[pairing[1]];
            const m3 = combo[pairing[2]], m4 = combo[pairing[3]];
            let score = 0;
            const hasFixed1 = m1.fixedPairMemberId === m2.id;
            const hasFixed2 = m3.fixedPairMemberId === m4.id;
            const m1PartnerAvailable = m1.fixedPairMemberId ? candidates.some(c => c.id === m1.fixedPairMemberId) : false;
            const m2PartnerAvailable = m2.fixedPairMemberId ? candidates.some(c => c.id === m2.fixedPairMemberId) : false;
            const m3PartnerAvailable = m3.fixedPairMemberId ? candidates.some(c => c.id === m3.fixedPairMemberId) : false;
            const m4PartnerAvailable = m4.fixedPairMemberId ? candidates.some(c => c.id === m4.fixedPairMemberId) : false;
            if (m1.fixedPairMemberId && m1PartnerAvailable && !hasFixed1) score += COST_FIXED_PAIR_VIOLATION;
            if (m2.fixedPairMemberId && m2PartnerAvailable && !hasFixed1) score += COST_FIXED_PAIR_VIOLATION;
            if (m3.fixedPairMemberId && m3PartnerAvailable && !hasFixed2) score += COST_FIXED_PAIR_VIOLATION;
            if (m4.fixedPairMemberId && m4PartnerAvailable && !hasFixed2) score += COST_FIXED_PAIR_VIOLATION;
            const sumPlayCount = m1.playCount + m2.playCount + m3.playCount + m4.playCount;
            score += (sumPlayCount - minPlayCount * PLAYERS_PER_MATCH) * COST_PLAY_COUNT_SPREAD_FACTOR;
            const scatter =
              (hasFixed1 ? avgPairH : (m1.pairHistory[m2.id] || 0)) * 20
              + (hasFixed2 ? avgPairH : (m3.pairHistory[m4.id] || 0)) * 20
              + (m1.matchHistory[m3.id] || 0) + (m1.matchHistory[m4.id] || 0)
              + (m2.matchHistory[m3.id] || 0) + (m2.matchHistory[m4.id] || 0);
            const levelPenalty =
              getLevelDistance(m1.level, m2.level) + getLevelDistance(m3.level, m4.level) +
              getLevelDistance(m1.level, m3.level) + getLevelDistance(m1.level, m4.level) +
              getLevelDistance(m2.level, m3.level) + getLevelDistance(m2.level, m4.level);
            if (hasFixed1 && hasFixed2) {
              score += (
                (m1.matchHistory[m3.id] || 0) + (m1.matchHistory[m4.id] || 0) +
                (m2.matchHistory[m3.id] || 0) + (m2.matchHistory[m4.id] || 0)
              ) * 19;
            }
            if (priority === 'strong') {
              score += levelPenalty * 1000 + scatter;
            } else {
              score += scatter * 100 + levelPenalty;
            }
            const finalScore = score + (Math.random() * 0.1);
            if (finalScore < bestScore) {
              bestScore = finalScore;
              bestMatch = { p1: m1.id, p2: m2.id, p3: m3.id, p4: m4.id, levelPattern: common };
            }
          });
        }
      }
    }
    if (bestMatch && bestScore < 10) break;
  }
  return bestMatch;
};

const LevelBadge = ({ level, className = "" }: { level: LevelPattern; className?: string }) => {
  const segments = level.split('/');
  return (
    <div className={`flex h-6 rounded overflow-hidden border border-black/10 font-bold text-[10px] w-12 shrink-0 ${className}`}>
      {segments.map((seg, i) => (
        <div
          key={i}
          className={`flex-1 flex items-center justify-center text-white ${seg === 'A' ? 'bg-blue-600' : seg === 'B' ? 'bg-yellow-500' : 'bg-red-500'}`}
        >
          {seg}
        </div>
      ))}
    </div>
  );
};

export default function DoublesMatchupApp() {
  const [activeTab, setActiveTab] = useState<TabId>('info');
  const [isNewUrl, setIsNewUrl] = useState<boolean | null>(null);
  const ofuseContainerRef = useRef<HTMLDivElement>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [displayMembers, setDisplayMembers] = useState<Member[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [nextMatches, setNextMatches] = useState<Court[]>([]);
  const [matchHistory, setMatchHistory] = useState<MatchRecord[]>([]);
  const [pastSnapshots, setPastSnapshots] = useState<Snapshot[]>([]);
  const [viewingSnapshotIdx, setViewingSnapshotIdx] = useState<number>(-1);
  const [config, setConfig] = useState<AppConfig>({
    courtCount: 4,
    levelPriority: 'none',
    zoomLevel: 1.0,
    nameFontSizeModifier: 1.0,
    bulkOnlyMode: false,
    showWaitingInBulkMode: true,
    orderFirstMatchByList: false,
    memoDefault: 'yyyymm',
    resetHistoryOnDayChange: true,
    pairEnabled: true,
    courtLevels: Array.from({ length: 4 }, () => 'A/B/C' as LevelPattern),
    showLevelInMatch: true,
  });
  const [nextMemberId, setNextMemberId] = useState(1);
  const [isInitialized, setIsInitialized] = useState(false);
  const [editingPairMemberId, setEditingPairMemberId] = useState<number | null>(null);
  const [showScheduleNotice, setShowScheduleNotice] = useState(false);
  const [hasUserConfirmedRegen, setHasUserConfirmedRegen] = useState(false);
  const [selectedSwap, setSelectedSwap] = useState<SwapTarget | null>(null);

  const prevMembersRef = useRef<Member[]>([]);
  const [lastFingerprint, setLastFingerprint] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  useEffect(() => {
    const versions = ['v27', 'v26', 'v25', 'v24', 'v23', 'v22', 'v21', 'v20', 'v19', 'v18', 'v17', 'v16', 'v15', 'v14', 'v13', 'v12', 'v11', 'v10', 'v9', 'v8'];
    let loadedData: StoredData | null = null;
    for (const v of versions) {
      const saved = localStorage.getItem(`doubles-app-data-${v}`);
      if (saved) {
        try {
          loadedData = JSON.parse(saved) as StoredData;
          if (loadedData) {
            break;
          }
        } catch (e) {
          console.error("Parse error in version", v);
        }
      }
    }

    if (loadedData) {
      const safeMembers = (loadedData.members || []).map((m: StoredMember, idx: number): Member => {
        let level = m.level || 'A/B/C';
        if (level === 'A' || level === 'B' || level === 'C') {
        } else if (!LEVEL_PATTERNS.includes(level as LevelPattern)) {
          level = 'A/B/C';
        }
        return {
          ...m,
          name: m.name ?? '',
          isActive: m.isActive ?? true,
          playCount: m.playCount ?? 0,
          imputedPlayCount: m.imputedPlayCount ?? 0,
          lastPlayedTime: m.lastPlayedTime ?? 0,
          fixedPairMemberId: m.fixedPairMemberId !== undefined ? m.fixedPairMemberId : null,
          lastPairMemberId: m.lastPairMemberId !== undefined ? m.lastPairMemberId : null,
          level: level as LevelPattern,
          matchHistory: m.matchHistory || {},
          pairHistory: m.pairHistory || {},
          sortOrder: m.sortOrder !== undefined ? m.sortOrder : idx,
          memo: m.memo !== undefined ? m.memo : ''
        };
      });

      const sorted = [...safeMembers].sort((a, b) => a.sortOrder - b.sortOrder);
      setMembers(sorted);
      setDisplayMembers(sorted);
      setCourts(loadedData.courts || Array.from({ length: loadedData.config?.courtCount || 4 }, (_, i) => ({ id: i + 1, match: null })));
      setNextMatches(loadedData.nextMatches || Array.from({ length: loadedData.config?.courtCount || 4 }, (_, i) => ({ id: i + 1, match: null })));
      setPastSnapshots(loadedData.pastSnapshots || []);

      let initialPriority: LevelPriority = 'none';
      if (loadedData.config?.levelPriority) {
        initialPriority = loadedData.config.levelPriority;
      } else if (loadedData.config?.levelStrict === true) {
        initialPriority = 'strong';
      }

      const initialConfig = {
        ...config,
        ...(loadedData.config || {}),
        levelPriority: initialPriority,
        orderFirstMatchByList: loadedData.config?.orderFirstMatchByList ?? false,
        memoDefault: loadedData.config?.memoDefault ?? 'yyyymm',
        showWaitingInBulkMode: loadedData.config?.showWaitingInBulkMode ?? true,
        resetHistoryOnDayChange: loadedData.config?.resetHistoryOnDayChange ?? true,
        pairEnabled: loadedData.config?.pairEnabled ?? true,
        courtLevels: (loadedData.config?.courtLevels && loadedData.config.courtLevels.length === (loadedData.config?.courtCount || 4))
          ? loadedData.config.courtLevels
          : Array.from({ length: loadedData.config?.courtCount || 4 }, () => 'A/B/C' as LevelPattern),
        showLevelInMatch: loadedData.config?.showLevelInMatch ?? true
      };

      // 日付変更チェックとリセット
      const lastDate = localStorage.getItem('doubles-app-last-used-date');
      const today = new Date().toLocaleDateString();
      if (initialConfig.resetHistoryOnDayChange && lastDate && lastDate !== today) {
        const clearedMembers = sorted.map(m => ({
          ...m, playCount: 0, imputedPlayCount: 0, lastPlayedTime: 0,
          matchHistory: {}, pairHistory: {}
        }));
        setMembers(clearedMembers);
        setDisplayMembers(clearedMembers);
        setMatchHistory([]);
        setPastSnapshots([]);
        setViewingSnapshotIdx(-1);
        const clearedCourts = (
          loadedData.courts ||
          Array.from({ length: initialConfig.courtCount }, (_, i) => ({ id: i + 1, match: null }))
        ).map(c => ({ ...c, match: null }));
        setCourts(clearedCourts);
        setNextMatches(clearedCourts);
      } else {
        setMatchHistory(loadedData.matchHistory || []);
      }

      setConfig(initialConfig);
      localStorage.setItem('doubles-app-last-used-date', today);
      setNextMemberId(loadedData.nextMemberId || (safeMembers.length > 0 ? Math.max(...safeMembers.map(m => m.id)) + 1 : 1));
      prevMembersRef.current = JSON.parse(JSON.stringify(sorted));
    } else {
      const initialCount = 4;
      const initialCourts = Array.from({ length: initialCount }, (_, i) => ({ id: i + 1, match: null }));
      setCourts(initialCourts);
      setNextMatches(initialCourts);
      localStorage.setItem('doubles-app-last-used-date', new Date().toLocaleDateString());
    }
    setIsInitialized(true);
  }, []);

  useEffect(() => {
    if (!isInitialized) return;
    try {
      const data = { members, courts, nextMatches, matchHistory, config, nextMemberId, pastSnapshots };
      localStorage.setItem('doubles-app-data-v27', JSON.stringify(data));
    } catch (e) {
      console.error("Failed to save data", e);
      alert('データの保存に失敗しました。「試合数と履歴をリセット」で容量を解放してください。');
    }
  }, [members, courts, nextMatches, matchHistory, config, nextMemberId, pastSnapshots, isInitialized]);

  useEffect(() => {
    if (activeTab !== 'members') {
      const sorted = [...members].sort((a, b) => a.sortOrder - b.sortOrder);
      setDisplayMembers(sorted);
    }
  }, [members, activeTab]);

  useEffect(() => {
    setSelectedSwap(null);
  }, [activeTab]);

  useEffect(() => {
    setIsNewUrl(window.location.hostname.includes('workers.dev'));
  }, []);

  // OFUSEのスクリプトは読込時にリンクをボタンへ置き換えるため、React管理外の要素として「情報」画面を開くたびに生成する
  useEffect(() => {
    const container = ofuseContainerRef.current;
    if (activeTab !== 'info' || !isNewUrl || !container) return;

    const link = document.createElement('a');
    link.setAttribute('data-ofuse-widget-button', '');
    link.href = 'https://ofuse.me/o?uid=246759';
    link.setAttribute('data-ofuse-id', '246759');
    link.setAttribute('data-ofuse-size', 'large');
    link.setAttribute('data-ofuse-color', 'blue-invert');
    link.textContent = 'OFUSEで応援する';

    const script = document.createElement('script');
    script.src = OFUSE_WIDGET_SRC;
    script.async = true;
    script.charset = 'utf-8';

    container.append(link, script);
    return () => { container.replaceChildren(); };
  }, [activeTab, isNewUrl]);

  const sortByName = () => {
    const sorted = [...displayMembers].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    setDisplayMembers(sorted);
  };

  const sortByMemo = () => {
    const sorted = [...displayMembers].sort((a, b) => a.memo.localeCompare(b.memo));
    setDisplayMembers(sorted);
  };

  const sortByLevel = () => {
    const levelOrder: Record<string, number> = { 'A/B/C': 1, 'A': 2, 'A/B': 3, 'B': 4, 'B/C': 5, 'C': 6 };
    const sorted = [...displayMembers].sort((a, b) => {
      const valA = levelOrder[a.level] || 99;
      const valB = levelOrder[b.level] || 99;
      return valA - valB;
    });
    setDisplayMembers(sorted);
  };

  const sortByActive = () => {
    const sorted = [...displayMembers].sort((a, b) => {
      if (a.isActive === b.isActive) return 0;
      return a.isActive ? -1 : 1;
    });
    setDisplayMembers(sorted);
  };

  const sortByPair = () => {
    const sorted = [...displayMembers].sort((a, b) => {
      const aHasPair = a.fixedPairMemberId !== null ? 0 : 1;
      const bHasPair = b.fixedPairMemberId !== null ? 0 : 1;
      return aHasPair - bHasPair;
    });
    setDisplayMembers(sorted);
  };

  const resetToSavedOrder = () => {
    const sorted = [...members].sort((a, b) => a.sortOrder - b.sortOrder);
    setDisplayMembers(sorted);
  };

  const saveCurrentOrder = () => {
    const updatedMembers = displayMembers.map((m, idx) => ({ ...m, sortOrder: idx }));
    setMembers(updatedMembers);
    alert('並び順を保存しました');
  };

  const onDragStart = (idx: number) => setDraggedIndex(idx);

  const onDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === idx) return;
    const newList = [...displayMembers];
    const [movedItem] = newList.splice(draggedIndex, 1);
    newList.splice(idx, 0, movedItem);
    setDraggedIndex(idx);
    setDisplayMembers(newList);
  };

  const onDragEnd = () => setDraggedIndex(null);

  const syncMemberUpdate = (updatedList: Member[]) => {
    setDisplayMembers(updatedList);
    setMembers(prev => prev.map(m => {
      const updated = updatedList.find(u => u.id === m.id);
      return updated ? { ...updated, sortOrder: m.sortOrder } : m;
    }));
  };

  const memberFingerprint = useMemo(() => {
    try {
      const plannedIds = collectPlayingIds(nextMatches);
      const status = (members || []).map(m => {
        let s = `${m.id}-${m.fixedPairMemberId || 'none'}`;
        if (plannedIds.has(m.id)) {
          s += `-${m.isActive}`;
          s += `-${m.level}`;
        } else {
          s += `-${m.isActive === true ? 'active' : 'inactive'}`;
        }
        return s;
      }).sort().join('|');
      return `${status}_C${config.courtCount}_P${config.levelPriority}_B${config.bulkOnlyMode}_F${config.orderFirstMatchByList}_PA${config.pairEnabled}_CL${config.courtLevels.join(',')}`;
    } catch (e) { return ''; }
  }, [members, config.courtCount, config.levelPriority, config.bulkOnlyMode, config.orderFirstMatchByList, config.pairEnabled, config.courtLevels, nextMatches]);

  const isRegenRequired = (currentMembers: Member[], currentConfig: AppConfig): boolean => {
    const plannedIds = collectPlayingIds(nextMatches);
    const configPart = `_C${currentConfig.courtCount}_P${currentConfig.levelPriority}_B${currentConfig.bulkOnlyMode}_F${currentConfig.orderFirstMatchByList}_PA${currentConfig.pairEnabled}_CL${currentConfig.courtLevels.join(',')}`;
    if (lastFingerprint !== '' && !lastFingerprint.endsWith(configPart)) return true;
    const currentMemberIds = new Set(currentMembers.map(m => m.id));
    const wasPlannedMemberDeleted = Array.from(plannedIds).some(id => !currentMemberIds.has(id));
    if (wasPlannedMemberDeleted) return true;
    return currentMembers.some(m => {
      const prev = prevMembersRef.current.find(p => p.id === m.id);
      if (!prev) return true;
      if (prev.fixedPairMemberId !== m.fixedPairMemberId) return true;
      const isActiveChanged = prev.isActive !== m.isActive;
      if (plannedIds.has(m.id) && isActiveChanged && !m.isActive) return true;
      if (!plannedIds.has(m.id) && isActiveChanged && m.isActive) return true;
      if (plannedIds.has(m.id) && prev.level !== m.level) return true;
      return false;
    });
  };

  const checkChangeConfirmation = (updatedMembers?: Member[], updatedConfig?: AppConfig) => {
    if (!config.bulkOnlyMode) return true;
    if (hasUserConfirmedRegen) return true;
    if (isRegenRequired(updatedMembers || members, updatedConfig || config)) {
      const ok = confirm('次回の予定が組み直しになりますが、よろしいですか？');
      if (ok) { setHasUserConfirmedRegen(true); return true; }
      return false;
    }
    return true;
  };

  // 初期表示が「情報」画面のため、読込直後の状態を予定の組み直し判定の基準として記録する
  useEffect(() => {
    if (isInitialized && config.bulkOnlyMode) {
      setLastFingerprint(memberFingerprint);
    }
  }, [isInitialized]);

  useEffect(() => {
    if (isInitialized && activeTab === 'dashboard' && config.bulkOnlyMode) {
      const isNextEmpty = nextMatches.every(c => c.match === null);
      if (isNextEmpty) {
        regeneratePlannedMatches();
      }
    }
  }, [activeTab, isInitialized, config.bulkOnlyMode]);

  useEffect(() => {
    if (isInitialized && activeTab === 'dashboard' && config.bulkOnlyMode) {
      if (lastFingerprint !== memberFingerprint && memberFingerprint !== '') {
        if (isRegenRequired(members, config)) {
          regeneratePlannedMatches();
          setHasUserConfirmedRegen(false);
          if (lastFingerprint !== '') {
            setShowScheduleNotice(true);
            setTimeout(() => setShowScheduleNotice(false), 3000);
          }
        }
        setLastFingerprint(memberFingerprint);
        prevMembersRef.current = JSON.parse(JSON.stringify(members));
      }
    }
  }, [activeTab, isInitialized, memberFingerprint, config.bulkOnlyMode, config.levelPriority, config.courtCount, config.orderFirstMatchByList]);

  const handleCourtCountChange = (count: number) => {
    const adjustLevels = (prev: LevelPattern[]): LevelPattern[] => {
      if (count > prev.length) {
        const added = Array.from({ length: count - prev.length }, () => 'A/B/C' as LevelPattern);
        return [...prev, ...added];
      }
      return prev.slice(0, count);
    };
    const nextConfig = { ...config, courtCount: count, courtLevels: adjustLevels(config.courtLevels) };
    if (!checkChangeConfirmation(undefined, nextConfig)) return;
    setConfig(nextConfig);
    const adjust = (prev: Court[]) => {
      if (count > prev.length) {
        const added = Array.from({ length: count - prev.length }, (_, i) => ({ id: prev.length + i + 1, match: null }));
        return [...prev, ...added];
      }
      return prev.slice(0, count);
    };
    setCourts(prev => adjust(prev));
    setNextMatches(prev => adjust(prev));
  };

  const handleCourtLevelChange = (index: number, newLevel: LevelPattern) => {
    const newCourtLevels = config.courtLevels.map((lvl, i) => i === index ? newLevel : lvl);
    const nextConfig = { ...config, courtLevels: newCourtLevels };
    if (!checkChangeConfirmation(undefined, nextConfig)) return;
    setConfig(nextConfig);
  };

  const resetPlayCountsOnly = () => {
    if (confirm('全員の試合数と対戦履歴、および履歴画面をリセットします。現在コートの試合もクリアされます。')) {
      const clearedMembers = members.map(m => ({
        ...m, playCount: 0, imputedPlayCount: 0, lastPlayedTime: 0,
        matchHistory: {}, pairHistory: {}
      }));
      setMembers(clearedMembers);
      setMatchHistory([]);
      setPastSnapshots([]);
      setViewingSnapshotIdx(-1);
      const clearedCourts = courts.map(c => ({ ...c, match: null }));
      setCourts(clearedCourts);
      setHasUserConfirmedRegen(false);
      if (config.bulkOnlyMode) { regeneratePlannedMatches(clearedMembers); }
      else { setNextMatches(clearedCourts); }
    }
  };

  const exportMembers = () => {
    const backupData = members.map(m => ({
      id: m.id, name: m.name, level: m.level,
      fixedPairMemberId: m.fixedPairMemberId, lastPairMemberId: m.lastPairMemberId,
      sortOrder: m.sortOrder, memo: m.memo
    }));
    const json = JSON.stringify(backupData, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DMaker_Members_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importMembers = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (!Array.isArray(data)) throw new Error('Invalid format');
        if (!confirm('名簿を復元します。現在の全ての試合データと履歴はリセットされますが、よろしいですか？')) return;
        const newMembers: Member[] = data.map((m: StoredMember, idx: number) => ({
          ...m,
          id: (typeof m.id === 'number' && Number.isFinite(m.id) && m.id > 0) ? m.id : idx + 1,
          name: m.name || '?',
          level: LEVEL_PATTERNS.includes(m.level as LevelPattern) ? m.level as LevelPattern : 'A/B/C',
          isActive: true,
          playCount: 0,
          imputedPlayCount: 0,
          lastPlayedTime: 0,
          matchHistory: {},
          pairHistory: {},
          fixedPairMemberId: m.fixedPairMemberId || null,
          lastPairMemberId: m.lastPairMemberId !== undefined ? m.lastPairMemberId : null,
          sortOrder: m.sortOrder !== undefined ? m.sortOrder : idx,
          memo: m.memo !== undefined ? m.memo : ''
        }));
        setMembers(newMembers);
        setMatchHistory([]);
        setPastSnapshots([]);
        setViewingSnapshotIdx(-1);
        setCourts(prev => prev.map(c => ({ ...c, match: null })));
        setNextMatches(prev => prev.map(c => ({ ...c, match: null })));
        setNextMemberId(newMembers.reduce((max, m) => Math.max(max, m.id), 0) + 1);
        setHasUserConfirmedRegen(false);
        alert('名簿を復元しました。');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err) { alert('復元に失敗しました。'); }
    };
    reader.readAsText(file);
  };

  const addMember = () => {
    const activeMembers = members.filter(m => m.isActive);
    const avgPlay = activeMembers.length > 0
      ? Math.floor(activeMembers.reduce((s, m) => s + m.playCount, 0) / activeMembers.length)
      : 0;
    let defaultMemo = '';
    if (config.memoDefault === 'yyyymm') {
      const now = new Date();
      const year2 = String(now.getFullYear()).slice(-2);
      const month2 = String(now.getMonth() + 1).padStart(2, '0');
      defaultMemo = `${year2}${month2}`;
    }
    const newMember: Member = {
      id: nextMemberId, name: `${nextMemberId}`, level: 'A/B/C', isActive: true,
      playCount: avgPlay, imputedPlayCount: avgPlay, lastPlayedTime: 0,
      matchHistory: {}, pairHistory: {}, fixedPairMemberId: null, lastPairMemberId: null,
      sortOrder: members.length, memo: defaultMemo
    };
    if (!checkChangeConfirmation([...members, newMember])) return;
    setMembers([...members, newMember]);
    setDisplayMembers([...displayMembers, newMember]);
    setNextMemberId(prev => prev + 1);
  };

  const updateFixedPair = (memberId: number, partnerId: number | null) => {
    const prevMembersCopy: Member[] = JSON.parse(JSON.stringify(members));
    const nextDisplay = displayMembers.map(m => {
      let updatedMember = { ...m };
      if (m.id === memberId) {
        updatedMember.fixedPairMemberId = partnerId;
        if (partnerId !== null) updatedMember.lastPairMemberId = partnerId;
      }
      if (partnerId && m.id === partnerId) updatedMember.fixedPairMemberId = memberId;
      if (partnerId && m.id === partnerId) updatedMember.lastPairMemberId = memberId;
      if (m.fixedPairMemberId === memberId && m.id !== partnerId) updatedMember.fixedPairMemberId = null;
      const oldTarget = prevMembersCopy.find(x => x.id === memberId);
      if (oldTarget?.fixedPairMemberId && m.id === oldTarget.fixedPairMemberId && m.id !== partnerId) updatedMember.fixedPairMemberId = null;
      return updatedMember;
    });
    if (!checkChangeConfirmation(nextDisplay)) return;
    syncMemberUpdate(nextDisplay);
    setEditingPairMemberId(null);
  };

  const handleLevelChange = (id: number, newLevel: LevelPattern) => {
    const targetMember = displayMembers.find(m => m.id === id);
    const nextDisplay = displayMembers.map(m => {
      if (m.id === id) return { ...m, level: newLevel };
      if (targetMember?.fixedPairMemberId && m.id === targetMember.fixedPairMemberId) return { ...m, level: newLevel };
      return m;
    });
    if (!checkChangeConfirmation(nextDisplay)) return;
    syncMemberUpdate(nextDisplay);
  };

  const getMatchByPlayOrder = (candidates: Member[], innerTrials: number = 4): Match | null => {
    const minPlayCount = Math.min(...candidates.map(m => m.playCount));
    const minLastTime = Math.min(...candidates.map(m => m.lastPlayedTime));

    const sharedLevels = (mems: Member[]): string[] =>
      ['A', 'B', 'C'].filter(lvl => mems.every(mem => mem.level.split('/').includes(lvl)));

    const pickMember = (
      currentSelection: Member[],
      step: 'first' | 'second' | 'third' | 'fourth'
    ): Member | null => {
      const remaining = candidates.filter(m => !currentSelection.find(sel => sel.id === m.id));
      if (remaining.length === 0) return null;
      const [firstPick, secondPick, thirdPick] = currentSelection;

      const score = (m: Member): number[] => {
        const criteria: number[] = [];
        if (step === 'first') {
          criteria.push(m.playCount, m.lastPlayedTime);
        } else if (step === 'second') {
          if (config.levelPriority === 'forced') criteria.push(sharedLevels([firstPick, m]).length > 0 ? 0 : 1);
          const firstFixed = candidates.find(c => c.id === firstPick.fixedPairMemberId);
          criteria.push(firstFixed && m.id === firstPick.fixedPairMemberId ? 0 : 1);
          criteria.push(m.fixedPairMemberId && candidates.some(c => c.id === m.fixedPairMemberId) ? 1 : 0);
          criteria.push((m.playCount === minPlayCount || m.lastPlayedTime === minLastTime) ? 0 : 1);
          criteria.push((firstPick.pairHistory?.[m.id] || 0), (firstPick.matchHistory?.[m.id] || 0));
        } else if (step === 'third') {
          if (config.levelPriority === 'forced') criteria.push(sharedLevels([firstPick, secondPick, m]).length > 0 ? 0 : 1);
          criteria.push((m.playCount === minPlayCount || m.lastPlayedTime === minLastTime) ? 0 : 1);
          criteria.push((firstPick.pairHistory?.[m.id] || 0) + (firstPick.matchHistory?.[m.id] || 0));
          criteria.push((secondPick.pairHistory?.[m.id] || 0) + (secondPick.matchHistory?.[m.id] || 0));
        } else if (step === 'fourth') {
          if (config.levelPriority === 'forced') criteria.push(sharedLevels([firstPick, secondPick, thirdPick, m]).length > 0 ? 0 : 1);
          const thirdFixed = candidates.find(c => c.id === thirdPick.fixedPairMemberId);
          criteria.push(thirdFixed && m.id === thirdPick.fixedPairMemberId ? 0 : 1);
          criteria.push(m.fixedPairMemberId && candidates.some(c => c.id === m.fixedPairMemberId) ? 1 : 0);
          criteria.push((m.playCount === minPlayCount || m.lastPlayedTime === minLastTime) ? 0 : 1);
          criteria.push((thirdPick.pairHistory?.[m.id] || 0), (thirdPick.matchHistory?.[m.id] || 0));
          criteria.push(
            (firstPick.pairHistory?.[m.id] || 0) + (firstPick.matchHistory?.[m.id] || 0),
            (secondPick.pairHistory?.[m.id] || 0) + (secondPick.matchHistory?.[m.id] || 0)
          );
        }
        return criteria;
      };

      const sorted = remaining.sort((a, b) => {
        const sA = score(a), sB = score(b);
        for (let i = 0; i < sA.length; i++) { if (sA[i] !== sB[i]) return sA[i] - sB[i]; }
        return 0;
      });
      const topScore = score(sorted[0]);
      const topCandidates = sorted.filter(m => score(m).every((v, i) => v === topScore[i]));
      return topCandidates[Math.floor(Math.random() * topCandidates.length)];
    };

    const patterns: Member[][] = [];
    for (let i = 0; i < innerTrials; i++) {
      const pickedMembers: Member[] = [];
      const first = pickMember(pickedMembers, 'first'); if (first) pickedMembers.push(first); else continue;
      const second = pickMember(pickedMembers, 'second'); if (second) pickedMembers.push(second); else continue;
      const third = pickMember(pickedMembers, 'third'); if (third) pickedMembers.push(third); else continue;
      const fourth = pickMember(pickedMembers, 'fourth'); if (fourth) pickedMembers.push(fourth); else continue;
      if (pickedMembers.length === PLAYERS_PER_MATCH) {
        if (config.levelPriority === 'forced' && !getCommonLevel([pickedMembers[0].id, pickedMembers[1].id, pickedMembers[2].id, pickedMembers[3].id], candidates)) continue;
        patterns.push(pickedMembers);
      }
    }
    if (patterns.length === 0) return null;

    const best = patterns.reduce((prev, curr) => {
      const cost = (p: Member[]) => {
        let total = 0;
        [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]].forEach(([i, j]) => {
          if (!(p[i].fixedPairMemberId === p[j].id && candidates.some(c => c.id === p[i].id))) {
            total += (p[i].pairHistory?.[p[j].id] || 0) + (p[i].matchHistory?.[p[j].id] || 0);
          }
        });
        return total;
      };
      return cost(curr) < cost(prev) ? curr : prev;
    });

    return {
      p1: best[0].id, p2: best[1].id, p3: best[2].id, p4: best[3].id,
      levelPattern: getCommonLevel([best[0].id, best[1].id, best[2].id, best[3].id], candidates)
    };
  };

  const getMatchForCourt = (currentCourts: Court[], currentMembers: Member[], courtId: number, innerTrials: number = 4): Match | null => {
    const playingIds = collectPlayingIds(currentCourts || []);
    const candidates = (currentMembers || []).filter(m => m.isActive && !playingIds.has(m.id));
    if (candidates.length < PLAYERS_PER_MATCH) return null;

    if (config.orderFirstMatchByList) {
      const firstTimers = candidates.filter(m => m.playCount === 0).sort((a, b) => a.sortOrder - b.sortOrder);
      if (firstTimers.length >= PLAYERS_PER_MATCH) {
        const firstFour = firstTimers.slice(0, PLAYERS_PER_MATCH);
        const playerIds = firstFour.map(m => m.id);
        return {
          p1: playerIds[0], p2: playerIds[1], p3: playerIds[2], p4: playerIds[3],
          levelPattern: getCommonLevel(playerIds, currentMembers)
        };
      }
    }

    if (config.levelPriority === 'perCourt') {
      const allowedLevel = config.courtLevels[courtId - 1] || 'A/B/C';
      const perCourtCandidates = candidates.filter(m => hasLevelOverlap(m.level, allowedLevel));
      if (perCourtCandidates.length < PLAYERS_PER_MATCH) return null;
      return getMatchByPlayOrder(perCourtCandidates, innerTrials);
    }

    if (config.levelPriority === 'none' || config.levelPriority === 'forced') {
      return getMatchByPlayOrder(candidates, innerTrials);
    } else {
      return getMatchWithPriority(candidates, config.levelPriority);
    }
  };

  const applyMatchToMembers = (p1: number, p2: number, p3: number, p4: number) => {
    setMembers(prev => calculateNextMemberState(prev, p1, p2, p3, p4));
  };

  const calculatePatternCost = (pattern: Court[], baseMembers: Member[]): number => {
    let total = 0;

    const activeCount = baseMembers.filter(m => m.isActive).length;
    let maxFillable: number;
    if (config.levelPriority === 'perCourt') {
      // コート毎モードでは、同一の許容レベルを持つコート群ごとに実際に埋められる面数を見積もる
      const levelGroups = new Map<string, number>();
      pattern.forEach(c => {
        const lvl = config.courtLevels[c.id - 1] || 'A/B/C';
        levelGroups.set(lvl, (levelGroups.get(lvl) || 0) + 1);
      });
      maxFillable = 0;
      levelGroups.forEach((courtCountForLevel, lvl) => {
        const poolSize = baseMembers.filter(m => m.isActive && hasLevelOverlap(m.level, lvl as LevelPattern)).length;
        maxFillable += Math.min(courtCountForLevel, Math.floor(poolSize / PLAYERS_PER_MATCH));
      });
    } else {
      maxFillable = Math.min(pattern.length, Math.floor(activeCount / PLAYERS_PER_MATCH));
    }
    const filledCount = pattern.filter(c => c.match !== null).length;
    total += (maxFillable - filledCount) * COST_EMPTY_COURT;

    const allPlayerIds: number[] = [];
    pattern.forEach(c => {
      if (c.match) matchPlayerIds(c.match).forEach(id => allPlayerIds.push(id));
    });
    if (allPlayerIds.length > 0) {
      const playCounts = allPlayerIds.map(id => baseMembers.find(m => m.id === id)?.playCount ?? 0);
      const maxPC = Math.max(...playCounts);
      const minPC = Math.min(...playCounts);
      total += (maxPC - minPC) * COST_PLAY_COUNT_SPREAD_FACTOR;
    }

    const avgPairH = calcAvgPairHistory(baseMembers.filter(m => m.isActive));
    pattern.forEach(c => {
      if (!c.match) return;
      const { p1, p2, p3, p4 } = c.match;
      const m1 = baseMembers.find(m => m.id === p1);
      const m2 = baseMembers.find(m => m.id === p2);
      const m3 = baseMembers.find(m => m.id === p3);
      const m4 = baseMembers.find(m => m.id === p4);
      if (!m1 || !m2 || !m3 || !m4) return;
      const hasFixed1 = m1.fixedPairMemberId === p2;
      const hasFixed2 = m3.fixedPairMemberId === p4;
      const m1PartnerActive = m1.fixedPairMemberId ? baseMembers.some(x => x.id === m1.fixedPairMemberId && x.isActive) : false;
      const m2PartnerActive = m2.fixedPairMemberId ? baseMembers.some(x => x.id === m2.fixedPairMemberId && x.isActive) : false;
      const m3PartnerActive = m3.fixedPairMemberId ? baseMembers.some(x => x.id === m3.fixedPairMemberId && x.isActive) : false;
      const m4PartnerActive = m4.fixedPairMemberId ? baseMembers.some(x => x.id === m4.fixedPairMemberId && x.isActive) : false;
      if (m1.fixedPairMemberId && m1PartnerActive && !hasFixed1) total += COST_FIXED_PAIR_VIOLATION;
      if (m2.fixedPairMemberId && m2PartnerActive && !hasFixed1) total += COST_FIXED_PAIR_VIOLATION;
      if (m3.fixedPairMemberId && m3PartnerActive && !hasFixed2) total += COST_FIXED_PAIR_VIOLATION;
      if (m4.fixedPairMemberId && m4PartnerActive && !hasFixed2) total += COST_FIXED_PAIR_VIOLATION;
      const scatter =
        (hasFixed1 ? avgPairH : (m1.pairHistory?.[p2] || 0)) * 20
        + (hasFixed2 ? avgPairH : (m3.pairHistory?.[p4] || 0)) * 20
        + (m1.matchHistory?.[p3] || 0) + (m1.matchHistory?.[p4] || 0)
        + (m2.matchHistory?.[p3] || 0) + (m2.matchHistory?.[p4] || 0);
      if (hasFixed1 && hasFixed2) {
        total += (
          (m1.matchHistory?.[p3] || 0) + (m1.matchHistory?.[p4] || 0) +
          (m2.matchHistory?.[p3] || 0) + (m2.matchHistory?.[p4] || 0)
        ) * 19;
      }
      if (config.levelPriority === 'none' || config.levelPriority === 'perCourt') {
        total += scatter;
      } else if (config.levelPriority === 'forced') {
        if (!getCommonLevel([p1, p2, p3, p4], baseMembers)) total += COST_FORCED_LEVEL_VIOLATION;
        else total += scatter;
      } else {
        const levelPenalty =
          getLevelDistance(m1.level, m2.level) + getLevelDistance(m3.level, m4.level) +
          getLevelDistance(m1.level, m3.level) + getLevelDistance(m1.level, m4.level) +
          getLevelDistance(m2.level, m3.level) + getLevelDistance(m2.level, m4.level);
        if (config.levelPriority === 'strong') total += levelPenalty * 1000 + scatter;
        else total += scatter * 100 + levelPenalty;
      }
    });

    return total;
  };

  const simulateOnePattern = (baseMembers: Member[]): Court[] => {
    const courtCount = config.courtCount;
    const planned: Court[] = [];

    if (config.orderFirstMatchByList) {
      const firstTimers = baseMembers
        .filter(m => m.isActive && m.playCount === 0)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      if (firstTimers.length >= PLAYERS_PER_MATCH) {
        let idx = 0;
        while (idx + PLAYERS_PER_MATCH <= firstTimers.length && planned.length < courtCount) {
          const group = firstTimers.slice(idx, idx + PLAYERS_PER_MATCH);
          const playerIds = group.map(m => m.id);
          planned.push({
            id: planned.length + 1,
            match: {
              p1: playerIds[0], p2: playerIds[1],
              p3: playerIds[2], p4: playerIds[3],
              levelPattern: getCommonLevel(playerIds, baseMembers)
            }
          });
          idx += PLAYERS_PER_MATCH;
        }
        while (planned.length < courtCount) {
          const courtId = planned.length + 1;
          const match = getMatchForCourt(planned, baseMembers, courtId);
          planned.push({ id: courtId, match: match ?? null });
        }
        return planned;
      }
    }

    if (config.levelPriority === 'weak' || config.levelPriority === 'strong') {
      const activeCandidates = baseMembers.filter(m => m.isActive);
      if (activeCandidates.length < PLAYERS_PER_MATCH) {
        return Array.from({ length: courtCount }, (_, i) => ({ id: i + 1, match: null }));
      }
      const neededPlayerCount = Math.min(
        activeCandidates.length - (activeCandidates.length % PLAYERS_PER_MATCH),
        courtCount * PLAYERS_PER_MATCH
      );
      const pool = activeCandidates
        .sort((a, b) => {
          if (a.playCount !== b.playCount) return a.playCount - b.playCount;
          if (a.lastPlayedTime !== b.lastPlayedTime) return a.lastPlayedTime - b.lastPlayedTime;
          return Math.random() - 0.5;
        })
        .slice(0, neededPlayerCount);
      let currentPool = [...pool];
      for (let i = 0; i < courtCount; i++) {
        if (currentPool.length < PLAYERS_PER_MATCH) {
          planned.push({ id: i + 1, match: null });
          continue;
        }
        const match = getMatchWithPriority(currentPool, config.levelPriority);
        if (match) {
          planned.push({ id: i + 1, match });
          currentPool = currentPool.filter(m => !matchPlayerIds(match).includes(m.id));
        } else {
          planned.push({ id: i + 1, match: null });
        }
      }
    } else {
      for (let i = 0; i < courtCount; i++) {
        const match = getMatchForCourt(planned, baseMembers, i + 1);
        planned.push({ id: i + 1, match: match ?? null });
      }
      // forced モードで空きコートが残った場合、レベル制約のみ除いた通常ロジックで充填する
      // （例: A12人+B7人の3回目のように、少数レベルが4人未満で余る場合）
      if (config.levelPriority === 'forced') {
        for (const court of planned) {
          if (court.match !== null) continue;
          const playingIds = collectPlayingIds(planned);
          const remaining = baseMembers.filter(m => m.isActive && !playingIds.has(m.id));
          // 自分のレベルで4人揃わないメンバーを除外してから通常ロジックで充填する
          const groupable = remaining.filter(m =>
            m.level.split('/').some(seg =>
              remaining.filter(r => r.level.split('/').includes(seg)).length >= PLAYERS_PER_MATCH
            )
          );
          if (groupable.length < PLAYERS_PER_MATCH) continue;
          const match = getMatchByPlayOrder(groupable, 4);
          if (match) court.match = match;
        }
      }
    }
    return planned;
  };

  const findBestPattern = (baseMembers: Member[]): Court[] => {
    let bestPattern: Court[] | null = null;
    let bestCost = Infinity;
    let stableCount = 0;
    for (let i = 0; i < NUM_SIMULATIONS; i++) {
      const pattern = simulateOnePattern(baseMembers);
      const cost = calculatePatternCost(pattern, baseMembers);
      if (cost < bestCost) {
        bestCost = cost;
        bestPattern = pattern;
        stableCount = 0;
      } else {
        stableCount++;
        if (stableCount >= STABLE_COUNT_LIMIT) break;
      }
    }
    const hasFirstTimers = config.orderFirstMatchByList && baseMembers.some(m => m.isActive && m.playCount === 0);
    if (config.levelPriority === 'forced' && !hasFirstTimers && (bestPattern === null || bestPattern.some(c => c.match === null))) {
      const relaxedMembers = baseMembers.map(m => ({ ...m, playCount: Math.max(1, m.playCount), lastPlayedTime: 0 }));
      stableCount = 0;
      for (let i = 0; i < NUM_SIMULATIONS; i++) {
        const pattern = simulateOnePattern(relaxedMembers);
        const cost = calculatePatternCost(pattern, baseMembers);
        if (cost < bestCost) {
          bestCost = cost;
          bestPattern = pattern;
          stableCount = 0;
        } else {
          stableCount++;
          if (stableCount >= STABLE_COUNT_LIMIT) break;
        }
      }
    }
    return bestPattern ?? Array.from({ length: config.courtCount }, (_, i) => ({ id: i + 1, match: null }));
  };

  const getEffectiveMembers = (mems: Member[]): Member[] => {
    if (config.pairEnabled) return mems;
    return mems.map(m => ({ ...m, fixedPairMemberId: null }));
  };

  const regeneratePlannedMatches = (targetMembers?: Member[]) => {
    const baseMembers = JSON.parse(JSON.stringify(targetMembers || members)) as Member[];
    setNextMatches(findBestPattern(getEffectiveMembers(baseMembers)));
  };

  const handleBulkAction = () => {
    const currentSnapshot: Snapshot = {
      courts: JSON.parse(JSON.stringify(courts)),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setPastSnapshots(prev => [currentSnapshot, ...prev].slice(0, MAX_SNAPSHOT_COUNT));
    setViewingSnapshotIdx(-1);

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (config.bulkOnlyMode) {
      const matchesToApply = [...nextMatches];
      // 200ms 表示ディレイの間に members が変化してもよいよう、事前に計算を完了させる
      let nextMembersState = [...members];
      const newHistoryEntries: MatchRecord[] = [];
      matchesToApply.forEach(c => {
        if (c?.match) {
          const ids = matchPlayerIds(c.match);
          const names = ids.map(id => nextMembersState.find(m => m.id === id)?.name || '?');
          newHistoryEntries.push({
            id: Date.now().toString() + c.id,
            timestamp,
            courtId: c.id,
            players: names,
            playerIds: ids,
            levelPattern: c.match.levelPattern
          });
          nextMembersState = calculateNextMemberState(nextMembersState, c.match.p1, c.match.p2, c.match.p3, c.match.p4);
        }
      });
      const finalMembersState = nextMembersState;
      const finalHistoryEntries = newHistoryEntries;
      setCourts(prev => prev.map(c => ({ ...c, match: null })));
      setNextMatches(prev => prev.map(c => ({ ...c, match: null })));
      setTimeout(() => {
        setMatchHistory(prev => [...finalHistoryEntries, ...prev].slice(0, MAX_HISTORY_COUNT));
        setMembers(finalMembersState);
        setCourts(matchesToApply);
        setHasUserConfirmedRegen(false);
        regeneratePlannedMatches(finalMembersState);
        prevMembersRef.current = JSON.parse(JSON.stringify(finalMembersState));
      }, 200);
    } else {
      const baseMembers = JSON.parse(JSON.stringify(members)) as Member[];
      const matchesToApply = findBestPattern(getEffectiveMembers(baseMembers));
      // 200ms 表示ディレイの間に members が変化してもよいよう、事前に計算を完了させる
      let nextMembersState: Member[] = [...members];
      const newHistoryEntries: MatchRecord[] = [];
      matchesToApply.forEach(c => {
        if (c?.match) {
          const ids = matchPlayerIds(c.match);
          const names = ids.map(id => nextMembersState.find(m => m.id === id)?.name || '?');
          newHistoryEntries.push({
            id: Date.now().toString() + c.id,
            timestamp,
            courtId: c.id,
            players: names,
            playerIds: ids,
            levelPattern: c.match.levelPattern
          });
          nextMembersState = calculateNextMemberState(nextMembersState, c.match.p1, c.match.p2, c.match.p3, c.match.p4);
        }
      });
      const finalMembersState = nextMembersState;
      const finalHistoryEntries = newHistoryEntries;
      setCourts(prev => prev.map(c => ({ ...c, match: null })));
      setTimeout(() => {
        setMatchHistory(prev => [...finalHistoryEntries, ...prev].slice(0, MAX_HISTORY_COUNT));
        setMembers(finalMembersState);
        setCourts(matchesToApply);
      }, 200);
    }
  };

  const generateNextMatch = (courtId: number) => {
    if (config.bulkOnlyMode) return;
    const match = getMatchForCourt(courts, getEffectiveMembers(members), courtId);
    if (!match) return alert('待機メンバーが足りません');
    setPastSnapshots([]);
    setViewingSnapshotIdx(-1);
    const ids = matchPlayerIds(match);
    const names = ids.map(id => members.find(m => m.id === id)?.name || '?');
    setMatchHistory(prev => [{
      id: Date.now().toString() + courtId,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      courtId,
      players: names,
      playerIds: ids,
      levelPattern: match.levelPattern
    }, ...prev].slice(0, MAX_HISTORY_COUNT));
    applyMatchToMembers(match.p1, match.p2, match.p3, match.p4);
    setCourts(prev => prev.map(c => c.id === courtId ? { ...c, match } : c));
  };

  const finishMatch = (courtId: number) => {
    setSelectedSwap(null);
    if (!config.bulkOnlyMode) {
      setPastSnapshots([]);
      setViewingSnapshotIdx(-1);
    }
    setCourts(prev => prev.map(c => c.id === courtId ? { ...c, match: null } : c));
  };

  const changeZoom = (d: number) =>
    setConfig(p => ({ ...p, zoomLevel: Math.max(0.5, Math.min(2.0, p.zoomLevel + d)) }));

  const changeNameFontSize = (d: number) =>
    setConfig(p => ({ ...p, nameFontSizeModifier: Math.max(0.5, Math.min(2.0, p.nameFontSizeModifier + d)) }));

  const getDynamicFontSize = (name: string = '', mod: number = 1.0) => {
    if (!name) return '1rem';
    const len = name.split('').reduce((acc, char) => acc + (/[\x20-\x7E]/.test(char) ? 0.6 : 1.0), 0);
    const base = len <= 2 ? '3.5rem' : len <= 4 ? '2.8rem' : len <= 6 ? '2rem' : len <= 8 ? '1.6rem' : '1.3rem';
    return `calc(${base} * ${mod})`;
  };

  const handleSwap = (target: SwapTarget) => {
    if (!selectedSwap) {
      setSelectedSwap(target);
      return;
    }

    const source = selectedSwap;
    const dest = target;

    if (source.memberId === dest.memberId) { setSelectedSwap(null); return; }
    if (source.isPlanned || dest.isPlanned) { setSelectedSwap(null); return; }
    if (!source.courtId && !dest.courtId) { setSelectedSwap(null); return; }

    // 試合中のメンバー同士の入れ替えかどうかを判定
    const isBothInMatch = !!(source.courtId && dest.courtId);
    const isSwapWithWaiting = !source.courtId || !dest.courtId;

    // 1. nextCourts を純粋計算で求める
    const nextCourts = courts.map(c => {
      if (!c.match) return c;
      let newMatch = { ...c.match };
      if (source.courtId === c.id && source.position) {
        newMatch = { ...newMatch, [source.position]: dest.memberId };
      }
      if (dest.courtId === c.id && dest.position) {
        newMatch = { ...newMatch, [dest.position]: source.memberId };
      }
      if (source.courtId === c.id || dest.courtId === c.id) {
        return { ...c, match: newMatch };
      }
      return c;
    });

    // 2. nextMembers を純粋計算で求める
    let nextMembers = [...members];
    if (isBothInMatch) {
      // 試合中のメンバー同士の入れ替えの場合も pairHistory / matchHistory を正しく更新する
      const affectedCourtIds = new Set([source.courtId!, dest.courtId!]);
      affectedCourtIds.forEach(cId => {
        const court = courts.find(c => c.id === cId);
        if (court?.match) {
          nextMembers = revertMemberState(nextMembers, court.match.p1, court.match.p2, court.match.p3, court.match.p4);
        }
      });
      nextCourts.forEach(c => {
        if (c.match && affectedCourtIds.has(c.id)) {
          nextMembers = calculateNextMemberState(nextMembers, c.match.p1, c.match.p2, c.match.p3, c.match.p4);
        }
      });
    } else {
      // 試合中のメンバーと待機メンバーの入れ替えの場合のみ、試合数などの変動処理を行う
      [source, dest].forEach(s => {
        if (s.courtId) {
          const court = courts.find(c => c.id === s.courtId);
          if (court?.match) {
            nextMembers = revertMemberState(nextMembers, court.match.p1, court.match.p2, court.match.p3, court.match.p4);
          }
        }
      });
      // 試合数変動が必要な場合のみ再計算
      nextCourts.forEach(c => {
        if (c.match && (c.id === source.courtId || c.id === dest.courtId)) {
          nextMembers = calculateNextMemberState(nextMembers, c.match.p1, c.match.p2, c.match.p3, c.match.p4);
        }
      });
    }

    // 3. nextHistory を純粋計算で求める（直近1件のみ更新）
    const nextHistory = [...matchHistory];
    nextCourts.forEach(c => {
      if (c.match && (c.id === source.courtId || c.id === dest.courtId)) {
        const targetHistIdx = nextHistory.findIndex(h => h.courtId === c.id);
        if (targetHistIdx !== -1) {
          const ids = matchPlayerIds(c.match);
          nextHistory[targetHistIdx] = {
            ...nextHistory[targetHistIdx],
            playerIds: ids,
            players: ids.map(id => nextMembers.find(m => m.id === id)?.name || '?'),
            levelPattern: getCommonLevel(ids, nextMembers)
          };
        }
      }
    });

    // 4. フラットにまとめてステートを更新
    setCourts(nextCourts);
    setMembers(nextMembers);
    setMatchHistory(nextHistory);

    // 待機メンバーとの入れ替えがあった場合のみ、次回の予定を再計算
    if (isSwapWithWaiting && config.bulkOnlyMode) {
      regeneratePlannedMatches(nextMembers);
    }

    setSelectedSwap(null);
  };

  const waitingMembers = useMemo(() => {
    const playingIds = collectPlayingIds(courts);
    return members.filter(m => m.isActive && !playingIds.has(m.id));
  }, [members, courts]);

  const editingMember = editingPairMemberId !== null
    ? displayMembers.find(m => m.id === editingPairMemberId) ?? null
    : null;

  const pairCandidates = editingMember !== null
    ? displayMembers
      .filter(m =>
        m.id !== editingPairMemberId &&
        m.isActive &&
        (!m.fixedPairMemberId || m.fixedPairMemberId === editingPairMemberId) &&
        m.level === editingMember.level
      )
      .sort((a, b) => {
        if (a.id === editingMember.lastPairMemberId) return -1;
        if (b.id === editingMember.lastPairMemberId) return 1;
        return 0;
      })
    : [];

  const CourtCard = ({ court, isPlanned = false, isPast = false }: { court: Court; isPlanned?: boolean; isPast?: boolean }) => {
    const courtHeight = 140 * config.zoomLevel;
    const borderColor = isPlanned ? 'border-gray-500' : 'border-slate-900';
    const bgColor = isPlanned ? 'bg-gray-100' : 'bg-white';
    return (
      <div
        className={`relative rounded-xl shadow-md border overflow-hidden flex border-l-8 ${borderColor} ${bgColor} ${isPlanned && !config.bulkOnlyMode ? 'opacity-80 border-orange-200 bg-orange-50/50' : ''}`}
        style={{ height: `${courtHeight}px`, minHeight: `${courtHeight}px` }}
      >
        <div className={`w-12 shrink-0 relative border-r border-gray-100 ${isPlanned ? 'bg-gray-200/50' : 'bg-slate-50'}`}>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span className={`font-black text-2xl ${isPlanned ? 'text-gray-500' : 'text-slate-900'}`}>{court.id}</span>
            {config.levelPriority === 'perCourt' && config.showLevelInMatch && (
              <LevelBadge level={config.courtLevels[court.id - 1] || 'A/B/C'} />
            )}
          </div>
          {!config.bulkOnlyMode && !isPlanned && !isPast && court.match ? (
            <button
              onClick={() => finishMatch(court.id)}
              className="absolute top-1.5 left-1/2 -translate-x-1/2 w-8 h-8 flex items-center justify-center bg-red-100 text-red-600 hover:bg-red-600 hover:text-white rounded-full transition-all z-10 shadow-sm border border-red-200"
              title="試合終了"
            >
              <X size={18} strokeWidth={3} />
            </button>
          ) : null}
        </div>
        <div className="flex-1 p-2 flex flex-col justify-center overflow-hidden">
          {court.match ? (
            <div className="flex items-center gap-2 h-full">
              <div className="flex-1 grid grid-cols-2 gap-2 h-full">
                {[1, 2].map(pIdx => {
                  const isFixed = config.pairEnabled && (pIdx === 1
                    ? members.find(m => m.id === court.match!.p1)?.fixedPairMemberId === court.match!.p2
                    : members.find(m => m.id === court.match!.p3)?.fixedPairMemberId === court.match!.p4);
                  return (
                  <div key={pIdx} className={`rounded-lg flex flex-col justify-center items-stretch border px-3 overflow-hidden relative ${pIdx === 1 ? 'bg-blue-50/30 border-blue-100' : 'bg-red-50/30 border-red-100'}`}>
                    {(pIdx === 1 ? ['p1', 'p2'] as const : ['p3', 'p4'] as const).map((pKey, i) => {
                      const mId = court.match![pKey];
                      const mName = members.find(m => m.id === mId)?.name;
                      const isSelected = selectedSwap?.memberId === mId;
                      return (
                        <div key={pKey} className="h-1/2 flex items-center">
                          <button
                            disabled={(config.bulkOnlyMode && !config.showWaitingInBulkMode && !isPlanned) || isPlanned || isPast}
                            onClick={() => handleSwap({ memberId: mId, courtId: court.id, position: pKey, isPlanned })}
                            className={`w-full leading-tight font-black whitespace-nowrap overflow-hidden text-ellipsis transition-all rounded px-1 ${isPlanned ? 'text-gray-600' : 'text-black'} ${i === 1 ? 'text-right' : 'text-left'} ${isSelected ? 'bg-yellow-200 ring-2 ring-yellow-400' : 'hover:bg-black/5'}`}
                            style={{ fontSize: getDynamicFontSize(mName, config.nameFontSizeModifier * 0.9) }}
                          >
                            {mName}
                          </button>
                        </div>
                      );
                    })}
                    {isFixed && (
                      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none">
                        <LinkIcon size={12} className="text-indigo-400/70" />
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          ) : (
            !isPlanned && !isPast && !config.bulkOnlyMode ? (
              <button
                onClick={() => generateNextMatch(court.id)}
                className="w-full h-full border-2 border-dashed border-gray-300 text-gray-400 font-black text-xl rounded-lg flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors italic"
              >
                <Play size={20} fill="currentColor" /> 割当
              </button>
            ) : (
              <div className="text-gray-300 font-bold text-center italic">No Match</div>
            )
          )}
        </div>
      </div>
    );
  };

  const navTabs: { id: TabId; icon: React.ComponentType<{ size: number; strokeWidth: number }>; label: string }[] = [
    { id: 'dashboard', icon: Play, label: '試合' },
    { id: 'members', icon: Users, label: '名簿' },
    { id: 'history', icon: History, label: '履歴' },
    { id: 'settings', icon: Settings, label: '設定' },
    { id: 'info', icon: Info, label: '情報' },
  ];

  return (
    <div className="min-h-screen bg-gray-200 text-gray-900 pb-24 font-sans overflow-x-hidden">
      <header className="bg-blue-900 text-white px-4 py-3 shadow-md flex justify-between items-center sticky top-0 z-20">
        <h1 className="text-xl font-bold flex items-center gap-2"><Trophy size={20} /> D.M.</h1>
        <div className="flex items-center gap-2">
          {activeTab === 'dashboard' && (
            <>
              <div className="flex items-center bg-black/20 rounded-lg p-0.5 mr-1">
                <button onClick={() => changeZoom(-0.1)} className="p-1.5 hover:bg-white/10 rounded"><ZoomOut size={16} /></button>
                <button onClick={() => changeZoom(0.1)} className="p-1.5 hover:bg-white/10 rounded"><ZoomIn size={16} /></button>
              </div>
              <div className="flex items-center bg-black/20 rounded-lg p-0.5 mr-2">
                <button onClick={() => changeNameFontSize(-0.1)} className="p-1.5 hover:bg-white/10 rounded"><ZoomOut size={16} /></button>
                <div className="px-0.5 text-white/50"><Type size={14} /></div>
                <button onClick={() => changeNameFontSize(0.1)} className="p-1.5 hover:bg-white/10 rounded"><ZoomIn size={16} /></button>
              </div>
              <button onClick={handleBulkAction} className="bg-orange-600 text-white px-4 py-2 rounded-full text-xs font-black shadow-lg border border-orange-400">一括更新</button>
            </>
          )}
        </div>
      </header>
      <main className="p-2 w-full max-w-[1400px] mx-auto">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {showScheduleNotice && (
              <div className="bg-orange-100 border border-orange-200 text-orange-800 px-4 py-2 rounded-lg flex items-center gap-2 animate-bounce">
                <AlertCircle size={18} />
                <span className="text-sm font-bold">状況に合わせて予定を更新しました</span>
              </div>
            )}
            <div className="flex items-center justify-between bg-white/40 p-1.5 rounded-xl border border-white/60 shadow-inner">
              <button
                onClick={() => setViewingSnapshotIdx(prev => Math.min(pastSnapshots.length - 1, prev + 1))}
                disabled={viewingSnapshotIdx >= pastSnapshots.length - 1}
                className={`p-2 rounded-lg transition-colors ${viewingSnapshotIdx >= pastSnapshots.length - 1 ? 'text-gray-300' : 'text-blue-700 bg-white shadow-sm hover:bg-blue-50'}`}
              >
                <ChevronLeft size={20} />
              </button>
              <div className="text-center">
                <div className="font-black text-sm text-slate-900">
                  {viewingSnapshotIdx === -1 ? '最新の対戦' : `${viewingSnapshotIdx + 1}回前 (${pastSnapshots[viewingSnapshotIdx].timestamp})`}
                </div>
              </div>
              <button
                onClick={() => setViewingSnapshotIdx(prev => prev - 1)}
                disabled={viewingSnapshotIdx === -1}
                className={`p-2 rounded-lg transition-colors ${viewingSnapshotIdx === -1 ? 'text-gray-300' : 'text-blue-700 bg-white shadow-sm hover:bg-blue-50'}`}
              >
                <ChevronRight size={20} />
              </button>
            </div>
            <section className="grid grid-cols-1 landscape:grid-cols-2 gap-4">
              {(viewingSnapshotIdx === -1 ? courts : pastSnapshots[viewingSnapshotIdx].courts).map(court => (
                <CourtCard key={court.id} court={court} isPast={viewingSnapshotIdx !== -1} />
              ))}
            </section>
            {viewingSnapshotIdx === -1 && (
              <>
                {(!config.bulkOnlyMode || (config.bulkOnlyMode && config.showWaitingInBulkMode)) && (
                  <section className="bg-white/50 rounded-xl p-3 border border-white/80 shadow-sm mt-4">
                    <div className="flex justify-between items-center mb-2">
                      <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1">
                        <Users size={12} /> 待機中 ({waitingMembers.length})
                      </h3>
                      {selectedSwap && (
                        <span className="text-[10px] font-black text-orange-600 animate-pulse flex items-center gap-1">
                          <RotateCcw size={10} /> 入れ替え対象を選択中...
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {waitingMembers.length > 0 ? (
                        waitingMembers.map(m => {
                          const isSelected = selectedSwap?.memberId === m.id;
                          const fontSize = `calc(1.6rem * ${config.nameFontSizeModifier})`;
                          return (
                            <button
                              key={m.id}
                              onClick={() => handleSwap({ memberId: m.id })}
                              className={`px-4 py-2 rounded-full font-bold shadow-sm border transition-all animate-in fade-in zoom-in duration-200 flex items-center gap-2 ${isSelected ? 'bg-yellow-200 border-yellow-400 ring-2 ring-yellow-400 text-yellow-900' : 'bg-white border-gray-100 text-slate-700 hover:bg-gray-50'}`}
                            >
                              {config.pairEnabled && m.fixedPairMemberId && <LinkIcon size={10} className="text-indigo-400 shrink-0" />}
                              <span style={{ fontSize }}>{m.name}</span>
                              <span className="text-[10px] text-gray-400 font-bold bg-gray-50 px-1.5 py-0.5 rounded border border-gray-100">
                                {m.playCount}{m.imputedPlayCount > 0 && <span>({m.imputedPlayCount})</span>}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <span className="text-xs text-gray-300 italic py-1">待機中のメンバーはいません</span>
                      )}
                    </div>
                  </section>
                )}
                {config.bulkOnlyMode && (
                  <section className="grid grid-cols-1 landscape:grid-cols-2 gap-4 mt-8 pb-8">
                    <h2 className="col-span-full font-black text-xl text-gray-600 border-l-8 border-gray-500 pl-3">次回の予定</h2>
                    {nextMatches.map(court => <CourtCard key={court.id} court={court} isPlanned={true} />)}
                  </section>
                )}
              </>
            )}
          </div>
        )}
        {activeTab === 'members' && (
          <div className="space-y-3 max-w-2xl mx-auto">
            <div className="flex justify-between items-center p-2">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-xl text-gray-700">名簿 ({members.filter(m => m.isActive).length}/{members.length})</h2>
                <button
                  onClick={() => setConfig(prev => ({ ...prev, pairEnabled: !prev.pairEnabled }))}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${config.pairEnabled ? 'bg-indigo-600 text-white borderindigo-600' : 'bg-gray-100 text-gray-400 border-gray-300'}`}
                >
                  {config.pairEnabled ? 'ペア有効' : 'ペア無効'}
                </button>
              </div>
              <button onClick={addMember} className="bg-green-600 text-white px-5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1 shadow-lg">
                <Plus size={20} />選手追加
              </button>
            </div>
            <div className="flex justify-between items-center px-2 pb-2">
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                <button onClick={resetToSavedOrder} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><RotateCcw size={14} /> 保存した順</button>
                <button onClick={sortByName} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><SortAsc size={14} /> 名前順</button>
                <button onClick={sortByMemo} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><StickyNote size={14} /> メモ順</button>
                <button onClick={sortByLevel} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><BarChart3 size={14} /> レベル順</button>
                <button onClick={sortByActive} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><UserCheck size={14} /> 参加中</button>
                <button onClick={sortByPair} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-xs font-bold text-gray-600 shadow-sm active:bg-gray-50"><LinkIcon size={14} /> ペア有</button>
              </div>
              <button onClick={saveCurrentOrder} className="shrink-0 flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 border border-blue-500 rounded-full text-xs font-bold text-white shadow-md active:bg-blue-700 transition-colors ml-4">
                <Save size={14} /> 順序を保存
              </button>
            </div>
            <div className="bg-white rounded-2xl shadow-sm divide-y overflow-hidden relative">
              {displayMembers.map((m, idx) => (
                <div
                  key={m.id}
                  draggable={true}
                  onDragStart={() => onDragStart(idx)}
                  onDragOver={(e) => onDragOver(e, idx)}
                  onDragEnd={onDragEnd}
                  className={`p-4 flex items-center gap-2 ${!m.isActive ? 'bg-gray-50 opacity-40' : ''} ${draggedIndex === idx ? 'opacity-20 bg-blue-100' : ''}`}
                >
                  <div className="p-2 cursor-grab active:cursor-grabbing text-gray-300"><GripVertical size={20} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <input
                        value={m.name}
                        onChange={e => syncMemberUpdate(displayMembers.map(x => x.id === m.id ? { ...x, name: e.target.value } : x))}
                        className="flex-1 font-bold text-xl bg-transparent outline-none focus:text-blue-600 min-w-0"
                      />
                      <div className="flex items-center gap-1 bg-gray-50 px-2 py-1 rounded-lg border border-gray-200 shrink-0">
                        <StickyNote size={12} className="text-gray-400" />
                        <input
                          value={m.memo}
                          maxLength={12}
                          onChange={e => syncMemberUpdate(displayMembers.map(x => x.id === m.id ? { ...x, memo: e.target.value } : x))}
                          className="w-16 text-xs font-bold bg-transparent outline-none text-gray-600"
                          placeholder="メモ"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-1 flex-wrap">
                      <div className="relative group">
                        <select
                          value={m.level}
                          onChange={(e) => handleLevelChange(m.id, e.target.value as LevelPattern)}
                          className="absolute inset-0 opacity-0 cursor-pointer z-10 w-full"
                        >
                          {LEVEL_PATTERNS.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <LevelBadge level={m.level} />
                      </div>
                      <button
                        onClick={() => setEditingPairMemberId(m.id)}
                        className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded border ${m.fixedPairMemberId ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'text-gray-400 border-dashed border-gray-300'}`}
                      >
                        {m.fixedPairMemberId
                          ? <><LinkIcon size={12} />{displayMembers.find(x => x.id === m.fixedPairMemberId)?.name}</>
                          : <><Unlink size={12} />ペアなし</>}
                      </button>
                      <span className="text-xs text-gray-400 font-bold">
                        試合数: {m.playCount}{m.imputedPlayCount > 0 && <span className="text-gray-300 ml-1">({m.imputedPlayCount})</span>}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const next = displayMembers.map(x => x.id === m.id ? { ...x, isActive: !x.isActive } : x);
                      if (checkChangeConfirmation(next)) syncMemberUpdate(next);
                    }}
                    className={`px-4 py-2 rounded-xl font-bold border-2 shrink-0 ${m.isActive ? 'border-blue-600 text-blue-600 bg-blue-50' : 'border-gray-200 text-gray-300'}`}
                  >
                    {m.isActive ? '参加' : '休み'}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`${m.name}を削除してよろしいですか？`)) {
                        const next = displayMembers.filter(x => x.id !== m.id);
                        if (checkChangeConfirmation(next)) {
                          setDisplayMembers(next);
                          setMembers(prev => prev.filter(x => x.id !== m.id));
                        }
                      }
                    }}
                    className="text-gray-200 hover:text-red-500 px-2 shrink-0"
                  >
                    <Trash2 size={24} />
                  </button>
                </div>
              ))}
              {editingPairMemberId && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setEditingPairMemberId(null)}>
                  <div className="bg-white rounded-xl shadow-xl w-[calc(100%-2rem)] max-w-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
                    <div className="bg-gray-100 px-4 py-3 flex justify-between items-center border-b">
                      <h3 className="font-bold text-lg">ペアを選択</h3>
                      <button onClick={() => setEditingPairMemberId(null)} className="text-gray-500"><X size={20} /></button>
                    </div>
                    <div className="max-h-[60vh] overflow-y-auto p-2">
                      <button
                        onClick={() => updateFixedPair(editingPairMemberId, null)}
                        className="w-full text-left px-4 py-3 hover:bg-red-50 text-red-600 font-bold border-b flex items-center gap-2"
                      >
                        <Unlink size={16} /> ペアを解消
                      </button>
                      {pairCandidates.map(candidate => (
                        <button
                          key={candidate.id}
                          onClick={() => updateFixedPair(editingPairMemberId, candidate.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-blue-50 font-bold border-b flex items-center gap-2 ${editingMember?.fixedPairMemberId === candidate.id ? 'bg-blue-50 text-blue-700' : 'text-gray-700'}`}
                        >
                          <LinkIcon size={16} className="text-gray-400" />{candidate.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {activeTab === 'history' && (
          <div className="bg-white rounded-2xl shadow-sm overflow-hidden max-w-2xl mx-auto">
            <table className="w-full text-left">
              <thead className="bg-gray-50 text-gray-400">
                <tr>
                  <th className="p-4 text-xs font-bold uppercase">時刻</th>
                  <th className="p-4 text-xs font-bold uppercase">対戦</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {matchHistory.map(h => (
                  <tr key={h.id}>
                    <td className="p-4 text-gray-400 font-mono text-sm whitespace-nowrap">{h.timestamp}</td>
                    <td className="p-4 font-bold text-base flex items-center gap-2">
                      {config.levelPriority !== 'none' && h.levelPattern && <LevelBadge level={h.levelPattern} />}
                      {h.players[0]}, {h.players[1]} <span className="text-gray-300 font-normal italic">vs</span> {h.players[2]}, {h.players[3]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {activeTab === 'settings' && (
          <div className="bg-white rounded-2xl shadow-sm p-8 space-y-8 max-w-2xl mx-auto">
            <div>
              <label className="block text-sm font-bold text-gray-400 mb-6 uppercase tracking-[0.2em]">
                コート数: <span className="text-blue-600 text-2xl ml-2">{config.courtCount}</span>
              </label>
              <input
                type="range" min="1" max="8" value={config.courtCount}
                onChange={e => handleCourtCountChange(parseInt(e.target.value))}
                className="w-full h-3 bg-gray-100 rounded-lg appearance-none cursor-pointer accent-blue-600"
                style={{ WebkitAppearance: 'none' }}
              />
            </div>
            <div className="space-y-4 pt-4 border-t border-gray-100">
              <span className="block text-sm font-bold text-gray-400 uppercase tracking-widest">名簿データの管理</span>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={exportMembers} className="py-3 bg-indigo-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm active:bg-indigo-700 transition-colors">
                  <Download size={18} /> 退避(保存)
                </button>
                <button onClick={() => fileInputRef.current?.click()} className="py-3 bg-white text-indigo-600 border-2 border-indigo-600 rounded-xl font-bold flex items-center justify-center gap-2 active:bg-indigo-50 transition-colors">
                  <Upload size={18} /> 復元(読込)
                </button>
                <input type="file" ref={fileInputRef} onChange={importMembers} accept=".json" className="hidden" />
              </div>
            </div>
            <div className="flex items-center justify-between py-6 border-y border-gray-50">
              <div className="flex-1 pr-4 flex flex-col">
                <span className="font-bold text-lg text-gray-700">1巡目の試合は名簿順</span>
                <span className="text-xs text-gray-400 leading-tight">未出場の人が4人以上いる場合、名簿の上位から（制約無視で）割り当てます</span>
              </div>
              <button
                onClick={() => {
                  const next = { ...config, orderFirstMatchByList: !config.orderFirstMatchByList };
                  if (checkChangeConfirmation(undefined, next)) setConfig(next);
                }}
                className={`shrink-0 w-14 h-7 rounded-full relative transition-colors ${config.orderFirstMatchByList ? 'bg-blue-600' : 'bg-gray-200'}`}
              >
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-md ${config.orderFirstMatchByList ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
            <div className="py-6 border-b border-gray-50">
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-4 flex flex-col">
                  <span className="font-bold text-lg text-gray-700">レベル優先モード</span>
                  <span className="text-xs text-gray-400 leading-tight">レベルを考慮して組み合わせます（強制：一致必須、強：一致優先、弱：分散優先、コート毎：コートごとに受け入れレベルを指定）</span>
                </div>
                <div className="relative">
                  <select
                    value={config.levelPriority}
                    onChange={(e) => {
                      const next = { ...config, levelPriority: e.target.value as LevelPriority };
                      if (checkChangeConfirmation(undefined, next)) setConfig(next);
                    }}
                    className="bg-gray-100 border-none rounded-lg px-3 py-2 text-sm font-bold text-gray-700 appearance-none pr-8 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="none">なし</option>
                    <option value="weak">弱</option>
                    <option value="strong">強</option>
                    <option value="forced">強制</option>
                    <option value="perCourt">コート毎</option>
                  </select>
                  <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400" />
                </div>
              </div>
              {config.levelPriority === 'perCourt' && (
                <div className="mt-4 space-y-2">
                  {config.courtLevels.map((lvl, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <span className="text-sm font-bold text-gray-500 w-16 shrink-0">コート{idx + 1}</span>
                      <div className="relative group">
                        <select
                          value={lvl}
                          onChange={(e) => handleCourtLevelChange(idx, e.target.value as LevelPattern)}
                          className="absolute inset-0 opacity-0 cursor-pointer z-10 w-full"
                        >
                          {LEVEL_PATTERNS.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <LevelBadge level={lvl} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={`flex items-center justify-between py-6 border-b border-gray-50 transition-opacity ${config.levelPriority !== 'perCourt' ? 'opacity-30' : ''}`}>
              <div className="flex-1 pr-4 flex flex-col">
                <span className="font-bold text-lg text-gray-700">試合画面にレベルを表示する</span>
                <span className="text-xs text-gray-400 leading-tight">「コート毎」モード時に、試合画面のコートにレベルバッジを表示します</span>
              </div>
              <button
                disabled={config.levelPriority !== 'perCourt'}
                onClick={() => setConfig(prev => ({ ...prev, showLevelInMatch: !prev.showLevelInMatch }))}
                className={`shrink-0 w-14 h-7 rounded-full relative transition-colors ${config.showLevelInMatch && config.levelPriority === 'perCourt' ? 'bg-blue-600' : 'bg-gray-200'}`}
              >
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-md ${config.showLevelInMatch && config.levelPriority === 'perCourt' ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
            <div className="space-y-0">
              <div className="flex items-center justify-between py-6 border-b border-gray-50">
                <div className="flex-1 pr-4 flex flex-col">
                  <span className="font-bold text-lg text-gray-700">一括進行モード</span>
                  <span className="text-xs text-gray-400 leading-tight">一括更新のみ可能となり、次回の予定が表示されます</span>
                </div>
                <button
                  onClick={() => setConfig(prev => ({ ...prev, bulkOnlyMode: !prev.bulkOnlyMode }))}
                  className={`shrink-0 w-14 h-7 rounded-full relative transition-colors ${config.bulkOnlyMode ? 'bg-blue-600' : 'bg-gray-200'}`}
                >
                  <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-md ${config.bulkOnlyMode ? 'left-8' : 'left-1'}`} />
                </button>
              </div>
              <div className={`flex items-center justify-between py-6 border-b border-gray-50 transition-opacity ${!config.bulkOnlyMode ? 'opacity-30' : ''}`}>
                <div className="flex-1 pr-4 flex flex-col">
                  <span className="font-bold text-lg text-gray-700">待機中のメンバーを表示する</span>
                  <span className="text-xs text-gray-400 leading-tight">一括更新モード時も待機リストを表示し、メンバーの入れ替えを可能にします</span>
                </div>
                <button
                  disabled={!config.bulkOnlyMode}
                  onClick={() => setConfig(prev => ({ ...prev, showWaitingInBulkMode: !prev.showWaitingInBulkMode }))}
                  className={`shrink-0 w-14 h-7 rounded-full relative transition-colors ${config.showWaitingInBulkMode && config.bulkOnlyMode ? 'bg-blue-600' : 'bg-gray-200'}`}
                >
                  <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-md ${config.showWaitingInBulkMode && config.bulkOnlyMode ? 'left-8' : 'left-1'}`} />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between py-6 border-b border-gray-50">
              <div className="flex-1 pr-4 flex flex-col">
                <span className="font-bold text-lg text-gray-700">メモ欄のデフォルト</span>
                <span className="text-xs text-gray-400 leading-tight">新しく選手を追加した際のメモ欄の初期値を設定します</span>
              </div>
              <div className="relative">
                <select
                  value={config.memoDefault}
                  onChange={(e) => setConfig(prev => ({ ...prev, memoDefault: e.target.value as 'none' | 'yyyymm' }))}
                  className="bg-gray-100 border-none rounded-lg px-3 py-2 text-sm font-bold text-gray-700 appearance-none pr-8 focus:ring-2 focus:ring-blue-500"
                >
                  <option value="none">なし</option>
                  <option value="yyyymm">年月</option>
                </select>
                <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400" />
              </div>
            </div>
            <div className="flex items-center justify-between py-6 border-b border-gray-50">
              <div className="flex-1 pr-4 flex flex-col">
                <span className="font-bold text-lg text-gray-700">日付が変わったら履歴をリセット</span>
                <span className="text-xs text-gray-400 leading-tight">日付が変わったタイミングで自動で試合数と履歴をリセットします</span>
              </div>
              <button
                onClick={() => setConfig(prev => ({ ...prev, resetHistoryOnDayChange: !prev.resetHistoryOnDayChange }))}
                className={`shrink-0 w-14 h-7 rounded-full relative transition-colors ${config.resetHistoryOnDayChange ? 'bg-blue-600' : 'bg-gray-200'}`}
              >
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-md ${config.resetHistoryOnDayChange ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
            <div className="space-y-4">
              <button onClick={resetPlayCountsOnly} className="w-full py-4 bg-gray-50 text-gray-700 rounded-2xl font-bold flex items-center justify-center gap-3 border active:bg-gray-100 transition-colors">
                <RotateCcw size={20} /> 試合数と履歴をリセット
              </button>
              <button
                onClick={() => { if (confirm('全てリセットしますか？')) { localStorage.clear(); location.reload(); } }}
                className="w-full py-4 bg-red-50 text-red-500 rounded-2xl font-bold border border-red-100 active:bg-red-100 transition-colors"
              >
                データを完全消去
              </button>
            </div>
          </div>
        )}
        {activeTab === 'info' && isNewUrl !== null && (
          <div className="bg-white rounded-2xl shadow-sm p-8 space-y-6 max-w-2xl mx-auto text-sm leading-relaxed text-gray-700">
            {isNewUrl ? (
              <>
                <p>よろしければ、以下のボタンからこのアプリの開発／運用費用に対するご支援をお願いいたします。</p>
                <div ref={ofuseContainerRef} className="flex justify-center min-h-[60px]" />
                <p>旧URLの画面で名簿を退避している場合は、設定画面から名簿の復元を行うことができます。</p>
                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <h2 className="font-bold text-lg">【できること】</h2>
                  {FEATURE_SECTIONS.map(section => (
                    <div key={section.title}>
                      <h3 className="font-bold text-base mb-1">{section.title}</h3>
                      <ul className="list-disc pl-5 space-y-1">
                        {section.items.map(item => typeof item === 'string' ? (
                          <li key={item}>{item}</li>
                        ) : (
                          <li key={item.text}>
                            {item.text}
                            <ul className="list-disc pl-5 space-y-1 mt-1">
                              {item.subItems.map(subItem => <li key={subItem}>{subItem}</li>)}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p>
                  本アプリは新URLへ移行し、現在表示中のURLは2027/01/31までに終了します。<br />
                  設定画面から名簿の退避を行うことで、新URLで名簿の復元を行うことができます。<br />
                  お早めに移行の対応をお願いします。
                </p>
                <p>
                  新URLは以下になります。<br />
                  <a href={NEW_APP_URL} target="_blank" rel="noopener noreferrer" className="text-blue-600 font-bold underline break-all">{NEW_APP_URL}</a><br />
                  ホーム画面のショートカットやブックマークなどの登録の更新をお願いします。
                </p>
                <p>
                  なお、新URLではこのアプリの開発／運用費用に対するご支援を受け付けています。<br />
                  よろしければ、ご支援をお願いいたします。
                </p>
              </>
            )}
          </div>
        )}
      </main>
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-300 flex justify-around pb-safe z-30 shadow-[0_-5px_20px_rgba(0,0,0,0.1)]">
        {navTabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex flex-col items-center py-3 px-5 transition-colors ${activeTab === tab.id ? 'text-blue-700 scale-110' : 'text-gray-400'}`}
          >
            <tab.icon size={26} strokeWidth={activeTab === tab.id ? 3 : 2} />
            <span className="text-[10px] font-black mt-1.5">{tab.label}</span>
          </button>
        ))}
      </nav>
      <style dangerouslySetInnerHTML={{ __html: `.no-scrollbar::-webkit-scrollbar { display: none; } .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }` }} />
    </div>
  );
}
