import { BoundedMap, DefiniteMap, NumberMap, StatType } from './core.svelte';
import { Ability, Item } from './catalog.svelte';
import { BuildConfig } from './build-config.svelte';
import { GameConfig, GameOrigin } from './game-config.svelte';
import type { Affector, Champion, Effect } from './catalog.svelte';

type DiffCacheEntry = {
    diff: GameDiff;
};

const diffAtlasBuildCache = new BoundedMap<string, DiffCacheEntry>(4096);
const diffAtlasAbilityCache = new BoundedMap<string, DiffCacheEntry>(4096);
const diffObjectIds = new WeakMap<object, number>();
let nextDiffObjectId = 0;

function getDiffObjectId(value: object): number {
    let id = diffObjectIds.get(value);
    if (id === undefined) {
        id = nextDiffObjectId++;
        diffObjectIds.set(value, id);
    }
    return id;
}

function mapSignature(map: ReadonlyMap<unknown, number>): string {
    // Object IDs preserve stable identities without serializing large entities.
    // They must stay stable for the lifetime of a page session.
    let signature = "";
    for (const [key, value] of map) {
        signature += `${key !== null && typeof key === "object" ? getDiffObjectId(key) : String(key)}:${value},`;
    }
    return signature;
}

function buildSignature(buildConfig: BuildConfig): string {
    const itemSlots = buildConfig.itemSlots
        .map(slot => `${getDiffObjectId(slot.item)}:${slot.rank}`)
        .join(",");
    const runes = buildConfig.runeSet.equippedRunes
        .map(rune => getDiffObjectId(rune))
        .join(",");
    const queue = buildConfig.affectorQueue
        .map(affector => getDiffObjectId(affector))
        .join(",");
    return `${itemSlots}|${runes}|${getDiffObjectId(buildConfig.quest)}|${queue}`;
}

export class DiffMap extends DefiniteMap<BuildConfig,GameDiff> {
    private static zeroDiffValue: GameDiff | undefined;

    static get zeroDiff(): GameDiff {
        if (!this.zeroDiffValue) {
            this.zeroDiffValue = {
                builtInitialGameConfig: new GameConfig(),
                unbuiltEndGameConfig: new GameConfig(),
                builtEndGameConfig: new GameConfig(),
                costDiff: 0,
                damageDiff: 0,
                damageDiff_ratio: 0,
                damageDiff_perGold: 0,
            };
        }
        return this.zeroDiffValue;
    }

    readonly min_damage: number;
    readonly min_damageDiff_perGold: number;
    
    constructor(entries: Iterable<readonly [BuildConfig, GameDiff]>) {
        super(DiffMap.zeroDiff, entries);
        
        const diffs = Array.from(this.values());
        this.min_damage = diffs.reduce((minimum, diff) => {
            const damage = diff.builtEndGameConfig.damageAggregate;
            return damage > 0 && (minimum === 0 || damage < minimum)
                ? damage
                : minimum;
        }, 0);

        this.min_damageDiff_perGold = diffs.reduce((minimum, diff) => {
            const diffPerGold = diff.damageDiff_perGold;
            return diffPerGold > 0 && (minimum === 0 || diffPerGold < minimum)
                ? diffPerGold
                : minimum;
        }, 0);
    }
}

function buildDiffAtlasData(
    playerChamp: Champion,
    playerAbilityRanks: NumberMap<Ability>,
    targetChampBaseStats: NumberMap<StatType>,
    playerBuildConfigs: BuildConfig[],
    globalSignature: string
): { defaultMap: DiffMap; abilityEntries: [Ability, DiffMap][] } {
    let playerChampLevel = playerAbilityRanks.values().reduce((a,b) => a+b, 0);
    let playerChampBaseStats = playerChamp.statsAtLv(playerChampLevel);
    
    const effectsPerAbility = new Map<Ability, Effect[]>(playerChamp.abilities.map(
        ability => [
            ability,
            ability.effectsPerRank[Math.max(0, playerAbilityRanks.get(ability) - 1)] ?? []
        ]
    ));

    let unbuiltOrigin = new GameOrigin(playerChampBaseStats, targetChampBaseStats);
    let effectIds = new WeakMap<Effect, number>();
    let nextEffectId = 0;
    let getEffectQueueKey = (effects: Effect[]): string => effects.map(effect => {
        let id = effectIds.get(effect);
        if (id === undefined) {
            id = nextEffectId++;
            effectIds.set(effect, id);
        }
        return id;
    }).join(",");

    let buildContexts = playerBuildConfigs.map(buildConfig => {
        let itemRanks = new Map<Item, number>();
        for (const itemConfig of buildConfig.itemSlots) {
            if (!itemRanks.has(itemConfig.item)) {
                itemRanks.set(itemConfig.item, itemConfig.rank);
            }
        }

        let builtEffects = buildConfig.affectorQueue.flatMap((affector): Effect[] =>
            affector instanceof Ability ? (effectsPerAbility.get(affector) ?? []) :
            affector instanceof Item ? affector.effectsPerRank[itemRanks.get(affector) ?? 0] :
            affector.effectsPerRank[0]
        );
        let unbuiltEffects = buildConfig.affectorQueue
            .filter(affector => !(affector instanceof Item))
            .flatMap(affector =>
                affector instanceof Ability ? (effectsPerAbility.get(affector) ?? []) :
                affector.effectsPerRank[0]
            );

        return {
            buildConfig,
            origin: new GameOrigin(playerChampBaseStats, targetChampBaseStats, buildConfig),
            builtEffects,
            unbuiltEffects,
            unbuiltEffectsKey: getEffectQueueKey(unbuiltEffects),
            buildSignature: buildSignature(buildConfig)
        };
    });

    let unbuiltProcesses = new Map<string, ReturnType<typeof GameConfig.processEffects>>();
    // Several builds can contain the same non-item effect sequence. Share only
    // their unbuilt baseline process, while still calculating each built result.
    let affectorQueueDiffMap
    = new DiffMap(buildContexts.map(
        ({ buildConfig, origin, builtEffects, unbuiltEffects, unbuiltEffectsKey, buildSignature }): [BuildConfig, GameDiff] => {
            const cacheKey = `${globalSignature}|${buildSignature}`;
            const cached = diffAtlasBuildCache.get(cacheKey);
            if (cached) {
                const diff = cached.diff;
                // Cache entries are canonical and build-agnostic; remap origins so
                // the returned diff still points to the exact current BuildConfig.
                const remappedOrigin = origin;
                const remappedUnbuiltOrigin = unbuiltOrigin;
                return [buildConfig, {
                    builtInitialGameConfig: GameConfig.transition(diff.builtInitialGameConfig, { origin: remappedOrigin }),
                    unbuiltEndGameConfig: GameConfig.transition(diff.unbuiltEndGameConfig, { origin: remappedUnbuiltOrigin }),
                    builtEndGameConfig: GameConfig.transition(diff.builtEndGameConfig, { origin: remappedOrigin }),
                    costDiff: diff.costDiff,
                    damageDiff: diff.damageDiff,
                    damageDiff_ratio: diff.damageDiff_ratio,
                    damageDiff_perGold: diff.damageDiff_perGold
                }];
            }

            let builtGameConfigProcess = GameConfig.processEffects(origin, builtEffects);
            let unbuiltGameConfigProcess = unbuiltProcesses.get(unbuiltEffectsKey);
            if (!unbuiltGameConfigProcess) {
                unbuiltGameConfigProcess = GameConfig.processEffects(unbuiltOrigin, unbuiltEffects);
                unbuiltProcesses.set(unbuiltEffectsKey, unbuiltGameConfigProcess);
            }

            const diff = DiffAtlas.calculateDiff(
                unbuiltGameConfigProcess.endGameConfig,
                builtGameConfigProcess.endGameConfig,
                builtGameConfigProcess.initialGameConfig
            );
            diffAtlasBuildCache.set(cacheKey, { diff });
            return [buildConfig, diff];
        }
    ));

    let abilityEntries 
    = playerChamp.abilities.map((ability): [Ability, DiffMap] => {
        let abilityEffects = effectsPerAbility.get(ability) ?? [];
        let unbuiltGameConfigProcess = GameConfig.processEffects(unbuiltOrigin, abilityEffects);
        
        let diffMap = new DiffMap( 
            buildContexts.map(({ buildConfig, origin, buildSignature }): [BuildConfig, GameDiff] => {
                const cacheKey = `${globalSignature}|${getDiffObjectId(ability)}|${buildSignature}`;
                const cached = diffAtlasAbilityCache.get(cacheKey);
                if (cached) {
                    const diff = cached.diff;
                    return [buildConfig, {
                        builtInitialGameConfig: GameConfig.transition(diff.builtInitialGameConfig, { origin }),
                        unbuiltEndGameConfig: GameConfig.transition(diff.unbuiltEndGameConfig, { origin: unbuiltOrigin }),
                        builtEndGameConfig: GameConfig.transition(diff.builtEndGameConfig, { origin }),
                        costDiff: diff.costDiff,
                        damageDiff: diff.damageDiff,
                        damageDiff_ratio: diff.damageDiff_ratio,
                        damageDiff_perGold: diff.damageDiff_perGold
                    }];
                }

                let endBuiltGameConfig = GameConfig.processEffects(origin, abilityEffects);
                
                const diff = DiffAtlas.calculateDiff(
                    unbuiltGameConfigProcess.endGameConfig,
                    endBuiltGameConfig.endGameConfig,
                    endBuiltGameConfig.initialGameConfig
                );
                diffAtlasAbilityCache.set(cacheKey, { diff });
                return [buildConfig, diff];
            })
        );

        return [ability, diffMap];
    });

    return { defaultMap: affectorQueueDiffMap, abilityEntries };
}

export class DiffAtlas extends DefiniteMap<Affector|null, DiffMap> {
    private static readonly snapshotCache = new BoundedMap<string, {
        defaultMap: DiffMap;
        abilityEntries: [Ability, DiffMap][];
    }>(64);

    constructor(
        playerChamp: Champion,
        playerAbilityRanks: NumberMap<Ability>,
        targetChampBaseStats: NumberMap<StatType>,
        playerBuildConfigs: BuildConfig[]
    ) {
        // This is the top-level reusable snapshot: repeated Svelte derivations and
        // unrelated UI reactivity do not rebuild every effect queue and DiffMap.
        const snapshotSignature =
            `${getDiffObjectId(playerChamp)}|${mapSignature(playerAbilityRanks)}|`
            + `${mapSignature(targetChampBaseStats)}|`
            + `${playerBuildConfigs.map(buildSignature).join(";")}`;
        const globalSignature =
            `${getDiffObjectId(playerChamp)}|${mapSignature(playerAbilityRanks)}|`
            + `${mapSignature(targetChampBaseStats)}`;
        // The full signature includes builds; repeated identical derivations reuse
        // the complete atlas instead of rebuilding all effect queues and DiffMaps.
        let snapshot = DiffAtlas.snapshotCache.get(snapshotSignature);
        if (!snapshot) {
            snapshot = buildDiffAtlasData(
                playerChamp,
                playerAbilityRanks,
                targetChampBaseStats,
                playerBuildConfigs,
                globalSignature
            );

            DiffAtlas.snapshotCache.set(snapshotSignature, snapshot);
        }

        const { defaultMap, abilityEntries } = snapshot;
        super(defaultMap, abilityEntries);
    }

    static calculateDiff(unbuiltEndGameConfig: GameConfig, builtEndGameConfig: GameConfig, builtInitialGameConfig: GameConfig) {
        let costBuilt       = builtEndGameConfig.origin.playerBuild.totalCost;
        let costUnbuilt     = unbuiltEndGameConfig.origin.playerBuild.totalCost;
        let costDiff        = costBuilt - costUnbuilt
        let damageBuilt     = builtEndGameConfig.damageAggregate;
        let damageUnbuilt   = unbuiltEndGameConfig.damageAggregate;
        let damageDiff      = damageBuilt - damageUnbuilt;
        
        return {
            builtInitialGameConfig,
            unbuiltEndGameConfig,
            builtEndGameConfig,
            costDiff,
            damageDiff,
            
            damageDiff_ratio: damageDiff / damageUnbuilt,
            damageDiff_perGold: damageDiff / costDiff,
        };
    }
}

export type GameDiff = ReturnType<typeof DiffAtlas.calculateDiff>;
