import { AdaptiveType, BoundedMap, Cloner, Damage, DamageType, NumberMap, StatType, cloneValue, type ReadonlyNumberMap } from './core.svelte';
import { BuildConfig } from './build-config.svelte';
import type { Effect } from './catalog.svelte';

export class GameOrigin {
    readonly playerBuild: BuildConfig;

    constructor(
        readonly playerChampBaseStats: ReadonlyNumberMap<StatType> = new NumberMap<StatType>(),
        readonly targetChampBaseStats: ReadonlyNumberMap<StatType> = new NumberMap<StatType>(),
        playerBuild?: BuildConfig,
    ) {
        this.playerBuild = playerBuild ?? new BuildConfig();
    }
}

const gameConfigTransitionTarget = Symbol("GameConfig transition target");

type GameConfigPrefixSnapshot = {
    playerStatMods: ReadonlyNumberMap<StatType>;
    targetStatMods: ReadonlyNumberMap<StatType>;
    damageAggregate: number;
    playerStatsPostEval: NumberMap<StatType>;
    targetStatsPostEval: NumberMap<StatType>;
    targetDefenseCoefficients: Damage;
    playerAdaptiveType: AdaptiveType;
    targetAdaptiveType: AdaptiveType;
};

export class GameConfig extends Cloner<GameConfig> {
    private static readonly prefixCache = new BoundedMap<string, GameConfigPrefixSnapshot>(1024);
    private static readonly processCache = new BoundedMap<string, {
        initialGameConfig: GameConfig;
        endGameConfig: GameConfig;
    }>(2048);
    private static readonly processEffectIds = new WeakMap<Effect, number>();
    private static nextProcessEffectId = 0;

    readonly origin = new GameOrigin();
    readonly playerStatMods: ReadonlyNumberMap<StatType> = new NumberMap<StatType>();
    readonly targetStatMods: ReadonlyNumberMap<StatType> = new NumberMap<StatType>();
    readonly damageAggregate: number = 0;

    #playerAdaptiveType = AdaptiveType.Physical;
    #targetAdaptiveType = AdaptiveType.Physical;
    #playerStatsPostEval = new NumberMap<StatType>();
    #targetStatsPostEval = new NumberMap<StatType>();
    #targetDefenseCoefficients = new Damage(0, 0, 0);

    get playerAdaptiveType(): AdaptiveType { return this.#playerAdaptiveType; }
    get targetAdaptiveType(): AdaptiveType { return this.#targetAdaptiveType; }
    get playerStatsPostEval(): ReadonlyNumberMap<StatType> { return this.#playerStatsPostEval; }
    get targetStatsPostEval(): ReadonlyNumberMap<StatType> { return this.#targetStatsPostEval; }
    get targetDefenseCoefficients(): ReadonlyNumberMap<DamageType> { return this.#targetDefenseCoefficients; }

    constructor(
        blueprint: GameConfig|null = null,
        newValues: Partial<GameConfig> = {},
        transitionTarget?: typeof gameConfigTransitionTarget
    ) {
        super();
        if (transitionTarget !== gameConfigTransitionTarget) {
            this.initializeFrom(blueprint instanceof GameConfig ? blueprint : null, newValues);
        }
    }

    protected override createClonePrototype(): GameConfig {
        return new GameConfig(null, {}, gameConfigTransitionTarget);
    }

    /** Effect transitions share unchanged inputs and derived maps; treat them as immutable. */
    static transition(previous: GameConfig, updates: Partial<GameConfig>): GameConfig {
        const next = new GameConfig(null, {}, gameConfigTransitionTarget);
        Object.assign(next, {
            // Origins are immutable snapshots of the champion/build inputs in effect
            // processing. Sharing them avoids cloning a BuildConfig for every effect.
            origin: updates.origin === undefined ? previous.origin : updates.origin,
            playerStatMods: updates.playerStatMods === undefined
                ? previous.playerStatMods
                : cloneValue(updates.playerStatMods),
            targetStatMods: updates.targetStatMods === undefined
                ? previous.targetStatMods
                : cloneValue(updates.targetStatMods),
            damageAggregate: updates.damageAggregate === undefined
                ? previous.damageAggregate
                : cloneValue(updates.damageAggregate)
        });
        next.#playerStatsPostEval = previous.#playerStatsPostEval;
        next.#targetStatsPostEval = previous.#targetStatsPostEval;
        next.#targetDefenseCoefficients = previous.#targetDefenseCoefficients;

        const playerStatsChanged = updates.origin !== undefined || updates.playerStatMods !== undefined;
        const targetStatsChanged = updates.origin !== undefined || updates.targetStatMods !== undefined;

        if (playerStatsChanged || targetStatsChanged) {
            next.updateDerivedValues(playerStatsChanged, targetStatsChanged);
        }
        return next;
    }

    transition(updates: Partial<GameConfig>): GameConfig {
        return GameConfig.transition(this, updates);
    }

    calculateEffectiveDamage(rawDamage: Damage): Damage {
        const amplifiedDamage = Damage.multiply(
            rawDamage,
            new Damage(
                1 + this.playerStatsPostEval.get(StatType.DamageTrueAmpRatio),
                1 + this.playerStatsPostEval.get(StatType.DamagePhysicalAmpRatio),
                1 + this.playerStatsPostEval.get(StatType.DamageMagicAmpRatio)
            )
        );

        return this.applyTargetDefense(amplifiedDamage);
    }

    applyTargetDefense(rawDamage: Damage): Damage {
        return Damage.multiply(rawDamage, this.targetDefenseCoefficients);
    }

    protected override afterClone(): void {
        this.updateDerivedValues(true, true);
    }

    private updateDerivedValues(playerStatsChanged: boolean, targetStatsChanged: boolean): void {
        if (playerStatsChanged) {
            [this.#playerStatsPostEval, this.#playerAdaptiveType] = 
            this.evaluateFinalStatsAndAdaptiveType(
                this.playerAdaptiveType,
                this.origin.playerChampBaseStats,
                this.playerStatMods,
                this.origin.playerBuild.buildStats
            );
        }

        if (targetStatsChanged) {
            [this.#targetStatsPostEval, this.#targetAdaptiveType] = 
            this.evaluateFinalStatsAndAdaptiveType(
                this.targetAdaptiveType,
                this.origin.targetChampBaseStats,
                this.targetStatMods
            );
        }

        if (playerStatsChanged || targetStatsChanged) {
            this.#targetDefenseCoefficients = new Damage(
                1,
                Damage.calculateDefenseCoefficient(
                    this.#targetStatsPostEval.get(StatType.Armor),
                    this.#targetStatsPostEval.get(StatType.ArmorReductionDebuffFlat),
                    this.#targetStatsPostEval.get(StatType.ArmorReductionDebuffRatio),
                    this.#playerStatsPostEval.get(StatType.ArmorPenetrationRatio),
                    this.#playerStatsPostEval.get(StatType.ArmorPenetrationFlat)
                ),
                Damage.calculateDefenseCoefficient(
                    this.#targetStatsPostEval.get(StatType.MagicResistance),
                    this.#targetStatsPostEval.get(StatType.MagicResistReductionDebuffFlat),
                    this.#targetStatsPostEval.get(StatType.MagicResistReductionDebuffRatio),
                    this.#playerStatsPostEval.get(StatType.MagicPenetrationRatio),
                    this.#playerStatsPostEval.get(StatType.MagicPenetrationFlat)
                )
            );
        }
    }

    private evaluateFinalStatsAndAdaptiveType(
        champAdaptiveType: AdaptiveType,
        champBaseStats: ReadonlyNumberMap<StatType>,
        statMods: ReadonlyNumberMap<StatType>,
        buildStats: ReadonlyNumberMap<StatType>|undefined = undefined
    ): [NumberMap<StatType>, AdaptiveType] {
        let stats = buildStats === undefined
            ? NumberMap.sumPerKey(champBaseStats, statMods)
            : NumberMap.sumPerKey(champBaseStats, statMods, buildStats);

        const apAmpRatio: number = stats.get(StatType.AbilityPowerAmpRatio);
        let ap: number = stats.get(StatType.AbilityPower) * (1 + apAmpRatio);

        const adBase: number = stats.get(StatType.AttackDamageBase);
        const adBonusAmpRatio: number = stats.get(StatType.AttackDamageBonusFlatAmpRatio);
        let adBonus: number = stats.get(StatType.AttackDamageBonusFlat) * (1 + adBonusAmpRatio);

        const adaptiveForce: number = stats.get(StatType.AdaptiveForce);
        const adaptiveType = adBonus === ap ? champAdaptiveType : (adBonus > ap ? AdaptiveType.Physical : AdaptiveType.Magic);

        if (adaptiveType === AdaptiveType.Magic) {
            ap += adaptiveForce * (1 + apAmpRatio);
        }
        else {
            adBonus += adaptiveForce * 0.6 * (1 + adBonusAmpRatio);
        }

        const speedBase: number = champBaseStats.get(StatType.MoveSpeedBase);
        const speedFlatBonus: number = stats.get(StatType.MoveSpeedBonusFlat);
        const speedAmpRatio: number = stats.get(StatType.MoveSpeedAmpRatio);
        let speedSubtotal: number = (speedBase + speedFlatBonus) * (1 + speedAmpRatio);
        let speedComponentUncapped: number = Math.min(415, speedSubtotal);
        let speedComponentCappedWeakly: number = 0.8 * (Math.max(0, Math.min(490, speedSubtotal) - 415));
        let speedComponentCappedStrongly: number = 0.5 * Math.max(0, speedSubtotal - 490);
        let speedTotal: number = speedComponentUncapped + speedComponentCappedWeakly + speedComponentCappedStrongly;

        stats.set(StatType.AbilityPower, ap);
        stats.set(StatType.AttackDamageBonusFlat, adBonus);
        stats.set(StatType.AttackDamageTotal, adBase + adBonus);
        stats.set(StatType.MoveSpeedTotal, speedTotal);

        return [stats, adaptiveType];
    }

    private static createInitial(origin: GameOrigin): GameConfig {
        const initial = new GameConfig(null, {}, gameConfigTransitionTarget);
        Object.assign(initial, {
            origin,
            playerStatMods: new NumberMap<StatType>(),
            targetStatMods: new NumberMap<StatType>(),
            damageAggregate: 0
        });
        initial.updateDerivedValues(true, true);
        return initial;
    }

    private static capturePrefix(gameConfig: GameConfig): GameConfigPrefixSnapshot {
        return {
            playerStatMods: gameConfig.playerStatMods,
            targetStatMods: gameConfig.targetStatMods,
            damageAggregate: gameConfig.damageAggregate,
            playerStatsPostEval: gameConfig.#playerStatsPostEval,
            targetStatsPostEval: gameConfig.#targetStatsPostEval,
            targetDefenseCoefficients: gameConfig.#targetDefenseCoefficients,
            playerAdaptiveType: gameConfig.#playerAdaptiveType,
            targetAdaptiveType: gameConfig.#targetAdaptiveType
        };
    }

    private static restorePrefix(
        origin: GameOrigin,
        snapshot: GameConfigPrefixSnapshot
    ): GameConfig {
        const restored = new GameConfig(null, {}, gameConfigTransitionTarget);
        Object.assign(restored, {
            origin,
            playerStatMods: snapshot.playerStatMods,
            targetStatMods: snapshot.targetStatMods,
            damageAggregate: snapshot.damageAggregate
        });
        restored.#playerStatsPostEval = snapshot.playerStatsPostEval;
        restored.#targetStatsPostEval = snapshot.targetStatsPostEval;
        restored.#targetDefenseCoefficients = snapshot.targetDefenseCoefficients;
        restored.#playerAdaptiveType = snapshot.playerAdaptiveType;
        restored.#targetAdaptiveType = snapshot.targetAdaptiveType;
        return restored;
    }

    static processEffects(origin: GameOrigin, effectQueue: Effect[]) {
        const mapSignature = (map: ReadonlyNumberMap<StatType>): string =>
            Array.from(map, ([key, value]) => `${String(key)}:${value}`).join(",");
        const effectSignature = (effect: Effect): string => {
            let id = GameConfig.processEffectIds.get(effect);
            if (id === undefined) {
                id = GameConfig.nextProcessEffectId++;
                GameConfig.processEffectIds.set(effect, id);
            }
            return `${id}[${effect.aftereffects.map(effectSignature).join(",")}]`;
        };

        // A signature represents the immutable inputs that affect derived stats.
        // It deliberately does not use the BuildConfig identity: same derived build
        // inputs can safely share effect-prefix results even for different objects.
        const originSignature =
            `${mapSignature(origin.playerChampBaseStats)}|`
            + `${mapSignature(origin.targetChampBaseStats)}|`
            + `${mapSignature(origin.playerBuild.buildStats)}|`
            + `${origin.playerBuild.totalCost}`;
        const effectSignatures = effectQueue.map(effectSignature);
        const processKey = `${originSignature}|${effectSignatures.join(",")}`;
        const cachedProcess = GameConfig.processCache.get(processKey);
        if (cachedProcess) {
            // Reuse immutable derived state, but attach the current origin because
            // its build and champion inputs define the public result identity.
            return {
                initialGameConfig: GameConfig.transition(cachedProcess.initialGameConfig, { origin }),
                endGameConfig: GameConfig.transition(cachedProcess.endGameConfig, { origin })
            };
        }

        const prefixKey = (length: number): string =>
            `${originSignature}|${effectSignatures.slice(0, length).join(",")}`;

        let initialGameConfig = GameConfig.createInitial(origin);
        let longestCachedPrefix = 0;
        let gameConfig = initialGameConfig;

        for (let length = effectSignatures.length; length >= 1; length--) {
            const snapshot = GameConfig.prefixCache.get(prefixKey(length));
            if (snapshot) {
                longestCachedPrefix = length;
                gameConfig = GameConfig.restorePrefix(origin, snapshot);
                break;
            }
        }

        // If no effect prefix was cached, process from the initial state. If a long
        // prefix was found, only the remaining suffix executes.
        for (let index = longestCachedPrefix; index < effectQueue.length; index++) {
            const effect = effectQueue[index];
            gameConfig = effect.implement(gameConfig);
            effect.aftereffects.forEach(aftereffect => {
                gameConfig = aftereffect.implement(gameConfig);
            });

            const snapshot = GameConfig.capturePrefix(gameConfig);
            const key = prefixKey(index + 1);
            GameConfig.prefixCache.set(key, snapshot);
        }

        const result = {
            initialGameConfig,
            endGameConfig: gameConfig
        };
        GameConfig.processCache.set(processKey, result);
        return result;
    }
}
