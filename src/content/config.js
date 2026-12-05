// 《熄灯之后：反应》全局配置。数值集中于此，方便无头模拟调参。

export const CONFIG = {
  version: 1,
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
    maxLevel: 8,
    // 索引即当前/目标等级 1..8（0 占位）
    income: [0, 3.0, 5.5, 9.5, 16.0, 27.0, 45.0, 74.0, 120.0],
    upgradeCost: [0, 0, 80, 175, 360, 720, 1400, 2600, 4600],
    upgradeReagent: [0, 0, 0, 0, 4, 10, 20, 36, 60],
    // 床达到这些等级时，门至少要达到对应等级
    doorGate: { 4: 2, 6: 4, 7: 5, 8: 6 },
  },

  door: {
    maxLevel: 8,
    // 索引即等级 1..8（0 占位）
    hp: [0, 180, 360, 680, 1220, 2150, 3700, 6200, 10200],
    upgradeCost: [0, 0, 95, 210, 430, 850, 1650, 3000, 5200],
    upgradeReagent: [0, 0, 0, 4, 10, 20, 36, 60, 95],
  },

  repair: {
    costPerHp: 0.12,
    minCost: 8,
  },

  shower: {
    cooldown: 45,
    healPct: 0.14,
    purifySeconds: 5,
  },

  acid: {
    maxStage: 6,
    maxTier: 3,
    tierMult: [0, 1, 1.55, 2.25],
    rangePerTier: 0.18,
    intervalPerTier: 0.045,
    unlockDiscount: 0.82,
  },

  special: {
    maxLevel: 10,
  },

  device: {
    maxLevel: 3,
  },

  nightmare: {
    baseHp: 3200,
    baseDamage: 24,
    baseInterval: 2.0,
    hpScale: [0, 1, 1.15, 1.32, 1.52, 1.76, 2.08, 2.48, 3.05, 3.85, 4.9, 6.3, 8.1, 10.4, 13.2],
    dmgScale: [0, 1, 1.12, 1.26, 1.42, 1.62, 1.9, 2.28, 2.85, 3.65, 4.75, 6.2, 8.1, 10.5, 13.5],
    // 达到某等级所需累计压力经验；索引 = 等级（显著放缓中前期升级节奏）
    pressureXpForLevel: [0, 0, 75, 175, 310, 480, 690, 950, 1260, 1630, 2060, 2560, 3140, 3800, 4600],
    xpPerSecond: 2.0,
    xpPerDoorDamage: 0.085,
    xpPerElimination: 150,
    xpPerMinion: 8,
    retreatHpPct: 0.15,
    retreatDuration: 9,
    healPerSecondPct: 0.025,
    maxRetreats: 2,
    frenzyXpStep: 550,
    frenzyDamagePerStack: 0.14,
    frenzySpeedPerStack: 0.06,
    targetSwitchInterval: 18,
    maxLevel: 14,
    // 梦魇攻击对 AI 舍友的换算压力（避免 AI 太容易/太难死）
    roommateAggroWeight: 0.45,
    // v4.0 68×46 复杂楼层移动与寻路参数
    moveSpeed: 4.2,
    chaseSpeedMult: 1.15,
    attackRange: 1.15,
    repathInterval: 0.35,
  },

  pressure: {
    skillsAt: [3, 6, 9, 12, 14],
  },

  roommates: {
    damageTickInterval: 2.0,
    baseDoorHp: 180,
    doorGrowthPerMinute: 180,
    baseOffense: 3,
    offenseGrowthPerMinute: 2.4,
    firstEliminationMinTime: 150,
    eliminationCooldown: 45,
    economyMult: 0.78,
    damageMult: 0.24,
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
    hpMult: 0.65,
    dmgMult: 0.6,
    economyMult: 1.15,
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
    desc: '一只梦魇；完整经济与后期狂暴压力，必须正面击退。',
    hpMult: 1.52,
    dmgMult: 2.12,
    economyMult: 1,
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
    hpMult: 2.05,
    dmgMult: 2.15,
    economyMult: 0.95,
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
    desc: '第二只梦魇在第 4 分 40 秒出现，压力更高、资源更紧；必须击退全部梦魇。',
    hpMult: 2.45,
    dmgMult: 2.25,
    economyMult: 0.87,
    dawnSeconds: 0,
    secondary: true,
    secondaryAt: 280,
    accent: '#b33a3a',
    targetWin: '20%–30%',
  },
};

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
