import { SvelteMap, SvelteSet } from "svelte/reactivity";
import itemsJSON from '$lib/dragontail-data/en_US/item.json';
import runeTreesJSON from '$lib/dragontail-data/en_US/runesReforged.json';

const clonerClone = Symbol("clonerClone");

abstract class Noncloneable {}

interface ClonerCloneHook<T extends object> {
    [clonerClone](overrides: Partial<T>, seen: WeakMap<object, unknown>): T;
}

type CloneHook = ClonerCloneHook<object>[typeof clonerClone];

function cloneValue<T>(
    value: T,
    seen: WeakMap<object, unknown> = new WeakMap()
): T {
    if (value === null || typeof value !== "object" || value instanceof Noncloneable) {
        return value;
    }

    const previous = seen.get(value);
    if (previous !== undefined) {
        return previous as T;
    }

    const cloneHook = (value as { [clonerClone]?: CloneHook })[clonerClone];
    if (cloneHook) {
        return cloneHook.call(value, {}, seen) as T;
    }

    if (value instanceof Date) {
        return new Date(value.getTime()) as T;
    }
    if (value instanceof RegExp) {
        return new RegExp(value.source, value.flags) as T;
    }
    if (value instanceof Map || value instanceof SvelteMap) {
        const clone = value instanceof SvelteMap
            ? new (value.constructor as new () => SvelteMap<unknown, unknown>)()
            : new (value.constructor as new () => Map<unknown, unknown>)();
        seen.set(value, clone);
        for (const [key, entry] of value) {
            clone.set(cloneValue(key, seen), cloneValue(entry, seen));
        }
        for (const key of getCloneKeys(value)) {
            (clone as unknown as Record<PropertyKey, unknown>)[key] =
                cloneValue((value as unknown as Record<PropertyKey, unknown>)[key], seen);
        }
        return clone as T;
    }
    if (value instanceof Set || value instanceof SvelteSet) {
        const clone = value instanceof SvelteSet
            ? new (value.constructor as new () => SvelteSet<unknown>)()
            : new (value.constructor as new () => Set<unknown>)();
        seen.set(value, clone);
        for (const entry of value) {
            clone.add(cloneValue(entry, seen));
        }
        for (const key of getCloneKeys(value)) {
            (clone as unknown as Record<PropertyKey, unknown>)[key] =
                cloneValue((value as unknown as Record<PropertyKey, unknown>)[key], seen);
        }
        return clone as T;
    }
    if (ArrayBuffer.isView(value)) {
        const cloned = value instanceof DataView
            ? new DataView(value.buffer.slice(0), value.byteOffset, value.byteLength)
            : new (value.constructor as { new (source: ArrayLike<number>): typeof value })(value as unknown as ArrayLike<number>);
        return cloned as T;
    }
    if (value instanceof ArrayBuffer) {
        return value.slice(0) as T;
    }

    if (Array.isArray(value)) {
        const clone: unknown[] = [];
        seen.set(value, clone);
        for (const entry of value) {
            clone.push(cloneValue(entry, seen));
        }
        return clone as T;
    }

    const clone = Object.create(Object.getPrototypeOf(value)) as Record<PropertyKey, unknown>;
    seen.set(value, clone);
    for (const key of getCloneKeys(value)) {
        clone[key] = cloneValue((value as Record<PropertyKey, unknown>)[key], seen);
    }
    return clone as T;
}

function getCloneKeys(value: object, overrides?: object): Set<PropertyKey> {
    const keys = new Set<PropertyKey>();
    for (const key of Reflect.ownKeys(value)) {
        if (Object.getOwnPropertyDescriptor(value, key)?.enumerable) {
            keys.add(key);
        }
    }
    for (let prototype = Object.getPrototypeOf(value); prototype && prototype !== Object.prototype; prototype = Object.getPrototypeOf(prototype)) {
        for (const key of Reflect.ownKeys(prototype)) {
            const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
            if (descriptor?.get && descriptor.set) {
                keys.add(key);
            }
        }
    }
    if (overrides) {
        for (const key of Reflect.ownKeys(overrides)) {
            if (Object.getOwnPropertyDescriptor(overrides, key)?.enumerable) {
                keys.add(key);
            }
        }
    }
    return keys;
}

function mergeCloneOverrides<T extends object>(
    earlier: Partial<T>,
    later: Partial<T>
): Partial<T> {
    const merged: Partial<T> = {};
    for (const values of [earlier, later]) {
        for (const key of Reflect.ownKeys(values)) {
            if (!Object.getOwnPropertyDescriptor(values, key)?.enumerable) {
                continue;
            }
            const value = (values as Record<PropertyKey, unknown>)[key];
            if (value !== undefined) {
                (merged as Record<PropertyKey, unknown>)[key] = value;
            }
        }
    }
    return merged;
}

function isGetterOnlyProperty(target: object, key: PropertyKey): boolean {
    for (
        let prototype = Object.getPrototypeOf(target);
        prototype && prototype !== Object.prototype;
        prototype = Object.getPrototypeOf(prototype)
    ) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
        if (descriptor && (descriptor.get || descriptor.set)) {
            return Boolean(descriptor.get && !descriptor.set);
        }
    }
    return false;
}

function cloneInto<T extends object>(
    source: T,
    target: T,
    overrides: Partial<T>,
    seen: WeakMap<object, unknown>
): T {
    seen.set(source, target);
    const keys = getCloneKeys(source, overrides);

    for (const key of keys) {
        if (isGetterOnlyProperty(target, key)) {
            continue;
        }

        const overrideValue = (overrides as Record<PropertyKey, unknown>)[key];
        if (overrideValue !== undefined) {
            (target as Record<PropertyKey, unknown>)[key] = cloneValue(overrideValue, seen);
            continue;
        }

        if (key in source) {
            const sourceValue = (source as Record<PropertyKey, unknown>)[key];
            if (sourceValue !== undefined) {
                (target as Record<PropertyKey, unknown>)[key] = cloneValue(sourceValue, seen);
            }
        }
    }
    return target;
}

/** Extend this class for reusable instance cloning; override createClone for initialized stateful classes. */
class Cloner<T extends object = object> {
    /** The second partial wins over the first; both win over this instance's values. */
    clone(firstOverrides: Partial<T> = {}, secondOverrides: Partial<T> = {}): T {
        const source = this as unknown as T;
        const overrides = mergeCloneOverrides(firstOverrides, secondOverrides);
        return this[clonerClone](overrides as Partial<object>, new WeakMap()) as T;
    }

    static clone<T extends object>(
        source: T,
        firstOverrides: Partial<T> = {},
        secondOverrides: Partial<T> = {}
    ): T {
        const overrides = mergeCloneOverrides(firstOverrides, secondOverrides);
        if (source instanceof Noncloneable) {
            return source;
        }
        if (Array.isArray(source)) {
            return cloneValue(source);
        }
        if (source instanceof Map || source instanceof Set || source instanceof SvelteMap || source instanceof SvelteSet) {
            return cloneValue(source);
        }
        const cloneHook = (source as { [clonerClone]?: CloneHook })[clonerClone];
        if (cloneHook) {
            return cloneHook.call(source, overrides as Partial<object>, new WeakMap()) as T;
        }
        const target = Object.create(Object.getPrototypeOf(source)) as T;
        return cloneInto(source, target, overrides, new WeakMap());
    }

    [clonerClone](overrides: Partial<object>, seen: WeakMap<object, unknown>): object {
        const source = this as unknown as T;
        const previous = seen.get(source);
        if (previous !== undefined) {
            return previous as object;
        }
        const target = this.createClonePrototype();
        const clone = cloneInto(
            source,
            target,
            overrides as Partial<T>,
            seen
        );
        (target as Cloner<T>).afterClone();
        return clone;
    }

    protected afterClone(): void {
    }

    protected copyFrom(
        blueprint: Partial<T>|null|undefined,
        earlier: Partial<T> = {},
        later: Partial<T> = {}
    ): void {
        const overrides = mergeCloneOverrides(earlier, later);
        const keys = new Set<PropertyKey>([
            ...getCloneKeys(this),
            ...(blueprint ? getCloneKeys(blueprint) : []),
            ...Reflect.ownKeys(overrides).filter(key => Object.getOwnPropertyDescriptor(overrides, key)?.enumerable)
        ]);
        const seen = new WeakMap<object, unknown>();
        seen.set(this, this);
        if (blueprint) {
            seen.set(blueprint as object, this);
        }

        for (const key of keys) {
            if (isGetterOnlyProperty(this, key)) {
                continue;
            }

            const overrideValue = (overrides as Record<PropertyKey, unknown>)[key];
            if (overrideValue !== undefined) {
                (this as unknown as Record<PropertyKey, unknown>)[key] = cloneValue(overrideValue, seen);
                continue;
            }

            if (blueprint && key in blueprint) {
                const blueprintValue = (blueprint as Record<PropertyKey, unknown>)[key];
                if (blueprintValue !== undefined) {
                    (this as unknown as Record<PropertyKey, unknown>)[key] = cloneValue(blueprintValue, seen);
                    continue;
                }
            }
        }
    }

    protected initializeFrom(
        blueprint: Partial<T>|null|undefined,
        overrides: Partial<T> = {}
    ): void {
        this.copyFrom(blueprint, overrides);
        this.afterClone();
    }

    protected createClonePrototype(): T {
        return Object.create(Object.getPrototypeOf(this)) as T;
    }
}

export enum AbilityType { P="P", Q="Q", W="W", E="E", R="R" }

export enum AdaptiveType { Physical="Physical", Magic="Magic" }

export enum DamageType { True="True", Physical="Physical", Magic="Magic", Adaptive="Adaptive" }

export enum StatType {
    AbilityHaste                    = "Ability Haste",
    AbilityPower                    = "Ability Power",
    AbilityPowerAmpRatio            = "% Ability Power",
    AdaptiveForce                   = "Adaptive Force",
    Armor                           = "Armor",
    ArmorPenetrationFlat            = "Lethality",
    ArmorPenetrationRatio           = "% Armor Penetration",
    ArmorReductionDebuffFlat        = "Armor Reduction",
    ArmorReductionDebuffRatio       = "% Armor Reduction",
    AttackDamageBase                = "Base Attack Damage",
    AttackDamageBonusFlat           = "Attack Damage",
    AttackDamageBonusFlatAmpRatio   = "% Bonus Attack Damage",
    AttackDamageTotal               = "Attack Damage Total",
    DamageMagicAmpRatio             = "% Magic Damage",
    DamagePhysicalAmpRatio          = "% Physical Damage",
    DamageTrueAmpRatio              = "% True Damage",
    HealAndShieldPowerRatio         = "% Heal and Shield Power",
    Health                          = "Health",
    HealthRegenPer5sec              = "Health Regeneration per 5 sec",
    ChampionLevelUps                = "Champ Level Ups",
    MagicPenetrationFlat            = "Magic Penetration",
    MagicPenetrationRatio           = "% Magic Penetration",
    MagicResistReductionDebuffFlat  = "Magic Reduction",
    MagicResistReductionDebuffRatio = "% Magic Reduction",
    MagicResistance                 = "Magic Resistance",
    Mana                            = "Mana",
    ManaRegenPer5sec                = "Mana Regeneration per 5 sec",
    ManaRegenRatio                  = "% Mana Regeneration",
    MoveSpeedAmpRatio               = "% Move Speed",
    MoveSpeedBase                   = "Move Speed Base",
    MoveSpeedBonusFlat              = "Move Speed",
    MoveSpeedTotal                  = "Move Speed Total",
    Omnivamp                        = "% Omnivamp",
}

export class DefiniteMap<K,V> extends SvelteMap<K,V> {
    protected readonly defaultValue: V;

    constructor(defaultValue: V, ...params: ConstructorParameters<typeof SvelteMap<K, V>>) {
        super(...params);
        this.defaultValue = $state(defaultValue);
    }

    [clonerClone](_overrides: Partial<object>, seen: WeakMap<object, unknown>): object {
        const clone = new DefiniteMap<K,V>(cloneValue(this.defaultValue, seen));
        seen.set(this, clone);
        for (const [key, value] of this) {
            clone.set(cloneValue(key, seen), cloneValue(value, seen));
        }
        return clone;
    }

    get(key: K): V { return super.get(key) ?? this.defaultValue; }

    set(key: K, value: V): this {
        value == this.defaultValue ? super.delete(key) : super.set(key, value);
        return this;
    }
}

export class NumberMap<K> extends DefiniteMap<K,number> {
    constructor(entries: Iterable<readonly [K, number]> = []) {
        super(0, entries);
    }

    [clonerClone](_overrides: Partial<object>, seen: WeakMap<object, unknown>): object {
        const clone = new NumberMap<K>();
        seen.set(this, clone);
        for (const [key, value] of this) {
            clone.set(cloneValue(key, seen), cloneValue(value, seen));
        }
        return clone;
    }

    static sumPerKey<K>(...summandMaps: NumberMap<K>[]): NumberMap<K> {
        return summandMaps.reduce((a,b) => {
            b.keys().forEach(bKey => a.set(bKey, a.get(bKey) + b.get(bKey)));
            return a;
        }, new NumberMap<K>());
    }

    get total(): number { return this.values().toArray().reduce((a,b) => a + b, 0); }
}

export class Damage extends NumberMap<DamageType> {
    constructor(trueDmg: number, physicalDmg: number, magicDmg: number) {
        super([
            [DamageType.True, trueDmg],
            [DamageType.Physical, physicalDmg],
            [DamageType.Magic, magicDmg]
        ]);
    }

    [clonerClone](_overrides: Partial<object>, seen: WeakMap<object, unknown>): object {
        const clone = new Damage(0, 0, 0);
        seen.set(this, clone);
        for (const [key, value] of this) {
            clone.set(cloneValue(key, seen), cloneValue(value, seen));
        }
        return clone;
    }

    static multiply(original: Damage, multiplier: number|Damage): Damage {
        return multiplier instanceof Damage ?
        new Damage(
            multiplier.get(DamageType.True) * original.get(DamageType.True), 
            multiplier.get(DamageType.Physical) * original.get(DamageType.Physical), 
            multiplier.get(DamageType.Magic) * original.get(DamageType.Magic)
        ) :
        new Damage(
            multiplier * original.get(DamageType.True), 
            multiplier * original.get(DamageType.Physical), 
            multiplier * original.get(DamageType.Magic)
        );
    }

    static calculateDefenseCoefficient(
        resistance: number,
        resistanceReductionFlat: number,
        resistanceReductionRatio: number,
        penetrationRatio: number,
        penetrationFlat: number,
    ): number {
        let defenseSubtotal: number 
        = (resistance - resistanceReductionFlat) * (1 - resistanceReductionRatio);
        defenseSubtotal = Math.max(0, defenseSubtotal * (1 - penetrationRatio));
        defenseSubtotal = Math.max(0, defenseSubtotal - penetrationFlat);
        
        return defenseSubtotal == 0 ? 1 :
        defenseSubtotal < 0 ? (2 - (1 / (1 + (defenseSubtotal / 100)))) : 
        (1 / (1 + (defenseSubtotal / 100)));
    }
}

type EffectImplement = (gameConfig: GameConfig, ...params: any[]) => GameConfig;

export class Effect extends Noncloneable {
    readonly implement: EffectImplement; // implement/process
    readonly aftereffects: Effect[];

    constructor(
        implementation: EffectImplement,
        ...aftereffects: Effect[]
    ) {
        super();
        this.implement = implementation;
        this.aftereffects = aftereffects;
    }
    
    static createDamageEffect(
        damageType: DamageType, 
        baseAmount: number, 
        ratios: [StatType, number][],
        ...aftereffects: Effect[]
    ): Effect {
        return new Effect(
            (gameConfig: GameConfig): GameConfig => {
                let recentDamageAmountRaw: number
                = ratios.map(statRatio => gameConfig.playerStatsPostEval.get(statRatio[0]) * statRatio[1])
                .reduce((a,b) => a + b, baseAmount);

                if (damageType === DamageType.Adaptive) {
                    switch (gameConfig.playerAdaptiveType) {
                        case AdaptiveType.Magic:
                            damageType = DamageType.Magic;
                            break;
                        case AdaptiveType.Physical:
                            damageType = DamageType.Physical;
                            break;
                        default:
                            damageType = DamageType.True;
                            break;
                    }
                }
                
                let recentDamage: Damage;
                switch (damageType) {
                    case DamageType.Magic:
                        recentDamage = new Damage(0, 0, recentDamageAmountRaw);
                        break;
                    case DamageType.Physical:
                        recentDamage = new Damage(0, recentDamageAmountRaw, 0);
                        break;
                    default:
                        recentDamage = new Damage(recentDamageAmountRaw, 0, 0);
                        break;
                }

                recentDamage = Damage.multiply(
                    recentDamage, 
                    new Damage(
                        1 + gameConfig.playerStatsPostEval.get(StatType.DamageTrueAmpRatio),
                        1 + gameConfig.playerStatsPostEval.get(StatType.DamagePhysicalAmpRatio),
                        1 + gameConfig.playerStatsPostEval.get(StatType.DamageMagicAmpRatio)
                    )
                );

                recentDamage = Damage.multiply(recentDamage, gameConfig.targetDefenseCoefficients);

                return GameConfig.transition(gameConfig, {
                    damageAggregate: gameConfig.damageAggregate + recentDamage.total
                });
            },
            ...aftereffects
        )
    }
}

export interface Entity {
    name: string;
    icon: string;
}

export class Affector extends Noncloneable implements Entity {
    readonly name: string;
    readonly icon: string;
    stats: NumberMap<StatType>;
    effectsPerRank: Effect[][];

    constructor(
        name: string, 
        icon: string,
        stats: Iterable<readonly [StatType,number]> = [],
        effectsPerRank: Effect[][] = []
    ) {
        super();
        this.name = name;
        this.icon = icon == "" ? "communitydragon-img/missing.png" : icon;
        this.stats = new NumberMap(stats);
        this.effectsPerRank = effectsPerRank;
    }

    static allBasicAffectors = [
        new Affector("Basic Attack", "https://wiki.leagueoflegends.com/en-us/images/Attack_damage_icon.png", [], [
            [
                Effect.createDamageEffect(
                    DamageType.Physical, 
                    0,
                    [[StatType.AttackDamageTotal, 1]]
                )
            ],
        ]),
        new Affector("Ignite", "https://wiki.leagueoflegends.com/en-us/images/Ignite.png", [], [
            [
                new Effect((gameConfig: GameConfig): GameConfig => {
                    let levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                    let lateLevelUps = Math.max(0, levelUps - 4);
                    let earlyLevelUps = levelUps - lateLevelUps;
                    let trueDamage = 70 + (20 * earlyLevelUps) + (25 * lateLevelUps);
                    
                    return GameConfig.transition(gameConfig, {
                        damageAggregate: gameConfig.damageAggregate + trueDamage
                    });
                })
            ],
        ]),
    ] as const;
}

export class Ability extends Affector {
    constructor(...affectorParams: ConstructorParameters<typeof Affector>) {
        super(...affectorParams);
    }
}

export class Quest extends Affector {
    constructor(...params: ConstructorParameters<typeof Affector>) {
        super(...params);
        Quest.all.push(this);
    }

    static readonly all: Quest[] = [];
    static readonly nothing = new Quest("Nothing", "", []);
    static readonly top = new Quest("Top Lane", "https://wiki.leagueoflegends.com/en-us/images/Top_icon.png", []);
    static readonly jungle = new Quest("Jungle", "https://wiki.leagueoflegends.com/en-us/images/Jungle_icon.png", []);
    static readonly mid = new Quest(
        "Mid Lane", 
        "https://wiki.leagueoflegends.com/en-us/images/Middle_icon.png", 
        [[StatType.AbilityPowerAmpRatio, 0.08], [StatType.AttackDamageBonusFlatAmpRatio, 0.08]]
    );
    static readonly bot = new Quest("Bot Lane", "https://wiki.leagueoflegends.com/en-us/images/Bottom_icon.png", []);
    static readonly support = new Quest("Support", "https://wiki.leagueoflegends.com/en-us/images/Support_icon.png", []);
}

type ItemData = {
    name: string,
    description: string,
    colloq: string,
    plaintext: string,
    specialRecipe: number|null,
    from: string[],
    into: string[],
    image: {
        full: string,
        sprite: string,
        group: string,
        x: number,
        y: number,
        w: number,
        h: number
    },
    gold: {
        base: number,
        purchasable: boolean,
        total: number,
        sell: number,
    },
    tags: string[],
    maps: { [key: string]: boolean },
    stats: { [key: string]: number },
    depth: number,
}

export class Item extends Affector {
    readonly id: number;
    readonly price: number;
    readonly specialRecipe: number|null;
    readonly from: number[];
    readonly into: number[];

    constructor(itemData: ItemData, id: number = -1) {
        const imageFull = itemData.image.full;
        const imageURL = imageFull == "" ? "" : imageFull.startsWith("http") ? imageFull : `dragontail-img/item/${imageFull}`;
        
        const statTypes = new Set(Object.values(StatType));

        const validStats = 
        Object.entries(itemData.stats)
        .filter(([key]) => statTypes.has(key as StatType))
        .map(([key, value]) => [key as StatType, value] as [StatType, number]);

        super(itemData.name, imageURL, validStats);

        this.id = id;
        this.price = itemData.gold.total;
        this.from = itemData.from?.map(Number) ?? [];
        this.into = itemData.into?.map(Number) ?? [];
        this.specialRecipe = itemData.specialRecipe;
    }

    static readonly nothing = new Item({
        name: "Nothing",
        description: "",
        colloq: "",
        plaintext: "",
        specialRecipe: null,
        from: [],
        into: [],
        image: {
            full: "",
            sprite: "",
            group: "",
            x: 0,
            y: 0,
            w: 0,
            h: 0
        },
        gold: {
            base: 0,
            purchasable: true,
            total: 0,
            sell: 0,
        },
        tags: [],
        maps: {},
        stats: {},
        depth: 1
    });

    static readonly all: Item[] = (() => {
        try {
            const filterTags: string[] = [
                "Boots", 
                "BootsOfSpeed", 
                "Consumable", 
                "SpellDamage",
            ];

            const filterStats: string[] = [
                "FlatMagicDamageMod",
            ];

            const itemsObject = JSON.parse(JSON.stringify(itemsJSON));
            
            let riftItemDataEntries: [string, ItemData][] 
            = Object.entries<ItemData>(itemsObject["data"])
            .filter(([id, itemData]) => itemData.maps["11"] && id.length <= 4 && itemData.name != "Slightly Magical Footwear");

            // Parse item descriptions to set their stat data accordingly.
            riftItemDataEntries.forEach(([id, itemData]) => {
                itemData.description
                .match(/<stats>(?<content>[\s\S]*?)<\/stats>/)?.groups?.content
                .split("<br>")
                .forEach(s => {
                    let valueString = s.match(/<attention>(?<content>[\s\S]*?)<\/attention>/)?.groups?.content;
                    
                    if (valueString != undefined) {
                        let amount: number;
                        let statName: string;

                        if (valueString.endsWith("%")) {
                            amount = parseFloat(valueString.slice(0, -1)) / 100;
                            statName = `% ${s.split("</attention>")[1].trim()}`;
                        }
                        else {
                            amount = parseFloat(valueString);
                            statName = s.split("</attention>")[1].trim();
                        }

                        itemData.stats[statName] = amount;
                    }
                });
            });
            
            let primaryItemDataEntries: [string, ItemData][] 
            = riftItemDataEntries.filter(([id, itemData]) => 
                filterTags.some(tag => itemData.tags.includes(tag)) || filterStats.some(stat => Object.keys(itemData.stats).includes(stat)) 
                && (itemData.gold.purchasable || itemData.specialRecipe != null)
            );

            let secondaryItemDataEntries: [string, ItemData][]
            = riftItemDataEntries.filter(([id, itemData]) => 
                !primaryItemDataEntries.some(([pid, pitemData]) => id === pid) && 
                primaryItemDataEntries.some(([pid, pitemData]) => pitemData.specialRecipe == Number.parseInt(id) || itemData.specialRecipe == Number.parseInt(pid) || itemData.into?.includes(pid) || pitemData.from?.includes(id))
            );
            
            let tertiaryItemDataEntries: [string, ItemData][]
            = riftItemDataEntries.filter(([id, itemData]) => 
                !primaryItemDataEntries.some(([pid, pitemData]) => id === pid) 
                && !secondaryItemDataEntries.some(([sid, sitemData]) => id === sid) 
                && secondaryItemDataEntries.some(([sid, sitemData]) => sitemData.specialRecipe == Number.parseInt(id) || itemData.specialRecipe == Number.parseInt(sid) || itemData.into?.includes(sid) || sitemData.from?.includes(id))
            );

            let relevantItems = 
            [...primaryItemDataEntries, ...secondaryItemDataEntries, ...tertiaryItemDataEntries];
            
            const items: Item[] = (() => {
                let itemMap: { [key: string]: Item } 
                = relevantItems.reduce((acc, [id, itemData]) => {
                    acc[itemData.name] = new Item(itemData, Number.parseInt(id));
                    return acc;
                }, {} as { [key: string]: Item });

                // Add unique item stats/effects not captured by described stats alone.
                try {
                    itemMap["Immortal Path"].stats.set(StatType.DamageMagicAmpRatio, 0.04)
                    itemMap["Immortal Path"].stats.set(StatType.DamagePhysicalAmpRatio, 0.04);
                    itemMap["Immortal Path"].stats.set(StatType.DamageTrueAmpRatio, 0.04);
                    
                    itemMap["Swiftmarch"].stats.set(StatType.AdaptiveForce, 20); // practical estimate
                    
                    itemMap["Actualizer"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let damageAmp = 0.15 + 0.00005 * gameConfig.playerStatMods.get(StatType.Mana);

                                return GameConfig.transition(gameConfig, {
                                    playerStatMods: NumberMap.sumPerKey(
                                        gameConfig.playerStatMods,
                                        new NumberMap<StatType>([
                                            [StatType.DamageMagicAmpRatio, damageAmp],
                                            [StatType.DamagePhysicalAmpRatio, damageAmp],
                                            [StatType.DamageTrueAmpRatio, damageAmp]
                                        ])
                                    )
                                });
                            })
                        ]
                    ];

                    itemMap["Blackfire Torch"].effectsPerRank = [
                        [
                            Effect.createDamageEffect(DamageType.Magic, 60, [[StatType.AbilityPower,0.06]]),
                            new Effect(
                                (gameConfig : GameConfig): GameConfig => {
                                    return GameConfig.transition(gameConfig, {
                                        playerStatMods: new NumberMap<StatType>([
                                            [StatType.AbilityPowerAmpRatio, gameConfig.playerStatMods.get(StatType.AbilityPowerAmpRatio) + 0.04]
                                        ])
                                    });
                                }
                            )
                        ]
                    ];

                    itemMap["Dusk and Dawn"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 0, [[StatType.AttackDamageBase,0.75],[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Hextech Gunblade"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 175, [[StatType.ChampionLevelUps,(253-175)/17],[StatType.AbilityPower,0.3]])]
                    ];

                    itemMap["Hextech Rocketbelt"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 135, [[StatType.AbilityPower,0.15]])]
                    ];

                    itemMap["Horizon Focus"].effectsPerRank = [
                        [
                            new Effect(
                                (gameConfig : GameConfig): GameConfig => {
                                    return GameConfig.transition(gameConfig, {
                                        damageAggregate: gameConfig.damageAggregate * 1.1
                                    });
                                }
                            )
                        ]
                    ];

                    itemMap["Liandry's Torment"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let rawDamage = new Damage(0, 0, gameConfig.targetStatsPostEval.get(StatType.Health) * 0.06);
                                let effectiveDamage = Damage.multiply(rawDamage, gameConfig.targetDefenseCoefficients);
                                
                                return GameConfig.transition(gameConfig, {
                                    damageAggregate: gameConfig.damageAggregate + effectiveDamage.total
                                });
                            })
                        ]
                    ];

                    itemMap["Lich Bane"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 0, [[StatType.AbilityPower,0.45],[StatType.AttackDamageBase,0.75]])]
                    ];

                    itemMap["Luden's Echo"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 150, [[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Malignance"].effectsPerRank = [
                        [
                            new Effect(
                                (gameConfig: GameConfig): GameConfig => {
                                    return GameConfig.transition(gameConfig, {
                                        targetStatMods: NumberMap.sumPerKey(
                                            gameConfig.targetStatMods,
                                            new NumberMap<StatType>([[StatType.MagicResistReductionDebuffFlat, 10]])
                                        )
                                    });
                                },
                                Effect.createDamageEffect(DamageType.Magic, 180, [[StatType.AbilityPower, 0.15]])
                            )
                        ]
                    ];

                    itemMap["Rabadon's Deathcap"].stats.set(StatType.AbilityPowerAmpRatio, 0.30);

                    itemMap["Redemption"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let rawDamage = new Damage(gameConfig.targetStatsPostEval.get(StatType.Health) * 0.1, 0, 0);
                                let effectiveDamage = Damage.multiply(rawDamage, gameConfig.targetDefenseCoefficients);
                                
                                return GameConfig.transition(gameConfig, {
                                    damageAggregate: gameConfig.damageAggregate + effectiveDamage.total
                                });
                            })
                        ]
                    ];

                    itemMap["Shadowflame"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let damageAmp = 0.2;

                                return GameConfig.transition(gameConfig, {
                                    playerStatMods: NumberMap.sumPerKey(
                                        gameConfig.playerStatMods,
                                        new NumberMap<StatType>([
                                            [StatType.DamageMagicAmpRatio, damageAmp],
                                            [StatType.DamageTrueAmpRatio, damageAmp]
                                        ])
                                    )
                                });
                            })
                        ]
                    ];

                    itemMap["Stormsurge"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 125, [[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Zhonya's Hourglass"].effectsPerRank = [];
                }
                catch (error) {
                    console.error('Error adding unique item stats/effects:', error);
                }

                return Object.entries(itemMap).map<Item>(([id, item]) => item);
            })();
            
            const runesData: ItemData[] = [
                {
                    name: "Jack of All Trades 05/10",
                    description: "",
                    colloq: "",
                    plaintext: "",
                    specialRecipe: null,
                    from: [],
                    into: [],
                    image: {
                        full: "https://wiki.leagueoflegends.com/en-us/images/Jack_of_All_Trades_rune.png",
                        sprite: "",
                        group: "",
                        x: 0,
                        y: 0,
                        w: 0,
                        h: 0
                    },
                    gold: {
                        base: 0,
                        purchasable: true,
                        total: 0,
                        sell: 0,
                    },
                    tags: [],
                    maps: {  },
                    stats: {
                        "Ability Haste": 5,
                        "Adaptive Force": 8
                    },
                    depth: 1,
                },
                {
                    name: "Jack of All Trades 10/10",
                    description: "",
                    colloq: "",
                    plaintext: "",
                    specialRecipe: null,
                    from: [],
                    into: [],
                    image: {
                        full: "https://wiki.leagueoflegends.com/en-us/images/Jack_of_All_Trades_rune.png",
                        sprite: "",
                        group: "",
                        x: 0,
                        y: 0,
                        w: 0,
                        h: 0
                    },
                    gold: {
                        base: 0,
                        purchasable: true,
                        total: 0,
                        sell: 0,
                    },
                    tags: [],
                    maps: {  },
                    stats: {
                        "Ability Haste": 10,
                        "Adaptive Force": 20
                    },
                    depth: 1,
                },
            ];

            items.push(Item.nothing, ...runesData.map<Item>(runeData => new Item(runeData)));

            return items.filter(item => 
                item == Item.nothing || item.stats.size > 0 || item.effectsPerRank.length > 0
            );
        }
        catch (error) {
            console.error('Error parsing items JSON:', error);
            return [];
        }
    })();

    get depth(): number {
        if (Item.all == undefined) {
            console.error("Item.all is undefined");
            return 1;
        }

        const depthOfSpecialRecipeComponent 
        = this.specialRecipe == null ? 0 : 
        (Item.all.find(item => this.specialRecipe == item.id)?.depth ?? 1);

        const maxDepthOfComponents 
        = this.from
        .map(id => Item.all.find(item => item.id == id)?.depth ?? 1)
        .reduce((a,b) => Math.max(a,b), depthOfSpecialRecipeComponent);

        return 1 + maxDepthOfComponents;
    }

    get ingredients(): Item[] {
        let directIngredients = this.from.map(id => Item.all.find(item => item.id == id)).filter(it => it != undefined);
        return directIngredients.flatMap(item => [item, ...item.ingredients]);
    }
}

type RuneData = {
    id: number,
    key: string,
    icon: string,
    name: string,
    shortDesc: string,
    longDesc: string,
}

type RuneTreeData = {
    id: number,
    key: string,
    icon: string,
    name: string,
    slots: { runes: RuneData[] }[],
}

export class Rune extends Affector {
    branch: RuneBranch|null;

    constructor(branch: RuneBranch|null, runeParams: RuneData|ConstructorParameters<typeof Affector>) {
        if (Rune.isRuneData(runeParams)) {
            super(runeParams.name, (runeParams.icon == "" ? "" : `dragontail-img/${runeParams.icon}`));
        }
        else {
            super(...runeParams);
        }

        this.branch = branch;
        Rune.all.push(this);
    }

    static readonly all: Rune[] = [];
    static readonly nothing = new Rune(
        null, 
        (["Nothing", ""] as ConstructorParameters<typeof Affector>)
    );

    private static isRuneData(obj: any): obj is RuneData {
        const mockRuneData: RuneData = {
            id: 0,
            key: "",
            icon: "",
            name: "",
            shortDesc: "",
            longDesc: "",
        }

        const objKeys = Object.keys(obj);
        const runeDataKeys: string[] = Object.keys(mockRuneData) as (keyof (typeof mockRuneData))[];
        const isRuneData: boolean = runeDataKeys.every(runeDataKey => objKeys.includes(runeDataKey));

        return isRuneData;
    }
}

export class Runestone extends Rune {
}

export class Keystone extends Runestone {
}

export class Shard extends Rune {
}

export class RuneBranch<T extends Rune = Rune> extends Noncloneable {
    readonly tree: RuneTree;
    readonly runes: T[] = [];

    constructor(tree: RuneTree) {
        super();
        this.tree = tree;
    }
}

export class RuneTree<T extends Rune = Rune> extends Noncloneable {
    readonly id: number;
    readonly icon: string;
    readonly name: string;
    readonly branches: RuneBranch[] = [];

    constructor(id: number, name: string, icon: string) {
        super();
        this.id = id;
        this.name = name;
        this.icon = icon;
        RuneTree.all.push(this);
    }

    static readonly all: RuneTree[] = [];

    static readonly shardTree: RuneTree = (() => {
        const shardTree = new RuneTree<Shard>(-1, "Shards", "");

        const shardBranchA = new RuneBranch<Shard>(shardTree);
        shardBranchA.runes.push(
            new Shard(shardBranchA, [
                "Adaptive Force +9", 
                "dragontail-img/perk-images/StatMods/StatModsAdaptiveForceIcon.png", 
                [[StatType.AdaptiveForce, 9]], 
                []
            ]),
            new Shard(shardBranchA, [
                "Attack Speed +10%", 
                "dragontail-img/perk-images/StatMods/StatModsAttackSpeedIcon.png", 
                [], 
                []
            ]),
            new Shard(shardBranchA, [
                "Ability Haste +8", 
                "dragontail-img/perk-images/StatMods/StatModsCDRScalingIcon.png", 
                [[StatType.AbilityHaste, 8]], 
                []
            ])
        );

        const shardBranchB = new RuneBranch<Shard>(shardTree);
        shardBranchB.runes.push(
            new Shard(shardBranchB, [
                "Adaptive Force +9", 
                "dragontail-img/perk-images/StatMods/StatModsAdaptiveForceIcon.png", 
                [[StatType.AdaptiveForce, 9]], 
                []
            ]),
            new Shard(shardBranchB, [
                "Move Speed +2.5%", 
                "dragontail-img/perk-images/StatMods/StatModsMovementSpeedIcon.png", 
                [[StatType.MoveSpeedAmpRatio, 0.025]], 
                []
            ]),
            new Shard(shardBranchB, [
                "Health +10-200", 
                "dragontail-img/perk-images/StatMods/StatModsHealthPlusIcon.png", 
                [], 
                []
            ])
        );

        const shardBranchC = new RuneBranch<Shard>(shardTree);
        shardBranchC.runes.push(
            new Shard(shardBranchC, [
                "Health +65", 
                "dragontail-img/perk-images/StatMods/StatModsHealthScalingIcon.png", 
                [[StatType.Health, 65]], 
                []
            ]),
            new Shard(shardBranchC, [
                "Tenacity & Slow Resist +15%", 
                "dragontail-img/perk-images/StatMods/StatModsTenacityIcon.png", 
                [], 
                []
            ]),
            new Shard(shardBranchC, [
                "Health +10-200", 
                "dragontail-img/perk-images/StatMods/StatModsHealthPlusIcon.png", 
                [], 
                []
            ])
        );

        shardTree.branches.push(shardBranchA, shardBranchB, shardBranchC);

        return shardTree;
    })();

    static readonly runestoneTrees: RuneTree[] = (() => {
        const runeTreeDatas: RuneTreeData[] = JSON.parse(JSON.stringify(runeTreesJSON));
        const runeTrees: RuneTree[] = runeTreeDatas
        .sort((treeDataA, treeDataB) => {
            const getTreeValue = (treeData: RuneTreeData): number => {
                switch (treeData.name) {
                    case "Precision":
                        return 9;
                    case "Domination":
                        return 8;
                    case "Sorcery":
                        return 7;
                    case "Resolve":
                        return 6;
                    case "Inspiration":
                        return 5;
                    case "Shards":
                        return 4;
                    default:
                        return 0;
                }
            };

            return getTreeValue(treeDataB) - getTreeValue(treeDataA);
        })
        .map((runeTreeData: RuneTreeData) => RuneTree.createRunestoneTree(runeTreeData));

        // Add unique rune stats/effects
        try {
            Rune.all.find(rune => rune.name == "Arcane Comet")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 2 * (15 + ((100 - 15) * levelUps / 17) + bonusDamageFromAd + bonusDamageFromAp);
            
                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = Damage.multiply(
                            damage, 
                            new Damage(
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageTrueAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamagePhysicalAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageMagicAmpRatio)
                            )
                        );

                        damage = Damage.multiply(damage, gameConfig.targetDefenseCoefficients);

                        return GameConfig.transition(gameConfig, {
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );
            
            Rune.all.find(rune => rune.name == "Electrocute")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 70 + (10 * levelUps) + bonusDamageFromAd + bonusDamageFromAp;
            
                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = Damage.multiply(
                            damage, 
                            new Damage(
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageTrueAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamagePhysicalAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageMagicAmpRatio)
                            )
                        );

                        damage = Damage.multiply(damage, gameConfig.targetDefenseCoefficients);

                        return GameConfig.transition(gameConfig, {
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );

            Rune.all.find(rune => rune.name == "Summon Aery")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 10 + (40 * levelUps / 17) + bonusDamageFromAd + bonusDamageFromAp;
            
                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = Damage.multiply(
                            damage, 
                            new Damage(
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageTrueAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamagePhysicalAmpRatio),
                                1 + gameConfig.playerStatsPostEval.get(StatType.DamageMagicAmpRatio)
                            )
                        );

                        damage = Damage.multiply(damage, gameConfig.targetDefenseCoefficients);

                        return GameConfig.transition(gameConfig, {
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );

            Rune.all.find(rune => rune.name == "Scorch")?.effectsPerRank.push(
                [
                    Effect.createDamageEffect(
                        DamageType.Magic, 
                        20,
                        [[StatType.ChampionLevelUps, (42.35 - 20) / 19]]
                    )
                ]
            );
        }
        catch (error) {
            console.error('Error adding unique rune stats/effects:', error);
        }

        return runeTrees;
    })();

    private static createRunestoneTree(runeTreeData: RuneTreeData): RuneTree {
        const treeId = runeTreeData.id;
        const treeName = runeTreeData.name;
        const treeIcon = `dragontail-img/${runeTreeData.icon}`;
        const tree = new RuneTree<Runestone>(treeId, treeName, treeIcon);
        
        runeTreeData.slots.forEach((slot, i) => {
            let branch = i > 0 ? new RuneBranch<Runestone>(tree) : new RuneBranch<Keystone>(tree);
            slot.runes.forEach(runeData => 
                branch.runes.push(i > 0 ? new Runestone(branch, runeData) : new Keystone(branch, runeData))
            );
            tree.branches.push(branch);
        });

        return tree;
    }
}

export class Champion extends Noncloneable implements Entity {
    readonly name: string;
    readonly icon: string;
    readonly adaptiveType: AdaptiveType;
    readonly statsLv1: NumberMap<StatType>;
    readonly statGrowthCoefficients: NumberMap<StatType>;
    readonly abilities: Ability[];

    constructor(
        name: string,
        icon: string,
        adaptiveType: AdaptiveType,
        statsLv1: Iterable<readonly [StatType, number]>,
        statGrowthCoefficients: Iterable<readonly [StatType, number]>,
        abilities: Ability[],
    ) {
        super();
        this.name = name;
        this.icon = icon;
        this.adaptiveType = adaptiveType;
        this.statsLv1 = new NumberMap<StatType>(statsLv1);
        this.statGrowthCoefficients = new NumberMap<StatType>(statGrowthCoefficients);
        this.abilities = abilities;

        Champion.all.push(this);
    }

    static readonly all: Champion[] = [];

    static readonly champs = {
        Ahri: new Champion(
            "Ahri", 
            "dragontail-img/champion/Ahri.png", 
            AdaptiveType.Magic,
            [
                [StatType.Armor, 21],
                [StatType.AttackDamageBase, 53],
                [StatType.Health, 590],
                [StatType.HealthRegenPer5sec, 2.5],
                [StatType.MoveSpeedBase, 330],
                [StatType.MagicResistance, 30],
                [StatType.Mana, 418],
                [StatType.ManaRegenPer5sec, 8],
            ], 
            [
                [StatType.Armor, 4.2],
                [StatType.AttackDamageBase, 3],
                [StatType.Health, 104],
                [StatType.HealthRegenPer5sec, 0.6],
                [StatType.MagicResistance, 1.3],
                [StatType.Mana, 25],
                [StatType.ManaRegenPer5sec, 0.8],
            ], 
            [
                new Ability("Orb of Deception", "dragontail-img/spell/AhriQ.png", [], [
                    [
                        Effect.createDamageEffect(DamageType.Magic, 35, [[StatType.AbilityPower, 0.5]], 
                            Effect.createDamageEffect(DamageType.True, 35, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 60, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 60, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 85, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 85, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 110, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 110, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 135, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 135, [[StatType.AbilityPower, 0.5]])
                        )
                    ]
                ]),
                new Ability("Fox-Fire", "dragontail-img/spell/AhriW.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 64, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 96, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 128, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 160, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 192, [[StatType.AbilityPower, 0.72]]) ]
                ]),
                new Ability("Charm", "dragontail-img/spell/AhriE.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 80, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 120, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 160, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 200, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 240, [[StatType.AbilityPower, 0.85]]) ]
                ]),
                new Ability("Spirit Rush", "dragontail-img/spell/AhriR.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 75, [[StatType.AbilityPower, 0.35]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 125, [[StatType.AbilityPower, 0.35]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 175, [[StatType.AbilityPower, 0.35]]) ]
                ]),
            ], 
        ),
        Sylas: new Champion(
            "Sylas", 
            "dragontail-img/champion/Sylas.png", 
            AdaptiveType.Magic,
            [
                [StatType.Armor, 29],
                [StatType.AttackDamageBase, 61],
                [StatType.Health, 600],
                [StatType.HealthRegenPer5sec, 9],
                [StatType.MagicResistance, 32],
                [StatType.MoveSpeedBase, 340],
                [StatType.Mana, 400],
                [StatType.ManaRegenPer5sec, 8],
            ], 
            [
                [StatType.Armor, 5.2],
                [StatType.AttackDamageBase, 3],
                [StatType.Health, 122],
                [StatType.HealthRegenPer5sec, 0.9],
                [StatType.Mana, 70],
                [StatType.MagicResistance, 2.55],
                [StatType.ManaRegenPer5sec, 0.8],
            ],
            [], 
        ),
    } as const;

    statsAtLv(level: number): NumberMap<StatType> {
        let champLevelUps = Math.max(0, level - 1);
        let growthCoeffecient = champLevelUps * (0.7025 + (0.0175 * champLevelUps));
        
        let growthStats 
        = new NumberMap(this.statGrowthCoefficients.entries().map(statType_statCoefficient => {
            let statType = statType_statCoefficient[0];
            let statCoefficient = statType_statCoefficient[1];
            
            return [statType, statCoefficient * growthCoeffecient]
        }));
        
        let baseStats 
        = NumberMap.sumPerKey(
            this.statsLv1, 
            growthStats,
            new NumberMap<StatType>([[StatType.ChampionLevelUps, champLevelUps]]), 
        );

        return baseStats;
    }
}

export class ItemSlot extends Cloner<ItemSlot> {
    item = $state(Item.nothing);
    rank = $state(0);

    constructor(blueprint: ItemSlot|null = null, newValues: Partial<ItemSlot> = {}) {
        super();
        this.initializeFrom(blueprint, newValues);
    }

    protected createClonePrototype(): ItemSlot {
        return new ItemSlot();
    }
}

export type ItemSlotSet
= [ ItemSlot, ItemSlot, ItemSlot, ItemSlot, ItemSlot, ItemSlot ];

export class RuneSet extends Cloner<RuneSet> {
    private _primaryTree = $state<RuneTree>(RuneTree.all[1]);
    private _secondaryTree = $state<RuneTree>(RuneTree.all[2]);
    private _primaries = $state<[Rune, Rune, Rune, Rune]>([Rune.nothing, Rune.nothing, Rune.nothing, Rune.nothing]);
    private _secondaries = $state<[Rune, Rune]>([Rune.nothing, Rune.nothing]);
    private _shards = $state<[Rune, Rune, Rune]>([Rune.nothing, Rune.nothing, Rune.nothing]);

    constructor(blueprint: RuneSet|null = null) {
        super();
        this.initializeFrom(blueprint);
    }

    protected createClonePrototype(): RuneSet {
        return new RuneSet();
    }

    get equippedRunes(): ReadonlyArray<Rune> { return [...this._primaries, ...this._secondaries, ...this._shards].filter(rune => rune != Rune.nothing); }

    get primaries(): ReadonlyArray<Runestone> { return this._primaries; }
    
    togglePrimaryRune(rune: Runestone) {
        const targetTree = rune.branch?.tree;

        if (!targetTree) {
            return;
        }

        if (this.primaryTree != targetTree) {
            this.primaryTree = targetTree;
        }
        
        if (this._primaries.includes(rune)) {
            this._primaries[this._primaries.indexOf(rune)] = Rune.nothing;
        }
        else {
            this._primaries[targetTree.branches.findIndex(branch => branch.runes.includes(rune))] = rune;
        }
    }
    
    get secondaries(): ReadonlyArray<Runestone> { return this._secondaries; }
    
    toggleSecondaryRune(rune: Runestone) {
        const targetTree = rune.branch?.tree;

        if (!targetTree) {
            return;
        }

        if (this.secondaryTree != targetTree) {
            this.secondaryTree = targetTree;
        }
        
        if (this._secondaries.includes(rune)) {
            this._secondaries[this._secondaries.indexOf(rune)] = Rune.nothing;
        }
        else {
            let validSlotIndex = this._secondaries.findIndex(sibling => sibling.branch == rune.branch);

            if (validSlotIndex == -1) {
                validSlotIndex = this._secondaries.findIndex(slot => slot == Rune.nothing);
            }

            if (validSlotIndex != -1) {
                this._secondaries[validSlotIndex] = rune;
            }

            this._secondaries.sort(rune => 
                rune.branch ? rune.branch.tree.branches.findIndex(branch => branch == rune.branch) : 1
            );
        }
    }

    get shards(): ReadonlyArray<Rune> { return this._shards; }

    toggleShard(shard: Shard) {
        const targetTree = shard.branch?.tree;

        if (!targetTree) {
            return;
        }
        
        if (this._shards.includes(shard)) {
            this._shards[this._shards.indexOf(shard)] = Rune.nothing;
        }
        else {
            this._shards[targetTree.branches.findIndex(branch => branch.runes.includes(shard))] = shard;
        }
    }

    get primaryTree() { return this._primaryTree; }
    set primaryTree(tree: RuneTree) {
        if (tree === this.primaryTree) {
            return;
        }

        this._primaries = [Rune.nothing, Rune.nothing, Rune.nothing, Rune.nothing];
        
        if (tree === this.secondaryTree) {
            const oldTree = this._primaryTree;
            this._primaryTree = tree;
            this.secondaryTree = oldTree;
        }
        else {
            this._primaryTree = tree;
        }
    }

    get secondaryTree() { return this._secondaryTree; }
    set secondaryTree(tree: RuneTree) {
        if (tree === this.secondaryTree) {
            return;
        }

        this._secondaries = [Rune.nothing, Rune.nothing];
        
        if (tree === this.primaryTree) {
            const oldTree = this._secondaryTree;
            this._secondaryTree = tree;
            this.primaryTree = oldTree;
        }
        else {
            this._secondaryTree = tree;
        }
    }
}

export class BuildConfig extends Cloner<BuildConfig> {
    itemSlots = $state([
        new ItemSlot(), new ItemSlot(), new ItemSlot(),
        new ItemSlot(), new ItemSlot(), new ItemSlot()
    ]);
    runeSet = $state(new RuneSet());
    quest = $state(Quest.nothing);
    affectorQueue = $state(new Array<Affector>());
    
    constructor(blueprint?: BuildConfig, newValues: Partial<BuildConfig> = {}) {
        super();
        this.initializeFrom(blueprint, newValues);
    }

    protected createClonePrototype(): BuildConfig {
        return new BuildConfig();
    }

    get items(): Item[] { return this.itemSlots.map(itemConfig => itemConfig.item).filter(item => item != null); }

    get totalCost(): number {
        let cost = this.itemSlots.map(itemConfig => itemConfig.item.price).reduce((a,b) => a + b, 0);

        const boots = Item.all.find(item => item.name.toLowerCase() == "boots");
        if (boots) {
            let hasBoots = this.itemSlots.some(slot => slot.item == boots || slot.item.ingredients.includes(boots));
            let hasMagicalFootwear = this.runeSet.equippedRunes.some(rune => rune.name.toLowerCase().includes("footwear"));
            if (hasBoots && hasMagicalFootwear) {
                cost -= boots.price;
            }
        }

        return cost;
    }

    get buildStats(): NumberMap<StatType> {
        let affectors = [...this.items, ...this.runeSet.equippedRunes, this.quest];
        return NumberMap.sumPerKey(...affectors.map(affector => affector.stats));
    }
}

export class GameOrigin {
    readonly playerBuild: BuildConfig;

    constructor(
        readonly playerChampBaseStats: NumberMap<StatType> = new NumberMap<StatType>(),
        readonly targetChampBaseStats: NumberMap<StatType> = new NumberMap<StatType>(),
        playerBuild?: BuildConfig,
    ) {
        this.playerBuild = playerBuild ?? new BuildConfig();
    }
}

const gameConfigTransitionTarget = Symbol("GameConfig transition target");

export class GameConfig extends Cloner<GameConfig> {
    readonly origin = new GameOrigin();
    readonly playerStatMods = new NumberMap<StatType>();
    readonly targetStatMods = new NumberMap<StatType>();
    readonly damageAggregate: number = 0;

    #playerAdaptiveType = AdaptiveType.Physical;
    #targetAdaptiveType = AdaptiveType.Physical;
    #playerStatsPostEval = new NumberMap<StatType>();
    #targetStatsPostEval = new NumberMap<StatType>();
    #targetDefenseCoefficients = new Damage(0, 0, 0);

    get playerAdaptiveType(): AdaptiveType { return this.#playerAdaptiveType; }
    get targetAdaptiveType(): AdaptiveType { return this.#targetAdaptiveType; }
    get playerStatsPostEval(): NumberMap<StatType> { return this.#playerStatsPostEval; }
    get targetStatsPostEval(): NumberMap<StatType> { return this.#targetStatsPostEval; }
    get targetDefenseCoefficients(): Damage { return this.#targetDefenseCoefficients; }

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
            origin: updates.origin === undefined ? previous.origin : cloneValue(updates.origin),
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
        champBaseStats: NumberMap<StatType>,
        statMods: NumberMap<StatType>,
        buildStats: NumberMap<StatType> = new NumberMap<StatType>
    ): [NumberMap<StatType>, AdaptiveType] {
        let stats = NumberMap.sumPerKey(champBaseStats, statMods, buildStats);

        const apAmpRatio: number = stats.get(StatType.AbilityPowerAmpRatio);
        let ap: number = stats.get(StatType.AbilityPower) * (1 + apAmpRatio);

        const adBase: number = stats.get(StatType.AttackDamageBase);
        const adBonusAmpRatio: number = stats.get(StatType.AttackDamageBonusFlatAmpRatio);
        let adBonus: number = stats.get(StatType.AttackDamageBonusFlat) * (1 + adBonusAmpRatio);

        const adaptiveForce: number = stats.get(StatType.AdaptiveForce);
        const adaptiveType = adBonus != ap ? champAdaptiveType : (adBonus > ap ? AdaptiveType.Physical : AdaptiveType.Magic);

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

    static processEffects(origin: GameOrigin, effectQueue: Effect[]) {
        let initialGameConfig = new GameConfig(null, {
            origin: origin
        });

        let gameConfig = initialGameConfig;
        
        effectQueue.forEach(effect => {
            gameConfig = effect.implement(gameConfig);
            effect.aftereffects.forEach(aftereffect => {
                gameConfig = aftereffect.implement(gameConfig);
            });
        });

        return {
            initialGameConfig: initialGameConfig, 
            endGameConfig: gameConfig
        };
    }
}

export class DiffMap extends DefiniteMap<BuildConfig,GameDiff> {
    static readonly zeroDiff: GameDiff = {
        builtInitialGameConfig: new GameConfig(),
        unbuiltEndGameConfig: new GameConfig(),
        builtEndGameConfig: new GameConfig(),
        costDiff: 0,
        damageDiff: 0,
        damageDiff_ratio: 0,
        damageDiff_perGold: 0,
    }

    readonly min_damage: number;
    readonly min_damageDiff_perGold: number;
    
    constructor(entries: Iterable<readonly [BuildConfig, GameDiff]>) {
        super(DiffMap.zeroDiff, entries);
        
        let diffs = this.values().toArray();

        this.min_damage = DiffMap.calculatePositiveMinOrZero(diffs.map(diff => diff.builtEndGameConfig.damageAggregate));
        this.min_damageDiff_perGold = DiffMap.calculatePositiveMinOrZero(diffs.map(diff => diff.damageDiff_perGold));
    }

    private static calculatePositiveMinOrZero(values: number[]) {
        let nonzeroValues = values.filter(value => value > 0);
        return nonzeroValues.length > 1 ? Math.min(...nonzeroValues) : (nonzeroValues[0] ?? 0);
    }
}

export class DiffAtlas extends DefiniteMap<Affector|null, DiffMap> {
    constructor(
        playerChamp: Champion,
        playerAbilityRanks: NumberMap<Ability>,
        targetChampBaseStats: NumberMap<StatType>,
        playerBuildConfigs: BuildConfig[]
    ) {
        let playerChampLevel = playerAbilityRanks.values().reduce((a,b) => a+b, 0);
        let playerChampBaseStats = playerChamp.statsAtLv(playerChampLevel);
        
        let effectsPerAbility 
        = new DefiniteMap<Ability,Effect[]>([], playerChamp.abilities.map(
            ability => [ability, ability.effectsPerRank[Math.max(0, playerAbilityRanks.get(ability) - 1)]]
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
                affector instanceof Ability ? effectsPerAbility.get(affector) :
                affector instanceof Item ? affector.effectsPerRank[itemRanks.get(affector) ?? 0] :
                affector.effectsPerRank[0]
            );
            let unbuiltEffects = buildConfig.affectorQueue
                .filter(affector => !(affector instanceof Item))
                .flatMap(affector =>
                    affector instanceof Ability ? effectsPerAbility.get(affector) :
                    affector.effectsPerRank[0]
                );

            return {
                buildConfig,
                origin: new GameOrigin(playerChampBaseStats, targetChampBaseStats, buildConfig),
                builtEffects,
                unbuiltEffects,
                unbuiltEffectsKey: getEffectQueueKey(unbuiltEffects)
            };
        });

        let unbuiltProcesses = new Map<string, ReturnType<typeof GameConfig.processEffects>>();
        let affectorQueueDiffMap
        = new DiffMap(buildContexts.map(
            ({ buildConfig, origin, builtEffects, unbuiltEffects, unbuiltEffectsKey }): [BuildConfig, GameDiff] => {
                let builtGameConfigProcess = GameConfig.processEffects(origin, builtEffects);
                let unbuiltGameConfigProcess = unbuiltProcesses.get(unbuiltEffectsKey);
                if (!unbuiltGameConfigProcess) {
                    unbuiltGameConfigProcess = GameConfig.processEffects(unbuiltOrigin, unbuiltEffects);
                    unbuiltProcesses.set(unbuiltEffectsKey, unbuiltGameConfigProcess);
                }
                
                return [buildConfig, DiffAtlas.calculateDiff(unbuiltGameConfigProcess.endGameConfig, builtGameConfigProcess.endGameConfig, builtGameConfigProcess.initialGameConfig)];
            }
        ));

        let entries 
        = playerChamp.abilities.map((ability): [Ability, DiffMap] => {
            let abilityEffects = effectsPerAbility.get(ability);
            let unbuiltGameConfigProcess = GameConfig.processEffects(unbuiltOrigin, abilityEffects);
            
            let diffMap = new DiffMap( 
                buildContexts.map(({ buildConfig, origin }): [BuildConfig, GameDiff] => {
                    let endBuiltGameConfig = GameConfig.processEffects(origin, abilityEffects);
                    
                    return [buildConfig, DiffAtlas.calculateDiff(unbuiltGameConfigProcess.endGameConfig, endBuiltGameConfig.endGameConfig, endBuiltGameConfig.initialGameConfig)];
                })
            );

            return [ability, diffMap];
        });

        super(affectorQueueDiffMap, entries);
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

/**
export class RunesConfig implements Config {
    duplicate(): RunesConfig {}
}
/**/