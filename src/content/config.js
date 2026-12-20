// 《熄灯之后：反应》全局配置。数值集中于此，方便无头模拟调参。

export const CONFIG = {
  version: 2,
  prepDuration: 30,
  spawnDelay: 30,
  firstAttackDelay: 0,
  startingDream: 120,
  startingReagent: 0,
  sellRefund: 0.5,

  boarding: {
    duration: 30,
    playerSpeed: 6.4,
    roommateSpeed: 5.2,
    bedInteractRadius: 1.95,
    playerCollisionRadius: 0.42,
    nightmareCollisionRadius: 0.50,
  },

  map: {
    width: 9,
    height: 7,
    bedWidth: 2,
    bedHeight: 2,
  },

  bed: {
    maxLevel: 10,
    // 索引即当前/目标等级 1..10（0 占位），严格 2× 倍增
    income: [0, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048],
    upgradeCost: [0, 0, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600],
    upgradeReagent: [0, 0, 0, 0, 5, 12, 28, 64, 144, 320, 680],
    // 床达到这些等级时，门至少要达到对应等级
    doorGate: { 4: 2, 5: 4, 6: 5, 7: 7, 8: 8, 9: 10, 10: 11 },
  },

  door: {
    maxLevel: 12,
    // 索引即等级 1..12（0 占位）：前 6 级按比例递增，后 6 级严格 2× 成倍增加
    hp: [0, 220, 360, 600, 1000, 1700, 2900, 5800, 11600, 23200, 46400, 92800, 185600],
    upgradeCost: [0, 0, 115, 230, 460, 920, 1840, 3680, 7360, 14720, 29440, 58880, 117760],
    upgradeReagent: [0, 0, 0, 0, 6, 14, 32, 68, 145, 310, 640, 1320, 2700],
    // 方案 B：门自动回血大幅加强，按门等级从前期 2%–10%/s 成长至后期 15%–20%/s（战时同样生效）
    regenCombatByLevel: [0, 0.02, 0.045, 0.07, 0.10, 0.115, 0.13, 0.145, 0.155, 0.165, 0.175, 0.19, 0.20],
    regenIdleByLevel: [0, 0.04, 0.065, 0.09, 0.12, 0.135, 0.15, 0.165, 0.175, 0.185, 0.195, 0.21, 0.22],
    regenCombatPct: 0.02,
    regenIdlePct: 0.04,
    regenIdleDelay: 3,
  },

  repair: {
    minCost: 20,
    costRatio: 0.35,
  },

  shower: {
    cooldown: 45,
    healPct: 0.18,
    purifySeconds: 5,
  },

  acid: {
    maxStage: 6,
    maxTier: 3,
    tierMult: [0, 1.0, 1.55, 2.35],
    rangePerTier: 0.18,
    intervalPerTier: 0.045,
    unlockDiscount: 0.85,
  },

  special: {
    maxLevel: 10,
  },

  device: {
    maxLevel: 10,
  },

  blindBox: {
    baseCost: 125,
    cooldown: 12,
    openDelay: 0.65,
    vendingDiscount: 0.7,
    vendingInterval: 65,
    vendingMaxCharges: 2,
  },

  nightmare: {
    baseHp: 4400,
    baseDamage: 32,
    baseInterval: 1.75,
    hpScale: [0, 1.0, 2.2, 4.8, 10.5, 23.0, 50.0, 108.0, 230.0, 480.0, 980.0, 1950.0, 3800.0, 7200.0, 13200.0],
    dmgScale: [0, 1.0, 1.85, 3.4, 6.2, 11.2, 20.0, 36.0, 65.0, 118.0, 212.0, 380.0, 680.0, 1200.0, 2100.0],
    // 达到某等级所需累计压力经验（较旧版放慢约 40%，差值严格递增）；索引 = 等级
    pressureXpForLevel: [0, 0, 120, 285, 510, 810, 1190, 1660, 2230, 2920, 3740, 4700, 5810, 7080, 8520],
    xpPerSecond: 2.15,
    xpPerFullDoor: 45,
    xpPerElimination: 60,
    xpPerMinion: 8,
    retreatHpPct: 0.24,
    retreatLateHpPct: 0.20,
    retreatHealTargetPct: 0.80,
    retreatDuration: 9,
    retreatCooldown: 40,
    retreatMoveTimeout: 12,
    healPerSecondPct: 0.11,
    maxRetreats: Infinity,
    burnHealReduction: 0.40,
    frenzyXpStep: 800,
    frenzyDamagePerStack: 0.22,
    frenzySpeedPerStack: 0.08,
    // 攻门换房间隔大幅拉长且随机化（进入攻门状态后才开始计时）
    targetSwitchInterval: 55,
    targetSwitchIntervalMin: 36,
    targetSwitchIntervalMax: 74,
    maxLevel: 14,
    roommateAggroWeight: 0.36,
    // 84×58 大地图移动与寻路参数
    moveSpeed: 5.2,
    chaseSpeedMult: 1.15,
    attackRange: 1.15,
    repathInterval: 0.35,
  },

  pressure: {
    skillsAt: [3, 6, 9, 12, 14],
  },

  roommates: {
    count: 7,
    damageTickInterval: 2.0,
    baseDoorHp: 220,
    doorGrowthPerMinute: 220,
    baseOffense: 4,
    offenseGrowthPerMinute: 3.2,
    firstEliminationMinTime: 180,
    eliminationCooldown: 95,
    economyMult: 1.08,
    damageMult: 0.16,
    decisionIntervalMin: 0.30,
    decisionIntervalMax: 0.55,
    emergencyInterval: 0.16,
  },

  fx: {
    maxEvents: 14,
    maxFx: 72,
  },
};

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    name: '简单',
    sub: '高压试炼',
    desc: '一只强化梦魇；资源略宽裕，但不再宽松放水，必须正面击退它才能获胜。',
    hpMult: 2.05,
    dmgMult: 1.24,
    economyMult: 1.05,
    xpMult: 0.96,
    dawnSeconds: 0,
    secondary: false,
    secondaryAt: Infinity,
    accent: '#7ed9a7',
  },
  normal: {
    id: 'normal',
    name: '普通',
    sub: '长夜高压',
    desc: '一只高危梦魇；高门伤与无限四向回血压迫，必须正面击退。',
    hpMult: 2.35,
    dmgMult: 1.40,
    economyMult: 1.00,
    xpMult: 1.00,
    dawnSeconds: 0,
    secondary: false,
    secondaryAt: Infinity,
    accent: '#ffc75a',
  },
  nightmare: {
    id: 'nightmare',
    name: '噩梦',
    sub: '双魇围楼',
    desc: '主魇之外，第 5 分钟还会从黑掉的宿舍里钻出第二只梦魇；必须全部击退。',
    hpMult: 2.50,
    dmgMult: 1.48,
    economyMult: 0.92,
    xpMult: 1.05,
    dawnSeconds: 0,
    secondary: true,
    secondaryAt: 300,
    accent: '#ff6b57',
  },
  abyss: {
    id: 'abyss',
    name: '深渊',
    sub: '终焉前夜',
    desc: '第二只梦魇在第 4 分钟现身，梦魇压迫与成长大幅飙升、资源更紧；必须击退全部梦魇。',
    hpMult: 2.75,
    dmgMult: 1.62,
    economyMult: 0.88,
    xpMult: 1.10,
    dawnSeconds: 0,
    secondary: true,
    secondaryAt: 240,
    accent: '#b33a3a',
  },
};

export const TUTORIAL_RUN_CONFIG = Object.freeze({
  seed: 20261213,
  difficulty: 'easy',
  name: '新手引导',
  mainNightmareId: 'formaldehyde',
  secondaryNightmareId: 'benzene',
  hpMult: 0.55,
  dmgMult: 0.45,
  economyMult: 1.55,
  xpMult: 0.55,
  secondary: true,
  secondaryAt: 210,
  secondaryWarnBefore: 30,
});

export function getRunDifficultyProfile(state) {
  const base = DIFFICULTIES[state?.difficulty] || DIFFICULTIES.normal;
  if (state?.mode !== 'tutorial') return base;
  return {
    ...base,
    name: TUTORIAL_RUN_CONFIG.name,
    hpMult: TUTORIAL_RUN_CONFIG.hpMult,
    dmgMult: TUTORIAL_RUN_CONFIG.dmgMult,
    economyMult: TUTORIAL_RUN_CONFIG.economyMult,
    xpMult: TUTORIAL_RUN_CONFIG.xpMult,
    secondary: TUTORIAL_RUN_CONFIG.secondary,
    secondaryAt: TUTORIAL_RUN_CONFIG.secondaryAt,
    secondaryWarnBefore: TUTORIAL_RUN_CONFIG.secondaryWarnBefore,
  };
}

// 气密门自动回血比例（按当前门级读取战时/脱战曲线）
export function getDoorRegenPct(doorLevel, isIdle = false) {
  const lv = Math.max(1, Math.min(CONFIG.door.maxLevel, Math.floor(Number(doorLevel) || 1)));
  const table = isIdle ? CONFIG.door.regenIdleByLevel : CONFIG.door.regenCombatByLevel;
  if (Array.isArray(table) && Number.isFinite(table[lv])) {
    return table[lv];
  }
  return isIdle ? (CONFIG.door.regenIdlePct ?? 0.04) : (CONFIG.door.regenCombatPct ?? 0.02);
}

// 下一等级的升级价格：以实际扣费逻辑为唯一来源，UI 必须复用，避免显示值与扣费不一致。
export function getBedUpgradeCost(level) {
  const next = Math.max(1, Math.floor(Number(level) || 1)) + 1;
  if (next > CONFIG.bed.maxLevel) return null;
  return {
    dream: CONFIG.bed.upgradeCost[next] || 0,
    reagent: CONFIG.bed.upgradeReagent[next] || 0,
    nextLevel: next,
  };
}

export function getDoorUpgradeCost(level) {
  const next = Math.max(1, Math.floor(Number(level) || 1)) + 1;
  if (next > CONFIG.door.maxLevel) return null;
  return {
    dream: CONFIG.door.upgradeCost[next] || 0,
    reagent: CONFIG.door.upgradeReagent[next] || 0,
    nextLevel: next,
  };
}

// 气密门手动维修费用：按损血占当前门级上限的比例 × 当前参考门级造价 × costRatio（最低 minCost）。
export function getDoorRepairCost(doorLevel, missingHp, maxHp) {
  const missing = Math.max(0, Number(missingHp) || 0);
  if (missing <= 0) return 0;
  const lv = Math.max(1, Math.min(CONFIG.door.maxLevel, Math.floor(Number(doorLevel) || 1)));
  const refCost = CONFIG.door.upgradeCost[Math.min(CONFIG.door.maxLevel, lv + 1)]
    || CONFIG.door.upgradeCost[CONFIG.door.maxLevel]
    || 117760;
  const cap = Math.max(1, Number(maxHp) || CONFIG.door.hp[lv] || 220);
  const ratio = missing / cap;
  return Math.max(CONFIG.repair.minCost, Math.ceil(ratio * refCost * (CONFIG.repair.costRatio || 0.35)));
}
