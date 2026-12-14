import { SvelteMap, SvelteSet } from "svelte/reactivity";

const clonerClone = Symbol("clonerClone");

// Catalog entities are immutable identity objects, so cloning them would break
// Map keys and class checks throughout build calculations.
export abstract class Noncloneable {}

interface ClonerCloneHook<T extends object> {
    [clonerClone](overrides: Partial<T>, seen: WeakMap<object, unknown>): T;
}

type CloneHook = ClonerCloneHook<object>[typeof clonerClone];

export function cloneValue<T>(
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
export class Cloner<T extends object = object> {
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

    // Keeping the default out of storage ensures a missing key and an explicitly
    // default-valued key have the same state and serialization cost.
    set(key: K, value: V): this {
        if (value === this.defaultValue) {
            super.delete(key);
        } else {
            super.set(key, value);
        }
        return this;
    }
}

export interface ReadonlyNumberMap<K> extends ReadonlyMap<K, number> {
    get(key: K): number;
}

export class BoundedMap<K,V> extends Map<K,V> {
    // FIFO eviction keeps hot calculation caches bounded without changing Map semantics.
    constructor(private readonly limit: number) {
        super();
    }

    override set(key: K, value: V): this {
        if (!this.has(key) && this.size >= this.limit) {
            const oldestKey = this.keys().next().value;
            if (oldestKey !== undefined) {
                this.delete(oldestKey);
            }
        }
        return super.set(key, value);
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

    static sumPerKey<K>(...summandMaps: ReadonlyNumberMap<K>[]): NumberMap<K> {
        const sum = new NumberMap<K>();
        // DefiniteMap.get supplies zero for absent keys, so every key only needs
        // one set here regardless of which source maps contain it.
        for (const map of summandMaps) {
            for (const [key, value] of map) {
                sum.set(key, sum.get(key) + value);
            }
        }
        return sum;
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

    static multiply(
        original: ReadonlyNumberMap<DamageType>,
        multiplier: number|ReadonlyNumberMap<DamageType>
    ): Damage {
        if (typeof multiplier === "number") {
            return new Damage(
                multiplier * original.get(DamageType.True),
                multiplier * original.get(DamageType.Physical),
                multiplier * original.get(DamageType.Magic)
            );
        }

        return new Damage(
            multiplier.get(DamageType.True) * original.get(DamageType.True),
            multiplier.get(DamageType.Physical) * original.get(DamageType.Physical),
            multiplier.get(DamageType.Magic) * original.get(DamageType.Magic)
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

