// 《熄灯之后：反应》全局配置。数值集中于此，方便无头模拟调参。

export const CONFIG = {
  version: 2,
  prepDuration: 30,
  spawnDelay: 30,
  firstAttackDelay: 0,
  startingDream: 100,
  startingReagent: 0,
  sellRefund: 0.5,

  boarding: {
    duration: 30,
    playerSpeed: 5.6,
    roommateSpeed: 4.5,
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
    upgradeReagent: [0, 0, 0, 0, 4, 10, 24, 56, 128, 280, 600],
    // 床达到这些等级时，门至少要达到对应等级
    doorGate: { 4: 2, 5: 4, 6: 5, 7: 7, 8: 8, 9: 10, 10: 11 },
  },

  door: {
    maxLevel: 12,
    // 索引即等级 1..12（0 占位）：前 6 级按比例 ~1.6× 递增，后 6 级严格 2× 成倍增加
    hp: [0, 200, 320, 520, 850, 1400, 2300, 4600, 9200, 18400, 36800, 73600, 147200],
    upgradeCost: [0, 0, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200, 102400],
    upgradeReagent: [0, 0, 0, 0, 4, 10, 24, 52, 112, 240, 500, 1040, 2160],
    regenCombatPct: 0.0025,
    regenIdlePct: 0.0065,
    regenIdleDelay: 4,
  },

  repair: {
    minCost: 10,
    costRatio: 0.28,
  },

  shower: {
    cooldown: 45,
    healPct: 0.14,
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
    baseCost: 80,
    cooldown: 12,
    openDelay: 0.65,
    vendingDiscount: 0.7,
    vendingInterval: 65,
    vendingMaxCharges: 2,
  },

  nightmare: {
    baseHp: 2350,
    baseDamage: 14.5,
    baseInterval: 1.92,
    hpScale: [0, 1.0, 1.56, 2.38, 3.60, 5.20, 8.20, 13.8, 24.0, 42.0, 75.0, 135.0, 245.0, 440.0, 800.0],
    dmgScale: [0, 1.0, 1.46, 2.14, 3.16, 4.75, 7.20, 12.6, 22.5, 41.0, 76.0, 142.0, 265.0, 495.0, 920.0],
    // 达到某等级所需累计压力经验；索引 = 等级
    pressureXpForLevel: [0, 0, 95, 220, 385, 590, 830, 1080, 1370, 1710, 2110, 2580, 3130, 3770, 4500],
    xpPerSecond: 2.95,
    xpPerFullDoor: 60,
    xpPerElimination: 175,
    xpPerMinion: 10,
    retreatHpPct: 0.24,
    retreatLateHpPct: 0.20,
    retreatHealTargetPct: 0.78,
    retreatDuration: 9,
    retreatCooldown: 40,
    healPerSecondPct: 0.09,
    maxRetreats: Infinity,
    burnHealReduction: 0.40,
    frenzyXpStep: 550,
    frenzyDamagePerStack: 0.22,
    frenzySpeedPerStack: 0.08,
    targetSwitchInterval: 18,
    maxLevel: 14,
    roommateAggroWeight: 0.52,
    // 68×46 复杂楼层移动与寻路参数
    moveSpeed: 4.2,
    chaseSpeedMult: 1.15,
    attackRange: 1.15,
    repathInterval: 0.35,
  },

  pressure: {
    skillsAt: [3, 6, 9, 12, 14],
  },

  roommates: {
    count: 5,
    damageTickInterval: 2.0,
    baseDoorHp: 200,
    doorGrowthPerMinute: 180,
    baseOffense: 3,
    offenseGrowthPerMinute: 2.4,
    firstEliminationMinTime: 150,
    eliminationCooldown: 45,
    economyMult: 1.0,
    damageMult: 1.0,
    decisionIntervalMin: 0.45,
    decisionIntervalMax: 0.85,
    emergencyInterval: 0.22,
  },

  fx: {
    maxEvents: 14,
    maxFx: 48,
  },
};

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    name: '简单',
    sub: '先学会躺平',
    desc: '一只梦魇；资源更宽裕，彻底击退它即可获胜。',
    hpMult: 0.72,
    dmgMult: 0.72,
    economyMult: 1.15,
    xpMult: 0.85,
    dawnSeconds: 0,
    secondary: false,
    secondaryAt: Infinity,
    accent: '#7ed9a7',
    targetWin: '≥85%',
  },
  normal: {
    id: 'normal',
    name: '普通',
    sub: '长夜无尽头',
    desc: '一只梦魇；1.0× 标准倍率与无限回巢压迫，必须正面击退。',
    hpMult: 0.94,
    dmgMult: 1.00,
    economyMult: 1.00,
    xpMult: 1.00,
    dawnSeconds: 0,
    secondary: false,
    secondaryAt: Infinity,
    accent: '#ffc75a',
    targetWin: '60%–75%',
  },
  nightmare: {
    id: 'nightmare',
    name: '噩梦',
    sub: '双魇围楼',
    desc: '主魇之外，第 5 分 20 秒还会从黑掉的宿舍里钻出第二只梦魇；必须全部击退。',
    hpMult: 0.97,
    dmgMult: 1.04,
    economyMult: 0.98,
    xpMult: 1.04,
    dawnSeconds: 0,
    secondary: true,
    secondaryAt: 320,
    accent: '#ff6b57',
    targetWin: '30%–45%',
  },
  abyss: {
    id: 'abyss',
    name: '深渊',
    sub: '终焉前夜',
    desc: '第二只梦魇在第 4 分 10 秒出现，梦魇压迫与成长大幅飙升、资源更紧；必须击退全部梦魇。',
    hpMult: 1.04,
    dmgMult: 1.07,
    economyMult: 0.96,
    xpMult: 1.10,
    dawnSeconds: 0,
    secondary: true,
    secondaryAt: 250,
    accent: '#b33a3a',
    targetWin: '20%–30%',
  },
};

export const TUTORIAL_RUN_CONFIG = Object.freeze({
  seed: 20261213,
  difficulty: 'easy',
  name: '新手引导',
  mainNightmareId: 'formaldehyde',
  secondaryNightmareId: 'benzene',
  hpMult: 0.62,
  dmgMult: 0.55,
  economyMult: 1.25,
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

// 气密门手动维修费用：按损血占当前门级上限的比例 × 当前参考门级造价 × 0.28（最低 10）。
export function getDoorRepairCost(doorLevel, missingHp, maxHp) {
  const missing = Math.max(0, Number(missingHp) || 0);
  if (missing <= 0) return 0;
  const lv = Math.max(1, Math.min(CONFIG.door.maxLevel, Math.floor(Number(doorLevel) || 1)));
  const refCost = CONFIG.door.upgradeCost[Math.min(CONFIG.door.maxLevel, lv + 1)]
    || CONFIG.door.upgradeCost[CONFIG.door.maxLevel]
    || 102400;
  const cap = Math.max(1, Number(maxHp) || CONFIG.door.hp[lv] || 200);
  const ratio = missing / cap;
  return Math.max(CONFIG.repair.minCost, Math.ceil(ratio * refCost * (CONFIG.repair.costRatio || 0.28)));
}
