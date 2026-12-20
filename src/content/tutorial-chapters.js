// 新手教程全部 12 章纯数据定义（零 DOM/Storage 依赖，全部数值从 src/content 同层导出注入）。

import {
  CONFIG,
  DIFFICULTIES,
  getBedUpgradeCost,
  getDoorUpgradeCost,
} from './config.js';
import {
  DAMAGE_TYPES,
  TOWER_SERIES,
  ACID_STAGES,
  ACID_DEF,
  OXID_DEF,
  CHELATE_DEF,
  ALKALI_DEF,
  SPECIAL_TOWERS,
  DEVICES,
  SPECIAL_FACILITIES,
  BLIND_BOX_DEF,
  STARTER_POOL,
  getAcidStage,
  getDeviceDef,
  getDeviceStats,
  getSpecialFacilityDef,
  getBlindBoxCost,
  getBuildDef,
  formatCost,
} from './towers.js';
import {
  NIGHTMARES,
  WEAKNESS_MULT,
  RESIST_MULT,
} from './nightmares.js';
import {
  ROOMS,
  ROOMMATE_NAMES,
  isBuildableTile,
} from './rooms.js';
import {
  REACTIONS,
  REACTION_LOOKUP,
} from './reactions.js';
import {
  ROOMMATE_TRAITS,
  RELIC_REWARDS,
  ACHIEVEMENTS,
  DAILY_MODIFIERS,
  getDailyPlan,
} from './social.js';

export function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return value;
}

export function renderTemplate(template, inject = {}) {
  const source = typeof template === 'string' ? template : '';
  const values = inject && typeof inject === 'object' ? inject : {};
  return source.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  ));
}

function fmtPctValue(ratio, digits = 0) {
  const num = Number(ratio) * 100;
  if (!Number.isFinite(num)) return 0;
  return digits > 0 ? Number(num.toFixed(digits)) : Math.round(num);
}

function formatDurationSpan(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins <= 0) return `${secs} 秒`;
  if (secs <= 0) return `${mins} 分`;
  return `${mins} 分 ${secs} 秒`;
}

function buildingTypeName(type) {
  if (type === 'acid') return ACID_DEF.name;
  if (type === 'oxid') return OXID_DEF.name;
  if (type === 'chelate') return CHELATE_DEF.name;
  if (type === 'alkali') return ALKALI_DEF.name;
  if (type === 'door') return '气密门';
  const def = getBuildDef(type);
  return def ? def.name : String(type || '');
}

function damageTypeName(type) {
  return (DAMAGE_TYPES[type] && DAMAGE_TYPES[type].name) || String(type || '');
}

function createParagraph({ heading = '', template, inject = {}, refType = null, refId = null }) {
  return {
    heading,
    template,
    inject: { ...inject },
    text: renderTemplate(template, inject),
    refType,
    refId,
  };
}

function countRoomBuildable(room) {
  let count = 0;
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      if (isBuildableTile(room, { x, y })) count += 1;
    }
  }
  return count;
}

function formatDeviceMetric(type, stats) {
  switch (type) {
    case 'dream_mine':
      return `每秒产出 ${stats.dreamPerSec} 梦能`;
    case 'analyzer':
      return `每秒产出 ${stats.reagentPerSec} 试剂`;
    case 'condenser':
      return `减速 ${fmtPctValue(stats.slowPct)}%、冷伤每秒 ${stats.coldDps}、范围 ${stats.range} 格`;
    case 'vent':
      return `反隐 ${stats.revealRange} 格、风伤每秒 ${stats.windDps}、降低威胁 ${fmtPctValue(stats.threatReduction)}%`;
    case 'catalyst':
      return `反应链增伤 +${fmtPctValue(stats.reactionBoost)}%、范围 ${stats.range} 格`;
    case 'neutralizer':
      return `每秒修门 ${stats.repairPerSec} + ${fmtPctValue(stats.repairPctPerSec, 1)}% 上限、门体减伤 ${fmtPctValue(stats.doorDamageReduction)}%`;
    case 'accelerator':
      return `相邻攻速 +${fmtPctValue(stats.attackSpeedBonus)}%、范围 ${stats.range} 格${stats.electric ? '且附带电伤' : ''}`;
    case 'atm':
      return `伤害转化 ${fmtPctValue(stats.conversion)}% 梦能、每秒上限 ${stats.capPerSec}、范围 ${stats.range} 格`;
    case 'repair_bot':
      return `每秒焊修气密门 ${fmtPctValue(stats.repairPctPerSec, 1)}%（无视锁修）、范围 ${stats.range} 格`;
    case 'thorns_grid':
      return `受击反弹 ${fmtPctValue(stats.reflectPct)}% + ${stats.flatReflect} 点电伤、范围 ${stats.range} 格`;
    case 'emp_beacon':
      return `每 ${stats.pulseInterval} 秒释放 ${stats.pulseDamage} 点电磁脉冲并晕眩 ${stats.stunDuration} 秒（范围 ${stats.range} 格）`;
    case 'prism_relay':
      return `相邻炮台射程 +${stats.rangeBonus} 格、伤害 +${fmtPctValue(stats.damageBonus)}%`;
    default:
      return '';
  }
}

function formatReactionEffectSummary(reaction) {
  const eff = reaction.effect || {};
  const parts = [];
  if (eff.acidDamageBonus) parts.push(`酸系伤害 +${fmtPctValue(eff.acidDamageBonus)}%`);
  if (eff.spread) parts.push('灼烧与腐蚀扩散');
  if (eff.slowBonus) parts.push(`减速额外 +${fmtPctValue(eff.slowBonus)}%`);
  if (eff.reveal) parts.push('强化反隐');
  if (eff.electric) parts.push('附带电属性');
  if (eff.stunChance) parts.push(`${fmtPctValue(eff.stunChance)}% 概率眩晕`);
  if (eff.aoeBonus) parts.push(`范围 +${fmtPctValue(eff.aoeBonus)}%`);
  if (eff.damageBonus) parts.push(`伤害 +${fmtPctValue(eff.damageBonus)}%`);
  if (eff.interval) parts.push(`每 ${eff.interval} 秒触发氧化爆裂`);
  if (eff.chainBonus) parts.push(`连锁目标 +${eff.chainBonus}`);
  if (eff.attackSpeedBonus) parts.push(`攻速 +${fmtPctValue(eff.attackSpeedBonus)}%`);
  if (eff.doorRegen) parts.push(`门体额外回血 +${eff.doorRegen}/秒`);
  if (eff.damageReduction) parts.push(`气体与腐蚀减伤 ${fmtPctValue(eff.damageReduction)}%`);
  if (eff.sunder) parts.push(`附带 ${fmtPctValue(eff.sunder)}% 破甲`);
  if (eff.mineYieldBonus) parts.push(`矿机梦能产量 +${fmtPctValue(eff.mineYieldBonus)}%`);
  if (eff.teslaDamageBonus) parts.push(`电弧伤害 +${fmtPctValue(eff.teslaDamageBonus)}%`);
  if (eff.repairBoost) parts.push(`焊修效率 +${fmtPctValue(eff.repairBoost)}%`);
  if (eff.doorReduction) parts.push(`气密门额外减伤 ${fmtPctValue(eff.doorReduction)}%`);
  if (eff.pulseIntervalMult) parts.push(`脉冲间隔缩短 ${fmtPctValue(1 - eff.pulseIntervalMult)}%`);
  if (eff.pulseRangeBonus) parts.push(`脉冲范围 +${eff.pulseRangeBonus} 格`);
  return parts.join('、');
}

// 预计算与内容表严格同源的聚合指标
const difficultyList = Object.values(DIFFICULTIES);
const bedLv2Cost = getBedUpgradeCost(1);
const doorLv2Cost = getDoorUpgradeCost(1);
const firstBedReagentLv = CONFIG.bed.upgradeReagent.findIndex((amount) => amount > 0);
const firstDoorReagentLv = CONFIG.door.upgradeReagent.findIndex((amount) => amount > 0);

const dreamMineDef = getDeviceDef('dream_mine');
const dreamMineLv1 = getDeviceStats('dream_mine', 1);
const dreamMineMax = getDeviceStats('dream_mine', dreamMineDef.maxLevel);
const analyzerDef = getDeviceDef('analyzer');
const atmDef = getDeviceDef('atm');
const atmLv1 = getDeviceStats('atm', 1);
const atmMax = getDeviceStats('atm', atmDef.maxLevel);
const catalystDef = getDeviceDef('catalyst');
const neutralizerDef = getDeviceDef('neutralizer');
const ventDef = getDeviceDef('vent');
const vendingDef = getSpecialFacilityDef('blindbox_vending');

const silicaStage = getAcidStage(1);
const sulfuricStage = getAcidStage(4);
const hypoStage = getAcidStage(5);

const roomBuildableCounts = ROOMS.map(countRoomBuildable);
const roomMinW = Math.min(...ROOMS.map((r) => r.w));
const roomMaxW = Math.max(...ROOMS.map((r) => r.w));
const roomMinH = Math.min(...ROOMS.map((r) => r.h));
const roomMaxH = Math.max(...ROOMS.map((r) => r.h));
const roomMinBuildable = Math.min(...roomBuildableCounts);
const roomMaxBuildable = Math.max(...roomBuildableCounts);

const specialFacTypeSet = new Set(SPECIAL_FACILITIES.map((f) => f.type));
const starterTotalWeight = STARTER_POOL.reduce((sum, item) => sum + item.weight, 0);
const starterSpecialWeight = STARTER_POOL
  .filter((item) => specialFacTypeSet.has(item.type))
  .reduce((sum, item) => sum + item.weight, 0);
const starterRegularPct = Math.round(((starterTotalWeight - starterSpecialWeight) / starterTotalWeight) * 100);
const starterSpecialPct = Math.round((starterSpecialWeight / starterTotalWeight) * 100);

const ssrFacilities = SPECIAL_FACILITIES.filter((f) => f.rarity === 'SSR');
const srFacilities = SPECIAL_FACILITIES.filter((f) => f.rarity === 'SR');
const rFacilities = SPECIAL_FACILITIES.filter((f) => f.rarity === 'R');
const nFacilities = SPECIAL_FACILITIES.filter((f) => f.rarity === 'N');

const relicSummaryText = RELIC_REWARDS.map((item) => {
  if (item.kind === 'doorHealPct') {
    return `${item.label}（${fmtPctValue(item.min)}%–${fmtPctValue(item.max)}% 门血）`;
  }
  const unit = item.kind === 'reagent' ? '试剂' : '梦能';
  return `${item.label}（${item.min}–${item.max} ${unit}）`;
}).join('、');

const dailyPlanSample = getDailyPlan(new Date('2026-12-13T12:00:00'));

export const TUTORIAL_CHAPTER_DEFS = deepFreeze([
  // 第 1 章：目标与胜负
  {
    id: 'ch01-goal',
    order: 1,
    title: '目标与胜负',
    summary: '了解清退全部梦魇的胜利目标、宿舍沦陷条件以及结算评级与本机记录。',
    icon: 'target',
    paragraphs: [
      createParagraph({
        heading: '清退全魇即胜利',
        template: '三楼宿舍共有 {roomCount} 间宿舍，你将与 {roommateCount} 名舍友同场守夜，气密门初始耐久为 {doorHpLv1}。本局无天亮倒计时（天亮秒数为 {dawnSeconds}），必须正面击退全部梦魇才能获胜。',
        inject: {
          roomCount: ROOMS.length,
          roommateCount: CONFIG.roommates.count,
          doorHpLv1: CONFIG.door.hp[1],
          dawnSeconds: DIFFICULTIES.normal.dawnSeconds,
        },
      }),
      createParagraph({
        heading: '失败条件与难度规模',
        template: '若气密门被攻破后在房内遭梦魇撞上，或熄灯后滞留走廊被追上，本局即判负。游戏提供 {difficultyCount} 档难度（{difficultyNames}），高难度会追加第二只增援梦魇，同样须全部击退方能过关。',
        inject: {
          difficultyCount: difficultyList.length,
          difficultyNames: difficultyList.map((d) => d.name).join(' / '),
        },
      }),
      createParagraph({
        heading: '结算评级与本机值班记录',
        template: '对局结束会综合结局、气密门余血、梦魇击杀、反应链触发次数与压力等级结算评级，并写入本机值班记录；记录保存各难度胜率、每日守夜（共 {dailyModCount} 种词条随机组合）以及 {achievementCount} 项成就。',
        inject: {
          dailyModCount: DAILY_MODIFIERS.length,
          achievementCount: ACHIEVEMENTS.length,
        },
      }),
    ],
  },

  // 第 2 章：入住阶段
  {
    id: 'ch02-boarding',
    order: 2,
    title: '入住阶段',
    summary: '把握熄灯前抢房窗口、上床锁门机制、隐藏起始设施随机池与选房要点。',
    icon: 'bed',
    paragraphs: [
      createParagraph({
        heading: '抢房倒计时与上床锁门',
        template: '开局拥有 {boardingDuration} 秒入住倒计时，你的走廊移速为每秒 {playerSpeed} 格，快于舍友的每秒 {roommateSpeed} 格。进入空宿舍并靠近冷凝床（交互半径 {bedInteractRadius} 格）上床即可锁门，梦魇将在 {spawnDelay} 秒后从楼梯间现身。',
        inject: {
          boardingDuration: CONFIG.boarding.duration,
          playerSpeed: CONFIG.boarding.playerSpeed,
          roommateSpeed: CONFIG.boarding.roommateSpeed,
          bedInteractRadius: CONFIG.boarding.bedInteractRadius,
          spawnDelay: CONFIG.spawnDelay,
        },
      }),
      createParagraph({
        heading: '空房余量与房型尺寸',
        template: '整层 {roomCount} 间宿舍由你与 {roommateCount} 名舍友同场竞速，全部落位后仍余 {emptyRoomCount} 间空房。房间外形介于 {minW}×{minH} 至 {maxW}×{maxH} 格，除去床位与隔断后可建空间在 {minBuildable} 至 {maxBuildable} 格之间。',
        inject: {
          roomCount: ROOMS.length,
          roommateCount: CONFIG.roommates.count,
          emptyRoomCount: ROOMS.length - CONFIG.roommates.count - 1,
          minW: roomMinW,
          minH: roomMinH,
          maxW: roomMaxW,
          maxH: roomMaxH,
          minBuildable: roomMinBuildable,
          maxBuildable: roomMaxBuildable,
        },
      }),
      createParagraph({
        heading: '隐藏起始设施随机揭晓',
        template: '进房前无法预知室内起始设施，上床瞬间会从 {starterPoolCount} 项起始池中随机揭晓一座——常规炮台与设备总权重占 {regularStarterPct}%，不可购买的 {specialFacCount} 种特殊设施总权重占 {specialStarterPct}%。',
        inject: {
          starterPoolCount: STARTER_POOL.length,
          regularStarterPct: starterRegularPct,
          specialFacCount: SPECIAL_FACILITIES.length,
          specialStarterPct: starterSpecialPct,
        },
      }),
      createParagraph({
        heading: '选房格局考量',
        template: '从 {firstRoomNum} 室到 {lastRoomNum} 室各有不同门朝向、异形缺角与室内隔断，冷凝床固定占 {bedW}×{bedH} 格。优先挑选前区开阔、便于贴门集中架炮与串联反应链的房型；若揭晓到负面废品，直接拆除腾格止损。',
        inject: {
          firstRoomNum: ROOMS[0].number,
          lastRoomNum: ROOMS[ROOMS.length - 1].number,
          bedW: CONFIG.map.bedWidth,
          bedH: CONFIG.map.bedHeight,
        },
      }),
    ],
  },

  // 第 3 章：经济双资源
  {
    id: 'ch03-economy',
    order: 3,
    title: '经济双资源',
    summary: '掌握梦能与试剂的分工、冷凝床产率翻倍表以及矿机、取款机与层析仪扩产方式。',
    icon: 'dream',
    paragraphs: [
      createParagraph({
        heading: '梦能与试剂双轨运转',
        template: '开局自带 {startingDream} 梦能与 {startingReagent} 试剂。梦能是升级床门、建造常规设施与抽盲盒的主货币；试剂不会自然增长，专门用于高阶床门升级、酸系进化研究与强力设备制造。',
        inject: {
          startingDream: CONFIG.startingDream,
          startingReagent: CONFIG.startingReagent,
        },
      }),
      createParagraph({
        heading: '冷凝床收入翻倍表',
        template: '冷凝床最高 {bedMaxLevel} 级，各级每秒梦能产出严格翻倍：{bedIncomeCurve}。升级梦能费用从升二级的 {bedCostLv2} 递增至满级 {bedCostMax}，自第 {firstReagentLv} 级起额外消耗试剂（从 {firstReagentCost} 升至满级 {maxReagentCost}）。',
        inject: {
          bedMaxLevel: CONFIG.bed.maxLevel,
          bedIncomeCurve: CONFIG.bed.income.slice(1).join(' / '),
          bedCostLv2: bedLv2Cost.dream,
          bedCostMax: CONFIG.bed.upgradeCost[CONFIG.bed.maxLevel],
          firstReagentLv: firstBedReagentLv,
          firstReagentCost: CONFIG.bed.upgradeReagent[firstBedReagentLv],
          maxReagentCost: CONFIG.bed.upgradeReagent[CONFIG.bed.maxLevel],
        },
      }),
      createParagraph({
        heading: '矿机与取款机扩充梦能',
        template: '除冷凝床外，仅需 {mineCostReagent} 试剂即可建造{mineName}（纯试剂建造升级，限 {mineMaxCount} 座，最高 {mineMaxLevel} 级，产率从每秒 {mineRateLv1} 翻倍至 {mineRateMax}）；也可仅需 {atmCostReagent} 试剂建造{atmName}（限 {atmMaxCount} 座），将邻炮伤害按 {atmConvLv1}%–{atmConvMax}% 转为梦能（上限每秒 {atmCapLv1}–{atmCapMax}）。',
        inject: {
          mineCostReagent: dreamMineDef.buildCost.reagent,
          mineName: dreamMineDef.name,
          mineMaxCount: dreamMineDef.maxCount,
          mineMaxLevel: dreamMineDef.maxLevel,
          mineRateLv1: dreamMineLv1.dreamPerSec,
          mineRateMax: dreamMineMax.dreamPerSec,
          atmName: atmDef.name,
          atmCostReagent: atmDef.buildCost.reagent,
          atmMaxCount: atmDef.maxCount,
          atmConvLv1: fmtPctValue(atmLv1.conversion),
          atmConvMax: fmtPctValue(atmMax.conversion),
          atmCapLv1: atmLv1.capPerSec,
          atmCapMax: atmMax.capPerSec,
        },
      }),
      createParagraph({
        heading: '层析仪稳定产出试剂',
        template: '花费 {analyzerCost} 梦能建造{analyzerName}即可产出试剂，最高 {analyzerMaxLevel} 级且全程纯梦能升级（升级试剂消耗恒为 {analyzerUpgradeReagentMax}），各级每秒产率依次为 {analyzerRateCurve}；无线电支援与部分特殊设施亦可补充试剂。',
        inject: {
          analyzerCost: analyzerDef.buildCost.dream,
          analyzerName: analyzerDef.name,
          analyzerMaxLevel: analyzerDef.maxLevel,
          analyzerUpgradeReagentMax: Math.max(...analyzerDef.upgradeReagent),
          analyzerRateCurve: analyzerDef.reagentPerSec.slice(1).join(' / '),
        },
      }),
    ],
  },

  // 第 4 章：门系统
  {
    id: 'ch04-door',
    order: 4,
    title: '门系统',
    summary: '熟悉气密门血量曲线、床门前置门槛、维修费用公式、自动回血与应急喷淋。',
    icon: 'door',
    paragraphs: [
      createParagraph({
        heading: '血量与升级曲线',
        template: '气密门最高 {doorMaxLevel} 级，各级最大血量依次为 {doorHpCurve}。升级梦能费用从升二级的 {doorCostLv2} 逐级翻倍至满级 {doorCostMax}，从第 {doorFirstReagentLv} 级起需要试剂（{doorFirstReagentCost} 递增至满级 {doorMaxReagentCost}）。',
        inject: {
          doorMaxLevel: CONFIG.door.maxLevel,
          doorHpCurve: CONFIG.door.hp.slice(1).join(' / '),
          doorCostLv2: doorLv2Cost.dream,
          doorCostMax: CONFIG.door.upgradeCost[CONFIG.door.maxLevel],
          doorFirstReagentLv: firstDoorReagentLv,
          doorFirstReagentCost: CONFIG.door.upgradeReagent[firstDoorReagentLv],
          doorMaxReagentCost: CONFIG.door.upgradeReagent[CONFIG.door.maxLevel],
        },
      }),
      createParagraph({
        heading: '床与门的前置门槛',
        template: '冷凝床无法脱离房门单边裸升，升至高阶前气密门必须先达到对应门槛：{doorGateSummary}。当升床被门槛提示拦住时，先补齐门级即可放行。',
        inject: {
          doorGateSummary: Object.entries(CONFIG.bed.doorGate)
            .map(([bedLv, doorLv]) => `床${bedLv}级需门${doorLv}级`)
            .join('、'),
        },
      }),
      createParagraph({
        heading: '维修费公式与自动回血',
        template: '按 R 或点击维修可瞬满气密门，费用按「损血比例 × 参考升门造价 × {repairRatioPct}%」结算（最低 {repairMinCost} 梦能）。此外气密门按等级自带强力自动回血：交战受击时每秒自愈 {regenCombatMinPct}%–{regenCombatMaxPct}%，脱战满 {regenIdleDelay} 秒后提速至每秒 {regenIdleMinPct}%–{regenIdleMaxPct}%。',
        inject: {
          repairRatioPct: fmtPctValue(CONFIG.repair.costRatio),
          repairMinCost: CONFIG.repair.minCost,
          regenCombatMinPct: fmtPctValue(CONFIG.door.regenCombatByLevel[1], 1),
          regenCombatMaxPct: fmtPctValue(CONFIG.door.regenCombatByLevel[CONFIG.door.maxLevel], 1),
          regenIdleDelay: CONFIG.door.regenIdleDelay,
          regenIdleMinPct: fmtPctValue(CONFIG.door.regenIdleByLevel[1], 1),
          regenIdleMaxPct: fmtPctValue(CONFIG.door.regenIdleByLevel[CONFIG.door.maxLevel], 1),
        },
      }),
      createParagraph({
        heading: '免费应急喷淋',
        template: '按 Q 或点击喷淋可释放免费应急喷淋，冷却 {showerCooldown} 秒，瞬间恢复气密门 {showerHealPct}% 最大血量并赋予 {showerPurifySec} 秒净化状态，专门应对梦魇连击爆发与持续腐蚀伤害。',
        inject: {
          showerCooldown: CONFIG.shower.cooldown,
          showerHealPct: fmtPctValue(CONFIG.shower.healPct),
          showerPurifySec: CONFIG.shower.purifySeconds,
        },
      }),
    ],
  },

  // 第 5 章：炮台系统（覆盖源码全部 4 条六阶段主炮 + 2 座特化炮台）
  {
    id: 'ch05-towers',
    order: 5,
    title: '炮台系统',
    summary: '纵览酸系、氧化、络合与强碱四大六阶段主炮进化线、两座特化炮台、三阶研究规则与伤害属性克制倍率。',
    icon: 'acid',
    paragraphs: [
      createParagraph({
        heading: '四大主炮体系与特化炮台',
        template: '炮台共分 {seriesCount} 条主炮进化线（{seriesNames}）与 {specialCount} 座特化炮台（{specialNames}）。每条主炮线均含 {maxStage} 阶段，每座塔可升至 {maxTier} 级（伤害倍率 {tierMults}，每级射程 +{rangePerTier} 格、间隔缩短 {intervalPct}%）；满级后按下一阶段造价的 {unlockDiscountPct}% 梦能加对应试剂即可研究进阶，并全局解锁该系列对应阶段直接起建。',
        inject: {
          seriesCount: TOWER_SERIES.length,
          seriesNames: TOWER_SERIES.map((s) => s.name).join(' / '),
          specialCount: SPECIAL_TOWERS.length,
          specialNames: SPECIAL_TOWERS.map((t) => t.name).join(' / '),
          maxStage: CONFIG.acid.maxStage,
          maxTier: CONFIG.acid.maxTier,
          tierMults: CONFIG.acid.tierMult.slice(1).map((m) => `${m}×`).join(' / '),
          rangePerTier: CONFIG.acid.rangePerTier,
          intervalPct: fmtPctValue(CONFIG.acid.intervalPerTier, 1),
          unlockDiscountPct: fmtPctValue(CONFIG.acid.unlockDiscount),
        },
      }),
      ...TOWER_SERIES.flatMap((series) => [
        createParagraph({
          heading: `${series.name}总览`,
          refType: 'tower_series',
          refId: series.type,
          template: '{seriesName}（{seriesLabel} · 共 {stageCount} 阶段）：定位为{positioning}，进化路线为 {stageFlow}。{desc}',
          inject: {
            seriesName: series.name,
            seriesLabel: series.label,
            stageCount: series.stages.length,
            positioning: series.positioning,
            stageFlow: series.stages.map((s) => s.short).join(' → '),
            desc: series.desc,
          },
        }),
        ...series.stages.map((stage) => createParagraph({
          heading: `${series.short} · ${stage.name}`,
          refType: 'series_stage',
          refId: `${series.type}:${stage.id}`,
          template: '{stageName}（{seriesName}第 {stageNum} 阶段 · {damageTypeName}伤）：造价 {costDream} 梦能与 {costReagent} 试剂，基础伤害 {baseDamage}、攻击间隔 {baseInterval} 秒、射程 {baseRange} 格，核心特性为{mechanic}。{desc}',
          inject: {
            stageName: stage.name,
            seriesName: series.name,
            stageNum: stage.stage,
            damageTypeName: damageTypeName(stage.damageType),
            costDream: stage.buildCost.dream,
            costReagent: stage.buildCost.reagent,
            baseDamage: stage.baseDamage,
            baseInterval: stage.baseInterval,
            baseRange: stage.baseRange,
            mechanic: stage.mechanic,
            desc: stage.desc,
          },
        })),
      ]),
      ...SPECIAL_TOWERS.map((tower) => createParagraph({
        heading: tower.name,
        refType: 'special_tower',
        refId: tower.type,
        template: '{towerName}（特化炮台 · {damageTypeName}伤 · 最高 {maxLevel} 级）：造价 {costDream} 梦能与 {costReagent} 试剂，基础伤害 {baseDamage}、攻击间隔 {baseInterval} 秒、射程 {baseRange} 格，特性为{mechanic}。{desc}',
        inject: {
          towerName: tower.name,
          damageTypeName: damageTypeName(tower.damageType),
          maxLevel: tower.maxLevel,
          costDream: tower.buildCost.dream,
          costReagent: tower.buildCost.reagent,
          baseDamage: tower.baseDamage,
          baseInterval: tower.baseInterval,
          baseRange: tower.baseRange,
          mechanic: tower.mechanic,
          desc: tower.desc,
        },
      })),
      createParagraph({
        heading: '伤害属性与梦魇弱点抗性',
        template: '全局共有 {damageTypeCount} 种伤害类型（{damageTypeNames}）。命中梦魇弱点属性时伤害乘以 {weaknessMult} 倍，命中抗性属性时仅结算 {resistMult} 倍，中后期务必对照今晚梦魇弱点搭配主副炮台。',
        inject: {
          damageTypeCount: Object.keys(DAMAGE_TYPES).length,
          damageTypeNames: Object.values(DAMAGE_TYPES).map((t) => t.name).join(' / '),
          weaknessMult: WEAKNESS_MULT,
          resistMult: RESIST_MULT,
        },
      }),
    ],
  },

  // 第 6 章：设备系统（逐个覆盖 src/content/towers.js 中全部 12 种 DEVICES）
  {
    id: 'ch06-devices',
    order: 6,
    title: '设备系统',
    summary: '逐项拆解源码全部十二种常规功能设备的定位、造价、上限与满级成长表现。',
    icon: 'flask',
    paragraphs: [
      createParagraph({
        heading: '功能设备总览',
        template: '常规功能设备共 {deviceCount} 种，涵盖资源产出、减速反隐、反应增幅、门体修护、反伤控场与射程拓展。除层析仪为纯梦能建造升级外，其余矿机与增幅、辅助、护门设备一律纯试剂建造与升级；落位时请兼顾相邻反应链。',
        inject: {
          deviceCount: DEVICES.length,
        },
      }),
      ...DEVICES.map((def) => {
        const lv1 = getDeviceStats(def.type, 1);
        const max = getDeviceStats(def.type, def.maxLevel);
        return createParagraph({
          heading: def.name,
          refType: 'device',
          refId: def.type,
          template: '{name}（最高 {maxLevel} 级 · {limitText}）：造价 {costText}。一级效果为{lv1Metric}，满级可达{maxMetric}。{desc}',
          inject: {
            name: def.name,
            maxLevel: def.maxLevel,
            limitText: def.maxCount ? `单房限 ${def.maxCount} 座` : '不限数量',
            costText: formatCost(def.buildCost),
            lv1Metric: formatDeviceMetric(def.type, lv1),
            maxMetric: formatDeviceMetric(def.type, max),
            desc: def.desc,
          },
        });
      }),
    ],
  },

  // 第 7 章：反应链（逐个覆盖 src/content/reactions.js 中全部 10 条 REACTIONS）
  {
    id: 'ch07-reactions',
    order: 7,
    title: '反应链',
    summary: '掌握全部十条邻接反应链的组成条件、数值收益以及最少格子的高效摆阵原则。',
    icon: 'reaction',
    paragraphs: [
      createParagraph({
        heading: '正交邻接自动成链',
        template: '全游戏共有 {reactionCount} 条反应链。只要满足配对条件的装置位于上下左右正交相邻格（斜角不计），就会自动激活生效且无需手动点击；合理把辅助设备夹在多座主炮中央可一格多吃。',
        inject: {
          reactionCount: REACTIONS.length,
        },
      }),
      ...REACTIONS.map((reaction) => createParagraph({
        heading: reaction.name,
        refType: 'reaction',
        refId: reaction.id,
        template: '{name}（组合：{requiresText}）：生效后提供{effectSummary}。{desc}',
        inject: {
          name: reaction.name,
          requiresText: reaction.requires.map(buildingTypeName).join(' + '),
          effectSummary: formatReactionEffectSummary(reaction),
          desc: reaction.desc,
        },
      })),
      createParagraph({
        heading: '实战布局原则',
        template: '门后紧贴气密门优先落位{neutralizerName}触发{neutralBarName}，前排围绕{acidName}与{oxidName}共用{catalystName}同时点亮{catOxName}与{detOxName}，{chelateName}贴近{acceleratorName}激活{resonanceName}，后排让{teslaName}紧挨{mineName}激活{piezoName}兼顾火力与经济。',
        inject: {
          neutralizerName: neutralizerDef.name,
          neutralBarName: REACTION_LOOKUP.neutralization_barrier.name,
          acidName: ACID_DEF.name,
          oxidName: OXID_DEF.name,
          catalystName: catalystDef.name,
          catOxName: REACTION_LOOKUP.catalytic_oxidation.name,
          detOxName: REACTION_LOOKUP.detonation_oxidation.name,
          chelateName: CHELATE_DEF.name,
          acceleratorName: getDeviceDef('accelerator').name,
          resonanceName: REACTION_LOOKUP.aromatic_resonance.name,
          teslaName: getBuildDef('tesla_coil').name,
          mineName: dreamMineDef.name,
          piezoName: REACTION_LOOKUP.piezo_mining.name,
        },
      }),
    ],
  },

  // 第 8 章：盲盒与拆除
  {
    id: 'ch08-blindbox',
    order: 8,
    title: '盲盒与拆除',
    summary: '理解盲盒随床动态定价、十二种不可购特殊设施稀有度分级与拆除返还止损策略。',
    icon: 'blind_box',
    paragraphs: [
      createParagraph({
        heading: '盲盒定价与冷却规则',
        template: '{blindBoxName}一级床起步价为 {baseCost} 梦能，并随床级逐级翻倍（二级床 {costLv2}、三级床 {costLv3} 梦能），每次冷却 {cooldown} 秒、落格后 {openDelay} 秒揭晓。若拥有{vendingName}，购买可享 {vendingDiscountPct}% 折价且每 {vendingInterval} 秒自动存储免费迷你盲盒（最多存 {vendingMaxCharges} 次）。',
        inject: {
          blindBoxName: BLIND_BOX_DEF.name,
          baseCost: CONFIG.blindBox.baseCost,
          costLv2: getBlindBoxCost(2, false).dream,
          costLv3: getBlindBoxCost(3, false).dream,
          cooldown: CONFIG.blindBox.cooldown,
          openDelay: CONFIG.blindBox.openDelay,
          vendingName: vendingDef.name,
          vendingDiscountPct: fmtPctValue(CONFIG.blindBox.vendingDiscount),
          vendingInterval: CONFIG.blindBox.vendingInterval,
          vendingMaxCharges: CONFIG.blindBox.vendingMaxCharges,
        },
      }),
      createParagraph({
        heading: '全池随机与特殊设施分级',
        template: '盲盒除开出常规炮台、设备与即时补给外，还能开出不可直接购买的 {specialFacCount} 种特殊设施：SSR 共 {ssrCount} 种（{ssrNames}）、SR 共 {srCount} 种（{srNames}）、R 双刃剑共 {rCount} 种（{rNames}）、N 级整活废品共 {nCount} 种（{nNames}）。',
        inject: {
          specialFacCount: SPECIAL_FACILITIES.length,
          ssrCount: ssrFacilities.length,
          ssrNames: ssrFacilities.map((f) => f.name).join('、'),
          srCount: srFacilities.length,
          srNames: srFacilities.map((f) => f.name).join('、'),
          rCount: rFacilities.length,
          rNames: rFacilities.map((f) => f.name).join('、'),
          nCount: nFacilities.length,
          nNames: nFacilities.map((f) => f.name).join('、'),
        },
      }),
      createParagraph({
        heading: '设施拆除与返还计算',
        template: '常规已建装置拆除均按累计投入梦能与试剂的 {sellRefundPct}% 返还；特殊设施按各自拆解基础估值加上已投入升级费的 {sellRefundPct}% 结算，且盲盒开出的特殊设施设有防套利上限。',
        inject: {
          sellRefundPct: fmtPctValue(CONFIG.sellRefund),
        },
      }),
      createParagraph({
        heading: '止损与搏上限时机',
        template: '开到{nNames}这类带减速或漏财副作用的 N 级废品应第一时间拆除腾格；抽到{rNames}这类高风险双刃剑时，一旦门线承压也应果断拆掉止损。搏上限建议放在门线稳固、床级尚低且单次开盒便宜的前中期。',
        inject: {
          nNames: nFacilities.map((f) => f.name).join('、'),
          rNames: rFacilities.map((f) => f.name).join('、'),
        },
      }),
    ],
  },

  // 第 9 章：梦魇机制
  {
    id: 'ch09-nightmares',
    order: 9,
    title: '梦魇机制',
    summary: '洞悉梦魇压力升级、技能苏醒节点、无限回巢回血、狂怒叠加与六种化学形态弱点。',
    icon: 'skull',
    paragraphs: [
      createParagraph({
        heading: '压力经验与等级成长',
        template: '梦魇最高升至 {maxLevel} 级，基础生命 {baseHp}、基础伤害 {baseDamage}、攻击间隔 {baseInterval} 秒，满级时生命达 {hpScaleMax}×、伤害达 {dmgScaleMax}×。压力经验来自时间（每秒 {xpPerSec}）、磨门（每整门 {xpPerDoor}，持续灼烧与毒雾等状态伤害不额外计入）、淘汰舍友（每次 {xpPerElim}）与召唤物（每个 {xpPerMinion}），并在 {skillLevels} 级依次苏醒技能。',
        inject: {
          maxLevel: CONFIG.nightmare.maxLevel,
          baseHp: CONFIG.nightmare.baseHp,
          baseDamage: CONFIG.nightmare.baseDamage,
          baseInterval: CONFIG.nightmare.baseInterval,
          hpScaleMax: CONFIG.nightmare.hpScale[CONFIG.nightmare.maxLevel],
          dmgScaleMax: CONFIG.nightmare.dmgScale[CONFIG.nightmare.maxLevel],
          xpPerSec: CONFIG.nightmare.xpPerSecond,
          xpPerDoor: CONFIG.nightmare.xpPerFullDoor,
          xpPerElim: CONFIG.nightmare.xpPerElimination,
          xpPerMinion: CONFIG.nightmare.xpPerMinion,
          skillLevels: CONFIG.pressure.skillsAt.join(' / '),
        },
      }),
      createParagraph({
        heading: '低血回巢与灼烧减疗克制',
        template: '梦魇血量低于 {retreatHpPct}%（后期 {retreatLateHpPct}%）会退回东西南北四个方向回血点治疗，回血次数无上限，单次回血目标 {retreatHealTargetPct}%、持续 {retreatDuration} 秒（每秒回 {healPerSecPct}%，冷却 {retreatCooldown} 秒）。用{sulfuricName}等灼烧手段可将一切回血效率降低 {burnHealReductionPct}%，是收割梦魇的核心克制。',
        inject: {
          retreatHpPct: fmtPctValue(CONFIG.nightmare.retreatHpPct),
          retreatLateHpPct: fmtPctValue(CONFIG.nightmare.retreatLateHpPct),
          retreatHealTargetPct: fmtPctValue(CONFIG.nightmare.retreatHealTargetPct),
          retreatDuration: CONFIG.nightmare.retreatDuration,
          healPerSecPct: fmtPctValue(CONFIG.nightmare.healPerSecondPct, 1),
          retreatCooldown: CONFIG.nightmare.retreatCooldown,
          sulfuricName: sulfuricStage.name,
          burnHealReductionPct: fmtPctValue(CONFIG.nightmare.burnHealReduction),
        },
      }),
      createParagraph({
        heading: '狂怒叠加与目标切换',
        template: '压力经验每额外积累 {frenzyXpStep} 点，梦魇便叠加一层狂怒，每层额外提升 {frenzyDmgPct}% 伤害与 {frenzySpeedPct}% 攻速；强攻一扇门未果时，梦魇会在 {switchMin}–{switchMax} 秒的随机进攻窗口后重新评估并可能切换目标房间。',
        inject: {
          frenzyXpStep: CONFIG.nightmare.frenzyXpStep,
          frenzyDmgPct: fmtPctValue(CONFIG.nightmare.frenzyDamagePerStack),
          frenzySpeedPct: fmtPctValue(CONFIG.nightmare.frenzySpeedPerStack),
          switchMin: CONFIG.nightmare.targetSwitchIntervalMin,
          switchMax: CONFIG.nightmare.targetSwitchIntervalMax,
        },
      }),
      ...NIGHTMARES.map((nm) => createParagraph({
        heading: nm.name,
        refType: 'nightmare',
        refId: nm.id,
        template: '{name}（{title} · {mechanic}）：生命倍率 {hpMult}×、伤害倍率 {dmgMult}×，弱点为{weaknesses}、抗性为{resistances}，技能依次为{skills}（终焉形态：{finalForm}）。',
        inject: {
          name: nm.name,
          title: nm.title,
          mechanic: nm.mechanic,
          hpMult: nm.hpMult,
          dmgMult: nm.dmgMult,
          weaknesses: nm.weaknesses.map(damageTypeName).join(' / '),
          resistances: nm.resistances.map(damageTypeName).join(' / '),
          skills: nm.skillNames.join(' → '),
          finalForm: nm.finalForm,
        },
      })),
    ],
  },

  // 第 10 章：舍友系统
  {
    id: 'ch10-roommates',
    order: 10,
    title: '舍友系统',
    summary: '认识七名 AI 舍友的五大流派、纯随机进房机制、仇恨分担、对讲机求援回报与遗物回收。',
    icon: 'users',
    paragraphs: [
      createParagraph({
        heading: '同场舍友与仇恨分担',
        template: '每局从 {rosterCount} 名舍友名单中派出 {roommateCount} 名 AI 舍友纯随机挑选宿舍发育。梦魇挑门时会按 {aggroWeight} 的舍友仇恨权重分担火力，且开局前 {firstElimMinTime} 秒存在早期淘汰保护（连续淘汰冷却至少 {elimCooldown} 秒），为你争取宝贵发育窗口。',
        inject: {
          rosterCount: ROOMMATE_NAMES.length,
          roommateCount: CONFIG.roommates.count,
          aggroWeight: CONFIG.nightmare.roommateAggroWeight,
          firstElimMinTime: CONFIG.roommates.firstEliminationMinTime,
          elimCooldown: CONFIG.roommates.eliminationCooldown,
        },
      }),
      ...Object.values(ROOMMATE_TRAITS).map((trait) => createParagraph({
        heading: trait.name,
        refType: 'roommate_trait',
        refId: trait.id,
        template: '{traitName}（{traitTitle}）：{desc} 对讲机求援「{reqTitle}」需支援{reqCost}，完成后回报为{rewardLabel}。',
        inject: {
          traitName: trait.name,
          traitTitle: trait.title,
          desc: trait.desc,
          reqTitle: trait.request.title,
          reqCost: formatCost(trait.request.cost),
          rewardLabel: trait.request.rewardLabel,
        },
      })),
      createParagraph({
        heading: '舍友淘汰与遗物回收',
        template: '若有舍友房门沦陷，其宿舍会留下可点击回收的舍友遗物，随机提供 {relicCount} 类补给之一：{relicSummary}，及时回收可迅速缓解资源缺口。',
        inject: {
          relicCount: RELIC_REWARDS.length,
          relicSummary: relicSummaryText,
        },
      }),
    ],
  },

  // 第 11 章：难度差异
  {
    id: 'ch11-difficulty',
    order: 11,
    title: '难度差异',
    summary: '对比简单、普通、噩梦与深渊四档倍率、双魇增援时机以及每日守夜修饰词。',
    icon: 'pressure',
    paragraphs: [
      createParagraph({
        heading: '四档难度体系',
        template: '常规模式提供 {difficultyCount} 档难度，决定梦魇的生命与伤害倍率、我方经济效率以及是否刷新第二只梦魇。全部难度均无天亮倒计时，必须清退所有梦魇方能获胜。',
        inject: {
          difficultyCount: difficultyList.length,
        },
      }),
      ...difficultyList.map((def) => createParagraph({
        heading: def.name,
        refType: 'difficulty',
        refId: def.id,
        template: '{name}（{sub}）：梦魇生命 {hpMult}×、梦魇伤害 {dmgMult}×、压力经验 {xpMult}×、经济效率 {economyMult}×，{secondaryInfo}。{desc}',
        inject: {
          name: def.name,
          sub: def.sub,
          hpMult: def.hpMult,
          dmgMult: def.dmgMult,
          xpMult: def.xpMult ?? 1,
          economyMult: def.economyMult,
          secondaryInfo: def.secondary
            ? `双魇围楼，第 ${formatDurationSpan(def.secondaryAt)}（${def.secondaryAt} 秒）刷出第二只梦魇`
            : '单只梦魇',
          desc: def.desc,
        },
      })),
      createParagraph({
        heading: '每日守夜词条规则',
        template: '每日守夜固定采用{normalName}难度与当日固定种子，并从 {dailyModCount} 种词条（{dailyModNames}）中随机启用 {dailyPickCount} 条，战绩与常规模式独立保存。',
        inject: {
          normalName: DIFFICULTIES.normal.name,
          dailyModCount: DAILY_MODIFIERS.length,
          dailyModNames: DAILY_MODIFIERS.map((m) => m.name).join('、'),
          dailyPickCount: dailyPlanSample.modifierIds.length,
        },
      }),
    ],
  },

  // 第 12 章：实战流程
  {
    id: 'ch12-playbook',
    order: 12,
    title: '实战流程',
    summary: '串起开局抢房顺序、经济与防御平衡、维修拆换节奏与次魇前的成型检查清单。',
    icon: 'notebook',
    paragraphs: [
      createParagraph({
        heading: '开局顺位与起手节奏',
        template: '熄灯后 {boardingDuration} 秒内迅速抢房上床并检查起始设施，遇 N 级废品立刻拆除。利用初始 {startingDream} 梦能先攒至 {bedLv2Dream} 升二级床（产率达每秒 {bedIncomeLv2}），随即花 {analyzerCost} 梦能造{analyzerName}启动试剂，并补一座{silicaName}（{silicaCost} 梦能）应付探门。',
        inject: {
          boardingDuration: CONFIG.boarding.duration,
          startingDream: CONFIG.startingDream,
          bedLv2Dream: bedLv2Cost.dream,
          bedIncomeLv2: CONFIG.bed.income[2],
          analyzerCost: analyzerDef.buildCost.dream,
          analyzerName: analyzerDef.name,
          silicaName: silicaStage.name,
          silicaCost: silicaStage.buildCost.dream,
        },
      }),
      createParagraph({
        heading: '经济与防御的平衡点',
        template: '紧盯床门门槛同步攀升——例如升第 {gateBedLv} 级床前须先达 {gateDoorLv} 级门并备齐 {gateBedReagent} 试剂。只要房门安全、反隐到位，就利用空余格子补建{mineName}（上限 {mineMaxCount} 座）滚大雪球，切忌门血危急时盲目贪经济。',
        inject: {
          gateBedLv: firstBedReagentLv,
          gateDoorLv: CONFIG.bed.doorGate[firstBedReagentLv],
          gateBedReagent: CONFIG.bed.upgradeReagent[firstBedReagentLv],
          mineName: dreamMineDef.name,
          mineMaxCount: dreamMineDef.maxCount,
        },
      }),
      createParagraph({
        heading: '维修、喷淋与拆换时机',
        template: '轻伤尽量等脱战 {regenIdleDelay} 秒靠自然回血省钱；血线骤降时再按 R 付 {repairRatioPct}% 比例维修费或按 Q 用 {showerCooldown} 秒冷却的喷淋（回 {showerHealPct}% 门血并净化 {showerPurifySec} 秒）。中后期格子紧张时果断拆掉过渡设施（返还 {sellRefundPct}% 资源），腾位升级{catalystName}与{neutralizerName}反应阵。',
        inject: {
          regenIdleDelay: CONFIG.door.regenIdleDelay,
          repairRatioPct: fmtPctValue(CONFIG.repair.costRatio),
          showerCooldown: CONFIG.shower.cooldown,
          showerHealPct: fmtPctValue(CONFIG.shower.healPct),
          showerPurifySec: CONFIG.shower.purifySeconds,
          sellRefundPct: fmtPctValue(CONFIG.sellRefund),
          catalystName: catalystDef.name,
          neutralizerName: neutralizerDef.name,
        },
      }),
      createParagraph({
        heading: '次魇前的成型检查清单',
        template: '打噩梦（第 {nmSecondarySpan} 刷次魇）或深渊（第 {abyssSecondarySpan} 刷次魇）前务必核对三件事：是否备好{sulfuricName}等灼烧减疗（削减 {burnHealReductionPct}% 回血）；是否针对潜影与毒雾补足{ventName}或{hypoName}；以及前排反应链是否成型并留出修门与喷淋余量。',
        inject: {
          nmSecondarySpan: formatDurationSpan(DIFFICULTIES.nightmare.secondaryAt),
          abyssSecondarySpan: formatDurationSpan(DIFFICULTIES.abyss.secondaryAt),
          sulfuricName: sulfuricStage.name,
          burnHealReductionPct: fmtPctValue(CONFIG.nightmare.burnHealReduction),
          ventName: ventDef.name,
          hypoName: hypoStage.name,
        },
      }),
    ],
  },
]);
