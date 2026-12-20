import { CONFIG } from './config.js';

// 伤害类型：heat 热 / cold 冷 / electric 电 / wind 风 / corrosion 腐蚀 / physical 物理
export const DAMAGE_TYPES = {
  heat: { name: '热', color: '#ff9a5c', icon: 'flame' },
  cold: { name: '冷', color: '#8fd8ff', icon: 'snow' },
  electric: { name: '电', color: '#ffe27a', icon: 'bolt' },
  wind: { name: '风', color: '#9ee7d8', icon: 'wind' },
  corrosion: { name: '腐蚀', color: '#b8e37a', icon: 'drop' },
  physical: { name: '物理', color: '#d9c9ad', icon: 'impact' },
};

// 酸系主炮：一条全局解锁的进化线，6 阶段 × 3 级严格单调递增不掉伤。
export const ACID_STAGES = [
  {
    stage: 1,
    id: 'silica',
    name: '硅酸炮台',
    short: '硅酸',
    desc: '凝胶弹丸，减速并造成物理伤害。便宜、可靠，适合铺开局。',
    mechanic: '减速 12%',
    damageType: 'physical',
    accent: '#9ee7d8',
    icon: 'tube',
    baseDamage: 15,
    baseInterval: 1.0,
    baseRange: 3.9,
    aoe: 0,
    buildCost: { dream: 115, reagent: 0 },
    effects: { slow: 0.12 },
  },
  {
    stage: 2,
    id: 'carbonic',
    name: '碳酸炮台',
    short: '碳酸',
    desc: '高频气泡连射，能持续压制并打断梦魇施法节奏。',
    mechanic: '连射 · 轻微击退',
    damageType: 'corrosion',
    accent: '#a7e9d4',
    icon: 'bubbles',
    baseDamage: 28,
    baseInterval: 0.5,
    baseRange: 3.5,
    aoe: 0,
    buildCost: { dream: 440, reagent: 8 },
    effects: { knockback: 0.15 },
  },
  {
    stage: 3,
    id: 'hydrochloric',
    name: '盐酸炮台',
    short: '盐酸',
    desc: '腐蚀点射，命中后短暂削韧，使后续攻击造成更多伤害。',
    mechanic: '破甲 · 单体',
    damageType: 'corrosion',
    accent: '#b8e37a',
    icon: 'droplet',
    baseDamage: 210,
    baseInterval: 0.95,
    baseRange: 4.1,
    aoe: 0,
    buildCost: { dream: 1320, reagent: 24 },
    effects: { sunder: 0.14 },
  },
  {
    stage: 4,
    id: 'sulfuric',
    name: '硫酸炮台',
    short: '硫酸',
    desc: '脱水灼烧，留下持续伤害并使梦魇一切回血效率降低 40%。',
    mechanic: '灼烧减疗 · 溅射',
    damageType: 'heat',
    accent: '#ffb45e',
    icon: 'flask',
    baseDamage: 1150,
    baseInterval: 1.15,
    baseRange: 4.1,
    aoe: 0.7,
    buildCost: { dream: 3750, reagent: 72 },
    effects: { burn: 0.16, splash: 0.3 },
  },
  {
    stage: 5,
    id: 'hypochlorous',
    name: '次氯酸炮台',
    short: '次氯酸',
    desc: '氧化漂白：范围净化毒雾、照出潜影，同时造成强力风蚀伤害。',
    mechanic: '净化 · 反隐',
    damageType: 'wind',
    accent: '#a7f0ff',
    icon: 'spray',
    baseDamage: 4200,
    baseInterval: 0.90,
    baseRange: 4.3,
    aoe: 0.95,
    buildCost: { dream: 10600, reagent: 200 },
    effects: { reveal: 4, purge: true },
  },
  {
    stage: 6,
    id: 'perchloric',
    name: '高氯酸炮台',
    short: '高氯酸',
    desc: '过氧爆轰：大范围高热爆炸，附带强力灼烧并克制梦魇回血。',
    mechanic: '范围爆破 · 灼烧减疗',
    damageType: 'heat',
    accent: '#ff8d6b',
    icon: 'burst',
    baseDamage: 32000,
    baseInterval: 1.45,
    baseRange: 4.4,
    aoe: 1.35,
    buildCost: { dream: 28800, reagent: 540 },
    effects: { splash: 0.6, burn: 0.10 },
  },
];

export const ACID_LOOKUP = Object.fromEntries(ACID_STAGES.map((s) => [s.stage, s]));

export function getAcidStage(stage) {
  return ACID_LOOKUP[stage] || ACID_STAGES[0];
}

export function getAcidBuildCost(stage) {
  return { ...getAcidStage(stage).buildCost };
}

export function getAcidStats(stage, level = 1) {
  const s = getAcidStage(stage);
  const t = CONFIG.acid.tierMult[level] || 1;
  return {
    ...s,
    damage: s.baseDamage * t,
    interval: s.baseInterval * (1 - CONFIG.acid.intervalPerTier * (level - 1)),
    range: s.baseRange + CONFIG.acid.rangePerTier * (level - 1),
    aoe: s.aoe + (level >= 3 && s.aoe > 0 ? 0.25 : 0),
    level,
    tierMult: t,
  };
}

// 升级/进阶价格：Lv.1→2 = 1.0× 造价，Lv.2→3 = 2.0× 造价，Lv.3 进阶 = 0.85× 下阶造价。
export function getAcidUpgradeCost(stage, level) {
  const cur = getAcidStage(stage);
  if (level < CONFIG.acid.maxTier) {
    const dreamMult = level === 1 ? 1.0 : 2.0;
    const reagent = level === 1
      ? 0
      : (stage <= 1 ? 0 : Math.max(1, Math.round((cur.buildCost.reagent || 1) * 0.6)));
    return {
      kind: 'level',
      nextLevel: level + 1,
      dream: Math.round(cur.buildCost.dream * dreamMult),
      reagent,
    };
  }
  if (stage < CONFIG.acid.maxStage) {
    const next = getAcidStage(stage + 1);
    return {
      kind: 'evolve',
      nextStage: stage + 1,
      nextName: next.name,
      dream: Math.round(next.buildCost.dream * CONFIG.acid.unlockDiscount),
      reagent: next.buildCost.reagent,
    };
  }
  return null;
}

// ---------- 氧化系列主炮：强氧爆燃 · 破盾贯通与残血斩杀重炮（6 阶段 × 3 级） ----------

export const OXID_STAGES = [
  {
    stage: 1,
    id: 'peroxide',
    name: '双氧水炮台',
    short: '双氧水',
    desc: '高活性过氧化氢喷射，范围热爆并对带护盾目标造成额外伤害。',
    mechanic: '破盾增伤 · 微溅射',
    damageType: 'heat',
    accent: '#ffb088',
    icon: 'bubbles',
    baseDamage: 22,
    baseInterval: 1.35,
    baseRange: 3.8,
    aoe: 0.45,
    buildCost: { dream: 118, reagent: 0 },
    effects: { shieldBonus: 0.35 },
  },
  {
    stage: 2,
    id: 'ozone',
    name: '臭氧电离炮',
    short: '臭氧',
    desc: '高压臭氧脉冲，直接击穿梦魇护盾并照出潜影目标。',
    mechanic: '击穿护盾 · 显形',
    damageType: 'wind',
    accent: '#8fe8ff',
    icon: 'wind',
    baseDamage: 72,
    baseInterval: 1.15,
    baseRange: 4.1,
    aoe: 0.55,
    buildCost: { dream: 460, reagent: 8 },
    effects: { shieldBreak: true, reveal: 3.0 },
  },
  {
    stage: 3,
    id: 'permanganate',
    name: '高锰酸炮台',
    short: '高锰酸',
    desc: '强氧化紫红高能弹，对低血梦魇触发猛烈斩杀暴击与范围溅射。',
    mechanic: '残血斩杀 · 溅射',
    damageType: 'heat',
    accent: '#e58cff',
    icon: 'flask',
    baseDamage: 340,
    baseInterval: 1.30,
    baseRange: 4.2,
    aoe: 0.65,
    buildCost: { dream: 1380, reagent: 25 },
    effects: { executePct: 0.38, executeBonus: 0.40 },
  },
  {
    stage: 4,
    id: 'dichromate',
    name: '重铬酸炮台',
    short: '重铬酸',
    desc: '高能电弧引燃强氧化剂，每 3 发引爆一次高额过氧爆燃并附加残血斩杀。',
    mechanic: '三发过氧爆 · 斩杀',
    damageType: 'electric',
    accent: '#ff944d',
    icon: 'flame',
    baseDamage: 1750,
    baseInterval: 1.45,
    baseRange: 4.3,
    aoe: 0.85,
    buildCost: { dream: 3850, reagent: 74 },
    effects: { oxidMarkEvery: 3, oxidMarkMult: 0.65, executePct: 0.38, executeBonus: 0.40 },
  },
  {
    stage: 5,
    id: 'persulfate',
    name: '过硫酸炮台',
    short: '过硫酸',
    desc: '硫酸根自由基连环轰击，同时具备破盾、残血斩杀与过氧爆燃。',
    mechanic: '自由基轰击 · 破盾斩杀',
    damageType: 'electric',
    accent: '#ffd166',
    icon: 'bolt',
    baseDamage: 7800,
    baseInterval: 1.35,
    baseRange: 4.4,
    aoe: 1.05,
    buildCost: { dream: 10800, reagent: 205 },
    effects: { oxidMarkEvery: 3, oxidMarkMult: 0.80, shieldBreak: true, executePct: 0.40, executeBonus: 0.45 },
  },
  {
    stage: 6,
    id: 'foof',
    name: '二氟化二氧炮',
    short: '氟氧炮',
    desc: '极强氟氧爆轰炮：高频过氧爆燃、击穿护盾斩杀，并完全无视梦魇回巢逃跑减伤。',
    mechanic: '极温连爆 · 无视回巢减伤',
    damageType: 'heat',
    accent: '#ff6b57',
    icon: 'burst',
    baseDamage: 52000,
    baseInterval: 1.65,
    baseRange: 4.6,
    aoe: 1.45,
    buildCost: { dream: 29400, reagent: 550 },
    effects: { oxidMarkEvery: 2, oxidMarkMult: 0.90, shieldBreak: true, executePct: 0.42, executeBonus: 0.55, ignoreRetreatDR: true },
  },
];

// ---------- 络合系列主炮：配位钳制 · 降攻迟滞、多目标折射与护门汲能（6 阶段 × 3 级） ----------

export const CHELATE_STAGES = [
  {
    stage: 1,
    id: 'ammonia',
    name: '氨水络合塔',
    short: '氨水',
    desc: '配位光束折射双目标，降低梦魇攻击力并附带轻微减速。',
    mechanic: '双目标 · 降攻10%',
    damageType: 'cold',
    accent: '#8ef5d8',
    icon: 'tube',
    baseDamage: 13,
    baseInterval: 0.95,
    baseRange: 4.0,
    aoe: 0,
    chains: 1,
    buildCost: { dream: 115, reagent: 0 },
    effects: { weakenPct: 0.10, slow: 0.10 },
  },
  {
    stage: 2,
    id: 'ethylenediamine',
    name: '乙二胺钳塔',
    short: '乙二胺',
    desc: '双齿配体牢牢钳制双目标，同步削弱梦魇攻门伤害与攻击频率。',
    mechanic: '双齿降攻 · 攻速迟滞',
    damageType: 'cold',
    accent: '#63f2c8',
    icon: 'ring',
    baseDamage: 42,
    baseInterval: 0.88,
    baseRange: 4.1,
    aoe: 0,
    chains: 1,
    buildCost: { dream: 450, reagent: 8 },
    effects: { weakenPct: 0.14, attackSlow: 0.14 },
  },
  {
    stage: 3,
    id: 'oxalate',
    name: '草酸螯合塔',
    short: '草酸',
    desc: '配位网络扩展至三目标，削弱敌方攻门伤害并在命中时顺带修补本房气密门。',
    mechanic: '三目标 · 命中修门',
    damageType: 'corrosion',
    accent: '#a4f59c',
    icon: 'layers',
    baseDamage: 185,
    baseInterval: 0.92,
    baseRange: 4.2,
    aoe: 0,
    chains: 2,
    buildCost: { dream: 1350, reagent: 24 },
    effects: { weakenPct: 0.18, doorHealOnHit: 8 },
  },
  {
    stage: 4,
    id: 'phenanthroline',
    name: '邻菲啰啉塔',
    short: '菲啰啉',
    desc: '刚性共轭配体锁定目标显形，每 4 发触发一次配位定身并稳定修补房门。',
    mechanic: '四发定身 · 显形修门',
    damageType: 'electric',
    accent: '#7ad7ff',
    icon: 'target',
    baseDamage: 900,
    baseInterval: 0.94,
    baseRange: 4.4,
    aoe: 0,
    chains: 2,
    buildCost: { dream: 3800, reagent: 72 },
    effects: { weakenPct: 0.22, reveal: 3.5, snareEvery: 4, snareDuration: 0.75, doorHealOnHit: 24 },
  },
  {
    stage: 5,
    id: 'crown_ether',
    name: '冠醚捕集塔',
    short: '冠醚',
    desc: '大环空腔同时牵制四目标，定身控场的同时从络合反应中汲取梦能与修门耐久。',
    mechanic: '四目标笼锁 · 汲梦修门',
    damageType: 'wind',
    accent: '#9b9bff',
    icon: 'chelate',
    baseDamage: 4100,
    baseInterval: 0.88,
    baseRange: 4.5,
    aoe: 0,
    chains: 3,
    buildCost: { dream: 10700, reagent: 200 },
    effects: { weakenPct: 0.26, snareEvery: 4, snareDuration: 0.95, dreamOnHit: 8, doorHealOnHit: 60 },
  },
  {
    stage: 6,
    id: 'edta',
    name: 'EDTA超螯合炮',
    short: 'EDTA',
    desc: '六齿终极螯合封锁：四目标降攻 32% 与攻速迟滞，每 3 发行定身并按比例回复门血与梦能。',
    mechanic: '六齿封锁 · 降攻定身回能',
    damageType: 'cold',
    accent: '#5ef2d6',
    icon: 'chelate',
    baseDamage: 22000,
    baseInterval: 0.95,
    baseRange: 4.7,
    aoe: 0,
    chains: 3,
    buildCost: { dream: 29000, reagent: 545 },
    effects: { weakenPct: 0.32, attackSlow: 0.22, snareEvery: 3, snareDuration: 1.15, dreamOnHit: 14, doorHealPct: 0.0035 },
  },
];

// ---------- 碱金属系列主炮：锂→钠→钾→铷→铯→钫 · 投掷喷水 0.5s 延迟全额范围爆破（6 阶段 × 3 级） ----------

export const ALKALI_STAGES = [
  {
    stage: 1,
    id: 'lithium',
    name: '锂弹投掷炮',
    short: '锂',
    desc: '抛投轻质金属锂弹，落地后自动喷水并延迟 0.5 秒引爆，大范围冲击并对召唤物造成双倍伤害。',
    mechanic: '0.5s喷水爆 · 清群2×',
    damageType: 'physical',
    accent: '#ff6b9e',
    icon: 'alkali',
    baseDamage: 34,
    baseInterval: 2.10,
    baseRange: 3.8,
    aoe: 1.6,
    buildCost: { dream: 118, reagent: 0 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.0, splashRatio: 1.0 },
  },
  {
    stage: 2,
    id: 'sodium',
    name: '钠焰喷爆炮',
    short: '钠',
    desc: '金属钠遇水剧烈燃烧产氢，引爆金黄色范围热焰，直接克制热弱点梦魇与密集虫群。',
    mechanic: '热焰水爆 · 清群2×',
    damageType: 'heat',
    accent: '#ffd15c',
    icon: 'alkali',
    baseDamage: 125,
    baseInterval: 2.15,
    baseRange: 3.9,
    aoe: 1.8,
    buildCost: { dream: 470, reagent: 8 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.0, splashRatio: 1.0 },
  },
  {
    stage: 3,
    id: 'potassium',
    name: '钾爆氢焰炮',
    short: '钾',
    desc: '高活性钾弹遇水瞬燃紫红氢焰，范围内全额高爆并附带轻度灼烧以打断梦魇回血。',
    mechanic: '紫焰爆燃 · 轻灼烧',
    damageType: 'heat',
    accent: '#d39bff',
    icon: 'alkali',
    baseDamage: 560,
    baseInterval: 2.20,
    baseRange: 4.0,
    aoe: 2.0,
    buildCost: { dream: 1400, reagent: 25 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.0, splashRatio: 1.0, burn: 0.08 },
  },
  {
    stage: 4,
    id: 'rubidium',
    name: '铷波震爆炮',
    short: '铷',
    desc: '重碱金属铷弹猛烈水爆震荡，范围破甲削韧 4 秒，让全房火力共同收割被炸目标。',
    mechanic: '冲击水爆 · 范围破甲',
    damageType: 'physical',
    accent: '#e86ba8',
    icon: 'alkali',
    baseDamage: 2600,
    baseInterval: 2.30,
    baseRange: 4.1,
    aoe: 2.2,
    buildCost: { dream: 3900, reagent: 75 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.0, splashRatio: 1.0, sunder: 0.14 },
  },
  {
    stage: 5,
    id: 'cesium',
    name: '铯光爆轰炮',
    short: '铯',
    desc: '剧毒级极活泼金属铯在喷水后化作天蓝强热爆轰，广域清场召唤物并施加强效灼烧减疗。',
    mechanic: '广域强爆 · 灼烧减疗',
    damageType: 'heat',
    accent: '#72d8ff',
    icon: 'alkali',
    baseDamage: 12500,
    baseInterval: 2.40,
    baseRange: 4.2,
    aoe: 2.4,
    buildCost: { dream: 11000, reagent: 210 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.0, splashRatio: 1.0, burn: 0.10 },
  },
  {
    stage: 6,
    id: 'francium',
    name: '钫核水爆炮',
    short: '钫',
    desc: '终极放射性碱金属钫弹：喷水 0.5 秒后爆发广域青白核热冲击，同时附加破甲、灼烧与 2.2× 清群伤害。',
    mechanic: '终极水爆 · 破甲减疗',
    damageType: 'heat',
    accent: '#b8fff4',
    icon: 'alkali',
    baseDamage: 76000,
    baseInterval: 2.50,
    baseRange: 4.4,
    aoe: 2.6,
    buildCost: { dream: 29800, reagent: 560 },
    effects: { bombDelay: 0.5, sprayAt: 0.25, minionMult: 2.2, splashRatio: 1.0, burn: 0.12, sunder: 0.18 },
  },
];

// ---------- 特化炮台：I–X（2× 升费 + 2.18× 高爽感指数伤害） ----------

export const SPECIAL_TOWERS = [
  {
    type: 'cryo_turret',
    category: 'tower',
    name: '液氮冻塔',
    short: '液氮',
    desc: '喷射超低温液氮，减速目标并在累计 5 次命中后触发瞬间冰封眩晕。',
    mechanic: '急冻减速 · 5发冰封',
    damageType: 'cold',
    accent: '#7de3ff',
    icon: 'cryo_turret',
    maxLevel: 10,
    buildCost: { dream: 520, reagent: 16 },
    baseDamage: 34,
    baseInterval: 1.15,
    baseRange: 4.0,
    dmgGrowth: 2.18,
  },
  {
    type: 'tesla_coil',
    category: 'tower',
    name: '电弧线圈',
    short: '电弧',
    desc: '释放高压连锁电弧打击多目标，穿透护盾（1.5× 破盾）并照出潜影。',
    mechanic: '连锁电击 · 破盾反隐',
    damageType: 'electric',
    accent: '#ffe866',
    icon: 'tesla_coil',
    maxLevel: 10,
    buildCost: { dream: 640, reagent: 20 },
    baseDamage: 36,
    baseInterval: 0.95,
    baseRange: 4.2,
    chains: 2,
    dmgGrowth: 2.18,
  },
];

export const SPECIAL_LOOKUP = Object.fromEntries(SPECIAL_TOWERS.map((s) => [s.type, s]));

export function getSpecialDef(type) {
  return SPECIAL_LOOKUP[type] || SPECIAL_TOWERS[0];
}

export function getSpecialStats(type, level = 1) {
  const def = getSpecialDef(type);
  const l = Math.max(1, Math.min(def.maxLevel, level));
  const dmgMult = Math.pow(def.dmgGrowth || 1.74, l - 1);
  const base = {
    ...def,
    level: l,
    damage: def.baseDamage * dmgMult,
    interval: Math.max(0.35, def.baseInterval * Math.pow(0.96, l - 1)),
    range: def.baseRange + 0.06 * (l - 1),
  };
  if (def.type === 'cryo_turret') {
    return {
      ...base,
      slowPct: Math.min(0.45, 0.18 + (l - 1) * 0.03),
      freezeEvery: 5,
      freezeDuration: Math.min(1.6, 0.9 + (l - 1) * 0.07),
    };
  }
  return {
    ...base,
    chains: (def.chains || 2) + Math.floor((l - 1) / 3),
    shieldBreak: true,
    revealDuration: 2.5,
  };
}

export function getSpecialUpgradeCost(type, level) {
  const def = getSpecialDef(type);
  if (level >= def.maxLevel) return null;
  const next = level + 1;
  return {
    kind: 'level',
    nextLevel: next,
    dream: Math.round(def.buildCost.dream * Math.pow(2, level - 1)),
    reagent: Math.round(7 * Math.pow(1.88, level - 1) + (type === 'tesla_coil' ? 2 : 0)),
  };
}

// ---------- 功能设备：层析仪纯梦能 · 矿机与全部增幅/辅助/控场/护门设备一律纯试剂建造升级 ----------

export const DEVICES = [
  {
    type: 'dream_mine',
    category: 'device',
    name: '梦晶矿机',
    short: '梦晶矿',
    desc: '建造与升级全部纯试剂完成，独立提取宿舍梦境晶脉，产能逐级翻倍（I–X 级，最多 4 座）。',
    accent: '#6ff7d0',
    icon: 'dream_mine',
    maxLevel: 10,
    maxCount: 4,
    buildCost: { dream: 0, reagent: 20 },
    dreamPerSec: [0, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048],
    upgradeDream: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 12, 24, 48, 96, 192, 384, 768, 1536, 3072],
  },
  {
    type: 'analyzer',
    category: 'device',
    name: '层析仪',
    short: '层析仪',
    desc: '分离梦能残液产出试剂（I–VII 级，产率逐级翻倍），纯梦能建造与升级。',
    accent: '#63e0c2',
    icon: 'layers',
    maxLevel: 7,
    buildCost: { dream: 135, reagent: 0 },
    reagentPerSec: [0, 0.6, 1.2, 2.4, 4.8, 9.6, 19.2, 38.4],
    upgradeDream: [0, 0, 250, 560, 1240, 2700, 6000, 13200],
    upgradeReagent: [0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    type: 'condenser',
    category: 'device',
    name: '冷凝器',
    short: '冷凝器',
    desc: '纯试剂建造升级：范围内降低梦魇攻速与移速，并持续造成高额冷伤害（I–V）。',
    accent: '#8fd8ff',
    icon: 'snow',
    maxLevel: 5,
    buildCost: { dream: 0, reagent: 14 },
    slowPct: [0, 0.18, 0.26, 0.34, 0.40, 0.46],
    coldDps: [0, 8, 45, 240, 1200, 6000],
    range: [0, 3.2, 3.6, 4.0, 4.4, 4.8],
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 22, 50, 115, 260],
  },
  {
    type: 'vent',
    category: 'device',
    name: '通风柜',
    short: '通风柜',
    desc: '纯试剂建造升级：抽走毒雾、照出潜影、降低威胁，并持续造成强风伤害（I–V）。',
    accent: '#9ee7d8',
    icon: 'wind',
    maxLevel: 5,
    buildCost: { dream: 0, reagent: 14 },
    revealRange: [0, 4.2, 4.6, 5.0, 5.4, 5.8],
    windDps: [0, 8, 45, 240, 1200, 6000],
    threatReduction: [0, 0.1, 0.18, 0.26, 0.33, 0.4],
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 22, 50, 115, 260],
  },
  {
    type: 'catalyst',
    category: 'device',
    name: '催化台',
    short: '催化台',
    desc: '纯试剂建造升级：提高相邻酸系与氧化炮台的反应链增伤效率（I–IV）。',
    accent: '#ffb45e',
    icon: 'spark',
    maxLevel: 4,
    buildCost: { dream: 0, reagent: 22 },
    reactionBoost: [0, 0.24, 0.38, 0.54, 0.72],
    range: [0, 2.0, 2.3, 2.6, 2.9],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 34, 78, 180],
  },
  {
    type: 'neutralizer',
    category: 'device',
    name: '中和池',
    short: '中和池',
    desc: '纯试剂建造升级：靠门降低承伤、清除腐蚀毒雾，并按比例+固定数值修补门体（I–IV）。',
    accent: '#c7e8a8',
    icon: 'pool',
    maxLevel: 4,
    buildCost: { dream: 0, reagent: 18 },
    repairPerSec: [0, 12, 36, 110, 320],
    repairPctPerSec: [0, 0.006, 0.009, 0.013, 0.018],
    range: [0, 2.8, 3.2, 3.6, 4.0],
    doorDamageReduction: [0, 0.06, 0.09, 0.12, 0.16],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 28, 66, 150],
  },
  {
    type: 'accelerator',
    category: 'device',
    name: '加速器',
    short: '加速器',
    desc: '纯试剂建造升级：大幅提高相邻炮台攻速；II 级起附带额外电伤（I–IV，最多 2 座）。',
    accent: '#ffe27a',
    icon: 'bolt',
    maxLevel: 4,
    buildCost: { dream: 0, reagent: 26 },
    maxCount: 2,
    attackSpeedBonus: [0, 0.24, 0.40, 0.58, 0.78],
    electric: [false, false, true, true, true],
    range: [0, 2.0, 2.2, 2.5, 2.8],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 42, 96, 220],
  },
  {
    type: 'atm',
    category: 'device',
    name: '梦能取款机',
    short: '取款机',
    desc: '纯试剂建造升级：将相邻炮台伤害转化为梦能，每秒上限逐级翻倍（I–VI，最多 2 座）。',
    accent: '#c7a8ff',
    icon: 'cash',
    maxLevel: 6,
    buildCost: { dream: 0, reagent: 20 },
    maxCount: 2,
    conversion: [0, 0.08, 0.11, 0.14, 0.17, 0.20, 0.24],
    capPerSec: [0, 24, 48, 96, 192, 384, 768],
    range: [0, 2.0, 2.2, 2.4, 2.6, 2.8, 3.0],
    upgradeDream: [0, 0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 24, 52, 110, 230, 480],
  },
  {
    type: 'repair_bot',
    category: 'device',
    name: '纳米焊门臂',
    short: '焊门臂',
    desc: '纯试剂建造升级：高额战时自动焊修气密门，稳守后期防线（I–IV，最多 2 座）。',
    accent: '#7ef0b8',
    icon: 'repair_bot',
    maxLevel: 4,
    maxCount: 2,
    buildCost: { dream: 0, reagent: 26 },
    repairPctPerSec: [0, 0.015, 0.025, 0.036, 0.050],
    range: [0, 6.0, 6.8, 7.6, 8.5],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 42, 96, 220],
  },
  {
    type: 'thorns_grid',
    category: 'device',
    name: '荆棘电极网',
    short: '电极网',
    desc: '纯试剂建造升级：房门受击时按高百分比反弹电击伤害，越后期反伤越高（I–IV，最多 2 座）。',
    accent: '#ff7aa8',
    icon: 'thorns_grid',
    maxLevel: 4,
    maxCount: 2,
    buildCost: { dream: 0, reagent: 18 },
    reflectPct: [0, 0.35, 0.55, 0.78, 1.05],
    flatReflect: [0, 25, 120, 600, 3000],
    range: [0, 3.0, 3.4, 3.8, 4.2],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 30, 70, 160],
  },
  {
    type: 'emp_beacon',
    category: 'device',
    name: '震荡干扰塔',
    short: '脉冲塔',
    desc: '纯试剂建造升级：周期向门外与走廊释放强力电磁晕厥、反隐并截断逃跑与爆燃（I–V，限 1 座）。',
    accent: '#8cb4ff',
    icon: 'emp_beacon',
    maxLevel: 5,
    maxCount: 1,
    buildCost: { dream: 0, reagent: 32 },
    pulseInterval: [0, 8.0, 7.0, 6.2, 5.4, 4.8],
    pulseDamage: [0, 90, 420, 1900, 8500, 36000],
    stunDuration: [0, 1.0, 1.2, 1.4, 1.6, 1.8],
    range: [0, 4.5, 5.0, 5.5, 6.0, 6.5],
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 48, 110, 250, 560],
  },
  {
    type: 'prism_relay',
    category: 'device',
    name: '棱镜增程仪',
    short: '增程仪',
    desc: '纯试剂建造升级：拓宽相邻炮台的射程并大幅提升伤害（I–IV，最多 2 座）。',
    accent: '#d8b4ff',
    icon: 'prism_relay',
    maxLevel: 4,
    maxCount: 2,
    buildCost: { dream: 0, reagent: 22 },
    rangeBonus: [0, 0.7, 1.2, 1.7, 2.2],
    damageBonus: [0, 0.18, 0.30, 0.45, 0.64],
    range: [0, 2.2, 2.5, 2.8, 3.1],
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 36, 84, 195],
  },
];

export const DEVICE_LOOKUP = Object.fromEntries(DEVICES.map((d) => [d.type, d]));

export function getDeviceDef(type) {
  return DEVICE_LOOKUP[type] || DEVICES[0];
}

export function getDeviceStats(type, level = 1) {
  const def = getDeviceDef(type);
  const l = Math.max(1, Math.min(def.maxLevel, level));
  const pick = (arr, fallback = 0) => (Array.isArray(arr) ? (arr[l] ?? fallback) : arr);
  return {
    ...def,
    level: l,
    dreamPerSec: pick(def.dreamPerSec),
    reagentPerSec: pick(def.reagentPerSec),
    slowPct: pick(def.slowPct),
    coldDps: pick(def.coldDps),
    range: pick(def.range),
    revealRange: pick(def.revealRange),
    windDps: pick(def.windDps),
    threatReduction: pick(def.threatReduction),
    reactionBoost: pick(def.reactionBoost),
    repairPerSec: pick(def.repairPerSec),
    repairPctPerSec: pick(def.repairPctPerSec),
    doorDamageReduction: pick(def.doorDamageReduction),
    attackSpeedBonus: pick(def.attackSpeedBonus),
    electric: def.electric ? Boolean(def.electric[l]) : false,
    conversion: pick(def.conversion),
    capPerSec: pick(def.capPerSec),
    reflectPct: pick(def.reflectPct),
    flatReflect: pick(def.flatReflect),
    pulseInterval: pick(def.pulseInterval),
    pulseDamage: pick(def.pulseDamage),
    stunDuration: pick(def.stunDuration),
    rangeBonus: pick(def.rangeBonus),
    damageBonus: pick(def.damageBonus),
  };
}

export function getDeviceUpgradeCost(type, level) {
  const def = getDeviceDef(type);
  if (level >= def.maxLevel) return null;
  const next = level + 1;
  if (Array.isArray(def.upgradeDream)) {
    return {
      kind: 'level',
      nextLevel: next,
      dream: def.upgradeDream[next] || 0,
      reagent: (Array.isArray(def.upgradeReagent) && def.upgradeReagent[next]) || 0,
    };
  }
  return {
    kind: 'level',
    nextLevel: next,
    dream: Math.round(def.buildCost.dream * Math.pow(2.2, level - 1)),
    reagent: Math.round(2 + level * 3),
  };
}

// ---------- 特殊设施（12 种 · 不可购买 · 仅随机起始/盲盒开出 · 全部可拆除） ----------

export const SPECIAL_FACILITIES = [
  {
    type: 'nmr_reactor',
    category: 'special_facility',
    rarity: 'SSR',
    rarityLabel: 'SSR 超强',
    buyable: false,
    name: '核磁共振反应釜',
    short: '核磁釜',
    desc: '全房冷凝床与梦晶矿机产能乘算提高（1.6× 至 2.5×），每 25 秒额外凝结床产 10 秒的梦能脉冲。',
    mechanic: '全房产能倍增 · 脉冲产梦',
    accent: '#ffd86b',
    icon: 'nmr_reactor',
    maxLevel: 5,
    maxPerRoom: 2,
    incomeMult: [0, 1.60, 1.80, 2.05, 2.30, 2.50],
    pulseInterval: 25,
    pulseBedMult: 10,
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 28, 72, 180, 440],
    scrapRefund: { dream: 400, reagent: 10 },
  },
  {
    type: 'aqua_regia_cannon',
    category: 'special_facility',
    rarity: 'SSR',
    rarityLabel: 'SSR 超强',
    buyable: false,
    isTower: true,
    name: '王水超导炮',
    short: '王水炮',
    desc: '无视抗性与护盾恒按 1.35× 弱点结算，附加目标当前血量 1.2% 真伤、25% 破甲与灼烧（减疗 40%）。',
    mechanic: '无视抗性 · 百分比真伤 · 减疗',
    damageType: 'corrosion',
    accent: '#ffb347',
    icon: 'aqua_regia_cannon',
    maxLevel: 8,
    maxPerRoom: 2,
    baseDamage: 64,
    dmgGrowth: 2.35,
    baseInterval: 1.2,
    intervalDecay: 0.96,
    baseRange: 5.2,
    rangePerLevel: 0.1,
    fixedWeaknessMult: 1.35,
    hpPctDamage: 0.012,
    hpPctCapMult: 3,
    sunderPct: 0.25,
    sunderDuration: 4,
    burnPct: 0.12,
    baseUpgradeDream: 460,
    baseUpgradeReagent: 10,
    scrapRefund: { dream: 450, reagent: 12 },
  },
  {
    type: 'absolute_zero_spire',
    category: 'special_facility',
    rarity: 'SSR',
    rarityLabel: 'SSR 超强',
    buyable: false,
    name: '绝对零度超流塔',
    short: '绝对零度',
    desc: '5.5 格极寒场减速 40%–55%（含逃跑梦魇），每 6 秒强行冰封并破隐；对 ≤22% 血梦魇触发 +35%–50% 全源增伤（纯试剂升级）。',
    mechanic: '极寒控场 · 残血脆断斩杀',
    damageType: 'cold',
    accent: '#78f0ff',
    icon: 'absolute_zero_spire',
    maxLevel: 5,
    maxPerRoom: 2,
    range: 5.5,
    slowPct: [0, 0.40, 0.44, 0.48, 0.52, 0.55],
    coldDps: [0, 50, 260, 1200, 5200, 22000],
    pulseInterval: 6,
    freezeDuration: [0, 1.8, 1.95, 2.1, 2.25, 2.4],
    brittleHpPct: 0.22,
    brittleBonus: [0, 0.35, 0.38, 0.42, 0.46, 0.50],
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 28, 72, 180, 440],
    scrapRefund: { dream: 400, reagent: 10 },
  },
  {
    type: 'kekule_prism',
    category: 'special_facility',
    rarity: 'SR',
    rarityLabel: 'SR 强力',
    buyable: false,
    name: '凯库勒共振棱柱',
    short: '凯库勒柱',
    desc: '纯试剂升级：大幅强化相邻 8 格炮台的伤害、攻速、射程与反应链效果，每 15 秒刷新一次防停机护罩。',
    mechanic: '全能增幅光环 · 免控罩',
    accent: '#d89bff',
    icon: 'kekule_prism',
    maxLevel: 4,
    maxPerRoom: 2,
    range: 1.45,
    damageBonus: [0, 0.42, 0.56, 0.72, 0.90],
    attackSpeedBonus: [0, 0.28, 0.36, 0.45, 0.55],
    rangeBonus: [0, 1.2, 1.5, 1.75, 2.0],
    reactionBoost: 0.25,
    shieldInterval: 15,
    shieldDuration: 8,
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 24, 60, 150],
    scrapRefund: { dream: 260, reagent: 6 },
  },
  {
    type: 'titanium_seal_pump',
    category: 'special_facility',
    rarity: 'SR',
    rarityLabel: 'SR 强力',
    buyable: false,
    name: '钛合金气密增压泵',
    short: '增压泵',
    desc: '纯试剂升级：气密门上限 +35%–65% 且持续自愈；门血跌破 30% 时触发高压反震晕敌 2 秒并瞬回 18% 门血。',
    mechanic: '门上限倍增 · 危急反震',
    accent: '#8fe6c4',
    icon: 'titanium_seal_pump',
    maxLevel: 4,
    maxPerRoom: 1,
    doorHpBonus: [0, 0.35, 0.45, 0.55, 0.65],
    repairPctPerSec: [0, 0.012, 0.018, 0.024, 0.032],
    surgeHpPct: 0.30,
    surgeStun: 2.0,
    surgeHealPct: 0.18,
    surgeCooldown: 35,
    upgradeDream: [0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 24, 60, 150],
    scrapRefund: { dream: 240, reagent: 6 },
  },
  {
    type: 'soxhlet_extractor',
    category: 'special_facility',
    rarity: 'SR',
    rarityLabel: 'SR 强力',
    buyable: false,
    name: '索氏提取回流塔',
    short: '索氏塔',
    desc: '额外产出当前床产 35% 梦能与高额试剂（I–V），纯试剂升级；兼顾攻击抽取试剂滴液。',
    mechanic: '梦能试剂双产 · 纯试剂升',
    accent: '#63f2cf',
    icon: 'soxhlet_extractor',
    maxLevel: 5,
    maxPerRoom: 2,
    bedDreamShare: 0.35,
    reagentPerSec: [0, 1.4, 2.8, 5.6, 11.2, 22.4],
    siphonRange: 4.5,
    siphonCapPerSec: [0, 0.8, 1.6, 3.2, 6.4, 12.8],
    upgradeDream: [0, 0, 0, 0, 0, 0],
    upgradeReagent: [0, 0, 22, 54, 130, 300],
    scrapRefund: { dream: 240, reagent: 8 },
  },
  {
    type: 'blindbox_vending',
    category: 'special_facility',
    rarity: 'SR',
    rarityLabel: 'SR 强力',
    buyable: false,
    name: '全自动盲盒贩卖机',
    short: '盲盒机',
    desc: '本房买盲盒永久 7 折；每 65 秒自动存储 1 次免费迷你盲盒额度（最多存 2 次，SSR 概率减半）。',
    mechanic: '盲盒 7 折 · 定时送免费盒',
    accent: '#f6a8ff',
    icon: 'blindbox_vending',
    maxLevel: 1,
    maxPerRoom: 1,
    blindBoxDiscount: 0.7,
    freeBoxInterval: 65,
    freeBoxMax: 2,
    scrapRefund: { dream: 280, reagent: 0 },
  },
  {
    type: 'unstable_nitro_flask',
    category: 'special_facility',
    rarity: 'R',
    rarityLabel: 'R 双刃剑',
    buyable: false,
    isTower: true,
    name: '不稳定硝化反应瓶',
    short: '硝化瓶',
    desc: '超重型范围高热火力且不过热，附带灼烧减疗；但每次开火 12% 概率回火震伤自家门。',
    mechanic: '超重热爆 · 12% 自震回火',
    damageType: 'heat',
    accent: '#ff8559',
    icon: 'unstable_nitro_flask',
    maxLevel: 6,
    maxPerRoom: 2,
    baseDamage: 120,
    dmgGrowth: 2.60,
    baseInterval: 1.9,
    intervalDecay: 0.96,
    baseRange: 4.0,
    rangePerLevel: 0.08,
    aoe: 1.5,
    burnPct: 0.16,
    backfireChance: 0.12,
    backfireDoorPct: 0.025,
    backfireDisableSec: 1.5,
    baseUpgradeDream: 320,
    baseUpgradeReagent: 7,
    scrapRefund: { dream: 180, reagent: 4 },
  },
  {
    type: 'dream_loan_terminal',
    category: 'special_facility',
    rarity: 'R',
    rarityLabel: 'R 双刃剑',
    buyable: false,
    name: '黑市高利贷终端',
    short: '高利贷',
    desc: '每秒白送等于当前床产 100% 的梦能，但房间仇恨暴涨 +1.8 且气密门承伤 +15%；扛不住随时拆掉止损。',
    mechanic: '双倍床产 · 引仇易伤',
    accent: '#ffad5c',
    icon: 'dream_loan_terminal',
    maxLevel: 1,
    maxPerRoom: 2,
    bedDreamShare: 1.0,
    threatBonus: 1.8,
    doorVulnMult: 1.15,
    scrapRefund: { dream: 160, reagent: 0 },
  },
  {
    type: 'leaky_thermos',
    category: 'special_facility',
    rarity: 'N',
    rarityLabel: 'N 拉完了',
    buyable: false,
    isTower: true,
    name: '漏水老暖水瓶',
    short: '漏水瓶',
    desc: '每 4.5 秒泼出一滴固定 3 点伤害的温水（永不成长），还把地板弄湿令相邻 8 格炮台攻速 -5%。建议立刻敲碎。',
    mechanic: '3点固定温水 · 湿滑减速',
    damageType: 'heat',
    accent: '#8a867c',
    icon: 'leaky_thermos',
    maxLevel: 1,
    maxPerRoom: 3,
    baseDamage: 3,
    baseInterval: 4.5,
    baseRange: 2.2,
    adjacentSlowPenalty: 0.05,
    scrapRefund: { dream: 60, reagent: 0 },
  },
  {
    type: 'leaking_batteries',
    category: 'special_facility',
    rarity: 'N',
    rarityLabel: 'N 拉完了',
    buyable: false,
    name: '漏液的干电池堆',
    short: '漏液电池',
    desc: '不断渗出腐蚀液：每 8 秒偷扣 2% 当前梦能（最少 2 点），相邻 8 格炮台攻速 -10%。越早拆掉越赚！',
    mechanic: '每8秒偷梦能 · 邻炮减速',
    accent: '#7c877c',
    icon: 'leaking_batteries',
    maxLevel: 1,
    maxPerRoom: 3,
    leakInterval: 8,
    leakPct: 0.02,
    leakMin: 2,
    adjacentSlowPenalty: 0.10,
    scrapRefund: { dream: 80, reagent: 0 },
  },
  {
    type: 'expired_litmus_box',
    category: 'special_facility',
    rarity: 'N',
    rarityLabel: 'N 拉完了',
    buyable: false,
    name: '过期石蕊试纸盒',
    short: '过期试纸',
    desc: '每秒只产 0.08 试剂（12.5 秒攒 1 瓶），梦魇经过只会变色提醒。拆掉直接拿 2 瓶启动试剂反而更划算。',
    mechanic: '极低试剂 · 变色播报梗',
    accent: '#9c8f96',
    icon: 'expired_litmus_box',
    maxLevel: 1,
    maxPerRoom: 3,
    reagentPerSec: 0.08,
    senseRange: 5.0,
    scrapRefund: { dream: 50, reagent: 2 },
  },
];

export const SPECIAL_FACILITY_LOOKUP = Object.fromEntries(SPECIAL_FACILITIES.map((s) => [s.type, s]));

export function isSpecialFacilityType(type) {
  return Boolean(SPECIAL_FACILITY_LOOKUP[type]);
}

export function getSpecialFacilityDef(type) {
  return SPECIAL_FACILITY_LOOKUP[type] || null;
}

export function getSpecialFacilityStats(type, level = 1) {
  const def = getSpecialFacilityDef(type);
  if (!def) return null;
  const l = Math.max(1, Math.min(def.maxLevel || 1, level));
  const pick = (arr, fallback = 0) => (Array.isArray(arr) ? (arr[l] ?? fallback) : (arr ?? fallback));
  const out = {
    ...def,
    level: l,
    incomeMult: pick(def.incomeMult, 1),
    slowPct: pick(def.slowPct, 0),
    coldDps: pick(def.coldDps, 0),
    freezeDuration: pick(def.freezeDuration, 0),
    brittleBonus: pick(def.brittleBonus, 0),
    damageBonus: pick(def.damageBonus, 0),
    attackSpeedBonus: pick(def.attackSpeedBonus, 0),
    rangeBonus: pick(def.rangeBonus, 0),
    doorHpBonus: pick(def.doorHpBonus, 0),
    repairPctPerSec: pick(def.repairPctPerSec, 0),
    reagentPerSec: pick(def.reagentPerSec, 0),
    siphonCapPerSec: pick(def.siphonCapPerSec, 0),
    range: pick(def.range, def.baseRange || 0),
  };
  if (def.isTower) {
    if (def.dmgGrowth) {
      out.damage = def.baseDamage * Math.pow(def.dmgGrowth, l - 1);
      out.interval = Math.max(0.35, def.baseInterval * Math.pow(def.intervalDecay || 0.96, l - 1));
      out.range = (def.baseRange || 3.5) + (def.rangePerLevel || 0) * (l - 1);
    } else {
      out.damage = def.baseDamage || 0;
      out.interval = def.baseInterval || 1;
      out.range = def.baseRange || 2.2;
    }
  }
  return out;
}

export function getSpecialFacilityUpgradeCost(type, level) {
  const def = getSpecialFacilityDef(type);
  if (!def || level >= (def.maxLevel || 1)) return null;
  const next = level + 1;
  if (Array.isArray(def.upgradeDream)) {
    return {
      kind: 'level',
      nextLevel: next,
      dream: def.upgradeDream[next] || 0,
      reagent: (Array.isArray(def.upgradeReagent) && def.upgradeReagent[next]) || 0,
    };
  }
  if (def.baseUpgradeDream) {
    return {
      kind: 'level',
      nextLevel: next,
      dream: Math.round(def.baseUpgradeDream * Math.pow(2, level - 1)),
      reagent: Math.round((def.baseUpgradeReagent || 4) * Math.pow(1.8, level - 1)),
    };
  }
  return null;
}

// ---------- 未知试剂盲盒 ----------

export const BLIND_BOX_DEF = {
  type: 'blind_box',
  category: 'blindbox',
  buyable: true,
  name: '未知试剂盲盒',
  short: '盲盒',
  desc: '随机开出任何东西：超强特殊设施、常规高阶炮台/设备、即时暴击补给，也可能开出“拉完了”整活物品。',
  mechanic: '全物品随机 · 随床动态定价',
  accent: '#ff9af2',
  icon: 'blind_box',
  maxLevel: 1,
  buildCost: { dream: CONFIG.blindBox.baseCost, reagent: 0 },
};

export function getBlindBoxCost(bedLevel = 1, hasVending = false) {
  const lv = Math.max(1, Math.min(CONFIG.bed.maxLevel, Math.floor(Number(bedLevel) || 1)));
  const raw = (CONFIG.blindBox?.baseCost || 80) * Math.pow(2, lv - 1);
  const mult = hasVending ? (CONFIG.blindBox?.vendingDiscount || 0.7) : 1;
  return { dream: Math.round(raw * mult), reagent: 0 };
}

// ---------- 纯随机起始设施池（50% 常规保留 + 50% 特殊设施） ----------

export const STARTER_POOL = [
  // 50% 保留常规起始设施
  { type: 'acid', stage: 1, level: 1, weight: 5 },
  { type: 'oxid', stage: 1, level: 1, weight: 4 },
  { type: 'chelate', stage: 1, level: 1, weight: 5 },
  { type: 'alkali', stage: 1, level: 1, weight: 5 },
  { type: 'dream_mine', level: 1, weight: 8 },
  { type: 'analyzer', level: 1, weight: 6 },
  { type: 'tesla_coil', level: 1, weight: 5 },
  { type: 'cryo_turret', level: 1, weight: 5 },
  { type: 'repair_bot', level: 1, weight: 4 },
  { type: 'catalyst', level: 1, weight: 1 },
  { type: 'prism_relay', level: 1, weight: 1 },
  { type: 'atm', level: 1, weight: 1 },
  // 50% 特殊设施（SSR 9% / SR 18% / R 9% / N 14%）
  { type: 'nmr_reactor', level: 1, weight: 3 },
  { type: 'aqua_regia_cannon', level: 1, weight: 3 },
  { type: 'absolute_zero_spire', level: 1, weight: 3 },
  { type: 'kekule_prism', level: 1, weight: 4.5 },
  { type: 'titanium_seal_pump', level: 1, weight: 4.5 },
  { type: 'soxhlet_extractor', level: 1, weight: 4.5 },
  { type: 'blindbox_vending', level: 1, weight: 4.5 },
  { type: 'unstable_nitro_flask', level: 1, weight: 4.5 },
  { type: 'dream_loan_terminal', level: 1, weight: 4.5 },
  { type: 'leaky_thermos', level: 1, weight: 4.7 },
  { type: 'leaking_batteries', level: 1, weight: 4.7 },
  { type: 'expired_litmus_box', level: 1, weight: 4.6 },
];

export function rollStarterForRoom(room, rngFn = Math.random) {
  const total = STARTER_POOL.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.max(0, Math.min(0.999999, Number(rngFn()) || 0)) * total;
  let picked = STARTER_POOL[0];
  for (const entry of STARTER_POOL) {
    roll -= entry.weight;
    if (roll <= 0) {
      picked = entry;
      break;
    }
  }
  const tile = room && room.starter && room.starter.tile
    ? { x: room.starter.tile.x, y: room.starter.tile.y }
    : { x: 4, y: 2 };
  const starter = {
    type: picked.type,
    level: picked.level || 1,
    tile,
    revealed: false,
  };
  if (isSeriesTowerType(picked.type)) starter.stage = picked.stage || 1;
  return starter;
}

// ---------- 统一炮台系列与建造目录 ----------

export const ACID_DEF = {
  type: 'acid',
  category: 'tower',
  name: '酸系主炮',
  short: '酸系',
  desc: '从硅酸到高氯酸的六阶段进化线，主打腐蚀破甲与灼烧减疗。曾解锁的阶段可直接起建。',
  mechanic: '六阶段 · 破甲减疗',
  accent: '#b8e37a',
  icon: 'acid',
  maxLevel: 3,
};

export const OXID_DEF = {
  type: 'oxid',
  category: 'tower',
  name: '氧化主炮',
  short: '氧化',
  desc: '从双氧水到二氟化二氧的六阶段进化线，主打高爆范围、击穿护盾、残血斩杀与无视回巢减伤。',
  mechanic: '六阶段 · 破盾斩杀',
  accent: '#ff8d6b',
  icon: 'oxid',
  maxLevel: 3,
};

export const CHELATE_DEF = {
  type: 'chelate',
  category: 'tower',
  name: '络合主炮',
  short: '络合',
  desc: '从氨水到 EDTA 的六阶段配位进化线，主打多目标折射、降攻迟滞、定身控场与命中修门回能。',
  mechanic: '六阶段 · 降攻护门',
  accent: '#63f2c8',
  icon: 'chelate',
  maxLevel: 3,
};

export const ALKALI_DEF = {
  type: 'alkali',
  category: 'tower',
  name: '碱金属炮',
  short: '碱金属',
  desc: '从锂到钫的六阶段水爆进化线，先投掷金属弹再自动喷水 0.5 秒延迟引爆，大范围全额爆破并双倍克制召唤物。',
  mechanic: '六阶段 · 喷水爆破',
  accent: '#ffd15c',
  icon: 'alkali',
  maxLevel: 3,
};

export const TOWER_SERIES = [
  {
    type: 'acid',
    name: ACID_DEF.name,
    short: ACID_DEF.short,
    label: '酸系列',
    icon: ACID_DEF.icon,
    accent: ACID_DEF.accent,
    positioning: '腐蚀破甲 · 灼烧减疗 40% · 净化门伤',
    desc: ACID_DEF.desc,
    stages: ACID_STAGES,
    unlockedKey: 'acidUnlocked',
  },
  {
    type: 'oxid',
    name: OXID_DEF.name,
    short: OXID_DEF.short,
    label: '氧化系列',
    icon: OXID_DEF.icon,
    accent: OXID_DEF.accent,
    positioning: '范围强氧爆燃 · 击穿护盾 · 残血斩杀与截杀回巢',
    desc: OXID_DEF.desc,
    stages: OXID_STAGES,
    unlockedKey: 'oxidUnlocked',
  },
  {
    type: 'chelate',
    name: CHELATE_DEF.name,
    short: CHELATE_DEF.short,
    label: '络合系列',
    icon: CHELATE_DEF.icon,
    accent: CHELATE_DEF.accent,
    positioning: '多目标配位折射 · 降攻迟滞定身 · 命中修门回梦能',
    desc: CHELATE_DEF.desc,
    stages: CHELATE_STAGES,
    unlockedKey: 'chelateUnlocked',
  },
  {
    type: 'alkali',
    name: ALKALI_DEF.name,
    short: ALKALI_DEF.short,
    label: '碱金属系列',
    icon: ALKALI_DEF.icon,
    accent: ALKALI_DEF.accent,
    positioning: '投掷喷水 0.5 秒引爆 · 全额范围清群 · 双倍克制召唤物',
    desc: ALKALI_DEF.desc,
    stages: ALKALI_STAGES,
    unlockedKey: 'alkaliUnlocked',
  },
];

export const SERIES_TOWER_TYPES = TOWER_SERIES.map((s) => s.type);
export const TOWER_SERIES_LOOKUP = Object.fromEntries(TOWER_SERIES.map((s) => [s.type, s]));

export function isSeriesTowerType(type) {
  return Boolean(TOWER_SERIES_LOOKUP[type]);
}

export function getSeriesMeta(type) {
  return TOWER_SERIES_LOOKUP[type] || TOWER_SERIES[0];
}

export function getSeriesStages(type) {
  return getSeriesMeta(type).stages;
}

export function getSeriesStage(type, stage) {
  const stages = getSeriesStages(type);
  return stages.find((s) => s.stage === stage) || stages[0];
}

export function getSeriesBuildCost(type, stage) {
  return { ...getSeriesStage(type, stage).buildCost };
}

export function getSeriesStats(type, stage, level = 1) {
  const s = getSeriesStage(type, stage);
  const t = CONFIG.acid.tierMult[level] || 1;
  return {
    ...s,
    damage: s.baseDamage * t,
    interval: s.baseInterval * (1 - CONFIG.acid.intervalPerTier * (level - 1)),
    range: s.baseRange + CONFIG.acid.rangePerTier * (level - 1),
    aoe: s.aoe + (level >= 3 && s.aoe > 0 ? 0.25 : 0),
    chains: s.chains || 0,
    level,
    tierMult: t,
  };
}

export function getSeriesUpgradeCost(type, stage, level) {
  const cur = getSeriesStage(type, stage);
  if (level < CONFIG.acid.maxTier) {
    const dreamMult = level === 1 ? 1.0 : 2.0;
    const reagent = level === 1
      ? 0
      : (stage <= 1 ? 0 : Math.max(1, Math.round((cur.buildCost.reagent || 1) * 0.6)));
    return {
      kind: 'level',
      nextLevel: level + 1,
      dream: Math.round(cur.buildCost.dream * dreamMult),
      reagent,
    };
  }
  if (stage < CONFIG.acid.maxStage) {
    const next = getSeriesStage(type, stage + 1);
    return {
      kind: 'evolve',
      nextStage: stage + 1,
      nextName: next.name,
      dream: Math.round(next.buildCost.dream * CONFIG.acid.unlockDiscount),
      reagent: next.buildCost.reagent,
    };
  }
  return null;
}

export function getSeriesUnlocked(holder, type = 'acid') {
  const meta = getSeriesMeta(type);
  const val = Number(holder && holder[meta.unlockedKey]);
  return Math.max(1, Math.min(meta.stages.length, Number.isFinite(val) ? val : 1));
}

export function setSeriesUnlocked(holder, type, nextStage) {
  if (!holder) return 1;
  const meta = getSeriesMeta(type);
  const cur = getSeriesUnlocked(holder, type);
  const clamped = Math.max(cur, Math.min(meta.stages.length, Number(nextStage) || 1));
  holder[meta.unlockedKey] = clamped;
  return clamped;
}

export const BUILD_DEFS = [
  ACID_DEF,
  OXID_DEF,
  CHELATE_DEF,
  ALKALI_DEF,
  ...SPECIAL_TOWERS,
  ...DEVICES,
  ...SPECIAL_FACILITIES,
  BLIND_BOX_DEF,
];

export const BUILD_LOOKUP = Object.fromEntries(BUILD_DEFS.map((d) => [d.type, d]));

export function getBuildDef(type) {
  return BUILD_LOOKUP[type] || null;
}

export function getBuildCost(type, options = {}) {
  if (isSeriesTowerType(type)) {
    return getSeriesBuildCost(type, options.stage || 1);
  }
  if (type === 'blind_box') {
    return getBlindBoxCost(options.bedLevel || 1, Boolean(options.hasVending));
  }
  const def = getBuildDef(type);
  if (!def) return null;
  if (def.buyable === false) return def.scrapRefund ? { ...def.scrapRefund } : { dream: 0, reagent: 0 };
  return def.buildCost ? { ...def.buildCost } : null;
}

export function getUpgradeCost(building) {
  if (!building) return null;
  if (isSeriesTowerType(building.type)) return getSeriesUpgradeCost(building.type, building.stage, building.level);
  if (SPECIAL_LOOKUP[building.type]) return getSpecialUpgradeCost(building.type, building.level);
  if (DEVICE_LOOKUP[building.type]) return getDeviceUpgradeCost(building.type, building.level);
  if (SPECIAL_FACILITY_LOOKUP[building.type]) {
    return getSpecialFacilityUpgradeCost(building.type, building.level);
  }
  return null;
}

export function getBuildingStats(building) {
  if (!building) return null;
  if (isSeriesTowerType(building.type)) return getSeriesStats(building.type, building.stage, building.level);
  if (SPECIAL_LOOKUP[building.type]) return getSpecialStats(building.type, building.level);
  if (DEVICE_LOOKUP[building.type]) return getDeviceStats(building.type, building.level);
  if (SPECIAL_FACILITY_LOOKUP[building.type]) {
    return getSpecialFacilityStats(building.type, building.level);
  }
  if (building.type === 'blind_box') return { ...BLIND_BOX_DEF, level: 1 };
  return null;
}

export function getBuildingLabel(building) {
  if (!building) return '未知装置';
  if (isSeriesTowerType(building.type)) {
    const s = getSeriesStage(building.type, building.stage);
    return `${s.short} ${roman(building.level)}`;
  }
  if (building.type === 'blind_box') return BLIND_BOX_DEF.name;
  const def = getBuildDef(building.type);
  if (!def) return building.type;
  if ((def.maxLevel || 1) <= 1) return def.short || def.name;
  return `${def.short} ${roman(building.level)}`;
}

export function roman(n) {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n] || String(n);
}

export function formatCost(cost) {
  if (!cost) return '';
  const parts = [];
  if (cost.dream) parts.push(`梦能 ${cost.dream}`);
  if (cost.reagent) parts.push(`试剂 ${cost.reagent}`);
  return parts.join(' · ');
}

/**
 * 统一拆除返还计算（供模拟层扣返、AI 估值与 UI 检查器共用，杜绝盲盒低买高卖套利）。
 */
export function getBuildingSellRefund(building) {
  if (!building) return { dream: 0, reagent: 0 };
  if (building.type === 'blind_box') {
    const paid = building.invested?.dream || building.blindBoxPaidDream || 0;
    return { dream: Math.floor(paid * (CONFIG.sellRefund || 0.5)), reagent: 0 };
  }
  if (isSpecialFacilityType(building.type)) {
    const def = getSpecialFacilityDef(building.type);
    const scrap = def?.scrapRefund || { dream: 50, reagent: 0 };
    const inv = building.invested || { dream: 0, reagent: 0 };
    let baseDream = scrap.dream || 0;
    let baseReagent = scrap.reagent || 0;
    if (building.fromBlindBox) {
      const cap = Math.floor((building.blindBoxPaidDream || CONFIG.blindBox.baseCost || 80) * 0.48);
      baseDream = Math.min(baseDream, cap);
      baseReagent = Math.min(baseReagent, 2);
    }
    return {
      dream: baseDream + Math.floor((inv.dream || 0) * (CONFIG.sellRefund || 0.5)),
      reagent: baseReagent + Math.floor((inv.reagent || 0) * (CONFIG.sellRefund || 0.5)),
    };
  }
  if (building.invested && Number.isFinite(building.invested.dream)) {
    return {
      dream: Math.floor((building.invested.dream || 0) * (CONFIG.sellRefund || 0.5)),
      reagent: Math.floor((building.invested.reagent || 0) * (CONFIG.sellRefund || 0.5)),
    };
  }
  // 兼容 UI 预览/mock 未挂载 invested 字段的情况
  let totalDream = 0;
  let totalReagent = 0;
  if (isSeriesTowerType(building.type)) {
    const bc = getSeriesBuildCost(building.type, building.stage || 1);
    totalDream += bc.dream || 0;
    totalReagent += bc.reagent || 0;
    for (let lv = 1; lv < (building.level || 1); lv += 1) {
      const uc = getSeriesUpgradeCost(building.type, building.stage || 1, lv);
      if (uc) {
        totalDream += uc.dream || 0;
        totalReagent += uc.reagent || 0;
      }
    }
  } else {
    const def = getBuildDef(building.type);
    totalDream += (def?.buildCost?.dream) || 0;
    totalReagent += (def?.buildCost?.reagent) || 0;
    for (let lv = 1; lv < (building.level || 1); lv += 1) {
      const uc = getUpgradeCost({ ...building, level: lv });
      if (uc) {
        totalDream += uc.dream || 0;
        totalReagent += uc.reagent || 0;
      }
    }
  }
  return {
    dream: Math.floor(totalDream * (CONFIG.sellRefund || 0.5)),
    reagent: Math.floor(totalReagent * (CONFIG.sellRefund || 0.5)),
  };
}
