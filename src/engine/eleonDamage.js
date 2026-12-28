import { typeEffectiveness } from "../data/typeChart.js";

export function calculateEleonDamage({
  level, power, attack, defense, moveType, attackerTypes = [], defenderTypes = [],
  roll = 1, criticalMultiplier = 1, otherMultiplier = 1
}) {
  const values = [level,power,attack,defense,roll,criticalMultiplier,otherMultiplier].map(Number);
  if (!values.every(Number.isFinite) || level < 1 || power < 0 || attack < 0 || defense <= 0 || roll < 0.85 || roll > 1 || criticalMultiplier < 0 || otherMultiplier < 0) {
    throw new TypeError("Invalid Eleons damage inputs.");
  }
  if (power === 0) return { damage: 0, percent: 0, effectiveness: typeEffectiveness(moveType, defenderTypes), stab: attackerTypes.includes(moveType) ? 1.5 : 1 };
  const stab = attackerTypes.includes(moveType) ? 1.5 : 1;
  const effectiveness = typeEffectiveness(moveType, defenderTypes);
  const base = (((2 * level / 5 + 2) * power * attack / defense / 50) + 2);
  const damage = Math.floor(base * stab * effectiveness * criticalMultiplier * otherMultiplier * roll);
  return { damage, percent: damage, effectiveness, stab };
}

export function damagePercentOfMaxHp(damage, maxHp) {
  if (!Number.isFinite(Number(maxHp)) || Number(maxHp) <= 0) return 0;
  return Math.max(0, Number(damage) || 0) / Number(maxHp) * 100;
}

export function calculateEleonDamageRange(input) {
  const rolls = Array.from({ length: 16 }, (_, index) => 0.85 + index * 0.01)
    .map(roll => calculateEleonDamage({ ...input, roll }).damage);
  return { min: Math.min(...rolls), max: Math.max(...rolls) };
}

export function resolveSimpleTurn({ attacker, defender, move, level = 50, roll = 1 }) {
  if (!attacker || !defender || !move) throw new TypeError("Attacker, defender, and move are required.");
  if (move.category === "status" || move.power == null) return { ok: false, reason: "Status moves require their individual effect implementation." };
  const attack = move.category === "special" ? attacker.baseStats.magicAttack : attacker.baseStats.attack;
  const defense = move.category === "special" ? defender.baseStats.magicDefense : defender.baseStats.defense;
  const result = calculateEleonDamage({
    level, power: move.power, attack, defense, moveType: move.type,
    attackerTypes: attacker.types, defenderTypes: defender.types, roll
  });
  return { ok: true, ...result, targetHpPercent: damagePercentOfMaxHp(result.damage, defender.baseStats.hp) };
}
